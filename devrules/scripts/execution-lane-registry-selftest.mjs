#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  emptyExecutionLaneRegistry,
  planExecutionLaneMutation,
  readExecutionLaneRegistry,
  runExecutionLaneCommand,
} from './devrules-lib/execution-lane-registry.mjs';

import { at, mutate, identity, priority, wakeIdentity } from './execution-lane-registry-test-support.mjs';
import {
  testCapacityReconcileAndBoundedWakeReservations,
  testExpiredReadyRotatesWithoutReclaimingActiveWork,
  testLegacyReadyWithoutLeaseExpiresSafely,
  testQueuedClaimConsumesFreshCapacityWithoutWaitingForWatchdog,
  testUnreachableOlderQueueEntryDoesNotBlockLiveClaimant,
  testReconcileParksLegacyProcesslessOwnership,
  testExpiredReadyClaimReconcilesBeforeStarting,
  testLegacyLocalWaiterCannotBlockReachableClaimant,
  testExitedBoundLocalWaiterIsParked,
  testUnavailableWaiterInventoryDoesNotParkLocalWaiter,
  testOtherOwnerExpiredReadyDoesNotOccupyClaim,
  testReleasedPolicyTighteningClampsLegacyReadyExpiry,
  testExpiredSuccessfulWakeDisarmsBeforePromotingNextWaiter,
  testExpiredSuccessfulWakeParksUnreachableAttempt,
  testReconcileParksLegacyGhostWaiter,
} from './execution-lane-reservation-tests.mjs';
import {
  testPriorityAdmissionAndCooperativeYield,
  testLiveCapacityExpansionPrecedesYield,
  testReconcileBackfillsPriorityYieldForExistingQueue,
  testCancelledWaiterClearsYieldRequest,
  testPriorityOrderBeatsFifo,
  testWaitingAgeAndLifecycleBands,
  testObservedHeavyOccupancyAndExpiredProjection,
  testWeightedOccupancyAndAdmission,
  testTwentyFourGiBThreeBuildBudget,
  testLocalWaitersRespectPriorityAndWeight,
} from './execution-lane-priority-tests.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const IDLE_CLI = path.join(SCRIPT_DIR, 'idle-resource-maintenance.mjs');

function testFairAdmissionAndSingleResume() {
  let registry = emptyExecutionLaneRegistry();
  let result;

  [registry, result] = mutate(registry, 'lane-claim', identity(
    'ProjectAlpha', 'alpha-task', 'dynamic-type:source-a:project-beta-idle',
    1,
  ), 0);
  assert.equal(result.state, 'active');
  assert.equal(result.startAllowed, true);
  assert.match(result.entry.attemptId, /^sha256:[a-f0-9]{64}$/);
  assert.match(result.entry.dependencyDigest, /^sha256:[a-f0-9]{64}$/);

  [registry, result] = mutate(registry, 'lane-claim', identity(
    'ProjectAlpha', 'alpha-task', 'dynamic-type:source-a:project-beta-idle',
  ), 1);
  assert.equal(result.state, 'active');
  assert.equal(result.startAllowed, false, 'an active attempt must not start a second process');
  assert.equal(registry.entries.length, 1);

  [registry, result] = mutate(registry, 'lane-claim', identity(
    'project-beta', 'beta-task', 'g6-accessibility:source-a:project-alpha-active',
  ), 2);
  assert.equal(result.state, 'queued-resource');
  assert.equal(result.startAllowed, false);
  assert.equal(registry.entries.length, 2);

  [registry, result] = mutate(registry, 'lane-claim', identity(
    'project-beta', 'beta-task', 'g6-accessibility:source-a:project-alpha-active',
  ), 3);
  assert.equal(result.state, 'queued-resource');
  assert.equal(registry.entries.length, 2, 'an unchanged queued claim must remain idempotent');

  [registry, result] = mutate(registry, 'lane-release', {
    ...identity('ProjectAlpha', 'alpha-task', 'dynamic-type:source-a:project-beta-idle'),
    outcome: 'passed',
  }, 4);
  assert.equal(result.resumeCandidates.length, 0, 'an unreachable queued attempt must not consume a ready reservation');
  assert.equal(registry.entries.find((entry) => entry.taskId === 'beta-task').state, 'queued');

  [registry, result] = mutate(registry, 'lane-release', {
    ...identity('ProjectAlpha', 'alpha-task', 'dynamic-type:source-a:project-beta-idle'),
    outcome: 'passed',
  }, 5);
  assert.equal(result.resumeCandidates.length, 0, 'a repeated release must not emit another resume event');

  [registry, result] = mutate(registry, 'lane-claim', identity(
    'project-beta', 'beta-task', 'g6-accessibility:source-a:project-alpha-active',
  ), 6);
  assert.equal(result.state, 'active');
  assert.equal(result.startAllowed, true, 'the exact resumed owner may consume its own admission without a wake target');

  [registry, result] = mutate(registry, 'lane-claim', identity(
    'project-beta', 'beta-task', 'g6-accessibility:source-a:project-alpha-active',
  ), 7);
  assert.equal(result.startAllowed, false, 'the consumed admission cannot start twice');
}

