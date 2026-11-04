import { assuranceTrack, CANDIDATE_PATTERN, SHA_PATTERN, SHA256_PATTERN, FINAL_STATUSES, EVIDENCE_RESULTS, DECISION_METHOD, nonEmptyText, assuranceFingerprint } from './release-assurance-contract.mjs';

export function validateAssuranceReceipt(receipt, expected = {}) {
  const errors = [];
  if (receipt?.schemaVersion !== 2 || receipt?.recordType !== 'devrules-release-assurance-receipt') {
    errors.push('unsupported assurance receipt schema');
    return { ok: false, errors };
  }
  const { fingerprint, generatedAt, ...core } = receipt;
  if (fingerprint !== assuranceFingerprint(core)) errors.push('assurance receipt fingerprint is stale');
  if (!['passed', 'passed_with_accepted_risk'].includes(receipt.verdict)) errors.push(`assurance verdict is ${receipt.verdict}`);
  if (!assuranceTrack(receipt.track)) errors.push(`unknown assurance track: ${receipt.track || 'missing'}`);
  if (!Number.isFinite(Date.parse(generatedAt || ''))) errors.push('assurance receipt generatedAt is invalid');
  if (!nonEmptyText(receipt.candidate?.candidateId)
    || !CANDIDATE_PATTERN.test(receipt.candidate.candidateId)) {
    errors.push('assurance receipt candidateId is invalid');
  }
  if (!nonEmptyText(receipt.candidate?.sourceCommit)
    || !SHA_PATTERN.test(receipt.candidate.sourceCommit)) {
    errors.push('assurance receipt sourceCommit is invalid');
  }
  if (!nonEmptyText(receipt.candidate?.marketingVersion)) {
    errors.push('assurance receipt marketingVersion is invalid');
  }
  if (!nonEmptyText(receipt.candidate?.buildNumber)) {
    errors.push('assurance receipt buildNumber is invalid');
  }
  for (const field of ['track', 'candidateId', 'sourceCommit', 'marketingVersion', 'buildNumber']) {
    const actual = field === 'track' ? receipt.track : String(receipt.candidate?.[field] || '');
    const wanted = String(expected[field] || '');
    if (wanted && actual !== wanted) errors.push(`${field} does not match the launch candidate`);
  }
  validateReceiptStructure(receipt, errors);
  return { ok: errors.length === 0, errors };
}

