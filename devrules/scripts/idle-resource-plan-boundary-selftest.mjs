#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { withMaintenanceEvidence } from './devrules-lib/idle-resource-plan-gates.mjs';
import { applyIdleResourcePlan } from './devrules-lib/idle-resource-apply.mjs';
import { renderIdleResourceResult } from './devrules-lib/idle-resource-render.mjs';
import { planHostCompanionCleanup } from './devrules-lib/host-companion-process-audit.mjs';

const families = [['managedProcesses', 'cleanManagedProcesses'], ['taskArtifacts', 'cleanTaskArtifacts'], ['hostCompanion', 'cleanHostCompanionProcesses']];
const base = { command: 'apply', platform: 'synthetic', roots: [], actions: [], processSlots: { startAllowed: true }, policy: {} };
let nativeCalls = 0;
const unexpectedNative = async () => { nativeCalls += 1; throw new Error('unexpected native operation'); };
const adapters = { runCapture: unexpectedNative, memorySnapshot: unexpectedNative };
const source = await fs.readFile(new URL('./idle-resource-maintenance.mjs', import.meta.url), 'utf8');
const exitStart = source.indexOf("  if (['fail', 'partial'].includes(result.status)");
const exitPolicy = new Function('result', 'process', source.slice(exitStart, source.indexOf('\n}', exitStart)));
const exitFor = result => { const process = { exitCode: 0 }; exitPolicy(result, process); return process.exitCode; };
for (const [owner, enabled] of families) {
  const plan = { ...base, policy: { [enabled]: true }, [owner]: { available: false, error: 'synthetic audit unavailable', actions: [] } };
  const assessed = withMaintenanceEvidence(plan);
  assert.deepEqual(assessed.deferredChecks, [{ owner, reason: 'synthetic audit unavailable' }]);
  assert.equal(Object.hasOwn(plan, 'deferredChecks'), false, 'evidence annotation preserves input');
  for (const command of ['plan', 'pressure', 'apply']) {
    const applied = await applyIdleResourcePlan({ ...plan, command }, { apply: true }, adapters);
    assert.equal(applied.status, 'deferred'); assert.deepEqual(applied.results, []); assert.equal(exitFor(applied), 75);
    const rendered = renderIdleResourceResult(applied, { formatBytes: String });
    assert.match(rendered, /DEFERRED/); assert.ok(rendered.includes(`Audit deferred: ${owner}: synthetic audit unavailable`));
    const dry = await applyIdleResourcePlan({ ...plan, command }, { apply: false }, adapters);
    assert.equal(dry.status, 'dry-run'); assert.equal(dry.applied, false); assert.deepEqual(dry.deferredChecks, assessed.deferredChecks);
    assert.equal(exitFor(dry), 0, 'read-only planning retains its command exit semantics and exposes deferred checks');
  }
  assert.equal(withMaintenanceEvidence({ ...base, policy: { [enabled]: true } }).deferredChecks[0].owner, owner);
  const disabled = { ...plan, policy: { [enabled]: false } };
  assert.strictEqual(withMaintenanceEvidence(disabled), disabled);
  assert.equal((await applyIdleResourcePlan(disabled, { apply: true }, adapters)).status, 'pass');
  const complete = { ...plan, [owner]: { available: true, actions: [] } };
  assert.strictEqual(withMaintenanceEvidence(complete), complete, 'complete results keep their original shape');
  assert.equal((await applyIdleResourcePlan(complete, { apply: true }, adapters)).status, 'pass');
  assert.deepEqual(withMaintenanceEvidence({ ...complete, deferredChecks: [{ owner, reason: 'outdated' }] }), complete);
}
const pressure = { ...base, command: 'pressure', policy: { cleanHostCompanionProcesses: true }, hostCompanion: { available: true, actions: [] } };
assert.strictEqual(withMaintenanceEvidence(pressure), pressure, 'pressure mode does not require disabled full-scan families');
const allMissing = withMaintenanceEvidence({ ...base, policy: Object.fromEntries(families.map(([, flag]) => [flag, true])) });
assert.deepEqual(allMissing.deferredChecks.map(x => x.owner), families.map(x => x[0]));
const summaryStart = source.indexOf('    const summary = {');
const summarize = new Function('result', `${source.slice(summaryStart, source.indexOf('\n    };', summaryStart) + 7)}\nreturn summary;`);
assert.deepEqual(summarize(allMissing).deferredChecks, allMissing.deferredChecks, 'scheduler logs retain the exact deferred checks');
assert.equal(Object.hasOwn(summarize(base), 'deferredChecks'), false, 'complete scheduler records retain their shape');
assert.equal((await applyIdleResourcePlan({ ...allMissing, processSlots: { startAllowed: false } }, { apply: true }, adapters)).status, 'blocked');
const partial = await applyIdleResourcePlan({ ...allMissing, actions: [{ kind: 'unknown' }] }, { apply: true }, adapters);
assert.equal(partial.status, 'partial'); assert.equal(exitFor(partial), 1, 'actual action failure keeps precedence over incomplete audit evidence');

const child = { pid: 100, ppid: 1, name: 'node', args: 'node keepalive.js --parent-pid 900',
  startTime: '2026-09-21T00:00:00Z', ageSeconds: 7200 };
const inventory = { available: true, processes: [child] };
const policy = { cleanHostCompanionProcesses: true, cleanManagedProcesses: true,
  hostCompanionOrphanGraceMinutes: 60, hostCompanionDuplicateWarnAgeMinutes: 60, hostCompanionDuplicateInstanceLimit: 2 };
const host = planHostCompanionCleanup({ inventory, policy });
const independent = { ...base, policy, hostCompanion: host,
  managedProcesses: { available: false, error: 'synthetic registry unavailable', actions: [] }, actions: host.actions };
const sent = [];
const result = await applyIdleResourcePlan(independent, { apply: true }, { ...adapters,
  inspectCompanionInventory: async () => inventory, terminateCompanion: pid => sent.push(pid) });
assert.equal(host.findings.keepaliveOrphans, 1); assert.equal(host.orphanReports.length, 1);
assert.deepEqual(host.actions, [], 'command heuristics remain report-only without registered ownership');
assert.deepEqual(sent, [], 'report-only companion findings never signal a process');
assert.deepEqual(result.results, []); assert.equal(result.status, 'deferred');
assert.deepEqual(result.deferredChecks.map(x => x.owner), ['managedProcesses']);
assert.equal(nativeCalls, 0);
console.log('idle resource plan boundary selftest: PASS (synthetic child audits, report-only companion findings)');
