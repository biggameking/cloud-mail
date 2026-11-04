#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { classifyManagedProcess, inspectManagedProcesses, planManagedProcessCleanup,
  applyManagedProcessTermination, readManagedProcessRegistry, planManagedProcessMutation,
  runManagedProcessCommand } from './devrules-lib/managed-process-registry.mjs';
import { runManagedProcessCommandLine, renderManagedProcessCommandText } from './devrules-lib/idle-resource-process-commands.mjs';

const nowMs = Date.parse('2026-09-21T06:00:00Z');
const record = { projectId: 'synthetic-project', taskId: 'synthetic-task', pid: 4101,
  processGroupId: 4101, parentPid: 900, name: 'node', commandKind: 'test',
  startTime: '2026-09-21T00:00:00Z', claimedAt: '2026-09-21T00:00:00Z',
  lastHeartbeatAt: '2026-09-21T00:00:00Z', releasedAt: '2026-09-21T00:00:00Z', orphanPolicy: 'release-only' };
const row = { pid: 4101, processGroupId: 4101, parentPid: 1, name: 'node', startTime: record.startTime };
const inventory = processes => ({ available: true, processes });
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-managed-boundary-'));
const filePath = path.join(root, 'registry.json');
const save = rows => fs.writeFile(filePath, JSON.stringify({ schemaVersion: 1, custom: 'preserve', processes: rows }));
const planFor = (rows, extra = {}) => planManagedProcessCleanup({ filePath, inventory: inventory(rows), nowMs, ...extra });
const state = (value = record, observed = row, extra = {}) => classifyManagedProcess(value, observed, { nowMs, ...extra }).state;
try {
  await save([record]);
  assert.equal(state(), 'PROVEN_ORPHAN');
  assert.equal(state({ ...record, releasedAt: new Date(nowMs - 1000).toISOString() }), 'RELEASE_GRACE');
  assert.equal(state({ ...record, releasedAt: '', lastHeartbeatAt: new Date(nowMs).toISOString() }), 'ACTIVE');
  assert.equal(state({ ...record, releasedAt: '' }), 'UNKNOWN');
  for (const patch of [{ startTime: '' }, { startTime: 'fixture-start' }, { startTime: '2026' },
    { startTime: '2026-09-21T01:00:00Z' }, { name: 'another-process' }, { processGroupId: 5000 }]) {
    assert.equal(state(record, { ...row, ...patch }), 'UNKNOWN');
  }
  assert.equal(state({ ...record, startTime: '' }), 'UNKNOWN');
  assert.equal(state(record, { ...row, startTime: `/Date(${Date.parse(record.startTime)})/` }), 'PROVEN_ORPHAN');
  for (const patch of [{ claimedAt: 'invalid' }, { claimedAt: '2026' }, { lastHeartbeatAt: 'invalid' },
    { releasedAt: 'invalid' }, { releasedAt: '2026-09-22T00:00:00Z' }, { lastHeartbeatAt: '2026-09-20T00:00:00Z' }]) {
    assert.equal(state({ ...record, ...patch }), 'UNKNOWN');
  }
  const plan = await planFor([row]); assert.equal(plan.actions.length, 1);
  let captures = 0, sent = [];
  const options = { filePath, nowMs, getInventory: async () => { captures += 1; return inventory([row]); },
    terminate: async pid => { sent.push(pid); } };
  const deferred = async (action, extra = {}) => {
    const result = await applyManagedProcessTermination(action, { ...options, ...extra });
    assert.equal(result.applied, false); assert.equal(result.deferred, true); assert.deepEqual(sent, []);
  };
  for (const action of [null, {}, { ...plan.actions[0], kind: 'unknown' }, { ...plan.actions[0], pid: 1 },
    { ...plan.actions[0], processGroupId: 5000 }, { ...plan.actions[0], observedProcess: null },
    { ...plan.actions[0], observedProcess: { ...row, startTime: '' } }]) await deferred(action);
  for (const extra of [{ nowMs: NaN }, { nowMs: Infinity }, { nowMs: 0 }, { orphanGraceMinutes: '120' },
    { orphanGraceMinutes: NaN }, { orphanGraceMinutes: 1 }, { heartbeatTtlMinutes: -1 }, { heartbeatTtlMinutes: Infinity }]) {
    assert.equal(state(record, row, extra), 'UNKNOWN');
    assert.equal((await planFor([row], extra)).available, false);
    await deferred(plan.actions[0], extra);
  }
  assert.equal(captures, 0, 'invalid actions and timing do not inspect or signal');
  assert.equal(state(record, row, { orphanGraceMinutes: 30.5, heartbeatTtlMinutes: 5.5 }), 'PROVEN_ORPHAN');
  for (const rows of [[], [row, row], [{ ...row, pid: '4101' }], [{ ...row, parentPid: -1 }],
    [{ ...row, processGroupId: NaN }], [{ ...row, parentPid: row.pid }]]) {
    assert.equal((await planFor(rows)).available, false);
    await deferred(plan.actions[0], { inventory: inventory(rows) });
  }
  await deferred(plan.actions[0], { inventory: inventory([{ ...row, startTime: '' }]) });
  await deferred(plan.actions[0], { inventory: { available: false, error: 'synthetic unavailable' } });
  const nextTime = '2026-09-21T01:00:00Z';
  await save([{ ...record, startTime: nextTime }]);
  await deferred(plan.actions[0], { inventory: inventory([{ ...row, startTime: nextTime }]) });
  await save([record]);
  await deferred(plan.actions[0], { getInventory: async () => {
    await save([{ ...record, lastHeartbeatAt: new Date(nowMs).toISOString(), releasedAt: '' }]);
    return inventory([row]);
  } });
  await save([record]);
  const applied = await applyManagedProcessTermination(plan.actions[0], options);
  assert.equal(applied.applied, true); assert.deepEqual(sent, [4101]); sent = [];
  const rejected = await applyManagedProcessTermination(plan.actions[0], { ...options,
    terminate: async () => { throw new Error('synthetic async signal failure'); } });
  assert.equal(rejected.applied, false); assert.match(rejected.detail, /synthetic async signal failure/);
  const exited = await applyManagedProcessTermination(plan.actions[0], { ...options,
    terminate: async () => { throw Object.assign(new Error('exited'), { code: 'ESRCH' }); } });
  assert.equal(exited.applied, true); assert.match(exited.detail, /already exited/);

  const parentExit = { ...record, releasedAt: '', orphanPolicy: 'parent-exit' };
  await save([parentExit]);
  assert.equal((await planFor([row])).actions.length, 1);
  assert.equal(state(parentExit), 'UNKNOWN', 'direct classification cannot assume parent absence');
  const parent = { pid: 900, parentPid: 1, processGroupId: 900, name: 'live-parent', startTime: '' };
  assert.equal((await planFor([row, parent])).actions.length, 0, 'unknown parent start never erases its known PID');
  assert.equal((await planFor([{ ...row, parentPid: 901 }, { ...parent, pid: 901 }])).actions.length, 0);
  const idle = { pid: 0, parentPid: 0, processGroupId: 0, name: 'System Idle Process', startTime: '' };
  assert.equal((await planFor([row, idle])).actions.length, 1);
  await save([{ ...record, processGroupId: 5000 }]);
  assert.equal((await planFor([{ ...row, processGroupId: 5000 }])).actions.length, 0);

  const posix = '4101 1 4101 Mon Sep 21 00:00:00 2026 /Applications/Node Runtime/node';
  const inspectPosix = text => inspectManagedProcesses({ platform: 'darwin', runCapture: async (_command, args) => {
    assert.ok(args.includes('pid=,ppid=,pgid=,lstart=,comm=')); return { ok: true, stdout: text };
  } });
  const captured = await inspectPosix(posix);
  assert.equal(captured.available, true); assert.equal(captured.processes[0].name, 'node');
  for (const text of ['', `${posix}\n900 malformed-parent-row`, `${posix}\n${posix}`, posix.replace('00:00:00', '99:99:99')]) {
    const bad = await inspectPosix(text); assert.equal(bad.available, false); assert.deepEqual(bad.processes, []);
  }
  const windowsRow = { ProcessId: 4101, ParentProcessId: 1, Name: 'node', CreationDate: record.startTime };
  const inspectWindows = value => inspectManagedProcesses({ platform: 'win32', runCapture: async () => ({ ok: true, stdout: JSON.stringify(value) }) });
  assert.equal((await inspectWindows([windowsRow, { ProcessId: 0, ParentProcessId: 0, Name: 'System Idle Process', CreationDate: null }])).available, true);
  for (const value of [[], null, [windowsRow, windowsRow], [{ ...windowsRow, ProcessId: '4101' }], [{ ...windowsRow, ParentProcessId: undefined }]]) {
    assert.equal((await inspectWindows(value)).available, false);
  }
  assert.equal((await inspectManagedProcesses({ runCapture: async () => { throw new Error('synthetic capture failure'); } })).available, false);

  for (const records of [[record, record], [record, { ...record, taskId: 'another-task' }], [{ ...record, pid: Number.MAX_SAFE_INTEGER + 1 }]]) {
    await save(records); const before = await fs.readFile(filePath, 'utf8');
    assert.equal((await readManagedProcessRegistry({ filePath })).available, false);
    assert.equal((await planFor([row])).available, false);
    assert.throws(() => planManagedProcessMutation(JSON.parse(before), 'process-heartbeat', record), /schema/);
    const mutation = await runManagedProcessCommand({ command: 'process-heartbeat', apply: true, filePath, ...record });
    assert.equal(mutation.status, 'fail'); assert.equal(await fs.readFile(filePath, 'utf8'), before);
  }
  await save([]);
  const invalidClaim = await runManagedProcessCommand({ command: 'process-claim', apply: true, filePath, ...record, processStartTime: 'invalid' });
  assert.equal(invalidClaim.status, 'fail'); assert.equal((await readManagedProcessRegistry({ filePath })).registry.processes.length, 0);
  await fs.writeFile(filePath, 'malformed-json');
  const policy = { managedProcessOrphanGraceMinutes: 120, managedProcessHeartbeatTtlMinutes: 60 };
  const source = await fs.readFile(new URL('./idle-resource-maintenance.mjs', import.meta.url), 'utf8');
  const start = source.indexOf("  if (['fail', 'partial'].includes(result.status)");
  for (const command of ['process-plan', 'process-cleanup']) {
    const blocked = await runManagedProcessCommandLine({ command, apply: true, processFile: filePath }, policy);
    assert.equal(blocked.status, 'blocked'); assert.equal(blocked.applied, false); assert.match(renderManagedProcessCommandText(blocked), /Error:/);
    const stub = { exitCode: 0 }; new Function('result', 'process', source.slice(start, source.indexOf('\n}', start)))(blocked, stub);
    assert.equal(stub.exitCode, 75);
  }
  const unavailable = await runManagedProcessCommandLine({ command: 'process-cleanup', apply: true }, policy, {
    planCleanup: async () => ({ available: false, error: 'synthetic capture unavailable', actions: [] }),
    applyTermination: async () => { throw new Error('blocked plan must never execute'); },
  });
  assert.equal(unavailable.status, 'blocked');
  const dry = await runManagedProcessCommandLine({ command: 'process-cleanup', apply: false }, policy, {
    planCleanup: async () => ({ available: true, actions: plan.actions }),
    applyTermination: async () => { throw new Error('dry run must never execute'); },
  });
  assert.equal(dry.status, 'dry-run'); assert.equal(dry.applied, false);
  console.log('managed process boundary selftest: PASS (temporary registry and synthetic signals only)');
} finally { await fs.rm(root, { recursive: true, force: true }); }
