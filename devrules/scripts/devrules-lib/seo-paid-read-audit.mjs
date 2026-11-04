const PLACEHOLDER = /^(?:todo|tbd|pending|unknown|fill[ -]?me|<.+>)$/i;

function text(value) {
  return typeof value === 'string' && value.trim().length > 0 && !PLACEHOLDER.test(value.trim());
}

function timestamp(value) {
  return text(value) && Number.isFinite(Date.parse(value));
}

function issue(code, field, message) {
  return { code, field, message };
}

export function validateSeoPaidReadAction(action, { field, evidenceById }) {
  if (action?.effect !== 'paid_read') return [];
  const errors = [];
  const authorized = ['approved', 'executed', 'failed'].includes(action?.status);
  const terminal = ['executed', 'failed'].includes(action?.status);
  if (authorized) {
    if (action?.authorityStatus !== 'approved') {
      errors.push(issue('ACTION_AUTHORITY', `${field}.authorityStatus`, 'An approved or attempted paid read requires approved authority.'));
    }
    if (!timestamp(action?.costEstimateCheckedAt)) {
      errors.push(issue('PAID_COST_ESTIMATE_TIME', `${field}.costEstimateCheckedAt`, 'An approved paid read requires the checked-at time for its fresh estimate.'));
    }
    if (typeof action?.approvedCostCeiling !== 'number' || action.approvedCostCeiling < 0) {
      errors.push(issue('PAID_COST_CEILING', `${field}.approvedCostCeiling`, 'An approved paid read requires a non-negative approved cost ceiling.'));
    } else if (typeof action?.estimatedCost === 'number' && action.estimatedCost > action.approvedCostCeiling) {
      errors.push(issue('PAID_COST_ESTIMATE_EXCEEDS_CEILING', `${field}.estimatedCost`, 'The fresh estimate exceeds the approved cost ceiling; renew authority before execution.'));
    }
  }
  if (!terminal) return errors;
  if (!timestamp(action?.performedAt)) {
    errors.push(issue('PAID_COST_ACTION_TIME', `${field}.performedAt`, 'An attempted paid read requires its action time.'));
  }
  if (timestamp(action?.costEstimateCheckedAt) && timestamp(action?.performedAt)
    && Date.parse(action.costEstimateCheckedAt) > Date.parse(action.performedAt)) {
    errors.push(issue('PAID_COST_ESTIMATE_ORDER', `${field}.costEstimateCheckedAt`, 'The cost estimate cannot be checked after the paid action.'));
  }
  if (!timestamp(action?.costReconciledAt)) {
    errors.push(issue('PAID_COST_RECONCILIATION_TIME', `${field}.costReconciledAt`, 'A completed or failed paid read requires a cost-reconciliation time.'));
  }
  if (timestamp(action?.performedAt) && timestamp(action?.costReconciledAt)
    && Date.parse(action.costReconciledAt) < Date.parse(action.performedAt)) {
    errors.push(issue('PAID_COST_RECONCILIATION_ORDER', `${field}.costReconciledAt`, 'Cost reconciliation cannot precede the paid action.'));
  }
  if (!['not_incurred', 'within_ceiling', 'over_ceiling', 'pending', 'unavailable'].includes(action?.costReconciliation)) {
    errors.push(issue('PAID_COST_RECONCILIATION', `${field}.costReconciliation`, 'A completed or failed paid read requires a cost-reconciliation status.'));
  }
  if (action?.actualCost !== null && (typeof action?.actualCost !== 'number' || action.actualCost < 0)) {
    errors.push(issue('PAID_ACTUAL_COST', `${field}.actualCost`, 'actualCost must be a non-negative number or null when still unavailable.'));
  }
  if (action?.actualCost === null) {
    if (!['pending', 'unavailable'].includes(action?.costReconciliation)) {
      errors.push(issue('PAID_COST_RECONCILIATION', `${field}.costReconciliation`, 'A null actualCost requires pending or unavailable reconciliation.'));
    }
  } else if (typeof action?.actualCost === 'number') {
    const over = typeof action?.approvedCostCeiling === 'number' && action.actualCost > action.approvedCostCeiling;
    if (over) {
      errors.push(issue('PAID_COST_CEILING_BREACH', `${field}.actualCost`, 'Actual paid-read cost exceeded the approved ceiling.'));
      if (action?.costReconciliation !== 'over_ceiling') {
        errors.push(issue('PAID_COST_RECONCILIATION', `${field}.costReconciliation`, 'An above-ceiling actual cost must be marked over_ceiling.'));
      }
    } else if (!['not_incurred', 'within_ceiling'].includes(action?.costReconciliation)) {
      errors.push(issue('PAID_COST_RECONCILIATION', `${field}.costReconciliation`, 'A known within-ceiling actual cost must be marked not_incurred or within_ceiling.'));
    } else if (action.actualCost > 0 && action.costReconciliation === 'not_incurred') {
      errors.push(issue('PAID_COST_RECONCILIATION', `${field}.costReconciliation`, 'A positive actual cost cannot be marked not_incurred.'));
    }
  }
  if (!text(action?.idempotencyKey)) {
    errors.push(issue('REQUIRED_TEXT', `${field}.idempotencyKey`, `${field}.idempotencyKey must contain a concrete value.`));
  }
  if (!evidenceById?.has(action?.evidenceRef)) {
    errors.push(issue('UNKNOWN_EVIDENCE', `${field}.evidenceRef`, 'An attempted paid read requires provider result and charge evidence.'));
  }
  return errors;
}
