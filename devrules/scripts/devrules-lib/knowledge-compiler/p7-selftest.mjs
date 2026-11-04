#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { digestObject } from './contract.mjs';
import { PRIVATE_CANDIDATE_FILES, renderPrivateCandidateBundle } from './candidate-renderer.mjs';
import {
  applyComparativeEvaluationToBundle,
  buildComparativeEvaluation,
} from './comparative-evaluation.mjs';
import {
  createPrivateCatalogEntry,
  createPrivateKnowledgeCatalog,
  privateCatalogEntryFromCandidate,
  transitionPrivateCatalogEntry,
  validatePrivateCatalogEntry,
  validatePrivateKnowledgeCatalog,
} from './private-catalog.mjs';
import {
  evaluatePromotionEligibility,
  sealPromotionReviewReceipt,
} from './promotion-eligibility.mjs';

const D = (value) => digestObject(value);

function sourceSet(policy = {}) {
  return {
    schemaVersion: 1,
    sourceSetId: `source-set:${policy.sourceId || 'public-book'}`,
    portable: true,
    rawBytesEmbedded: false,
    sources: [{
      sourceId: `source:${policy.sourceId || 'book'}`,
      contentDigest: D(policy.sourceId || 'source-book'),
      mediaType: 'text/markdown',
      acquisitionMethod: 'supplied-local',
      rightsClass: policy.rightsClass || 'openly-licensed',
      confidentialityClass: policy.confidentialityClass || 'public',
      egressPolicy: policy.egressPolicy || 'explicit-provider-only',
      status: 'ready',
      portableRef: `sources/${policy.sourceId || 'book'}.md`,
      observedDate: '2026-09-01',
    }],
  };
}

function knowledgeIr(set, sourceBound = false) {
  const sourceId = set.sources[0].sourceId;
  return {
    schemaVersion: 1,
    irId: D(`ir-${sourceId}-${sourceBound}`),
    runId: D('run'),
    compilerDigest: D('compiler'),
    policyDigest: D('policy'),
    sourceIds: [sourceId],
    units: [{
      unitId: 'unit:one', sourceId, kind: 'chapter', ordinal: 0,
      contentDigest: D('unit-one'), title: 'Bounded work', sourceLocator: 'book/page-12',
    }],
    claims: [{
      claimId: 'claim:operating', claimType: 'compiler-inference',
      statement: 'Bound work intake and verify capacity before accepting more work.',
      supportingUnitIds: [], evidenceState: 'supported', operationalUse: 'core', limits: [],
    }],
    operationalization: {
      targetTasks: ['Bound overloaded work admission.'],
      triggers: ['A queue or worker pool can overload.'],
      inputs: ['Current capacity and latency budget.'],
      outputs: ['An admission decision and evidence.'],
      validations: ['Verify the queue cannot grow without bound.'],
      stopConditions: ['Stop if capacity or rights evidence is unknown.'],
    },
    governance: {
      sourceBound, generatedExecutablePresent: false, securityFindings: [],
      rightsFindings: [], allowedPromotionTargets: ['maintained-private'],
    },
    coverage: [{ unitId: 'unit:one', disposition: 'used-core' }],
  };
}

