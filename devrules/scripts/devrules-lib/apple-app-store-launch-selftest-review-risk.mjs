import assert from 'node:assert/strict';

export async function testReviewRiskNotApplicable({
  plan,
  repo,
  auditAppleLaunchPlan,
}) {
  const reviewRisk = {
    status: 'verified',
    receipt: {
      schemaVersion: 1,
      recordType: 'apple-app-review-risk-receipt',
      catalogVersion: '1.2.0',
      project: plan.project,
      release: {
        candidateId: plan.release.candidateId,
        sourceCommit: plan.release.source.commit,
      },
      stage: 'candidate',
      status: 'awaiting_decision',
      auditedAt: '2026-07-25T00:00:00.000Z',
      validUntil: '2026-08-01',
      fingerprint: 'a'.repeat(64),
      summary: {
        total: 98,
        applicable: 97,
        passed: 96,
        blocked: 0,
        unresolved: 1,
        notApplicable: 1,
      },
      findings: [{
        controlId: 'C02',
        gate: 'G7',
        severity: 'high',
        status: 'not_applicable',
        title: 'Login crash',
        reason: 'The fixture has no login flow.',
        evidenceRefs: ['project-source'],
        assessment: 'runtime',
        requiredStage: 'candidate',
        requiredNow: true,
        guideline: '2.1',
        officialRefs: ['app-review-guidelines'],
      }, {
        controlId: 'C01',
        gate: 'G7',
        severity: 'high',
        status: 'awaiting_decision',
        title: 'Launch crash',
        reason: 'Physical-device evidence is pending.',
        evidenceRefs: ['runtime-proof'],
        assessment: 'runtime',
        requiredStage: 'candidate',
        requiredNow: true,
        guideline: '2.1',
        officialRefs: ['app-review-guidelines'],
      }],
    },
  };
  const audit = await auditAppleLaunchPlan(plan, {
    repo,
    stage: 'candidate',
    today: '2026-07-25',
    reviewRisk,
  });
  assert.equal(
    audit.issues.some((issue) => issue.code === 'REVIEW_RISK_C02'),
    false,
    'a valid not_applicable review-risk finding must not become a launch blocker',
  );
  assert.equal(
    audit.issues.some((issue) => (
      issue.code === 'REVIEW_RISK_C01' && issue.state === 'awaiting_decision'
    )),
    true,
    'an unresolved applicable review-risk finding must remain visible',
  );
}
