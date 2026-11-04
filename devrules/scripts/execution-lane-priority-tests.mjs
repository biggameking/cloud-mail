// Queue priority, cooperative yield and weighted occupancy; no tests run on import.
import assert from 'node:assert/strict';
import { emptyExecutionLaneRegistry, planExecutionLaneMutation } from './devrules-lib/execution-lane-registry.mjs';
import { at, mutate, identity, priority, wakeIdentity } from './execution-lane-registry-test-support.mjs';

import { compareExecutionLaneQueuePriority, executionLaneOccupancySnapshot } from './devrules-lib/execution-lane-queue.mjs';

export function testPriorityAdmissionAndCooperativeYield() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('ordinary', 'ordinary-task', 'ordinary:a', 1), priority: priority(6),
  }, 0);
  [registry, result] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('critical', 'critical-task', 'critical:a'), priority: priority(10),
  }, 1);
  assert.equal(result.startAllowed, false);
  assert.equal(result.yieldRequests.length, 1, 'a critical waiter must request one lower-priority owner to yield safely');
  assert.equal(registry.entries.find((entry) => entry.projectId === 'ordinary').yieldRequest.requesterProjectId, 'critical');

  [registry, result] = mutate(registry, 'lane-heartbeat', {
    ...identity('ordinary', 'ordinary-task', 'ordinary:a'), priority: priority(6),
  }, 2);
  assert.equal(result.yieldRequested, true, 'heartbeat must surface the cooperative yield request to the active owner');

  [registry, result] = mutate(registry, 'lane-yield', {
    ...identity('ordinary', 'ordinary-task', 'ordinary:a'), priority: priority(6),
  }, 3);
  assert.equal(result.resumeCandidates.length, 1);
  assert.equal(result.resumeCandidates[0].projectId, 'critical');
  assert.equal(registry.entries.find((entry) => entry.projectId === 'ordinary').state, 'queued');
  assert.equal(registry.entries.find((entry) => entry.projectId === 'critical').state, 'ready');
}

export function testLiveCapacityExpansionPrecedesYield() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('ordinary', 'ordinary-task', 'ordinary:elastic', 1), priority: priority(6),
  }, 10);
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('critical', 'critical-task', 'critical:elastic', 2), priority: priority(10),
  }, 11);
  assert.equal(result.startAllowed, true, 'healthy live capacity must expand before asking another owner to yield');
  assert.equal(result.yieldRequests.length, 0);
  assert.equal(registry.entries.filter((entry) => entry.state === 'active').length, 2);
}

export function testReconcileBackfillsPriorityYieldForExistingQueue() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('ordinary', 'ordinary-task', 'ordinary:migrated', 1), priority: priority(4),
  }, 10);
  [registry] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('lower', 'lower-task', 'lower:migrated'), priority: priority(5),
  }, 11);
  [registry] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('higher', 'higher-task', 'higher:migrated'), priority: priority(7),
  }, 12);
  registry = {
    ...registry,
    entries: registry.entries.map((entry) => {
      if (entry.projectId !== 'ordinary') return entry;
      const next = { ...entry };
      delete next.yieldRequest;
      return next;
    }),
  };

  let result;
  [registry, result] = mutate(registry, 'lane-reconcile', {
    lane: 'ios-heavy', readyReservationMinutes: 10,
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'memory-headroom-below-one-unit' },
  }, 13);
  assert.equal(result.yieldRequests.length, 1, 'watchdog reconcile must backfill a safe-yield request for a queue created before priority scheduling');
  assert.equal(result.yieldRequests[0].requesterProjectId, 'higher');
  assert.equal(registry.entries.find((entry) => entry.projectId === 'ordinary').yieldRequest.requesterProjectId, 'higher');

  const unchanged = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy', readyReservationMinutes: 10,
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'memory-headroom-below-one-unit' },
  }, at(14));
  assert.equal(unchanged.mutates, false, 'an already backfilled safe-yield request must remain idempotent');
  assert.equal(unchanged.yieldRequests.length, 0);
}

export function testCancelledWaiterClearsYieldRequest() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('ordinary', 'ordinary-task', 'ordinary:cancel', 1), priority: priority(6),
  }, 12);
  [registry] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('critical', 'critical-task', 'critical:cancel'), priority: priority(10),
  }, 13);
  assert(registry.entries.find((entry) => entry.projectId === 'ordinary').yieldRequest);
  [registry] = mutate(registry, 'lane-release', {
    ...identity('critical', 'critical-task', 'critical:cancel'), priority: priority(10), outcome: 'cancelled',
  }, 14);
  assert.equal(registry.entries.find((entry) => entry.projectId === 'ordinary').yieldRequest, undefined);
}

export function testPriorityOrderBeatsFifo() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('owner', 'owner-task', 'owner:priority', 1), priority: priority(6),
  }, 20);
  [registry] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('older-eight', 'older-task', 'older:priority'), priority: priority(8),
  }, 21);
  [registry] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('critical', 'critical-task', 'critical:priority'), priority: priority(10),
  }, 22);
  [registry, result] = mutate(registry, 'lane-release', {
    ...identity('owner', 'owner-task', 'owner:priority'), outcome: 'passed',
  }, 23);
  assert.equal(result.resumeCandidates[0].projectId, 'critical', 'critical priority must overtake an older ordinary waiter');
}