function testChangedAttemptAfterTerminalEvidence() {
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', identity(
    'project-beta', 'beta-task', 'g5-smoke:source-a:clone-not-ready',
    1,
  ), 10);
  [registry] = mutate(registry, 'lane-release', {
    ...identity('project-beta', 'beta-task', 'g5-smoke:source-a:clone-not-ready'),
    outcome: 'failed',
  }, 11);

  let result;
  [registry, result] = mutate(registry, 'lane-claim', identity(
    'project-beta', 'beta-task', 'g5-smoke:source-a:clone-not-ready',
  ), 12);
  assert.equal(result.state, 'blocked');
  assert.equal(result.startAllowed, false);

  [registry, result] = mutate(registry, 'lane-claim', identity(
    'project-beta', 'beta-task', 'g5-smoke:source-b:clone-readiness-fixed',
  ), 13);
  assert.equal(result.state, 'active');
  assert.equal(result.startAllowed, true, 'changed root-cause evidence must allow the exact gate to rerun');
}

function testStructuredAttemptIdentityAndDependencyEvidence() {
  const firstAttemptId = `sha256:${'1'.repeat(64)}`;
  const nextAttemptId = `sha256:${'2'.repeat(64)}`;
  const dependencyA = `sha256:${'a'.repeat(64)}`;
  const dependencyB = `sha256:${'b'.repeat(64)}`;
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('structured', 'task', 'stable-label', 1), attemptId: firstAttemptId, dependencyDigest: dependencyA,
  }, 14);
  [registry] = mutate(registry, 'lane-release', {
    ...identity('structured', 'task', 'stable-label'), attemptId: firstAttemptId, dependencyDigest: dependencyA, outcome: 'failed',
  }, 15);
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('structured', 'task', 'stable-label'), attemptId: nextAttemptId, dependencyDigest: dependencyA,
  }, 16);
  assert.equal(result.state, 'blocked');
  assert.match(result.reason, /dependency evidence is unchanged/);
  [registry, result] = mutate(registry, 'lane-claim', {
    ...identity('structured', 'task', 'stable-label'), attemptId: nextAttemptId, dependencyDigest: dependencyB,
  }, 17);
  assert.equal(result.state, 'active');
  assert.equal(registry.terminalAttempts[0].supersededByAttemptId, nextAttemptId);
}