function verifiedCandidate(set, sourceBound = false) {
  const ir = knowledgeIr(set, sourceBound);
  const formationOutcome = sourceBound
    ? 'PRIVATE_SOURCE_BOUND_CANDIDATE'
    : 'GENERALIZED_OPERATIONAL_CANDIDATE';
  const plan = {
    schemaVersion: 1,
    planId: D(formationOutcome),
    formationOutcome,
    candidateClass: sourceBound ? 'source-bound-reference' : 'operational-procedure',
    sourceBound,
    targetTasks: [...ir.operationalization.targetTasks],
    triggers: [...ir.operationalization.triggers],
    files: [...PRIVATE_CANDIDATE_FILES],
    targetLane: 'private-candidate',
    promotionAuthorized: false,
    projectionAuthorized: false,
    publicationAuthorized: false,
  };
  const initial = renderPrivateCandidateBundle({
    sourceSet: set,
    knowledgeIr: ir,
    skillPlan: plan,
    identity: {
      skillId: sourceBound ? 'source-reference' : 'bounded-admission',
      displayName: sourceBound ? 'Source Reference' : 'Bounded Admission',
      description: 'Apply evidence-bound admission control.',
    },
    securityDecision: { state: 'pass', findings: [], generatedExecutableReviewed: true },
    rightsDecision: {
      state: 'pass',
      allowedLanes: ['private-candidate', 'maintained-private-review'],
      findings: [],
    },
  });
  const observations = [
    { metric: 'task correctness', state: 'pass', value: 1, evidenceRefs: ['test:p7-correctness'] },
    { metric: 'routing precision', state: 'pass', value: 1, evidenceRefs: ['test:p7-routing'] },
  ];
  const run = {
    taskFixtureIds: ['fixture:p7'], modelId: 'model:test',
    toolProfileDigest: D('tool'), sourceSetDigest: D('source-set'), observations,
  };
  const evaluation = buildComparativeEvaluation({
    candidatePackage: initial.candidatePackage,
    baseline: run,
    candidate: run,
    comparison: [
      { metric: 'task correctness', state: 'improved', evidenceRefs: ['test:p7-compare-correctness'] },
      { metric: 'routing precision', state: 'unchanged', evidenceRefs: ['test:p7-compare-routing'] },
    ],
    requiredMetrics: ['task correctness', 'routing precision'],
  });
  return {
    sourceSet: set,
    evaluation,
    bundle: applyComparativeEvaluationToBundle({
      bundle: initial,
      evaluation,
      requestVerification: true,
    }),
  };
}

function reviewedEntry(fixture, classification = 'private') {
  return transitionPrivateCatalogEntry(privateCatalogEntryFromCandidate({
    bundle: fixture.bundle,
    sourceSet: fixture.sourceSet,
    contentLocator: `private-candidate:${fixture.bundle.identity.skillId}/current`,
    classification,
    evidenceRefs: ['review:p7-candidate'],
  }), {
    state: 'eligible-for-promotion-review',
    evaluationId: fixture.evaluation.evaluationId,
    candidateBundleId: fixture.bundle.bundleId,
    generalizationReview: {
      state: 'pass', reviewedAt: '2026-09-01T10:00:00Z', reviewedBy: 'person:owner',
      provenanceExposure: 'bounded-cleared', rightsCleared: true, privateDataScan: true,
      evidenceRefs: ['review:p7-generalization'],
    },
    evidenceRefs: ['review:p7-promotion-intake'],
  });
}

function reviewReceipt(entry, destination = 'public-maintained-review', overrides = {}) {
  return sealPromotionReviewReceipt({
    reviewedAt: '2026-09-01T10:05:00Z', reviewedBy: 'person:owner',
    entryDigest: entry.recordDigest, candidateId: entry.candidateId,
    bundleId: entry.candidateBundleId, evaluationId: entry.evaluationId,
    destination, candidateReviewed: true, comparisonReviewed: true,
    rightsReviewed: true, privateDataReviewed: true, testsReviewed: true,
    existingOwnerReviewed: false, evidenceRefs: ['review:p7-owner', 'test:p7'],
    ...overrides,
  });
}

const publicFixture = verifiedCandidate(sourceSet());
const publicEntry = reviewedEntry(publicFixture);
assert.deepEqual(validatePrivateCatalogEntry(publicEntry), []);
assert.equal(publicEntry.authority.promote, false);
assert.equal(JSON.stringify(publicEntry).includes('/mnt/'), false);

