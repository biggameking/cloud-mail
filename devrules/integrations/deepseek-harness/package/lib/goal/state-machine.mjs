import { evaluateProgressContinuation } from '../progress-convergence.mjs';
import { assertGoal, emptyGoalRuntimeState, GOAL_SCHEMA_VERSION, goalSnapshot, normalizeGoalAlignment, nonNegativeInteger, normalizeGoalCriteria, optionalGoalText, positiveIntegerOrNull, requiredGoalText } from './contract.mjs';
import { normalizeAcceptanceEvidence } from './evidence-gate.mjs';
import { applyGoalProgressObservedEvent, ticketIsCurrent } from './continuation.mjs';
import { applyManagedRunEvent, managedRunIsActive } from './managed-run.mjs';
import { STRICT_CLAIM_SCHEMA_VERSION, normalizeStrictClaimContracts, normalizeStrictGateActor, normalizeStrictImpact, normalizeStrictReceipt, strictBindingsMatch, strictInvalidatedCriterionIds } from './strict-claims.mjs';
import { applyGoalWaitingEvent } from './waiting.mjs';
import { compileUiAcceptanceMatrix } from './ui-acceptance.mjs';
import { CHECKPOINT_LIMIT, STRICT_ROUND_LIMIT, normalizeContextEvidenceRefs, requireGoal, clearRuntimeExecutionState, stopOwnedExecution, requireLaterTimestamp, normalizeCheckpointAttempt } from './state-machine-support.mjs';
import { createStrictVerdictRecordedEvent, createStrictRoundRecordedEvent, createStrictCandidatePromotedEvent, createGoalStatusEvent } from './event-creators.mjs';
export * from './event-creators.mjs';

