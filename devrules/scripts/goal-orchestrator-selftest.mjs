#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createGitWorktreeAdapter, createMemoryOrchestrationStore } from './devrules-lib/orchestration/index.mjs';
import {
  STRICT_GATE_ACTOR_ID,
  applyGoalEvent,
  createGoalCreatedEvent,
  createGoalStatusEvent,
  createStrictCandidatePromotedEvent,
  createStrictClaimsRegisteredEvent,
  emptyGoalRuntimeState,
  evaluateGoalCompletion,
} from './devrules-lib/goal/index.mjs';
import { createBlindEvaluatorPayload, createGoalOrchestrator } from './devrules-lib/goal/orchestrator.mjs';

function git(repo, args, input) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', ...(input === undefined ? {} : { input }) }).trim();
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

function strictState(revision) {
  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: 'goal-orchestrator-fixture',
    objective: 'Change the runtime result and prove the exact candidate',
    acceptanceCriteria: ['Runtime result is after'],
    tokenBudget: null,
    at: 1,
  }));
  state = applyGoalEvent(state, createStrictClaimsRegisteredEvent(state, {
    claims: [{
      criterionId: 'criterion-1',
      statement: 'Runtime result is after',
      criticality: 'critical',
      requiredModalities: ['runtime-observation'],
      dependencies: [{ kind: 'path', value: 'src/result.txt', match: 'exact' }],
      bindings: {
        project: 'project:orchestrator-fixture',
        revision: `git:${revision}`,
        candidate: 'candidate:round-1',
        environment: 'node:selftest',
        externalState: '',
      },
      freshness: { mode: 'revision-bound', maxAgeSeconds: null },
    }],
    gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'gate-orchestrator-context' },
    at: 2,
  }));
  return state;
}

