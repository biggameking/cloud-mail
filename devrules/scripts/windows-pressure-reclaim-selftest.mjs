#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { classifyBuildProcesses } from './devrules-lib/active-build-processes.mjs';
import { selectWindowsReclaims } from './devrules-lib/windows-reclaim-policy.mjs';
import { advanceReclaimGrace } from './devrules-lib/windows-reclaim-state.mjs';
import { inspectWindowsPressureReclaim, applyWindowsPressureReclaim } from './devrules-lib/windows-pressure-reclaim.mjs';
import { runWindowsWatchdogReclaim } from './devrules-lib/idle-resource-windows-reclaim.mjs';
import { parseIdleResourceArgs } from './devrules-lib/idle-resource-options.mjs';
import { withFileLock } from './devrules-lib/safe-files.mjs';

const startTime = '2026-09-21T00:00:00.000Z';
const processRow = (pid, project, extra = {}) => ({ pid, ppid: 2, name: 'rustc.exe',
  creationDate: startTime, commandLine: `rustc.exe "C:\\work\\${project}\\src\\lib.rs"`, ...extra });
const priorities = [{ projectId: 'high', projectRoot: 'C:/work/high', manualScore: 10 },
  { projectId: 'low', projectRoot: 'C:/work/low', manualScore: 4 },
  { projectId: 'middle', projectRoot: 'C:/work/middle', manualScore: 6 }];
const rows = [processRow(100, 'high'), processRow(200, 'low'), processRow(300, 'middle'),
  { pid: 2, ppid: 0, name: 'explorer.exe' }];
const select = (processes, entries = priorities, options = {}) => selectWindowsReclaims(classifyBuildProcesses(processes), processes,
  { buildLimit: 2, emulatorLimit: 1, priorityEntries: entries, ...options });
