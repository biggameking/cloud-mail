import {
  HIGH_MATURITY,
  PERFORMANCE_METHOD,
  SEMANTIC_METHOD,
  blocker,
  dedupe,
  isClassifiedBoundary,
  isRecord,
} from './work-product-final-support.mjs';
import {
  validateEvidenceScope,
  validateObservationContext,
  validateReviewBoundary,
  validateRuntimeBoundary,
} from './work-product-final-evidence-context.mjs';
import {
  artifactIndexCovers,
  buildQualifyingArtifactIndex,
} from './work-product-final-evidence-artifacts.mjs';
import { validateSemanticCheckBindings } from './work-product-final-evidence-checks.mjs';

export function validateUiFinalEvidenceBoundary(evidence, contract, options = {}) {
  if (!evidence || !isClassifiedBoundary(contract)) return [];
  if (!isRecord(evidence)) {
    return [blocker(
      'ui_final_evidence_shape_invalid',
      'Classified UI final validation requires an object runtime-evidence record.',
    )];
  }

  const errors = [];
  const observations = Array.isArray(evidence.observations) ? evidence.observations : [];
  const semanticChecks = Array.isArray(evidence.semanticChecks) ? evidence.semanticChecks : [];
  const policies = Array.isArray(contract?.surfacePolicies)
    ? contract.surfacePolicies.filter(isRecord)
    : [];
  const declaredSurfaceIds = new Set(
    policies.map(({ surfaceId }) => String(surfaceId || '').trim()).filter(Boolean),
  );

  if (!Array.isArray(evidence.observations)) {
    errors.push(blocker(
      'ui_final_observations_shape_invalid',
      'Classified UI final validation requires observations to be an array.',
    ));
  }
  if (!Array.isArray(evidence.semanticChecks)) {
    errors.push(blocker(
      'ui_final_semantic_checks_shape_invalid',
      'Classified UI final validation requires semanticChecks to be an array.',
    ));
  }

  const evidenceScope = validateEvidenceScope(evidence.scope, declaredSurfaceIds, errors);
  const validObservations = observations.flatMap((observation, index) => {
    if (isRecord(observation)) return [observation];
    errors.push(blocker(
      'ui_final_observation_shape_invalid',
      `observations[${index}] must be an object.`,
    ));
    return [];
  });
  const passing = validObservations.filter(({ result }) => result === 'pass');
  const semantic = passing.filter(({ dimension }) => dimension === 'semantic');
  const performance = passing.filter(({ dimension }) => dimension === 'performance');

  if (passing.length) errors.push(...validateReviewBoundary(evidence.review));
  errors.push(...validateObservationContext(passing, declaredSurfaceIds, evidenceScope));
  errors.push(...validateRuntimeBoundary(evidence.runtime, passing, semantic));

  const semanticIndex = buildQualifyingArtifactIndex(semantic, {
    dimension: 'semantic',
    method: SEMANTIC_METHOD,
    basisToken: 'rendered_product_semantics',
    reuseCode: 'ui_semantic_evidence_reused_across_surfaces',
    mixedWildcardCode: 'ui_semantic_evidence_surface_scope_mixed_wildcard',
  }, errors);
  const performanceIndex = buildQualifyingArtifactIndex(performance, {
    dimension: 'performance',
    method: PERFORMANCE_METHOD,
    basisToken: 'target_budget_pass',
    reuseCode: 'ui_performance_evidence_reused_across_surfaces',
    mixedWildcardCode: 'ui_performance_evidence_surface_scope_mixed_wildcard',
  }, errors);
  const checks = validateSemanticCheckBindings(
    semanticChecks,
    semanticIndex.refsByPath,
    declaredSurfaceIds,
    errors,
  );

  if (options.requireCoverage === true) {
    for (const policy of policies) {
      const surfaceId = String(policy.surfaceId || '').trim();
      const check = checks.get(surfaceId);
      if (!check || check.result !== 'pass') {
        errors.push(blocker(
          'ui_semantic_surface_not_finally_verified',
          `Surface ${surfaceId || '<unknown>'} lacks a passing semantic check bound to current qualifying evidence.`,
          { surfaceIds: surfaceId ? [surfaceId] : [] },
        ));
      }
    }
  }

  if (options.requireCoverage === true && HIGH_MATURITY.has(contract?.workProduct?.maturity)) {
    for (const policy of policies) {
      const surfaceId = String(policy.surfaceId || '').trim();
      if (!artifactIndexCovers(performanceIndex.refsByPath, surfaceId)) {
        errors.push(blocker(
          'ui_high_maturity_performance_evidence_missing',
          `Surface ${surfaceId || '<unknown>'} requires current qualifying performance evidence before release-candidate or production UI approval.`,
          { surfaceIds: surfaceId ? [surfaceId] : [] },
        ));
      }
    }
  }

  return dedupe(errors);
}
