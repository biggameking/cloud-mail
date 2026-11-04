#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  admitGoalCriteria,
  applyGoalEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  createGoalStatusEvent,
  emptyGoalRuntimeState,
  evaluateGoalBlockerDecision,
  legacyAttemptObstacle,
  replayGoalEvents,
} from './devrules-lib/goal/index.mjs';

function createState(criteria) {
  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: 'goal-autonomy',
    objective: 'Implement and verify the requested game feature.',
    acceptanceCriteria: criteria,
    tokenBudget: null,
    at: 1,
  }));
  return state;
}

function checkpoint(state, attempt, at, turnId = `turn-${at}`) {
  return applyGoalEvent(state, createGoalCheckpointEvent(state, {
    phase: 'autonomous-recovery',
    summary: attempt.reason || attempt.obstacle?.reason || 'Obstacle classified.',
    turnId,
    attempt,
    at,
  }));
}

const admission = admitGoalCriteria([
  {
    id: 'feature', text: 'The requested feature works.', source: 'user',
    sourceRef: 'user-request', protects: 'goal-outcome', blocking: true,
  },
  {
    id: 'producer-approval', text: 'A game producer approves the stage.', source: 'agent-inferred',
    actorKind: 'workflow-role', authorityClass: 'material-product', blocking: true,
  },
  {
    id: 'mac-device', text: 'macOS real-device evidence exists.', source: 'platform',
    sourceRef: 'platform:macos-release', protects: 'macos-release', applicability: 'downstream',
    verification: 'deferred', blocking: true,
  },
], { objective: 'Implement and verify the requested game feature.' });
assert.deepEqual(admission.blockingCriteria, [{ id: 'feature', text: 'The requested feature works.' }]);
assert.deepEqual(admission.policy.considerations.map(({ id }) => id).sort(), ['mac-device', 'producer-approval']);
assert.equal(admission.policy.considerations.find(({ id }) => id === 'producer-approval').admission, 'agent-inferred-advisory');
assert.equal(admission.policy.considerations.find(({ id }) => id === 'mac-device').admission, 'downstream-deferred');

let state = createState([
  {
    id: 'feature', text: 'The requested feature works.', source: 'user',
    sourceRef: 'user-request', protects: 'goal-outcome', blocking: true,
  },
  {
    id: 'producer-approval', text: 'A game producer approves the stage.', source: 'agent-inferred',
    actorKind: 'workflow-role', authorityClass: 'material-product', blocking: true,
  },
]);
assert.deepEqual(state.goal.acceptanceCriteria, [{ id: 'feature', text: 'The requested feature works.' }]);
assert.equal(state.goal.constraintPolicy.considerations.length, 1);

state = checkpoint(state, {
  key: 'producer-approval-v1',
  outcome: 'blocked',
  blockerKind: 'authority',
  blockerKey: 'producer-approval',
  actorKind: 'workflow-role',
  authorityClass: 'none',
  reason: 'The game producer must approve this stage.',
  runnableIndependentWork: false,
}, 2);
assert.equal(state.autonomyDecision.disposition, 'delegate');
assert.equal(state.blocker, null, 'an Agent-owned workflow role must not create a terminal blocker');
assert.throws(() => createGoalStatusEvent(state, {
  status: 'blocked', source: 'model', reason: 'Producer approval missing',
  blockerAudit: { independentWorkExhausted: true, alternativesExhausted: true }, at: 3,
}), /deterministic terminal blocker decision/);

state = checkpoint(state, {
  key: 'fixture-repair-v1',
  outcome: 'blocked',
  obstacle: {
    id: 'fixture-repair',
    blockedAction: 'Run the feature test.',
    reason: 'The test fixture cannot initialize.',
    classification: 'repairable-local',
    criterionId: 'feature',
  },
}, 3);
assert.equal(state.autonomyDecision.disposition, 'repair');
assert.equal(state.attempt.disposition, 'repair');
assert.equal(state.goal.status, 'active');

const independentDecision = evaluateGoalBlockerDecision({
  goal: state.goal,
  obstacle: {
    id: 'platform-wait', blockedAction: 'Run one platform check.', reason: 'The platform is unavailable.',
    classification: 'transient-external', criterionId: 'feature',
    independentWork: [{ id: 'implementation', status: 'available' }],
  },
});
assert.equal(independentDecision.disposition, 'continue-independent');
assert.equal(independentDecision.terminalEligible, false);

const availableAlternativeDecision = evaluateGoalBlockerDecision({
  goal: state.goal,
  obstacle: {
    id: 'alternative', blockedAction: 'Verify the feature.', reason: 'The first verifier failed.',
    classification: 'truly-unresolved', criterionId: 'feature', owner: 'project', resumeCondition: 'new evidence',
    diagnosticEvidenceRefs: ['diagnosis:1'],
    alternatives: [{ id: 'proxy', kind: 'proxy-evidence', status: 'available' }],
  },
});
assert.equal(availableAlternativeDecision.disposition, 'repair');
assert.equal(availableAlternativeDecision.terminalEligible, false);

