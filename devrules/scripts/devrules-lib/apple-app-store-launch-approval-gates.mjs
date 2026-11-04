import { canonicalJson, sha256 } from './apple-app-store-launch-format.mjs';
import { selectLaunchAssuranceFingerprintInput } from './apple-app-store-launch-assurance.mjs';
import {
  selectApprovalInput,
  selectLegacyApprovalInput,
  validateBoundEvidenceRefs,
  validateProviderBackedDecisionValue,
} from './apple-app-store-launch-evidence.mjs';
import {
  addIssue,
  arrayValue,
  requiredString,
  validateNoUnresolvedPlaceholders,
  validateLogicalReference,
} from './apple-app-store-launch-validation.mjs';
import {
  validateReviewScreenRecordingContract,
  validateReviewScreenRecordingDeliveryContract,
} from './apple-app-store-launch-review-recording-gates.mjs';

export function validateApprovalGates({
  plan,
  options,
  issues,
  evidenceById,
  candidateId,
  asOfDate,
  providerEvidenceIdentity,
  sourceInspection,
  assetInspections,
}) {
  const externalAssurance = approvalAssuranceInput(options);
  const legacyFingerprint = (type) => sha256(canonicalJson({
    ...selectLegacyApprovalInput(plan, sourceInspection, assetInspections,
      options.projectFacts, options.controlPlane, type),
    externalAssurance,
  }));
  const approvalFingerprint = sha256(canonicalJson({
    ...selectApprovalInput(
    plan,
    sourceInspection,
    assetInspections,
    options.projectFacts,
    options.controlPlane,
    'submission',
    ),
    externalAssurance,
  }));
  const releaseActionFingerprint = sha256(canonicalJson({
    ...selectApprovalInput(
    plan,
    sourceInspection,
    assetInspections,
    options.projectFacts,
    options.controlPlane,
    'release',
    ),
    externalAssurance,
  }));
  validateSubmissionGate({
    plan,
    issues,
    evidenceById,
    candidateId,
    asOfDate,
    providerEvidenceIdentity,
    approvalFingerprint,
    legacyApprovalFingerprint: legacyFingerprint('submission'),
  });
  validateLiveGate({
    plan,
    issues,
    evidenceById,
    candidateId,
    asOfDate,
    providerEvidenceIdentity,
    releaseActionFingerprint,
    legacyApprovalFingerprint: legacyFingerprint('release'),
  });
  return { approvalFingerprint, releaseActionFingerprint };
}

function approvalAssuranceInput(options) {
  return {
    assurance: selectLaunchAssuranceFingerprintInput(options.assurance),
    reviewRisk: {
      status: options.reviewRisk?.status || 'missing',
      path: options.reviewRisk?.path || '',
      fingerprint: options.reviewRisk?.receipt?.fingerprint || '',
      candidateId: options.reviewRisk?.receipt?.release?.candidateId || '',
      sourceCommit: options.reviewRisk?.receipt?.release?.sourceCommit || '',
      stage: options.reviewRisk?.receipt?.stage || '',
    },
  };
}

