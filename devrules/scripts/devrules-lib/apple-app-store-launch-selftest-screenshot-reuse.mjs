import assert from 'node:assert/strict';

export async function testHistoricalScreenshotReuse({ repo, plan, auditAppleLaunchPlan }) {
  const reusedPlan = structuredClone(plan);
  const reusedAsset = reusedPlan.screenshots.deviceSets[0].assets[0];
  reusedAsset.capture = {
    kind: 'runtime',
    candidateId: 'pixel-fixture-ios-0.9.0-9',
    buildNumber: '9',
    commit: '9'.repeat(40),
    device: 'fixture-device',
  };
  reusedAsset.reuseApprovalRef = 'store-creative-reuse';
  reusedPlan.evidence.push({
    id: 'store-creative-reuse',
    type: 'approval',
    purpose: 'store-creative-owner-decision',
    status: 'passed',
    label: 'Owner-approved historical screenshot reuse',
    path: 'docs/privacy.md',
    candidateId: reusedPlan.release.candidateId,
  });

  const reusedAudit = await auditAppleLaunchPlan(reusedPlan, { repo });
  assert.equal(
    reusedAudit.issues.some((issue) => issue.code === 'SCREENSHOT_PROVENANCE'),
    false,
    'candidate-bound owner approval should permit historical runtime screenshot provenance',
  );

  reusedPlan.evidence.at(-1).candidateId = 'pixel-fixture-ios-1.0.0-2';
  const mismatchedReuseAudit = await auditAppleLaunchPlan(reusedPlan, { repo });
  assert.equal(
    mismatchedReuseAudit.issues.some((issue) => issue.code === 'SCREENSHOT_PROVENANCE'),
    true,
    'reuse approval for another candidate must fail closed',
  );
}
