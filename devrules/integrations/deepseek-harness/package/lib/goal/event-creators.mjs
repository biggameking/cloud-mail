import { assertGoal, normalizeGoalAlignment, nonNegativeInteger, normalizeGoalCriteria, optionalGoalText, positiveIntegerOrNull, requiredGoalText } from './contract.mjs';
import { evaluateGoalCompletion, normalizeAcceptanceEvidence } from './evidence-gate.mjs';
import { createGoalProgressObservedEvent, ticketIsCurrent } from './continuation.mjs';
import { normalizeStrictClaimContracts, normalizeStrictCandidatePromotion, normalizeStrictGateActor, normalizeStrictImpact, normalizeStrictReceipt, normalizeStrictRoundRecord, normalizeStrictVerdict, strictBindingsMatch, strictInvalidatedCriterionIds, strictReceiptIsCurrent } from './strict-claims.mjs';
import { compileUiAcceptanceMatrix } from './ui-acceptance.mjs';
import { normalizeContextEvidenceRefs, eventBase, requireGoal, nextUpdatedAt, normalizeCheckpointAttempt } from './state-machine-support.mjs';

export function createGoalCreatedEvent(state, { id, objective, acceptanceCriteria, tokenBudget = null, at }) {
  if (state.goal && !['complete'].includes(state.goal.status)) throw new Error('cannot create a new goal while an unfinished goal exists');
  const timestamp = nonNegativeInteger(at, 'at');
  const goal = assertGoal({
    id: requiredGoalText(id, 'id', 200),
    objective: requiredGoalText(objective, 'objective'),
    status: 'active',
    tokenBudget: positiveIntegerOrNull(tokenBudget),
    tokensUsed: 0,
    timeUsedSeconds: 0,
    acceptanceCriteria: normalizeGoalCriteria(acceptanceCriteria),
    acceptanceUpdatedAt: timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  return { ...eventBase('goal_created', timestamp), goal };
}

export function createGoalEditedEvent(state, { objective, acceptanceCriteria, tokenBudget, at }) {
  const goal = requireGoal(state);
  if (goal.status === 'complete') throw new Error('a completed goal cannot be edited; create a new goal or clear it first');
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  const nextObjective = objective === undefined ? goal.objective : requiredGoalText(objective, 'objective');
  const nextAcceptanceCriteria = acceptanceCriteria === undefined
    ? goal.acceptanceCriteria
    : normalizeGoalCriteria(acceptanceCriteria);
  const acceptanceChanged = nextObjective !== goal.objective
    || JSON.stringify(nextAcceptanceCriteria) !== JSON.stringify(goal.acceptanceCriteria);
  return {
    ...eventBase('goal_edited', timestamp),
    goalId: goal.id,
    objective: nextObjective,
    acceptanceCriteria: nextAcceptanceCriteria,
    tokenBudget: tokenBudget === undefined ? goal.tokenBudget : positiveIntegerOrNull(tokenBudget),
    acceptanceChanged,
  };
}

export function createGoalCheckpointEvent(state, {
  phase,
  summary,
  alignment,
  requireAlignment = false,
  acceptanceEvidence = [],
  attempt,
  turnId,
  at,
}) {
  const goal = requireGoal(state);
  if (goal.status !== 'active') throw new Error(`cannot record progress while goal is ${goal.status}`);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  const normalizedTurnId = requiredGoalText(turnId, 'turnId', 300);
  const normalizedAttempt = normalizeCheckpointAttempt(state, attempt, normalizedTurnId);
  const normalizedAlignment = normalizeGoalAlignment(state, alignment, { required: requireAlignment });
  return {
    ...eventBase('goal_checkpoint', timestamp),
    goalId: goal.id,
    turnId: normalizedTurnId,
    phase: requiredGoalText(phase, 'phase', 300),
    summary: requiredGoalText(summary, 'summary', 2000),
    alignment: normalizedAlignment,
    acceptanceEvidence: normalizeAcceptanceEvidence(state, acceptanceEvidence, timestamp),
    attempt: normalizedAttempt,
  };
}

export function createProofObservedEvent(state, {
  receiptId, kind, summary, artifact = '', success, contextEvidenceRefs = [], at,
}) {
  const goal = requireGoal(state);
  if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot observe proof while goal is ${goal.status}`);
  if (typeof success !== 'boolean') throw new Error('success must be a boolean');
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  return {
    ...eventBase('proof_observed', timestamp),
    goalId: goal.id,
    receipt: {
      id: requiredGoalText(receiptId, 'receiptId', 300),
      kind: requiredGoalText(kind, 'kind', 200),
      summary: requiredGoalText(summary, 'summary', 1000),
      artifact: optionalGoalText(artifact, 'artifact', 2000),
      success,
      contextEvidenceRefs: normalizeContextEvidenceRefs(contextEvidenceRefs),
      observedAt: timestamp,
    },
  };
}

export function createEvidenceStaleEvent(state, { reason, at }) {
  const goal = requireGoal(state);
  if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot invalidate evidence while goal is ${goal.status}`);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  return {
    ...eventBase('evidence_stale', timestamp),
    goalId: goal.id,
    reason: requiredGoalText(reason, 'reason', 300),
  };
}

export function createStrictClaimsRegisteredEvent(state, { claims, gateActor, uiAcceptance = null, at }) {
  const goal = requireGoal(state);
  if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot register strict claims while goal is ${goal.status}`);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  const uiMatrix = uiAcceptance ? compileUiAcceptanceMatrix(uiAcceptance) : null;
  const normalizedClaims = normalizeStrictClaimContracts(goal, claims);
  if (uiMatrix && JSON.stringify(normalizeStrictClaimContracts(goal, uiMatrix.strictClaims)) !== JSON.stringify(normalizedClaims)) {
    throw new Error('strict claims do not match the compiled UI acceptance matrix');
  }
  return {
    ...eventBase('strict_claims_registered', timestamp),
    goalId: goal.id,
    claims: normalizedClaims,
    gateActor: normalizeStrictGateActor(gateActor),
    acceptanceProfile: uiMatrix
      ? { kind: 'ui-reference', uiAcceptance: uiMatrix.specification }
      : { kind: 'generic', uiAcceptance: null },
  };
}

export function createStrictReceiptObservedEvent(state, { receipt, at }) {
  const goal = requireGoal(state);
  if (!state.strict) throw new Error('strict claims are not registered');
  if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot observe strict evidence while goal is ${goal.status}`);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  const normalized = normalizeStrictReceipt({ ...receipt, observedAt: timestamp });
  const claim = state.strict.contractsByCriterion[normalized.criterionId];
  if (!claim) throw new Error(`strict receipt references unknown criterion: ${normalized.criterionId}`);
  if (state.strict.receiptsById[normalized.receiptId]) throw new Error(`strict receipt already exists: ${normalized.receiptId}`);
  if (!strictBindingsMatch(normalized.bindings, claim.bindings)) throw new Error('strict receipt bindings do not match the claim contract');
  if (normalized.producer.actorId === state.strict.gateActor.actorId || normalized.producer.contextId === state.strict.gateActor.contextId) {
    throw new Error('strict receipt producer cannot alias the gate');
  }
  return {
    ...eventBase('strict_receipt_observed', timestamp),
    goalId: goal.id,
    receipt: normalized,
  };
}

