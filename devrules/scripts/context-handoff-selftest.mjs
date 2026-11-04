#!/usr/bin/env node
// Oracle: the approved continuation contract requires preserved requirements,
// corrections, failures and counters, fresh file bytes, and one successor.
// Faults change actual files/counters/packet bytes; no live host is simulated as
// product-quality evidence. CLI output and the persisted registry are observed.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { buildContextHandoffPacket, contextHandoffState, renderContextHandoff, verifyContextHandoffEntry } from './devrules-lib/context-management/handoff.mjs';
import { assessContextCapacity } from './devrules-lib/context-management/capacity.mjs';
import { selectContextBoundary } from './devrules-lib/context-boundary-core.mjs';
import { verifyContextHandoffSources } from './devrules-lib/context-evaluation/segment-source-check.mjs';
import { runContextEvaluationCli } from './devrules-lib/context-evaluation-command.mjs';
import { runLifecyclePhaseHandoffCommand } from './devrules-lib/lifecycle-phase-handoff-orchestration.mjs';
import { sha256 } from './devrules-lib/retrospective-privacy.mjs';

const exec = promisify(execFile);
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devrules.mjs');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-handoff-'));
const repo = path.join(root, 'repo');
try {
  await fs.mkdir(repo);
  const git = async args => (await exec('git', ['-C', repo, ...args])).stdout.trim();
  await git(['init', '-b', 'main']);
  for (const [file, contents] of [['plan.md', 'Deliver the two requirements.'], ['corrections.md', 'Keep user data unchanged.'], ['proof.md', 'Phase A acceptance verified.'], ['work.mjs', 'export const value = 1;']]) await fs.writeFile(path.join(repo, file), contents);
  await git(['add', '.']);
  await git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'Fixture baseline']);
  const revision = await git(['rev-parse', 'HEAD']);
  await fs.writeFile(path.join(repo, 'work.mjs'), 'export const value = 2;');
  const source = async (id, ref, kind) => ({ id, ref: `repo:${ref}`, digest: `sha256:${sha256(await fs.readFile(path.join(repo, ref), 'utf8'))}`, kind });
  const sources = await Promise.all([source('plan', 'plan.md', 'authority'), source('correction', 'corrections.md', 'user-correction'), source('proof', 'proof.md', 'verification'), source('work', 'work.mjs', 'artifact')]);
  const entryIdentity = { repository: 'project:fixture', git: revision, devrulesRuntime: 'devrules:test', projectTruth: 'truth:1', phaseGoal: 'phase-b:1', continuationArtifact: 'artifact:canonical-state' };
  const state = {
    schemaVersion: 1, initiativeId: 'initiative-1', anchorTaskId: 'anchor-1', sourceTaskId: 'source-1',
    project: { logicalProjectId: 'fixture', logicalDeviceId: 'fixture-device', repositoryRef: 'project:fixture' },
    phaseId: 'phase-b', entryIdentity, objective: { text: 'Deliver both requirements.', sourceIds: ['plan'] },
    requirements: [
      { id: 'A', text: 'Existing behavior stays verified.', status: 'verified', sourceIds: ['plan'], evidenceSourceIds: ['proof'] },
      { id: 'B', text: 'Implement the remaining behavior.', status: 'active', sourceIds: ['plan'], evidenceSourceIds: [] },
    ],
    corrections: [{ id: 'C', text: 'Keep user data unchanged.', sourceIds: ['correction'] }],
    decisions: [{ id: 'D', text: 'Use the existing owner.', status: 'confirmed', sourceIds: ['plan'] }, { id: 'P', text: 'A possible alternative.', status: 'proposed', sourceIds: ['plan'] }, { id: 'R', text: 'Do not retry the rejected approach.', status: 'rejected', sourceIds: ['plan'] }],
    failures: [{ id: 'F', actionId: 'old-action', attemptKey: 'unchanged-input', reason: 'The old attempt did not advance B.', sourceIds: ['proof'] }],
    nextActions: [{ id: 'next-action', criterionId: 'B', text: 'Inspect the changed input before implementing B.', attemptKey: 'changed-input', sourceIds: ['work'] }],
    workspace: { revision, dirtyPaths: [{ path: 'work.mjs', digest: sources[3].digest, owner: 'protected-other-task' }] },
    accounting: { inputTokens: 100, outputTokens: 20, cost: null, noProgressTurns: 3, failedAttempts: 1, handoffs: 2 }, sources,
  };
  const packet = buildContextHandoffPacket(state);
  assert.deepEqual(contextHandoffState(packet), state, 'the structural round trip preserves all canonical values');
  assert.equal(packet.persistent.corrections[0].text, 'Keep user data unchanged.');
  assert.equal(packet.persistent.decisions.length, 1);
  assert.equal(packet.archive.decisions[0].status, 'proposed');
  assert.match(renderContextHandoff(packet), /尚未验证/);
  const rendered = renderContextHandoff(buildContextHandoffPacket({ ...state, nextActions: [{ ...state.nextActions[0], attemptKey: 'fresh-source-digest-3' }] }));
  for (const literal of ['phase-b', 'source-1', 'fixture-device', 'artifact:canonical-state', 'fresh-source-digest-3']) assert.ok(rendered.includes(literal), 'the human-readable document retains entry identity and next-attempt inputs, not only the JSON packet');
  const observed = { packetDigest: packet.packetDigest, entryIdentity, workspace: state.workspace, accounting: state.accounting, nextActionId: 'next-action' };
  assert.equal(verifyContextHandoffEntry(packet, observed).status, 'pass');
  assert.ok(verifyContextHandoffEntry(packet, { ...observed, accounting: { ...state.accounting, cost: 0 } }).issues.includes('accounting-unknown-replaced:cost'), 'an unmeasured cumulative cost cannot become zero at entry');
  for (const key of ['inputTokens', 'outputTokens', 'noProgressTurns', 'failedAttempts', 'handoffs']) {
    const result = verifyContextHandoffEntry(packet, { ...observed, accounting: { ...state.accounting, [key]: 0 } });
    assert.ok(result.issues.includes(`accounting-reset:${key}`), `rotation must not reset ${key}`);
  }
  const damaged = structuredClone(packet);
  damaged.persistent.corrections = [];
  assert.throws(() => contextHandoffState(damaged), /digest/);
  assert.throws(() => buildContextHandoffPacket({ ...state, rawTranscript: 'history' }), /shape/);
  assert.throws(() => buildContextHandoffPacket({ ...state, nextActions: [{ ...state.nextActions[0], id: 'old-action', attemptKey: 'unchanged-input' }] }), /unchanged failed/);
  assert.throws(() => buildContextHandoffPacket({ ...state, requirements: [{ ...state.requirements[0], evidenceSourceIds: [] }, state.requirements[1]] }), /requires evidence/);
  assert.throws(() => buildContextHandoffPacket({ ...state, objective: { ...state.objective, text: 'sk-proj-prohibited-secret-token-value' } }), /private data/);
  assert.equal((await verifyContextHandoffSources(packet, { repo })).status, 'pass');

  const capacity = { schemaVersion: 1, effectiveTokens: 60, windowTokens: 100, nextWorkTokens: 30, handoffReserveTokens: 15, safeBoundary: false, contextRelatedRegression: false, unchangedFailure: false };
  assert.equal(assessContextCapacity(capacity).recommendation, 'prepare-handoff');
  assert.equal(assessContextCapacity({ ...capacity, safeBoundary: true }).recommendation, 'handoff-at-boundary');
  assert.equal(assessContextCapacity({ ...capacity, effectiveTokens: null }).observationStatus, 'unknown');
  assert.equal(assessContextCapacity({ ...capacity, unchangedFailure: true }).recommendation, 'diagnose-current');
  assert.equal(selectContextBoundary({ capacity, compact: 'available' }).requiredAction.kind, 'prepare', 'pressure before a safe boundary cannot trigger even native compaction');
  assert.equal(selectContextBoundary({ capacity: { ...capacity, safeBoundary: true }, compact: 'available' }).outcome, 'compact-current', 'safe same-phase work retains native compaction');
  assert.equal(selectContextBoundary({ capacity, samePhaseRecovery: true }).outcome, 'continue-current', 'a recovery request cannot override an observed unsafe boundary');
  assert.equal(selectContextBoundary({ capacity, phaseAccepted: true, nextPhaseAuthorized: true, explicitStopAfterPhase: true }).outcome, 'stop-after-current-phase', 'user stopping after acceptance outranks context preparation');
  assert.equal(selectContextBoundary({ capacity, phaseAccepted: true, nextPhaseAuthorized: false }).outcome, 'stop-after-current-phase', 'context pressure cannot authorize the next phase');
  assert.equal(selectContextBoundary({ capacity: { ...capacity, unchangedFailure: true }, phaseAccepted: true, nextPhaseAuthorized: false }).outcome, 'stop-after-current-phase', 'failure diagnosis cannot reopen an accepted phase without scope');
  assert.equal(selectContextBoundary({ capacity: { ...capacity, unchangedFailure: true } }).requiredAction.kind, 'inspect');

  const inputFile = path.join(root, 'canonical.json');
  await fs.writeFile(inputFile, JSON.stringify(state));
  const built = JSON.parse((await exec(process.execPath, [cli, 'context', 'handoff-build', '--input', inputFile, '--json'])).stdout);
  assert.equal(built.packet.packetDigest, packet.packetDigest);
  assert.equal(built.sourceFreshnessVerified, false, 'preparation is not live acceptance');
  const checkFile = path.join(root, 'check.json');
  await fs.writeFile(checkFile, JSON.stringify({ packet, observed }));
  const checked = JSON.parse((await exec(process.execPath, [cli, 'context', 'handoff-check', '--input', checkFile, '--repo', repo, '--json'])).stdout);
  assert.equal(checked.status, 'pass');
  assert.equal(checked.nativeGoalTransferred, false);

  const filePath = path.join(root, 'handoffs.json');
  const apply = (command, input) => runLifecyclePhaseHandoffCommand({ command, input, apply: true, filePath, repo });
  const dispatch = {
    schemaVersion: 1, handoffId: 'handoff-1', initiativeId: 'initiative-1', continuationIntent: 'cross_phase', actorRole: 'main', actorTaskId: 'source-1',
    currentPhaseId: 'phase-a', nextPhaseId: 'phase-b', acceptance: { status: 'passed', acceptedAt: '2026-10-07T00:00:00.000Z', evidence: ['proof:phase-a'] },
    entryIdentity, successor: { host: 'fixture', targetRef: 'project:fixture', title: 'Phase B', goal: 'Implement B', prompt: 'Continue the accepted work.' },
    hostCapabilities: { createTask: true, returnTaskIdentity: true }, pendingAttempts: [], handoffPacket: packet,
  };
  const recovery = { ...dispatch, handoffId: 'recovery-1', continuationIntent: 'same_phase', currentPhaseId: 'phase-b',
    acceptance: null, capacity: { ...capacity, safeBoundary: true }, successor: { ...dispatch.successor, goal: state.objective.text } };
  const recoveryFile = path.join(root, 'recovery.json');
  const recover = (command, input) => runLifecyclePhaseHandoffCommand({ command, input, apply: true, filePath: recoveryFile, repo });
  for (const invalid of [
    { ...recovery, acceptance: dispatch.acceptance }, { ...recovery, nextPhaseId: 'other-phase' },
    { ...recovery, capacity }, { ...recovery, capacity: { ...capacity, safeBoundary: true, unchangedFailure: true } },
    { ...recovery, successor: dispatch.successor }, { ...recovery, handoffPacket: undefined },
    { ...recovery, successor: { ...recovery.successor, prompt: '字'.repeat(6000) } },
  ]) {
    assert.equal((await recover('dispatch', invalid)).status, 'fail', 'rotation cannot fabricate phase completion, discard identity, bypass an unsafe boundary or reset an unchanged failed attempt');
    await assert.rejects(fs.stat(recoveryFile), { code: 'ENOENT' });
  }
  const recoveryDispatch = await recover('dispatch', recovery);
  assert.equal(recoveryDispatch.hostAction.phaseAccepted, false);
  assert.equal(recoveryDispatch.hostAction.continuationIntent, 'same_phase');
  assert.equal(recoveryDispatch.currentTaskAction, 'suspend');
  assert.equal((await recover('dispatch', recovery)).hostAction, null);
  const recoveryConfirm = { schemaVersion: 1, handoffId: 'recovery-1', actorRole: 'main', actorTaskId: 'source-1', dispatchAttemptKey: recoveryDispatch.hostAction.dispatchAttemptKey, successorTaskId: 'recovery-successor', successorGoal: state.objective.text };
  assert.equal((await recover('confirm', recoveryConfirm)).currentTaskAction, 'suspend');
  const recoveryEnter = { schemaVersion: 1, handoffId: 'recovery-1', actorRole: 'successor', actorTaskId: 'recovery-successor', observedGoal: state.objective.text, observedEntryIdentity: entryIdentity, observedPendingAttempts: [], revalidationEvidence: [], observedHandoff: observed };
  const recoveryEntered = await recover('enter', recoveryEnter);
  assert.equal(recoveryEntered.state, 'entered');
  assert.equal(recoveryEntered.successorTaskAction, 'continue');
  assert.equal(recoveryEntered.phaseAccepted, false);
  assert.equal(recoveryEntered.handoffs[0].acceptance, null, 'successful rotation does not accept the unfinished phase');
  assert.equal(contextHandoffState(recoveryEntered.handoffs[0].handoffPacket).requirements[1].status, 'active');
  assert.equal(recoveryEntered.handoffVerification.nativeGoalTransferred, false);
  const unavailableFile = path.join(root, 'unavailable-recovery.json');
  const unavailableInput = { ...recovery, handoffId: 'recovery-unavailable', hostCapabilities: { createTask: false, returnTaskIdentity: false } };
  const unavailableRecovery = await runLifecyclePhaseHandoffCommand({ command: 'dispatch', input: unavailableInput, apply: true, filePath: unavailableFile, repo });
  assert.equal(unavailableRecovery.currentTaskAction, 'continue', 'missing host creation leaves the unfinished phase with the original executor');
  assert.equal(unavailableRecovery.hostAction, null);
  const nowAvailable = await runLifecyclePhaseHandoffCommand({ command: 'dispatch', input: { ...unavailableInput, hostCapabilities: recovery.hostCapabilities }, apply: true, filePath: unavailableFile, repo });
  assert.equal(nowAvailable.hostAction.kind, 'create-successor-task', 'new availability admits the first creation after no host request was previously emitted');
  assert.equal(nowAvailable.handoffs.length, 1, 'availability recovery retains the same transfer record');
  assert.equal(nowAvailable.handoffs[0].availabilityAttemptKey, unavailableRecovery.handoffs[0].dispatchAttemptKey);
  assert.equal((await runLifecyclePhaseHandoffCommand({ command: 'dispatch', input: { ...unavailableInput, hostCapabilities: recovery.hostCapabilities }, apply: true, filePath: unavailableFile, repo })).hostAction, null);
  const failedFile = path.join(root, 'failed-recovery.json');
  const failedDispatch = await runLifecyclePhaseHandoffCommand({ command: 'dispatch', input: recovery, apply: true, filePath: failedFile, repo });
  const failedRecovery = await runLifecyclePhaseHandoffCommand({ command: 'defer', input: { ...recoveryConfirm, dispatchAttemptKey: failedDispatch.hostAction.dispatchAttemptKey, hostOutcome: 'failed', reason: 'Host creation failed without creating an executor.' }, apply: true, filePath: failedFile, repo });
  assert.equal(failedRecovery.currentTaskAction, 'continue');
  assert.equal(failedRecovery.progress.continueIndependentWork, true);assert.equal(failedRecovery.progress.suspendGoal, false);
  assert.equal(failedRecovery.progress.hostGoalDirective, 'continue-independent-work', 'host directive agrees with continuing the original unfinished work');
  assert.equal((await runLifecyclePhaseHandoffCommand({ command: 'dispatch', input: recovery, apply: true, filePath: failedFile, repo })).hostAction, null, 'failed creation is not replayed');
  const ambiguousFile = path.join(root, 'ambiguous-recovery.json');
  const ambiguousDispatch = await runLifecyclePhaseHandoffCommand({ command: 'dispatch', input: recovery, apply: true, filePath: ambiguousFile, repo });
  const ambiguousInput = { ...recoveryConfirm, dispatchAttemptKey: ambiguousDispatch.hostAction.dispatchAttemptKey, hostOutcome: 'ambiguous', reason: 'Host outcome cannot be reconciled yet.' };
  const ambiguousRecovery = await runLifecyclePhaseHandoffCommand({ command: 'defer', input: ambiguousInput, apply: true, filePath: ambiguousFile, repo });
  assert.equal(ambiguousRecovery.currentTaskAction, 'suspend');
  assert.equal(ambiguousRecovery.progress.suspendGoal, true);assert.equal(ambiguousRecovery.progress.hostGoalDirective, 'suspend');
  assert.equal((await runLifecyclePhaseHandoffCommand({ command: 'dispatch', input: recovery, apply: true, filePath: ambiguousFile, repo })).hostAction, null, 'ambiguous creation is never repeated');
  const reconciled = await runLifecyclePhaseHandoffCommand({ command: 'confirm', input: { ...recoveryConfirm, dispatchAttemptKey: ambiguousDispatch.hostAction.dispatchAttemptKey }, apply: true, filePath: ambiguousFile, repo });
  assert.equal(reconciled.state, 'confirmed', 'an exact later host result resolves ambiguity without another creation');
  assert.equal((await runLifecyclePhaseHandoffCommand({ command: 'enter', input: recoveryEnter, apply: true, filePath: ambiguousFile, repo })).state, 'entered');
  const dispatched = await apply('dispatch', dispatch);
  assert.equal(dispatched.status, 'pass');
  assert.equal(dispatched.currentTaskAction, 'suspend');
  assert.match(dispatched.hostAction.prompt, /Keep user data unchanged/);
  assert.equal(dispatched.hostAction.entryRequired, true);
  assert.equal((await apply('dispatch', dispatch)).hostAction, null, 'duplicate dispatch emits no second creation');
  const confirmation = { schemaVersion: 1, handoffId: 'handoff-1', actorRole: 'main', actorTaskId: 'source-1', dispatchAttemptKey: dispatched.hostAction.dispatchAttemptKey, successorTaskId: 'successor-1', successorGoal: 'Implement B' };
  assert.equal((await apply('confirm', confirmation)).currentTaskAction, 'suspend', 'creation alone does not complete structured transfer');
  const enter = { schemaVersion: 1, handoffId: 'handoff-1', actorRole: 'successor', actorTaskId: 'successor-1', observedGoal: 'Implement B', observedEntryIdentity: entryIdentity, observedPendingAttempts: [], revalidationEvidence: [], observedHandoff: observed };
  assert.equal((await apply('enter', { ...enter, observedHandoff: { ...observed, accounting: { ...state.accounting, noProgressTurns: 0 } } })).status, 'revalidation-required');
  await fs.writeFile(path.join(repo, 'proof.md'), 'New verification replaces the old evidence.');
  assert.equal((await apply('enter', enter)).status, 'fail', 'changed bytes cannot be promoted by a free-form success assertion');
  const freshState = structuredClone(state);
  freshState.sources[2] = await source('proof', 'proof.md', 'verification');
  freshState.workspace.dirtyPaths.push({ path: 'proof.md', digest: freshState.sources[2].digest, owner: 'task' });
  const freshPacket = buildContextHandoffPacket(freshState);
  const refresh = { ...confirmation, previousPacketDigest: packet.packetDigest, handoffPacket: freshPacket };
  const unchangedRegistry = await fs.readFile(filePath, 'utf8');
  for (const changedState of [
    { ...freshState, corrections: [] },
    { ...freshState, failures: [] },
    { ...freshState, decisions: freshState.decisions.filter(item => item.status !== 'rejected') },
    { ...freshState, accounting: { ...freshState.accounting, handoffs: 0 } },
  ]) {
    const rejected = await apply('refresh', { ...refresh, handoffPacket: buildContextHandoffPacket(changedState) });
    assert.equal(rejected.status, 'fail', 'refresh cannot erase the carried contract, failures or history');
    assert.equal(rejected.hostAction, null);
    assert.equal(await fs.readFile(filePath, 'utf8'), unchangedRegistry, 'a rejected refresh cannot corrupt the confirmed record');
  }
  assert.equal((await apply('refresh', { ...refresh, previousPacketDigest: freshPacket.packetDigest })).status, 'fail', 'refresh must identify the exact previous snapshot');
  const refreshed = await apply('refresh', refresh);
  assert.equal(refreshed.status, 'pass');
  assert.equal(refreshed.hostAction, null, 'source refresh preserves the confirmed successor');
  const freshObserved = { ...observed, packetDigest: freshPacket.packetDigest, workspace: freshState.workspace };
  const entered = await apply('enter', { ...enter, observedHandoff: freshObserved });
  assert.equal(entered.status, 'pass');
  assert.equal(entered.state, 'entered');
  assert.equal(entered.currentTaskAction, 'complete');
  assert.equal(entered.successorTaskAction, 'continue');
  assert.equal(entered.handoffVerification.nativeGoalTransferred, false);
  assert.equal((await apply('enter', { ...enter, observedHandoff: freshObserved })).status, 'current');
  assert.equal((await apply('refresh', { ...refresh, previousPacketDigest: freshPacket.packetDigest })).status, 'fail', 'accepted entry is immutable');
  assert.equal(await fs.readFile(path.join(repo, 'work.mjs'), 'utf8'), 'export const value = 2;', 'protected dirty bytes remain unchanged');
  await fs.writeFile(path.join(repo, 'unlisted.mjs'), 'new dirty file');
  const unavailable = await verifyContextHandoffSources(freshPacket, { repo });
  assert.ok(unavailable.workspace.issues.includes('dirty-path-set-changed'));
  const result = await runContextEvaluationCli(['handoff-check', '--input', checkFile, '--repo', repo, '--json']);
  assert.equal(result.exitCode, 1, 'CLI failure stays visible');
  await fs.rm(path.join(repo, 'unlisted.mjs'));
  await fs.writeFile(path.join(repo, 'work.mjs'), 'export const value = 3;');
  await git(['add', 'work.mjs']);
  await fs.writeFile(path.join(repo, 'work.mjs'), 'export const value = 1;');
  const stagedState = structuredClone(freshState);
  stagedState.sources[3] = await source('work', 'work.mjs', 'artifact');
  stagedState.workspace.dirtyPaths[0].digest = stagedState.sources[3].digest;
  assert.ok((await verifyContextHandoffSources(buildContextHandoffPacket(stagedState), { repo })).workspace.issues.includes('staged-path-unrecorded'), 'working files matching HEAD cannot conceal a protected staged delta');
  stagedState.workspace.dirtyPaths[0].indexDigest = `sha256:${sha256('export const value = 3;')}`;
  const stagedPacket = buildContextHandoffPacket(stagedState);
  assert.equal((await verifyContextHandoffSources(stagedPacket, { repo })).status, 'pass', 'different working and staged bytes are carried independently');
  await fs.writeFile(path.join(repo, 'work.mjs'), 'export const value = 4;');
  await git(['add', 'work.mjs']);
  await fs.writeFile(path.join(repo, 'work.mjs'), 'export const value = 1;');
  assert.ok((await verifyContextHandoffSources(stagedPacket, { repo })).workspace.issues.includes('staged-bytes-changed'), 'changed index bytes fail even when working bytes and dirty paths match');
  await git(['restore', '--staged', '--', 'work.mjs']);
  await fs.writeFile(path.join(repo, 'work.mjs'), 'export const value = 2;');
  const deleted = structuredClone(freshState);
  deleted.sources = deleted.sources.filter(item => item.id !== 'work');
  deleted.nextActions[0].sourceIds = ['plan'];
  deleted.workspace.dirtyPaths[0].digest = 'absent';
  await fs.rm(path.join(repo, 'work.mjs'));
  const deletedPacket = buildContextHandoffPacket(deleted);
  assert.equal((await verifyContextHandoffSources(deletedPacket, { repo })).status, 'pass', 'a real recorded deletion remains recoverable');
  await fs.writeFile(path.join(repo, 'work.mjs'), 'export const value = 2;');
  assert.ok((await verifyContextHandoffSources(deletedPacket, { repo })).workspace.issues.includes('deleted-path-restored'), 'restoration is a changed workspace even with the same dirty path set');
  await fs.rm(path.join(repo, 'work.mjs'));
  await fs.symlink(path.join(repo, 'plan.md'), path.join(repo, 'work.mjs'));
  assert.equal((await verifyContextHandoffSources(freshPacket, { repo })).status, 'degraded', 'a symlink cannot impersonate the protected file');
  console.log('context handoff selftest passed: structured retention, source/entry challenges, single-successor persistence and refresh');
} finally { await fs.rm(root, { recursive: true, force: true }); }