function validateSubmissionGate({
  plan,
  issues,
  evidenceById,
  candidateId,
  asOfDate,
  providerEvidenceIdentity,
  approvalFingerprint,
  legacyApprovalFingerprint,
}) {
  const submission = plan.submission || {};
  requiredString(plan.review?.notes, issues, 'G9', 'REVIEW_NOTES_REQUIRED', 'review.notes');
  validateNoUnresolvedPlaceholders(
    plan.review?.notes,
    issues,
    'G9',
    'REVIEW_NOTES_PLACEHOLDER',
    'review.notes',
  );
  const reviewPath = arrayValue(plan.review?.reviewPath);
  if (!reviewPath.length) {
    addIssue(issues, 'G9', 'REVIEW_PATH_REQUIRED', 'review path needs at least one reproducible step');
  } else {
    for (const [index, step] of reviewPath.entries()) {
      requiredString(
        step,
        issues,
        'G9',
        'REVIEW_PATH_STEP_REQUIRED',
        `review.reviewPath[${index}]`,
      );
      validateNoUnresolvedPlaceholders(
        step,
        issues,
        'G9',
        'REVIEW_PATH_PLACEHOLDER',
        `review.reviewPath[${index}]`,
      );
    }
  }
  requiredString(
    plan.review?.offlineICloudPaywallBehavior,
    issues,
    'G9',
    'REVIEW_OFFLINE_BEHAVIOR_REQUIRED',
    'review.offlineICloudPaywallBehavior',
  );
  validateNoUnresolvedPlaceholders(
    plan.review?.offlineICloudPaywallBehavior,
    issues,
    'G9',
    'REVIEW_OFFLINE_BEHAVIOR_PLACEHOLDER',
    'review.offlineICloudPaywallBehavior',
  );
  validateNoUnresolvedPlaceholders(
    plan.review?.contact?.value,
    issues,
    'G9',
    'REVIEW_CONTACT_PLACEHOLDER',
    'review.contact.value',
  );
  validateProviderBackedDecisionValue({
    decision: plan.review?.contact,
    evidenceById,
    issues,
    gate: 'G9',
    label: 'review contact',
    candidateId,
    expectedPurpose: 'review-contact-readback',
    requiredScope: 'review-contact',
    expectedIdentity: providerEvidenceIdentity,
    currentDate: asOfDate,
  });
  validateLogicalReference(
    plan.review?.contactRef,
    issues,
    'G9',
    'REVIEW_CONTACT_REF',
    'review.contactRef',
    true,
  );
  validateLogicalReference(
    plan.review?.demoCredentialRef,
    issues,
    'G9',
    'DEMO_CREDENTIAL_REF',
    'review.demoCredentialRef',
    plan.review?.signInRequired === true,
  );
  validateReviewInformationPackage({
    plan,
    issues,
    evidenceById,
    candidateId,
    providerEvidenceIdentity,
    asOfDate,
  });
  if (submission.status !== 'ready') {
    addIssue(
      issues,
      'G9',
      'SUBMISSION_NOT_READY',
      `submission status is ${submission.status || 'missing'}`,
    );
  }
  validateBoundEvidenceRefs({
    refs: submission.readbackRefs,
    evidenceById,
    issues,
    gate: 'G9',
    label: 'submission readiness',
    candidateId,
    allowedTypes: ['provider-readback'],
    requireCheckedAt: true,
    currentDate: asOfDate,
    maxAgeDays: 1,
    expectedPurposes: ['submission-readback'],
    expectedIdentity: providerEvidenceIdentity,
    requiredScopes: [
      'metadata',
      'screenshots',
      'privacy',
      'iap',
      'review',
      'pricing',
      'regions',
      'release-option',
    ],
  });
  const submissionApprovals = arrayValue(plan.approvals)
    .filter((approval) => approval.type === 'submission');
  if (submissionApprovals.length > 1) {
    addIssue(
      issues,
      'G9',
      'DUPLICATE_APPROVAL_TYPE',
      'approvals contains more than one submission record; keep one explicit current decision',
    );
  }
  const approval = submissionApprovals.length === 1 ? submissionApprovals[0] : null;
  if (!approval || approval.status !== 'approved') {
    addIssue(
      issues,
      'G9',
      'SUBMISSION_APPROVAL',
      'submission requires a separate explicit approval',
      'awaiting_decision',
    );
  } else if (approval.fingerprint !== approvalFingerprint
    && approval.fingerprint !== legacyApprovalFingerprint) {
    addIssue(
      issues,
      'G9',
      'APPROVAL_STALE',
      'submission approval does not match the current release fingerprint',
      'stale',
    );
  } else {
    validateBoundEvidenceRefs({
      refs: [approval.evidenceRef].filter(Boolean),
      evidenceById,
      issues,
      gate: 'G9',
      label: 'submission approval',
      candidateId,
      allowedTypes: ['approval'],
      requireCheckedAt: true,
      expectedPurposes: ['submission-approval'],
      expectedIdentity: providerEvidenceIdentity,
      requiredScopes: ['submission'],
    });
  }
}
function validateReviewInformationPackage({
  plan,
  issues,
  evidenceById,
  candidateId,
  providerEvidenceIdentity,
  asOfDate,
}) {
  const review = plan.review || {};
  if (review.newAppSubmission !== true && review.priorInformationNeeded !== true) return;

  const information = review.informationPackage || {};
  validateBoundEvidenceRefs({
    refs: information.screenRecordingEvidenceRefs,
    evidenceById,
    issues,
    gate: 'G9',
    label: 'physical-device App Review screen recording',
    candidateId,
    allowedTypes: ['runtime'],
    expectedPurposes: ['app-review-screen-recording'],
    expectedIdentity: {
      marketingVersion: providerEvidenceIdentity.marketingVersion,
      buildNumber: providerEvidenceIdentity.buildNumber,
      bundleId: providerEvidenceIdentity.bundleId,
    },
    requiredScopes: ['review'],
  });

  validateReviewScreenRecordingContract({
    plan,
    information,
    evidenceById,
    issues,
  });
  validateReviewScreenRecordingDeliveryContract({
    information,
    evidenceById,
    issues,
    candidateId,
    providerEvidenceIdentity,
    asOfDate,
  });

  const devices = arrayValue(information.testedDevices);
  const requiredDeviceFamilies = arrayValue(information.requiredDeviceFamilies);
  if (!requiredDeviceFamilies.length) {
    addIssue(
      issues,
      'G9',
      'REVIEW_REQUIRED_DEVICE_FAMILIES',
      'review information must name every physical device family required for candidate coverage',
    );
  }
  if (!devices.length) {
    addIssue(issues, 'G9', 'REVIEW_TESTED_DEVICES_REQUIRED', 'review information needs exact physical device, OS, build, and coverage records');
  }
  for (const [index, device] of devices.entries()) {
    if (!['iphone', 'ipad'].includes(device?.deviceFamily)) {
      addIssue(
        issues,
        'G9',
        'REVIEW_TEST_DEVICE_FAMILY',
        `review.informationPackage.testedDevices[${index}].deviceFamily must be iphone or ipad`,
      );
    }
    requiredString(device?.model, issues, 'G9', 'REVIEW_TEST_DEVICE_MODEL', `review.informationPackage.testedDevices[${index}].model`);
    requiredString(device?.osVersion, issues, 'G9', 'REVIEW_TEST_DEVICE_OS', `review.informationPackage.testedDevices[${index}].osVersion`);
    requiredString(device?.buildNumber, issues, 'G9', 'REVIEW_TEST_DEVICE_BUILD', `review.informationPackage.testedDevices[${index}].buildNumber`);
    requiredString(device?.coverage, issues, 'G9', 'REVIEW_TEST_DEVICE_COVERAGE', `review.informationPackage.testedDevices[${index}].coverage`);
    for (const field of ['model', 'osVersion', 'buildNumber', 'coverage']) {
      validateNoUnresolvedPlaceholders(
        device?.[field],
        issues,
        'G9',
        'REVIEW_TEST_DEVICE_PLACEHOLDER',
        `review.informationPackage.testedDevices[${index}].${field}`,
      );
    }
    if (device?.physical !== true) {
      addIssue(issues, 'G9', 'REVIEW_TEST_DEVICE_PHYSICAL', `review.informationPackage.testedDevices[${index}] is not confirmed as a physical device`);
    }
    if (device?.buildNumber && device.buildNumber !== plan.release?.buildNumber) {
      addIssue(issues, 'G9', 'REVIEW_TEST_DEVICE_BUILD_MISMATCH', `review.informationPackage.testedDevices[${index}] covers build ${device.buildNumber}, expected ${plan.release?.buildNumber || 'missing'}`, 'stale');
    }
  }
  for (const deviceFamily of requiredDeviceFamilies) {
    if (!devices.some((device) => device?.deviceFamily === deviceFamily && device?.physical === true)) {
      addIssue(
        issues,
        'G9',
        'REVIEW_REQUIRED_DEVICE_FAMILY_MISSING',
        `review information has no physical ${deviceFamily} record for the exact candidate`,
      );
    }
  }
  if (information.latestStableOSConfirmed !== true) {
    addIssue(issues, 'G9', 'REVIEW_LATEST_OS_REQUIRED', 'physical-device recording and test coverage are not confirmed against the latest stable OS');
  }

  for (const [field, label] of [
    ['productSummary', 'product purpose, audience, problem, and value'],
    ['setupAndAccess', 'setup and access instructions'],
    ['externalServices', 'external services, tools, and platform dependencies'],
    ['regionalDifferences', 'regional feature or content differences'],
    ['regulatedOrProtectedMaterial', 'regulated-industry or protected-material authorization'],
    ['purchaseDetails', 'IAP value and purchase navigation'],
  ]) {
    requiredString(
      information[field],
      issues,
      'G9',
      `REVIEW_INFORMATION_${field.replace(/[A-Z]/g, (value) => `_${value}`).toUpperCase()}`,
      `review.informationPackage.${field} (${label})`,
    );
    validateNoUnresolvedPlaceholders(
      information[field],
      issues,
      'G9',
      'REVIEW_INFORMATION_PLACEHOLDER',
      `review.informationPackage.${field}`,
    );
  }
}

