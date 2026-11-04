import { validateBoundEvidenceRefs } from './apple-app-store-launch-evidence.mjs';
import {
  addIssue,
  arrayValue,
  requiredString,
  SHA256_PATTERN,
  validateNoUnresolvedPlaceholders,
} from './apple-app-store-launch-validation.mjs';

export function validateReviewScreenRecordingContract({
  plan,
  information,
  evidenceById,
  issues,
}) {
  const requiredFlows = arrayValue(information.recordingRequiredFlows);
  if (!requiredFlows.length) {
    addIssue(
      issues,
      'G9',
      'REVIEW_RECORDING_REQUIRED_FLOWS',
      'review information must declare the exact flows the physical-device recording needs to cover',
    );
  }
  for (const [index, flow] of requiredFlows.entries()) {
    requiredString(
      flow,
      issues,
      'G9',
      'REVIEW_RECORDING_FLOW_REQUIRED',
      `review.informationPackage.recordingRequiredFlows[${index}]`,
    );
    validateNoUnresolvedPlaceholders(
      flow,
      issues,
      'G9',
      'REVIEW_RECORDING_FLOW_PLACEHOLDER',
      `review.informationPackage.recordingRequiredFlows[${index}]`,
    );
  }
  for (const baselineFlow of ['cold-launch', 'core-features']) {
    if (!requiredFlows.includes(baselineFlow)) {
      addIssue(
        issues,
        'G9',
        'REVIEW_RECORDING_BASELINE_FLOW',
        `physical-device recording requirements must include ${baselineFlow}`,
      );
    }
  }
  if (arrayValue(plan.monetization?.productRefs).length) {
    for (const paidFlow of ['in-app-purchase', 'subscription-information']) {
      if (!requiredFlows.includes(paidFlow)) {
        addIssue(
          issues,
          'G9',
          'REVIEW_RECORDING_IAP_FLOW',
          `a release with paid products must include ${paidFlow} in the physical-device recording requirements`,
        );
      }
    }
  }

  const refs = arrayValue(information.screenRecordingEvidenceRefs);
  for (const ref of refs) {
    const item = evidenceById.get(ref);
    if (!item) continue;
    const label = `physical-device recording evidence ${ref}`;
    if (item.physical !== true) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_PHYSICAL', `${label} is not confirmed as a physical device recording`);
    }
    if (!['iphone', 'ipad'].includes(item.deviceFamily)) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_DEVICE_FAMILY', `${label} must identify an iphone or ipad device family`);
    }
    for (const [field, code] of [
      ['model', 'REVIEW_RECORDING_DEVICE_MODEL'],
      ['osVersion', 'REVIEW_RECORDING_OS_VERSION'],
      ['resolution', 'REVIEW_RECORDING_RESOLUTION'],
    ]) {
      requiredString(item[field], issues, 'G9', code, `${label}.${field}`);
      validateNoUnresolvedPlaceholders(
        item[field],
        issues,
        'G9',
        'REVIEW_RECORDING_FIELD_PLACEHOLDER',
        `${label}.${field}`,
      );
    }
    if (item.startedFromAppLaunch !== true) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_START', `${label} must begin with launching the app`);
    }
    if (item.latestStableOS !== true) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_LATEST_OS', `${label} is not bound to the latest stable OS at capture time`);
    }
    if (!Number.isFinite(Date.parse(item.capturedAt || ''))) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_CAPTURE_DATE', `${label} needs a valid capturedAt date`);
    }
    if (!SHA256_PATTERN.test(item.sha256 || '')) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_HASH', `${label} needs the SHA-256 of the retained original recording`);
    }
    if (!Number.isFinite(item.durationSeconds) || item.durationSeconds <= 0) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_DURATION', `${label} needs a positive durationSeconds value`);
    }
    if (!/^\d+x\d+$/.test(item.resolution || '')) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_RESOLUTION', `${label}.resolution must use WIDTHxHEIGHT pixels`);
    }
    const coveredFlows = arrayValue(item.coveredFlows);
    if (!coveredFlows.length) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_COVERAGE_REQUIRED', `${label} needs explicit coveredFlows`);
    }
    for (const requiredFlow of requiredFlows) {
      if (!coveredFlows.includes(requiredFlow)) {
        addIssue(
          issues,
          'G9',
          'REVIEW_RECORDING_COVERAGE',
          `${label} does not cover required flow ${requiredFlow}`,
        );
      }
    }
  }
}

export function validateReviewScreenRecordingDeliveryContract({
  information,
  evidenceById,
  issues,
  candidateId,
  providerEvidenceIdentity,
  asOfDate,
}) {
  const recordingRefs = arrayValue(information.screenRecordingEvidenceRefs);
  const deliveryRefs = arrayValue(information.screenRecordingDeliveryEvidenceRefs);
  if (!deliveryRefs.length) {
    addIssue(
      issues,
      'G9',
      'REVIEW_RECORDING_DELIVERY_REQUIRED',
      'the physical-device recording needs current delivery/readback evidence for this App Review package',
    );
  }
  validateBoundEvidenceRefs({
    refs: deliveryRefs,
    evidenceById,
    issues,
    gate: 'G9',
    label: 'App Review screen-recording delivery/readback',
    candidateId,
    allowedTypes: ['provider-readback'],
    requireCheckedAt: true,
    expectedPurposes: ['app-review-screen-recording-delivery'],
    expectedIdentity: {
      marketingVersion: providerEvidenceIdentity.marketingVersion,
      buildNumber: providerEvidenceIdentity.buildNumber,
      bundleId: providerEvidenceIdentity.bundleId,
      appStoreConnectAppId: providerEvidenceIdentity.appStoreConnectAppId,
    },
    requiredScopes: ['review'],
    currentDate: asOfDate,
    maxAgeDays: 1,
  });
  for (const ref of deliveryRefs) {
    const item = evidenceById.get(ref);
    if (!item) continue;
    const label = `recording delivery evidence ${ref}`;
    if (!recordingRefs.includes(item.sourceEvidenceRef)) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_DELIVERY_SOURCE', `${label} is not linked to the declared original recording evidence`);
    }
    if (!['app-review-attachment', 'review-notes-url'].includes(item.deliveryChannel)) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_DELIVERY_CHANNEL', `${label} needs an approved App Review attachment or Review Notes URL channel`);
    }
    if (item.deliveryState !== 'available') {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_DELIVERY_STATE', `${label} is ${item.deliveryState || 'missing'} instead of available`);
    }
    if (item.reviewerReferenceVerified !== true) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_DELIVERY_REFERENCE', `${label} does not prove the reviewer-facing package identifies the recording`);
    }
    const source = evidenceById.get(item.sourceEvidenceRef);
    if (!source?.sha256 || item.sha256 !== source.sha256) {
      addIssue(issues, 'G9', 'REVIEW_RECORDING_DELIVERY_HASH', `${label} does not match the retained original recording SHA-256`);
    }
  }
}
