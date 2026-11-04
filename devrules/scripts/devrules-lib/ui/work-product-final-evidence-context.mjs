import { stableJson } from './support.mjs';
import {
  OBSERVATION_CONTEXT_FIELDS,
  REVIEW_FIELDS,
  RUNTIME_BOUND_DIMENSIONS,
  RUNTIME_FIELDS,
  blocker,
  freshnessCheckPassed,
  isRecord,
  resolvedNarrative,
  resolvedText,
  resolvedValue,
  unique,
} from './work-product-final-support.mjs';

export function validateEvidenceScope(scope, declaredSurfaceIds, errors) {
  if (scope == null) return null;
  if (!isRecord(scope)) {
    errors.push(blocker(
      'ui_final_evidence_scope_shape_invalid',
      'UI evidence scope must be an object when supplied.',
    ));
    return null;
  }
  const coverageMode = String(scope.coverageMode || '').trim();
  const surfaceIds = Array.isArray(scope.surfaceIds)
    ? unique(scope.surfaceIds).filter(resolvedText)
    : [];
  if (!Array.isArray(scope.surfaceIds)) {
    errors.push(blocker(
      'ui_final_evidence_scope_surface_ids_shape_invalid',
      'UI evidence scope surfaceIds must be an array.',
    ));
  }
  if (surfaceIds.includes('*') && surfaceIds.length > 1) {
    errors.push(blocker(
      'ui_evidence_scope_mixed_wildcard',
      'UI evidence scope cannot mix the all-surface wildcard with concrete surface IDs.',
      { surfaceIds },
    ));
  }
  if (coverageMode === 'explicit') {
    if (!surfaceIds.length || surfaceIds.includes('*')) {
      errors.push(blocker(
        'ui_explicit_evidence_scope_invalid',
        'Explicit UI evidence scope requires concrete affected surface IDs and cannot use the all-surface wildcard.',
        { surfaceIds },
      ));
    }
  } else if (coverageMode === 'all_discovered_surfaces') {
    if (stableJson(surfaceIds) !== stableJson(['*'])) {
      errors.push(blocker(
        'ui_all_surface_evidence_scope_invalid',
        'All-discovered-surfaces evidence scope must use exactly surfaceIds: ["*"].',
        { surfaceIds },
      ));
    }
  } else if (coverageMode) {
    errors.push(blocker(
      'ui_evidence_scope_mode_invalid',
      'UI evidence scope coverageMode must be explicit or all_discovered_surfaces.',
    ));
  }
  const unknown = surfaceIds.filter((surfaceId) => (
    surfaceId !== '*' && declaredSurfaceIds.size && !declaredSurfaceIds.has(surfaceId)
  ));
  if (unknown.length) {
    errors.push(blocker(
      'ui_evidence_scope_outside_contract',
      'UI evidence scope references surfaces outside the current task contract.',
      { surfaceIds: unknown },
    ));
  }
  return { coverageMode, surfaceIds };
}

