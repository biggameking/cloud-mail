// Exact ready reservations, waiter liveness and legacy queue recovery; no tests run on import.
import assert from 'node:assert/strict';
import { emptyExecutionLaneRegistry, planExecutionLaneMutation } from './devrules-lib/execution-lane-registry.mjs';
import { at, mutate, identity, priority, wakeIdentity } from './execution-lane-registry-test-support.mjs';
import { executionLaneOccupancySnapshot } from './devrules-lib/execution-lane-queue.mjs';

export function testCapacityReconcileAndBoundedWakeReservations() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', identity('owner', 'owner-task', 'owner:a', 1), 30);
  [registry] = mutate(registry, 'lane-claim', wakeIdentity('first', 'first-task', 'first:a'), 31);
  [registry] = mutate(registry, 'lane-claim', wakeIdentity('second', 'second-task', 'second:a'), 32);

  [registry, result] = mutate(registry, 'lane-reconcile', {
    lane: 'ios-heavy', readyReservationMinutes: 10,
    resourceAdmission: { capacity: 3, startAllowed: true, reason: 'resource-capacity-available' },
  }, 33);
  assert.equal(result.resumeCandidates.length, 2, 'capacity growth must promote every newly available FIFO slot');
  assert.deepEqual(result.resumeCandidates.map((entry) => entry.taskId), ['first-task', 'second-task']);
  assert(result.resumeCandidates.every((entry) => entry.reservationId && entry.reservationExpiresAt));
  assert(registry.entries.filter((entry) => entry.state === 'ready').every((entry) => entry.wakeState === 'armed'));

  const unchanged = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy', readyReservationMinutes: 10,
    resourceAdmission: { capacity: 3, startAllowed: true, reason: 'resource-capacity-available' },
  }, at(33));
  assert.equal(unchanged.mutates, false, 'an unchanged reconcile must not rewrite the registry');
  assert.equal(unchanged.resumeCandidates.length, 0, 'an unchanged reconcile must not redispatch ready work');

  const first = result.resumeCandidates[0];
  [registry, result] = mutate(registry, 'lane-wake-dispatch', {
    ...identity(first.projectId, first.taskId, first.attemptKey),
    reservationId: first.reservationId,
    dispatchAttemptId: 'dispatch-first',
  }, 34);
  assert.equal(result.entry.wakeState, 'dispatching');
  [registry, result] = mutate(registry, 'lane-wake-dispatched', {
    ...identity(first.projectId, first.taskId, first.attemptKey),
    reservationId: first.reservationId,
    dispatchAttemptId: 'dispatch-first',
  }, 35);
  assert.equal(result.entry.wakeState, 'dispatched');

  [registry, result] = mutate(registry, 'lane-claim', wakeIdentity('first', 'first-task', 'first:a'), 36);
  assert.equal(result.startAllowed, true, 'the resumed task must consume its exact ready reservation once');
  assert.equal(result.entry.reservationId, undefined);
}

export function testExpiredReadyRotatesWithoutReclaimingActiveWork() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', identity('owner', 'owner-task', 'owner:b', 1), 40);
  [registry] = mutate(registry, 'lane-claim', wakeIdentity('first', 'first-task', 'first:b'), 41);
  [registry] = mutate(registry, 'lane-claim', wakeIdentity('second', 'second-task', 'second:b'), 42);
  [registry, result] = mutate(registry, 'lane-release', {
    ...identity('owner', 'owner-task', 'owner:b'), outcome: 'passed', readyReservationMinutes: 1,
  }, 43);
  assert.equal(result.resumeCandidates[0].taskId, 'first-task');

  [registry, result] = mutate(registry, 'lane-reconcile', {
    lane: 'ios-heavy', readyReservationMinutes: 1,
    resourceAdmission: { capacity: 1, startAllowed: true, reason: 'resource-capacity-available' },
  }, 45);
  assert.equal(result.expiredReservations.length, 1);
  assert.equal(result.expiredReservations[0].taskId, 'first-task');
  assert.equal(result.resumeCandidates.length, 1);
  assert.equal(result.resumeCandidates[0].taskId, 'second-task', 'an unconsumed ready reservation must rotate behind the next FIFO waiter');
  assert.equal(registry.entries.some((entry) => entry.taskId === 'first-task' && entry.state === 'queued'), true);
}

