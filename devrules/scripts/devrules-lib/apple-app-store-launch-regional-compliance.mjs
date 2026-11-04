import path from 'node:path';

import { validateBoundEvidenceRefs } from './apple-app-store-launch-evidence.mjs';
import { addIssue } from './apple-app-store-launch-validation.mjs';

export function validateRegionalComplianceMatrix({
  plan,
  issues,
  evidenceById,
  evidenceIds,
  candidateId,
}) {
  const ref = plan.compliance?.regionalComplianceRef;
  if (!ref || !evidenceIds.has(ref)) {
    addIssue(
      issues,
      'G5',
      'REGIONAL_COMPLIANCE_REF',
      'compliance.regionalComplianceRef must resolve to the project regional compliance matrix',
    );
    return;
  }
  validateBoundEvidenceRefs({
    refs: [ref],
    evidenceById,
    issues,
    gate: 'G5',
    label: 'regional compliance matrix',
    candidateId,
    allowedTypes: ['compliance', 'legal', 'document'],
    expectedPurposes: ['regional-compliance-matrix'],
  });
  const evidence = evidenceById.get(ref);
  if (!evidence?.path || path.basename(evidence.path) !== 'regional-compliance.md') {
    addIssue(
      issues,
      'G5',
      'REGIONAL_COMPLIANCE_PATH',
      'regional compliance evidence must resolve to a repository regional-compliance.md file',
    );
  }
}
