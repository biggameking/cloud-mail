import assert from 'node:assert/strict';

import {
  DeliveryValidationLanesError,
  buildStackedPhasePlan,
  compileDeliveryValidationLanesFromManifest,
  evaluateDeliveryValidationLanes,
  validateDeliveryValidationLanesBundle,
} from './devrules-lib/delivery/validation-lanes.mjs';

const CURRENT = '2'.repeat(40);
const PARENT = '1'.repeat(40);
const bundle = {
  schemaVersion: 1,
  capability: 'delivery.validation-lanes@1',
  bundleId: 'delivery-lanes-stack-test',
  changeId: 'delivery-lanes-stack-test',
  phaseId: 'delivery-validation-lanes',
  source: {
    baseRef: 'feat/phase-4',
    baseCommit: PARENT,
    headRef: 'feat/delivery-validation-lanes',
    headCommit: CURRENT,
  },
  pullRequest: {
    prNumber: 42,
    url: 'https://github.com/biggameking/devrules/pull/42',
    branch: 'feat/delivery-validation-lanes',
    headCommit: CURRENT,
    draft: true,
    provisionalOutputs: ['delivery.validation-lanes@1'],
  },
  parent: {
    prNumber: 32,
    url: 'https://github.com/biggameking/devrules/pull/32',
    branch: 'feat/phase-4',
    headCommit: PARENT,
    provisionalOutputs: ['design.critique@1'],
    restackRequired: true,
    mergeBeforeChild: true,
  },
  policy: {
    deferredLocalDoesNotBlockCloud: true,
    failedCloudObservableBlocksCloud: true,
    acceptanceRequiresProtectedClaimsPassed: true,
    mergeRequiresLocalAcceptance: true,
    releaseRequiresMerge: true,
    dependentAcceptanceRequiresParentMerge: true,
  },
  lanes: [{
    id: 'VAL-CLOUD-READBACK',
    lane: 'cloud-observable',
    status: 'passed',
    cloudImpact: 'none',
    requiredEnvironment: ['github-connector'],
    execution: {
      kind: 'procedure',
      command: '',
      steps: ['Read back exact branch and pull request identity.'],
    },
    expectedEvidence: ['Exact current pull request identity.'],
    evidenceRefs: ['github:pr:42'],
    protects: ['cloud-development', 'dependent-cloud-development'],
    reason: 'Current remote source and pull request identity were read back.',
    owner: 'cloud-delivery-owner',
    dependencyTags: ['phase-5-source'],
  }, {
    id: 'VAL-LOCAL-ACCEPTANCE',
    lane: 'repository-local',
    status: 'deferred',
    cloudImpact: 'none',
    requiredEnvironment: ['complete-checkout', 'nodejs'],
    execution: {
      kind: 'command',
      command: 'node scripts/delivery-validation-lanes-all-selftest.mjs',
      steps: [],
    },
    expectedEvidence: ['The repository-native suite exits zero.'],
    evidenceRefs: [],
    protects: ['local-acceptance', 'merge', 'release', 'dependent-acceptance'],
    reason: 'A complete executable checkout is deferred to the later local session.',
    owner: 'later-local-owner',
    dependencyTags: ['delivery-lanes-runtime'],
  }],
  status: 'current',
};

validateDeliveryValidationLanesBundle(bundle);
const evaluation = evaluateDeliveryValidationLanes(bundle);
assert.equal(evaluation.cloudContinuation, 'continuation-authorized');
assert.equal(evaluation.canStartStackedDraft, true);
assert.equal(evaluation.canAccept, false);
assert.equal(evaluation.canMerge, false);

const plan = buildStackedPhasePlan(bundle, {
  childPhaseId: 'design-hub-phase-5',
  childBranch: 'feat/design-hub-project-compilation-foundation',
});
assert.equal(plan.status, 'authorized');
assert.equal(plan.parent.prNumber, 42);
assert.equal(plan.child.baseBranch, bundle.pullRequest.branch);
assert.equal(plan.child.baseCommit, bundle.pullRequest.headCommit);
assert.notEqual(plan.child.baseBranch, bundle.parent.branch);
assert.notEqual(plan.child.baseCommit, bundle.parent.headCommit);

const sourceDrift = structuredClone(bundle);
sourceDrift.pullRequest.headCommit = '3'.repeat(40);
assert.throws(
  () => validateDeliveryValidationLanesBundle(sourceDrift),
  (error) => error instanceof DeliveryValidationLanesError
    && error.code === 'pull-request-source-binding',
);

const missingHeadManifest = {
  changeId: 'legacy-change',
  source: { baseRef: 'main', baseCommit: PARENT, headRef: 'feat/legacy' },
  validation: { executed: [], deferred: [] },
};
assert.throws(
  () => compileDeliveryValidationLanesFromManifest(missingHeadManifest),
  (error) => error instanceof DeliveryValidationLanesError
    && error.code === 'head-commit-required',
);

const deferredCloudManifest = {
  changeId: 'legacy-cloud-readback',
  source: {
    baseRef: 'main', baseCommit: PARENT,
    headRef: 'feat/legacy', headCommit: CURRENT,
  },
  validation: {
    executed: [],
    deferred: [{
      id: 'VAL-CLOUD-READBACK',
      reason: 'GitHub connector remote readback is still pending.',
      localCommand: 'Read the exact GitHub pull request and branch state.',
      expected: 'Exact remote branch and PR evidence.',
      owner: 'cloud-delivery-owner',
      blocking: true,
    }],
  },
};
const compiled = compileDeliveryValidationLanesFromManifest(deferredCloudManifest);
assert.equal(compiled.lanes[0].lane, 'cloud-observable');
assert.equal(evaluateDeliveryValidationLanes(compiled).canStartStackedDraft, false);

const secret = structuredClone(bundle);
secret.lanes[0].reason = 'Bearer abcdefghijklmnopqrstuvwxyz';
assert.throws(
  () => validateDeliveryValidationLanesBundle(secret),
  (error) => error instanceof DeliveryValidationLanesError
    && error.code.startsWith('public-safety:'),
);

console.log('delivery validation lanes stacked contract selftest: PASS');
