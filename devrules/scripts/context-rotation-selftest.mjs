#!/usr/bin/env node
// Oracle: a transferred executor must preserve the user's contract, prove its
// entry, then continue once; interruptions must not create a second executor.
// Real temporary Git bytes and the durable registry are observed. The host port
// is a deterministic fault fixture, not evidence of Desktop integration.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { runContextRotationCycle, readLifecyclePhaseHandoffRegistry, runLifecyclePhaseHandoffCommand, contextRotationHostCoverage } from './devrules-lib/lifecycle-phase-handoff-orchestration.mjs';
import { contextHandoffState } from './devrules-lib/context-management/handoff.mjs';

const exec = promisify(execFile);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-rotation-'));
let checks = 0;
try {
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  const git = async args => (await exec('git', ['-C', repo, ...args])).stdout.trim();
  await git(['init', '-b', 'main']);
  await fs.writeFile(path.join(repo, 'plan.md'), 'Preserve user data and finish the remaining requirement.');
  await git(['add', '.']);
  await git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'Fixture authority']);
  const revision = await git(['rev-parse', 'HEAD']);
  const digest = `sha256:${createHash('sha256').update(await fs.readFile(path.join(repo, 'plan.md'))).digest('hex')}`;
  const entryIdentity = { repository: 'project:rotation', git: revision, devrulesRuntime: 'test:1', projectTruth: 'truth:1', phaseGoal: 'phase:1', continuationArtifact: 'artifact:state' };
  const state = { schemaVersion: 1, initiativeId: 'rotation', anchorTaskId: 'anchor', sourceTaskId: 'source', phaseId: 'phase',
    project: { logicalProjectId: 'rotation', logicalDeviceId: 'test-device', repositoryRef: 'project:rotation' }, entryIdentity,
    objective: { text: 'Finish the remaining requirement.', sourceIds: ['plan'] },
    requirements: [{ id: 'R', text: 'Implement the remaining behavior.', status: 'active', sourceIds: ['plan'], evidenceSourceIds: [] }],
    corrections: [{ id: 'C', text: 'Preserve user data.', sourceIds: ['plan'] }],
    decisions: [{ id: 'D', text: 'Reject the failed approach.', status: 'rejected', sourceIds: ['plan'] }],
    failures: [{ id: 'F', actionId: 'old', attemptKey: 'old-input', reason: 'The unchanged approach failed.', sourceIds: ['plan'] }],
    nextActions: [{ id: 'next', criterionId: 'R', text: 'Implement with the changed input.', attemptKey: 'new-input', sourceIds: ['plan'] }],
    workspace: { revision, dirtyPaths: [] }, accounting: { inputTokens: 100, outputTokens: 20, cost: null, noProgressTurns: 3, failedAttempts: 1, handoffs: 2 },
    sources: [{ id: 'plan', ref: 'repo:plan.md', digest, kind: 'user-correction' }] };
  const capacity = { schemaVersion: 1, effectiveTokens: 70, windowTokens: 100, nextWorkTokens: 20, handoffReserveTokens: 15, safeBoundary: true, contextRelatedRegression: false, unchangedFailure: false };
  const base = { handoffId: 'rotate', state, capacity, successor: { host: 'fixture', targetRef: 'project:rotation', title: 'Continue', prompt: 'Verify before continuing.' } };
  let serial = 0;
  const fixture = () => {
    const filePath = path.join(root, `registry-${++serial}.json`);
    const effects = { creates: 0, continues: 0, ensureCalls: 0 };
    const created = new Map();
    const continued = new Map();
    const host = {
      capabilities: { quiescentCreation: true, idempotentContinuation: true },
      authorizeRotation: async request => ({ ...request, authorized: true }),
      readNativeGoalState: async request => ({ ...request, state: 'absent' }),
      createSuccessor: async action => {
        effects.creates += 1;
        const saved = await readLifecyclePhaseHandoffRegistry({ filePath });
        assert.equal(saved.registry.handoffs.find(item => item.dispatchAttemptKey === action.dispatchAttemptKey).state, 'awaiting-host-confirmation', 'creation intent must be durable before the external effect');
        const receipt = { status: 'created', taskId: `successor-${serial}-${effects.creates}`, goal: action.goal, dispatchAttemptKey: action.dispatchAttemptKey };
        created.set(action.dispatchAttemptKey, receipt);
        return receipt;
      },
      findSuccessor: async request => created.get(request.dispatchAttemptKey) ?? { status: 'unknown' },
      observeSuccessor: async request => {
        const snapshot = contextHandoffState(request.packet);
        return { ...request, goal: snapshot.objective.text, entryIdentity: snapshot.entryIdentity, pendingAttempts: request.pendingAttempts,
          handoff: { packetDigest: request.packet.packetDigest, entryIdentity: snapshot.entryIdentity, workspace: snapshot.workspace, accounting: snapshot.accounting, nextActionId: snapshot.nextActions[0].id } };
      },
      readContinuation: async request => continued.get(request.continuationAttemptKey) ?? { status: 'absent' },
      ensureContinued: async request => {
        effects.ensureCalls += 1;
        const saved = await readLifecyclePhaseHandoffRegistry({ filePath });
        const transfer = saved.registry.handoffs.find(item => item.dispatchAttemptKey === request.dispatchAttemptKey);
        assert.equal(transfer.state, 'entered', 'continuation cannot precede accepted entry');
        assert.equal(transfer.continuationActivation.status, 'awaiting', 'continuation intent must be durable');
        if (!continued.has(request.continuationAttemptKey)) {
          effects.continues += 1;
          continued.set(request.continuationAttemptKey, { ...request, status: 'continued', receiptRef: `host-receipt:continue-${serial}` });
        }
        return continued.get(request.continuationAttemptKey);
      },
    };
    const run = (input = base, options = {}) => runContextRotationCycle({ input, host, enabled: true, apply: true, repo, filePath, ...options });
    const read = async () => (await readLifecyclePhaseHandoffRegistry({ filePath })).registry.handoffs;
    return { filePath, host, effects, run, read, created, continued };
  };
  const success = fixture();
  assert.equal((await success.run()).outcome, 'continued');
  const accepted = (await success.read())[0];
  assert.equal(accepted.acceptance, null);
  assert.equal(accepted.continuationActivation.status, 'continued');
  assert.equal(accepted.acceptedHandoff.accounting.handoffs, 3);
  assert.equal(accepted.acceptedHandoff.accounting.noProgressTurns, 3);
  assert.equal(contextHandoffState(accepted.handoffPacket).requirements[0].status, 'active');
  assert.equal((await success.run()).currentTaskAction, 'complete');
  assert.deepEqual(success.effects, { creates: 1, continues: 1, ensureCalls: 1 }); checks++;

  const repeated = { ...base, handoffId: 'next-rotation', state: { ...state, sourceTaskId: accepted.successorTaskId, accounting: { ...state.accounting, handoffs: 3, inputTokens: 500 } } };
  assert.match((await success.run(repeated)).reason, /unchanged work/);
  assert.equal(success.effects.creates, 1, 'new chat identity and more tokens cannot justify another rotation'); checks++;
  const progressed = { ...repeated, state: { ...repeated.state, nextActions: [{ ...state.nextActions[0], attemptKey: 'materially-changed-input' }] } };
  for (const changed of [
    { ...progressed.state, failures: [] },
    { ...progressed.state, corrections: [] },
    { ...progressed.state, accounting: { ...progressed.state.accounting, noProgressTurns: 0 } },
  ]) assert.equal((await success.run({ ...progressed, state: changed })).outcome, 'fail');
  assert.equal(success.effects.creates, 1); checks++;
  assert.equal((await success.run(progressed)).outcome, 'continued');
  assert.equal(success.effects.creates, 2); checks++;

  for (const [change, expected] of [
    [{ capacity: { ...capacity, safeBoundary: false } }, 'prepare-handoff'],
    [{ capacity: { ...capacity, effectiveTokens: null } }, 'continue-current'],
    [{ capacity: { ...capacity, unchangedFailure: true } }, 'diagnose-current'],
    [{ freshWorkingSetTokens: 70 }, 'split-work'],
    [{ phaseAccepted: true, nextPhaseAuthorized: false }, 'stop-after-current-phase'],
    [{ phaseAccepted: true, nextPhaseAuthorized: true, explicitStopAfterPhase: true }, 'stop-after-current-phase'],
  ]) {
    const item = fixture();
    assert.equal((await item.run({ ...base, ...change })).outcome, expected);
    assert.equal(item.effects.creates, 0);
    assert.equal((await item.read()).length, 0); checks++;
  }
  for (const [options, expected] of [[{ enabled: false }, 'prepared'], [{ apply: false }, 'dry-run'], [{ host: {} }, 'host-unavailable']]) {
    const item = fixture();
    assert.equal((await item.run(base, options)).outcome, expected);
    assert.equal((await item.read()).length, 0); checks++;
  }
  for (const [method, replacement, expected] of [
    ['authorizeRotation', async () => ({ authorized: true, sourceTaskId: 'other' }), 'authority-required'],
    ['readNativeGoalState', async () => ({ state: 'active', goalId: 'existing-goal', remainingTokens: 500 }), 'retain-native-goal-owner'],
    ['readNativeGoalState', async () => ({ state: 'unknown' }), 'retain-native-goal-owner'],
  ]) {
    const item = fixture(); item.host[method] = replacement;
    assert.equal((await item.run()).outcome, expected);
    assert.equal(item.effects.creates, 0); checks++;
  }
  const lostCreation = fixture();
  const create = lostCreation.host.createSuccessor;
  lostCreation.host.createSuccessor = async action => { await create(action); throw new Error('Reply lost after creating.'); };
  assert.equal((await lostCreation.run()).outcome, 'await-host-confirmation');
  assert.equal((await lostCreation.run()).outcome, 'continued');
  assert.equal(lostCreation.effects.creates, 1); checks++;

  const failed = fixture();
  failed.host.createSuccessor = async action => { failed.effects.creates++; return { status: 'failed', definitelyNotCreated: true, dispatchAttemptKey: action.dispatchAttemptKey, receiptRef: 'host-receipt:no-creation' }; };
  assert.equal((await failed.run()).currentTaskAction, 'continue');
  assert.equal((await failed.run()).currentTaskAction, 'continue');
  failed.host.authorizeRotation = async () => { throw new Error('Known failed creation does not need new host authority.'); };
  assert.equal((await failed.run()).currentTaskAction, 'continue');
  assert.equal(failed.effects.creates, 1); checks++;
  const queued = fixture();
  queued.host.createSuccessor = async action => { queued.effects.creates++; return { status: 'queued', clientThreadId: 'temporary-id', dispatchAttemptKey: action.dispatchAttemptKey }; };
  assert.equal((await queued.run()).outcome, 'await-host-confirmation');
  assert.equal((await queued.run()).outcome, 'await-host-confirmation');
  assert.equal(queued.effects.creates, 1);
  const queuedRecord = (await queued.read())[0];
  queued.created.set(queuedRecord.dispatchAttemptKey, { status: 'created', taskId: 'real-queued-task', goal: state.objective.text, dispatchAttemptKey: queuedRecord.dispatchAttemptKey });
  assert.equal((await queued.run()).outcome, 'continued'); checks++;
  const wrongGoal = fixture();
  wrongGoal.host.createSuccessor = async action => ({ status: 'created', taskId: 'wrong-goal-task', goal: 'Different goal', dispatchAttemptKey: action.dispatchAttemptKey });
  assert.equal((await wrongGoal.run()).outcome, 'await-host-confirmation');
  assert.equal(wrongGoal.effects.continues, 0); checks++;
  const badEntry = fixture();
  const observe = badEntry.host.observeSuccessor;
  badEntry.host.observeSuccessor = async request => { const item = await observe(request); item.handoff.accounting.noProgressTurns = 0; return item; };
  assert.equal((await badEntry.run()).outcome, 'revalidation-required');
  assert.equal((await badEntry.read())[0].state, 'confirmed');
  assert.equal(badEntry.effects.continues, 0);
  badEntry.host.observeSuccessor = observe;
  assert.equal((await badEntry.run()).outcome, 'continued');
  assert.equal(badEntry.effects.creates, 1); checks++;
  const lostContinuation = fixture();
  const ensure = lostContinuation.host.ensureContinued;
  lostContinuation.host.ensureContinued = async request => { await ensure(request); throw new Error('Continuation reply lost.'); };
  assert.equal((await lostContinuation.run()).currentTaskAction, 'suspend');
  await fs.writeFile(path.join(repo, 'legitimate-new-work.mjs'), 'New executor output.');
  assert.equal((await lostContinuation.run()).outcome, 'continued', 'host receipt resolves interruption even after legitimate new work changed the files');
  assert.deepEqual(lostContinuation.effects, { creates: 1, continues: 1, ensureCalls: 1 });
  await fs.rm(path.join(repo, 'legitimate-new-work.mjs')); checks++;
  const pendingContinuation = fixture();
  pendingContinuation.host.ensureContinued = async () => ({ status: 'unknown' });
  assert.equal((await pendingContinuation.run()).outcome, 'await-continuation');
  const activationRecord = (await pendingContinuation.read())[0];
  const pendingConfirm = await runLifecyclePhaseHandoffCommand({ command: 'confirm', apply: true, repo, filePath: pendingContinuation.filePath, input: {
    schemaVersion: 1, handoffId: activationRecord.id, actorRole: 'main', actorTaskId: 'source', dispatchAttemptKey: activationRecord.dispatchAttemptKey,
    successorTaskId: activationRecord.successorTaskId, successorGoal: state.objective.text,
  } });
  assert.equal(pendingConfirm.currentTaskAction, 'suspend', 'low-level repeated confirmation must not retire a receipt-bound executor early');
  const prematureRotation = { ...progressed, state: { ...progressed.state, sourceTaskId: activationRecord.successorTaskId } };
  assert.match((await pendingContinuation.run(prematureRotation)).reason, /previous transfer must finish/);
  assert.equal(pendingContinuation.effects.creates, 1);
  const badReceipt = await runLifecyclePhaseHandoffCommand({ command: 'finish', apply: true, repo, filePath: pendingContinuation.filePath, input: {
    schemaVersion: 1, handoffId: activationRecord.id, actorRole: 'main', actorTaskId: 'source', dispatchAttemptKey: activationRecord.dispatchAttemptKey,
    continuationAttemptKey: activationRecord.continuationActivation.attemptKey, successorTaskId: 'another-task', nextActionId: 'next', receiptRef: 'host-receipt:wrong',
  } });
  assert.equal(badReceipt.status, 'fail'); checks++;
  const racing = fixture();
  const race = await Promise.all([racing.run(), racing.run()]);
  assert.ok(race.some(item => item.outcome === 'continued'));
  assert.equal(racing.effects.creates, 1);
  assert.equal(racing.effects.continues, 1); checks++;
  const staleSource = fixture();
  await fs.writeFile(path.join(repo, 'unrecorded.mjs'), 'Unrecorded other-task work.');
  assert.equal((await staleSource.run()).outcome, 'fail');
  assert.equal(staleSource.effects.creates, 0);
  assert.equal((await staleSource.read()).length, 0);
  await fs.rm(path.join(repo, 'unrecorded.mjs')); checks++;
  const changedBeforeContinue = fixture();
  const changedObserve = changedBeforeContinue.host.observeSuccessor;
  changedBeforeContinue.host.observeSuccessor = async request => {
    const value = await changedObserve(request);
    await fs.writeFile(path.join(repo, 'changed-before-entry.mjs'), 'New external work.');
    return value;
  };
  assert.equal((await changedBeforeContinue.run()).outcome, 'fail');
  assert.equal(changedBeforeContinue.effects.continues, 0);
  await fs.rm(path.join(repo, 'changed-before-entry.mjs'));
  changedBeforeContinue.host.observeSuccessor = changedObserve;
  assert.equal((await changedBeforeContinue.run()).outcome, 'continued');
  assert.equal(changedBeforeContinue.effects.creates, 1); checks++;
  const reconciledFailure = fixture();
  reconciledFailure.host.createSuccessor = async () => { reconciledFailure.effects.creates++; throw new Error('Unknown creation.'); };
  assert.equal((await reconciledFailure.run()).outcome, 'await-host-confirmation');
  reconciledFailure.host.findSuccessor = async request => ({ ...request, status: 'failed', definitelyNotCreated: true, receiptRef: 'host-receipt:proven-absent' });
  assert.equal((await reconciledFailure.run()).currentTaskAction, 'continue');
  assert.equal((await reconciledFailure.read())[0].hostOutcome, 'failed');
  assert.equal(reconciledFailure.effects.creates, 1); checks++;
  const hostIds = ['generic', 'codex', 'claude-code', 'cursor', 'pi', 'hermes', 'workbuddy', 'windsurf', 'droid', 'antigravity', 'grok', 'opencode', 'future-agent'];
  const coverage = contextRotationHostCoverage();
  for (const hostId of hostIds) {
    assert.ok(coverage.some(row => row.hostId === hostId && row.rotationPort === 'unbound' && row.automaticRotationVerified === false), 'hook/Goal support must not be reported as an installed rotation port');
    const neutral = fixture();
    delete neutral.host.readNativeGoalState;
    neutral.host.readGoalState = async request => ({ ...request, schemaVersion: 1, state: 'absent', carrier: 'none', evidenceRef: 'host-receipt:goal-observed-absent' });
    assert.equal((await neutral.run({ ...base, successor: { ...base.successor, host: hostId } })).outcome, 'continued', 'every host uses the same controller without a Codex-specific Goal API');
    assert.equal(neutral.effects.creates, 1); assert.equal(neutral.effects.continues, 1); checks++;
  }
  for (const change of [
    { state: 'active', carrier: 'host-native' }, { state: 'active', carrier: 'devrules-adapter' },
    { state: 'paused', carrier: 'host-native' }, { state: 'unknown', carrier: 'unknown' }, { state: 'unsupported', carrier: 'unknown' },
    { state: 'absent', carrier: 'host-native' }, { hostId: 'another-agent' }, { sourceTaskId: 'another-session' },
    { evidenceRef: '' }, { state: 'invalid-or-private-body' },
  ]) {
    const retained = fixture();
    delete retained.host.readNativeGoalState;
    const originalGoal = { goalId: 'existing-goal', tokensUsed: 123, remainingTokens: 456, state: 'active' };
    const originalBytes = JSON.stringify(originalGoal);
    retained.host.readGoalState = async request => ({ ...request, schemaVersion: 1, state: 'absent', carrier: 'none', evidenceRef: 'host-receipt:goal-state', ...change, goal: originalGoal });
    const retention = await retained.run();
    assert.equal(retention.outcome, 'retain-native-goal-owner');
    if (change.state === 'paused') assert.equal(retention.currentTaskAction, 'suspend', 'rotation cannot resume a paused Goal');
    assert.equal(retained.effects.creates, 0); assert.equal(retained.effects.continues, 0);
    assert.equal(JSON.stringify(originalGoal), originalBytes, 'unproven carrier transfer must not rewrite its Goal or budget'); checks++;
  }
  const preferred = fixture();
  preferred.host.readGoalState = async request => ({ ...request, schemaVersion: 1, state: 'unknown', carrier: 'unknown', evidenceRef: 'host-receipt:generic-unknown' });
  assert.equal((await preferred.run()).outcome, 'retain-native-goal-owner', 'an unknown generic observation cannot fall through to a weaker legacy absence assertion');
  const declared = contextRotationHostCoverage({ bindings: { codex: preferred.host } }).find(row => row.hostId === 'codex');
  assert.equal(declared.rotationPort, 'declared-unverified'); assert.equal(declared.automaticRotationVerified, false); checks++;
  for (const carrier of ['unknown', 'none']) {
    const unclassified = fixture();
    unclassified.host.capabilities.goalExecutionTransfer = true;
    unclassified.host.readGoalState = async request => ({ ...request, schemaVersion: 1, state: 'active', carrier,
      canRebind: true, goalId: 'existing-goal', stateDigest: `sha256:${'a'.repeat(64)}`, evidenceRef: 'host-receipt:unclassified' });
    unclassified.host.rebindGoalExecution = async () => { throw new Error('An unclassified active carrier must never be released.'); };
    assert.equal((await unclassified.run()).outcome, 'retain-native-goal-owner');
    assert.deepEqual(unclassified.effects, { creates: 0, continues: 0, ensureCalls: 0 }); checks++;
  }
  for (const badReceipt of [null, { successorTaskId: 'foreign-successor' }, { sourceTaskId: 'foreign-source' }, { goalId: 'different-goal' },
    { stateDigest: `sha256:${'b'.repeat(64)}` }, { carrier: 'host-native' }, { status: 'unknown' }, { receiptRef: 'unbounded receipt' }]) {
    const rebound = fixture();
    const stateDigest = `sha256:${'a'.repeat(64)}`;
    rebound.host.capabilities.goalExecutionTransfer = true;
    rebound.host.readGoalState = async request => ({ ...request, schemaVersion: 1, state: 'active', carrier: 'devrules-adapter',
      canRebind: true, goalId: 'preserved-goal', stateDigest, evidenceRef: 'host-receipt:goal-state' });
    rebound.host.rebindGoalExecution = async request => ({ ...request, status: 'transferred',
      carrier: 'devrules-adapter', receiptRef: 'host-receipt:goal-adopted', ...badReceipt });
    const resumed = await rebound.run();
    assert.equal(resumed.outcome, badReceipt ? 'await-goal-transfer' : 'continued');
    assert.equal(rebound.effects.continues, badReceipt ? 0 : 1);
    if (!badReceipt) {
      assert.equal(resumed.nativeGoalTransferred, true);
      assert.equal((await rebound.run()).nativeGoalTransferred, true);
      assert.equal((await rebound.read())[0].continuationActivation.goalTransfer.goalId, 'preserved-goal');
    }
    checks++;
  }
  const unprovenRecovery = fixture();
  unprovenRecovery.host.capabilities.goalExecutionTransfer = true;
  unprovenRecovery.host.readGoalState = async request => ({ ...request, schemaVersion: 1, state: 'active', carrier: 'devrules-adapter',
    canRebind: true, goalId: 'preserved-goal', stateDigest: `sha256:${'a'.repeat(64)}`, evidenceRef: 'host-receipt:goal-state' });
  unprovenRecovery.host.rebindGoalExecution = async () => { throw new Error('completed continuation must use its readback'); };
  unprovenRecovery.host.readContinuation = async request => ({ ...request, status: 'continued', receiptRef: 'host-receipt:continued', goalTransfer: {
    status: 'unknown', sourceTaskId: 'source', successorTaskId: request.successorTaskId, goalId: 'preserved-goal',
    stateDigest: `sha256:${'a'.repeat(64)}`, carrier: 'devrules-adapter', receiptRef: 'host-receipt:unproven-owner' } });
  assert.equal((await unprovenRecovery.run()).outcome, 'await-goal-transfer');
  assert.equal(unprovenRecovery.effects.ensureCalls, 0); checks++;
  assert.equal(await fs.readFile(path.join(repo, 'plan.md'), 'utf8'), 'Preserve user data and finish the remaining requirement.');
  process.stdout.write(`${JSON.stringify({ status: 'pass', checks, liveHostVerified: false, nativeGoalTransferred: false })}\n`);
} finally { await fs.rm(root, { recursive: true, force: true }); }
