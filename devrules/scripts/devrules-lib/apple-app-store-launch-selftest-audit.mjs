import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { testReviewRiskNotApplicable } from './apple-app-store-launch-selftest-review-risk.mjs';
import { testLaunchAssuranceStageBoundaries } from './apple-app-store-launch-selftest-assurance.mjs';
import { FIXTURE_CONTROL_PLANE } from './apple-app-store-launch-selftest-context.mjs';

export async function testAuditAndStateMachine({
  repo,
  head,
  validPlan,
  auditAppleLaunchPlan,
  buildLaunchArtifacts,
  sha256,
  scanAppleProjectFacts,
}) {
  const plan = await validPlan(repo, head);
  const initial = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'live',
    today: '2026-07-25',
    planPath: `docs/app-store/releases/${plan.release.candidateId}/launch-plan.json`,
    generatedPrefix: `docs/app-store/releases/${plan.release.candidateId}/generated`,
  });
  assert.equal(initial.gates.find((gate) => gate.id === 'G9').status, 'awaiting_decision');
  const initialSubmission = JSON.parse(
    buildLaunchArtifacts(plan, initial).get('submission-dry-run.json'),
  );
  assert.equal(initialSubmission.status, 'not_ready');
  assert.equal(initialSubmission.declaredStatus, 'ready');
  plan.approvals = [{
    type: 'submission',
    status: 'approved',
    fingerprint: initial.releaseFingerprint,
    approvedAt: '2026-07-25',
    evidenceRef: 'submission-approval',
  }, {
    type: 'release',
    status: 'approved',
    fingerprint: initial.releaseActionFingerprint,
    approvedAt: '2026-07-25',
    evidenceRef: 'release-approval',
  }];
  const complete = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'live',
    today: '2026-07-25',
    planPath: `docs/app-store/releases/${plan.release.candidateId}/launch-plan.json`,
    generatedPrefix: `docs/app-store/releases/${plan.release.candidateId}/generated`,
  });
  assert.equal(complete.stage.ready, true, JSON.stringify(complete.issues, null, 2));
  assert.equal(complete.gates.every((gate) => gate.status === 'passed'), true);

  const maintenance = structuredClone(FIXTURE_CONTROL_PLANE);
  maintenance.status = 'blocked';
  maintenance.projectConverged = false;
  maintenance.pendingActions = [{ path: 'workflows/unrelated.md', action: 'update' }];
  maintenance.conflicts = [{ path: 'memory/project-profile.md' }];
  maintenance.template.version = '9.9.10';
  maintenance.template.revision += 1;
  maintenance.template.commit = 'new-trusted-release';
  const maintenancePlan = structuredClone(plan);
  maintenancePlan.controlPlane = structuredClone(maintenance);
  const maintenanceAudit = await auditAppleLaunchPlan(maintenancePlan, {
    repo, stage: 'live', today: '2026-07-25', controlPlane: maintenance,
  });
  assert.equal(maintenanceAudit.stage.ready, true, JSON.stringify(maintenanceAudit.issues));
  assert.equal(maintenanceAudit.releaseFingerprint, complete.releaseFingerprint);
  assert.equal(maintenanceAudit.releaseActionFingerprint, complete.releaseActionFingerprint);
  assert.deepEqual(maintenanceAudit.controlPlane, maintenance, 'retain maintenance diagnostics');
  const maintenanceSubmission = JSON.parse(buildLaunchArtifacts(maintenancePlan, maintenanceAudit).get('submission-dry-run.json'));
  assert.equal(maintenanceSubmission.status, 'ready', 'aggregate must not reopen pure maintenance work');

  const untrustedAudit = await auditAppleLaunchPlan(maintenancePlan, {
    repo, stage: 'live', today: '2026-07-25',
    controlPlane: { ...maintenance, template: { ...maintenance.template, authoritative: false } },
  });
  assert.equal(untrustedAudit.stage.ready, false, 'matching consent cannot bypass current validator trust');
  assert(untrustedAudit.issues.some((issue) => issue.code === 'TEMPLATE_AUTHORITY_UNVERIFIED'));

  const unapproved = structuredClone(maintenancePlan);
  unapproved.approvals = [];
  const unapprovedAudit = await auditAppleLaunchPlan(unapproved, {
    repo, stage: 'live', today: '2026-07-25', controlPlane: maintenance,
  });
  assert(unapprovedAudit.issues.some((issue) => issue.code === 'SUBMISSION_APPROVAL'));
  assert(unapprovedAudit.issues.some((issue) => issue.code === 'RELEASE_APPROVAL'));

  const missingReviewRisk = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'candidate',
    today: '2026-07-25',
    reviewRisk: { status: 'missing', receipt: null, issues: ['fixture missing'] },
  });
  assert(
    missingReviewRisk.issues.some((issue) => issue.code === 'REVIEW_RISK_RECEIPT_MISSING'),
    'candidate transition must fail closed without a verified App Review risk receipt',
  );

  const parallelControlPlanePath = path.join(repo, 'Tests', 'ParallelControlPlaneFixture.swift');
  await fs.mkdir(path.dirname(parallelControlPlanePath), { recursive: true });
  await fs.writeFile(parallelControlPlanePath, 'func verifyParallelControlPlane() {}\n');
  try {
    const sourceInsensitiveDirtyAudit = await auditAppleLaunchPlan(plan, {
      repo,
      stage: 'candidate',
      today: '2026-07-25',
    });
    const issue = sourceInsensitiveDirtyAudit.issues.find((entry) => entry.code === 'SOURCE_NOT_FROZEN');
    assert(issue, 'source-insensitive working-tree dirtiness must still block G7');
    assert.match(issue.message, /clean isolated snapshot without absorbing, cleaning, or committing parallel work/);

    const mismatchedSourcePlan = structuredClone(plan);
    mismatchedSourcePlan.release.source.commit = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const mismatchedSourceAudit = await auditAppleLaunchPlan(mismatchedSourcePlan, {
      repo,
      stage: 'candidate',
      today: '2026-07-25',
    });
    const mismatchedIssue = mismatchedSourceAudit.issues.find((entry) => entry.code === 'SOURCE_NOT_FROZEN');
    assert.doesNotMatch(
      mismatchedIssue.message,
      /release candidate source matches/,
      'source-insensitive working-tree dirtiness must not conceal a committed source mismatch',
    );
  } finally {
    await fs.rm(parallelControlPlanePath, { force: true });
  }

  await testLaunchAssuranceStageBoundaries({
    plan,
    repo,
    auditAppleLaunchPlan,
    buildLaunchArtifacts,
  });

  await testReviewRiskNotApplicable({
    plan,
    repo,
    auditAppleLaunchPlan,
  });

  const cases = [
    {
      code: 'TESTFLIGHT_NOT_DISTRIBUTED',
      stage: 'candidate',
      mutate: (candidate) => { candidate.runtime.testFlight.status = 'processed'; },
    },
    {
      code: 'APPROVAL_STALE',
      stage: 'submission',
      mutate: (candidate) => { candidate.listing.localizations[0].subtitle = 'Changed After Approval'; },
    },
    {
      code: 'UNSHIPPED_CLAIM',
      stage: 'materials',
      mutate: (candidate) => { candidate.product.claims[0].status = 'planned'; },
    },
    {
      code: 'STALE_EVIDENCE',
      stage: 'candidate',
      mutate: (candidate) => {
        candidate.evidence.find((item) => item.id === 'runtime-proof').status = 'stale';
      },
    },
    {
      code: 'BOUND_EVIDENCE_MISSING',
      stage: 'candidate',
      mutate: (candidate) => { candidate.binary.evidenceRefs = ['fabricated-binary-proof']; },
    },
    {
      code: 'BOUND_EVIDENCE_TYPE',
      stage: 'live',
      mutate: (candidate) => {
        candidate.evidence.find((item) => item.id === 'storefront-readback').type = 'provider-readback';
      },
    },
    {
      code: 'REGIONAL_COMPLIANCE_REF',
      stage: 'candidate',
      mutate: (candidate) => { candidate.compliance.regionalComplianceRef = ''; },
    },
    {
      code: 'REGIONAL_COMPLIANCE_PATH',
      stage: 'candidate',
      mutate: (candidate) => {
        candidate.evidence.find((item) => item.id === 'regional-compliance-matrix').path = 'docs/privacy.md';
      },
    },
    {
      code: 'DEVICE_RUNTIME_BUILD_MISMATCH',
      stage: 'candidate',
      mutate: (candidate) => { candidate.runtime.deviceChecks[0].buildNumber = '2'; },
    },
    {
      code: 'SECRET_MATERIAL',
      stage: 'intake',
      mutate: (candidate) => { candidate.review.apiKey = 'do-not-store-this'; },
    },
    {
      code: 'APPLE_BINDING_MISMATCH',
      stage: 'materials',
      mutate: (candidate) => {
        candidate.release.identity.appStoreConnectAppId = '9999999999';
      },
    },
    {
      code: 'DUPLICATE_ID',
      stage: 'intake',
      mutate: (candidate) => {
        candidate.decisions.push(structuredClone(candidate.decisions[0]));
      },
    },
  ];
  for (const { code, stage, mutate } of cases) {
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
      `${code} was not reported`,
    );
  }

  const alpha = structuredClone(plan);
  alpha.screenshots.deviceSets[0].assets[0].path = 'docs/app-store/alpha.png';
  alpha.screenshots.deviceSets[0].assets[0].sha256 = sha256(
    await fs.readFile(path.join(repo, 'docs/app-store/alpha.png')),
  );
  const alphaAudit = await auditAppleLaunchPlan(alpha, {
    repo,
    stage: 'materials',
    today: '2026-07-25',
  });
  assert.equal(alphaAudit.issues.some((issue) => issue.code === 'SCREENSHOT_ALPHA'), true);

  const projectMismatch = structuredClone(plan);
  const projectFacts = await scanAppleProjectFacts(repo, { target: 'PixelFixture' });
  projectMismatch.release.marketingVersion = '2.0.0';
  const projectMismatchAudit = await auditAppleLaunchPlan(projectMismatch, {
    repo,
    stage: 'materials',
    today: '2026-07-25',
    projectFacts,
  });
  assert.equal(
    projectMismatchAudit.issues.some((issue) => issue.code === 'PROJECT_RELEASE_MISMATCH'),
    true,
  );
  return plan;
}