assert.deepEqual(select(rows).actions.map(row => row.pid), [200]);
assert.deepEqual(select([...rows, { pid: 0, ppid: 0, name: 'System Idle Process' }]), select(rows));
assert.equal(select([processRow(400, 'low', { commandLine: 'rustc C:/work/low/../../other/a.rs' })]).buildCount, 0);
assert.equal(select(rows).buildCount, 3, 'a shared Explorer ancestor must not merge independent projects');
for (const permuted of [rows.toReversed(), [rows[2], rows[0], rows[3], rows[1]]]) assert.deepEqual(select(permuted), select(rows));
assert.deepEqual(select(rows, priorities.toReversed()), select(rows));
const selected = select(rows).actions[0];
assert.ok(!JSON.stringify(selected).includes('lib.rs'), 'receipts must not contain raw command lines');
assert.equal(selected.identity.startTime, startTime);
for (const project of ['unknown', 'low-other']) assert.equal(select([processRow(400, project)]).buildCount, 0);
assert.equal(select([processRow(400, 'low')], [...priorities, { projectId: 'parent', projectRoot: 'C:/work' }]).buildCount, 0);
assert.equal(select([processRow(400, 'low')], [...priorities, { ...priorities[1], projectId: 'duplicate' }]).buildCount, 0);
assert.equal(select([processRow(400, 'low', { commandLine: 'rustc C:/work/low/a.rs C:/work/high/b.rs' })]).buildCount, 0);
for (const patch of [{ creationDate: '' }, { creationDate: 'unknown' }, { commandLine: '' }, { name: 'node.exe' }]) {
  assert.equal(select([processRow(400, 'low', patch)]).buildCount, 0);
}
assert.equal(select([processRow(400, 'low', { creationDate: '/Date(1789948800000)/' })]).buildCount, 1);
assert.throws(() => select([rows[0], rows[0]]), /duplicate/);
const parent = processRow(400, 'low');
const child = processRow(401, 'low', { ppid: 400 });
assert.equal(select([parent, child]).buildCount, 1);
assert.equal(select([parent, child, { pid: 402, ppid: 401, name: 'codex.exe' }]).buildCount, 0);
assert.equal(select([parent, processRow(401, 'high', { ppid: 400 })]).buildCount, 1, 'only the independently owned child can qualify');
const emulator = (pid, project) => processRow(pid, project, { name: 'qemu-system-x86_64.exe', commandLine: `qemu-system-x86_64.exe -avd test -datadir C:/work/${project}/avd` });
assert.deepEqual(select([...rows, emulator(500, 'low'), emulator(600, 'high')]).actions.map(a => a.kind),
  ['windowsBuild.terminate', 'windowsEmulator.terminate']);

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-reclaim-boundary-'));
const stateFile = path.join(temp, 'state.json');
const readPriorities = async () => ({ available: true, registry: { entries: priorities } });
const inspectInventory = async () => ({ available: true, processes: rows });
const inspectOptions = { platform: 'win32', buildLimit: 2, pressureConfirmed: true, inspectInventory, readPriorities, nowMs: Date.parse(startTime) };
let pathCalls = 0;
const pathProvider = () => { pathCalls += 1; return stateFile; };
try {
  for (let count = 1; count <= 3; count += 1) {
    const r = await inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: pathProvider });
    assert.equal(r.consecutive, count);
    assert.equal(r.warningOnly, count < 3);
    assert.equal(r.actions.length, count === 3 ? 1 : 0);
  }
  assert.equal(pathCalls, 3, 'resolve the function path exactly once per call and read its persisted counter');
  let saved = JSON.parse(await fs.readFile(stateFile, 'utf8'));
  assert.equal(saved.consecutivePressure, 0);
  assert.equal(saved.lastReclaimAt, '', 'planning cannot claim execution');
  saved.customMetadata = { keep: true };
  await fs.writeFile(stateFile, JSON.stringify(saved));
  await inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: stateFile });
  assert.equal(JSON.parse(await fs.readFile(stateFile)).consecutivePressure, 1);
  await inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: stateFile, pressureConfirmed: false });
  saved = JSON.parse(await fs.readFile(stateFile));
  assert.equal(saved.consecutivePressure, 0);
  assert.deepEqual(saved.customMetadata, { keep: true });
  await inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: stateFile, pressureConfirmed: 'true' });
  assert.equal(JSON.parse(await fs.readFile(stateFile)).consecutivePressure, 0);
  const beforeLock = await fs.readFile(stateFile, 'utf8');
  await withFileLock(`${stateFile}.lock`, async () => {
    await assert.rejects(inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: stateFile }), /holds lock/);
  });
  assert.equal(await fs.readFile(stateFile, 'utf8'), beforeLock);
  const invalidStates = ['{', 'null', JSON.stringify({ ...saved, schemaVersion: '1' }), JSON.stringify({ ...saved, consecutivePressure: -1 }),
    JSON.stringify({ ...saved, consecutivePressure: '1' }), JSON.stringify({ ...saved, lastWarningAt: 0 }),
    JSON.stringify({ ...saved, terminatedPids: [-1] })];
  for (const bytes of invalidStates) {
    await fs.writeFile(stateFile, bytes);
    await assert.rejects(inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: stateFile }));
    assert.equal(await fs.readFile(stateFile, 'utf8'), bytes, 'invalid state must never be replaced');
  }
  await fs.writeFile(stateFile, JSON.stringify(saved));
  await assert.rejects(inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: stateFile, nowMs: Date.parse(startTime) - 1 }), /clock/);
  const link = path.join(temp, 'link.json');
  await fs.symlink(stateFile, link);
  await assert.rejects(inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: link }), /regular file/);
  assert.equal(await fs.readlink(link), stateFile);
  const concurrent = await Promise.allSettled(Array.from({ length: 3 }, () => advanceReclaimGrace({ readStateFile: stateFile,
    pressureConfirmed: true, hasCandidates: true, graceSamples: 10, nowMs: Date.parse(startTime) })));
  assert.equal(JSON.parse(await fs.readFile(stateFile)).consecutivePressure, concurrent.filter(r => r.status === 'fulfilled').length);
  assert.ok(concurrent.every(r => r.status === 'fulfilled' || /holds lock/.test(r.reason.message)));
  const unavailable = await inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: path.join(temp, 'unused.json'),
    readPriorities: async () => ({ available: false, error: 'unreadable priorities' }) });
  assert.equal(unavailable.available, false);
  assert.deepEqual(unavailable.actions, []);
  assert.equal((await fs.readdir(temp)).includes('unused.json'), false);
  // Real filesystem failure: lock creation cannot persist admission into a file used as a directory.
  await assert.rejects(inspectWindowsPressureReclaim({ ...inspectOptions, readStateFile: path.join(stateFile, 'child.json') }), /ENOTDIR|EEXIST/);
} finally { await fs.rm(temp, { recursive: true, force: true }); }

let terminated = [];
const calls = [];
const applyOptions = { platform: 'win32', readPriorities, inspectInventory: async () => {
  calls.push('inventory'); return inspectInventory();
}, revalidatePressure: async () => { calls.push('pressure'); return { pressure: true, reliable: true }; },
terminate: async pid => { terminated.push(pid); return { ok: true, detail: 'synthetic termination receipt' }; } };
assert.equal((await applyWindowsPressureReclaim(selected, applyOptions)).applied, true);
assert.deepEqual(calls, ['pressure', 'inventory']);
assert.deepEqual(terminated, [200]);
terminated = [];
const deferred = async (action, patch = {}) => {
  const r = await applyWindowsPressureReclaim(action, { ...applyOptions, ...patch });
  assert.equal(r.applied, false); assert.equal(r.deferred, true); assert.deepEqual(terminated, []);
};
for (const action of [null, {}, { ...selected, kind: 'unexpected' }, { ...selected, pid: -1 }, { ...selected, name: 'codex.exe' },
  { ...selected, identity: { ...selected.identity, name: 'codex.exe' }, name: 'codex.exe' }, { ...selected, identity: undefined }]) await deferred(action);
