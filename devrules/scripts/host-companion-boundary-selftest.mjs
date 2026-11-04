#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { HOST_COMPANION_TERMINATE_KIND, inspectHostCompanionInventory, parsePosixEtime,
  planHostCompanionCleanup, applyHostCompanionTermination, applyHostCompanionAudit,
} from './devrules-lib/host-companion-process-audit.mjs';
import { applyIdleResourcePlan } from './devrules-lib/idle-resource-apply.mjs';

const nowMs = Date.parse('2026-09-21T02:00:00Z');
const policy = { cleanHostCompanionProcesses: true, hostCompanionOrphanGraceMinutes: 60,
  hostCompanionDuplicateWarnAgeMinutes: 60, hostCompanionDuplicateInstanceLimit: 2 };
const entry = (pid, parent = 900) => ({ pid, ppid: 1, name: 'node',
  args: `node keepalive.js --parent-pid ${parent}`, startTime: new Date(nowMs - 7200000).toISOString(), ageSeconds: 7200 });
const first = entry(100), second = entry(200, 901);
const inventory = processes => ({ available: true, processes });
const planFor = processes => planHostCompanionCleanup({ inventory: inventory(processes), policy, nowMs });
const plan = planFor([first, second]);
assert.equal(plan.findings.keepaliveOrphans, 2);
assert.equal(plan.orphanReports.length, 2);
assert.equal(plan.actions.length, 0, 'command heuristics never establish termination ownership');
assert.ok(plan.orphanReports.every(a => a.identity.commandDigest.length === 64));
assert.equal(JSON.stringify(plan).includes('keepalive.js'), false, 'planned receipts do not carry argv');
const parent = { pid: 900, ppid: 1, name: 'node', args: 'node live-host.js' };
assert.equal(planFor([first, parent]).findings.keepaliveOrphans, 0, 'explicit live parent protects a reparented child');
for (const args of ['node keepalive.js --parent-pid invalid', 'node keepalive.js --parent-pid 0',
  'node keepalive.js --parent-pid 900 --parent 901', 'node keepalive.js parent closed']) {
  assert.equal(planFor([{ ...first, args }]).findings.keepaliveOrphans, 0, 'invalid or missing original parent binding cannot be guessed');
}
assert.equal(planFor([{ ...first, ppid: 900, args: 'node watchdog.js parent closed' }]).findings.keepaliveOrphans, 1, 'a native non-launcher parent supplies a concrete report');
for (const patch of [{ startTime: '' }, { startTime: 'invalid' }, { startTime: '2026' }, { ageSeconds: NaN }, { ageSeconds: 1 }]) {
  assert.equal(planFor([{ ...first, ...patch }]).findings.keepaliveOrphans, 0);
}
for (const rows of [[], [first, first], [{ ...first, ppid: -1 }], [{ ...first, pid: -1 }], [{ ...first, ppid: first.pid }]]) {
  const invalid = planFor(rows); assert.equal(invalid.available, false); assert.deepEqual(invalid.actions, []);
}
const idle = { pid: 0, ppid: 0, name: 'System Idle Process', args: '' };
assert.equal(planFor([idle, first]).findings.keepaliveOrphans, 1, 'PID zero preserves presence but is never a target');
const duplicates = [10, 11, 12].map(pid => ({ ...entry(pid), args: 'node server.js --token=SYNTHETIC_NOT_A_CREDENTIAL' }));
const reports = planFor(duplicates).duplicateReports;
assert.equal(reports.length, 1); assert.equal(reports[0].count, 3); assert.equal(reports[0].commandDigest.length, 64);
assert.equal(JSON.stringify(reports).includes('SYNTHETIC_NOT_A_CREDENTIAL'), false);
assert.equal(JSON.stringify(reports).includes('server.js'), false);

let observations = 0, terminations = [];
const options = { policy, getInventory: async () => { observations += 1; return inventory([first, second]); },
  terminate: async pid => { terminations.push(pid); } };
const defer = async (action, patch = {}) => {
  const result = await applyHostCompanionTermination(action, { ...options, ...patch });
  assert.equal(result.applied, false); assert.equal(result.deferred, true); assert.deepEqual(terminations, []);
  assert.match(result.detail, /report-only/);
};
const legacyAction = { kind: HOST_COMPANION_TERMINATE_KIND, pid: first.pid, identity: first.identity };
for (const action of [null, {}, legacyAction, { ...legacyAction, kind: 'unexpected' }, { ...legacyAction, pid: -1 }]) await defer(action);
for (const invalid of [undefined, null, {}, { ...policy, hostCompanionOrphanGraceMinutes: NaN },
  { ...policy, hostCompanionOrphanGraceMinutes: '60' }, { ...policy, hostCompanionOrphanGraceMinutes: 1 },
  { ...policy, hostCompanionDuplicateInstanceLimit: 2.5 }]) {
  await defer(legacyAction, { policy: invalid });
  assert.equal((await applyHostCompanionAudit(plan, { apply: true, policy: invalid })).status, 'blocked');
  assert.throws(() => planHostCompanionCleanup({ inventory: inventory([first]), policy: invalid }), /validated policy/);
}
assert.equal(observations, 0, 'report-only replay never observes or signals');

