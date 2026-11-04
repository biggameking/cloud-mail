import assert from 'node:assert/strict';

import {
  DeliveryValidationLanesError,
  buildStackedPhasePlan,
  compileDeliveryValidationLanesFromManifest,
  evaluateDeliveryValidationLanes,
  validateDeliveryValidationLanesBundle,
  validationLanesDigest,
} from './devrules-lib/delivery/validation-lanes.mjs';

const source = {
  baseRef: 'main',
  baseCommit: '1'.repeat(40),
  headRef: 'feat/phase-4',
  headCommit: '2'.repeat(40),
};

function lane(overrides = {}) {
  return {
    id: 'VAL-CLOUD-SOURCE',
    lane: 'cloud-observable',
    status: 'passed',
    cloudImpact: 'none',
    requiredEnvironment: ['github-connector'],
    execution: {
      kind: 'procedure',
      command: '',
      steps: ['Read back the exact remote source and pull request state.'],
    },
    expectedEvidence: ['Exact remote head and source readback.'],
    evidenceRefs: ['commit:2222222222222222222222222222222222222222'],
    protects: ['cloud-development', 'dependent-cloud-development'],
    reason: 'Cloud-observable source and ownership checks passed.',
    owner: 'cloud-delivery-owner',
    dependencyTags: ['phase-5-source'],
    ...overrides,
  };
}

function bundle(lanes) {
  return {
    schemaVersion: 1,
    capability: 'delivery.validation-lanes@1',
    bundleId: 'phase-4-validation-lanes',
    changeId: 'phase-4-change',
    phaseId: 'phase-4',
    source,
    pullRequest: {
      prNumber: 32,
      url: 'https://github.com/biggameking/devrules/pull/32',
      branch: 'feat/phase-4',
      headCommit: source.headCommit,
      provisionalOutputs: ['design.critique@1', 'design.pairwise-preference@1'],
      draft: true,
    },
    parent: null,
    policy: {
      deferredLocalDoesNotBlockCloud: true,
      failedCloudObservableBlocksCloud: true,
      acceptanceRequiresProtectedClaimsPassed: true,
      mergeRequiresLocalAcceptance: true,
      releaseRequiresMerge: true,
      dependentAcceptanceRequiresParentMerge: true,
    },
    lanes,
    status: 'current',
  };
}

const localDeferred = lane({
  id: 'VAL-LOCAL-RUNTIME',
  lane: 'repository-local',
  status: 'deferred',
  requiredEnvironment: ['nodejs', 'complete-checkout'],
  execution: {
    kind: 'command',
    command: 'node scripts/all-selftest.mjs',
    steps: [],
  },
  expectedEvidence: ['The local selftest exits zero on the exact head.'],
  evidenceRefs: [],
  protects: [
    'local-acceptance', 'merge', 'release', 'runtime-claim',
    'dependent-acceptance',
  ],
  reason: 'A complete executable checkout is unavailable in the cloud connector lane.',
  owner: 'later-local-acceptance-owner',
  dependencyTags: ['phase-4-runtime'],
});

const validBundle = bundle([lane(), localDeferred]);
const valid = validateDeliveryValidationLanesBundle(validBundle);
assert.equal(valid.status, 'valid');
assert.equal(valid.laneCount, 2);
assert.equal(valid.digest, validationLanesDigest(validBundle));

const evaluated = evaluateDeliveryValidationLanes(validBundle);
assert.equal(evaluated.cloudContinuation, 'continuation-authorized');
assert.equal(evaluated.canStartStackedDraft, true);
assert.equal(evaluated.canAccept, false);
assert.equal(evaluated.canMerge, false);
assert.equal(evaluated.canRelease, false);
assert.deepEqual(evaluated.blockers['cloud-development'], []);
assert.deepEqual(evaluated.blockers['dependent-cloud-development'], []);
assert.deepEqual(evaluated.blockers['local-acceptance'], ['VAL-LOCAL-RUNTIME']);

const stacked = buildStackedPhasePlan(validBundle, {
  childPhaseId: 'phase-5',
  childBranch: 'feat/design-hub-phase-5',
});
assert.equal(stacked.status, 'authorized');
assert.equal(stacked.child.baseBranch, 'feat/phase-4');
assert.equal(stacked.child.baseCommit, source.headCommit);
assert.equal(stacked.child.draftRequired, true);
assert.equal(stacked.child.mergeBlockedUntilParentAccepted, true);
assert.equal(stacked.parentAcceptanceStillRequired, true);

const failedCloud = structuredClone(validBundle);
failedCloud.lanes[0].status = 'failed';
failedCloud.lanes[0].evidenceRefs = ['github:source-review-failure'];
const failedCloudEvaluation = evaluateDeliveryValidationLanes(failedCloud);
assert.equal(failedCloudEvaluation.cloudContinuation, 'cloud-blocked');
assert.equal(failedCloudEvaluation.canStartStackedDraft, false);

const illegalLocalBlock = structuredClone(validBundle);
illegalLocalBlock.lanes[1].protects.push('dependent-cloud-development');
assert.throws(
  () => validateDeliveryValidationLanesBundle(illegalLocalBlock),
  (error) => error instanceof DeliveryValidationLanesError
    && error.code === 'local-lane-cloud-block-requires-source-contract',
);

const localSourceContractBlock = structuredClone(illegalLocalBlock);
localSourceContractBlock.lanes[1].cloudImpact = 'source-contract';
const sourceBlockEvaluation = evaluateDeliveryValidationLanes(localSourceContractBlock);
assert.equal(sourceBlockEvaluation.canStartStackedDraft, false);

const passedWithoutEvidence = structuredClone(validBundle);
passedWithoutEvidence.lanes[0].evidenceRefs = [];
assert.throws(
  () => validateDeliveryValidationLanesBundle(passedWithoutEvidence),
  (error) => error instanceof DeliveryValidationLanesError
    && error.code === 'array-size',
);

const manifest = {
  changeId: 'phase-4-change',
  source: {
    baseRef: 'main',
    baseCommit: source.baseCommit,
    headRef: source.headRef,
    headCommit: source.headCommit,
  },
  validation: {
    executed: [{
      id: 'VAL-CLOUD-SOURCE',
      command: 'Read back GitHub source.',
      environment: 'Authenticated GitHub connector.',
      result: 'pass',
      evidenceRefs: ['github:pr:32'],
      notes: 'Exact remote source readback passed.',
    }],
    deferred: [{
      id: 'VAL-LOCAL-RUNTIME',
      reason: 'Complete checkout unavailable.',
      localCommand: 'node scripts/all-selftest.mjs',
      expected: 'All tests pass.',
      blocking: true,
      owner: 'later-local-acceptance-owner',
    }],
  },
};
const compiled = compileDeliveryValidationLanesFromManifest(manifest, {
  phaseId: 'phase-4',
});
assert.equal(compiled.lanes.length, 2);
assert.equal(evaluateDeliveryValidationLanes(compiled).cloudContinuation, 'continuation-authorized');
assert.equal(evaluateDeliveryValidationLanes(compiled).canStartStackedDraft, false);
assert.equal(evaluateDeliveryValidationLanes(compiled).canMerge, false);

const deterministic = evaluateDeliveryValidationLanes(validBundle);
assert.deepEqual(deterministic, evaluated);

console.log('delivery validation lanes selftest: PASS');
