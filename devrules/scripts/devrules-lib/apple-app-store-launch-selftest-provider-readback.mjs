import assert from 'node:assert/strict';

export function configureGateFixture(plan) {
  plan.review = {
    notes: 'No account is required. Open the app and create one pixel.',
    reviewPath: ['Open the app', 'Create one pixel'],
    hardware: [],
    offlineICloudPaywallBehavior: 'No cloud or paywall in this fixture.',
    newAppSubmission: false,
    priorInformationNeeded: false,
    informationPackage: {
      screenRecordingEvidenceRefs: [],
      screenRecordingDeliveryEvidenceRefs: [],
      recordingRequiredFlows: [],
      requiredDeviceFamilies: [],
      testedDevices: [],
      latestStableOSConfirmed: false,
      productSummary: '',
      setupAndAccess: '',
      externalServices: '',
      regionalDifferences: '',
      regulatedOrProtectedMaterial: '',
      purchaseDetails: '',
    },
    signInRequired: false,
    demoCredentialRef: '',
    contact: confirmed('Fixture release contact', ['project-source']),
    contactRef: 'project-registry:review-contact',
  };
  plan.compliance = {
    privacyManifestRef: 'privacy-manifest',
    privacyAnswers: confirmed('No collection', ['privacy-assessment']),
    tracking: confirmed('No tracking', ['tracking-assessment']),
    encryption: confirmed('No non-exempt encryption', ['encryption-assessment']),
    contentRights: confirmed('Fixture-owned', ['rights-audit']),
    ageRating: confirmed('Questionnaire fixture', ['age-rating-assessment']),
    regionalAvailability: confirmed('Fixture region', ['regions-assessment']),
    legalPublication: confirmed('Published legal routes match source', ['legal-publication-readback']),
    legalNativeReview: confirmed('All legal locales reviewed', ['legal-native-review']),
    regionalComplianceRef: 'regional-compliance-matrix',
  };
  plan.monetization = {
    mode: confirmed('StoreKit-only', ['project-source']),
    productRefs: ['iap-products'],
    pricingDecisionRef: 'pricing',
    regionsDecisionRef: 'regions',
    subscriptionLevelAlignment: confirmed(
      'Equivalent subscription entitlements use one provider level',
      ['iap-level-readback'],
    ),
  };
  plan.binary = {
    status: 'validated',
    artifactRef: 'secure-artifact:fixture',
    sha256: 'a'.repeat(64),
    marketingVersion: '1.0.0',
    buildNumber: '1',
    bundleId: 'com.example.pixel-fixture',
    teamId: 'TEAMFIXTURE',
    evidenceRefs: ['binary-proof'],
  };
  plan.runtime = {
    testFlight: {
      status: 'distributed',
      buildNumber: '1',
      buildId: 'fixture-build-id',
      evidenceRefs: ['testflight-readback'],
    },
    deviceChecks: [{
      id: 'iphone-runtime',
      status: 'passed',
      platform: 'ios',
      deviceClass: 'iphone',
      buildNumber: '1',
      evidenceRefs: ['runtime-proof'],
    }, {
      id: 'ipad-runtime',
      status: 'passed',
      platform: 'ios',
      deviceClass: 'ipad',
      buildNumber: '1',
      evidenceRefs: ['runtime-ipad-proof'],
    }],
  };
  plan.submission = { status: 'ready', readbackRefs: ['submission-readback'] };
  plan.liveStorefront = { status: 'live', readbackRefs: ['storefront-readback'] };
}

export function providerReadbackEvidence(plan) {
  const identity = plan.release.identity;
  const shared = {
    type: 'provider-readback',
    status: 'verified',
    candidateId: plan.release.candidateId,
    checkedAt: '2026-07-25',
    validUntil: '2026-07-26',
    marketingVersion: plan.release.marketingVersion,
    buildNumber: plan.release.buildNumber,
    bundleId: identity.bundleId,
    teamId: identity.teamId,
    appStoreConnectAppId: identity.appStoreConnectAppId,
  };
  return [{
    ...shared,
    id: 'copyright-readback',
    purpose: 'copyright-readback',
    label: 'Copyright readback',
    reference: 'fixture-copyright-readback',
    scope: ['copyright'],
  }, {
    ...shared,
    id: 'review-contact-readback',
    purpose: 'review-contact-readback',
    label: 'Review contact readback',
    reference: 'fixture-review-contact-readback',
    scope: ['review-contact'],
  }];
}