await deferred(selected, { platform: 'darwin' });
await deferred(selected, { revalidatePressure: undefined });
for (const report of [{ pressure: false, reliable: true }, { pressure: true, reliable: false }, { disk: { pressure: true } }]) {
  await deferred(selected, { revalidatePressure: async () => report });
}
for (const patch of [{ creationDate: '2026-09-21T01:00:00.000Z' }, { commandLine: 'rustc.exe C:/work/low/src/changed.rs' }, { name: 'cargo.exe' }]) {
  await deferred(selected, { inspectInventory: async () => ({ available: true, processes: rows.map(row => row.pid === 200 ? { ...row, ...patch } : row) }) });
}
for (const fresh of [rows.filter(row => row.pid !== 100), [...rows, { pid: 201, ppid: 200, name: 'codex.exe' }]]) {
  await deferred(selected, { inspectInventory: async () => ({ available: true, processes: fresh }) });
}
await deferred(selected, { readPriorities: async () => ({ available: true, registry: { entries: priorities.map(p => ({ ...p, manualScore: p.projectId === 'low' ? 10 : 4 })) } }) });
await deferred(selected, { inspectInventory: async () => ({ available: false, error: 'inventory unavailable' }) });
const failed = await applyWindowsPressureReclaim(selected, { ...applyOptions, terminate: async () => ({ ok: false, detail: 'synthetic failure' }) });
assert.equal(failed.applied, false); assert.equal(failed.deferred, false);

const args = parseIdleResourceArgs(['lane-watchdog', '--apply']);
assert.equal(args.emulatorLimit, undefined, 'leave legacy parsed defaults unchanged');
for (const flag of ['--emulator-limit', '--build-limit', '--reclaim-grace-samples']) {
  for (const value of ['0', '-1', '1.5', 'NaN', 'Infinity', '9007199254740992']) assert.throws(() => parseIdleResourceArgs([flag, value]), /positive safe integer/);
  assert.throws(() => parseIdleResourceArgs([flag]), /positive safe integer/);
  assert.doesNotThrow(() => parseIdleResourceArgs([flag, '1']));
}
for (const value of ['-1', '2147483648', 'Infinity', 'NaN']) assert.throws(() => parseIdleResourceArgs(['--reclaim-stage-interval-ms', value]), /reclaim-stage-interval/);
assert.doesNotThrow(() => parseIdleResourceArgs(['--reclaim-stage-interval-ms', '2147483647']));
const observed = [];
const waits = [];
const run = (patch = {}) => runWindowsWatchdogReclaim({ args: { ...args, reclaimStageIntervalMs: 25 },
  result: { status: 'pass' }, resourceCapacity: { memoryObservation: { pressure: true } }, platform: 'win32',
  inspect: async input => { observed.push(input); return { available: true, actions: [selected, selected], warningOnly: false }; },
  apply: async (_action, options) => { assert.deepEqual(await options.revalidatePressure(), { pressure: true, reliable: true }); return { applied: true }; },
  memorySnapshot: async () => ({ pressure: true, reliable: true }), wait: async delay => waits.push(delay), ...patch });
assert.equal((await run()).status, 'reclaimed');
assert.deepEqual(waits, [25]);
assert.equal(observed[0].emulatorLimit, 3); assert.equal(observed[0].buildLimit, 2); assert.equal(observed[0].graceSamples, 3);
assert.equal((await run({ result: { status: 'fail' } })).status, 'fail', 'cleanup cannot mask lane reconciliation failure');
let attempts = 0;
const partial = await run({ apply: async () => { attempts += 1; return { applied: false }; } });
assert.equal(partial.status, 'partial'); assert.equal(attempts, 1, 'stop staged execution after failed/deferred evidence');
assert.equal((await run({ inspect: async () => ({ available: false, actions: [], reason: 'unavailable' }) })).status, 'partial');
assert.equal((await run({ resourceCapacity: { disk: { pressure: true } }, apply: async () => { throw new Error('disk pressure is not authority'); } })).windowsReclaim.pressure, false);
const source = await fs.readFile(new URL('./idle-resource-maintenance.mjs', import.meta.url), 'utf8');
const exitStart = source.indexOf("  if (['fail', 'partial'].includes(result.status)");
const exitPolicy = source.slice(exitStart, source.indexOf('\n}', exitStart));
const processStub = { exitCode: 0 };
new Function('result', 'process', exitPolicy)(partial, processStub);
assert.equal(processStub.exitCode, 1, 'production CLI reports partial reclaim as failure');
console.log('Windows reclaim selftest: PASS (synthetic inventory and termination only)');
