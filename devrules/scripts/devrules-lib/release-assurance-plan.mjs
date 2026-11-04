import { resolveGitCommit } from './apple-testflight-control-repository.mjs';
import { CANDIDATE_PATTERN, SHA_PATTERN, SHA256_PATTERN, FINAL_STATUSES, EVIDENCE_RESULTS, EVIDENCE_STATUS, DECISION_METHOD, nonEmptyText, assuranceFingerprint, requireTrack } from './release-assurance-contract.mjs';
import { inspectEvidenceReference, validateEvidenceDates, validateAssuranceToday } from './release-assurance-evidence.mjs';

export async function auditAssurancePlan(plan, {
  repo,
  today = new Date().toISOString().slice(0, 10),
  expectedCandidate = null,
}) {
  const errors = [];
  const warnings = [];
  validateAssuranceToday(today, errors);
  if (plan?.schemaVersion !== 2 || plan?.recordType !== 'devrules-release-assurance-plan') {
    errors.push('plan must use schemaVersion 2 and recordType devrules-release-assurance-plan');
  }
  const planItems = Array.isArray(plan?.items) ? plan.items : [];
  const planEvidence = Array.isArray(plan?.evidence) ? plan.evidence : [];
  const planFindings = Array.isArray(plan?.findings) ? plan.findings : [];
  const planResidualRisks = Array.isArray(plan?.residualRisks) ? plan.residualRisks : [];
  if (!Array.isArray(plan?.items)) errors.push('plan.items must be an array');
  if (!Array.isArray(plan?.evidence)) errors.push('plan.evidence must be an array');
  if (!Array.isArray(plan?.findings)) errors.push('plan.findings must be an array');
  if (!Array.isArray(plan?.residualRisks)) errors.push('plan.residualRisks must be an array');
  let profile;
  try {
    profile = requireTrack(plan?.track);
  } catch (error) {
    errors.push(error.message);
    profile = { requiredItems: [] };
  }
  const candidate = plan?.candidate || {};
  if (!nonEmptyText(candidate.candidateId) || !CANDIDATE_PATTERN.test(candidate.candidateId)) {
    errors.push('candidate.candidateId is invalid');
  }
  if (!nonEmptyText(candidate.sourceCommit) || !SHA_PATTERN.test(candidate.sourceCommit)) {
    errors.push('candidate.sourceCommit must be an exact Git commit');
  }
  else {
    try {
      if (resolveGitCommit(repo, candidate.sourceCommit) !== candidate.sourceCommit) {
        errors.push('candidate.sourceCommit is not the exact resolved Git commit');
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  if (!nonEmptyText(candidate.marketingVersion)) errors.push('candidate.marketingVersion is required');
  if (!nonEmptyText(candidate.buildNumber)) errors.push('candidate.buildNumber is required');
  if (expectedCandidate) {
    for (const field of ['candidateId', 'sourceCommit', 'marketingVersion', 'buildNumber']) {
      if (String(candidate[field] || '') !== String(expectedCandidate[field] || '')) {
        errors.push(`candidate.${field} does not match the canonical launch plan`);
      }
    }
  }

  const itemIds = new Set();
  for (const item of planItems) {
    if (!item || typeof item !== 'object' || Array.isArray(item)
      || !nonEmptyText(item.id) || itemIds.has(item.id)) {
      errors.push(`duplicate, malformed, or missing item id: ${item?.id || 'missing'}`);
      continue;
    }
    itemIds.add(item?.id);
    if (!profile.requiredItems.some(([requiredId]) => requiredId === item?.id)) {
      errors.push(`unknown item id: ${item?.id || 'missing'}`);
    }
  }
  for (const [requiredId] of profile.requiredItems) {
    if (!itemIds.has(requiredId)) errors.push(`required item is missing: ${requiredId}`);
  }
  const itemSpecById = new Map(profile.requiredItems.map(([id, title, methods]) => [
    id,
    { id, title, methods: new Set(methods || []) },
  ]));

  const evidenceById = new Map();
  const artifactIdentities = new Map();
  const receiptEvidence = [];
  for (const evidence of planEvidence) {
    if (!nonEmptyText(evidence?.id) || evidenceById.has(evidence.id)) {
      errors.push(`duplicate or missing evidence id: ${evidence?.id || 'missing'}`);
      continue;
    }
    evidenceById.set(evidence.id, evidence);
    const claimIds = Array.isArray(evidence.claimIds) ? evidence.claimIds : [];
    const limitations = Array.isArray(evidence.limitations) ? evidence.limitations : [];
    if (evidence.status !== EVIDENCE_STATUS) {
      errors.push(`evidence ${evidence.id} status must be candidate; only the audit gate can mark evidence verified`);
    }
    if (!EVIDENCE_RESULTS.has(evidence.result)) errors.push(`evidence ${evidence.id} has invalid result`);
    if (!nonEmptyText(evidence.type)) errors.push(`evidence ${evidence.id} needs a stable type`);
    if (!nonEmptyText(evidence.method)) errors.push(`evidence ${evidence.id} needs an observation method`);
    if (!nonEmptyText(evidence.scope)) errors.push(`evidence ${evidence.id} needs an exact observed scope`);
    if (!nonEmptyText(evidence.reference)) errors.push(`evidence ${evidence.id} needs a repository-local reference`);
    if (!Array.isArray(evidence.claimIds) || !claimIds.length) {
      errors.push(`evidence ${evidence.id} must declare claimIds`);
    } else if (new Set(claimIds).size !== claimIds.length) {
      errors.push(`evidence ${evidence.id} has duplicate claimIds`);
    } else if (claimIds.some((claimId) => !nonEmptyText(claimId))) {
      errors.push(`evidence ${evidence.id} claimIds must be non-empty strings`);
    }
    if (!Array.isArray(evidence.limitations)
      || limitations.some((value) => !nonEmptyText(value))) {
      errors.push(`evidence ${evidence.id} limitations must be an array of non-empty strings`);
    }
    if (!Array.isArray(evidence.contradictions)) {
      errors.push(`evidence ${evidence.id} contradictions must be an explicit array`);
    } else if (evidence.contradictions.length) {
      errors.push(`evidence ${evidence.id} has unresolved contradictions`);
    }
    if (evidence.result !== 'passed'
      && !limitations.some((value) => String(value).trim())) {
      errors.push(`evidence ${evidence.id} result ${evidence.result || 'missing'} needs a limitation`);
    }
    for (const claimId of claimIds) {
      if (!itemSpecById.has(claimId)) errors.push(`evidence ${evidence.id} references unknown claim ${claimId}`);
    }
    if (!SHA256_PATTERN.test(evidence.sha256 || '')) {
      errors.push(`evidence ${evidence.id} must bind its current repository-local bytes with SHA-256`);
    }
    const identity = String(evidence.sha256 || '').toLowerCase();
    if (artifactIdentities.has(identity)) {
      errors.push(`evidence ${evidence.id} duplicates the current artifact bytes of ${artifactIdentities.get(identity)}; use one claim-scoped record`);
    } else {
      artifactIdentities.set(identity, evidence.id);
    }
    validateEvidenceDates(evidence, today, errors);
    if (evidence.candidateId !== candidate.candidateId) errors.push(`evidence ${evidence.id} candidate binding is stale`);
    if (evidence.sourceCommit !== candidate.sourceCommit) errors.push(`evidence ${evidence.id} source binding is stale`);
    receiptEvidence.push(await inspectEvidenceReference(repo, evidence, errors));
  }

  for (const item of planItems) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !item.id) continue;
    const spec = itemSpecById.get(item.id);
    const evidenceRefs = Array.isArray(item.evidenceRefs) ? item.evidenceRefs : [];
    if (!FINAL_STATUSES.has(item.status)) errors.push(`item ${item.id} is ${item.status || 'unset'}`);
    if (!Array.isArray(item.evidenceRefs) || !item.evidenceRefs.length) {
      errors.push(`item ${item.id} has no evidence`);
    } else if (new Set(item.evidenceRefs).size !== item.evidenceRefs.length) {
      errors.push(`item ${item.id} has duplicate evidenceRefs`);
    } else if (item.evidenceRefs.some((ref) => !nonEmptyText(ref))) {
      errors.push(`item ${item.id} evidenceRefs must be non-empty strings`);
    }
    if (item.status === 'passed' && !nonEmptyText(item.acceptanceCriterion)) {
      errors.push(`item ${item.id} needs a falsifiable acceptanceCriterion`);
    }
    if (item.status === 'passed' && !nonEmptyText(item.observedOutcome)) {
      errors.push(`item ${item.id} needs an observedOutcome, not only a status`);
    }
    for (const ref of evidenceRefs) {
      const evidence = evidenceById.get(ref);
      if (!evidence) {
        errors.push(`item ${item.id} references missing evidence ${ref}`);
        continue;
      }
      if (!Array.isArray(evidence.claimIds) || !evidence.claimIds.includes(item.id)) {
        errors.push(`item ${item.id} evidence ${ref} does not declare that claim`);
      }
      if (item.status === 'passed' && !spec?.methods.has(evidence.method)) {
        errors.push(`item ${item.id} evidence ${ref} method ${evidence.method || 'missing'} cannot observe that claim`);
      }
      if (item.status === 'not_applicable' && evidence.method !== DECISION_METHOD) {
        errors.push(`item ${item.id} not_applicable evidence ${ref} must use ${DECISION_METHOD}`);
      }
      if (item.status === 'passed' && evidence.result !== 'passed') {
        errors.push(`item ${item.id} is passed but evidence ${ref} result is ${evidence.result || 'missing'}`);
      }
    }
    const allClaimEvidence = [...evidenceById.values()].filter((evidence) => (
      Array.isArray(evidence.claimIds) && evidence.claimIds.includes(item.id)
    ));
    const referenced = new Set(evidenceRefs);
    for (const evidence of allClaimEvidence) {
      if (!referenced.has(evidence.id)) {
        errors.push(`item ${item.id} omits claim-scoped evidence ${evidence.id}`);
      }
      if (item.status === 'passed' && evidence.result !== 'passed') {
        errors.push(`item ${item.id} conflicts with claim-scoped ${evidence.result || 'missing'} evidence ${evidence.id}`);
      }
    }
    if (item.status === 'not_applicable'
      && (!nonEmptyText(item.rationale) || !nonEmptyText(item.decisionRef))) {
      errors.push(`item ${item.id} needs rationale and decisionRef for not_applicable`);
    }
    if (item.status === 'not_applicable') {
      for (const ref of evidenceRefs) {
        const evidence = evidenceById.get(ref);
        if (evidence && evidence.result !== 'passed') {
          errors.push(`item ${item.id} not_applicable decision evidence ${ref} must be passed`);
        }
      }
    }
  }

  const findingIds = new Set();
  for (const finding of planFindings) {
    if (!finding || typeof finding !== 'object' || Array.isArray(finding)
      || !nonEmptyText(finding.id) || findingIds.has(finding.id)) {
      errors.push(`duplicate, malformed, or missing finding id: ${finding?.id || 'missing'}`);
      continue;
    }
    findingIds.add(finding?.id);
    if (!['P0', 'P1', 'P2', 'P3'].includes(finding?.severity)) {
      errors.push(`finding ${finding?.id || 'missing'} has invalid severity`);
    }
    if (!['open', 'resolved'].includes(finding?.status)) {
      errors.push(`finding ${finding?.id || 'missing'} has invalid status`);
    }
  }
  const openFindings = planFindings.filter((finding) => finding?.status === 'open');
  for (const finding of openFindings) {
    if (['P0', 'P1'].includes(finding.severity)) errors.push(`blocking finding remains open: ${finding.id}`);
    if (!nonEmptyText(finding.owner) || !nonEmptyText(finding.decisionRef)) {
      errors.push(`open finding ${finding.id} lacks owner and decisionRef`);
    }
  }
  const riskIds = new Set();
  for (const risk of planResidualRisks) {
    if (!risk || typeof risk !== 'object' || Array.isArray(risk)
      || !nonEmptyText(risk.id) || riskIds.has(risk.id)) {
      errors.push(`duplicate, malformed, or missing residual risk id: ${risk?.id || 'missing'}`);
      continue;
    }
    riskIds.add(risk?.id);
    if (!nonEmptyText(risk?.owner) || !nonEmptyText(risk.decisionRef)
      || !nonEmptyText(risk.consequence)) {
      errors.push(`residual risk ${risk.id} lacks owner, consequence, or decisionRef`);
    }
  }

  const receiptCore = {
    schemaVersion: 2,
    recordType: 'devrules-release-assurance-receipt',
    track: plan?.track || '',
    candidate: {
      candidateId: candidate.candidateId || '',
      sourceCommit: candidate.sourceCommit || '',
      marketingVersion: String(candidate.marketingVersion || ''),
      buildNumber: String(candidate.buildNumber || ''),
    },
    verdict: errors.length
      ? 'blocked'
      : (openFindings.length || planResidualRisks.length)
        ? 'passed_with_accepted_risk'
        : 'passed',
    summary: {
      requiredItems: profile.requiredItems.length,
      passedItems: planItems.filter((item) => item?.status === 'passed').length,
      notApplicableItems: planItems.filter((item) => item?.status === 'not_applicable').length,
      evidenceCount: evidenceById.size,
      openFindings: openFindings.length,
      residualRisks: planResidualRisks.length,
    },
    items: planItems.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).map((item) => ({
      id: item.id,
      status: item.status,
      acceptanceCriterion: item.acceptanceCriterion || '',
      observedOutcome: item.observedOutcome || '',
      rationale: item.rationale || '',
      evidenceRefs: Array.isArray(item.evidenceRefs) ? item.evidenceRefs : [],
      decisionRef: item.decisionRef || '',
    })),
    evidence: receiptEvidence,
    openFindings: openFindings.map((item) => ({
      id: item.id || '',
      severity: item.severity || '',
      status: item.status || '',
      owner: item.owner || '',
      decisionRef: item.decisionRef || '',
    })),
    residualRisks: planResidualRisks.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).map((item) => ({
      id: item.id || '',
      owner: item.owner || '',
      consequence: item.consequence || '',
      decisionRef: item.decisionRef || '',
    })),
  };
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    receipt: {
      ...receiptCore,
      fingerprint: assuranceFingerprint(receiptCore),
      generatedAt: new Date().toISOString(),
    },
  };
}
