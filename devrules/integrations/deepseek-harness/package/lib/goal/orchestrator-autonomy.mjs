import {
  GOAL_AUTHORITY_CLASSES,
  GOAL_CRITERION_ACTOR_KINDS,
  goalConstraintConsiderations,
  goalCriterionPolicy,
} from './constraint-admission.mjs';
import {
  GOAL_BLOCKER_CLASSIFICATIONS,
  evaluateGoalBlockerDecision,
} from './blocker-decision.mjs';

const REMEDIATION_DISPOSITIONS = new Set([
  'repair',
  'delegate',
  'execute-authorized',
  'continue-independent',
]);
const RECONFIGURATION_DISPOSITIONS = new Set(['adapt-evidence', 'defer-criterion']);
const WAITING_DISPOSITIONS = new Set(['await-user-presence', 'await-external-change', 'await-resource', 'request-authority']);

const workItemSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'status'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 200 },
    status: { type: 'string', enum: ['available', 'completed', 'not-applicable', 'exhausted'] },
    evidenceRef: { type: 'string', maxLength: 500 },
  },
};

const alternativeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'kind', 'status'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 200 },
    kind: { type: 'string', minLength: 1, maxLength: 100 },
    status: { type: 'string', enum: ['available', 'attempted-failed', 'not-applicable', 'rejected-protected'] },
    evidenceRef: { type: 'string', maxLength: 500 },
  },
};

export const goalOrchestratorObstacleSchema = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['obstacleId', 'blockedAction', 'reason', 'classification'],
  properties: {
    obstacleId: { type: 'string', minLength: 1, maxLength: 200 },
    blockedAction: { type: 'string', minLength: 1, maxLength: 1000 },
    reason: { type: 'string', minLength: 1, maxLength: 1000 },
    classification: { type: 'string', enum: [...GOAL_BLOCKER_CLASSIFICATIONS] },
    criterionId: { type: 'string', maxLength: 100 },
    owner: { type: 'string', maxLength: 300 },
    resumeCondition: { type: 'string', maxLength: 1000 },
    diagnosticEvidenceRefs: {
      type: 'array',
      maxItems: 64,
      items: { type: 'string', minLength: 1, maxLength: 500 },
    },
    independentWork: { type: 'array', maxItems: 32, items: workItemSchema },
    alternatives: { type: 'array', maxItems: 32, items: alternativeSchema },
    authority: {
      type: 'object',
      additionalProperties: false,
      properties: {
        actorKind: { type: 'string', enum: [...GOAL_CRITERION_ACTOR_KINDS] },
        authorityClass: { type: 'string', enum: [...GOAL_AUTHORITY_CLASSES] },
        alreadyAuthorized: { type: 'boolean' },
        evidenceRef: { type: 'string', maxLength: 500 },
        goalId: { type: 'string', maxLength: 200 },
        actionDigest: { type: 'string', maxLength: 100 },
      },
    },
  },
});

function compactPolicy(policy) {
  if (!policy) return null;
  return {
    source: policy.source,
    sourceRef: policy.sourceRef,
    obligation: policy.obligation,
    applicability: policy.applicability,
    verification: policy.verification,
    blocking: policy.blocking,
    protects: policy.protects,
    actorKind: policy.actorKind,
    authorityClass: policy.authorityClass,
  };
}

export function goalOrchestrationAcceptancePolicy(state, claimIds = null) {
  if (!state?.goal) throw new Error('Goal orchestration acceptance policy requires a goal');
  const selected = claimIds ? new Set(claimIds) : null;
  const blockingCriteria = state.goal.acceptanceCriteria
    .filter(({ id }) => !selected || selected.has(id))
    .map(({ id, text }) => ({ id, text, policy: compactPolicy(goalCriterionPolicy(state.goal, id)) }));
  return Object.freeze({
    blockingCriteria,
    considerations: goalConstraintConsiderations(state.goal),
    activeAutonomyDecision: state.autonomyDecision ? structuredClone(state.autonomyDecision) : null,
    contract: {
      agentInferredConditionsCannotBlock: true,
      nonHumanRolesCannotGrantHumanConsent: true,
      unavailableEvidenceLimitsOnlyTheAffectedClaim: true,
      terminalBlockingRequiresDeterministicDecision: true,
    },
  });
}