export function testWaitingAgeAndLifecycleBands() {
  const timestamp = '2026-08-09T12:00:00.000Z';
  const aged = { sequence: 1, requestedAt: '2026-08-08T06:00:00.000Z', priority: priority(4) };
  const freshEight = { sequence: 2, requestedAt: '2026-08-09T12:00:00.000Z', priority: priority(8) };
  assert(compareExecutionLaneQueuePriority(aged, freshEight, timestamp) < 0, 'bounded waiting age must let old ordinary work catch up without crossing reserved bands');
  const launched = { sequence: 3, requestedAt: timestamp, priority: priority(4, { lifecycle: 'launched' }) };
  assert(compareExecutionLaneQueuePriority(launched, freshEight, timestamp) < 0, 'a launched project must outrank an unlaunched ordinary project');
  const critical = { sequence: 4, requestedAt: timestamp, priority: priority(10) };
  assert(compareExecutionLaneQueuePriority(critical, launched, timestamp) < 0, 'forced critical priority must remain above launched projects');
}

export function testObservedHeavyOccupancyAndExpiredProjection() {
  const registry = {
    ...emptyExecutionLaneRegistry(),
    entries: [
      {
        ...identity('registered', 'active-task', 'active-v1'), state: 'active', sequence: 1,
        requestedAt: at(0).toISOString(), activatedAt: at(0).toISOString(), readyAt: '', lastHeartbeatAt: at(0).toISOString(),
      },
      {
        ...identity('stale', 'ready-task', 'ready-v1'), state: 'ready', sequence: 2,
        requestedAt: at(0).toISOString(), activatedAt: '', readyAt: at(0).toISOString(), lastHeartbeatAt: '',
        reservationExpiresAt: at(1).toISOString(), reservationId: 'stale', wakeState: 'armed',
      },
    ],
  };
  const snapshot = executionLaneOccupancySnapshot(registry, 'ios-heavy', at(2).toISOString(), 60_000, {
    observedHeavyCount: 2,
    processInventoryAvailable: true,
  });
  assert.deepEqual(snapshot, {
    registeredActiveCount: 1,
    readyReservationCount: 0,
    expiredReadyCount: 1,
    observedHeavyCount: 2,
    foreignHeavyCount: 1,
    effectiveOccupiedCount: 2,
    processInventoryAvailable: true,
  });
}

export function testWeightedOccupancyAndAdmission() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('archive', 'archive-task', 'archive:a', 3),
    resourceWeight: 2, workloadKind: 'xcode-archive',
  }, 0);
  assert.equal(registry.entries[0].resourceWeight, 2);
  assert.equal(registry.entries[0].workloadKind, 'xcode-archive');
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('build', 'build-task', 'build:a', 3),
    resourceWeight: 1, workloadKind: 'xcode-build',
  }, 1);
  assert.equal(result.startAllowed, true, 'a weight-one build must fit beside a weight-two archive in capacity three');
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('test', 'test-task', 'test:a', 3),
    resourceWeight: 1, workloadKind: 'xcode-test',
  }, 2);
  assert.equal(result.startAllowed, false, 'weighted occupancy must close admission after all capacity units are consumed');
}

export function testTwentyFourGiBThreeBuildBudget() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  for (let index = 1; index <= 3; index += 1) {
    [registry, result] = mutate(registry, 'lane-claim', {
      ...identity(`build-${index}`, `build-task-${index}`, `build-${index}:a`, 6),
      resourceWeight: 2, workloadKind: 'xcode-build', waitMode: 'local',
    }, index);
    assert.equal(result.startAllowed, true, `weight-two build ${index} must fit in the six-unit device budget`);
  }
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('build-4', 'build-task-4', 'build-4:a', 6),
    resourceWeight: 2, workloadKind: 'xcode-build', waitMode: 'local',
  }, 4);
  assert.equal(result.startAllowed, false);
  assert.equal(result.state, 'queued-resource');
  assert.equal(executionLaneOccupancySnapshot(registry, 'ios-heavy', at(4).toISOString(), 180_000).registeredActiveCount, 6);
}

export function testLocalWaitersRespectPriorityAndWeight() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', { ...identity('owner', 'owner-task', 'owner:a', 1), resourceWeight: 1 }, 0);
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('ordinary', 'ordinary-task', 'ordinary:a'), resourceWeight: 1, waitMode: 'local', priority: priority(4),
    waiterPid: 1001, waiterExecutable: '/usr/bin/node',
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'capacity-full' },
  }, 1);
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('critical', 'critical-task', 'critical:a'), resourceWeight: 1, waitMode: 'local', priority: priority(9),
    waiterPid: 1002, waiterExecutable: '/usr/bin/node',
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'capacity-full' },
  }, 2);
  [registry] = mutate(registry, 'lane-release', {
    ...identity('owner', 'owner-task', 'owner:a'), outcome: 'passed',
    resourceAdmission: { capacity: 1, startAllowed: true },
  }, 3);
  assert.equal(registry.entries.every((entry) => entry.state === 'queued'), true, 'local waiters must not receive detached ready reservations');
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('ordinary', 'ordinary-task', 'ordinary:a'), resourceWeight: 1, waitMode: 'local', priority: priority(4),
    waiterPid: 1001, waiterExecutable: '/usr/bin/node',
    resourceAdmission: { capacity: 1, startAllowed: true },
  }, 4);
  assert.equal(result.startAllowed, false, 'lower-priority waiter must not win by reaching the lock first');
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('critical', 'critical-task', 'critical:a'), resourceWeight: 1, waitMode: 'local', priority: priority(9),
    waiterPid: 1002, waiterExecutable: '/usr/bin/node',
    resourceAdmission: { capacity: 1, startAllowed: true },
  }, 5);
  assert.equal(result.startAllowed, true);
}