function testDeviceCapacityConfiguration() {
  let registry = emptyExecutionLaneRegistry();
  let result;
  [registry, result] = mutate(registry, 'lane-configure', {
    lane: 'custom-heavy',
    capacity: 2,
  }, 20);
  assert.equal(result.capacity, 2);

  [registry, result] = mutate(registry, 'lane-claim', {
    lane: 'custom-heavy', projectId: 'one', taskId: 'task-one', attemptKey: 'one:a',
  }, 21);
  assert.equal(result.startAllowed, true);
  [registry, result] = mutate(registry, 'lane-claim', {
    lane: 'custom-heavy', projectId: 'two', taskId: 'task-two', attemptKey: 'two:a',
  }, 22);
  assert.equal(result.startAllowed, true);
  [registry, result] = mutate(registry, 'lane-claim', {
    lane: 'custom-heavy', projectId: 'three', taskId: 'task-three', attemptKey: 'three:a',
  }, 23);
  assert.equal(result.state, 'queued-resource');

  [registry, result] = mutate(registry, 'lane-configure', {
    lane: 'ios-heavy',
    capacity: 2,
  }, 24);
  assert.equal(result.state, 'blocked');
  assert.match(result.reason, /live device resource snapshot/i);
}

function testReconcileWithoutCapacityFailsClosed() {
  const registry = emptyExecutionLaneRegistry();
  const result = planExecutionLaneMutation(registry, 'lane-reconcile', {
    lane: 'ios-heavy',
    resourceAdmission: { startAllowed: false, reason: 'fixture-missing-capacity' },
  }, at(25));
  assert.equal(result.status, 'blocked');
  assert.equal(result.registry, registry);
  assert.match(result.reason, /no live resource capacity/i);
}

async function testLegacySchemaMigratesOnNextApply(root) {
  const filePath = path.join(root, 'legacy-execution-lanes.json');
  const priorityFile = path.join(root, 'legacy-project-priorities.json');
  await fs.writeFile(filePath, `${JSON.stringify({
    schemaVersion: 1,
    updatedAt: at(0).toISOString(),
    nextSequence: 2,
    capacities: { 'ios-heavy': 1 },
    entries: [{
      ...identity('fixture-workload', 'orchestrated-task', 'migration-a'),
      projectRoot: '/Volumes/Workflow/FixtureOwnerRoot',
      state: 'queued', sequence: 1, requestedAt: at(0).toISOString(),
      activatedAt: '', readyAt: '', lastHeartbeatAt: '',
    }],
    terminalAttempts: [],
  }, null, 2)}\n`);
  const before = await readExecutionLaneRegistry({ filePath });
  assert.equal(before.migration.changed, true);
  assert.equal(before.registry.schemaVersion, 2);
  assert.equal(before.registry.entries[0].ownerProjectId, 'FixtureOwnerRoot');
  assert.equal(before.registry.entries[0].workloadProjectId, 'fixture-workload');
  const migrated = await runExecutionLaneCommand({
    command: 'lane-reconcile', apply: true, filePath, priorityFile, lane: 'ios-heavy',
    resourceAdmission: { capacity: 1, startAllowed: false, reason: 'fixture-closed' }, now: at(3),
  });
  assert.equal(migrated.applied, true);
  const after = await readExecutionLaneRegistry({ filePath });
  assert.equal(after.migration.changed, false);
  assert.equal(JSON.parse(await fs.readFile(filePath, 'utf8')).schemaVersion, 2);
}

async function testPersistentDryRunAndPermissions(root) {
  const filePath = path.join(root, 'execution-lanes.json');
  const priorityFile = path.join(root, 'project-priorities.json');
  const input = {
    command: 'lane-claim',
    filePath,
    priorityFile,
    ...identity('ProjectAlpha', 'alpha-task', 'dynamic-type:source-a:idle', 1),
  };
  const dryRun = await runExecutionLaneCommand(input);
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(dryRun.startAllowed, false);
  assert.equal(dryRun.wouldStart, true);
  await assert.rejects(fs.access(filePath), 'dry-run must not create device state');

  const applied = await runExecutionLaneCommand({ ...input, apply: true });
  assert.equal(applied.status, 'pass');
  assert.equal(applied.startAllowed, true);
  if (process.platform !== 'win32') assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);

  const repeated = await runExecutionLaneCommand({ ...input, apply: true });
  assert.equal(repeated.status, 'waiting');
  assert.equal(repeated.startAllowed, false);
  const status = await runExecutionLaneCommand({
    command: 'lane-status', filePath, priorityFile, lane: 'ios-heavy',
    resourceAdmission: { capacity: 3, startAllowed: true, reason: 'resource-capacity-available' },
  });
  assert.equal(status.startAllowed, null, 'inventory-only status must not masquerade as a denied claim');
  assert.equal(status.admissionEvaluated, true);
  assert.equal(status.resourceCapacity.startAllowed, true);
  assert.match(status.guidance, /run one exact lane-claim/i);
  const stored = await readExecutionLaneRegistry({ filePath });
  assert.equal(stored.available, true);
  assert.equal(stored.registry.entries.length, 1);
}

