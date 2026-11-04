import { UI_EVIDENCE_DIMENSIONS, stableHash, stableJson } from './support.mjs';

const UI_EVIDENCE_RESULTS = ['pass', 'partial', 'fail', 'not_observed'];
const UI_EVIDENCE_COVERAGE_MODES = ['explicit', 'all_discovered_surfaces'];

// Shared wire-format normalization for legacy and classified recording.
export function normalizeObservations(input) {
  if (!Array.isArray(input)) throw new Error('UI evidence input must contain observations[]');
  return input.map((item, index) => {
    const observation = {
      dimension: String(item?.dimension || ''),
      platform: String(item?.platform || ''),
      surfaceIds: [...new Set((item?.surfaceIds || []).map(String))].sort(),
      state: String(item?.state || ''),
      viewportOrDevice: normalizeViewport(item?.viewportOrDevice),
      appearance: String(item?.appearance || ''),
      locale: String(item?.locale || ''),
      command: String(item?.command || ''),
      method: String(item?.method || (item?.command ? 'repeatable_command' : 'bounded_artifact')),
      basis: String(item?.basis || ''),
      confidence: String(item?.confidence || ''),
      evidence: String(item?.evidence || ''),
      evidenceSha256: String(item?.evidenceSha256 || ''),
      referenceEvidence: String(item?.referenceEvidence || ''),
      referenceSha256: String(item?.referenceSha256 || ''),
      currentEvidence: String(item?.currentEvidence || ''),
      currentSha256: String(item?.currentSha256 || ''),
      diffEvidence: String(item?.diffEvidence || ''),
      diffSha256: String(item?.diffSha256 || ''),
      verdictEvidence: String(item?.verdictEvidence || ''),
      verdictSha256: String(item?.verdictSha256 || ''),
      normalSpeed: item?.normalSpeed === true,
      anchorAssertions: normalizeAnchorAssertions(item?.anchorAssertions),
      result: String(item?.result || ''),
      notes: String(item?.notes || ''),
      limitations: normalizeLimitations(item?.limitations),
    };
    if (!UI_EVIDENCE_DIMENSIONS.includes(observation.dimension)) {
      throw new Error(`UI observation ${index} dimension must be one of: ${UI_EVIDENCE_DIMENSIONS.join(', ')}`);
    }
    if (
      !observation.platform
      || !observation.surfaceIds.length
      || !observation.state
      || !observation.viewportOrDevice
      || !observation.appearance
      || !observation.locale
    ) {
      throw new Error(`UI observation ${index} requires platform, surfaceIds[], state, viewportOrDevice, appearance, and locale`);
    }
    if (!UI_EVIDENCE_RESULTS.includes(observation.result)) {
      throw new Error(`UI observation ${index} result must be one of: ${UI_EVIDENCE_RESULTS.join(', ')}`);
    }
    if (
      observation.result !== 'not_observed'
      && !observation.command
      && !observation.evidence
      && !observation.referenceEvidence
      && !observation.currentEvidence
      && !observation.diffEvidence
      && !observation.verdictEvidence
    ) {
      throw new Error(`UI observation ${index} requires a repeatable command or bounded evidence reference`);
    }
    return observation;
  }).sort((left, right) => (
    left.dimension.localeCompare(right.dimension)
    || left.platform.localeCompare(right.platform)
    || stableJson(left.surfaceIds).localeCompare(stableJson(right.surfaceIds))
    || left.state.localeCompare(right.state)
  ));
}

export function normalizeEvidenceScope(input) {
  const supplied = Boolean(input && typeof input === 'object' && !Array.isArray(input));
  const coverageMode = String(input?.coverageMode || 'all_discovered_surfaces');
  if (!UI_EVIDENCE_COVERAGE_MODES.includes(coverageMode)) {
    throw new Error(`UI evidence scope coverageMode must be one of: ${UI_EVIDENCE_COVERAGE_MODES.join(', ')}`);
  }
  if (input?.surfaceIds != null && !Array.isArray(input.surfaceIds)) {
    throw new Error('UI evidence scope surfaceIds must be an array');
  }
  let surfaceIds = [...new Set((input?.surfaceIds || []).map(String))].sort();
  if (coverageMode === 'all_discovered_surfaces' && !surfaceIds.length) surfaceIds = ['*'];
  if (coverageMode === 'all_discovered_surfaces' && stableJson(surfaceIds) !== stableJson(['*'])) {
    throw new Error('all_discovered_surfaces evidence scope must use surfaceIds: ["*"]');
  }
  if (coverageMode === 'explicit' && (!surfaceIds.length || surfaceIds.includes('*'))) {
    throw new Error('explicit evidence scope requires concrete surfaceIds and cannot use "*"');
  }
  const basis = String(input?.basis || (coverageMode === 'all_discovered_surfaces' ? 'full_product_audit' : ''));
  if (coverageMode === 'explicit' && !basis.trim()) {
    throw new Error('explicit evidence scope requires a non-empty basis');
  }
  return {
    coverageMode,
    surfaceIds,
    basis,
    notes: String(input?.notes || ''),
    legacyDefault: !supplied,
  };
}

