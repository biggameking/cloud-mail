import { validateBoundEvidenceRefs } from './apple-app-store-launch-evidence.mjs';
import { requiredRuntimeDeviceClasses } from './apple-app-store-launch-project-validation.mjs';
import { validateComplianceGates } from './apple-app-store-launch-compliance-gates.mjs';
import {
  addIssue,
  arrayValue,
  objectValue,
  requiredPositiveDecisionValue,
  requiredString,
  SHA256_PATTERN,
  statusIssue,
} from './apple-app-store-launch-validation.mjs';

export function validateReleaseGates({
  plan,
  options,
  issues,
  evidenceById,
  evidenceIds,
  decisionById,
  decisionIds,
  candidateId,
  identity,
  asOfDate,
}) {
  validateComplianceGates({ plan, issues, evidenceById, evidenceIds, candidateId });
  validateMonetizationGate({
    plan,
    issues,
    evidenceById,
    evidenceIds,
    decisionById,
    decisionIds,
    candidateId,
  });

  const releaseEvidenceIdentity = {
    marketingVersion: plan.release?.marketingVersion,
    buildNumber: plan.release?.buildNumber,
    bundleId: identity.bundleId,
    teamId: identity.teamId,
  };
  const providerEvidenceIdentity = {
    ...releaseEvidenceIdentity,
    appStoreConnectAppId: identity.appStoreConnectAppId,
  };
  validateBinaryGate({
    plan,
    issues,
    evidenceById,
    candidateId,
    identity,
    releaseEvidenceIdentity,
  });
  validateRuntimeGate({
    plan,
    options,
    issues,
    evidenceById,
    candidateId,
    asOfDate,
    releaseEvidenceIdentity,
    providerEvidenceIdentity,
  });
  return { releaseEvidenceIdentity, providerEvidenceIdentity };
}

function validateMonetizationGate({
  plan,
  issues,
  evidenceById,
  evidenceIds,
  decisionById,
  decisionIds,
  candidateId,
}) {
  requiredPositiveDecisionValue(issues, 'G6', plan.monetization?.mode, 'monetization mode');
  if (
    plan.monetization?.pricingDecisionRef
    && plan.monetization?.pricingDecisionRef === plan.monetization?.regionsDecisionRef
  ) {
    addIssue(
      issues,
      'G6',
      'MONETIZATION_DECISION_DISTINCT',
      'pricingDecisionRef and regionsDecisionRef must reference different decisions',
    );
  }
  for (const [refName, expectedKind] of [
    ['pricingDecisionRef', 'pricing'],
    ['regionsDecisionRef', 'regions'],
  ]) {
    const ref = plan.monetization?.[refName];
    const decision = decisionById.get(ref);
    if (!ref || !decisionIds.has(ref) || !decision) {
      addIssue(issues, 'G6', 'MONETIZATION_DECISION_REF', `${refName} must reference a decision`);
      continue;
    }
    if (decision.gate !== 'G6') {
      addIssue(issues, 'G6', 'MONETIZATION_DECISION_GATE', `${refName} must reference a G6 decision`);
    }
    if (decision.kind !== expectedKind) {
      addIssue(
        issues,
        'G6',
        'MONETIZATION_DECISION_KIND',
        `${refName} must reference a ${expectedKind} decision`,
      );
    }
    if (!['confirmed', 'approved', 'passed', 'verified'].includes(decision.status)) {
      addIssue(
        issues,
        'G6',
        'MONETIZATION_DECISION_STATUS',
        `${refName} decision needs a positive approved status`,
      );
    }
    if (typeof decision.value !== 'string' || !decision.value.trim()) {
      addIssue(
        issues,
        'G6',
        'MONETIZATION_DECISION_VALUE',
        `${refName} decision needs a non-empty value`,
      );
    }
  }
  const productRefs = arrayValue(plan.monetization?.productRefs);
  const monetizationMode = String(plan.monetization?.mode?.value || '').trim().toLowerCase();
  if (monetizationMode !== 'free-no-iap' && !productRefs.length) {
    addIssue(
      issues,
      'G6',
      'PRODUCT_EVIDENCE_REQUIRED',
      'non-free-no-iap releases need evidence for the exact App Store product catalog',
    );
  }
  for (const productRef of productRefs) {
    if (!evidenceIds.has(productRef)) {
      addIssue(
        issues,
        'G6',
        'PRODUCT_EVIDENCE_REF',
        `monetization productRef ${productRef} is missing`,
      );
      continue;
    }
    validateBoundEvidenceRefs({
      refs: [productRef],
      evidenceById,
      issues,
      gate: 'G6',
      label: 'monetization product catalog',
      candidateId,
      allowedTypes: ['iap', 'monetization', 'provider-readback'],
      expectedPurposes: ['iap-catalog', 'iap-catalog-readback'],
    });
  }
  if (monetizationMode !== 'free-no-iap') {
    const alignment = objectValue(plan.monetization?.subscriptionLevelAlignment);
    statusIssue(
      issues,
      'G6',
      alignment,
      'monetization.subscriptionLevelAlignment',
    );
    if (!['confirmed', 'approved', 'passed', 'verified'].includes(alignment.status)) {
      addIssue(
        issues,
        'G6',
        'SUBSCRIPTION_LEVEL_ALIGNMENT_STATUS',
        'subscription level alignment needs a positive provider-reviewed status',
      );
    }
    if (typeof alignment.value !== 'string' || !alignment.value.trim()) {
      addIssue(
        issues,
        'G6',
        'SUBSCRIPTION_LEVEL_ALIGNMENT_VALUE',
        'subscription level alignment must state how equivalent entitlements and upgrade levels were reconciled',
      );
    }
    validateBoundEvidenceRefs({
      refs: alignment.evidenceRefs,
      evidenceById,
      issues,
      gate: 'G6',
      label: 'subscription level alignment',
      candidateId,
      allowedTypes: ['iap', 'monetization', 'provider-readback'],
      expectedPurposes: ['iap-level-readback'],
    });
  }
}

