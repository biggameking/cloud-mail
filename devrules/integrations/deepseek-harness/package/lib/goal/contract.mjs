import crypto from 'node:crypto';
import { emptyGoalProgressGuard, normalizeGoalProgressGuard } from './progress-guard.mjs';

export const GOAL_EVENT_TYPE = 'devrules-goal';
export const GOAL_SCHEMA_VERSION = 1;
export const MAX_GOAL_OBJECTIVE_CHARS = 4000;
export const MAX_GOAL_CRITERIA = 32;
export const GOAL_STATUSES = Object.freeze([
  'active',
  'paused',
  'blocked',
  'usage_limited',
  'budget_limited',
  'complete',
]);

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function requiredGoalText(value, name, maxLength = MAX_GOAL_OBJECTIVE_CHARS) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} is required`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${name} must be at most ${maxLength} characters`);
  return text;
}

export function optionalGoalText(value, name, maxLength = MAX_GOAL_OBJECTIVE_CHARS) {
  if (value === undefined || value === null || value === '') return '';
  return requiredGoalText(value, name, maxLength);
}

export function nonNegativeInteger(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a non-negative safe integer`);
  return value;
}

export function positiveIntegerOrNull(value, name = 'tokenBudget') {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive safe integer or null`);
  return value;
}

export function normalizeGoalCriteria(criteria) {
  const values = Array.isArray(criteria) && criteria.length > 0
    ? criteria
    : ['The objective and its stated stopping condition are satisfied with current verification evidence.'];
  if (values.length > MAX_GOAL_CRITERIA) throw new Error(`acceptanceCriteria must contain at most ${MAX_GOAL_CRITERIA} items`);
  const normalized = values.map((criterion, index) => ({
    id: typeof criterion === 'object' && criterion?.id !== undefined
      ? requiredGoalText(criterion.id, `acceptanceCriteria[${index}].id`, 100)
      : `criterion-${index + 1}`,
    text: requiredGoalText(
      typeof criterion === 'string' ? criterion : criterion?.text,
      `acceptanceCriteria[${index}]`,
      1000,
    ),
  }));
  if (new Set(normalized.map(({ id }) => id)).size !== normalized.length) throw new Error('acceptance criterion ids must be unique');
  return normalized;
}

export function goalContractDigest(goal) {
  assertGoal(goal);
  const contract = {
    goalId: goal.id,
    objective: goal.objective,
    acceptanceCriteria: goal.acceptanceCriteria.map(({ id, text }) => ({ id, text })),
    acceptanceUpdatedAt: goal.acceptanceUpdatedAt,
  };
  return crypto.createHash('sha256').update(JSON.stringify(contract)).digest('hex');
}

export function normalizeGoalAlignment(state, alignment, { required = false } = {}) {
  if (alignment === undefined || alignment === null) {
    if (required) throw new Error('checkpoint alignment is required');
    return null;
  }
  if (!isRecord(alignment)) throw new Error('checkpoint alignment must be an object');
  const goal = state?.goal;
  if (!goal) throw new Error('checkpoint alignment requires an active goal');
  const objectiveDigest = requiredGoalText(alignment.objectiveDigest, 'alignment.objectiveDigest', 128);
  const expectedDigest = goalContractDigest(goal);
  if (objectiveDigest !== expectedDigest) throw new Error('alignment objective digest is stale or belongs to another goal contract');
  const phaseId = requiredGoalText(alignment.phaseId, 'alignment.phaseId', 200);
  if (!Array.isArray(alignment.criterionIds) || alignment.criterionIds.length === 0) {
    throw new Error('alignment.criterionIds must contain at least one active criterion id');
  }
  if (alignment.criterionIds.length > MAX_GOAL_CRITERIA) {
    throw new Error(`alignment.criterionIds must contain at most ${MAX_GOAL_CRITERIA} items`);
  }
  const criterionIds = alignment.criterionIds.map((value, index) =>
    requiredGoalText(value, `alignment.criterionIds[${index}]`, 100));
  if (new Set(criterionIds).size !== criterionIds.length) {
    throw new Error('alignment.criterionIds must be unique');
  }
  const activeCriterionIds = new Set(goal.acceptanceCriteria.map(({ id }) => id));
  const unknown = criterionIds.filter((criterionId) => !activeCriterionIds.has(criterionId));
  if (unknown.length > 0) throw new Error(`alignment references unknown criterion ids: ${unknown.join(', ')}`);
  const scopeDelta = requiredGoalText(alignment.scopeDelta, 'alignment.scopeDelta', 32);
  if (!['none', 'authorized', 'requires-user'].includes(scopeDelta)) {
    throw new Error('alignment.scopeDelta must be none, authorized, or requires-user');
  }
  return {
    objectiveDigest,
    phaseId,
    criterionIds,
    plannedAction: requiredGoalText(alignment.plannedAction, 'alignment.plannedAction', 1000),
    scopeDelta,
    progressEligible: scopeDelta !== 'requires-user',
  };
}