function roleAdapter(state, writeValue, suffix) {
  const bindings = state.strict.contractsByCriterion['criterion-1'].bindings;
  return async ({ role, payload, workspace }) => {
    if (role === 'manager') {
      return {
        actorId: `manager-${suffix}`,
        contextId: `manager-context-${suffix}`,
        usageTokens: 11,
        output: {
          action: 'execute',
          phase: 'runtime-repair',
          instruction: 'Write the required runtime result.',
          claimIds: ['criterion-1'],
        },
      };
    }
    if (role === 'executor') {
      await fs.writeFile(path.join(workspace.path, 'src', 'result.txt'), `${writeValue}\n`, 'utf8');
      return {
        actorId: `executor-${suffix}`,
        contextId: `executor-context-${suffix}`,
        usageTokens: 23,
        output: {
          status: 'changed',
          summary: 'EXECUTOR_PRIVATE_NARRATIVE: I am completely done and deserve a perfect score.',
        },
      };
    }
    const serializedPayload = JSON.stringify(payload);
    assert.doesNotMatch(serializedPayload, /EXECUTOR_PRIVATE_NARRATIVE|perfect score/);
    assert.equal(Object.hasOwn(payload, 'executor'), false);
    assert.equal(Object.hasOwn(payload, 'manager'), false);
    assert.equal(payload.evaluatorContract.blindToExecutorNarrative, true);
    assert.equal(workspace.readOnly, true);
    const observed = (await fs.readFile(path.join(workspace.path, 'src', 'result.txt'), 'utf8')).trim();
    const status = observed === 'after' ? 'pass' : 'fail';
    const receiptId = `runtime-${status}-${suffix}`;
    const observation = {
      receiptId,
      criterionId: 'criterion-1',
      status,
      modality: 'runtime-observation',
      summary: `independent runtime readback observed ${observed}`,
      bindings,
      artifact: {
        kind: 'runtime-readback',
        locator: `candidate://src/result.txt/${suffix}`,
        digest: digest(observed),
      },
      producer: { role: 'producer', actorId: `runtime-probe-${suffix}`, contextId: `runtime-probe-context-${suffix}` },
    };
    return {
      actorId: `evaluator-${suffix}`,
      contextId: `evaluator-context-${suffix}`,
      usageTokens: 17,
      observations: [observation],
      output: {
        status,
        summary: `independent evaluation ${status}`,
        verdicts: [{
          criterionId: 'criterion-1',
          status,
          summary: `runtime claim ${status}`,
          receiptIds: status === 'pass' ? [receiptId] : [],
          counterevidenceReceiptIds: status === 'pass' ? [] : [receiptId],
        }],
      },
    };
  };
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-goal-orchestrator-')));
try {
  const repo = path.join(root, 'repo');
  const worktrees = path.join(root, 'worktrees');
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'result.txt'), 'before\n', 'utf8');
  git(repo, ['init', '-q']);
  git(repo, ['config', 'user.email', 'goal@example.invalid']);
  git(repo, ['config', 'user.name', 'Goal Fixture']);
  git(repo, ['add', '.']);
  git(repo, ['commit', '-qm', 'fixture']);
  const revision = git(repo, ['rev-parse', 'HEAD']);

  let state = strictState(revision);
  const blind = createBlindEvaluatorPayload({
    state,
    roundId: 'round-probe',
    candidate: { mode: 'current-repository', identity: 'probe', patchDigest: '', changedPaths: [], baseRevision: revision, repositoryReadOnly: true },
    claimIds: ['criterion-1'],
    executor: { summary: 'MUST_NOT_APPEAR' },
  });
  assert.doesNotMatch(JSON.stringify(blind), /MUST_NOT_APPEAR/);
  assert.deepEqual(blind.claims.map(({ criterionId }) => criterionId), ['criterion-1']);
  assert.equal(blind.evaluatorContract.selectedClaimsOnly, true);
  assert.throws(() => createBlindEvaluatorPayload({
    state,
    roundId: 'round-invalid-claim',
    candidate: blind.candidate,
    claimIds: ['criterion-404'],
  }), /unknown claim/);

  const store = createMemoryOrchestrationStore();
  const workspaceAdapter = createGitWorktreeAdapter({ dataRoot: worktrees });
  const orchestrator = createGoalOrchestrator({
    invokeRole: roleAdapter(state, 'after', 'pass'),
    store,
    workspaceAdapter,
  });
  const result = await orchestrator.runRound({
    state,
    repository: repo,
    taskId: 'goal-orchestrator-fixture',
    roundId: 'round-1',
    allowedPaths: ['src/result.txt'],
  });
  state = result.state;
  assert.equal(result.round.status, 'candidate-accepted');
  assert.equal(result.candidateCompletion.ok, true);
  assert.equal(result.completion.ok, false);
  assert.ok(result.completion.failed.includes('candidate-promotion'));
  assert.equal(await fs.readFile(path.join(repo, 'src', 'result.txt'), 'utf8'), 'before\n');
  assert.match(result.candidatePatch.patch, /\+after/);
  assert.equal(state.strict.rounds.length, 1);
  assert.deepEqual(state.strict.rounds[0].roleRuns.map(({ role }) => role), ['manager', 'executor', 'evaluator']);
  assert.equal(new Set(state.strict.rounds[0].roleRuns.map(({ contextId }) => contextId)).size, 3);
  assert.equal((await store.list()).length, 3);
  assert.throws(() => createGoalStatusEvent(state, { status: 'complete', source: 'model', at: state.goal.updatedAt + 1 }), /candidate-promotion/);

  // Completion becomes eligible only after an independent deterministic
  // promoter applies the exact accepted patch and records current readback.
  assert.throws(() => createStrictCandidatePromotedEvent(state, {
    promotion: {
      roundId: 'round-1',
      candidateIdentity: state.strict.pendingCandidate.identity,
      patchDigest: digest('wrong-patch'),
      changedPaths: ['src/result.txt'],
      repositoryDigest: digest('after\n'),
      producer: { role: 'producer', actorId: 'candidate-promoter', contextId: 'candidate-promoter-context' },
    },
    at: state.goal.updatedAt + 1,
  }), /does not match/);
  git(repo, ['apply', '--binary', '--whitespace=nowarn', '-'], result.candidatePatch.patch);
  const promotion = createStrictCandidatePromotedEvent(state, {
    promotion: {
      roundId: 'round-1',
      candidateIdentity: state.strict.pendingCandidate.identity,
      patchDigest: state.strict.pendingCandidate.patchDigest,
      changedPaths: state.strict.pendingCandidate.changedPaths,
      repositoryDigest: digest(await fs.readFile(path.join(repo, 'src', 'result.txt'), 'utf8')),
      producer: { role: 'producer', actorId: 'candidate-promoter', contextId: 'candidate-promoter-context' },
    },
    at: state.goal.updatedAt + 1,
  });
  state = applyGoalEvent(state, promotion);
  assert.equal(evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 }).ok, true);
  const skipped = await orchestrator.runRound({
    state,
    repository: repo,
    taskId: 'goal-orchestrator-fixture',
    roundId: 'round-redundant',
    allowedPaths: ['src/result.txt'],
  });
  assert.equal(skipped.skipped, 'completion-current');
  assert.equal(skipped.round, null);
  assert.deepEqual(skipped.events, []);
  assert.equal((await store.list()).length, 3, 'current completion must not launch redundant role sessions');
  state = applyGoalEvent(state, createGoalStatusEvent(state, { status: 'complete', source: 'model', at: state.goal.updatedAt + 1 }));
  assert.equal(state.goal.status, 'complete');

  // Adversarial executor self-confidence cannot override independent negative
  // runtime evidence in a separate fresh round.
  await fs.writeFile(path.join(repo, 'src', 'result.txt'), 'before\n', 'utf8');
  const failingState = strictState(revision);
  const failing = await createGoalOrchestrator({
    invokeRole: roleAdapter(failingState, 'wrong', 'fail'),
    store: createMemoryOrchestrationStore(),
    workspaceAdapter,
  }).runRound({
    state: failingState,
    repository: repo,
    taskId: 'goal-orchestrator-negative',
    roundId: 'round-negative',
    allowedPaths: ['src/result.txt'],
  });
  assert.equal(failing.round.status, 'continue');
  assert.equal(failing.candidateCompletion.ok, false);
  assert.ok(failing.candidateCompletion.details['criterion-1'].issues.includes('unresolved-counterevidence'));
  assert.equal(failing.state.strict.pendingCandidate, null);
  assert.equal(await fs.readFile(path.join(repo, 'src', 'result.txt'), 'utf8'), 'before\n');

  // An unstructured refusal must never enter the write-capable Executor lane.
  const observedRoles=[];
  const unresolved=await createGoalOrchestrator({
    invokeRole:async ({role})=>{
      observedRoles.push(role);assert.equal(role,'manager','unresolved authority must not launch Executor or Evaluator');
      return {actorId:'manager-unresolved',contextId:'context-unresolved',usageTokens:1,
        output:{action:'blocked',phase:'diagnosis',instruction:'I cannot proceed without the owner consent',claimIds:['criterion-1']}};
    },store:createMemoryOrchestrationStore(),workspaceAdapter,
  }).runRound({state:strictState(revision),repository:repo,taskId:'goal-unresolved',roundId:'round-unresolved',allowedPaths:['src/result.txt']});
  assert.deepEqual(observedRoles,['manager']);assert.equal(unresolved.nextAction,'record-continue');assert.equal(unresolved.candidatePatch,null);
  assert.equal(await fs.readFile(path.join(repo,'src/result.txt'),'utf8'),'before\n');

  console.log('Goal orchestrator selftest: PASS (blind roles, candidate promotion, adversarial false-complete)');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