function validateLiveGate({
  plan,
  issues,
  evidenceById,
  candidateId,
  asOfDate,
  providerEvidenceIdentity,
  releaseActionFingerprint,
  legacyApprovalFingerprint,
}) {
  const live = plan.liveStorefront || {};
  if (live.status !== 'live') {
    addIssue(
      issues,
      'G10',
      'STOREFRONT_NOT_LIVE',
      'approval or processing is not live storefront evidence',
      'awaiting_decision',
    );
  }
  validateBoundEvidenceRefs({
    refs: live.readbackRefs,
    evidenceById,
    issues,
    gate: 'G10',
    label: 'live storefront',
    candidateId,
    allowedTypes: ['storefront-readback'],
    requireCheckedAt: true,
    currentDate: asOfDate,
    maxAgeDays: 1,
    expectedPurposes: ['storefront-readback'],
    expectedIdentity: providerEvidenceIdentity,
    requiredScopes: ['storefront'],
  });
  const releaseApprovals = arrayValue(plan.approvals)
    .filter((approval) => approval.type === 'release');
  if (releaseApprovals.length > 1) {
    addIssue(
      issues,
      'G10',
      'DUPLICATE_APPROVAL_TYPE',
      'approvals contains more than one release record; keep one explicit current decision',
    );
  }
  const approval = releaseApprovals.length === 1 ? releaseApprovals[0] : null;
  if (!approval || approval.status !== 'approved') {
    addIssue(
      issues,
      'G10',
      'RELEASE_APPROVAL',
      'public release or availability change requires a separate explicit approval',
      'awaiting_decision',
    );
  } else if (approval.fingerprint !== releaseActionFingerprint
    && approval.fingerprint !== legacyApprovalFingerprint) {
    addIssue(
      issues,
      'G10',
      'RELEASE_APPROVAL_STALE',
      'release approval does not match the current release fingerprint',
      'stale',
    );
  } else {
    validateBoundEvidenceRefs({
      refs: [approval.evidenceRef].filter(Boolean),
      evidenceById,
      issues,
      gate: 'G10',
      label: 'release approval',
      candidateId,
      allowedTypes: ['approval'],
      requireCheckedAt: true,
      expectedPurposes: ['release-approval'],
      expectedIdentity: providerEvidenceIdentity,
      requiredScopes: ['release'],
    });
  }
}
