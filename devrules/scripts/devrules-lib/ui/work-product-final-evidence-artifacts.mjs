import {
  artifactIdentities,
  basisTokens,
  blocker,
  currentStructuredArtifacts,
  evidenceClaimScope,
  resolvedText,
  unique,
} from './work-product-final-support.mjs';

export function buildQualifyingArtifactIndex(observations, spec, errors) {
  const refsByPath = new Map();
  const scopesByIdentity = new Map();
  const surfacesByIdentity = new Map();
  for (const [index, observation] of observations.entries()) {
    const surfaceIds = unique(observation.surfaceIds).filter(resolvedText);
    const artifacts = currentStructuredArtifacts(observation);
    if (surfaceIds.includes('*') && surfaceIds.length > 1) {
      errors.push(blocker(
        spec.mixedWildcardCode,
        `Passing ${spec.dimension} observation ${index} cannot mix the all-surface wildcard with concrete surface IDs.`,
        { surfaceIds },
      ));
    }
    validateQualifyingObservation(observation, index, artifacts, spec, errors);
    if (observation.method !== spec.method
      || !resolvedText(observation.command)
      || !surfaceIds.length
      || !artifacts.length
      || !basisTokens(observation).includes(spec.basisToken)) continue;

    const claimScope = evidenceClaimScope(observation);
    for (const artifact of artifacts) {
      const covered = refsByPath.get(artifact.reference) || new Set();
      for (const surfaceId of surfaceIds) covered.add(surfaceId);
      refsByPath.set(artifact.reference, covered);
      for (const identity of artifactIdentities(artifact)) {
        const scopes = scopesByIdentity.get(identity) || new Set();
        scopes.add(claimScope);
        scopesByIdentity.set(identity, scopes);
        const surfaces = surfacesByIdentity.get(identity) || new Set();
        for (const surfaceId of surfaceIds) surfaces.add(surfaceId);
        surfacesByIdentity.set(identity, surfaces);
      }
    }
  }
  for (const [identity, scopes] of scopesByIdentity) {
    if (scopes.size <= 1) continue;
    errors.push(blocker(
      spec.reuseCode,
      `${spec.dimension} evidence ${identity} is attached to conflicting claim scopes; collect distinct current proof or use one observation that explicitly names the complete shared scope.`,
      {
        evidenceRefs: [identity],
        surfaceIds: [...(surfacesByIdentity.get(identity) || [])].sort(),
      },
    ));
  }
  return { refsByPath };
}

export function artifactIndexCovers(refsByPath, surfaceId) {
  for (const covered of refsByPath.values()) {
    if (covered.has('*') || covered.has(surfaceId)) return true;
  }
  return false;
}

function validateQualifyingObservation(observation, index, artifacts, spec, errors) {
  if (observation.method !== spec.method) {
    errors.push(blocker(
      `ui_${spec.dimension}_evidence_method_invalid`,
      `Passing ${spec.dimension} observation ${index} must use ${spec.method}.`,
    ));
  }
  if (!String(observation.command || '').trim()) {
    errors.push(blocker(
      `ui_${spec.dimension}_evidence_command_missing`,
      `Passing ${spec.dimension} observation ${index} requires a repeatable command or bounded procedure.`,
    ));
  } else if (!resolvedText(observation.command)) {
    errors.push(blocker(
      `ui_${spec.dimension}_evidence_command_unresolved`,
      `Passing ${spec.dimension} observation ${index} cannot use a template placeholder as its command or procedure.`,
    ));
  }
  if (!artifacts.length) {
    errors.push(blocker(
      `ui_${spec.dimension}_evidence_artifact_invalid`,
      `Passing ${spec.dimension} observation ${index} requires a hash-bound current structured text/data artifact; images, videos, URLs, unsafe paths, and placeholders cannot prove this dimension.`,
    ));
  }
  if (!basisTokens(observation).includes(spec.basisToken)) {
    errors.push(blocker(
      `ui_${spec.dimension}_evidence_basis_incomplete`,
      `Passing ${spec.dimension} observation ${index} must record ${spec.basisToken}.`,
    ));
  }
}
