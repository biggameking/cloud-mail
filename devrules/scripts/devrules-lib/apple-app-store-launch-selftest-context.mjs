import { auditAppleLaunchPlan as auditAppleLaunchPlanCore } from './apple-app-store-launch.mjs';
import { scanAppleProjectFacts } from './apple-app-store-launch-command.mjs';

export const FIXTURE_CONTROL_PLANE = {
  schemaVersion: 1,
  recordType: 'apple-app-store-launch-control-plane',
  status: 'verified',
  template: {
    status: 'verified',
    authoritative: true,
    published: true,
    id: 'example/devrules',
    version: '9.9.9',
    revision: 99,
    commit: 'fixture-template-commit',
    tagName: 'v9.9.9',
  },
  projectConverged: true,
  conflicts: [],
  pendingActions: [],
  sourceIssues: [],
};

export function fixtureReviewRisk(plan) {
  return {
    status: 'verified',
    path: `docs/app-store/releases/${plan.release?.candidateId}/review-risk/generated/review-risk-receipt.json`,
    issues: [],
    receipt: {
      schemaVersion: 1,
      recordType: 'apple-app-review-risk-receipt',
      catalogVersion: '1.2.0',
      project: plan.project,
      release: {
        candidateId: plan.release?.candidateId,
        sourceCommit: plan.release?.source?.commit || '',
      },
      stage: 'submission',
      status: 'passed',
      auditedAt: '2026-07-25T00:00:00.000Z',
      validUntil: '2099-12-31',
      fingerprint: 'a'.repeat(64),
      summary: {
        total: 98,
        applicable: 98,
        passed: 98,
        blocked: 0,
        unresolved: 0,
        notApplicable: 0,
      },
      findings: [],
    },
  };
}

export function fixtureAssurance(plan) {
  const candidate = {
    candidateId: plan.release?.candidateId || '',
    sourceCommit: plan.release?.source?.commit || '',
    marketingVersion: String(plan.release?.marketingVersion || ''),
    buildNumber: String(plan.release?.buildNumber || ''),
  };
  return {
    schemaVersion: 1,
    recordType: 'apple-launch-assurance-inspection',
    status: 'verified',
    expected: candidate,
    tracks: Object.fromEntries(
      ['product-acceptance', 'full-repository-audit', 'aso'].map((track, index) => [
        track,
        {
          status: 'verified',
          path: `docs/app-store/releases/${candidate.candidateId}/assurance/${track}-receipt.json`,
          receipt: { fingerprint: String(index + 1).repeat(64) },
          issues: [],
        },
      ]),
    ),
    testFlight: {
      status: 'verified',
      submissionStatus: 'verified',
      statePath: 'docs/testflight/state.json',
      candidate: {
        candidateId: candidate.candidateId,
        sourceCommit: candidate.sourceCommit,
        buildNumber: candidate.buildNumber,
        materialFingerprint: '4'.repeat(64),
        buildEvidenceFingerprint: '5'.repeat(64),
      },
      physical: {
        status: 'verified',
        receipts: [{
          path: 'docs/testflight/device-sessions/fixture.json',
          fingerprint: '6'.repeat(64),
        }],
        issues: [],
      },
      issues: [],
      submissionIssues: [],
    },
  };
}

export async function auditAppleLaunchPlan(plan, options = {}) {
  const projectFacts = options.projectFacts || await scanAppleProjectFacts(options.repo, {
    planPath: options.planPath || '',
    generatedPrefix: options.generatedPrefix || '',
    target: plan.release?.source?.target || '',
    configuration: plan.release?.source?.configuration || '',
  });
  return auditAppleLaunchPlanCore(plan, {
    ...options,
    projectFacts,
    controlPlane: options.controlPlane || FIXTURE_CONTROL_PLANE,
    reviewRisk: Object.hasOwn(options, 'reviewRisk')
      ? options.reviewRisk
      : fixtureReviewRisk(plan),
    assurance: Object.hasOwn(options, 'assurance')
      ? options.assurance
      : fixtureAssurance(plan),
  });
}