function validateReceiptStructure(receipt, errors) {
  const profile = assuranceTrack(receipt.track);
  const items = Array.isArray(receipt.items) ? receipt.items : [];
  const evidence = Array.isArray(receipt.evidence) ? receipt.evidence : [];
  const openFindings = Array.isArray(receipt.openFindings) ? receipt.openFindings : [];
  const residualRisks = Array.isArray(receipt.residualRisks) ? receipt.residualRisks : [];
  if (!Array.isArray(receipt.items)) errors.push('assurance receipt items must be an array');
  if (!Array.isArray(receipt.evidence)) errors.push('assurance receipt evidence must be an array');
  if (!Array.isArray(receipt.openFindings)) errors.push('assurance receipt openFindings must be an array');
  if (!Array.isArray(receipt.residualRisks)) errors.push('assurance receipt residualRisks must be an array');
  const evidenceIds = new Set();
  const evidenceById = new Map();
  const artifactIdentities = new Map();
  for (const item of evidence) {
    if (!nonEmptyText(item?.id) || evidenceIds.has(item.id)) {
      errors.push(`duplicate or missing receipt evidence id: ${item?.id || 'missing'}`);
    }
    evidenceIds.add(item?.id);
    evidenceById.set(item?.id, item);
    const claimIds = Array.isArray(item?.claimIds) ? item.claimIds : [];
    const limitations = Array.isArray(item?.limitations) ? item.limitations : [];
    if (item?.status !== 'verified') errors.push(`receipt evidence ${item?.id || 'missing'} is not verified`);
    if (!SHA256_PATTERN.test(item?.sha256 || '')) {
      errors.push(`receipt evidence ${item?.id || 'missing'} has no valid SHA-256`);
    }
    if (item?.candidateId !== receipt.candidate?.candidateId) {
      errors.push(`receipt evidence ${item?.id || 'missing'} candidate binding is stale`);
    }
    if (item?.sourceCommit !== receipt.candidate?.sourceCommit) {
      errors.push(`receipt evidence ${item?.id || 'missing'} source binding is stale`);
    }
    if (!Array.isArray(item?.claimIds) || !claimIds.length) {
      errors.push(`receipt evidence ${item?.id || 'missing'} has no claim bindings`);
    } else if (new Set(claimIds).size !== claimIds.length) {
      errors.push(`receipt evidence ${item?.id || 'missing'} has duplicate claim bindings`);
    } else if (claimIds.some((claimId) => !nonEmptyText(claimId))) {
      errors.push(`receipt evidence ${item?.id || 'missing'} claim bindings must be non-empty strings`);
    }
    for (const claimId of claimIds) {
      if (!profile?.requiredItems.some(([requiredId]) => requiredId === claimId)) {
        errors.push(`receipt evidence ${item?.id || 'missing'} references unknown claim ${claimId}`);
      }
    }
    if (!EVIDENCE_RESULTS.has(item?.result)) errors.push(`receipt evidence ${item?.id || 'missing'} has invalid result`);
    if (!nonEmptyText(item?.type)) errors.push(`receipt evidence ${item?.id || 'missing'} has no stable type`);
    if (!nonEmptyText(item?.reference)) errors.push(`receipt evidence ${item?.id || 'missing'} has no repository-local reference`);
    if (!nonEmptyText(item?.method)) errors.push(`receipt evidence ${item?.id || 'missing'} has no method`);
    if (!nonEmptyText(item?.scope)) errors.push(`receipt evidence ${item?.id || 'missing'} has no scope`);
    if (!Array.isArray(item?.limitations)
      || limitations.some((value) => !nonEmptyText(value))) {
      errors.push(`receipt evidence ${item?.id || 'missing'} limitations are invalid`);
    }
    if (item?.result !== 'passed'
      && !limitations.some((value) => String(value).trim())) {
      errors.push(`receipt evidence ${item?.id || 'missing'} result ${item?.result || 'missing'} has no limitation`);
    }
    if (!Array.isArray(item?.contradictions) || item.contradictions.length) {
      errors.push(`receipt evidence ${item?.id || 'missing'} has unresolved or invalid contradictions`);
    }
    const identity = String(item?.sha256 || '').toLowerCase();
    if (artifactIdentities.has(identity)) {
      errors.push(`receipt evidence ${item?.id || 'missing'} duplicates the current artifact bytes of ${artifactIdentities.get(identity)}`);
    } else {
      artifactIdentities.set(identity, item?.id || 'missing');
    }
  }
  const itemIds = new Set();
  for (const item of items) {
    if (!nonEmptyText(item?.id) || itemIds.has(item.id)) {
      errors.push(`duplicate or missing receipt item id: ${item?.id || 'missing'}`);
    }
    itemIds.add(item?.id);
    const evidenceRefs = Array.isArray(item?.evidenceRefs) ? item.evidenceRefs : [];
    if (!profile?.requiredItems.some(([requiredId]) => requiredId === item?.id)) {
      errors.push(`unknown receipt item id: ${item?.id || 'missing'}`);
    }
    if (!FINAL_STATUSES.has(item?.status)) {
      errors.push(`receipt item ${item?.id || 'missing'} is ${item?.status || 'unset'}`);
    }
    if (!Array.isArray(item?.evidenceRefs) || !evidenceRefs.length) {
      errors.push(`receipt item ${item?.id || 'missing'} has no evidence`);
    } else if (new Set(evidenceRefs).size !== evidenceRefs.length) {
      errors.push(`receipt item ${item?.id || 'missing'} has duplicate evidenceRefs`);
    } else if (evidenceRefs.some((ref) => !nonEmptyText(ref))) {
      errors.push(`receipt item ${item?.id || 'missing'} evidenceRefs must be non-empty strings`);
    }
    if (item?.status === 'passed' && !nonEmptyText(item?.acceptanceCriterion)) {
      errors.push(`receipt item ${item?.id || 'missing'} has no acceptance criterion`);
    }
    if (item?.status === 'passed' && !nonEmptyText(item?.observedOutcome)) {
      errors.push(`receipt item ${item?.id || 'missing'} has no observed outcome`);
    }
    const spec = profile?.requiredItems.find(([id]) => id === item?.id);
    const methods = new Set(spec?.[2] || []);
    for (const ref of evidenceRefs) {
      if (!evidenceIds.has(ref)) errors.push(`receipt item ${item.id} references missing evidence ${ref}`);
      const bound = evidenceById.get(ref);
      if (bound && (!Array.isArray(bound.claimIds) || !bound.claimIds.includes(item.id))) {
        errors.push(`receipt item ${item.id} evidence ${ref} does not declare that claim`);
      }
      if (item?.status === 'passed' && bound && !methods.has(bound.method)) {
        errors.push(`receipt item ${item.id} evidence ${ref} method cannot observe that claim`);
      }
      if (item?.status === 'passed' && bound?.result !== 'passed') {
        errors.push(`receipt item ${item.id} conflicts with evidence ${ref}`);
      }
      if (item?.status === 'not_applicable' && bound?.method !== DECISION_METHOD) {
        errors.push(`receipt item ${item.id} not_applicable evidence ${ref} must use ${DECISION_METHOD}`);
      }
      if (item?.status === 'not_applicable' && bound?.result !== 'passed') {
        errors.push(`receipt item ${item.id} not_applicable decision evidence ${ref} must be passed`);
      }
    }
    if (item?.status === 'not_applicable'
      && (!nonEmptyText(item?.rationale) || !nonEmptyText(item?.decisionRef))) {
      errors.push(`receipt item ${item?.id || 'missing'} needs rationale and decisionRef for not_applicable`);
    }
  }
  for (const claimEvidence of evidence) {
    const claimIds = Array.isArray(claimEvidence?.claimIds) ? claimEvidence.claimIds : [];
    for (const claimId of claimIds) {
      const claimItem = items.find((item) => item?.id === claimId);
      const claimEvidenceRefs = Array.isArray(claimItem?.evidenceRefs) ? claimItem.evidenceRefs : [];
      if (claimItem && !claimEvidenceRefs.includes(claimEvidence.id)) {
        errors.push(`receipt item ${claimId} omits claim-scoped evidence ${claimEvidence.id}`);
      }
      if (claimItem?.status === 'passed' && claimEvidence.result !== 'passed') {
        errors.push(`receipt item ${claimId} conflicts with claim-scoped ${claimEvidence.result || 'missing'} evidence ${claimEvidence.id}`);
      }
    }
  }
  for (const [requiredId] of profile?.requiredItems || []) {
    if (!itemIds.has(requiredId)) errors.push(`required receipt item is missing: ${requiredId}`);
  }
  for (const finding of openFindings) {
    if (!nonEmptyText(finding?.id) || finding.status !== 'open' || !['P2', 'P3'].includes(finding.severity)) {
      errors.push(`receipt open finding ${finding?.id || 'missing'} has invalid identity, status, or severity`);
    }
    if (!nonEmptyText(finding?.owner) || !nonEmptyText(finding?.decisionRef)) {
      errors.push(`receipt open finding ${finding?.id || 'missing'} lacks owner and decisionRef`);
    }
  }
  for (const risk of residualRisks) {
    if (!nonEmptyText(risk?.id) || !nonEmptyText(risk?.owner)
      || !nonEmptyText(risk?.consequence) || !nonEmptyText(risk?.decisionRef)) {
      errors.push(`receipt residual risk ${risk?.id || 'missing'} lacks owner, consequence, or decisionRef`);
    }
  }
  const expectedVerdict = errors.length
    ? receipt.verdict
    : (openFindings.length || residualRisks.length)
      ? 'passed_with_accepted_risk'
      : 'passed';
  if (!errors.length && receipt.verdict !== expectedVerdict) {
    errors.push(`assurance receipt verdict is inconsistent; expected ${expectedVerdict}`);
  }
  const summary = receipt.summary || {};
  const counts = {
    requiredItems: profile?.requiredItems.length || 0,
    passedItems: items.filter((item) => item?.status === 'passed').length,
    notApplicableItems: items.filter((item) => item?.status === 'not_applicable').length,
    evidenceCount: evidence.length,
    openFindings: Array.isArray(receipt.openFindings) ? receipt.openFindings.length : 0,
    residualRisks: Array.isArray(receipt.residualRisks) ? receipt.residualRisks.length : 0,
  };
  for (const [field, actual] of Object.entries(counts)) {
    if (summary[field] !== actual) errors.push(`assurance receipt summary.${field} is inconsistent`);
  }
}
