import {
  hashFile,
  resolveRepoPath,
} from './apple-app-store-launch-repository.mjs';
import {
  addIssue,
  arrayValue,
  dateValue,
  evidenceGate,
  POSITIVE_EVIDENCE_STATUSES,
  requiredString,
  statusIssue,
  uniqueIds,
} from './apple-app-store-launch-validation.mjs';

export function selectApprovalInput(
  plan,
  sourceInspection,
  assetInspections,
  projectFacts,
  _controlPlane,
  approvalType,
) {
  const copy = structuredClone(plan);
  delete copy.approvals;
  delete copy.generated;
  // Approval binds the proposed external action. Current validator authority is
  // independently enforced by G0; its synchronization bookkeeping is not consent.
  delete copy.controlPlane;
  copy.evidence = arrayValue(copy.evidence).filter((item) => {
    if (item.type === 'approval') return false;
    if (approvalType === 'submission' && item.purpose === 'storefront-readback') return false;
    if (approvalType === 'release' && item.purpose === 'storefront-readback') return false;
    return true;
  });
  if (approvalType === 'submission' || approvalType === 'release') {
    delete copy.liveStorefront;
  }
  const stableProjectFacts = structuredClone(projectFacts || null);
  const sourceHead = sourceInspection.sourceCommitMatches === true
    ? plan.release.source.commit
    : sourceInspection.head;
  if (sourceInspection.sourceCommitMatches === true
    && stableProjectFacts?.source?.head === sourceInspection.head) {
    stableProjectFacts.source.head = sourceHead;
  }
  return {
    plan: copy,
    source: {
      head: sourceHead,
      workingTreeSha256: sourceInspection.workingTreeSha256,
    },
    projectFacts: stableProjectFacts,
    assets: assetInspections
      .map((item) => ({ path: item.path, sha256: item.sha256 }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
}

// Compatibility for schema-v1 approvals issued by the deployed pre-outcome
// validator. Accept only their exact original input hash; never rewrite consent.
export function selectLegacyApprovalInput(plan, source, assets, facts, control, type) {
  const input = selectApprovalInput(plan, source, assets, facts, control, type);
  if (Object.hasOwn(plan, 'controlPlane')) input.plan.controlPlane = structuredClone(plan.controlPlane);
  input.source.head = source.head;
  input.projectFacts = facts || null;
  input.controlPlane = structuredClone(control || {});
  delete input.controlPlane.checkedAt;
  return input;
}

export async function inspectEvidence(repo, plan, issues) {
  const evidence = Array.isArray(plan.evidence) ? plan.evidence : [];
  const ids = uniqueIds(evidence, issues, 'G1', 'evidence');
  const inspections = [];
  for (const [index, item] of evidence.entries()) {
    statusIssue(
      issues,
      evidenceGate(item),
      item,
      `evidence ${item?.id || index}`,
      `evidence[${index}]`,
    );
    if (!item?.path) continue;
    try {
      const resolved = await resolveRepoPath(repo, item.path, {
        label: `evidence[${index}].path`,
        mustExist: true,
        file: true,
      });
      const actualHash = await hashFile(resolved.target);
      inspections.push({ id: item.id, path: resolved.normalized, sha256: actualHash });
      if (item.sha256 && item.sha256 !== actualHash) {
        addIssue(
          issues,
          evidenceGate(item),
          'EVIDENCE_HASH_MISMATCH',
          `evidence ${item.id} changed after it was recorded`,
          'stale',
          item.path,
        );
      }
      if (item.candidateId && item.candidateId !== plan.release?.candidateId) {
        addIssue(
          issues,
          evidenceGate(item),
          'EVIDENCE_CANDIDATE_MISMATCH',
          `evidence ${item.id} belongs to ${item.candidateId}`,
          'stale',
        );
      }
    } catch (error) {
      addIssue(
        issues,
        evidenceGate(item),
        'EVIDENCE_PATH_INVALID',
        error.message,
        'blocked',
        item.path,
      );
    }
  }
  return { ids, inspections };
}

export function validateBoundEvidenceRefs({
  refs,
  evidenceById,
  issues,
  gate,
  label,
  candidateId,
  allowedTypes,
  requireCheckedAt = false,
  expectedSha256 = '',
  expectedPurposes = [],
  expectedIdentity = {},
  requiredScopes = [],
  successStatuses = POSITIVE_EVIDENCE_STATUSES,
  currentDate = '',
  maxAgeDays = null,
}) {
  const values = Array.isArray(refs) ? refs : [];
  if (!values.length) {
    addIssue(
      issues,
      gate,
      'BOUND_EVIDENCE_REQUIRED',
      `${label} needs evidence bound to this release candidate`,
    );
    return;
  }
  for (const ref of values) {
    const item = evidenceById.get(ref);
    if (!item) {
      addIssue(
        issues,
        gate,
        'BOUND_EVIDENCE_MISSING',
        `${label} references missing evidence ${ref}`,
      );
      continue;
    }
    const status = item.status || 'unknown';
    if (!successStatuses.includes(status)) {
      const state = status === 'stale'
        ? 'stale'
        : status === 'blocked'
          ? 'blocked'
          : 'awaiting_decision';
      addIssue(
        issues,
        gate,
        'BOUND_EVIDENCE_STATUS',
        `${label} evidence ${ref} is ${status}; expected ${successStatuses.join(' or ')}`,
        state,
      );
    }
    if (!allowedTypes.includes(item.type)) {
      addIssue(
        issues,
        gate,
        'BOUND_EVIDENCE_TYPE',
        `${label} evidence ${ref} has type ${item.type || 'missing'}; expected ${allowedTypes.join(' or ')}`,
      );
    }
    if (expectedPurposes.length && !expectedPurposes.includes(item.purpose)) {
      addIssue(
        issues,
        gate,
        'BOUND_EVIDENCE_PURPOSE',
        `${label} evidence ${ref} has purpose ${item.purpose || 'missing'}; expected ${expectedPurposes.join(' or ')}`,
      );
    }
    if (item.candidateId !== candidateId) {
      addIssue(
        issues,
        gate,
        'BOUND_EVIDENCE_CANDIDATE',
        `${label} evidence ${ref} is not bound to ${candidateId}`,
        'stale',
      );
    }
    if (!item.path && !item.reference) {
      addIssue(
        issues,
        gate,
        'BOUND_EVIDENCE_UNRESOLVED',
        `${label} evidence ${ref} needs a repository path or external reference`,
      );
    }
    if (requireCheckedAt && !Number.isFinite(dateValue(item.checkedAt))) {
      addIssue(
        issues,
        gate,
        'BOUND_EVIDENCE_DATE',
        `${label} evidence ${ref} needs a checkedAt date`,
      );
    }
    if (Number.isFinite(maxAgeDays)) {
      validateEvidenceDates({ item, ref, label, gate, issues, currentDate, maxAgeDays });
    }
    if (expectedSha256 && item.sha256 !== expectedSha256) {
      addIssue(
        issues,
        gate,
        'BOUND_EVIDENCE_HASH',
        `${label} evidence ${ref} does not match the binary SHA-256`,
        'stale',
      );
    }
    for (const [field, expected] of Object.entries(expectedIdentity)) {
      if (!expected) continue;
      if (String(item[field] || '') !== String(expected)) {
        addIssue(
          issues,
          gate,
          'BOUND_EVIDENCE_IDENTITY',
          `${label} evidence ${ref} ${field} does not match the release`,
          'stale',
        );
      }
    }
    const scopes = new Set(arrayValue(item.scope));
    for (const scope of requiredScopes) {
      if (!scopes.has(scope)) {
        addIssue(
          issues,
          gate,
          'BOUND_EVIDENCE_SCOPE',
          `${label} evidence ${ref} does not cover ${scope}`,
        );
      }
    }
  }
}

export function validateProviderBackedDecisionValue({
  decision,
  evidenceById,
  issues,
  gate,
  label,
  candidateId,
  expectedPurpose,
  requiredScope,
  expectedIdentity,
  currentDate,
}) {
  const status = decision?.status || 'unknown';
  statusIssue(issues, gate, decision, label);
  if (status === 'not_applicable') {
    addIssue(
      issues,
      gate,
      'DECISION_VALUE_STATUS',
      `${label} cannot be not_applicable`,
    );
  }
  if (decision?.valueRedacted !== true) {
    requiredString(
      decision?.value,
      issues,
      gate,
      'DECISION_VALUE_REQUIRED',
      `${label}.value`,
    );
    return;
  }
  if (typeof decision?.value === 'string' && decision.value.trim()) {
    addIssue(
      issues,
      gate,
      'REDACTED_VALUE_PRESENT',
      `${label}.value must be empty when valueRedacted is true`,
    );
  }
  validateBoundEvidenceRefs({
    refs: decision?.evidenceRefs,
    evidenceById,
    issues,
    gate,
    label: `${label} redacted value`,
    candidateId,
    allowedTypes: ['provider-readback'],
    requireCheckedAt: true,
    expectedPurposes: [expectedPurpose],
    expectedIdentity,
    requiredScopes: [requiredScope],
    currentDate,
    maxAgeDays: 1,
  });
}

function validateEvidenceDates({ item, ref, label, gate, issues, currentDate, maxAgeDays }) {
  const checkedAt = dateValue(item.checkedAt);
  const validUntil = dateValue(item.validUntil);
  const today = dateValue(currentDate);
  if (!Number.isFinite(checkedAt) || !Number.isFinite(validUntil) || !Number.isFinite(today)) {
    addIssue(
      issues,
      gate,
      'BOUND_EVIDENCE_VALIDITY',
      `${label} evidence ${ref} needs checkedAt and validUntil dates for current readback`,
    );
    return;
  }
  const dayMs = 24 * 60 * 60 * 1000;
  if (checkedAt > today) {
    addIssue(issues, gate, 'BOUND_EVIDENCE_FUTURE', `${label} evidence ${ref} checkedAt is in the future`);
  }
  if (validUntil < checkedAt || (validUntil - checkedAt) > maxAgeDays * dayMs) {
    addIssue(
      issues,
      gate,
      'BOUND_EVIDENCE_VALIDITY',
      `${label} evidence ${ref} validity exceeds the ${maxAgeDays}-day readback window`,
    );
  }
  if (validUntil < today) {
    addIssue(
      issues,
      gate,
      'BOUND_EVIDENCE_EXPIRED',
      `${label} evidence ${ref} expired on ${item.validUntil}`,
      'stale',
    );
  }
}