function validateBinaryGate({
  plan,
  issues,
  evidenceById,
  candidateId,
  identity,
  releaseEvidenceIdentity,
}) {
  const binary = plan.binary || {};
  if (binary.status !== 'validated') {
    addIssue(
      issues,
      'G7',
      'BINARY_NOT_VALIDATED',
      `binary status is ${binary.status || 'missing'}`,
    );
  }
  requiredString(binary.artifactRef, issues, 'G7', 'BINARY_ARTIFACT_REF', 'binary.artifactRef');
  if (!SHA256_PATTERN.test(binary.sha256 || '')) {
    addIssue(issues, 'G7', 'BINARY_HASH', 'validated binary needs a SHA-256 digest');
  }
  for (const [field, expected] of [
    ['marketingVersion', plan.release?.marketingVersion],
    ['buildNumber', plan.release?.buildNumber],
    ['bundleId', identity.bundleId],
    ['teamId', identity.teamId],
  ]) {
    if (!binary[field] || binary[field] !== expected) {
      addIssue(issues, 'G7', 'BINARY_IDENTITY', `binary.${field} must match the release`);
    }
  }
  validateBoundEvidenceRefs({
    refs: binary.evidenceRefs,
    evidenceById,
    issues,
    gate: 'G7',
    label: 'validated binary',
    candidateId,
    allowedTypes: ['binary'],
    expectedSha256: binary.sha256,
    requireCheckedAt: true,
    expectedPurposes: ['binary-validation'],
    expectedIdentity: releaseEvidenceIdentity,
    requiredScopes: [
      'binary',
      'signature',
      'provisioning-profile',
      'entitlements',
      'privacy-manifests',
      'symbols',
    ],
  });
}

function validateRuntimeGate({
  plan,
  options,
  issues,
  evidenceById,
  candidateId,
  asOfDate,
  releaseEvidenceIdentity,
  providerEvidenceIdentity,
}) {
  const testFlight = plan.runtime?.testFlight || {};
  if (testFlight.status !== 'distributed') {
    addIssue(
      issues,
      'G8',
      'TESTFLIGHT_NOT_DISTRIBUTED',
      `TestFlight status ${testFlight.status || 'missing'} is not distributed`,
    );
  }
  if (testFlight.buildNumber !== plan.release?.buildNumber) {
    addIssue(
      issues,
      'G8',
      'TESTFLIGHT_BUILD_MISMATCH',
      'TestFlight evidence does not match the release build',
      'stale',
    );
  }
  requiredString(testFlight.buildId, issues, 'G8', 'TESTFLIGHT_BUILD_ID', 'runtime.testFlight.buildId');
  validateBoundEvidenceRefs({
    refs: testFlight.evidenceRefs,
    evidenceById,
    issues,
    gate: 'G8',
    label: 'TestFlight distribution',
    candidateId,
    allowedTypes: ['provider-readback'],
    requireCheckedAt: true,
    currentDate: asOfDate,
    maxAgeDays: 7,
    expectedPurposes: ['testflight-distribution'],
    expectedIdentity: providerEvidenceIdentity,
    requiredScopes: ['testflight'],
  });
  validateDeviceChecks({
    plan,
    projectFacts: options.projectFacts,
    issues,
    evidenceById,
    candidateId,
    releaseEvidenceIdentity,
  });
}