const replayedPublicEntry = reviewedEntry(publicFixture);
assert.equal(replayedPublicEntry.recordDigest, publicEntry.recordDigest);
const retitledPublicEntry = createPrivateCatalogEntry({
  ...publicEntry,
  title: 'Bounded Admission Revised',
});
assert.notEqual(retitledPublicEntry.recordDigest, publicEntry.recordDigest);
const stalePublicEntry = JSON.parse(JSON.stringify(publicEntry));
stalePublicEntry.title = 'Tampered title';
assert.match(validatePrivateCatalogEntry(stalePublicEntry).join('\n'), /recordDigest is stale/i);

const mismatchedSourceSet = JSON.parse(JSON.stringify(publicFixture.sourceSet));
mismatchedSourceSet.sources[0].contentDigest = D('different-source');
assert.throws(() => privateCatalogEntryFromCandidate({
  bundle: publicFixture.bundle,
  sourceSet: mismatchedSourceSet,
  contentLocator: 'private-candidate:bounded-admission/current',
  classification: 'private',
  evidenceRefs: ['review:p7-candidate'],
}), /source digests are not bound/i);

const referenceEntry = createPrivateCatalogEntry({
  entryId: 'private-entry:reference-only', title: 'Reference Only',
  classification: 'confidential', sourceSetId: 'source-set:reference',
  sourceDigests: [D('reference-source')],
  sourcePolicies: [{
    sourceId: 'source:reference', rightsClass: 'third-party-copyrighted',
    confidentialityClass: 'internal', egressPolicy: 'local-only',
  }],
  formationOutcome: 'REFERENCE_PACKAGE', state: 'private-only',
  contentLocator: 'private-vault:reference-only',
  targetTasks: ['Look up source-bound reference material.'],
  tags: ['reference'], evidenceRefs: ['review:reference-only'],
});
const catalog = createPrivateKnowledgeCatalog({
  observedAt: '2026-09-01T10:01:00Z', entries: [publicEntry, referenceEntry],
});
assert.deepEqual(validatePrivateKnowledgeCatalog(catalog), []);
assert.equal(catalog.authority.readRawContent, false);
assert.deepEqual(catalog.entries.map((entry) => entry.entryId), [
  'private-entry:bounded-admission', 'private-entry:reference-only',
]);
assert.equal(createPrivateKnowledgeCatalog({
  observedAt: '2026-09-01T10:01:00Z', entries: [referenceEntry, publicEntry],
}).catalogDigest, catalog.catalogDigest);
const staleCatalog = JSON.parse(JSON.stringify(catalog));
staleCatalog.revision += 1;
assert.match(validatePrivateKnowledgeCatalog(staleCatalog).join('\n'), /catalogDigest is stale/i);

const eligible = evaluatePromotionEligibility({
  entry: publicEntry,
  candidateBundle: publicFixture.bundle,
  evaluation: publicFixture.evaluation,
  destination: 'public-maintained-review',
  reviewReceipt: reviewReceipt(publicEntry),
});
assert.equal(eligible.decision, 'ELIGIBLE_FOR_REVIEW');
assert.equal(eligible.authority.promote, false);
assert.equal(eligible.nextAuthority, 'existing-maintained-skill-governance');

const reviewedButNotEligible = privateCatalogEntryFromCandidate({
  bundle: publicFixture.bundle,
  sourceSet: publicFixture.sourceSet,
  contentLocator: 'private-candidate:bounded-admission/current',
  classification: 'private',
  generalizationReview: publicEntry.generalizationReview,
  evidenceRefs: ['review:p7-candidate'],
});
assert.equal(evaluatePromotionEligibility({
  entry: reviewedButNotEligible,
  candidateBundle: publicFixture.bundle,
  evaluation: publicFixture.evaluation,
  destination: 'public-maintained-review',
  reviewReceipt: reviewReceipt(reviewedButNotEligible),
}).decision, 'DEFER');