export function testLegacyReadyWithoutLeaseExpiresSafely() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', identity('legacy', 'legacy-task', 'legacy:a', 1), 10);
  registry.entries[0] = {
    ...registry.entries[0],
    state: 'ready',
    activatedAt: '',
    readyAt: at(10).toISOString(),
    lastHeartbeatAt: '',
  };
  [registry] = mutate(registry, 'lane-claim', wakeIdentity('next', 'next-task', 'next:a'), 11);
  const result = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy', readyReservationMinutes: 10,
    resourceAdmission: { capacity: 1, startAllowed: true, reason: 'resource-capacity-available' },
  }, at(21));
  assert.equal(result.expiredReservations.length, 1, 'a pre-lease ready entry must not hold capacity forever');
  assert.equal(result.resumeCandidates[0].taskId, 'next-task');
  assert.equal(result.registry.entries.some((entry) => entry.taskId === 'legacy-task' && entry.state === 'queued'), true);
}

export function testQueuedClaimConsumesFreshCapacityWithoutWaitingForWatchdog() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', identity('owner', 'owner-task', 'owner:fresh', 1), 0);
  [registry] = mutate(registry, 'lane-claim', wakeIdentity('waiting', 'waiting-task', 'waiting:fresh'), 1);
  let result;
  [registry, result] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('waiting', 'waiting-task', 'waiting:fresh'),
    resourceAdmission: { capacity: 2, startAllowed: true, reason: 'resource-capacity-available' },
  }, 2);
  assert.equal(result.startAllowed, true, 'one resumed queued claim must consume newly available FIFO capacity directly');
  assert.equal(result.state, 'active');
  assert.match(result.reason, /fresh device capacity/i);
  assert.equal(registry.entries.find((entry) => entry.taskId === 'waiting-task').state, 'active');
}

export function testUnreachableOlderQueueEntryDoesNotBlockLiveClaimant() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', identity('owner', 'owner-task', 'owner:orphan', 1), 0);
  [registry] = mutate(registry, 'lane-claim', identity('orphan', 'orphan-task', 'orphan:queued'), 1);
  [registry] = mutate(registry, 'lane-release', {
    ...identity('owner', 'owner-task', 'owner:orphan'), outcome: 'passed',
  }, 2);
  assert.equal(registry.entries.find((entry) => entry.taskId === 'orphan-task').state, 'queued');

  let result;
  [registry, result] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('live', 'live-task', 'live:new'),
    resourceAdmission: { capacity: 1, startAllowed: true, reason: 'resource-capacity-available' },
  }, 3);
  assert.equal(result.startAllowed, true, 'an older unreachable entry must not reserve the only free slot');
  assert.equal(registry.entries.find((entry) => entry.taskId === 'live-task').state, 'active');
  assert.equal(registry.entries.find((entry) => entry.taskId === 'orphan-task').state, 'queued');
}

export function testReconcileParksLegacyProcesslessOwnership() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('legacy-active', 'task-a', 'legacy:a', 3), priority: priority(5),
  }, 0);
  delete registry.entries.find((entry) => entry.projectId === 'legacy-active').waitMode;
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('local-binding', 'task-c', 'local:c'), waitMode: 'local', resourceWeight: 2,
    workloadKind: 'xcode-build', priority: priority(5),
  }, 1);
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('legacy-queued', 'task-b', 'legacy:b'), resourceWeight: 1, priority: priority(5),
  }, 1);
  const result = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy', resourceAdmission: { capacity: 6, startAllowed: true, reason: 'resource-capacity-available' },
  }, at(2));
  assert.equal(result.registry.entries.find((entry) => entry.projectId === 'legacy-active').state, 'parked');
  assert.equal(result.registry.entries.find((entry) => entry.projectId === 'legacy-queued').state, 'parked');
  assert.equal(result.registry.entries.find((entry) => entry.projectId === 'local-binding').state, 'active', 'the brief claim-to-bind window must remain active');
}

export function testExpiredReadyClaimReconcilesBeforeStarting() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', identity('owner', 'owner-task', 'owner:expired', 1), 0);
  [registry] = mutate(registry, 'lane-claim', wakeIdentity('waiting', 'waiting-task', 'waiting:expired'), 1);
  [registry] = mutate(registry, 'lane-release', {
    ...identity('owner', 'owner-task', 'owner:expired'), outcome: 'passed', readyReservationMinutes: 1,
  }, 2);
  let result;
  [registry, result] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('waiting', 'waiting-task', 'waiting:expired'),
    readyReservationMinutes: 1,
    resourceAdmission: { capacity: 1, startAllowed: true, reason: 'resource-capacity-available' },
  }, 4);
  assert.equal(result.expiredReservations.length, 1);
  assert.equal(result.startAllowed, true, 'an expired ready reservation must re-enter FIFO and use currently free capacity in the same claim');
  assert.equal(registry.entries.find((entry) => entry.taskId === 'waiting-task').state, 'active');
}

