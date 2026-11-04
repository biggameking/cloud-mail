import {
  applyGoalEvent as applyLegacyGoalEvent,
  createGoalCheckpointEvent as createLegacyGoalCheckpointEvent,
  createGoalCreatedEvent as createLegacyGoalCreatedEvent,
  createGoalEditedEvent as createLegacyGoalEditedEvent,
  createGoalStatusEvent as createLegacyGoalStatusEvent,
} from './state-machine.mjs';
import { applyGoalExecutionTransferEvent, goalExecutionIsReleased } from './execution-transfer.mjs';
import {
  admitGoalCriteria,
  goalConstraintPolicyDigest,
  legacyGoalConstraintPolicy,
  validateGoalConstraintPolicy,
} from './constraint-admission.mjs';
import {
  evaluateGoalBlockerDecision,
  goalBlockerDecisionDigest,
  legacyAttemptObstacle,
  normalizeGoalObstacle,
} from './blocker-decision.mjs';

const REMEDIATION_DISPOSITIONS = new Set([
  'repair', 'delegate', 'adapt-evidence', 'defer-criterion', 'execute-authorized',
  'continue-independent', 'reject-blocker',
]);

function clone(value) {
  return structuredClone(value);
}

function constraintPolicyForGoal(goal) {
  return goal?.constraintPolicy || legacyGoalConstraintPolicy(goal?.acceptanceCriteria || []);
}

function decisionBlockerKind(decision) {
  if (decision.disposition === 'await-resource') return 'resource';
  if (decision.disposition === 'await-user-presence') return 'user-presence';
  if (decision.disposition === 'await-external-change') return 'external-state';
  if (decision.disposition === 'request-authority') return decision.classification === 'safety-hard-stop' ? 'safety' : 'authority';
  if (decision.disposition === 'blocked') return 'unresolved';
  return 'none';
}

function checkpointAttempt(state, attempt, schemaVersion) {
  if (!attempt || attempt.outcome !== 'blocked') return { attempt, obstacle: null, decision: null };
  const obstacle = normalizeGoalObstacle(attempt.obstacle || legacyAttemptObstacle(state.goal, attempt));
  const decision = evaluateGoalBlockerDecision({ goal: state.goal, obstacle, schemaVersion });
  if (REMEDIATION_DISPOSITIONS.has(decision.disposition)) {
    return {
      attempt: {
        key: attempt.key,
        outcome: 'progress',
        runnableIndependentWork: decision.disposition === 'continue-independent',
      },
      obstacle,
      decision,
    };
  }
  const blockerKind = decisionBlockerKind(decision);
  return {
    attempt: {
      key: attempt.key,
      outcome: 'blocked',
      blockerKind,
      blockerKey: decision.obstacleId,
      reason: decision.explanation,
      runnableIndependentWork: false,
    },
    obstacle,
    decision,
  };
}

function updatePolicyDigest(policy) {
  const { digest: _digest, ...body } = policy;
  return { ...body, digest: goalConstraintPolicyDigest(body) };
}

function applyDecisionPolicy(state, decision) {
  if (!state.goal || !decision?.criterionId) return state;
  const policy = clone(constraintPolicyForGoal(state.goal));
  const criterion = state.goal.acceptanceCriteria.find(({ id }) => id === decision.criterionId);
  if (!criterion) return state;

  if (decision.disposition === 'defer-criterion') {
    if (state.goal.acceptanceCriteria.length <= 1) throw new Error('cannot defer the sole objective criterion');
    const criterionPolicy = policy.byCriterionId[criterion.id];
    delete policy.byCriterionId[criterion.id];
    state.goal.acceptanceCriteria = state.goal.acceptanceCriteria.filter(({ id }) => id !== criterion.id);
    policy.considerations = [
      ...(policy.considerations || []).filter(({ id }) => id !== criterion.id),
      {
        id: criterion.id,
        text: criterion.text,
        ...criterionPolicy,
        applicability: 'downstream',
        verification: 'deferred',
        blocking: false,
        admission: 'runtime-downstream-deferred',
      },
    ];
    state.goal.acceptanceUpdatedAt = state.goal.updatedAt;
    state.evidenceByCriterion = {};
    state.proofReceipts = {};
    state.strict = null;
    state.evidenceStaleAt = state.goal.updatedAt;
    state.goal.constraintPolicy = updatePolicyDigest(policy);
  } else if (decision.disposition === 'adapt-evidence') {
    const criterionPolicy = policy.byCriterionId[criterion.id];
    if (criterionPolicy) {
      policy.byCriterionId[criterion.id] = { ...criterionPolicy, verification: 'proxy' };
      state.goal.constraintPolicy = updatePolicyDigest(policy);
      if (state.evidenceByCriterion?.[criterion.id]) delete state.evidenceByCriterion[criterion.id];
      state.strict = null;
      state.goal.acceptanceUpdatedAt = state.goal.updatedAt;
      state.evidenceStaleAt = state.goal.updatedAt;
    }
  }
  return state;
}

