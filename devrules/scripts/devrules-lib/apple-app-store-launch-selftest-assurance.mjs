import assert from 'node:assert/strict';
import { submissionClosureWorkItems } from './apple-app-store-launch-submission-closure.mjs';

export async function testLaunchAssuranceStageBoundaries({
  plan,
  repo,
  auditAppleLaunchPlan,
  buildLaunchArtifacts,
}) {
  const authorityBoundaryFixture = {
    release: { candidateId: plan.release.candidateId },
    stage: { stage: 'submission' },
    issues: [
      {
        gate: 'G6',
        code: 'PRICING_DECISION_REQUIRED',
        state: 'awaiting_decision',
        location: '',
      },
      {
        gate: 'G9',
        code: 'SUBMIT_REVIEW_REQUIRED',
        state: 'blocked',
        location: '',
      },
    ],
    gates: [],
  };
  const authorityBoundaryItems = submissionClosureWorkItems(authorityBoundaryFixture);
  const decisionItem = authorityBoundaryItems.find(
    (item) => item.code === 'PRICING_DECISION_REQUIRED',
  );
  assert.equal(decisionItem.action.canAutoRun, false);
  assert.equal(decisionItem.action.canAutoContinue, false);
  assert.equal(decisionItem.action.executionMode, 'authority-handoff');
  assert.equal(decisionItem.action.authorityBoundary.kind, 'human-decision');
  assert.equal(Object.hasOwn(decisionItem.action, 'command'), false);
  const providerWriteItem = authorityBoundaryItems.find(
    (item) => item.code === 'SUBMIT_REVIEW_REQUIRED',
  );
  assert.equal(providerWriteItem.action.canAutoRun, false);
  assert.equal(providerWriteItem.action.canAutoContinue, false);
  assert.equal(providerWriteItem.action.executionMode, 'authority-handoff');
  assert.equal(providerWriteItem.action.authorityBoundary.kind, 'provider-write');
  assert.equal(providerWriteItem.action.authorityBoundary.externalMutationAllowed, false);

  const missingAssurance = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
    assurance: {
      status: 'blocked',
      tracks: {},
      testFlight: { status: 'missing', submissionStatus: 'missing', issues: ['fixture missing'] },
    },
  });
  assert(
    missingAssurance.issues.some((issue) => issue.code === 'ASSURANCE_PRODUCT_ACCEPTANCE'),
    'submission transition must fail closed without product acceptance',
  );
  assert(
    missingAssurance.issues.some((issue) => issue.code === 'ASSURANCE_TESTFLIGHT_PHYSICAL'),
    'submission transition must fail closed without TestFlight and physical-device evidence',
  );
  const missingAssuranceArtifacts = buildLaunchArtifacts(plan, missingAssurance);
  const missingAssuranceReceipt = JSON.parse(
    missingAssuranceArtifacts.get('submission-readiness-receipt.json'),
  );
  assert.equal(missingAssuranceReceipt.status, 'blocked');
  assert.equal(missingAssuranceReceipt.preflightComplete, true);
  assert.equal(
    missingAssuranceReceipt.blockingWorkItems.find(
      (item) => item.code === 'ASSURANCE_PRODUCT_ACCEPTANCE',
    )?.ownerWorkflow,
    'product-acceptance.md',
    'a missing local specialist receipt must become owned closure work, not a report-only warning',
  );
  const productAcceptanceWork = missingAssuranceReceipt.blockingWorkItems.find(
    (item) => item.code === 'ASSURANCE_PRODUCT_ACCEPTANCE',
  );
  assert.equal(productAcceptanceWork.action.canAutoRun, false);
  assert.equal(productAcceptanceWork.action.canAutoContinue, true);
  assert.equal(productAcceptanceWork.action.executionMode, 'specialist-handoff');
  assert.equal(
    productAcceptanceWork.action.authorityBoundary.kind,
    'task-scoped-local-write',
  );
  assert.equal(Object.hasOwn(productAcceptanceWork.action, 'command'), false);
  assert.deepEqual(
    productAcceptanceWork.action.rerunGate.command.args.slice(0, 8),
    [
      'assurance',
      'audit',
      '--repo',
      '.',
      '--track',
      'product-acceptance',
      '--candidate',
      plan.release.candidateId,
    ],
  );
  assert.equal(
    productAcceptanceWork.action.expectedReceipt.recordType,
    'devrules-release-assurance-receipt',
  );
  const fullAuditWork = missingAssuranceReceipt.blockingWorkItems.find(
    (item) => item.code === 'ASSURANCE_FULL_REPOSITORY_AUDIT',
  );
  assert.equal(fullAuditWork.action.executionMode, 'specialist-handoff');
  assert.equal(fullAuditWork.action.canAutoContinue, true);
  assert.equal(fullAuditWork.action.canAutoRun, false);
  assert.equal(Object.hasOwn(fullAuditWork.action, 'command'), false);
  assert.equal(
    missingAssuranceReceipt.blockingWorkItems.find(
      (item) => item.code === 'ASSURANCE_TESTFLIGHT_PHYSICAL',
    )?.ownerWorkflow,
    'apple-testflight-release-control.md',
  );
  const physicalDeviceWork = missingAssuranceReceipt.blockingWorkItems.find(
    (item) => item.code === 'ASSURANCE_TESTFLIGHT_PHYSICAL',
  );
  assert.equal(physicalDeviceWork.action.canAutoRun, false);
  assert.equal(physicalDeviceWork.action.canAutoContinue, false);
  assert.equal(physicalDeviceWork.action.executionMode, 'authority-handoff');
  assert.equal(physicalDeviceWork.action.authorityBoundary.kind, 'device-interaction');
  assert.equal(physicalDeviceWork.action.authorityBoundary.explicitApprovalRequired, true);
  assert.equal(Object.hasOwn(physicalDeviceWork.action, 'command'), false);
  assert.equal(physicalDeviceWork.action.rerunGate.canAutoRun, true);
  assert.equal(missingAssuranceReceipt.execution.externalWriteAttempted, false);
  assert.equal(missingAssuranceReceipt.execution.authority.externalWritesAllowed, false);
  assert.equal(
    missingAssuranceReceipt.execution.capabilities.find(
      (capability) => capability.id === 'apple-launch.provider-write',
    )?.availability,
    'not-exposed',
  );
  assert.match(
    missingAssuranceArtifacts.get('submission-review.zh-CN.md'),
    /缺项闭环[\s\S]*责任工作流[\s\S]*product-acceptance\.md/,
  );

  const materialsOnly = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'materials',
    today: '2026-07-25',
  });
  const materialsReceipt = JSON.parse(
    buildLaunchArtifacts(plan, materialsOnly).get('submission-readiness-receipt.json'),
  );
  assert.equal(materialsReceipt.auditedStage, 'materials');
  assert.equal(materialsReceipt.preflightComplete, false);
  assert.equal(materialsReceipt.status, 'blocked');
  assert(
    materialsReceipt.blockingWorkItems.some(
      (item) => item.code === 'SUBMISSION_PREFLIGHT_NOT_RUN',
    ),
    'materials evidence must never be promoted to submission readiness without the submission preflight',
  );
  const submissionPreflightWork = materialsReceipt.blockingWorkItems.find(
    (item) => item.code === 'SUBMISSION_PREFLIGHT_NOT_RUN',
  );
  assert.equal(submissionPreflightWork.action.canAutoRun, true);
  assert.equal(submissionPreflightWork.action.canAutoContinue, true);
  assert.equal(submissionPreflightWork.action.executionMode, 'machine-command');
  assert.equal(submissionPreflightWork.action.authorityBoundary.kind, 'local-read');
  assert.deepEqual(
    submissionPreflightWork.action.command.args.slice(0, 3),
    ['apple', 'launch', 'audit'],
  );

  const candidateReadySubmissionUnapproved = {
    status: 'blocked',
    tracks: Object.fromEntries(
      ['product-acceptance', 'full-repository-audit', 'aso'].map((track) => [
        track,
        { status: 'verified', issues: [] },
      ]),
    ),
    testFlight: {
      status: 'verified',
      submissionStatus: 'stale',
      issues: [],
      submissionIssues: ['review-submission approval is missing'],
    },
  };
  const candidateBeforeSubmissionApproval = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'candidate',
    today: '2026-07-25',
    assurance: candidateReadySubmissionUnapproved,
  });
  assert(
    !candidateBeforeSubmissionApproval.issues.some((issue) => issue.code === 'ASSURANCE_TESTFLIGHT_PHYSICAL'),
    'candidate evidence must not require the later review-submission approval',
  );
  const submissionWithoutApproval = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
    assurance: candidateReadySubmissionUnapproved,
  });
  assert(
    !submissionWithoutApproval.issues.some((issue) => issue.code === 'ASSURANCE_TESTFLIGHT_PHYSICAL'),
    'Apple Launch submission must not duplicate the standalone TestFlight review-submission approval',
  );

  const baseline = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
  });
  assert(
    !baseline.issues.some((issue) => issue.code === 'APPROVAL_STALE'),
    'fixture approvals must start bound to the current assurance state',
  );
  const optionalTestFlightApproval = structuredClone(baseline.assurance);
  optionalTestFlightApproval.testFlight.submissionStatus = 'stale';
  optionalTestFlightApproval.testFlight.submissionIssues = ['standalone approval changed'];
  const optionalTestFlightApprovalAudit = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
    assurance: optionalTestFlightApproval,
  });
  assert(
    !optionalTestFlightApprovalAudit.issues.some((issue) => issue.code === 'APPROVAL_STALE'),
    'standalone TestFlight approval state must not invalidate the Apple Launch approval',
  );
  const submissionArtifacts = buildLaunchArtifacts(plan, baseline);
  const readyReceipt = JSON.parse(
    submissionArtifacts.get('submission-readiness-receipt.json'),
  );
  assert.equal(readyReceipt.execution.recordType, 'devrules-agent-execution-result');
  assert.deepEqual(readyReceipt.execution.nextActions, []);
  assert.equal(readyReceipt.execution.externalWriteAttempted, false);
  assert.doesNotMatch(
    submissionArtifacts.get('submission-review.zh-CN.md'),
    /G10|STOREFRONT_NOT_LIVE/,
    'submission review must not report the future live-storefront gate as current work',
  );
  assert.doesNotMatch(
    submissionArtifacts.get('readiness-report.md'),
    /STOREFRONT_NOT_LIVE/,
    'submission readiness issues must exclude future-stage blockers',
  );
  const changedAssurance = structuredClone(baseline.assurance);
  changedAssurance.tracks.aso.receipt.fingerprint = 'f'.repeat(64);
  const changedAssuranceAudit = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
    assurance: changedAssurance,
  });
  assert(
    changedAssuranceAudit.issues.some((issue) => issue.code === 'APPROVAL_STALE'),
    'changing a specialist receipt must invalidate the submission approval',
  );

  const changedReviewRisk = structuredClone(baseline.reviewRisk);
  changedReviewRisk.receipt.fingerprint = 'e'.repeat(64);
  const changedReviewRiskAudit = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'submission',
    today: '2026-07-25',
    reviewRisk: changedReviewRisk,
  });
  assert(
    changedReviewRiskAudit.issues.some((issue) => issue.code === 'APPROVAL_STALE'),
    'changing the App Review risk receipt must invalidate the submission approval',
  );
}