export function alignedGoalCheckpointCount(state) {
  if (!state?.goal || !Array.isArray(state.checkpoints)) return 0;
  const digest = goalContractDigest(state.goal);
  return state.checkpoints.filter(({ alignment }) => (
    alignment?.objectiveDigest === digest && alignment?.progressEligible === true
  )).length;
}

export function latestGoalAlignment(state) {
  if (!state?.goal || !Array.isArray(state.checkpoints)) return null;
  const digest = goalContractDigest(state.goal);
  return [...state.checkpoints].reverse().find(({ alignment }) => alignment?.objectiveDigest === digest)?.alignment || null;
}

export function assertGoal(goal) {
  if (!isRecord(goal)) throw new Error('goal must be an object');
  requiredGoalText(goal.id, 'goal.id', 200);
  requiredGoalText(goal.objective, 'goal.objective');
  if (!GOAL_STATUSES.includes(goal.status)) throw new Error(`unsupported goal status: ${goal.status}`);
  positiveIntegerOrNull(goal.tokenBudget, 'goal.tokenBudget');
  nonNegativeInteger(goal.tokensUsed, 'goal.tokensUsed');
  nonNegativeInteger(goal.timeUsedSeconds, 'goal.timeUsedSeconds');
  nonNegativeInteger(goal.createdAt, 'goal.createdAt');
  nonNegativeInteger(goal.updatedAt, 'goal.updatedAt');
  nonNegativeInteger(goal.acceptanceUpdatedAt, 'goal.acceptanceUpdatedAt');
  if (!Array.isArray(goal.acceptanceCriteria) || goal.acceptanceCriteria.length === 0) {
    throw new Error('goal.acceptanceCriteria must not be empty');
  }
  for (const [index, criterion] of goal.acceptanceCriteria.entries()) {
    requiredGoalText(criterion?.id, `goal.acceptanceCriteria[${index}].id`, 100);
    requiredGoalText(criterion?.text, `goal.acceptanceCriteria[${index}].text`, 1000);
  }
  return goal;
}

export function emptyGoalRuntimeState() {
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    goal: null,
    checkpoints: [],
    proofReceipts: {},
    evidenceByCriterion: {},
    blocker: null,
    attempt: null,
    autonomyDecision: null,
    continuation: null,
    waiting: null,
    nextWaitSequence: 1,
    sessionId: '',
    sessionGeneration: 0,
    executionTransfer: null,
    managedRunEnabled: false,
    managedRun: null,
    branchEpoch: 0,
    nextContinuationSequence: 1,
    continuationProgressGuard: emptyGoalProgressGuard(),
    evidenceStaleAt: 0,
    strict: null,
    corrupt: false,
  };
}

export function goalSnapshot(state) {
  return structuredClone({
    schemaVersion: state.schemaVersion,
    goal: state.goal,
    checkpoints: state.checkpoints,
    proofReceipts: state.proofReceipts,
    evidenceByCriterion: state.evidenceByCriterion,
    blocker: state.blocker,
    attempt: state.attempt,
    autonomyDecision: state.autonomyDecision || null,
    continuation: state.continuation,
    waiting: state.waiting,
    nextWaitSequence: state.nextWaitSequence,
    sessionId: state.sessionId,
    sessionGeneration: state.sessionGeneration,
    executionTransfer: state.executionTransfer || null,
    managedRunEnabled: state.managedRunEnabled,
    managedRun: state.managedRun,
    branchEpoch: state.branchEpoch,
    nextContinuationSequence: state.nextContinuationSequence,
    continuationProgressGuard: normalizeGoalProgressGuard(state.continuationProgressGuard),
    evidenceStaleAt: state.evidenceStaleAt,
    strict: state.strict || null,
    corrupt: state.corrupt,
  });
}
