import assert from 'node:assert/strict';

import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';
import { validateDesignReviewContract } from './devrules-lib/design-hub/critique-contract.mjs';
import {
  compileEvidenceBoundCritique,
  createRepairCyclePlan,
} from './devrules-lib/design-hub/critique.mjs';
import { reviewFixture } from './design-hub-review-fixtures.mjs';

const base = await reviewFixture();
try {
  const compile = (overrides = {}) => compileEvidenceBoundCritique({
    candidateSet: base.candidateSet,
    evidenceBundle: base.evidenceBundle,
    evidenceVerification: base.evidenceVerification,
    criticRegistry: base.criticRegistry,
    request: base.request,
    observationSet: base.observationSet,
    ...overrides,
  });

  const complete = compile();
  assert.equal(complete.status, 'complete');
  assert.equal(complete.critiqueBundle.criticalVetoes.length, 0);
  assert(complete.critiqueBundle.candidateEligibility.every(({ eligible }) => eligible));
  assert.equal('score' in complete.critiqueBundle, false);
  assert.equal(
    complete.critiqueBundle.evidenceVerificationDigest,
    designHubDigest(base.evidenceVerification),
  );
  assert(complete.critiqueBundle.deterministicChecks.some(({ id, status }) => (
    id === 'evidence-artifact-byte-verification' && status === 'pass'
  )));

  for (const verdict of ['pass', 'partial']) {
    for (const placeholder of [false, true]) {
      const observations = structuredClone(base.observationSet);
      const observation = observations.observations[0];
      const notObserved = {
        ...observation.findings[0],
        id: 'unobserved-placeholder',
        status: 'not-observed',
        evidenceRefs: [],
        finding: '',
      };
      observation.verdict = verdict;
      observation.findings = placeholder ? [notObserved] : [];
      const before = structuredClone(observations);
      assert.throws(
        () => compile({ observationSet: observations }),
        /observed-verdict-finding-required/,
      );
      assert.deepEqual(observations, before);

      const bundle = structuredClone(complete.critiqueBundle);
      bundle.candidateCritiques[0] = observation;
      assert.throws(
        () => validateDesignReviewContract('evidence-bound-critique-bundle', bundle),
        /observed-verdict-finding-required/,
      );

      observation.findings.push(structuredClone(base.observationSet.observations[0].findings[0]));
      assert.equal(compile({ observationSet: observations }).status, 'complete');
    }
  }

  const contradictory = structuredClone(base.observationSet);
  const candidateId = base.candidateSet.candidates[0].id;
  const productObservation = contradictory.observations.find(({ role, candidateId: id }) => (
    role === 'product-ia' && id === candidateId
  ));
  productObservation.findings[0].dimension = 'information-hierarchy';
  const typographyObservation = contradictory.observations.find(({ role, candidateId: id }) => (
    role === 'typography' && id === candidateId
  ));
  typographyObservation.verdict = 'partial';
  typographyObservation.findings[0] = {
    ...typographyObservation.findings[0],
    id: 'information-hierarchy-concern',
    dimension: 'information-hierarchy',
    polarity: 'concern',
    severity: 'minor',
    finding: 'The support content may precede part of the authentic primary task in this capture.',
    repairHypothesis: 'Move the authentic task evidence before supporting explanation.',
  };
  typographyObservation.largestResidualFamily = 'information-hierarchy';
  const contradictionResult = compile({ observationSet: contradictory });
  assert.equal(contradictionResult.critiqueBundle.contradictions.length, 1);
  assert.deepEqual(
    contradictionResult.critiqueBundle.contradictions[0].roles,
    ['product-ia', 'typography'],
  );
  assert.equal(contradictionResult.critiqueBundle.contradictions[0].status, 'unresolved');

  const vetoSet = structuredClone(base.observationSet);
  const vetoObservation = vetoSet.observations.find(({ role, candidateId: id }) => (
    role === 'accessibility' && id === candidateId
  ));
  vetoObservation.verdict = 'fail';
  vetoObservation.findings[0] = {
    ...vetoObservation.findings[0],
    id: 'keyboard-blocker',
    dimension: 'accessibility',
    polarity: 'concern',
    severity: 'critical',
    finding: 'The primary action is not reachable through the required keyboard path.',
    repairHypothesis: 'Restore a semantic focusable primary action and recapture keyboard evidence.',
    vetoClass: 'accessibility-blocker',
  };
  vetoObservation.largestResidualFamily = 'accessibility';
  const vetoResult = compile({ observationSet: vetoSet });
  assert.equal(vetoResult.status, 'blocked');
  assert.equal(vetoResult.critiqueBundle.criticalVetoes[0].overrideAllowed, false);
  assert.equal(vetoResult.critiqueBundle.candidateEligibility[0].eligible, false);
  const repair = createRepairCyclePlan(vetoResult.critiqueBundle, candidateId, 1);
  assert.equal(repair.scopePolicy, 'one-dominant-residual-family');
  assert.equal(repair.requiredFreshEvidence, true);
  assert.equal(repair.previousEvidenceBundleDigest, designHubDigest(base.evidenceBundle));

  const unauthorizedDimension = structuredClone(base.observationSet);
  unauthorizedDimension.observations[0].findings[0].dimension = 'asset-rights';
  assert.throws(
    () => compile({ observationSet: unauthorizedDimension }),
    /critic-dimension-not-authorized/,
  );

  const unauthorizedVeto = structuredClone(vetoSet);
  const artObservation = unauthorizedVeto.observations.find(({ role, candidateId: id }) => (
    role === 'art-direction' && id === candidateId
  ));
  artObservation.verdict = 'fail';
  artObservation.findings[0] = {
    ...artObservation.findings[0],
    id: 'art-veto-attempt',
    polarity: 'concern',
    severity: 'critical',
    finding: 'The composition is weak enough to require a redesign.',
    repairHypothesis: 'Recompose the primary surface and capture fresh evidence.',
    vetoClass: 'accessibility-blocker',
  };
  artObservation.largestResidualFamily = 'composition';
  assert.throws(
    () => compile({ observationSet: unauthorizedVeto }),
    /critic-veto-not-authorized/,
  );

  const degradedRequest = structuredClone(base.request);
  degradedRequest.visualObservationMode = 'unavailable';
  const visualRoles = new Set(base.criticRegistry.roles
    .filter(({ visualObservationRequired }) => visualObservationRequired)
    .map(({ id }) => id));
  const degradedObservations = structuredClone(base.observationSet);
  degradedObservations.requestDigest = designHubDigest(degradedRequest);
  for (const observation of degradedObservations.observations) {
    if (!visualRoles.has(observation.role)) continue;
    observation.verdict = 'not-observed';
    observation.findings = [];
    observation.largestResidualFamily = '';
    observation.limitations = ['visual-observation-runtime-unavailable'];
  }
  const degraded = compile({
    request: degradedRequest,
    observationSet: degradedObservations,
  });
  assert.equal(degraded.status, 'complete-with-not-observed');
  assert.deepEqual(
    degraded.critiqueBundle.roleCoverage.notObservedRoles.sort(),
    [...visualRoles].sort(),
  );

  const staleVerification = structuredClone(base.evidenceVerification);
  staleVerification.records[0].digest = `sha256:${'f'.repeat(64)}`;
  assert.throws(
    () => compile({ evidenceVerification: staleVerification }),
    /evidence-verification-record-binding|critique-request-binding/,
  );

  console.log('design-hub critique selftest: PASS');
} finally {
  await base.cleanup();
}
