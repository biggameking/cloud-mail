import {
  MEDIA_ARTIFACT,
  STRUCTURED_ARTIFACT,
  blocker,
  canonicalEvidenceRef,
  isRecord,
  resolvedEvidenceRef,
  resolvedText,
  unique,
} from './work-product-final-support.mjs';

export function validateSemanticCheckBindings(
  checksInput,
  currentSemanticRefs,
  declaredSurfaceIds,
  errors,
) {
  const checks = new Map();
  for (const [index, check] of checksInput.entries()) {
    if (!isRecord(check)) {
      errors.push(blocker(
        'ui_final_semantic_check_shape_invalid',
        `semanticChecks[${index}] must be an object.`,
      ));
      continue;
    }
    const surfaceId = String(check.surfaceId || '').trim();
    if (!surfaceId || surfaceId === '*' || !resolvedText(surfaceId) || checks.has(surfaceId)) {
      errors.push(blocker(
        'ui_semantic_check_identity_invalid',
        'Semantic checks require one unique resolved concrete affected surfaceId.',
        { surfaceIds: surfaceId ? [surfaceId] : [] },
      ));
      continue;
    }
    checks.set(surfaceId, check);
    if (declaredSurfaceIds.size && !declaredSurfaceIds.has(surfaceId)) {
      errors.push(blocker(
        'ui_semantic_check_outside_contract',
        `Semantic check ${surfaceId} is outside the current task contract.`,
        { surfaceIds: [surfaceId] },
      ));
    }
    if (check.result !== 'pass') continue;
    const references = Array.isArray(check.evidenceRefs) ? unique(check.evidenceRefs) : [];
    if (!references.length) {
      errors.push(blocker(
        'ui_semantic_check_current_reference_missing',
        `Semantic check ${surfaceId} requires a current structured semantic artifact reference.`,
        { surfaceIds: [surfaceId] },
      ));
      continue;
    }
    for (const rawReference of references) {
      const reference = canonicalEvidenceRef(rawReference);
      if (!resolvedEvidenceRef(rawReference)
        || !STRUCTURED_ARTIFACT.test(reference)
        || MEDIA_ARTIFACT.test(reference)) {
        errors.push(blocker(
          'ui_semantic_check_current_reference_invalid',
          `Semantic check ${surfaceId} requires a safe repository-relative structured current evidence reference.`,
          { surfaceIds: [surfaceId], evidenceRefs: [rawReference] },
        ));
      }
      if (MEDIA_ARTIFACT.test(reference)) {
        errors.push(blocker(
          'ui_semantic_check_visual_only_reference',
          `Semantic check ${surfaceId} cannot use an image or video as its current semantic proof.`,
          { surfaceIds: [surfaceId], evidenceRefs: [rawReference] },
        ));
      }
      const covered = currentSemanticRefs.get(reference);
      if (!covered || (!covered.has(surfaceId) && !covered.has('*'))) {
        errors.push(blocker(
          'ui_semantic_evidence_surface_mismatch',
          `Semantic evidence ${rawReference} does not come from qualifying current semantic proof covering ${surfaceId}.`,
          { surfaceIds: [surfaceId], evidenceRefs: [rawReference] },
        ));
      }
    }
  }
  return checks;
}
