import { moduleDigest } from './contract.mjs';

function capabilityIdentities(record) {
  return [...new Set((record?.capabilities || []).map(({ id, version }) => `${id}@${version}`))].sort();
}

function publicModuleMatch(module, capabilities, sourceMode) {
  const provided = new Set(module.manifest.provides.capabilities);
  const covered = capabilities.filter((identity) => provided.has(identity));
  return {
    moduleId: module.id,
    moduleRevision: module.revision,
    moduleDigest: module.digest,
    sourceMode,
    capabilityCoverage: {
      requested: capabilities.length,
      covered: covered.length,
      complete: capabilities.length > 0 && covered.length === capabilities.length,
      identities: covered,
    },
    lifecycleImplementationId: module.manifest.lifecycle?.implementationId || null,
  };
}

export function matchExternalAdoptionToModules(catalog, record) {
  const capabilities = capabilityIdentities(record);
  const canonicalSource = String(record?.source?.canonical || '');
  const sourceIdentity = String(record?.source?.identity || '');
  const exact = catalog.modules.filter(({ manifest }) => manifest.origin.source === canonicalSource);
  const compatible = catalog.modules.filter(({ manifest }) => (
    !exact.some(({ id }) => id === manifest.id)
    && manifest.compatibility.supersedes.includes(sourceIdentity)
  ));
  const sourceMatches = [
    ...exact.map((module) => publicModuleMatch(module, capabilities, 'exact-reviewed-source')),
    ...compatible.map((module) => publicModuleMatch(module, capabilities, 'compatible-source-identity')),
  ];
  const capabilityOwnerIds = [...new Set(capabilities.map((identity) => catalog.graph.capabilityOwners.get(identity)).filter(Boolean))].sort();
  const completeExact = sourceMatches.filter(({ sourceMode, capabilityCoverage }) => (
    sourceMode === 'exact-reviewed-source' && capabilityCoverage.complete
  ));
  const completeCompatible = sourceMatches.filter(({ sourceMode, capabilityCoverage }) => (
    sourceMode === 'compatible-source-identity' && capabilityCoverage.complete
  ));
  let status;
  if (completeExact.length === 1) status = 'matched-shared-module';
  else if (completeExact.length > 1) status = 'ambiguous-shared-module';
  else if (completeCompatible.length) status = 'source-revision-mismatch';
  else if (capabilityOwnerIds.length) status = 'existing-capability-owner';
  else status = 'no-shared-module';
  const semantic = {
    adoptionId: record?.id || null,
    sourceIdentity,
    capabilities,
    catalogDigest: catalog.digest,
    status,
    sourceMatches,
    capabilityOwnerIds,
  };
  return {
    schemaVersion: 1,
    status,
    catalogDigest: catalog.digest,
    adoptionId: record?.id || null,
    sourceIdentity,
    capabilities,
    sourceMatches,
    capabilityOwnerIds,
    matchedModule: status === 'matched-shared-module' ? completeExact[0] : null,
    promotionAuthorized: false,
    replacementRuntimeAttributionAllowed: false,
    nextLane: status === 'matched-shared-module'
      ? 'capability lifecycle inventory/review with exact module and runtime identity'
      : 'devrules evolution collect + workflows/devrules-evolution-review.md',
    bridgeDigest: moduleDigest(semantic),
  };
}
