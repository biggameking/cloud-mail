import assert from 'node:assert/strict';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import {
  compileDirectionCandidates,
  createDirectionRetryPlan,
} from './devrules-lib/design-hub/directions.mjs';
import {
  syntheticIntent,
  syntheticKnowledge,
  syntheticRequest,
} from './design-hub-direction-fixtures.mjs';

const clone = (value) => structuredClone(value);
const intent = syntheticIntent();
const knowledge = syntheticKnowledge(intent);
const request = await syntheticRequest(intent, knowledge);
const first = compileDirectionCandidates({ request, intent, knowledgeReceipt: knowledge });
const second = compileDirectionCandidates({ request, intent, knowledgeReceipt: knowledge });
assert.deepEqual(first, second);
assert.equal(first.candidateSet.candidateCount, 2);
assert.equal(first.candidateSet.selection.status, 'unselected');
assert.equal(first.candidateSet.selection.selectedCandidateId, '');
assert.equal(first.candidateSet.writePolicy.projectWrites, 'forbidden');
assert(first.candidateSet.pairwiseDiversity.every(({ differentAxes }) => (
  differentAxes.includes('macrostructure') && differentAxes.length >= 3
)));
assert(first.candidateSet.candidates.every(({ mechanismBindings }) => (
  mechanismBindings.some(({ sourceDisposition }) => sourceDisposition === 'project-authority')
)));

const exact = syntheticIntent({ mode: 'exact-reproduction' });
const exactKnowledge = syntheticKnowledge(exact);
const exactRequest = await syntheticRequest(exact, exactKnowledge);
assert.throws(
  () => compileDirectionCandidates({ request: exactRequest, intent: exact, knowledgeReceipt: exactKnowledge }),
  /open-mode-required/,
);

const low = syntheticIntent({ risk: 'medium' });
const lowKnowledge = syntheticKnowledge(low);
const lowRequest = await syntheticRequest(low, lowKnowledge);
assert.throws(
  () => compileDirectionCandidates({ request: lowRequest, intent: low, knowledgeReceipt: lowKnowledge }),
  /high-impact-required/,
);

const staleRequest = clone(request);
staleRequest.intentDigest = `sha256:${'9'.repeat(64)}`;
assert.throws(
  () => compileDirectionCandidates({ request: staleRequest, intent, knowledgeReceipt: knowledge }),
  /intent-digest-mismatch/,
);

const colorOnly = clone(request);
for (const axis of Object.keys(colorOnly.candidateSeeds[0].axes)) {
  colorOnly.candidateSeeds[1].axes[axis] = clone(colorOnly.candidateSeeds[0].axes[axis]);
}
colorOnly.candidateSeeds[1].axes.palette = {
  strategy: 'warm-neutral',
  description: 'A warmer neutral palette changes emphasis while retaining the same structure and interaction signals.',
  signals: ['warm-neutral-field', 'single-signal-accent'],
};
assert.throws(
  () => compileDirectionCandidates({ request: colorOnly, intent, knowledgeReceipt: knowledge }),
  /macrostructure-diversity-required|insufficient-structural-diversity/,
);

const aliasOnly = clone(request);
for (const axis of Object.keys(aliasOnly.candidateSeeds[0].axes)) {
  aliasOnly.candidateSeeds[1].axes[axis] = clone(aliasOnly.candidateSeeds[0].axes[axis]);
}
aliasOnly.candidateSeeds[1].axes.macrostructure.strategy = 'focus-stage';
assert.throws(
  () => compileDirectionCandidates({ request: aliasOnly, intent, knowledgeReceipt: knowledge }),
  /macrostructure-diversity-required/,
);

const generic = clone(request);
generic.candidateSeeds[0].thesis = 'Create a seamless all-in-one experience that gives users everything they need in one place.';
assert.throws(
  () => compileDirectionCandidates({ request: generic, intent, knowledgeReceipt: knowledge }),
  /generic-ai-copy/,
);

const fakeMetric = clone(request);
fakeMetric.candidateSeeds[0].thesis += ' The interface shows 84% progress as a decorative proof point.';
assert.throws(
  () => compileDirectionCandidates({ request: fakeMetric, intent, knowledgeReceipt: knowledge }),
  /unapproved-literal-metric/,
);

const gradient = clone(request);
gradient.candidateSeeds[0].paletteGovernance = {
  gradientUsed: true,
  gradientHues: ['blue', 'purple'],
  semanticRole: 'none',
  rationale: 'It looks modern.',
};
assert.throws(
  () => compileDirectionCandidates({ request: gradient, intent, knowledgeReceipt: knowledge }),
  /unjustified-blue-purple-gradient/,
);

const contained = clone(request);
contained.candidateSeeds[0].containerGovernance.maxContainmentDepth = 3;
assert.throws(
  () => compileDirectionCandidates({ request: contained, intent, knowledgeReceipt: knowledge }),
  /number-range/,
);

const metadata = clone(request);
metadata.candidateSeeds[0].mechanismRefs = ['project-product-structure', 'source-review-only'];
assert.throws(
  () => compileDirectionCandidates({ request: metadata, intent, knowledgeReceipt: knowledge }),
  /mechanism-ref-not-adoptable/,
);

const noProjectAnchor = clone(request);
noProjectAnchor.candidateSeeds.forEach((seed) => {
  seed.mechanismRefs = seed.mechanismRefs.filter((id) => id !== 'project-product-structure');
});
assert.throws(
  () => compileDirectionCandidates({ request: noProjectAnchor, intent, knowledgeReceipt: knowledge }),
  /project-authority-anchor-required/,
);

const retry = createDirectionRetryPlan(
  first.candidateSet,
  'Both candidates fail to express the project-specific task hierarchy with enough clarity.',
  ['Replace both macrostructure families.', 'Preserve the same content and behavior locks.'],
);
assert.equal(retry.status, 'retry-required');
assert.equal(retry.candidateSetDigest, designHubDigest(first.candidateSet));
assert.equal(retry.rejectedCandidateIds.length, 2);
console.log('design-hub direction synthesis selftest: PASS');
