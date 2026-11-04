import {
  DELIVERY_VALIDATION_LANES_CAPABILITY,
  VALIDATION_LANE_STATUSES,
  VALIDATION_PROTECTED_CLAIMS,
  canonicalValidationLaneValue,
  validateDeliveryValidationLanesBundle,
  validateValidationLaneBranch,
  validationLaneFail,
} from './validation-lanes-contract.mjs';

const LABEL = Object.freeze({
  'cloud-development': ['authorized', 'blocked'],
  'dependent-cloud-development': ['authorized', 'blocked'],
  'local-acceptance': ['eligible', 'blocked'],
  merge: ['eligible', 'blocked'],
  release: ['eligible', 'blocked'],
  'runtime-claim': ['eligible', 'blocked'],
  'project-authority-promotion': ['eligible', 'blocked'],
  'dependent-acceptance': ['eligible', 'blocked'],
});
const unresolved = (bundle, claim) => bundle.lanes.filter((lane) => (
  lane.protects.includes(claim) && ['failed', 'deferred'].includes(lane.status)
));

export function evaluateDeliveryValidationLanes(bundle) {
  const valid = validateDeliveryValidationLanesBundle(bundle);
  const dispositions = {};
  const blockers = {};
  const missingProtectedClaims = [];
  for (const claim of VALIDATION_PROTECTED_CLAIMS) {
    const found = unresolved(bundle, claim);
    blockers[claim] = found.map(({ id }) => id).sort();
    if (!bundle.lanes.some(lane => lane.protects.includes(claim))) {
      missingProtectedClaims.push(claim);
      blockers[claim].push(`missing-coverage:${claim}`);
    }
    if (claim.includes('cloud-development')) {
      blockers[claim].push(...bundle.lanes.filter(lane => lane.lane === 'cloud-observable'
        && ['failed', 'deferred'].includes(lane.status)).map(lane => lane.id));
    }
    if (bundle.parent && ['local-acceptance', 'merge', 'release', 'dependent-acceptance'].includes(claim)) {
      blockers[claim].push('parent-acceptance-and-merge-required');
    }
    blockers[claim] = [...new Set(blockers[claim])].sort();
    dispositions[claim] = LABEL[claim][blockers[claim].length ? 1 : 0];
  }
  if (dispositions['local-acceptance'] === 'blocked') {
    dispositions.merge = 'blocked';
    blockers.merge = [...new Set([...blockers.merge, ...blockers['local-acceptance']])].sort();
  }
  if (dispositions.merge === 'blocked') {
    dispositions.release = 'blocked';
    dispositions['dependent-acceptance'] = 'blocked';
    blockers.release = [...new Set([...blockers.release, ...blockers.merge])].sort();
    blockers['dependent-acceptance'] = [...new Set([
      ...blockers['dependent-acceptance'], ...blockers.merge,
    ])].sort();
  }
  const cloudContinuation = dispositions['cloud-development'] === 'authorized'
    && dispositions['dependent-cloud-development'] === 'authorized'
    ? 'continuation-authorized' : 'cloud-blocked';
  return canonicalValidationLaneValue({
    schemaVersion: 1,
    capability: DELIVERY_VALIDATION_LANES_CAPABILITY,
    command: 'delivery validation lanes evaluate',
    status: cloudContinuation === 'continuation-authorized' ? 'evaluated' : 'blocked',
    bundleDigest: valid.digest,
    verificationScope: 'declared-evidence-only',
    missingProtectedClaims,
    phaseId: bundle.phaseId,
    dispositions,
    blockers,
    cloudContinuation,
    canStartStackedDraft: cloudContinuation === 'continuation-authorized' && Boolean(bundle.pullRequest),
    canAccept: dispositions['local-acceptance'] === 'eligible',
    canMerge: dispositions.merge === 'eligible',
    canRelease: dispositions.release === 'eligible',
    counts: Object.fromEntries([
      ['total', bundle.lanes.length],
      ...VALIDATION_LANE_STATUSES.map((status) => [
        status === 'not-applicable' ? 'notApplicable' : status,
        bundle.lanes.filter((lane) => lane.status === status).length,
      ]),
      ['cloudObservable', bundle.lanes.filter((lane) => lane.lane === 'cloud-observable').length],
      ['localRequired', bundle.lanes.filter((lane) => lane.lane !== 'cloud-observable').length],
    ]),
    limitations: [
      'deferred-local-evidence-does-not-become-passed-evidence',
      'stacked-draft-authorization-does-not-authorize-acceptance-or-merge',
      'declared-source-and-evidence-references-require-current-owner-verification',
      'missing-claim-coverage-is-blocked',
    ],
  });
}

export function buildStackedPhasePlan(bundle, { childPhaseId, childBranch } = {}) {
  const evaluation = evaluateDeliveryValidationLanes(bundle);
  if (typeof childPhaseId !== 'string' || !/^[a-z0-9][a-z0-9._@\/-]{0,119}$/.test(childPhaseId)) {
    validationLaneFail('child-phase-invalid', '$options.childPhaseId');
  }
  validateValidationLaneBranch(childBranch, '$options.childBranch');
  if (childBranch === bundle.source.headRef || childBranch === bundle.source.baseRef
    || childPhaseId === bundle.phaseId) validationLaneFail('child-identity-must-be-distinct', '$options');
  const current = bundle.pullRequest;
  if (!current) validationLaneFail('current-pull-request-required', '$.pullRequest');
  return canonicalValidationLaneValue({
    schemaVersion: 1,
    capability: DELIVERY_VALIDATION_LANES_CAPABILITY,
    command: 'delivery validation lanes stacked plan',
    status: evaluation.canStartStackedDraft ? 'authorized' : 'blocked',
    parent: {
      prNumber: current.prNumber,
      url: current.url,
      branch: current.branch,
      headCommit: current.headCommit,
      provisionalOutputs: [...current.provisionalOutputs],
    },
    child: {
      phaseId: childPhaseId,
      branch: childBranch,
      baseBranch: current.branch,
      baseCommit: current.headCommit,
      draftRequired: true,
      mergeBlockedUntilParentAccepted: true,
    },
    restackOnParentChange: true,
    cloudContinuation: evaluation.cloudContinuation,
    blockingLaneIds: [...new Set([
      ...evaluation.blockers['cloud-development'],
      ...evaluation.blockers['dependent-cloud-development'],
    ])].sort(),
    parentAcceptanceStillRequired: true,
    limitations: [
      'source-development-only',
      'parent-head-change-invalidates-plan',
    ],
  });
}