async function testOwnerCommandsDoNotBorrowManagementCwd(root) {
  const filePath = path.join(root, 'cwd-isolation-execution-lanes.json');
  const priorityFile = path.join(root, 'cwd-isolation-project-priorities.json');
  let registry = emptyExecutionLaneRegistry();
  [registry] = mutate(registry, 'lane-claim', {
    ...identity('legacy-owner', 'legacy-task', 'legacy:cwd', 1), priority: priority(4),
  }, 0);
  [registry] = mutate(registry, 'lane-claim', {
    ...wakeIdentity('higher', 'higher-task', 'higher:cwd'), priority: priority(7),
  }, 1);
  assert(registry.entries.find((entry) => entry.projectId === 'legacy-owner').yieldRequest);
  await fs.writeFile(filePath, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
  await fs.writeFile(priorityFile, `${JSON.stringify({
    schemaVersion: 1,
    updatedAt: at(2).toISOString(),
    entries: [{
      projectId: 'management-repository',
      projectRoot: path.resolve(SCRIPT_DIR, '..'),
      manualScore: 10,
      lifecycle: 'development',
      reason: 'cwd-isolation-regression',
      updatedAt: at(2).toISOString(),
    }],
  }, null, 2)}\n`, { mode: 0o600 });

  const yielded = runCli([
    'lane-yield',
    '--execution-lane-file', filePath,
    '--priority-file', priorityFile,
    '--lane', 'ios-heavy',
    '--project-id', 'legacy-owner',
    '--task-id', 'legacy-task',
    '--attempt-key', 'legacy:cwd',
    '--apply',
  ]);
  assert.equal(yielded.exitCode, 0, yielded.stderr);
  const owner = yielded.output.entries.find((entry) => entry.projectId === 'legacy-owner');
  assert.equal(owner.projectRoot, undefined, 'a non-claim owner command must not attach its management cwd to a legacy entry');
  assert.equal(owner.priority.manualScore, null, 'a legacy owner must not inherit a manual priority by management cwd');
}

function runCli(args) {
  const result = spawnSync(process.execPath, [IDLE_CLI, ...args, '--json'], {
    encoding: 'utf8',
    env: { ...process.env, CODEX_THREAD_ID: '' },
  });
  return {
    exitCode: result.status,
    output: result.stdout ? JSON.parse(result.stdout) : null,
    stderr: result.stderr,
  };
}

function testCliAdmissionExitContract(root) {
  const filePath = path.join(root, 'cli-execution-lanes.json');
  const priorityFile = path.join(root, 'cli-project-priorities.json');
  const shared = [
    '--execution-lane-file', filePath,
    '--priority-file', priorityFile,
    '--lane', 'ios-heavy',
    '--project-id', 'ProjectAlpha',
    '--task-id', 'alpha-task',
    '--attempt-key', 'dynamic-type:source-a:idle',
    '--apply',
  ];
  const admitted = runCli(['lane-claim', ...shared]);
  assert([0, 75].includes(admitted.exitCode), admitted.stderr);
  assert.equal(admitted.output.startAllowed, admitted.exitCode === 0);
  assert(['active', 'queued-resource'].includes(admitted.output.state));

  // Resource admission is deliberately host-sensitive. On a pressured host,
  // the integration path must preserve the queued result and not pretend an
  // active owner exists merely to exercise the release branch below.
  if (!admitted.output.startAllowed) {
    assert.equal(admitted.output.status, 'queued');
    return;
  }

  const repeated = runCli(['lane-claim', ...shared]);
  assert.equal(repeated.exitCode, 75, repeated.stderr);
  assert.equal(repeated.output.status, 'waiting');
  assert.equal(repeated.output.startAllowed, false);

  const queued = runCli([
    'lane-claim',
    '--execution-lane-file', filePath,
    '--priority-file', priorityFile,
    '--lane', 'ios-heavy',
    '--project-id', 'project-beta',
    '--task-id', 'beta-task',
    '--attempt-key', 'g6:source-a:project-alpha-active',
    '--apply',
  ]);
  assert.equal(queued.output.startAllowed, queued.exitCode === 0, queued.stderr);
  assert(['active', 'queued-resource'].includes(queued.output.state));

  const released = runCli([
    'lane-release',
    ...shared.slice(0, -1),
    '--outcome', 'passed',
    '--apply',
  ]);
  assert.equal(released.exitCode, 0, released.stderr);
  if (queued.output.startAllowed) {
    assert.equal(released.output.resumeCandidates.length, 0, 'a dynamically admitted project must not need a queue reservation');
  } else if (released.output.resourceCapacity?.startAllowed === false) {
    assert.equal(released.output.resumeCandidates.length, 0, 'fresh device pressure must preserve the queued attempt without issuing an unusable reservation');
  } else {
    assert.equal(released.output.resumeCandidates.length, 0, 'a queued CLI attempt without a wake target must not receive an unusable reservation');
    assert.equal(released.output.entries.find((entry) => entry.taskId === 'beta-task').state, 'queued');
  }
}

testFairAdmissionAndSingleResume();
testChangedAttemptAfterTerminalEvidence();
testStructuredAttemptIdentityAndDependencyEvidence();
testDeviceCapacityConfiguration();
testReconcileWithoutCapacityFailsClosed();
testCapacityReconcileAndBoundedWakeReservations();
testExpiredReadyRotatesWithoutReclaimingActiveWork();
testLegacyReadyWithoutLeaseExpiresSafely();
testQueuedClaimConsumesFreshCapacityWithoutWaitingForWatchdog();
testUnreachableOlderQueueEntryDoesNotBlockLiveClaimant();
testReconcileParksLegacyProcesslessOwnership();
testLegacyLocalWaiterCannotBlockReachableClaimant();
testExitedBoundLocalWaiterIsParked();
testUnavailableWaiterInventoryDoesNotParkLocalWaiter();
testExpiredReadyClaimReconcilesBeforeStarting();
testPriorityAdmissionAndCooperativeYield();
testLiveCapacityExpansionPrecedesYield();
testReconcileBackfillsPriorityYieldForExistingQueue();
testCancelledWaiterClearsYieldRequest();
testPriorityOrderBeatsFifo();
testWaitingAgeAndLifecycleBands();
testOtherOwnerExpiredReadyDoesNotOccupyClaim();
testObservedHeavyOccupancyAndExpiredProjection();
testReleasedPolicyTighteningClampsLegacyReadyExpiry();
testExpiredSuccessfulWakeDisarmsBeforePromotingNextWaiter();
testExpiredSuccessfulWakeParksUnreachableAttempt();
testReconcileParksLegacyGhostWaiter();
testWeightedOccupancyAndAdmission();
testTwentyFourGiBThreeBuildBudget();
testLocalWaitersRespectPriorityAndWeight();

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'execution-lane-selftest-'));
try {
  await testPersistentDryRunAndPermissions(root);
  await testOwnerCommandsDoNotBorrowManagementCwd(root);
  await testLegacySchemaMigratesOnNextApply(root);
  testCliAdmissionExitContract(root);
  process.stdout.write('execution lane registry selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
