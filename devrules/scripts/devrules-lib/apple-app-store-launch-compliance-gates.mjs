import path from 'node:path';

import { validateBoundEvidenceRefs } from './apple-app-store-launch-evidence.mjs';
import { validateRegionalComplianceMatrix } from './apple-app-store-launch-regional-compliance.mjs';
import {
  addIssue,
  objectValue,
  statusIssue,
} from './apple-app-store-launch-validation.mjs';

export function validateComplianceGates({ plan, issues, evidenceById, evidenceIds, candidateId }) {
  const contracts = {
    privacyAnswers: {
      types: ['privacy', 'compliance', 'provider-readback'],
      purposes: ['app-privacy-assessment', 'app-privacy-readback'],
    },
    tracking: {
      types: ['privacy', 'compliance', 'code', 'provider-readback'],
      purposes: ['tracking-assessment', 'tracking-readback'],
    },
    encryption: {
      types: ['compliance', 'code', 'provider-readback'],
      purposes: ['encryption-assessment', 'encryption-readback'],
    },
    contentRights: {
      types: ['legal', 'compliance', 'document'],
      purposes: ['content-rights-audit'],
    },
    ageRating: {
      types: ['compliance', 'provider-readback'],
      purposes: ['age-rating-assessment', 'age-rating-readback'],
    },
    regionalAvailability: {
      types: ['compliance', 'provider-readback'],
      purposes: ['regional-availability-decision', 'regional-availability-readback'],
    },
    legalPublication: {
      types: ['legal', 'document', 'provider-readback'],
      purposes: ['legal-publication-readback'],
    },
    legalNativeReview: {
      types: ['legal', 'document'],
      purposes: ['legal-native-review'],
    },
  };
  for (const [field, contract] of Object.entries(contracts)) {
    const value = objectValue(plan.compliance?.[field]);
    statusIssue(issues, 'G5', value, `compliance.${field}`);
    if (!['confirmed', 'approved', 'passed', 'verified'].includes(value.status)) {
      addIssue(
        issues,
        'G5',
        'COMPLIANCE_STATUS',
        `compliance.${field} needs a positive reviewed status`,
      );
    }
    if (value.value === undefined || value.value === null || String(value.value).trim() === '') {
      addIssue(
        issues,
        'G5',
        'COMPLIANCE_VALUE',
        `compliance.${field} needs a reviewed value`,
      );
    }
    validateBoundEvidenceRefs({
      refs: value.evidenceRefs,
      evidenceById,
      issues,
      gate: 'G5',
      label: `compliance.${field}`,
      candidateId,
      allowedTypes: contract.types,
      expectedPurposes: contract.purposes,
    });
  }
  validateRegionalComplianceMatrix({
    plan,
    issues,
    evidenceById,
    evidenceIds,
    candidateId,
  });
  if (!plan.compliance?.privacyManifestRef) {
    addIssue(issues, 'G5', 'PRIVACY_MANIFEST_REF', 'privacy manifest evidence reference is required');
    return;
  }
  if (!evidenceIds.has(plan.compliance.privacyManifestRef)) {
    addIssue(
      issues,
      'G5',
      'PRIVACY_MANIFEST_EVIDENCE',
      'privacy manifest reference must resolve to evidence',
    );
    return;
  }
  const privacyEvidence = evidenceById.get(plan.compliance.privacyManifestRef);
  validateBoundEvidenceRefs({
    refs: [plan.compliance.privacyManifestRef],
    evidenceById,
    issues,
    gate: 'G5',
    label: 'privacy manifest',
    candidateId,
    allowedTypes: ['privacy', 'compliance'],
    expectedPurposes: ['privacy-manifest'],
  });
  if (
    !privacyEvidence?.path
    || path.basename(privacyEvidence.path) !== 'PrivacyInfo.xcprivacy'
  ) {
    addIssue(
      issues,
      'G5',
      'PRIVACY_MANIFEST_PATH',
      'privacy manifest evidence must resolve to a repository PrivacyInfo.xcprivacy file',
    );
  }
}