function normalizeLimitations(value) {
  if (Array.isArray(value)) return [...new Set(value.map(String).map((item) => item.trim()).filter(Boolean))].sort();
  const normalized = String(value || '').trim();
  return normalized ? [normalized] : [];
}

function normalizeAnchorAssertions(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('UI observation anchorAssertions must be an array');
  return value.map((item) => ({
    contractId: String(item?.contractId || '').trim(),
    position: String(item?.position || '').trim(),
    direction: String(item?.direction || '').trim(),
    coordinateSpace: String(item?.coordinateSpace || '').trim(),
    triggerFrame: normalizeRect(item?.triggerFrame),
    triggerFrameAfter: normalizeRect(item?.triggerFrameAfter),
    menuFrame: normalizeRect(item?.menuFrame),
    attachmentMode: String(item?.attachmentMode || '').trim(),
    result: String(item?.result || '').trim(),
    notes: String(item?.notes || '').trim(),
  }));
}

function normalizeRect(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(['x', 'y', 'width', 'height'].map((key) => {
    const number = Number(value[key]);
    return [key, Number.isFinite(number) ? number : null];
  }));
}

function normalizeViewport(value) {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  return stableJson(value);
}

export function normalizeRuntimeIdentity(input) {
  return {
    target: String(input?.target || '').trim(),
    sourceRevision: String(input?.sourceRevision || '').trim(),
    artifactIdentity: String(input?.artifactIdentity || '').trim(),
    processIdentity: String(input?.processIdentity || '').trim(),
    instanceIdentity: String(input?.instanceIdentity || '').trim(),
    launchState: String(input?.launchState || '').trim(),
    captureSource: String(input?.captureSource || '').trim(),
    staleInstanceCheck: String(input?.staleInstanceCheck || '').trim(),
    restartCheck: String(input?.restartCheck || '').trim(),
  };
}

export function normalizeCoverage(input) {
  return {
    fullContentRange: input?.fullContentRange === true,
    observedExtremes: [...new Set((input?.observedExtremes || []).map(String))].sort(),
    notes: String(input?.notes || '').trim(),
  };
}

export function normalizeReview(input) {
  return {
    status: String(input?.status || '').trim(),
    producerId: String(input?.producerId || '').trim(),
    evaluatorId: String(input?.evaluatorId || '').trim(),
    gateId: String(input?.gateId || '').trim(),
    independence: String(input?.independence || '').trim(),
    largestResidual: String(input?.largestResidual || '').trim(),
    nextRepairHypothesis: String(input?.nextRepairHypothesis || '').trim(),
    contradictions: [...new Set((input?.contradictions || []).map(String))].sort(),
  };
}

export function normalizeConstraintChecks(input) {
  if (!Array.isArray(input)) return [];
  return input.map((item) => ({
    constraintId: String(item?.constraintId || '').trim(),
    result: String(item?.result || '').trim(),
    evidenceRefs: [...new Set((item?.evidenceRefs || []).map(String))].sort(),
    notes: String(item?.notes || '').trim(),
  })).sort((left, right) => left.constraintId.localeCompare(right.constraintId));
}

export function normalizeVariantComparison(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  return {
    result: String(input.result || '').trim(),
    variantIds: [...new Set((input.variantIds || []).map(String))].sort(),
    differentiationAxes: [...new Set((input.differentiationAxes || []).map(String))].sort(),
    normalSpeedObserved: input.normalSpeedObserved === true,
    evidenceRefs: [...new Set((input.evidenceRefs || []).map(String))].sort(),
    notes: String(input.notes || '').trim(),
  };
}

export function evidenceDigest(evidence) {
  return `sha256:${stableHash(stableJson({
    sourceDigest: evidence.sourceDigest,
    authorityDigest: evidence.authorityDigest,
    surfaceDigest: evidence.surfaceDigest,
    taskContractDigest: evidence.taskContractDigest,
    activationDigest: evidence.activationDigest,
    scope: evidence.scope,
    runtime: evidence.runtime,
    coverage: evidence.coverage,
    review: evidence.review,
    constraintChecks: evidence.constraintChecks,
    criterionChecks: evidence.criterionChecks,
    variantComparison: evidence.variantComparison,
    observations: evidence.observations,
  }))}`;
}

export function evidenceClassification(evidence) {
  const result = { verified: [], partial: [], notObserved: [], failed: [], manualConfirmation: [] };
  for (const observation of evidence?.observations || []) {
    const entry = `${observation.dimension}:${observation.platform}:${(observation.surfaceIds || []).join(',')}:${observation.state}`;
    if (observation.result === 'pass') result.verified.push(entry);
    else if (observation.result === 'partial') result.partial.push(entry);
    else if (observation.result === 'not_observed') result.notObserved.push(entry);
    else if (observation.result === 'fail') result.failed.push(entry);
  }
  if (evidence?.review?.independence === 'phase_separated_self_review') {
    result.reviewLimitations = ['phase-separated self-review; no independent review claimed'];
  }
  return result;
}