export function testLegacyLocalWaiterCannotBlockReachableClaimant() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('owner', 'owner-task', 'owner:legacy-local', 1), resourceWeight: 1,
  }, 0);
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('legacy-local', 'legacy-task', 'legacy:local'), resourceWeight: 1, waitMode: 'local',
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'capacity-full' },
  }, 1);
  [registry] = mutate(registry, 'lane-release', {
    ...identity('owner', 'owner-task', 'owner:legacy-local'), outcome: 'passed',
    resourceAdmission: { capacity: 1, startAllowed: true },
  }, 2);
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('reachable', 'reachable-task', 'reachable:local'), resourceWeight: 1, waitMode: 'local',
    waiterPid: 2001, waiterExecutable: '/usr/bin/node',
    resourceAdmission: { capacity: 1, startAllowed: true },
  }, 3);
  assert.equal(result.startAllowed, true, 'an unbound legacy local waiter must not block a reachable waiter');
  assert.equal(registry.entries.find((entry) => entry.projectId === 'legacy-local').state, 'queued');
  assert.equal(registry.entries.find((entry) => entry.projectId === 'reachable').state, 'active');
}

export function testExitedBoundLocalWaiterIsParked() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('local', 'local-task', 'local:stale'), resourceWeight: 1, waitMode: 'local',
    waiterPid: 2002, waiterExecutable: '/usr/bin/node',
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'capacity-full' },
  }, 0);
  const result = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy',
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'capacity-full' },
    liveWaiterIdentities: [{ pid: 2999, pgid: 0, name: 'node' }],
    liveWaiterInventoryAvailable: true,
  }, at(1));
  const entry = result.registry.entries[0];
  assert.equal(entry.state, 'parked');
  assert.match(entry.parkedReason, /waiter process is absent/i);
}

export function testUnavailableWaiterInventoryDoesNotParkLocalWaiter() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('local', 'local-task', 'local:inventory-unavailable'), resourceWeight: 1, waitMode: 'local',
    waiterPid: 2003, waiterExecutable: '/usr/bin/node',
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'heavy-process-inventory-unavailable' },
  }, 0);
  const result = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy',
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'heavy-process-inventory-unavailable' },
    liveWaiterIdentities: [],
    liveWaiterInventoryAvailable: false,
  }, at(1));
  const entry = result.registry.entries[0];
  assert.equal(entry.state, 'queued', 'an unavailable inventory must defer waiter liveness instead of parking the live task');
}

export function testOtherOwnerExpiredReadyDoesNotOccupyClaim() {
  const registry = {
    ...emptyExecutionLaneRegistry(),
    capacities: { 'ios-heavy': 1 },
    nextSequence: 2,
    entries: [{
      ...identity('fixture-workload', 'orchestrated-task', 'migration-a'),
      ownerProjectId: 'FixtureOwnerRoot', workloadProjectId: 'fixture-workload',
      state: 'ready', sequence: 1, requestedAt: at(0).toISOString(),
      activatedAt: '', readyAt: at(1).toISOString(), lastHeartbeatAt: '',
      reservationId: 'expired-ready', reservationExpiresAt: at(2).toISOString(), wakeState: 'armed',
      priority: priority(10),
    }],
  };
  const result = planExecutionLaneMutation(registry, 'lane-claim', {
    ...identity('fixture-peer', 'peer-task', 'peer-v1'), priority: priority(7),
    resourceAdmission: { capacity: 1, startAllowed: true, reason: 'resource-capacity-available' },
  }, at(3));
  assert.equal(result.startAllowed, true);
  assert.equal(result.registry.entries.find((entry) => entry.projectId === 'fixture-peer').state, 'active');
  assert.equal(result.registry.entries.find((entry) => entry.projectId === 'fixture-workload').state, 'queued');
  assert.equal(result.expiredReservations.length, 1);
}

export function testReleasedPolicyTighteningClampsLegacyReadyExpiry() {
  const registry = {
    ...emptyExecutionLaneRegistry(),
    capacities: { 'ios-heavy': 1 },
    entries: [{
      ...identity('legacy-ready', 'wake-task', 'wake-v1'), state: 'ready', sequence: 1,
      requestedAt: at(0).toISOString(), activatedAt: '', readyAt: at(1).toISOString(), lastHeartbeatAt: '',
      reservationExpiresAt: at(11).toISOString(), reservationId: 'old-ten-minute-lease', wakeState: 'armed',
    }],
  };
  const snapshot = executionLaneOccupancySnapshot(registry, 'ios-heavy', at(5).toISOString(), 3 * 60_000);
  assert.equal(snapshot.readyReservationCount, 0, 'a released shorter lease must clamp an older explicit expiry');
  assert.equal(snapshot.expiredReadyCount, 1, 'legacy ready state must self-migrate on the next queue evaluation');
}

