const AUTHORIZATION_RECEIPT = /^authorization-[a-f0-9]{24}$/;
const SUBMISSION_OUTCOMES = new Set(['not_started', 'submitted', 'pending_verification', 'published', 'outcome_unknown', 'failed']);
const RECONCILIATION_SURFACES = new Set(['provider_backend', 'mailbox', 'public_page']);
const PLACEHOLDER = /^(?:todo|tbd|pending|unknown|fill[ -]?me|<.+>)$/i;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0 && !PLACEHOLDER.test(value.trim());
}

function timestamp(value) {
  return text(value) && Number.isFinite(Date.parse(value));
}

function publicHttpUrl(value) {
  if (!text(value)) return false;
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function issue(code, field, message) {
  return { code, field, message };
}

function requireText(value, field, errors) {
  if (!text(value)) errors.push(issue('REQUIRED_TEXT', field, `${field} must contain a concrete value.`));
}

function requireTextArray(value, field, errors, { nonEmpty = false } = {}) {
  if (!Array.isArray(value) || nonEmpty && value.length === 0) {
    errors.push(issue('REQUIRED_ARRAY', field, `${field} must be ${nonEmpty ? 'a non-empty' : 'an'} array.`));
    return false;
  }
  if (value.some((entry) => !text(entry))) {
    errors.push(issue('TEXT_ARRAY', field, `${field} must contain concrete text values.`));
    return false;
  }
  return true;
}

function placementQualityDecision(quality) {
  if (!isObject(quality)) return null;
  const hardFailure = quality.audienceRelevance === 'fail'
    || quality.discoveryValue === 'fail'
    || quality.governance === 'fail'
    || quality.paidLinkOffer === 'unqualified_paid_or_ranking'
    || quality.networkQuality === 'fail'
    || quality.termsCompatibility === 'prohibited'
    || quality.reciprocalRequirement === 'required'
    || quality.termsCompatibility === 'manual_only' && quality.executionMode !== 'manual';
  if (hardFailure) return 'failed';
  const passed = quality.audienceRelevance === 'pass'
    && quality.discoveryValue === 'pass'
    && ['pass', 'governed_platform'].includes(quality.governance)
    && ['none', 'qualified_paid'].includes(quality.paidLinkOffer)
    && quality.networkQuality === 'pass'
    && (quality.termsCompatibility === 'allowed'
      || quality.termsCompatibility === 'manual_only' && quality.executionMode === 'manual')
    && ['none', 'optional'].includes(quality.reciprocalRequirement);
  return passed ? 'passed' : 'unknown';
}

function validatePlacementQuality(action, field, evidenceById, errors) {
  const quality = action?.placementQuality;
  if (!isObject(quality)) {
    errors.push(issue('PLACEMENT_QUALITY_REQUIRED', `${field}.placementQuality`, 'Approved or attempted submissions require a structured placement quality gate.'));
    return null;
  }
  const decision = placementQualityDecision(quality);
  if (quality.result !== decision) {
    errors.push(issue('PLACEMENT_QUALITY_RESULT', `${field}.placementQuality.result`, `Quality result must be ${decision || 'derived from the recorded dimensions'}.`));
  }
  if (!timestamp(quality.checkedAt)) errors.push(issue('TIMESTAMP', `${field}.placementQuality.checkedAt`, 'Placement quality checkedAt must be an ISO-compatible timestamp.'));
  if (requireTextArray(quality.evidenceRefs, `${field}.placementQuality.evidenceRefs`, errors, { nonEmpty: true })) {
    for (const reference of quality.evidenceRefs) {
      if (!evidenceById.has(reference)) errors.push(issue('UNKNOWN_EVIDENCE', `${field}.placementQuality.evidenceRefs`, `Unknown evidence reference: ${reference}.`));
    }
  }
  return decision;
}

function validateSubmissionReconciliation(action, field, evidenceById, errors) {
  if (action?.outcomeStatus !== 'outcome_unknown') {
    if (action?.reconciliation !== undefined) {
      errors.push(issue('RECONCILIATION_SCOPE', `${field}.reconciliation`, 'Reconciliation checks are recorded only while a submission outcome remains unknown.'));
    }
    return;
  }
  const reconciliation = action?.reconciliation;
  if (!isObject(reconciliation)) {
    errors.push(issue('UNKNOWN_OUTCOME_RECONCILIATION', `${field}.reconciliation`, 'An unknown submission outcome requires backend, mailbox, and public-page reconciliation.'));
    return;
  }
  const checks = Array.isArray(reconciliation.checks) ? reconciliation.checks : [];
  if (checks.length === 0) {
    errors.push(issue('UNKNOWN_OUTCOME_RECONCILIATION', `${field}.reconciliation.checks`, 'An unknown submission outcome requires reconciliation checks.'));
  }
  const seenSurfaces = new Set();
  const performedAt = timestamp(action?.performedAt) ? Date.parse(action.performedAt) : null;
  let latestCheck = performedAt;
  checks.forEach((check, checkIndex) => {
    const checkField = `${field}.reconciliation.checks[${checkIndex}]`;
    if (seenSurfaces.has(check?.surface)) errors.push(issue('DUPLICATE_RECONCILIATION_SURFACE', `${checkField}.surface`, 'Each reconciliation surface must appear exactly once.'));
    seenSurfaces.add(check?.surface);
    if (!RECONCILIATION_SURFACES.has(check?.surface)) errors.push(issue('RECONCILIATION_SURFACE', `${checkField}.surface`, 'Reconciliation surface is invalid.'));
    const checkedAt = timestamp(check?.checkedAt) ? Date.parse(check.checkedAt) : null;
    if (checkedAt === null) errors.push(issue('TIMESTAMP', `${checkField}.checkedAt`, 'Reconciliation checkedAt must be an ISO-compatible timestamp.'));
    else {
      if (performedAt !== null && checkedAt < performedAt) errors.push(issue('RECONCILIATION_ORDER', `${checkField}.checkedAt`, 'Reconciliation cannot precede the submission attempt.'));
      latestCheck = latestCheck === null ? checkedAt : Math.max(latestCheck, checkedAt);
    }
    if (check?.result === 'present') errors.push(issue('UNKNOWN_OUTCOME_RESOLVED', `${checkField}.result`, 'A present receipt or public placement resolves the unknown outcome and requires an updated outcome status.'));
    if (check?.result === 'not_applicable') requireText(check?.limitation, `${checkField}.limitation`, errors);
    else if (!evidenceById.has(check?.evidenceRef)) errors.push(issue('UNKNOWN_EVIDENCE', `${checkField}.evidenceRef`, 'A performed reconciliation check requires an evidence reference.'));
  });
  for (const surface of RECONCILIATION_SURFACES) {
    if (!seenSurfaces.has(surface)) errors.push(issue('UNKNOWN_OUTCOME_RECONCILIATION', `${field}.reconciliation.checks`, `Missing ${surface} reconciliation check.`));
  }
  if (!timestamp(reconciliation.nextReviewAt)) {
    errors.push(issue('TIMESTAMP', `${field}.reconciliation.nextReviewAt`, 'Unknown outcome reconciliation requires an ISO-compatible nextReviewAt.'));
  } else if (latestCheck !== null && Date.parse(reconciliation.nextReviewAt) <= latestCheck) {
    errors.push(issue('NEXT_REVIEW_ORDER', `${field}.reconciliation.nextReviewAt`, 'nextReviewAt must follow the attempt and reconciliation checks.'));
  }
}

function validatePublicPlacement(action, field, evidenceById, errors) {
  if (action?.outcomeStatus !== 'published') {
    if (action?.publicPlacement !== undefined) errors.push(issue('PUBLIC_PLACEMENT_SCOPE', `${field}.publicPlacement`, 'Public placement details require a published outcome.'));
    return;
  }
  const placement = action?.publicPlacement;
  if (!isObject(placement)) {
    errors.push(issue('PUBLISHED_PLACEMENT', `${field}.publicPlacement`, 'A published submission requires public URL, link attributes, relationship, and evidence.'));
    return;
  }
  for (const key of ['url', 'href']) {
    if (!publicHttpUrl(placement[key])) errors.push(issue('PUBLIC_PLACEMENT_URL', `${field}.publicPlacement.${key}`, `${key} must be a public HTTP(S) URL without embedded credentials.`));
  }
  requireText(placement.anchor, `${field}.publicPlacement.anchor`, errors);
  if (!timestamp(placement.checkedAt)) errors.push(issue('TIMESTAMP', `${field}.publicPlacement.checkedAt`, 'Public placement checkedAt must be an ISO-compatible timestamp.'));
  else if (timestamp(action?.performedAt) && Date.parse(placement.checkedAt) < Date.parse(action.performedAt)) {
    errors.push(issue('PUBLIC_PLACEMENT_ORDER', `${field}.publicPlacement.checkedAt`, 'Public placement verification cannot precede the submission attempt.'));
  }
  if (!evidenceById.has(placement.evidenceRef)) errors.push(issue('UNKNOWN_EVIDENCE', `${field}.publicPlacement.evidenceRef`, 'Published placement evidenceRef must reference evidence.'));
  const rel = Array.isArray(placement.rel) ? placement.rel : [];
  if (['paid', 'incentivized'].includes(placement.relationship)
    && !rel.some((token) => ['nofollow', 'sponsored'].includes(token))) {
    errors.push(issue('PAID_PLACEMENT_REL', `${field}.publicPlacement.rel`, 'Paid or incentivized placements require nofollow or sponsored rel evidence.'));
  }
  if (['paid', 'incentivized'].includes(placement.relationship)
    && action?.placementQuality?.paidLinkOffer !== 'qualified_paid') {
    errors.push(issue('PAID_PLACEMENT_QUALITY', `${field}.placementQuality.paidLinkOffer`, 'Paid or incentivized placement requires a qualified paid-link quality decision.'));
  }
  if (['reciprocal', 'unknown'].includes(placement.relationship)) {
    errors.push(issue('PLACEMENT_RELATIONSHIP', `${field}.publicPlacement.relationship`, 'Published placement relationship must be known and cannot rely on reciprocal modification.'));
  }
}

export function validateSeoSubmissionActions(actions, evidenceById) {
  const errors = [];
  if (!Array.isArray(actions)) return errors;
  const attemptIds = new Set();
  const submissionAttempts = [];
  actions.forEach((action, index) => {
    if (action?.effect !== 'submission') return;
    const field = `externalActions[${index}]`;
    if (!SUBMISSION_OUTCOMES.has(action?.outcomeStatus)) errors.push(issue('SUBMISSION_OUTCOME', `${field}.outcomeStatus`, 'Submission actions require a canonical outcomeStatus.'));
    const authorizedOrAttempted = ['approved', 'executed', 'failed'].includes(action?.status);
    const attempted = ['executed', 'failed'].includes(action?.status);
    const qualityDecision = action?.placementQuality === undefined && !authorizedOrAttempted
      ? null
      : validatePlacementQuality(action, field, evidenceById, errors);
    if (authorizedOrAttempted && qualityDecision !== 'passed') {
      errors.push(issue('PLACEMENT_QUALITY_GATE', `${field}.placementQuality`, 'A submission cannot be approved or attempted until its placement quality gate passes.'));
    }
    if (authorizedOrAttempted) {
      if (action?.authorityStatus !== 'approved') errors.push(issue('ACTION_AUTHORITY', `${field}.authorityStatus`, 'Approved or attempted submissions require approved authority.'));
      if (!AUTHORIZATION_RECEIPT.test(action?.authorizationReceiptId || '')) {
        errors.push(issue('SUBMISSION_AUTHORIZATION_RECEIPT', `${field}.authorizationReceiptId`, 'Approved or attempted submissions require a scoped devrules authorization receipt ID.'));
      }
      requireText(action?.idempotencyKey, `${field}.idempotencyKey`, errors);
    }
    if (attempted) {
      requireText(action?.attemptId, `${field}.attemptId`, errors);
      if (text(action?.attemptId)) {
        if (attemptIds.has(action.attemptId)) errors.push(issue('DUPLICATE_ATTEMPT_ID', `${field}.attemptId`, 'Submission attempt IDs must be unique.'));
        attemptIds.add(action.attemptId);
      }
      if (!timestamp(action?.performedAt)) errors.push(issue('TIMESTAMP', `${field}.performedAt`, 'Attempted submissions require an ISO-compatible performedAt timestamp.'));
      if (!evidenceById.has(action?.evidenceRef)) errors.push(issue('UNKNOWN_EVIDENCE', `${field}.evidenceRef`, 'Attempted submissions require result evidence.'));
      submissionAttempts.push(action);
    }
    if (timestamp(action?.performedAt) && timestamp(action?.placementQuality?.checkedAt)
      && Date.parse(action.placementQuality.checkedAt) > Date.parse(action.performedAt)) {
      errors.push(issue('PLACEMENT_QUALITY_ORDER', `${field}.placementQuality.checkedAt`, 'Placement quality must be checked before the submission attempt.'));
    }
    const expectedOutcomes = {
      planned: ['not_started'],
      approved: ['not_started'],
      executed: ['submitted', 'pending_verification', 'published', 'outcome_unknown'],
      failed: ['failed'],
      cancelled: ['not_started'],
    };
    if (!expectedOutcomes[action?.status]?.includes(action?.outcomeStatus)) {
      errors.push(issue('SUBMISSION_STATUS_COMPATIBILITY', `${field}.outcomeStatus`, 'Submission action status and outcomeStatus are incompatible.'));
    }
    validateSubmissionReconciliation(action, field, evidenceById, errors);
    validatePublicPlacement(action, field, evidenceById, errors);
  });
  for (const unknown of submissionAttempts.filter(({ outcomeStatus }) => outcomeStatus === 'outcome_unknown')) {
    if (!text(unknown.idempotencyKey) || !timestamp(unknown.performedAt)) continue;
    if (submissionAttempts.some((candidate) => candidate !== unknown
      && candidate.idempotencyKey === unknown.idempotencyKey
      && timestamp(candidate.performedAt)
      && Date.parse(candidate.performedAt) > Date.parse(unknown.performedAt))) {
      errors.push(issue('AMBIGUOUS_SUBMISSION_REPLAY', 'externalActions', `Submission ${unknown.id || unknown.attemptId} was replayed before its unknown outcome was resolved.`));
    }
  }
  return errors;
}