function fallbackObstacle({ role, result, roundId, phase }) {
  const instruction = String(result.instruction || result.summary || 'The role reported an obstacle.').trim();
  return {
    obstacleId: `${roundId}-${role}-unstructured-obstacle`.slice(0, 200),
    blockedAction: instruction.slice(0, 1000),
    reason: instruction.slice(0, 1000),
    classification: 'truly-unresolved',
    criterionId: Array.isArray(result.claimIds) && result.claimIds.length === 1 ? result.claimIds[0] : '',
    owner: '',
    resumeCondition: '',
    diagnosticEvidenceRefs: [],
    independentWork: [],
    alternatives: [],
    authority: { actorKind: 'none', authorityClass: 'none', alreadyAuthorized: false, evidenceRef: '' },
    phase,
  };
}

export function resolveGoalRoleObstacle({ state, role, result, roundId, phase = 'goal-orchestration' }) {
  if (!state?.goal) throw new Error('Goal role obstacle resolution requires a goal');
  if (!['manager', 'executor'].includes(role)) throw new Error(`unsupported Goal obstacle role: ${role}`);
  const signalled = role === 'manager'
    ? ['wait', 'blocked'].includes(result?.action)
    : result?.status === 'blocked';
  if (!signalled) return null;
  const obstacle = result.obstacle || fallbackObstacle({ role, result, roundId, phase });
  const decision = evaluateGoalBlockerDecision({ goal: state.goal, obstacle });
  let nextAction = 'record-continue';
  let roundStatus = 'continue';
  if (role === 'manager' && REMEDIATION_DISPOSITIONS.has(decision.disposition)) nextAction = 'execute';
  else if (RECONFIGURATION_DISPOSITIONS.has(decision.disposition)) nextAction = 'reconfigure-acceptance';
  else if (WAITING_DISPOSITIONS.has(decision.disposition)) {
    nextAction = 'wait';
    roundStatus = 'waiting';
  } else if (decision.disposition === 'blocked' && decision.terminalEligible) {
    nextAction = 'blocked';
    roundStatus = 'blocked';
  }
  return Object.freeze({
    obstacle: structuredClone(obstacle),
    decision,
    nextAction,
    roundStatus,
    instruction: decision.recommendedAction,
  });
}

export function goalObstacleCheckpointInput({ resolution, role, roundId, phase, at }) {
  if (!resolution) throw new Error('Goal obstacle checkpoint requires a resolution');
  const kind = resolution.decision.disposition === 'await-resource'
    ? 'resource'
    : resolution.decision.disposition === 'await-user-presence'
      ? 'user-presence'
      : resolution.decision.disposition === 'await-external-change'
        ? 'external-state'
        : resolution.decision.disposition === 'request-authority'
          ? (resolution.decision.classification === 'safety-hard-stop' ? 'safety' : 'authority')
          : 'unresolved';
  return {
    phase,
    summary: `${role} obstacle: ${resolution.decision.explanation}`.slice(0, 2000),
    turnId: `orchestrator:${roundId}:${role}`.slice(0, 300),
    acceptanceEvidence: [],
    attempt: {
      key: `orchestrator:${roundId}:${role}:${resolution.decision.digest}`.slice(0, 500),
      outcome: 'blocked',
      blockerKind: kind,
      blockerKey: resolution.decision.obstacleId,
      reason: resolution.decision.explanation,
      runnableIndependentWork: resolution.decision.disposition === 'continue-independent',
      obstacle: resolution.obstacle,
    },
    at,
  };
}