export async function testProviderBackedPrivateMetadata({
  repo,
  plan,
  auditAppleLaunchPlan,
}) {
  const redactedCopyright = structuredClone(plan);
  redactedCopyright.listing.copyright = {
    status: 'confirmed',
    value: '',
    valueRedacted: true,
    evidenceRefs: ['copyright-readback'],
  };
  const redactedCopyrightAudit = await auditAppleLaunchPlan(redactedCopyright, {
    repo,
    stage: 'materials',
    today: '2026-07-25',
  });
  assertNoDecisionEvidenceIssues(redactedCopyrightAudit, 'G3');

  const redactedContact = structuredClone(plan);
  redactedContact.review.contact = {
    status: 'confirmed',
    value: '',
    valueRedacted: true,
    evidenceRefs: ['review-contact-readback'],
  };
  const redactedContactAudit = await auditAppleLaunchPlan(redactedContact, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
  });
  assertNoDecisionEvidenceIssues(redactedContactAudit, 'G9');

  for (const [code, mutate] of [
    ['BOUND_EVIDENCE_REQUIRED', (candidate) => { candidate.listing.copyright.evidenceRefs = []; }],
    ['BOUND_EVIDENCE_PURPOSE', (candidate) => {
      candidate.evidence.find((item) => item.id === 'copyright-readback').purpose = 'review-contact-readback';
    }],
    ['BOUND_EVIDENCE_TYPE', (candidate) => {
      candidate.evidence.find((item) => item.id === 'copyright-readback').type = 'metadata';
    }],
    ['BOUND_EVIDENCE_SCOPE', (candidate) => {
      candidate.evidence.find((item) => item.id === 'copyright-readback').scope = [];
    }],
    ['BOUND_EVIDENCE_CANDIDATE', (candidate) => {
      candidate.evidence.find((item) => item.id === 'copyright-readback').candidateId = 'other-candidate';
    }],
    ['BOUND_EVIDENCE_EXPIRED', (candidate) => {
      const evidence = candidate.evidence.find((item) => item.id === 'copyright-readback');
      evidence.checkedAt = '2026-07-23';
      evidence.validUntil = '2026-07-24';
    }],
    ['BOUND_EVIDENCE_FUTURE', (candidate) => {
      const evidence = candidate.evidence.find((item) => item.id === 'copyright-readback');
      evidence.checkedAt = '2026-07-26';
      evidence.validUntil = '2026-07-27';
    }],
  ]) {
    const candidate = structuredClone(redactedCopyright);
    mutate(candidate);
    const audit = await auditAppleLaunchPlan(candidate, {
      repo,
      stage: 'materials',
      today: '2026-07-25',
    });
    assert.equal(
      audit.issues.some((issue) => issue.code === code),
      true,
      `${code} was not reported:\n${JSON.stringify(audit.issues, null, 2)}`,
    );
  }

  const signInWithCredential = structuredClone(plan);
  signInWithCredential.review.signInRequired = true;
  signInWithCredential.review.demoCredentialRef = 'secure-artifact:fixture-review-login';
  const signInWithCredentialAudit = await auditAppleLaunchPlan(signInWithCredential, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
  });
  assert.equal(
    signInWithCredentialAudit.issues.some((issue) => issue.code === 'DEMO_CREDENTIAL_REF'),
    false,
    JSON.stringify(signInWithCredentialAudit.issues, null, 2),
  );
}

export async function testNestedProjectDiscovery({
  repo,
  scanAppleProjectFacts,
}) {
  const facts = await scanAppleProjectFacts(repo, {
    target: 'PixelFixture',
    configuration: 'Release',
  });
  assert.equal(facts.discovery.adapter, 'xcodegen-project-yml-v1');
  assert.equal(facts.discovery.confidence, 'high');
  assert.equal(facts.discovery.source, 'ios/PixelFixture/project.yml');
  assert.deepEqual(facts.discovery.sourceCandidates, [
    'ios/OtherFixture/project.yml',
    'ios/PixelFixture/project.yml',
  ]);
  assert.deepEqual(facts.discovery.targetCandidates, ['ios/PixelFixture/project.yml']);

  const inventoryLimitedFacts = await scanAppleProjectFacts(repo, {
    target: 'PixelFixture',
    configuration: 'Release',
    fileLimit: 1,
  });
  assert.equal(inventoryLimitedFacts.discovery.inventoryTruncated, true);
  assert.equal(inventoryLimitedFacts.discovery.truncated, false);
  assert.equal(inventoryLimitedFacts.discovery.adapter, 'xcodegen-project-yml-v1');
  assert.equal(inventoryLimitedFacts.discovery.confidence, 'high');
  assert.equal(inventoryLimitedFacts.discovery.source, 'ios/PixelFixture/project.yml');
  assert.deepEqual(inventoryLimitedFacts.discovery.sourceCandidates, [
    'ios/OtherFixture/project.yml',
    'ios/PixelFixture/project.yml',
  ]);
}

function assertNoDecisionEvidenceIssues(audit, gate) {
  assert.equal(
    audit.issues.some((issue) => [
      'DECISION_VALUE_REQUIRED',
      'BOUND_EVIDENCE_REQUIRED',
      'BOUND_EVIDENCE_PURPOSE',
      'BOUND_EVIDENCE_SCOPE',
    ].includes(issue.code) && issue.gate === gate),
    false,
    JSON.stringify(audit.issues, null, 2),
  );
}

function confirmed(value, evidenceRefs = []) {
  return { status: 'confirmed', value, evidenceRefs };
}