export function createStrictVerdictRecordedEvent(state, { verdict, at }) {
  const goal = requireGoal(state);
  if (!state.strict) throw new Error('strict claims are not registered');
  if (goal.status !== 'active') throw new Error(`cannot record a strict verdict while goal is ${goal.status}`);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  const normalized = normalizeStrictVerdict({ ...verdict, evaluatedAt: timestamp, current: true });
  if (!state.strict.contractsByCriterion[normalized.criterionId]) {
    throw new Error(`strict verdict references unknown criterion: ${normalized.criterionId}`);
  }
  if (normalized.status === 'pass' && !normalized.receiptIds.length) throw new Error('a passing strict verdict requires receipt evidence');
  const allIds = [...normalized.receiptIds, ...normalized.counterevidenceReceiptIds];
  if (new Set(allIds).size !== allIds.length) throw new Error('strict verdict receipt and counterevidence IDs must not overlap');
  const receipts = allIds.map((receiptId) => {
    const receipt = state.strict.receiptsById[receiptId];
    if (!receipt) throw new Error(`strict verdict references unknown receipt: ${receiptId}`);
    if (receipt.criterionId !== normalized.criterionId) throw new Error(`strict verdict receipt belongs to another criterion: ${receiptId}`);
    if (!strictReceiptIsCurrent(state.strict, receipt, timestamp)) throw new Error(`strict verdict references stale receipt: ${receiptId}`);
    return receipt;
  });
  const cited = normalized.receiptIds.map((receiptId) => state.strict.receiptsById[receiptId]);
  const counters = normalized.counterevidenceReceiptIds.map((receiptId) => state.strict.receiptsById[receiptId]);
  if (normalized.status === 'pass' && cited.some(({ status }) => status !== 'pass')) {
    throw new Error('a passing strict verdict may cite only passing receipts as support');
  }
  if (counters.some(({ status }) => status === 'pass')) throw new Error('counterevidence receipts must be fail or not-observed');
  if (normalized.evaluator.actorId === state.strict.gateActor.actorId || normalized.evaluator.contextId === state.strict.gateActor.contextId) {
    throw new Error('strict evaluator cannot alias the gate');
  }
  if (receipts.some(({ producer }) => (
    producer.actorId === normalized.evaluator.actorId || producer.contextId === normalized.evaluator.contextId
  ))) throw new Error('strict evaluator cannot alias a receipt producer');
  return {
    ...eventBase('strict_verdict_recorded', timestamp),
    goalId: goal.id,
    verdict: normalized,
  };
}

