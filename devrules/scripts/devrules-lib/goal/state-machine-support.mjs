import { GOAL_SCHEMA_VERSION, nonNegativeInteger, requiredGoalText } from './contract.mjs';
import { normalizeGoalProgressGuard } from './progress-guard.mjs';
import { managedRunIsActive } from './managed-run.mjs';

export const CHECKPOINT_LIMIT = 64;
export const STRICT_ROUND_LIMIT = 64;
export const CONTEXT_EVIDENCE_REF_LIMIT = 32;

export function normalizeContextEvidenceRefs(value, label = 'contextEvidenceRefs') {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  if (value.length > CONTEXT_EVIDENCE_REF_LIMIT) throw new Error(`${label} exceeds ${CONTEXT_EVIDENCE_REF_LIMIT} entries`);
  const result = [];
  const seen = new Set();
  for (const [index, reference] of value.entries()) {
    if (!reference || typeof reference !== 'object' || Array.isArray(reference)) {
      throw new Error(`${label}[${index}] must be an object`);
    }
    const evidenceId = requiredGoalText(reference.evidenceId, `${label}[${index}].evidenceId`, 200);
    const sourceDigest = requiredGoalText(reference.sourceDigest, `${label}[${index}].sourceDigest`, 100);
    if (!/^ctx-evidence-[a-f0-9]{24}$/.test(evidenceId)) throw new Error(`${label}[${index}].evidenceId is invalid`);
    if (!/^sha256:[a-f0-9]{64}$/.test(sourceDigest)) throw new Error(`${label}[${index}].sourceDigest is invalid`);
    const key = `${evidenceId}\0${sourceDigest}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ evidenceId, sourceDigest });
  }
  return result;
}

export function eventBase(kind, at) {
  return { schemaVersion: GOAL_SCHEMA_VERSION, kind, at: nonNegativeInteger(at, 'at') };
}

export function requireGoal(state) {
  if (!state.goal) throw new Error('no goal exists');
  return state.goal;
}

export function nextUpdatedAt(goal, at) {
  return Math.max(at, goal.updatedAt + 1);
}

export function clearRuntimeExecutionState(state, resetProgress = false) {
  state.continuation = state.waiting = null;
  state.attempt = state.blocker = null;
  if (resetProgress) state.continuationProgressGuard = normalizeGoalProgressGuard(null);
}

export function stopOwnedExecution(state, at, reason) {
  state.continuation = null;
  state.waiting = null;
  if (managedRunIsActive(state)) {
    state.managedRun.status = 'cancelled';
    state.managedRun.summary = reason;
    state.managedRun.updatedAt = at;
  }
}

export function requireLaterTimestamp(goal, at, kind) {
  if (at <= goal.updatedAt) throw new Error(`${kind} timestamp must advance goal.updatedAt`);
  return at;
}

export function normalizeCheckpointAttempt(state, attempt, turnId) {
  if (!attempt) return null;
  if (!['progress', 'blocked'].includes(attempt.outcome)) {
    throw new Error('attempt.outcome must be progress or blocked');
  }
  const normalized = {
    key: requiredGoalText(attempt.key, 'attempt.key', 500),
    outcome: attempt.outcome,
    blockerKind: attempt.outcome === 'blocked' ? requiredGoalText(attempt.blockerKind, 'attempt.blockerKind', 100) : 'none',
    blockerKey: attempt.outcome === 'blocked' ? requiredGoalText(attempt.blockerKey, 'attempt.blockerKey', 500) : '',
    reason: attempt.outcome === 'blocked' ? requiredGoalText(attempt.reason, 'attempt.reason', 1000) : '',
    runnableIndependentWork: Boolean(attempt.runnableIndependentWork),
  };
  if (state.attempt?.attemptKey === normalized.key) {
    throw new Error('unchanged attempt key cannot execute again; change the hypothesis, input, implementation, evidence source, or observed state');
  }
  if (normalized.outcome === 'blocked' && state.blocker?.key === normalized.blockerKey && state.blocker.lastTurnId === turnId) {
    throw new Error('the same blocker may be observed at most once per goal turn');
  }
  return normalized;
}