state = checkpoint(state, {
  key: 'terminal-unresolved-v1',
  outcome: 'blocked',
  obstacle: {
    id: 'terminal-unresolved',
    blockedAction: 'Complete the admitted feature contract.',
    reason: 'The upstream contract cannot currently produce the required state.',
    classification: 'truly-unresolved',
    criterionId: 'feature',
    owner: 'upstream-contract-owner',
    resumeCondition: 'The upstream contract changes.',
    diagnosticEvidenceRefs: ['diagnosis:root-cause'],
    independentWork: [{ id: 'remaining-work', status: 'exhausted', evidenceRef: 'evidence:remaining-work' }],
    alternatives: [{ id: 'alternate-path', kind: 'implementation', status: 'attempted-failed', evidenceRef: 'evidence:alternate-path' }],
  },
}, 4);
assert.equal(state.autonomyDecision.disposition, 'blocked');
assert.equal(state.autonomyDecision.terminalEligible, true);
assert.equal(state.blocker.observations, 1, 'classification must not fabricate repeated observations');
assert.throws(() => createGoalStatusEvent(state, { status:'blocked', source:'model', reason:'Not yet repeated', at:5 }), /three goal turns/);
for (const at of [5, 6]) {
  state = checkpoint(state, { key:`terminal-unresolved-${at}`, outcome:'blocked', obstacle: {
    id:'terminal-unresolved', blockedAction:'Complete the admitted feature contract.', reason:'The upstream contract remains unavailable.',
    classification:'truly-unresolved', criterionId:'feature', owner:'upstream-contract-owner', resumeCondition:'The upstream contract changes.',
    diagnosticEvidenceRefs:[`diagnosis:observation-${at}`], independentWork:[{id:'remaining-work',status:'exhausted',evidenceRef:'evidence:remaining-work'}],
    alternatives:[{id:'alternate-path',kind:'implementation',status:'attempted-failed',evidenceRef:'evidence:alternate-path'}],
  } }, at);
}
const blockedEvent = createGoalStatusEvent(state, {
  status: 'blocked', source: 'model', reason: 'The admitted requirement is currently unreachable.', at: 7,
});
assert.equal(blockedEvent.autonomyDecisionDigest, state.autonomyDecision.digest);
state = applyGoalEvent(state, blockedEvent);
assert.equal(state.goal.status, 'blocked');

const releaseGoal = createState(['Release the approved build.']);
const releaseObstacle = legacyAttemptObstacle(releaseGoal.goal, {
  key: 'release-authority', blockerKind: 'authority', blockerKey: 'release-authority',
  reason: 'Production publication is not authorized.', runnableIndependentWork: false,
});
assert.equal(releaseObstacle.classification, 'protected-authority');
assert.equal(releaseObstacle.authority.authorityClass, 'none');
assert.equal(evaluateGoalBlockerDecision({ goal: releaseGoal.goal, obstacle: releaseObstacle }).disposition, 'reject-blocker');

const presenceObstacle = legacyAttemptObstacle(releaseGoal.goal, {
  key: 'app-store-login-v1', blockerKind: 'user-presence', blockerKey: 'app-store-login',
  reason: 'Foreground credential entry requires the user.', runnableIndependentWork: false,
});
assert.equal(presenceObstacle.classification, 'user-presence-required');
const presenceDecision = evaluateGoalBlockerDecision({ goal: releaseGoal.goal, obstacle: presenceObstacle });
assert.equal(presenceDecision.disposition, 'reject-blocker');
assert.equal(presenceDecision.protectedActionOnly, true);
assert.equal(evaluateGoalBlockerDecision({ goal: releaseGoal.goal, obstacle: presenceObstacle, schemaVersion: 1 }).disposition, 'await-user-presence');

const oldCreatedEvent = {
  schemaVersion: 1,
  kind: 'goal_created',
  at: 1,
  goal: {
    id: 'legacy-goal',
    objective: 'Replay a legacy Goal.',
    status: 'active',
    tokenBudget: null,
    tokensUsed: 0,
    timeUsedSeconds: 0,
    acceptanceCriteria: [{ id: 'criterion-1', text: 'Legacy behavior passes.' }],
    acceptanceUpdatedAt: 1,
    createdAt: 1,
    updatedAt: 1,
  },
};
const replayed = replayGoalEvents([oldCreatedEvent], { strict: true }).state;
assert.equal(replayed.goal.constraintPolicy.byCriterionId['criterion-1'].source, 'legacy');
assert.equal(replayed.corrupt, false);

process.stdout.write('Goal autonomy selftest: PASS\n');
