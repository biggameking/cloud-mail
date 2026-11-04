import assert from 'node:assert/strict';

export async function testFailClosedContracts({
  repo,
  plan,
  auditAppleLaunchPlan,
  auditAppleLaunchPlanCore,
  buildLaunchArtifacts,
  scanAppleProjectFacts,
  fixtureControlPlane,
}) {
  async function expectIssue(code, mutate, stage = 'live') {
    const candidate = structuredClone(plan);
    mutate(candidate);
    const audit = await auditAppleLaunchPlan(candidate, {
      repo,
      stage,
      today: '2026-07-25',
    });
    assert.equal(
      audit.issues.some((issue) => issue.code === code),
      true,
      `${code} was not reported:\n${JSON.stringify(audit.issues, null, 2)}`,
    );
    return audit;
  }

  function configureInformationNeededEvidence(candidate) {
    const information = candidate.review.informationPackage;
    candidate.review.priorInformationNeeded = true;
    information.screenRecordingEvidenceRefs = ['app-review-recording'];
    information.screenRecordingDeliveryEvidenceRefs = ['app-review-recording-delivery'];
    information.recordingRequiredFlows = [
      'cold-launch',
      'core-features',
      'in-app-purchase',
      'subscription-information',
    ];
    information.requiredDeviceFamilies = ['iphone', 'ipad'];
    information.testedDevices = [{
      deviceFamily: 'iphone',
      model: 'Fixture iPhone',
      osVersion: '26.6',
      buildNumber: candidate.release.buildNumber,
      physical: true,
      coverage: 'Cold launch, core features, purchases, and subscription information',
    }, {
      deviceFamily: 'ipad',
      model: 'Fixture iPad',
      osVersion: '26.6',
      buildNumber: candidate.release.buildNumber,
      physical: true,
      coverage: 'Core features and adaptive layout',
    }];
    information.latestStableOSConfirmed = true;
    information.productSummary = 'A creator tool for people who need editable pixel work instead of a one-shot filter.';
    information.setupAndAccess = 'No account or sample file is required; launch and follow the core creation path.';
    information.externalServices = 'StoreKit provides purchases; no other service is required for the core path.';
    information.regionalDifferences = 'The same features and content are available in every selected region.';
    information.regulatedOrProtectedMaterial = 'Not applicable; the app is not regulated and uses no protected service.';
    information.purchaseDetails = 'Open Settings, choose a plan, review its period and price, then use Restore Purchases if needed.';
    candidate.evidence.push({
      id: 'app-review-recording',
      type: 'runtime',
      purpose: 'app-review-screen-recording',
      status: 'passed',
      label: 'Physical-device App Review recording',
      reference: 'secure-artifact:fixture-app-review-recording',
      candidateId: candidate.release.candidateId,
      checkedAt: '2026-07-25',
      capturedAt: '2026-07-25T10:00:00Z',
      marketingVersion: candidate.release.marketingVersion,
      buildNumber: candidate.release.buildNumber,
      bundleId: candidate.release.identity.bundleId,
      deviceFamily: 'iphone',
      model: 'Fixture iPhone',
      osVersion: '26.6',
      physical: true,
      latestStableOS: true,
      startedFromAppLaunch: true,
      coveredFlows: [...information.recordingRequiredFlows],
      durationSeconds: 180,
      resolution: '1179x2556',
      sha256: 'b'.repeat(64),
      scope: ['review'],
    });
    candidate.evidence.push({
      id: 'app-review-recording-delivery',
      type: 'provider-readback',
      purpose: 'app-review-screen-recording-delivery',
      status: 'verified',
      label: 'App Review recording delivery readback',
      reference: 'fixture-app-review-recording-delivery',
      sourceEvidenceRef: 'app-review-recording',
      deliveryChannel: 'app-review-attachment',
      deliveryState: 'available',
      reviewerReferenceVerified: true,
      candidateId: candidate.release.candidateId,
      checkedAt: '2026-07-25',
      validUntil: '2026-07-26',
      marketingVersion: candidate.release.marketingVersion,
      buildNumber: candidate.release.buildNumber,
      bundleId: candidate.release.identity.bundleId,
      appStoreConnectAppId: candidate.release.identity.appStoreConnectAppId,
      sha256: 'b'.repeat(64),
      scope: ['review'],
    });
  }

  const completeInformationNeeded = structuredClone(plan);
  configureInformationNeededEvidence(completeInformationNeeded);
  const completeInformationNeededAudit = await auditAppleLaunchPlan(completeInformationNeeded, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
  });
  assert.equal(
    completeInformationNeededAudit.issues.some((issue) => issue.code.startsWith('REVIEW_RECORDING_')),
    false,
    JSON.stringify(completeInformationNeededAudit.issues, null, 2),
  );

  const contracts = [
    ['PRODUCT_CLAIMS_MISSING', (candidate) => { candidate.product.claims = []; }, 'materials'],
    ['RELEASE_LOCALES_MISSING', (candidate) => { candidate.release.locales = []; }, 'materials'],
    ['LOCALIZATIONS_MISSING', (candidate) => { candidate.listing.localizations = []; }, 'materials'],
    ['SCREENSHOT_REQUIREMENTS_MISSING', (candidate) => {
      candidate.policySnapshot.requiredScreenshotSets = [];
    }, 'materials'],
    ['SCREENSHOT_MATRIX_MISSING', (candidate) => {
      candidate.screenshots.deviceSets = [];
    }, 'materials'],
    ['SCREENSHOT_RELEASE_LOCALE_POLICY_MISSING', (candidate) => {
      candidate.screenshots.coveragePolicy = {
        requireEveryReleaseLocale: true,
        requiredDeviceClasses: ['iphone-fixture', 'ipad-fixture'],
      };
    }, 'materials'],
    ['SCREENSHOT_DIMENSION_POLICY_MISSING', (candidate) => {
      candidate.policySnapshot.requiredScreenshotSets[0].allowedDimensions = [];
    }, 'materials'],
    ['SCREENSHOT_DIMENSION_POLICY_INVALID', (candidate) => {
      candidate.policySnapshot.requiredScreenshotSets[0].allowedDimensions = ['1x1'];
    }, 'materials'],
    ['SCREENSHOT_DIMENSION_SOURCE', (candidate) => {
      candidate.policySnapshot.requiredScreenshotSets[0].sourceId = 'missing-source';
    }, 'materials'],
    ['SCREENSHOT_DIMENSION_SOURCE', (candidate) => {
      candidate.policySnapshot.requiredScreenshotSets[0].sourceId = 'fields';
    }, 'materials'],
    ['FIELD_LIMITS_MISSING', (candidate) => {
      candidate.policySnapshot.fieldLimits.name = {};
    }, 'materials'],
    ['CAPABILITY_INVENTORY_MISSING', (candidate) => {
      candidate.release.capabilities = [];
    }, 'materials'],
    ['BOUND_EVIDENCE_REQUIRED', (candidate) => {
      candidate.release.capabilities[0].evidenceRefs = [];
    }, 'materials'],
    ['BOUND_EVIDENCE_TYPE', (candidate) => {
      candidate.evidence.find((item) => item.id === 'privacy-manifest').type = 'code';
    }, 'materials'],
    ['BOUND_EVIDENCE_REQUIRED', (candidate) => {
      candidate.compliance.privacyAnswers.evidenceRefs = [];
    }, 'materials'],
    ['PRODUCT_EVIDENCE_REQUIRED', (candidate) => {
      candidate.monetization.mode.value = 'free';
      candidate.monetization.productRefs = [];
    }, 'materials'],
    ['SUBSCRIPTION_LEVEL_ALIGNMENT_STATUS', (candidate) => {
      candidate.monetization.subscriptionLevelAlignment.status = 'pending';
    }, 'materials'],
    ['SUBSCRIPTION_LEVEL_ALIGNMENT_VALUE', (candidate) => {
      candidate.monetization.subscriptionLevelAlignment.value = '';
    }, 'materials'],
    ['DECISION_VALUE_REQUIRED', (candidate) => { candidate.listing.copyright.value = ''; }, 'materials'],
    ['DECISION_VALUE_STATUS', (candidate) => {
      candidate.listing.copyright.status = 'not_applicable';
    }, 'materials'],
    ['DECISION_VALUE_REQUIRED', (candidate) => { candidate.monetization.mode.value = ''; }, 'materials'],
    ['MONETIZATION_DECISION_DISTINCT', (candidate) => {
      candidate.monetization.regionsDecisionRef = candidate.monetization.pricingDecisionRef;
    }, 'materials'],
    ['MONETIZATION_DECISION_KIND', (candidate) => {
      candidate.monetization.pricingDecisionRef = 'positioning';
    }, 'materials'],
    ['MONETIZATION_DECISION_VALUE', (candidate) => {
      candidate.decisions.find((item) => item.id === 'pricing').value = {};
    }, 'materials'],
    ['DECISION_VALUE_REQUIRED', (candidate) => { candidate.review.contact.value = ''; }, 'submission'],
    ['DEMO_CREDENTIAL_REF', (candidate) => {
      candidate.review.signInRequired = true;
      candidate.review.demoCredentialRef = '';
    }, 'submission'],
    ['REVIEW_PATH_STEP_REQUIRED', (candidate) => { candidate.review.reviewPath = ['']; }, 'submission'],
    ['REVIEW_NOTES_PLACEHOLDER', (candidate) => {
      candidate.review.notes = 'Tested on [EXACT_IPHONE_MODEL].';
    }, 'submission'],
    ['REVIEW_PATH_PLACEHOLDER', (candidate) => {
      candidate.review.reviewPath = ['Open {{REVIEW_PATH}}'];
    }, 'submission'],
    ['REVIEW_OFFLINE_BEHAVIOR_REQUIRED', (candidate) => {
      candidate.review.offlineICloudPaywallBehavior = '';
    }, 'submission'],
    ['REVIEW_OFFLINE_BEHAVIOR_PLACEHOLDER', (candidate) => {
      candidate.review.offlineICloudPaywallBehavior = 'TBD';
    }, 'submission'],
    ['REVIEW_CONTACT_PLACEHOLDER', (candidate) => {
      candidate.review.contact.value = 'REPLACE ME';
    }, 'submission'],
    ['BOUND_EVIDENCE_REQUIRED', (candidate) => {
      candidate.review.newAppSubmission = true;
    }, 'submission'],
    ['REVIEW_RECORDING_REQUIRED_FLOWS', (candidate) => {
      candidate.review.newAppSubmission = true;
      candidate.review.informationPackage.recordingRequiredFlows = [];
    }, 'submission'],
    ['REVIEW_RECORDING_DELIVERY_REQUIRED', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.review.informationPackage.screenRecordingDeliveryEvidenceRefs = [];
    }, 'submission'],
    ['REVIEW_RECORDING_DELIVERY_SOURCE', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording-delivery').sourceEvidenceRef = 'runtime-proof';
    }, 'submission'],
    ['REVIEW_RECORDING_DELIVERY_STATE', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording-delivery').deliveryState = 'processing';
    }, 'submission'],
    ['REVIEW_RECORDING_DELIVERY_REFERENCE', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording-delivery').reviewerReferenceVerified = false;
    }, 'submission'],
    ['REVIEW_RECORDING_DELIVERY_HASH', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording-delivery').sha256 = 'c'.repeat(64);
    }, 'submission'],
    ['REVIEW_RECORDING_BASELINE_FLOW', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.review.informationPackage.recordingRequiredFlows = ['cold-launch', 'in-app-purchase', 'subscription-information'];
    }, 'submission'],
    ['REVIEW_RECORDING_IAP_FLOW', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.review.informationPackage.recordingRequiredFlows = ['cold-launch', 'core-features'];
    }, 'submission'],
    ['REVIEW_RECORDING_PHYSICAL', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording').physical = false;
    }, 'submission'],
    ['REVIEW_RECORDING_START', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording').startedFromAppLaunch = false;
    }, 'submission'],
    ['REVIEW_RECORDING_LATEST_OS', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording').latestStableOS = false;
    }, 'submission'],
    ['REVIEW_RECORDING_CAPTURE_DATE', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording').capturedAt = '';
    }, 'submission'],
    ['REVIEW_RECORDING_HASH', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording').sha256 = 'not-a-hash';
    }, 'submission'],
    ['REVIEW_RECORDING_DURATION', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording').durationSeconds = 0;
    }, 'submission'],
    ['REVIEW_RECORDING_RESOLUTION', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording').resolution = 'portrait';
    }, 'submission'],
    ['REVIEW_RECORDING_COVERAGE', (candidate) => {
      configureInformationNeededEvidence(candidate);
      candidate.evidence.find((item) => item.id === 'app-review-recording').coveredFlows = ['cold-launch'];
    }, 'submission'],
    ['REVIEW_REQUIRED_DEVICE_FAMILIES', (candidate) => {
      candidate.review.newAppSubmission = true;
      candidate.review.informationPackage.requiredDeviceFamilies = [];
    }, 'submission'],
    ['REVIEW_REQUIRED_DEVICE_FAMILY_MISSING', (candidate) => {
      candidate.review.newAppSubmission = true;
      candidate.review.informationPackage.requiredDeviceFamilies = ['iphone', 'ipad'];
      candidate.review.informationPackage.testedDevices = [{
        deviceFamily: 'iphone',
        model: 'Fixture iPhone',
        osVersion: '26.6',
        buildNumber: candidate.release.buildNumber,
        physical: true,
        coverage: 'Core review path',
      }];
    }, 'submission'],
    ['REVIEW_TEST_DEVICE_PLACEHOLDER', (candidate) => {
      candidate.review.newAppSubmission = true;
      candidate.review.informationPackage.testedDevices = [{
        deviceFamily: 'iphone',
        model: '[EXACT_IPHONE_MODEL]',
        osVersion: '26.6',
        buildNumber: candidate.release.buildNumber,
        physical: true,
        coverage: 'Core review path',
      }];
    }, 'submission'],
    ['REVIEW_INFORMATION_PLACEHOLDER', (candidate) => {
      candidate.review.priorInformationNeeded = true;
      candidate.review.informationPackage.productSummary = 'TODO';
    }, 'submission'],
    ['REVIEW_LATEST_OS_REQUIRED', (candidate) => {
      candidate.review.priorInformationNeeded = true;
    }, 'submission'],
    ['BOUND_EVIDENCE_STATUS', (candidate) => {
      candidate.evidence.find((item) => item.id === 'project-source').status = 'not_applicable';
    }, 'materials'],
    ['BOUND_EVIDENCE_STATUS', (candidate) => {
      candidate.evidence.find((item) => item.id === 'binary-proof').status = 'not_applicable';
    }, 'candidate'],
    ['BOUND_EVIDENCE_PURPOSE', (candidate) => {
      candidate.evidence.find((item) => item.id === 'testflight-readback').purpose = 'submission-readback';
    }, 'candidate'],
    ['BOUND_EVIDENCE_FUTURE', (candidate) => {
      const evidence = candidate.evidence.find((item) => item.id === 'submission-readback');
      evidence.checkedAt = '2026-07-26';
      evidence.validUntil = '2026-07-27';
    }, 'submission'],
    ['BOUND_EVIDENCE_EXPIRED', (candidate) => {
      const evidence = candidate.evidence.find((item) => item.id === 'submission-readback');
      evidence.checkedAt = '2026-07-23';
      evidence.validUntil = '2026-07-24';
    }, 'submission'],
    ['BOUND_EVIDENCE_SCOPE', (candidate) => {
      candidate.evidence.find((item) => item.id === 'submission-readback').scope = ['metadata'];
    }, 'submission'],
    ['BOUND_EVIDENCE_IDENTITY', (candidate) => {
      candidate.evidence.find((item) => item.id === 'storefront-readback').buildNumber = '2';
    }, 'live'],
    ['TEMPLATE_IDENTITY_MISMATCH', (candidate) => {
      candidate.controlPlane.template.id = 'different/validator-owner';
    }, 'intake'],
    ['DEVICE_CLASS_COVERAGE', (candidate) => {
      candidate.runtime.deviceChecks = candidate.runtime.deviceChecks
        .filter((item) => item.deviceClass !== 'ipad');
    }, 'candidate'],
    ['DEVICE_RUNTIME_STATUS', (candidate) => {
      candidate.runtime.deviceChecks.push({
        ...structuredClone(candidate.runtime.deviceChecks[0]),
        id: 'declared-blocked-device-check',
        status: 'blocked',
      });
    }, 'candidate'],
    ['DUPLICATE_APPROVAL_TYPE', (candidate) => {
      candidate.approvals.push({
        ...structuredClone(candidate.approvals.find((item) => item.type === 'submission')),
        status: 'rejected',
      });
    }, 'submission'],
    ['RELEASE_APPROVAL', (candidate) => {
      candidate.approvals = candidate.approvals.filter((item) => item.type !== 'release');
    }, 'live'],
  ];
  for (const [code, mutate, stage] of contracts) await expectIssue(code, mutate, stage);

  const explicitFree = structuredClone(plan);
  explicitFree.monetization.mode.value = 'free-no-iap';
  explicitFree.monetization.productRefs = [];
  const explicitFreeAudit = await auditAppleLaunchPlan(explicitFree, {
    repo,
    stage: 'materials',
    today: '2026-07-25',
  });
  assert.equal(
    explicitFreeAudit.issues.some((issue) => issue.code === 'PRODUCT_EVIDENCE_REQUIRED'),
    false,
  );

  const current = await auditAppleLaunchPlan(plan, { repo, stage: 'live', today: '2026-07-25' });
  const aggregateProbe = structuredClone(current);
  aggregateProbe.gates = aggregateProbe.gates.map((gate) => {
    if (gate.id === 'G0') return { ...gate, status: 'blocked', issueCount: 1 };
    if (gate.id === 'G9') return { ...gate, status: 'passed', issueCount: 0 };
    return gate;
  });
  const submission = JSON.parse(
    buildLaunchArtifacts(plan, aggregateProbe).get('submission-dry-run.json'),
  );
  assert.equal(submission.status, 'not_ready');
  assert.equal(submission.blockingGates.includes('G0'), true);

  const postReleaseReadback = structuredClone(plan);
  postReleaseReadback.liveStorefront.status = 'processing';
  postReleaseReadback.evidence.find((item) => item.id === 'storefront-readback').notes = 'post-action readback changed';
  const postReleaseAudit = await auditAppleLaunchPlan(postReleaseReadback, {
    repo,
    stage: 'live',
    today: '2026-07-25',
  });
  assert.equal(postReleaseAudit.releaseActionFingerprint, current.releaseActionFingerprint);

  const projectFacts = await scanAppleProjectFacts(repo, {
    target: plan.release.source.target,
    configuration: plan.release.source.configuration,
  });
  const missingControl = await auditAppleLaunchPlanCore(plan, {
    repo,
    stage: 'intake',
    today: '2026-07-25',
    projectFacts,
  });
  assert.equal(
    missingControl.issues.some((issue) => issue.code === 'CONTROL_PLANE_UNVERIFIED'),
    true,
  );
  const missingFacts = await auditAppleLaunchPlanCore(plan, {
    repo,
    stage: 'intake',
    today: '2026-07-25',
    controlPlane: fixtureControlPlane,
  });
  assert.equal(
    missingFacts.issues.some((issue) => issue.code === 'PROJECT_FACTS_REQUIRED'),
    true,
  );
}