export async function testParallelPreparation({
  repo,
  head,
  plan,
  auditAppleLaunchPlan,
  buildLaunchArtifacts,
  appleAppStoreLaunchCommandFailed,
}) {
  const parallel = structuredClone(plan);
  parallel.preparation = {
    mode: 'parallel',
    maturity: 'near-final',
    audit: {
      status: 'in_progress',
      reference: 'docs/audit/full-product-audit.md',
    },
    baseline: {
      commit: head,
      marketingVersion: parallel.release.marketingVersion,
      buildNumber: parallel.release.buildNumber,
      capturedAt: '2026-07-25',
    },
    allowedLateChangeClasses: ['bug-fix', 'visual-polish'],
    knownChanges: [{
      id: 'final-rendering-fix',
      class: 'bug-fix',
      status: 'in_progress',
      summary: 'Finish one release-blocking rendering correction',
      impactAreas: ['binary', 'runtime'],
    }],
  };
  const active = await auditAppleLaunchPlan(parallel, {
    repo,
    stage: 'preparation',
    today: '2026-07-25',
  });
  assert.equal(active.stage.ready, true, JSON.stringify(active.preparation, null, 2));
  assert.equal(appleAppStoreLaunchCommandFailed('audit', {
    status: active.preparation.status,
    audit: active,
  }), false);
  assert.equal(active.stage.complete, false);
  assert.equal(active.preparation.status, 'active');
  assert.equal(
    active.preparation.lanes.find((lane) => lane.id === 'stable').state,
    'available',
  );
  assert.equal(
    active.preparation.lanes.find((lane) => lane.id === 'candidate-bound').state,
    'waiting_for_freeze',
  );
  assert.match(
    buildLaunchArtifacts(parallel, active).get('parallel-preparation.md'),
    /baseline-sensitive/,
  );

  const moved = structuredClone(parallel);
  moved.preparation.baseline.buildNumber = '0';
  const movedAudit = await auditAppleLaunchPlan(moved, {
    repo,
    stage: 'preparation',
    today: '2026-07-25',
  });
  assert.equal(movedAudit.stage.ready, true);
  assert.equal(movedAudit.preparation.status, 'active_refresh_required');
  assert.equal(movedAudit.preparation.refreshRequired, true);
  assert.equal(
    movedAudit.preparation.lanes.find((lane) => lane.id === 'baseline-sensitive').state,
    'refresh_required',
  );

  const unsafe = structuredClone(parallel);
  unsafe.preparation.allowedLateChangeClasses.push('feature-scope');
  const unsafeAudit = await auditAppleLaunchPlan(unsafe, {
    repo,
    stage: 'preparation',
    today: '2026-07-25',
  });
  assert.equal(unsafeAudit.stage.ready, false);
  assert.equal(appleAppStoreLaunchCommandFailed('audit', {
    status: 'blocked',
    audit: unsafeAudit,
  }), true);
  assert.equal(
    unsafeAudit.preparation.reasons.some((reason) => reason.code === 'UNSAFE_LATE_CHANGE_SCOPE'),
    true,
  );

  const frozen = structuredClone(parallel);
  frozen.preparation.maturity = 'candidate-frozen';
  frozen.preparation.audit.status = 'passed';
  frozen.preparation.knownChanges = [];
  const frozenAudit = await auditAppleLaunchPlan(frozen, {
    repo,
    stage: 'preparation',
    today: '2026-07-25',
  });
  assert.equal(frozenAudit.stage.ready, true);
  assert.equal(frozenAudit.stage.complete, true);
  assert.equal(frozenAudit.preparation.status, 'candidate_frozen');
  assert.equal(
    frozenAudit.preparation.lanes.find((lane) => lane.id === 'candidate-bound').state,
    'available',
  );
}

export { testFailClosedContracts } from './apple-app-store-launch-selftest-contracts.mjs';
