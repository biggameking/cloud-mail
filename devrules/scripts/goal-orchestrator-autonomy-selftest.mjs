#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  goalObstacleCheckpointInput,
  goalOrchestrationAcceptancePolicy,
  resolveGoalRoleObstacle,
} from './devrules-lib/goal/orchestrator-autonomy.mjs';

const state = {
  goal: {
    id: 'orchestrator-autonomy',
    objective: 'Implement the feature without invented blockers.',
    status: 'active',
    acceptanceCriteria: [{ id: 'feature', text: 'The feature works.' }],
    constraintPolicy: {
      schemaVersion: 1,
      byCriterionId: {
        feature: {
          source: 'user', sourceRef: 'user-request', obligation: 'required', applicability: 'current',
          verification: 'direct', blocking: true, protects: 'goal-outcome', actorKind: 'none', authorityClass: 'none',
        },
      },
      considerations: [{
        id: 'imagined-review', text: 'A producer approves.', source: 'agent-inferred', sourceRef: 'agent-inference',
        obligation: 'advisory', applicability: 'current', verification: 'direct', blocking: false,
        protects: 'implementation-quality', actorKind: 'workflow-role', authorityClass: 'none', admission: 'agent-inferred-advisory',
      }],
    },
  },
  autonomyDecision: null,
};

const policy = goalOrchestrationAcceptancePolicy(state);
assert.deepEqual(policy.blockingCriteria.map(({ id }) => id), ['feature']);
assert.deepEqual(policy.considerations.map(({ id }) => id), ['imagined-review']);
assert.equal(policy.contract.agentInferredConditionsCannotBlock, true);

const fakeApproval = resolveGoalRoleObstacle({
  state,
  role: 'manager',
  roundId: 'round-fake-approval',
  phase: 'game-production',
  result: {
    action: 'blocked',
    instruction: 'Wait for the producer to approve.',
    claimIds: ['feature'],
    obstacle: {
      obstacleId: 'producer-approval',
      blockedAction: 'Continue game implementation.',
      reason: 'The workflow producer has not approved.',
      classification: 'protected-authority',
      criterionId: 'feature',
      authority: { actorKind: 'workflow-role', authorityClass: 'none' },
    },
  },
});
assert.equal(fakeApproval.decision.disposition, 'delegate');
assert.equal(fakeApproval.nextAction, 'execute');
assert.match(fakeApproval.instruction, /delegate/i);

const unstructured = resolveGoalRoleObstacle({
  state,
  role: 'manager',
  roundId: 'round-unstructured',
  phase: 'implementation',
  result: { action: 'blocked', instruction: 'I cannot continue.', claimIds: ['feature'] },
});
assert.equal(unstructured.decision.disposition, 'reject-blocker');
assert.equal(unstructured.nextAction, 'record-continue');
assert.equal(unstructured.roundStatus, 'continue');

const repair = resolveGoalRoleObstacle({
  state,
  role: 'executor',
  roundId: 'round-repair',
  phase: 'test',
  result: {
    status: 'blocked',
    summary: 'Fixture setup failed.',
    obstacle: {
      obstacleId: 'fixture',
      blockedAction: 'Run the feature test.',
      reason: 'The test fixture cannot initialize.',
      classification: 'repairable-local',
      criterionId: 'feature',
    },
  },
});
assert.equal(repair.decision.disposition, 'repair');
assert.equal(repair.nextAction, 'record-continue');
assert.equal(repair.roundStatus, 'continue');
const checkpoint = goalObstacleCheckpointInput({ resolution: repair, role: 'executor', roundId: 'round-repair', phase: 'test', at: 2 });
assert.equal(checkpoint.attempt.obstacle.classification, 'repairable-local');
assert.equal(checkpoint.attempt.outcome, 'blocked');

const external = resolveGoalRoleObstacle({
  state,
  role: 'manager',
  roundId: 'round-external',
  phase: 'provider-readback',
  result: {
    action: 'wait',
    instruction: 'Wait for provider state.',
    claimIds: ['feature'],
    obstacle: {
      obstacleId: 'provider-state',
      blockedAction: 'Read provider state.',
      reason: 'Provider state is unchanged.',
      classification: 'transient-external',
      criterionId: 'feature',
      owner: 'provider',
      resumeCondition: 'Provider state changes.',
    },
  },
});
assert.equal(external.decision.disposition, 'await-external-change');
assert.equal(external.nextAction, 'wait');
assert.equal(external.roundStatus, 'waiting');

const independent = resolveGoalRoleObstacle({
  state,
  role: 'manager',
  roundId: 'round-independent',
  phase: 'platform',
  result: {
    action: 'wait',
    instruction: 'macOS is unavailable.',
    claimIds: ['feature'],
    obstacle: {
      obstacleId: 'macos',
      blockedAction: 'Run macOS target evidence.',
      reason: 'This host is Windows.',
      classification: 'transient-external',
      criterionId: 'feature',
      independentWork: [{ id: 'shared-implementation', status: 'available' }],
    },
  },
});
assert.equal(independent.decision.disposition, 'continue-independent');
assert.equal(independent.nextAction, 'execute');

const authority = resolveGoalRoleObstacle({
  state,
  role: 'manager',
  roundId: 'round-production',
  phase: 'release',
  result: {
    action: 'blocked',
    instruction: 'Production publication needs authority.',
    claimIds: ['feature'],
    obstacle: {
      obstacleId: 'production-release',
      blockedAction: 'Publish to Production.',
      reason: 'Production publication is not authorized.',
      classification: 'protected-authority',
      criterionId: 'feature',
      authority: { actorKind: 'human', authorityClass: 'public-release' },
    },
  },
});
assert.equal(authority.decision.disposition, 'request-authority');
assert.equal(authority.nextAction, 'wait');
assert.equal(authority.roundStatus, 'waiting');

console.log('Goal orchestrator autonomy selftest: PASS');