export function createStrictEvidenceStaleEvent(state, { reason, impact, at }) {
  const goal = requireGoal(state);
  if (!state.strict) throw new Error('strict claims are not registered');
  if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot invalidate strict evidence while goal is ${goal.status}`);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  const normalizedImpact = normalizeStrictImpact(impact);
  return {
    ...eventBase('strict_evidence_stale', timestamp),
    goalId: goal.id,
    reason: requiredGoalText(reason, 'reason', 300),
    impact: normalizedImpact,
    invalidatedCriterionIds: strictInvalidatedCriterionIds(state.strict, normalizedImpact),
  };
}

export function createStrictRoundRecordedEvent(state, { round, at }) {
  const goal = requireGoal(state);
  if (!state.strict) throw new Error('strict claims are not registered');
  if (goal.status !== 'active') throw new Error(`cannot record a strict round while goal is ${goal.status}`);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  const normalized = normalizeStrictRoundRecord({
    ...round,
    sequence: state.strict.nextRoundSequence,
    recordedAt: timestamp,
  });
  if (normalized.sequence < 1) throw new Error('strict round sequence must be positive');
  if (normalized.gate.actorId !== state.strict.gateActor.actorId || normalized.gate.contextId !== state.strict.gateActor.contextId) {
    throw new Error('strict round gate identity does not match the registered gate');
  }
  const priorContexts = new Set(state.strict.rounds.flatMap(({ roleRuns }) => roleRuns.map(({ contextId }) => contextId)));
  if (normalized.roleRuns.some(({ contextId }) => priorContexts.has(contextId))) {
    throw new Error('strict round role context was already used by an earlier round');
  }
  return {
    ...eventBase('strict_round_recorded', timestamp),
    goalId: goal.id,
    round: normalized,
  };
}

export function createStrictCandidatePromotedEvent(state, { promotion, at }) {
  const goal = requireGoal(state);
  if (!state.strict?.pendingCandidate) throw new Error('no accepted strict candidate is pending promotion');
  if (goal.status !== 'active') throw new Error(`cannot promote a strict candidate while goal is ${goal.status}`);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  const normalized = normalizeStrictCandidatePromotion({ ...promotion, promotedAt: timestamp });
  const pending = state.strict.pendingCandidate;
  if (
    normalized.roundId !== pending.roundId
    || normalized.candidateIdentity !== pending.identity
    || normalized.patchDigest !== pending.patchDigest
    || JSON.stringify(normalized.changedPaths) !== JSON.stringify(pending.changedPaths)
  ) throw new Error('strict candidate promotion does not match the exact accepted candidate');
  if (normalized.producer.actorId === state.strict.gateActor.actorId || normalized.producer.contextId === state.strict.gateActor.contextId) {
    throw new Error('strict candidate promotion producer cannot alias the gate');
  }
  const round = state.strict.rounds.find(({ roundId }) => roundId === pending.roundId);
  if (round?.roleRuns.some(({ actorId, contextId }) => (
    actorId === normalized.producer.actorId || contextId === normalized.producer.contextId
  ))) throw new Error('strict candidate promotion producer cannot alias a model role');
  return {
    ...eventBase('strict_candidate_promoted', timestamp),
    goalId: goal.id,
    promotion: normalized,
  };
}

export function createGoalStatusEvent(state, { status, source, reason = '', blockerAudit, at }) {
  const goal = requireGoal(state);
  const timestamp = nextUpdatedAt(goal, nonNegativeInteger(at, 'at'));
  if (source === 'model' && !['complete', 'blocked'].includes(status)) {
    throw new Error('the model may only set complete or blocked');
  }
  if (source === 'user' && !['active', 'paused'].includes(status)) {
    throw new Error('the user may only resume or pause through a status transition');
  }
  if (source === 'runtime' && !['usage_limited', 'budget_limited', 'paused'].includes(status)) {
    throw new Error(`unsupported runtime status transition: ${status}`);
  }
  if (status === 'complete') {
    const completion = evaluateGoalCompletion(state, { at: timestamp });
    if (!completion.ok) throw new Error(`goal completion rejected: ${completion.reason}`);
  }
  if (status === 'blocked') {
    if (!state.blocker || state.blocker.observations < 3) {
      throw new Error('goal blocked status requires the same blocker to be observed in at least three goal turns');
    }
    if (!blockerAudit?.independentWorkExhausted || !blockerAudit?.alternativesExhausted) {
      throw new Error('goal blocked status requires independent-work and alternatives audits');
    }
    reason = requiredGoalText(reason || state.blocker.reason, 'reason', 1000);
  }
  const allowed = (
    (source === 'model' && ((goal.status === 'active' && ['complete', 'blocked'].includes(status)) || (goal.status === 'blocked' && status === 'complete')))
    || (source === 'user' && ((status === 'paused' && goal.status === 'active') || (status === 'active' && ['paused', 'blocked', 'usage_limited', 'budget_limited'].includes(goal.status))))
    || (source === 'runtime' && goal.status === 'active')
  );
  if (!allowed) throw new Error(`illegal goal transition: ${goal.status} -> ${status} by ${source}`);
  if (status === 'active' && goal.tokenBudget !== null && goal.tokensUsed >= goal.tokenBudget) {
    throw new Error('cannot resume until tokenBudget is raised above tokensUsed');
  }
  return {
    ...eventBase('goal_status_changed', timestamp),
    goalId: goal.id,
    source,
    status,
    reason: optionalGoalText(reason, 'reason', 1000),
    blockerAudit: status === 'blocked' ? {
      independentWorkExhausted: true,
      alternativesExhausted: true,
    } : undefined,
  };
}

export function createGoalClearedEvent(state, { source = 'user', at }) {
  return { ...eventBase('goal_cleared', nonNegativeInteger(at, 'at')), goalId: state.goal?.id || null, source };
}

export function createBranchEpochEvent(state, { reason, at }) {
  requireGoal(state);
  return {
    ...eventBase('branch_epoch_changed', nonNegativeInteger(at, 'at')),
    goalId: state.goal.id,
    branchEpoch: state.branchEpoch + 1,
    reason: requiredGoalText(reason, 'reason', 300),
  };
}

export function createContinuationConsumedEvent(state, { observed, at }) {
  if (!ticketIsCurrent(state, observed)) throw new Error('stale or unknown goal continuation ticket');
  return { ...eventBase('continuation_consumed', nonNegativeInteger(at, 'at')), ticket: state.continuation };
}

export { createGoalProgressObservedEvent };
