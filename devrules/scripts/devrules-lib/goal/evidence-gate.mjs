import { optionalGoalText, requiredGoalText } from './contract.mjs';
import { evaluateStrictGoalCompletion } from './strict-claims.mjs';

export function isGoalEvidenceCurrent(state, evidence) {
  if (!state.goal || !evidence) return false;
  const receipt = state.proofReceipts[evidence.receiptId];
  return Boolean(
    evidence.current
    && evidence.verifiedAt >= state.goal.acceptanceUpdatedAt
    && evidence.receiptObservedAt >= state.evidenceStaleAt
    && receipt?.success
    && receipt.observedAt >= state.goal.acceptanceUpdatedAt
    && receipt.observedAt >= state.evidenceStaleAt,
  );
}

export function currentGoalEvidenceCount(state) {
  if (!state.goal) return 0;
  if (state.strict) {
    const result = evaluateStrictGoalCompletion(state);
    return state.goal.acceptanceCriteria.filter(({ id }) => result.details?.[id]?.issues?.length === 0).length;
  }
  return state.goal.acceptanceCriteria.filter((criterion) =>
    isGoalEvidenceCurrent(state, state.evidenceByCriterion[criterion.id])).length;
}

export function usableGoalProofReceipts(state, { limit = 12 } = {}) {
  if (!state.goal) return [];
  const earliestUsableAt = Math.max(state.goal.acceptanceUpdatedAt, state.evidenceStaleAt);
  return Object.values(state.proofReceipts)
    .filter((receipt) => receipt.success && receipt.observedAt >= earliestUsableAt)
    .sort((left, right) => left.observedAt - right.observedAt || left.id.localeCompare(right.id))
    .slice(-limit);
}

export function normalizeAcceptanceEvidence(state, evidence, verifiedAt) {
  if (!Array.isArray(evidence)) throw new Error('acceptanceEvidence must be an array');
  const criteria = new Set(state.goal.acceptanceCriteria.map((criterion) => criterion.id));
  return evidence.map((item, index) => {
    const criterionId = requiredGoalText(item?.criterionId, `acceptanceEvidence[${index}].criterionId`, 100);
    if (!criteria.has(criterionId)) throw new Error(`unknown acceptance criterion: ${criterionId}`);
    const receiptId = requiredGoalText(item?.receiptId, `acceptanceEvidence[${index}].receiptId`, 300);
    const receipt = state.proofReceipts[receiptId];
    if (!receipt || !receipt.success) throw new Error(`acceptance evidence requires an observed successful proof receipt: ${receiptId}`);
    if (receipt.observedAt < state.goal.acceptanceUpdatedAt) throw new Error(`proof receipt predates the current acceptance contract: ${receiptId}`);
    if (receipt.observedAt < state.evidenceStaleAt) throw new Error(`proof receipt predates the last evidence invalidation: ${receiptId}`);
    return {
      criterionId,
      summary: requiredGoalText(item?.summary, `acceptanceEvidence[${index}].summary`, 1000),
      verifier: requiredGoalText(item?.verifier, `acceptanceEvidence[${index}].verifier`, 500),
      artifact: optionalGoalText(item?.artifact, `acceptanceEvidence[${index}].artifact`, 2000),
      receiptId,
      receiptObservedAt: receipt.observedAt,
      current: item?.current !== false,
      verifiedAt,
    };
  });
}

export function evaluateGoalCompletion(state, options = {}) {
  if (!state.goal) return { ok: false, missing: [], stale: [], reason: 'no goal exists' };
  if (state.strict) return evaluateStrictGoalCompletion(state, options);
  const missing = [];
  const stale = [];
  for (const criterion of state.goal.acceptanceCriteria) {
    const evidence = state.evidenceByCriterion[criterion.id];
    if (!evidence) {
      missing.push(criterion.id);
      continue;
    }
    if (!isGoalEvidenceCurrent(state, evidence)) stale.push(criterion.id);
  }
  return {
    ok: missing.length === 0 && stale.length === 0,
    missing,
    stale,
    reason: missing.length > 0
      ? `missing current evidence for: ${missing.join(', ')}`
      : stale.length > 0
        ? `stale evidence for: ${stale.join(', ')}`
        : 'every acceptance criterion has current verification evidence',
  };
}