function validateDeviceChecks({
  plan,
  projectFacts,
  issues,
  evidenceById,
  candidateId,
  releaseEvidenceIdentity,
}) {
  const deviceChecks = arrayValue(plan.runtime?.deviceChecks);
  for (const check of deviceChecks) {
    if (check.status === 'passed') continue;
    const state = check.status === 'stale'
      ? 'stale'
      : check.status === 'blocked'
        ? 'blocked'
        : 'awaiting_decision';
    addIssue(
      issues,
      'G8',
      'DEVICE_RUNTIME_STATUS',
      `device check ${check.id || 'unknown'} is ${check.status || 'unknown'}; expected passed`,
      state,
    );
  }
  const passedDeviceChecks = deviceChecks.filter((check) => check.status === 'passed');
  if (!passedDeviceChecks.length) {
    addIssue(
      issues,
      'G8',
      'DEVICE_RUNTIME_MISSING',
      'at least one exact-build real-device check is required',
    );
  }
  const coveredPlatforms = new Set();
  const coveredDeviceClasses = new Set();
  const releasePlatforms = arrayValue(plan.release?.platforms)
    .map((item) => String(item).toLowerCase());
  for (const check of passedDeviceChecks) {
    const checkPlatform = String(check.platform || '').toLowerCase();
    const checkDeviceClass = String(check.deviceClass || '').toLowerCase();
    if (!checkPlatform || !releasePlatforms.includes(checkPlatform)) {
      addIssue(
        issues,
        'G8',
        'DEVICE_RUNTIME_PLATFORM',
        `device check ${check.id || 'unknown'} needs a release platform`,
      );
    } else {
      coveredPlatforms.add(checkPlatform);
    }
    if (!checkDeviceClass) {
      addIssue(
        issues,
        'G8',
        'DEVICE_RUNTIME_CLASS',
        `device check ${check.id || 'unknown'} needs an explicit deviceClass`,
      );
    } else {
      coveredDeviceClasses.add(checkDeviceClass);
    }
    if (check.buildNumber !== plan.release?.buildNumber) {
      addIssue(
        issues,
        'G8',
        'DEVICE_RUNTIME_BUILD_MISMATCH',
        `device check ${check.id || 'unknown'} does not match the release build`,
        'stale',
      );
    }
    validateBoundEvidenceRefs({
      refs: check.evidenceRefs,
      evidenceById,
      issues,
      gate: 'G8',
      label: `device check ${check.id || 'unknown'}`,
      candidateId,
      allowedTypes: ['runtime'],
      expectedPurposes: ['device-runtime'],
      expectedIdentity: {
        ...releaseEvidenceIdentity,
        platform: checkPlatform,
        deviceClass: checkDeviceClass,
      },
      requiredScopes: ['runtime'],
    });
  }
  for (const platform of releasePlatforms) {
    if (!coveredPlatforms.has(platform)) {
      addIssue(
        issues,
        'G8',
        'DEVICE_PLATFORM_COVERAGE',
        `no exact-build device check covers platform ${platform}`,
      );
    }
  }
  const requiredDeviceClasses = requiredRuntimeDeviceClasses(projectFacts);
  if (
    String(projectFacts?.buildSettings?.platform || '').toLowerCase() === 'ios'
    && !requiredDeviceClasses.length
  ) {
    addIssue(
      issues,
      'G8',
      'DEVICE_CLASS_POLICY_UNCONFIRMED',
      'TARGETED_DEVICE_FAMILY must resolve to supported iPhone/iPad tokens before device coverage can pass',
    );
  }
  for (const deviceClass of requiredDeviceClasses) {
    if (!coveredDeviceClasses.has(deviceClass)) {
      addIssue(
        issues,
        'G8',
        'DEVICE_CLASS_COVERAGE',
        `no exact-build device check covers required ${deviceClass} family`,
      );
    }
  }
}