const explicitlyPrivate = transitionPrivateCatalogEntry(publicEntry, {
  state: 'private-only', evidenceRefs: ['review:p7-private-retention'],
});
assert.equal(evaluatePromotionEligibility({
  entry: explicitlyPrivate,
  candidateBundle: publicFixture.bundle,
  evaluation: publicFixture.evaluation,
  destination: 'public-maintained-review',
  reviewReceipt: reviewReceipt(explicitlyPrivate),
}).decision, 'PRIVATE_ONLY');

assert.equal(evaluatePromotionEligibility({
  entry: publicEntry,
  candidateBundle: publicFixture.bundle,
  evaluation: publicFixture.evaluation,
  destination: 'public-maintained-review',
  reviewReceipt: reviewReceipt(publicEntry, 'public-maintained-review', { rightsReviewed: false }),
}).decision, 'DEFER');
assert.equal(evaluatePromotionEligibility({
  entry: publicEntry,
  candidateBundle: publicFixture.bundle,
  evaluation: publicFixture.evaluation,
  destination: 'public-maintained-review',
  reviewReceipt: reviewReceipt(publicEntry, 'public-maintained-review', {
    entryDigest: D('stale-entry'),
  }),
}).decision, 'REJECT');

const privateFixture = verifiedCandidate(sourceSet({
  sourceId: 'private-book', rightsClass: 'third-party-copyrighted',
  confidentialityClass: 'internal', egressPolicy: 'local-only',
}), true);
const privateEntry = reviewedEntry(privateFixture, 'confidential');
assert.equal(evaluatePromotionEligibility({
  entry: privateEntry,
  candidateBundle: privateFixture.bundle,
  evaluation: privateFixture.evaluation,
  destination: 'public-maintained-review',
  reviewReceipt: reviewReceipt(privateEntry),
}).decision, 'PRIVATE_ONLY');

const revoked = transitionPrivateCatalogEntry(publicEntry, {
  state: 'revoked', evidenceRefs: ['review:p7-revocation'],
});
assert.equal(evaluatePromotionEligibility({
  entry: revoked,
  candidateBundle: publicFixture.bundle,
  evaluation: publicFixture.evaluation,
  destination: 'public-maintained-review',
  reviewReceipt: reviewReceipt(revoked),
}).decision, 'REJECT');

assert.throws(() => createPrivateCatalogEntry({
  ...referenceEntry, entryId: 'private-entry:bad-path', revision: 1,
  contentLocator: '/mnt/private/book',
}), /private locator/);
assert.throws(() => createPrivateKnowledgeCatalog({
  observedAt: '2026-09-01T10:01:00Z', entries: [publicEntry, publicEntry],
}), /duplicated/);
assert.throws(() => transitionPrivateCatalogEntry(revoked, {
  state: 'candidate-reviewed', evidenceRefs: ['review:p7-illegal-revival'],
}), /illegal private catalog transition/);
assert.throws(() => sealPromotionReviewReceipt({
  reviewedAt: '2026-09-01T10:05:00Z', reviewedBy: 'person:owner',
  entryDigest: publicEntry.recordDigest, candidateId: publicEntry.candidateId,
  bundleId: publicEntry.candidateBundleId, evaluationId: publicEntry.evaluationId,
  destination: 'public-maintained-review', candidateReviewed: true,
  comparisonReviewed: true, rightsReviewed: true, privateDataReviewed: true,
  testsReviewed: true, existingOwnerReviewed: false,
  evidenceRefs: ['artifact:/Users/example/private-review.json'],
}), /evidenceRefs is invalid/);

const here = path.dirname(fileURLToPath(import.meta.url));
for (const file of ['private-catalog.mjs', 'promotion-eligibility.mjs']) {
  const source = await fs.readFile(path.join(here, file), 'utf8');
  assert.equal(
    /from ['"]node:(?:fs|child_process|http|https|net|tls|dgram|worker_threads)['"]/.test(source),
    false,
    `${file} must remain a pure decision surface`,
  );
}

process.stdout.write('knowledge-compiler P7 private catalog and promotion eligibility selftest: PASS\n');