const posixLine = '100 1 02:00:00 Mon Sep 21 00:00:00 2026 node keepalive.js --parent-pid 900';
const inspectPosix = text => inspectHostCompanionInventory({ platform: 'darwin', runCapture: async (_command, args) => {
  assert.ok(args.includes('pid=,ppid=,etime=,lstart=,args=')); return { ok: true, stdout: text };
} });
const observed = await inspectPosix(posixLine);
assert.equal(observed.available, true); assert.equal(observed.processes[0].ageSeconds, 7200);
assert.ok(observed.processes[0].startTime.includes('2026'));
for (const text of ['', `${posixLine}\n900 malformed-parent-row`, `${posixLine}\n${posixLine}`, posixLine.replace('02:00:00', '02:99:99')]) {
  const r = await inspectPosix(text); assert.equal(r.available, false); assert.deepEqual(r.processes, []);
}
for (const value of ['99:99', '2-03:04', '2-24:00:00', 'garbage']) assert.ok(Number.isNaN(parsePosixEtime(value)));
const inspectWindows = value => inspectHostCompanionInventory({ platform: 'win32', nowMs,
  runCapture: async () => ({ ok: true, stdout: JSON.stringify(value) }) });
const windowsRow = { ProcessId: 100, ParentProcessId: 1, Name: 'node.exe', CommandLine: first.args, CreationDate: first.startTime };
for (const created of [first.startTime, `/Date(${nowMs - 7200000})/`]) {
  const r = await inspectWindows([{ ...windowsRow, CreationDate: created },
    { ProcessId: 0, ParentProcessId: 0, Name: 'System Idle Process', CommandLine: null, CreationDate: null }]);
  assert.equal(r.available, true); assert.equal(r.processes[0].ageSeconds, 7200);
  assert.equal(planFor(r.processes).findings.keepaliveOrphans, 1);
  assert.equal(planFor(r.processes).actions.length, 0);
}
for (const rows of [[windowsRow, windowsRow], [{ ...windowsRow, ParentProcessId: undefined }], [null], []]) {
  assert.equal((await inspectWindows(rows)).available, false);
}
const missingTime = await inspectWindows({ ...windowsRow, CreationDate: 'unsupported-date' });
assert.equal(missingTime.available, true, 'unknown creation time does not erase a known parent PID');
assert.equal(planFor(missingTime.processes).actions.length, 0);

for (const integrated of [false, true]) {
  let captures = 0; const sent = [];
  const legacyPlan = { ...plan, actions: [legacyAction] };
  const getInventory = async () => { captures += 1; return inventory([first, second]); };
  const terminate = pid => { sent.push(pid); };
  const result = integrated ? await applyIdleResourcePlan({ ...legacyPlan, policy, processSlots: { startAllowed: true } }, { apply: true }, {
    runCapture: async () => { throw new Error('unexpected native command'); }, memorySnapshot: async () => { throw new Error('unexpected pressure observation'); },
    inspectCompanionInventory: getInventory, terminateCompanion: terminate,
  }) : await applyHostCompanionAudit(legacyPlan, { apply: true, policy, getInventory, terminate });
  assert.equal(captures, 0, 'saved legacy actions cannot revive process observation');
  assert.deepEqual(sent, []); assert.equal(result.status, 'deferred');
  assert.equal(result.results[0].deferred, true);
}
assert.equal((await applyIdleResourcePlan({ ...plan }, { apply: false })).status, 'dry-run');
assert.equal((await applyIdleResourcePlan({ ...plan }, { apply: true })).status, 'blocked', 'missing required maintenance adapters cannot cause native operations');
const blocked = await applyHostCompanionAudit(plan, { apply: true, policy: {}, getInventory: async () => { throw new Error('unexpected observation'); } });
assert.equal(blocked.status, 'blocked');
const source = await fs.readFile(new URL('./idle-resource-maintenance.mjs', import.meta.url), 'utf8');
const exitStart = source.indexOf("  if (['fail', 'partial'].includes(result.status)");
const stub = { exitCode: 0 };
new Function('result', 'process', source.slice(exitStart, source.indexOf('\n}', exitStart)))(blocked, stub);
assert.equal(stub.exitCode, 75, 'standalone blocked cleanup cannot report a successful CLI exit');
console.log('host companion boundary selftest: PASS (synthetic inventory, report-only apply)');