export function createGoalCreatedEvent(state, {
  id,
  objective,
  acceptanceCriteria,
  tokenBudget = null,
  at,
  criterionSource = 'user',
}) {
  const admitted = admitGoalCriteria(acceptanceCriteria, { objective, defaultSource: criterionSource });
  const event = createLegacyGoalCreatedEvent(state, {
    id,
    objective,
    acceptanceCriteria: admitted.blockingCriteria,
    tokenBudget,
    at,
  });
  event.goal.constraintPolicy = admitted.policy;
  return event;
}

export function createGoalEditedEvent(state, {
  objective,
  acceptanceCriteria,
  tokenBudget,
  at,
  source = 'user',
}) {
  if (source === 'model' && acceptanceCriteria !== undefined) {
    throw new Error('the model cannot redefine the user Goal acceptance contract; it may propose non-blocking considerations through the prompt/constraint admission path');
  }
  if (acceptanceCriteria === undefined) {
    const event = createLegacyGoalEditedEvent(state, { objective, tokenBudget, at });
    event.constraintPolicy = constraintPolicyForGoal(state.goal);
    return event;
  }
  const nextObjective = objective === undefined ? state.goal?.objective : objective;
  const admitted = admitGoalCriteria(acceptanceCriteria, {
    objective: nextObjective,
    defaultSource: source === 'model' ? 'agent-inferred' : 'user',
  });
  const event = createLegacyGoalEditedEvent(state, {
    objective,
    acceptanceCriteria: admitted.blockingCriteria,
    tokenBudget,
    at,
  });
  event.constraintPolicy = admitted.policy;
  event.constraintPolicyChanged = event.constraintPolicy.digest !== constraintPolicyForGoal(state.goal).digest;
  return event;
}

export function createGoalCheckpointEvent(state, input) {
  const normalized = checkpointAttempt(state, input.attempt);
  const event = createLegacyGoalCheckpointEvent(state, { ...input, attempt: normalized.attempt });
  if (normalized.decision) {
    event.autonomyObstacle = normalized.obstacle;
    event.autonomyDecision = normalized.decision;
  }
  return event;
}

export function createGoalStatusEvent(state, input) {
  if (input.status !== 'blocked') return createLegacyGoalStatusEvent(state, input);
  const decision = state.autonomyDecision || state.blocker?.decision || null;
  if (decision?.terminalEligible === true && decision.disposition === 'blocked') {
    const event = createLegacyGoalStatusEvent(state, {
      ...input,
      source: 'model',
      blockerAudit: { independentWorkExhausted: true, alternativesExhausted: true },
    });
    event.autonomyDecisionDigest = decision.digest;
    return event;
  }

  const legacyProtected = state.blocker
    && ['authority', 'safety'].includes(state.blocker.kind);
  if (legacyProtected) return createLegacyGoalStatusEvent(state, input);
  throw new Error('goal blocked status requires a deterministic terminal blocker decision; repair, delegate, adapt evidence, defer a non-current criterion, or continue independent work first');
}

