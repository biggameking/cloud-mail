import assert from 'node:assert/strict';
import {
  deriveCurrentUiClaimCeiling,
  validateUiFinalBoundary,
  validateUiFinalEvidenceBoundary,
} from './work-product-final-gates.mjs';
import {
  SHA_A,
  codes,
  contract,
  evidence,
  performanceObservation,
  runtime,
  semanticCheck,
  semanticObservation,
} from './work-product-final-test-fixtures.mjs';

export function runFinalEvidenceCases() {
  assert.deepEqual(validateUiFinalEvidenceBoundary(evidence(), contract(), { requireCoverage: true }), []);
  assert.deepEqual(validateUiFinalBoundary(contract(), evidence(), { requireCoverage: true }), []);
  assert.equal(deriveCurrentUiClaimCeiling(contract(), evidence(), {
    approvalReady: true,
    requireCoverage: true,
  }).maximum, 'affected_surface_runtime_verified');

  const screenshot = evidence({
    observations: [semanticObservation({
      method: 'rendered_capture',
      command: '',
      evidence: 'artifacts/page.png',
      evidenceSha256: SHA_A,
    })],
    semanticChecks: [semanticCheck({ evidenceRefs: ['artifacts/page.png'] })],
  });
  const screenshotCodes = codes(validateUiFinalEvidenceBoundary(screenshot, contract(), { requireCoverage: true }));
  for (const code of [
    'ui_semantic_evidence_method_invalid',
    'ui_semantic_evidence_command_missing',
    'ui_semantic_evidence_artifact_invalid',
    'ui_semantic_check_visual_only_reference',
  ]) assert(screenshotCodes.has(code));
  assert.equal(deriveCurrentUiClaimCeiling(contract(), screenshot, {
    approvalReady: true,
    requireCoverage: true,
  }).maximum, 'implementation_progress');

  const placeholderRuntime = evidence({
    runtime: Object.fromEntries(Object.keys(runtime).map((field) => [field, `replace-with-${field}`])),
  });
  assert(codes(validateUiFinalEvidenceBoundary(placeholderRuntime, contract(), { requireCoverage: true }))
    .has('semantic_runtime_identity_unresolved'));

  const failedFreshness = evidence({ runtime: { ...runtime, staleInstanceCheck: 'not checked' } });
  assert(codes(validateUiFinalEvidenceBoundary(failedFreshness, contract(), { requireCoverage: true }))
    .has('ui_runtime_freshness_check_not_passed'));

  const missingBasis = evidence({ observations: [semanticObservation({ basis: 'non_live_data_disclosed' })] });
  assert(codes(validateUiFinalEvidenceBoundary(missingBasis, contract(), { requireCoverage: true }))
    .has('ui_semantic_evidence_basis_incomplete'));

  const unsafe = evidence({
    observations: [semanticObservation({ evidence: 'artifacts/../escape.semantic.json' })],
    semanticChecks: [semanticCheck({ evidenceRefs: ['artifacts/../escape.semantic.json'] })],
  });
  const unsafeCodes = codes(validateUiFinalEvidenceBoundary(unsafe, contract(), { requireCoverage: true }));
  assert(unsafeCodes.has('ui_semantic_evidence_artifact_invalid'));
  assert(unsafeCodes.has('ui_semantic_check_current_reference_invalid'));

  const externalUrl = evidence({
    observations: [semanticObservation({ evidence: 'https://example.com/current.semantic.json' })],
    semanticChecks: [semanticCheck({ evidenceRefs: ['https://example.com/current.semantic.json'] })],
  });
  assert(codes(validateUiFinalEvidenceBoundary(externalUrl, contract(), { requireCoverage: true }))
    .has('ui_semantic_evidence_artifact_invalid'));

  const mixedWildcard = evidence({
    scope: { coverageMode: 'all_discovered_surfaces', surfaceIds: ['*'] },
    observations: [semanticObservation({ surfaceIds: ['*', 'surface.user'] })],
  });
  assert(codes(validateUiFinalEvidenceBoundary(mixedWildcard, contract(), { requireCoverage: true }))
    .has('ui_semantic_evidence_surface_scope_mixed_wildcard'));

  const outOfScope = evidence({ observations: [semanticObservation({ surfaceIds: ['surface.other'] })] });
  assert(codes(validateUiFinalEvidenceBoundary(outOfScope, contract(), { requireCoverage: true }))
    .has('ui_evidence_observation_outside_contract'));

  const duplicateChecks = evidence({ semanticChecks: [semanticCheck(), semanticCheck()] });
  assert(codes(validateUiFinalEvidenceBoundary(duplicateChecks, contract(), { requireCoverage: true }))
    .has('ui_semantic_check_identity_invalid'));

  const releaseContract = contract({
    workProduct: { ...contract().workProduct, maturity: 'release_candidate' },
    completionClaim: {
      requested: 'release_candidate_surface_verified',
      rationale: 'The affected release-candidate surface passed current semantic and performance evidence on the declared target.',
    },
  });
  assert(codes(validateUiFinalEvidenceBoundary(evidence(), releaseContract, { requireCoverage: true }))
    .has('ui_high_maturity_performance_evidence_missing'));
  const releaseEvidence = evidence({ observations: [semanticObservation(), performanceObservation()] });
  assert.deepEqual(validateUiFinalEvidenceBoundary(releaseEvidence, releaseContract, { requireCoverage: true }), []);

  const reusedPerformance = evidence({
    observations: [
      semanticObservation(),
      performanceObservation(),
      performanceObservation({ state: 'error', evidence: 'artifacts/other-performance.json' }),
    ],
  });
  assert(codes(validateUiFinalEvidenceBoundary(reusedPerformance, releaseContract, { requireCoverage: true }))
    .has('ui_performance_evidence_reused_across_surfaces'));

  const malformed = evidence({
    observations: { dimension: 'semantic' },
    semanticChecks: { surfaceId: 'surface.user' },
  });
  const malformedCodes = codes(validateUiFinalEvidenceBoundary(malformed, contract(), { requireCoverage: true }));
  assert(malformedCodes.has('ui_final_observations_shape_invalid'));
  assert(malformedCodes.has('ui_final_semantic_checks_shape_invalid'));
}