export function applyGoalEvent(current, event) {
  if (!event || event.schemaVersion !== GOAL_SCHEMA_VERSION) throw new Error('unsupported goal event schema');
  nonNegativeInteger(event.at, 'event.at');
  if (current?.corrupt && event.kind !== 'goal_cleared') throw new Error('goal state is corrupt; clear it before recording new events');
  const state = goalSnapshot(current || emptyGoalRuntimeState());
  switch (event.kind) {
    case 'goal_created':
      if (state.goal && state.goal.status !== 'complete') throw new Error('cannot replay a new goal while an unfinished goal exists');
      assertGoal(event.goal);
      if (JSON.stringify(normalizeGoalCriteria(event.goal.acceptanceCriteria)) !== JSON.stringify(event.goal.acceptanceCriteria)) {
        throw new Error('goal_created acceptance criteria are not canonical');
      }
      if (
        event.goal.status !== 'active'
        || event.goal.tokensUsed !== 0
        || event.goal.timeUsedSeconds !== 0
        || event.goal.createdAt !== event.at
        || event.goal.updatedAt !== event.at
        || event.goal.acceptanceUpdatedAt !== event.at
      ) throw new Error('goal_created contains a non-canonical initial goal');
      state.goal = structuredClone(event.goal);
      state.checkpoints = [];
      state.proofReceipts = {};
      state.evidenceByCriterion = {};
      state.waiting = null;
      state.nextWaitSequence = 1;
      state.sessionId = '';
      state.sessionGeneration = 0;
      state.managedRunEnabled = false;
      state.managedRun = null;
      state.branchEpoch = 0;
      state.nextContinuationSequence = 1;
      state.evidenceStaleAt = event.at;
      state.strict = null;
      clearRuntimeExecutionState(state, true);
      return state;
    case 'goal_edited': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('goal edit id mismatch');
      if (goal.status === 'complete') throw new Error('a completed goal cannot be edited');
      requireLaterTimestamp(goal, event.at, 'goal_edited');
      const objective = requiredGoalText(event.objective, 'event.objective');
      const acceptanceCriteria = normalizeGoalCriteria(event.acceptanceCriteria);
      const acceptanceChanged = objective !== goal.objective
        || JSON.stringify(acceptanceCriteria) !== JSON.stringify(goal.acceptanceCriteria);
      if (event.acceptanceChanged !== acceptanceChanged) throw new Error('goal edit acceptanceChanged flag is not canonical');
      goal.objective = objective;
      goal.acceptanceCriteria = acceptanceCriteria;
      goal.tokenBudget = positiveIntegerOrNull(event.tokenBudget);
      goal.updatedAt = event.at;
      if (acceptanceChanged) {
        goal.acceptanceUpdatedAt = event.at;
        state.evidenceByCriterion = {};
        state.proofReceipts = {};
        state.checkpoints = [];
        state.evidenceStaleAt = event.at;
        state.strict = null;
      }
      if (goal.status === 'budget_limited' && (goal.tokenBudget === null || goal.tokensUsed < goal.tokenBudget)) goal.status = 'paused';
      if (managedRunIsActive(state)) {
        state.managedRun.status = 'cancelled';
        state.managedRun.summary = 'goal acceptance contract changed';
        state.managedRun.updatedAt = event.at;
      }
      clearRuntimeExecutionState(state, acceptanceChanged);
      return state;
    }
    case 'proof_observed': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('proof receipt goal id mismatch');
      if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot replay proof while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'proof_observed');
      const receipt = {
        id: requiredGoalText(event.receipt?.id, 'event.receipt.id', 300),
        kind: requiredGoalText(event.receipt?.kind, 'event.receipt.kind', 200),
        summary: requiredGoalText(event.receipt?.summary, 'event.receipt.summary', 1000),
        artifact: optionalGoalText(event.receipt?.artifact, 'event.receipt.artifact', 2000),
        success: event.receipt?.success,
        contextEvidenceRefs: normalizeContextEvidenceRefs(event.receipt?.contextEvidenceRefs, 'event.receipt.contextEvidenceRefs'),
        observedAt: nonNegativeInteger(event.receipt?.observedAt, 'event.receipt.observedAt'),
      };
      if (typeof receipt.success !== 'boolean' || receipt.observedAt !== event.at) {
        throw new Error('proof receipt success and observedAt must be canonical');
      }
      if (state.proofReceipts[event.receipt.id]) throw new Error(`proof receipt already exists: ${event.receipt.id}`);
      goal.updatedAt = event.at;
      state.proofReceipts[receipt.id] = receipt;
      return state;
    }
    case 'evidence_stale': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('evidence stale goal id mismatch');
      if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot replay evidence invalidation while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'evidence_stale');
      requiredGoalText(event.reason, 'event.reason', 300);
      for (const criterionId of Object.keys(state.evidenceByCriterion)) {
        state.evidenceByCriterion[criterionId] = { ...state.evidenceByCriterion[criterionId], current: false };
      }
      if (state.strict) {
        for (const criterionId of Object.keys(state.strict.contractsByCriterion)) {
          if (state.strict.verdictsByCriterion[criterionId]) {
            state.strict.verdictsByCriterion[criterionId] = { ...state.strict.verdictsByCriterion[criterionId], current: false };
          }
          state.strict.invalidatedAtByCriterion[criterionId] = event.at;
        }
      }
      state.evidenceStaleAt = event.at;
      goal.updatedAt = event.at;
      return state;
    }
    case 'strict_claims_registered': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('strict claim goal id mismatch');
      if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot replay strict claims while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'strict_claims_registered');
      const claims = normalizeStrictClaimContracts(goal, event.claims);
      const gateActor = normalizeStrictGateActor(event.gateActor);
      if (!event.acceptanceProfile || !['generic', 'ui-reference'].includes(event.acceptanceProfile.kind)) {
        throw new Error('strict acceptance profile is invalid');
      }
      const uiMatrix = event.acceptanceProfile.kind === 'ui-reference'
        ? compileUiAcceptanceMatrix(event.acceptanceProfile.uiAcceptance)
        : null;
      if (event.acceptanceProfile.kind === 'generic' && event.acceptanceProfile.uiAcceptance !== null) {
        throw new Error('generic strict acceptance profile cannot carry a UI matrix');
      }
      if (uiMatrix && JSON.stringify(normalizeStrictClaimContracts(goal, uiMatrix.strictClaims)) !== JSON.stringify(claims)) {
        throw new Error('strict replay claims do not match the UI acceptance matrix');
      }
      state.strict = {
        schemaVersion: STRICT_CLAIM_SCHEMA_VERSION,
        contractRegisteredAt: event.at,
        contractsByCriterion: Object.fromEntries(claims.map((claim) => [claim.criterionId, claim])),
        receiptsById: {},
        verdictsByCriterion: {},
        invalidatedAtByCriterion: Object.fromEntries(claims.map(({ criterionId }) => [criterionId, event.at])),
        gateActor,
        acceptanceProfile: uiMatrix ? { kind: 'ui-reference', uiMatrix } : { kind: 'generic', uiMatrix: null },
        rounds: [],
        nextRoundSequence: 1,
        pendingCandidate: null,
        lastPromotion: null,
      };
      state.evidenceByCriterion = {};
      state.proofReceipts = {};
      state.evidenceStaleAt = event.at;
      goal.acceptanceUpdatedAt = event.at;
      goal.updatedAt = event.at;
      clearRuntimeExecutionState(state);
      return state;
    }
    case 'strict_receipt_observed': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('strict receipt goal id mismatch');
      if (!state.strict) throw new Error('strict claims are not registered');
      if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot replay strict evidence while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'strict_receipt_observed');
      const receipt = normalizeStrictReceipt(event.receipt);
      if (receipt.observedAt !== event.at) throw new Error('strict receipt observedAt must equal event.at');
      const claim = state.strict.contractsByCriterion[receipt.criterionId];
      if (!claim) throw new Error(`strict receipt references unknown criterion: ${receipt.criterionId}`);
      if (state.strict.receiptsById[receipt.receiptId]) throw new Error(`strict receipt already exists: ${receipt.receiptId}`);
      if (!strictBindingsMatch(receipt.bindings, claim.bindings)) throw new Error('strict receipt bindings do not match the claim contract');
      if (receipt.producer.actorId === state.strict.gateActor.actorId || receipt.producer.contextId === state.strict.gateActor.contextId) {
        throw new Error('strict receipt producer cannot alias the gate');
      }
      state.strict.receiptsById[receipt.receiptId] = receipt;
      if (state.strict.verdictsByCriterion[receipt.criterionId]) {
        state.strict.verdictsByCriterion[receipt.criterionId] = {
          ...state.strict.verdictsByCriterion[receipt.criterionId],
          current: false,
        };
      }
      goal.updatedAt = event.at;
      return state;
    }
    case 'strict_verdict_recorded': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('strict verdict goal id mismatch');
      if (!state.strict) throw new Error('strict claims are not registered');
      if (goal.status !== 'active') throw new Error(`cannot replay strict verdict while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'strict_verdict_recorded');
      const canonical = createStrictVerdictRecordedEvent(state, { verdict: event.verdict, at: event.at });
      if (JSON.stringify(canonical.verdict) !== JSON.stringify(event.verdict)) throw new Error('strict verdict is not canonical');
      state.strict.verdictsByCriterion[canonical.verdict.criterionId] = canonical.verdict;
      goal.updatedAt = event.at;
      return state;
    }
    case 'strict_evidence_stale': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('strict evidence stale goal id mismatch');
      if (!state.strict) throw new Error('strict claims are not registered');
      if (!['active', 'blocked'].includes(goal.status)) throw new Error(`cannot replay strict invalidation while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'strict_evidence_stale');
      requiredGoalText(event.reason, 'event.reason', 300);
      const impact = normalizeStrictImpact(event.impact);
      const expected = strictInvalidatedCriterionIds(state.strict, impact);
      if (JSON.stringify(event.invalidatedCriterionIds) !== JSON.stringify(expected)) {
        throw new Error('strict evidence invalidated criterion IDs are not canonical');
      }
      for (const criterionId of expected) {
        if (state.strict.verdictsByCriterion[criterionId]) {
          state.strict.verdictsByCriterion[criterionId] = { ...state.strict.verdictsByCriterion[criterionId], current: false };
        }
        state.strict.invalidatedAtByCriterion[criterionId] = event.at;
      }
      goal.updatedAt = event.at;
      return state;
    }
    case 'strict_round_recorded': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('strict round goal id mismatch');
      if (!state.strict) throw new Error('strict claims are not registered');
      if (goal.status !== 'active') throw new Error(`cannot replay strict round while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'strict_round_recorded');
      const canonical = createStrictRoundRecordedEvent(state, { round: event.round, at: event.at });
      if (JSON.stringify(canonical.round) !== JSON.stringify(event.round)) throw new Error('strict round is not canonical');
      state.strict.rounds = [...state.strict.rounds, canonical.round].slice(-STRICT_ROUND_LIMIT);
      state.strict.nextRoundSequence = canonical.round.sequence + 1;
      if (canonical.round.status === 'candidate-accepted') {
        state.strict.pendingCandidate = {
          roundId: canonical.round.roundId,
          identity: canonical.round.candidate.identity,
          patchDigest: canonical.round.candidate.patchDigest,
          changedPaths: [...canonical.round.candidate.changedPaths],
        };
      }
      goal.updatedAt = event.at;
      return state;
    }
    case 'strict_candidate_promoted': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('strict candidate promotion goal id mismatch');
      if (!state.strict?.pendingCandidate) throw new Error('no accepted strict candidate is pending promotion');
      if (goal.status !== 'active') throw new Error(`cannot replay strict candidate promotion while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'strict_candidate_promoted');
      const canonical = createStrictCandidatePromotedEvent(state, { promotion: event.promotion, at: event.at });
      if (JSON.stringify(canonical.promotion) !== JSON.stringify(event.promotion)) throw new Error('strict candidate promotion is not canonical');
      state.strict.pendingCandidate = null;
      state.strict.lastPromotion = canonical.promotion;
      goal.updatedAt = event.at;
      return state;
    }
    case 'goal_checkpoint': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('checkpoint goal id mismatch');
      if (goal.status !== 'active') throw new Error(`cannot replay progress while goal is ${goal.status}`);
      requireLaterTimestamp(goal, event.at, 'goal_checkpoint');
      const turnId = requiredGoalText(event.turnId, 'event.turnId', 300);
      const phase = requiredGoalText(event.phase, 'event.phase', 300);
      const summary = requiredGoalText(event.summary, 'event.summary', 2000);
      const acceptanceEvidence = normalizeAcceptanceEvidence(state, event.acceptanceEvidence || [], event.at);
      const attempt = normalizeCheckpointAttempt(state, event.attempt, turnId);
      const alignment = normalizeGoalAlignment(state, event.alignment);
      goal.updatedAt = event.at;
      state.checkpoints = [...state.checkpoints, {
        at: event.at,
        turnId,
        phase,
        summary,
        alignment,
        attempt,
      }].slice(-CHECKPOINT_LIMIT);
      for (const item of acceptanceEvidence) state.evidenceByCriterion[item.criterionId] = item;
      if (attempt?.outcome === 'blocked') {
        const sameBlocker = state.blocker?.key === attempt.blockerKey;
        state.blocker = {
          key: attempt.blockerKey,
          kind: attempt.blockerKind,
          reason: attempt.reason,
          observations: sameBlocker ? state.blocker.observations + 1 : 1,
          firstObservedAt: sameBlocker ? state.blocker.firstObservedAt : event.at,
          lastObservedAt: event.at,
          lastTurnId: turnId,
        };
        state.attempt = evaluateProgressContinuation({
          previousAttemptKey: state.attempt?.attemptKey || '',
          attemptKey: attempt.key,
          blocker: attempt.blockerKind,
          runnableIndependentWork: attempt.runnableIndependentWork,
        });
      } else if (attempt) {
        state.blocker = null;
        state.attempt = evaluateProgressContinuation({
          previousAttemptKey: state.attempt?.attemptKey || '',
          attemptKey: attempt.key,
          blocker: 'none',
          runnableIndependentWork: false,
        });
      }
      return state;
    }
    case 'goal_status_changed': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('status goal id mismatch');
      const canonical = createGoalStatusEvent(state, {
        status: event.status,
        source: event.source,
        reason: event.reason,
        blockerAudit: event.blockerAudit,
        at: event.at,
      });
      if (canonical.at !== event.at) throw new Error('goal status timestamp must advance goal.updatedAt');
      goal.status = canonical.status;
      goal.updatedAt = canonical.at;
      if (canonical.status === 'active') clearRuntimeExecutionState(state);
      else stopOwnedExecution(state, canonical.at, `goal status changed to ${canonical.status}`);
      return state;
    }
    case 'goal_usage': {
      const goal = requireGoal(state);
      if (goal.id !== event.goalId) throw new Error('usage goal id mismatch');
      if (goal.status !== 'active') throw new Error(`cannot replay usage while goal is ${goal.status}`);
      goal.tokensUsed += nonNegativeInteger(event.tokenDelta, 'event.tokenDelta');
      goal.timeUsedSeconds += nonNegativeInteger(event.secondsDelta, 'event.secondsDelta');
      goal.updatedAt = Math.max(goal.updatedAt, event.at);
      if (goal.tokenBudget !== null && goal.tokensUsed >= goal.tokenBudget && goal.status === 'active') {
        goal.status = 'budget_limited';
        stopOwnedExecution(state, event.at, 'goal token budget exhausted');
      }
      return state;
    }
    case 'continuation_scheduled': {
      const goal = requireGoal(state);
      if (
        goal.status !== 'active'
        || event.ticket?.goalId !== goal.id
        || event.ticket?.branchEpoch !== state.branchEpoch
        || (event.ticket?.sessionGeneration || 0) !== state.sessionGeneration
        || event.ticket?.sequence !== state.nextContinuationSequence
      ) {
        throw new Error('cannot schedule a continuation for stale or inactive goal state');
      }
      if (state.continuation) throw new Error('a continuation is already pending');
      state.continuation = {
        goalId: requiredGoalText(event.ticket.goalId, 'event.ticket.goalId', 200),
        branchEpoch: nonNegativeInteger(event.ticket.branchEpoch, 'event.ticket.branchEpoch'),
        sessionGeneration: nonNegativeInteger(event.ticket.sessionGeneration || 0, 'event.ticket.sessionGeneration'),
        sequence: nonNegativeInteger(event.ticket.sequence, 'event.ticket.sequence'),
        sessionId: requiredGoalText(event.ticket.sessionId, 'event.ticket.sessionId', 300),
        leafId: optionalGoalText(event.ticket.leafId, 'event.ticket.leafId', 300),
      };
      state.nextContinuationSequence = event.ticket.sequence + 1;
      return state;
    }
    case 'continuation_consumed':
      if (!ticketIsCurrent(state, event.ticket)) throw new Error('cannot consume a stale continuation');
      state.continuation = null;
      return state;
    case 'goal_progress_observed':
      return applyGoalProgressObservedEvent(state, event);
    case 'branch_epoch_changed':
      if (requireGoal(state).id !== event.goalId) throw new Error('branch epoch goal id mismatch');
      if (event.branchEpoch !== state.branchEpoch + 1) throw new Error('branch epoch must advance exactly once');
      requiredGoalText(event.reason, 'event.reason', 300);
      state.branchEpoch = nonNegativeInteger(event.branchEpoch, 'event.branchEpoch');
      state.continuation = null;
      if (state.waiting) state.waiting.branchEpoch = state.branchEpoch;
      if (managedRunIsActive(state)) {
        state.managedRun.status = 'error';
        state.managedRun.error = `branch epoch changed: ${event.reason}`;
        state.managedRun.updatedAt = event.at;
      }
      return state;
    case 'goal_cleared':
      if (event.source !== 'user') throw new Error('only a user event may clear a goal');
      if (event.goalId !== (state.goal?.id || null)) throw new Error('goal clear id mismatch');
      return emptyGoalRuntimeState();
    default:
      if (applyGoalWaitingEvent(state, event) || applyManagedRunEvent(state, event)) return state;
      throw new Error(`unsupported goal event kind: ${event.kind}`);
  }
}