export function validateObservationContext(observations, declaredSurfaceIds, evidenceScope) {
  const errors = [];
  const explicitScope = evidenceScope?.coverageMode === 'explicit'
    ? new Set(evidenceScope.surfaceIds)
    : null;
  for (const [index, observation] of observations.entries()) {
    const unresolvedContext = OBSERVATION_CONTEXT_FIELDS.filter(
      (field) => !resolvedValue(observation[field]),
    );
    if (unresolvedContext.length) {
      errors.push(blocker(
        'ui_evidence_observation_context_unresolved',
        `Passing observation ${index} requires resolved platform, state, viewport/device, appearance, and locale context.`,
        { fields: unresolvedContext },
      ));
    }
    const surfaceIds = unique(observation.surfaceIds).filter(resolvedText);
    if (!Array.isArray(observation.surfaceIds) || !surfaceIds.length) {
      errors.push(blocker(
        'ui_evidence_observation_scope_unresolved',
        `Passing observation ${index} requires resolved surfaceIds[].`,
      ));
      continue;
    }
    if (surfaceIds.includes('*') && surfaceIds.length > 1) {
      const code = observation.dimension === 'semantic'
        ? 'ui_semantic_evidence_surface_scope_mixed_wildcard'
        : observation.dimension === 'performance'
          ? 'ui_performance_evidence_surface_scope_mixed_wildcard'
          : 'ui_evidence_observation_scope_mixed_wildcard';
      errors.push(blocker(
        code,
        `Passing ${observation.dimension || 'UI'} observation ${index} cannot mix the all-surface wildcard with concrete surface IDs.`,
        { surfaceIds },
      ));
    }
    const unknown = surfaceIds.filter((surfaceId) => (
      surfaceId !== '*' && declaredSurfaceIds.size && !declaredSurfaceIds.has(surfaceId)
    ));
    if (unknown.length) {
      errors.push(blocker(
        'ui_evidence_observation_outside_contract',
        `Passing observation ${index} references surfaces outside the current task contract.`,
        { surfaceIds: unknown },
      ));
    }
    if (explicitScope) {
      const outside = surfaceIds.filter((surfaceId) => (
        surfaceId === '*' || !explicitScope.has(surfaceId)
      ));
      if (outside.length) {
        errors.push(blocker(
          'ui_evidence_observation_exceeds_declared_scope',
          `Passing observation ${index} exceeds the explicit affected-surface evidence scope.`,
          { surfaceIds: outside },
        ));
      }
    }
    if (observation.command && !resolvedText(observation.command)) {
      errors.push(blocker(
        'ui_evidence_observation_command_unresolved',
        `Passing observation ${index} cannot use a template placeholder as its command or procedure.`,
      ));
    }
  }
  return errors;
}

export function validateRuntimeBoundary(runtime, passingObservations, passingSemantic) {
  const runtimeBound = passingObservations.filter(
    ({ dimension }) => RUNTIME_BOUND_DIMENSIONS.has(dimension),
  );
  if (!runtimeBound.length) return [];

  const errors = [];
  const missing = RUNTIME_FIELDS.filter(
    (field) => !String(runtime?.[field] || '').trim(),
  );
  const unresolved = RUNTIME_FIELDS.filter((field) => {
    const value = String(runtime?.[field] || '').trim();
    return value && !resolvedText(value);
  });
  if (missing.length) {
    errors.push(blocker(
      passingSemantic.length ? 'semantic_runtime_identity_incomplete' : 'runtime_identity_incomplete',
      'Passing UI evidence must identify the actual target, revision, artifact, process, instance, capture source, stale-instance check, and restart result.',
      { fields: missing },
    ));
  }
  if (unresolved.length) {
    errors.push(blocker(
      passingSemantic.length ? 'semantic_runtime_identity_unresolved' : 'runtime_identity_unresolved',
      'Passing UI evidence cannot use template placeholders as runtime identity.',
      { fields: unresolved },
    ));
  }
  for (const field of ['staleInstanceCheck', 'restartCheck']) {
    const value = String(runtime?.[field] || '').trim();
    if (value && resolvedText(value) && !freshnessCheckPassed(value)) {
      errors.push(blocker(
        'ui_runtime_freshness_check_not_passed',
        `Passing UI evidence requires ${field} to record an explicit passing result.`,
        { fields: [field] },
      ));
    }
  }
  return errors;
}

export function validateReviewBoundary(review) {
  if (!isRecord(review)) {
    return [blocker(
      'ui_final_review_shape_invalid',
      'Passing UI observations require an object quality-review record.',
    )];
  }
  const errors = [];
  const unresolved = REVIEW_FIELDS.filter((field) => (
    !resolvedNarrative(review[field], { reviewText: true })
  ));
  if (unresolved.length) {
    errors.push(blocker(
      'ui_quality_review_placeholders_present',
      'UI evidence cannot use missing, generic, or template review identities and reasoning.',
      { fields: unresolved },
    ));
  }
  if (!Array.isArray(review.contradictions)) {
    errors.push(blocker(
      'ui_quality_review_contradictions_shape_invalid',
      'UI quality review contradictions must be an array.',
      { fields: ['contradictions'] },
    ));
  }
  return errors;
}
