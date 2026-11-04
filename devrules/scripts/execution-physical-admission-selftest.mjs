import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { evaluatePhysicalExecutionCapacity } from './devrules-lib/execution-resource-capacity.mjs';
import { emptyExecutionLaneRegistry, planExecutionLaneMutation } from './devrules-lib/execution-lane-registry.mjs';
import { executionLaneAdmissionFence } from './devrules-lib/execution-lane-queue.mjs';
import { shareHeavyObservation, inspectHeavyLaneAdmission } from './devrules-lib/execution-heavy-admission.mjs';
const now = new Date('2026-09-05T10:00:10.000Z');
const healthy = { memory: { totalBytes: 24 * 1024 ** 3, samples: [50], pressure: false }, processSlots: { available: true, startAllowed: true } };
const evaluate = data => evaluatePhysicalExecutionCapacity({ ...healthy, safeConcurrency: 3, ...data });
assert.equal(evaluate({ activePhases: 3 }).reason, 'exploration-soft-overcommit');
assert.equal(evaluate({ activePhases: 4 }).startAllowed, false);
assert.equal(evaluate({ activePhases: 2, memory: { ...healthy.memory, samples: [10], pressure: true } }).startAllowed, true, 'warning is soft');
assert.equal(evaluate({ activePhases: 0, memory: { ...healthy.memory, samples: [2], pressure: true } }).hardBlocked, true);
assert.equal(evaluate({ activePhases: 0, criticalIo: true }).hardBlocked, true);
assert.equal(evaluate({ activePhases: 0, telemetryAvailable: false }).reason, 'degraded-serial-progress');
assert.equal(evaluate({ activePhases: 1, telemetryAvailable: false }).startAllowed, false);
let registry = emptyExecutionLaneRegistry();
const snapshot = { ...evaluate({ activePhases: 0 }), observedAt: now.toISOString(), admissionFence: executionLaneAdmissionFence(registry, 'ios-heavy') };
const input = { lane: 'ios-heavy', projectId: 'P1', taskId: 'T1', attemptKey: 'a', resourceWeight: 4, resourceAdmission: snapshot };
const first = planExecutionLaneMutation(registry, 'lane-claim', input, now);
assert.equal(first.startAllowed, true);
registry = first.registry;
const raced = planExecutionLaneMutation(registry, 'lane-claim', { ...input, projectId: 'P2', taskId: 'T2' }, now);
assert.equal(raced.startAllowed, false, 'one shared pre-start snapshot cannot admit the next claimant');
assert.match(raced.reason, /snapshot changed/);
const saturate = { ...evaluate({ activePhases: 4 }), observedAt: now.toISOString(), admissionFence: executionLaneAdmissionFence(registry, 'ios-heavy') };
const escape = planExecutionLaneMutation(registry, 'lane-claim', { ...input, projectId: 'P2', taskId: 'T2', resourceAdmission: saturate, priority: { score: 10, bandRank: 40, source: 'manual', lifecycle: 'development', band: 'critical' } }, now);
assert.equal(escape.startAllowed, true);
assert.equal(escape.entry.admissionKind, 'priority-escape');
const again = planExecutionLaneMutation(escape.registry, 'lane-claim', { ...input, projectId: 'P3', taskId: 'T3', resourceAdmission: { ...saturate, admissionFence: executionLaneAdmissionFence(escape.registry, 'ios-heavy') }, priority: { score: 10, bandRank: 40, source: 'manual', lifecycle: 'development', band: 'critical' } }, now);
assert.equal(again.startAllowed, false, 'only one priority escape may occupy a heavy phase');
const critical = planExecutionLaneMutation(registry, 'lane-claim', { ...input, projectId: 'critical', taskId: 'critical', resourceAdmission: { ...saturate, hardBlocked: true, reason: 'critical-memory-pressure' }, priority: { score: 10, bandRank: 40, source: 'manual', lifecycle: 'development', band: 'critical' } }, now);
assert.equal(critical.startAllowed, false, 'priority never bypasses confirmed critical danger');
const compatibility = await inspectHeavyLaneAdmission({ executionLane: 'ios-heavy', readyReservationMinutes: 3, resourceWeight: 2 }, {
  readLaneRegistry: async () => ({ available: true, registry: emptyExecutionLaneRegistry() }),
  inspectProcessSlots: async () => healthy.processSlots,
  collectMemory: async () => healthy.memory,
  inspectBuild: async () => ({ available: true, processes: [] }),
});
assert.equal(compatibility.model, 'weighted-compatibility', 'unqualified pilot never becomes the default');
assert.equal(compatibility.recheckMs, 60000, 'default does not incur high frequency pilot sampling');
const reverted = planExecutionLaneMutation({ ...registry, entries: registry.entries.map(e => ({ ...e, resourcePhase: { state: 'idle', observedAt: now.toISOString() } })) }, 'lane-reconcile', { lane: 'ios-heavy', resourceAdmission: compatibility }, now);
assert(reverted.registry.entries.every(e => !e.resourceModel && !e.resourcePhase), 'turning the pilot off restores weight accounting without discarding ownership');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shared-heavy-observation-'));
try {
  let captures = 0;
  const collect = async () => { captures++; return [{ available: true }, {}, { available: true, processes: [] }, null]; };
  const file = path.join(dir, 'observation.json');
  const observations = await Promise.all(Array.from({ length: 5 }, () => shareHeavyObservation(file, collect)));
  assert.equal(captures, 1, 'five waiters share one device observation');
  assert(observations.every(o => o.observedAt === observations[0].observedAt));
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).schemaVersion, 1);
  if (process.platform !== 'win32') assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  let windowsCaptures = 0;
  const windowsFile = path.join(dir, 'windows-resource-observation.json');
  const firstWindows = await shareHeavyObservation(windowsFile, async () => [{ available: true, sequence: ++windowsCaptures }], { maxAgeMs: 10_000, sampleCount: 1 });
  const cachedWindows = await shareHeavyObservation(windowsFile, async () => [{ available: true, sequence: ++windowsCaptures }], { maxAgeMs: 10_000, sampleCount: 1 });
  assert.equal(windowsCaptures, 1, 'slow Windows resource evidence is reused during one phase transition');
  assert.equal(cachedWindows.samples[0].sequence, firstWindows.samples[0].sequence);
} finally { await fs.rm(dir, { recursive: true, force: true }); }
console.log('PASS physical admission: soft warnings, critical denial, bounded burst, one escape, one start per snapshot, five-waiter sharing');