export function applyGoalEvent(current, event) {
  if (['goal_execution_released', 'goal_execution_imported'].includes(event?.kind)) return applyGoalExecutionTransferEvent(current, event);
  if (goalExecutionIsReleased(current)) throw new Error('released Goal execution cannot mutate its former carrier');
  if (event?.kind === 'goal_checkpoint' && (event.autonomyDecision || event.autonomyObstacle)) {
    if (!event.autonomyDecision || !event.autonomyObstacle) throw new Error('autonomy checkpoint requires its obstacle and decision');
    const expected = evaluateGoalBlockerDecision({ goal: current.goal, obstacle: event.autonomyObstacle, schemaVersion: event.autonomyDecision.schemaVersion });
    if (JSON.stringify(expected) !== JSON.stringify(event.autonomyDecision)) {
      throw new Error('autonomy checkpoint does not match the current deterministic decision');
    }
    const expectedAttempt = checkpointAttempt(current, { ...event.attempt, outcome: 'blocked', obstacle: event.autonomyObstacle }, event.autonomyDecision.schemaVersion).attempt;
    if (event.attempt?.outcome !== expectedAttempt.outcome || event.attempt?.blockerKind !== (expectedAttempt.blockerKind || 'none')) {
      throw new Error('autonomy checkpoint attempt does not match its decision');
    }
  }
  if (event?.kind === 'goal_status_changed' && event.autonomyDecisionDigest) {
    const decision = current?.autonomyDecision || current?.blocker?.decision;
    if (!decision || decision.digest !== event.autonomyDecisionDigest || goalBlockerDecisionDigest({
      schemaVersion: decision.schemaVersion,
      obstacleId: decision.obstacleId,
      classification: decision.classification,
      criterionId: decision.criterionId,
      blockedAction: decision.blockedAction,
      disposition: decision.disposition,
      recommendedAction: decision.recommendedAction,
      explanation: decision.explanation,
      terminalEligible: decision.terminalEligible,
      protectedActionOnly: decision.protectedActionOnly,
      owner: decision.owner,
      resumeCondition: decision.resumeCondition,
    }) !== decision.digest) {
      throw new Error('goal blocked event does not match the current deterministic blocker decision');
    }
    const next = applyLegacyGoalEvent(current, event);
    next.autonomyDecision = decision;
    if (next.blocker) next.blocker.decision = decision;
    return next;
  }

  const next = applyLegacyGoalEvent(current, event);
  if (event?.kind === 'goal_created') {
    next.goal.constraintPolicy = event.goal.constraintPolicy
      ? validateGoalConstraintPolicy(next.goal, event.goal.constraintPolicy)
      : legacyGoalConstraintPolicy(next.goal.acceptanceCriteria);
    next.autonomyDecision = null;
  } else if (event?.kind === 'goal_edited') {
    const policyChanged = Boolean(event.constraintPolicy && event.constraintPolicy.digest !== constraintPolicyForGoal(current.goal).digest);
    if (policyChanged !== (event.constraintPolicyChanged === true)) throw new Error('goal edit constraintPolicyChanged flag is not canonical');
    if (policyChanged) {
      next.goal.acceptanceUpdatedAt = event.at;
      next.evidenceByCriterion = {};
      next.proofReceipts = {};
      next.checkpoints = [];
      next.evidenceStaleAt = event.at;
      next.strict = null;
    }
    next.goal.constraintPolicy = event.constraintPolicy
      ? validateGoalConstraintPolicy(next.goal, event.constraintPolicy)
      : constraintPolicyForGoal(current?.goal);
    next.autonomyDecision = null;
  } else if (event?.kind === 'goal_checkpoint') {
    next.autonomyDecision = event.autonomyDecision || null;
    if (event.autonomyDecision) {
      if (next.blocker) next.blocker.decision = event.autonomyDecision;
      if (next.attempt) {
        next.attempt.recommendedAction = event.autonomyDecision.recommendedAction;
        next.attempt.disposition = event.autonomyDecision.disposition;
        next.attempt.terminalEligible = event.autonomyDecision.terminalEligible;
      }
      applyDecisionPolicy(next, event.autonomyDecision);
    }
  } else if (event?.kind === 'goal_status_changed' && event.status === 'active') {
    next.autonomyDecision = null;
  } else if (event?.kind === 'goal_cleared') {
    next.autonomyDecision = null;
  }
  return next;
}
