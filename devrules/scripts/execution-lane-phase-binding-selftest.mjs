#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { emptyExecutionLaneRegistry, planExecutionLaneMutation, readExecutionLaneRegistry, runExecutionLaneCommand } from './devrules-lib/execution-lane-registry.mjs';
import { executionLanePhaseObservations, reconcileExecutionLanePhases, executionLaneEntryOccupancy } from './devrules-lib/execution-lane-queue.mjs';

const at = seconds => new Date(Date.UTC(2026, 8, 20, 8, 0, seconds));
const active = {
  lane: 'ios-heavy', projectId: 'fixture', taskId: 'controller', attemptKey: 'fixture:a',
  state: 'active', sequence: 1, requestedAt: at(0).toISOString(), activatedAt: at(0).toISOString(),
  readyAt: '', lastHeartbeatAt: at(0).toISOString(), resourceWeight: 2,
  processIdentity: { pid: 40000, processGroupId: 40000, executable: '/usr/bin/node', boundAt: at(0).toISOString() },
  resourcePhase: { state: 'idle', observedAt: at(15).toISOString(), quietSince: at(12).toISOString(), samples: 3, startTime: 'old-birth' },
};
const registry = { ...emptyExecutionLaneRegistry(), nextSequence: 2, capacities: { 'ios-heavy': 2 }, entries: [active] };
const observations = executionLanePhaseObservations(registry, active.lane, { available: true, processes: [] }, at(16).toISOString());
const bindInput = { lane: active.lane, projectId: active.projectId, taskId: active.taskId, attemptKey: active.attemptKey,
  pid: 40000, processGroupId: 40000, executable: '/usr/bin/node', controllerPid: 39999, controllerExecutable: '/usr/bin/node' };
const rebound = planExecutionLaneMutation(registry, 'lane-bind', bindInput, at(17));
assert.equal(rebound.entry.resourcePhase, undefined, 'rebind must discard the previous process phase before admitting new work');
assert.equal(executionLaneEntryOccupancy(rebound.entry), 2);
const next = planExecutionLaneMutation(rebound.registry, 'lane-claim', {
  lane: active.lane, projectId: 'other', taskId: 'build', attemptKey: 'other:b', resourceWeight: 2,
  resourceAdmission: { capacity: 2, startAllowed: true },
}, at(18));
assert.equal(next.startAllowed, false, 'a newly bound heavy process must occupy its lease until fresh observations prove otherwise');

const reconcile = (entry, evidence = observations, seconds = 18) => {
  const current = { ...registry, entries: [entry] };
  return { current, result: reconcileExecutionLanePhases(current, active.lane, evidence, at(seconds).toISOString()) };
};
for (const change of [
  { boundAt: at(17).toISOString() }, { executable: '/usr/bin/java' }, { processGroupId: 40001 },
  { controllerPid: 39999, controllerExecutable: '/usr/bin/node' },
]) {
  const { current, result } = reconcile({ ...active, processIdentity: { ...active.processIdentity, ...change } });
  assert.equal(result, current, `stale phase must not attach to a changed binding: ${JSON.stringify(change)}`);
}
for (const key of ['attemptId', 'dependencyDigest']) {
  const old = { ...active, attemptId: `sha256:${'a'.repeat(64)}`, dependencyDigest: `sha256:${'b'.repeat(64)}` };
  const evidence = executionLanePhaseObservations({ ...registry, entries: [old] }, old.lane, { available: true, processes: [] }, at(16).toISOString());
  const { current, result } = reconcile({ ...old, [key]: `sha256:${'c'.repeat(64)}` }, evidence);
  assert.equal(result, current, `different ${key} must not reuse the previous attempt's phase`);
  assert.equal(reconcile(old, evidence).result.entries[0].resourcePhase.state, 'released');
}
for (const evidence of [
  observations.map(o => ({ ...o, lane: 'other' })),
  observations.map(({ processIdentity, ...legacy }) => legacy),
]) {
  const { current, result } = reconcile(active, evidence);
  assert.equal(result, current, 'another lane or unbound legacy evidence cannot change current occupancy');
}
const reordered = observations.map(o => ({ ...o, processIdentity: Object.fromEntries(Object.entries(active.processIdentity).reverse()) }));
assert.equal(reconcile(active, reordered).result.entries[0].resourcePhase.state, 'released');
const freshlyBound = { ...active, processIdentity: { ...active.processIdentity, boundAt: at(17).toISOString() }, resourcePhase: undefined };
const preBindingSample = executionLanePhaseObservations({ ...registry, entries: [freshlyBound] }, active.lane, { available: true, processes: [] }, at(16).toISOString());
assert.equal(reconcile(freshlyBound, preBindingSample).result.entries[0].resourcePhase, undefined, 'a cached inventory sampled before the binding cannot prove its phase');
const unbound = { ...active, processIdentity: undefined, resourcePhase: undefined };
const unboundObservation = executionLanePhaseObservations({ ...registry, entries: [unbound] }, active.lane, { available: true, processes: [] }, at(16).toISOString());
assert.equal(reconcile(unbound, unboundObservation).result.entries[0].resourcePhase.state, 'unknown', 'matching unbound observations preserve existing unknown semantics');
const mutable = structuredClone(active);
const detached = executionLanePhaseObservations({ ...registry, entries: [mutable] }, active.lane, { available: true, processes: [] }, at(16).toISOString());
mutable.processIdentity.boundAt = at(17).toISOString();
assert.equal(reconcile(mutable, detached).result.entries[0].resourcePhase.state, 'idle', 'observation retains the binding at collection');