export function testExpiredSuccessfulWakeDisarmsBeforePromotingNextWaiter() {
  const expiredWake = {
    ...identity('unresponsive', 'wake-task', 'wake-v1'), state: 'ready', sequence: 1,
    requestedAt: at(0).toISOString(), activatedAt: '', readyAt: at(1).toISOString(), lastHeartbeatAt: '',
    reservationExpiresAt: at(4).toISOString(), reservationId: 'already-dispatched', wakeState: 'dispatched',
    wakeTarget: { surface: 'codex', sessionId: '019fe078-bfdb-7b42-9765-84e42e921a75', cwd: '/workspace/unresponsive', commandPath: '/usr/local/bin/codex' },
    priority: priority(10),
  };
  const peer = {
    ...identity('responsive', 'peer-task', 'peer-v1'), state: 'queued', sequence: 2,
    requestedAt: at(2).toISOString(), activatedAt: '', readyAt: '', lastHeartbeatAt: '',
    wakeTarget: { surface: 'codex', sessionId: '119fe078-bfdb-7b42-9765-84e42e921a75', cwd: '/workspace/responsive', commandPath: '/usr/local/bin/codex' },
    priority: priority(7),
  };
  const result = planExecutionLaneMutation({
    ...emptyExecutionLaneRegistry(), capacities: { 'ios-heavy': 1 }, nextSequence: 3, entries: [expiredWake, peer],
  }, 'lane-reconcile', {
    lane: 'ios-heavy', readyReservationMinutes: 3,
    resourceAdmission: { capacity: 1, startAllowed: true, reason: 'resource-capacity-available' },
  }, at(5));
  const unresponsive = result.registry.entries.find((entry) => entry.projectId === 'unresponsive');
  assert.equal(unresponsive.state, 'parked');
  assert.equal(unresponsive.wakeTarget, undefined, 'one acknowledged but unconsumed wake must not be dispatched repeatedly');
  assert.match(unresponsive.lastWakeFailure.reason, /automatic wake was disarmed/);
  assert.equal(result.expiredReservations[0].wakeDisarmed, true);
  assert.deepEqual(result.resumeCandidates.map((entry) => entry.projectId), ['responsive'], 'the released slot must advance to the next reachable waiter');
}

export function testExpiredSuccessfulWakeParksUnreachableAttempt() {
  const expiredWake = {
    ...identity('abandoned', 'abandoned-task', 'abandoned:a'),
    state: 'ready', sequence: 1, requestedAt: at(0).toISOString(), activatedAt: '',
    readyAt: at(1).toISOString(), lastHeartbeatAt: '', reservationId: 'abandoned-reservation',
    reservationExpiresAt: at(4).toISOString(), wakeState: 'dispatched',
    wakeTarget: { surface: 'codex', sessionId: '019fe078-bfdb-7b42-9765-84e42e921a75', cwd: '/workspace/abandoned', commandPath: '/usr/local/bin/codex' },
  };
  const registry = {
    ...emptyExecutionLaneRegistry(), capacities: { 'ios-heavy': 1 }, nextSequence: 2,
    entries: [expiredWake],
  };
  const result = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy', readyReservationMinutes: 3,
    resourceAdmission: { capacity: 1, startAllowed: true },
  }, at(5));
  const parked = result.registry.entries[0];
  assert.equal(parked.state, 'parked');
  assert.match(parked.parkedReason, /natural retry/i);
  assert.equal(parked.wakeTarget, undefined);
  assert.equal(result.resumeCandidates.length, 0);
}

export function testReconcileParksLegacyGhostWaiter() {
  const ghost = {
    ...identity('ghost', 'ghost-task', 'ghost:a'),
    state: 'queued', sequence: 1, requestedAt: at(0).toISOString(), activatedAt: '',
    readyAt: '', lastHeartbeatAt: '', waitMode: 'legacy', resourceWeight: 1,
    workloadKind: 'legacy-heavy',
  };
  const registry = {
    ...emptyExecutionLaneRegistry(), capacities: { 'ios-heavy': 2 }, nextSequence: 2,
    entries: [ghost],
  };
  const result = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy', resourceAdmission: { capacity: 2, startAllowed: true },
  }, at(1));
  assert.equal(result.registry.entries[0].state, 'parked');
  assert.match(result.registry.entries[0].parkedReason, /no local waiter or exact wake target/i);
  const retry = planExecutionLaneMutation(result.registry, 'lane-claim', {
    ...identity('ghost', 'ghost-task', 'ghost:a'),
    resourceAdmission: { capacity: 2, startAllowed: true },
  }, at(2));
  assert.equal(retry.state, 'parked');
  assert.equal(retry.startAllowed, false);
}