// A yielded attempt starts a new heavy phase when admitted again. Exercise all
// activation branches and both existing occupancy models, with real planner
// yield/reconcile/claim transitions rather than manufactured ready results.
const basePriority = { score: 4, bandRank: 10, source: 'activity', lifecycle: 'development', band: 'standard' };
for (const model of ['weighted', 'physical-concurrency-v1']) for (const branch of ['local-queued', 'legacy-queued', 'ready']) {
  const capacity = model === 'weighted' ? 2 : 1;
  const admission = { capacity, startAllowed: true, ...(model === 'weighted' ? {} : { model }) };
  const wakeTarget = { surface: 'codex', sessionId: '019fe078-bfdb-7b42-9765-84e42e921a75', cwd: '/fixture', commandPath: '/fixture/codex' };
  const old = { ...active, priority: basePriority, waitMode: branch === 'local-queued' ? 'local' : 'dispatch',
    ...(model === 'weighted' ? {} : { resourceModel: model }),
    ...(branch === 'ready' ? { wakeTarget } : {}),
    yieldRequest: { requestedAt: at(15).toISOString(), requesterProjectId: 'high', requesterTaskId: 'task', requesterAttemptKey: 'high:a',
      requesterPriority: { ...basePriority, score: 10, bandRank: 40 } },
  };
  const identity = { lane: old.lane, projectId: old.projectId, taskId: old.taskId, attemptKey: old.attemptKey,
    waitMode: old.waitMode, priority: basePriority, resourceWeight: 2 };
  const original = { ...registry, capacities: { 'ios-heavy': capacity }, entries: [old] };
  const yielded = planExecutionLaneMutation(original, 'lane-yield', { ...identity, resourceAdmission: { ...admission, startAllowed: false } }, at(16));
  assert.equal(yielded.state, 'queued-resource');
  const waiting = branch === 'ready'
    ? planExecutionLaneMutation(yielded.registry, 'lane-reconcile', { lane: old.lane, resourceAdmission: admission }, at(17)).registry
    : yielded.registry;
  assert.equal(waiting.entries[0].state, branch === 'ready' ? 'ready' : 'queued');
  const resumed = planExecutionLaneMutation(waiting, 'lane-claim', { ...identity, resourceAdmission: admission }, at(18));
  assert.equal(resumed.startAllowed, true, `${model}/${branch}: exact owner resumes`);
  assert.equal(resumed.entry.processIdentity, undefined, `${model}/${branch}: resumed phase must not retain the prior heavy PID`);
  assert.equal(resumed.entry.resourcePhase, undefined, `${model}/${branch}: resumed phase must not inherit old idle evidence`);
  assert.equal(executionLaneEntryOccupancy(resumed.entry), capacity);
  assert.equal(resumed.entry.reservationId, undefined);
  const peer = planExecutionLaneMutation(resumed.registry, 'lane-claim', { lane: old.lane, projectId: 'peer', taskId: 'new',
    attemptKey: 'peer:b', resourceWeight: 2, resourceAdmission: admission }, at(19));
  assert.equal(peer.startAllowed, false, `${model}/${branch}: resumed work retains its admitted capacity before binding`);
  assert.equal(reconcileExecutionLanePhases(resumed.registry, old.lane, observations, at(19).toISOString()), resumed.registry);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lane-phase-binding-'));
try {
  const filePath = path.join(root, 'lanes.json'), priorityFile = path.join(root, 'priorities.json');
  await fs.writeFile(filePath, JSON.stringify(registry));
  const options = { filePath, priorityFile, apply: true, lane: active.lane };
  const originalOpen = fs.open;
  let intercepted = false, boundBytes;
  fs.open = async (...args) => {
    if (!intercepted && args[0] === `${filePath}.lock` && args[1] === 'wx') {
      intercepted = true;
      const bound = await runExecutionLaneCommand({ ...options, ...bindInput, command: 'lane-bind', now: at(17) });
      assert.equal(bound.applied, true);
      boundBytes = await fs.readFile(filePath, 'utf8');
    }
    return originalOpen(...args);
  };
  try {
    const raced = await runExecutionLaneCommand({ ...options, command: 'lane-reconcile', now: at(18),
      resourceAdmission: { capacity: 2, startAllowed: true, phaseObservations: observations },
    });
    assert.equal(intercepted, true, 'bind must occur between initial planning and lock acquisition');
    assert.equal(raced.applied, false, 'locked replan must reject observations for the prior binding');
    assert.equal(await fs.readFile(filePath, 'utf8'), boundBytes);
  } finally { fs.open = originalOpen; }
  const current = (await readExecutionLaneRegistry({ filePath })).registry;
  const fresh = executionLanePhaseObservations(current, active.lane, { available: true, processes: [
    { pid: 40000, pgid: 40000, name: 'node', startTime: 'new-birth', cpuPercent: 80, cpuTimeSeconds: 2 },
  ] }, at(19).toISOString());
  assert.equal(fresh[0].phase.state, 'active', 'old process birth/counters must not leak into the new sample');
  const dryRun = await runExecutionLaneCommand({ ...options, apply: false, command: 'lane-reconcile', now: at(20),
    resourceAdmission: { capacity: 2, startAllowed: true, phaseObservations: fresh },
  });
  assert.equal(dryRun.applied, false);
  assert.equal(await fs.readFile(filePath, 'utf8'), boundBytes);
  const accepted = await runExecutionLaneCommand({ ...options, command: 'lane-reconcile', now: at(20),
    resourceAdmission: { capacity: 2, startAllowed: true, phaseObservations: fresh },
  });
  assert.equal(accepted.applied, true);
  assert.equal((await readExecutionLaneRegistry({ filePath })).registry.entries[0].resourcePhase.state, 'active');
} finally { await fs.rm(root, { recursive: true, force: true }); }
console.log('execution lane phase binding selftest: PASS');
