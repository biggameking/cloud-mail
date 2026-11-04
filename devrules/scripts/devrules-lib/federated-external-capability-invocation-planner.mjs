import {
  capabilityIdentity,
  externalCapabilityProtocolDigest,
  sealExternalCapabilityRecord,
  timestamp,
  validateAdapterCatalog,
  validateCapabilityRequest,
  validateDomainBindingCatalog,
  validateInvocationPlan,
  validateMatchPlan,
  zeroExternalCapabilityAuthority,
} from './federated-external-capability-contract.mjs';
import {
  projectAdoptionDigest,
  projectAdoptionIsActive,
  validateProjectAdoptionRegistryForFederation,
} from './federated-external-capability-resolver-primitives.mjs';

function minTimestamp(values) {
  return new Date(Math.min(...values.map((value) => Date.parse(value)))).toISOString();
}

export function createFederatedExternalCapabilityInvocationPlan({
  request,
  matchPlan,
  projectAdoptionRegistry,
  bindingCatalog,
  adapterCatalog,
  inputRefs,
  outputWorkspaceRef,
  now = new Date().toISOString(),
  ttlSeconds = 900,
}) {
  timestamp(now, 'invocation planner.now');
  validateCapabilityRequest(request);
  validateMatchPlan(matchPlan);
  validateDomainBindingCatalog(bindingCatalog);
  validateAdapterCatalog(adapterCatalog);
  const adoptionIssues = validateProjectAdoptionRegistryForFederation(projectAdoptionRegistry);
  if (adoptionIssues.length) throw new Error('project adoption registry is invalid');
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 86400) {
    throw new Error('ttlSeconds must be an integer between 1 and 86400');
  }
  if (!['READY', 'READY_DEGRADED'].includes(matchPlan.status) || !matchPlan.selected) {
    throw new Error('invocation planning requires a READY or READY_DEGRADED match');
  }
  if (matchPlan.requestDigest !== request.digest) throw new Error('match plan does not bind the request');
  if (matchPlan.projectRef !== request.projectRef
    || projectAdoptionRegistry.projectRef !== request.projectRef) {
    throw new Error('project identity drifted');
  }
  if (matchPlan.adoptionRegistryDigest !== projectAdoptionRegistry.digest) {
    throw new Error('project adoption registry drifted');
  }
  if (Date.parse(request.expiresAt) <= Date.parse(now)) {
    throw new Error('capability request is expired');
  }

  const selected = matchPlan.selected;
  const adoption = projectAdoptionRegistry.adoptions.find((entry) => (
    entry.id === selected.adoptionId
  ));
  const binding = bindingCatalog.bindings.find((entry) => entry.id === selected.bindingId);
  const adapter = adapterCatalog.adapters.find((entry) => entry.id === selected.adapterId);
  if (!adoption || !binding || !adapter) {
    throw new Error('selected adoption, binding, or adapter is unavailable');
  }
  if (!projectAdoptionIsActive(adoption)) throw new Error('selected project adoption is not active');
  if (projectAdoptionDigest(adoption) !== selected.adoptionDigest) {
    throw new Error('selected project adoption drifted');
  }
  if (adoption.projectRef !== request.projectRef || adoption.host !== request.host) {
    throw new Error('selected project adoption identity drifted');
  }
  if (adoption.source.contentDigest !== selected.sourceDigest) {
    throw new Error('selected project adoption source drifted');
  }
  if (!adoption.capabilities.some((entry) => (
    entry.id === request.capability.id && entry.version === request.capability.version
  ))) {
    throw new Error('selected project adoption capability drifted');
  }
  if (binding.providerRef !== selected.providerRef || adapter.providerRef !== selected.providerRef) {
    throw new Error('selected Provider identity drifted');
  }
  if (binding.sourceDigest !== selected.sourceDigest || adapter.sourceDigest !== selected.sourceDigest) {
    throw new Error('selected source digest drifted');
  }
  if (capabilityIdentity(binding.capability) !== capabilityIdentity(request.capability)
    || capabilityIdentity(adapter.capability) !== capabilityIdentity(request.capability)) {
    throw new Error('selected capability drifted');
  }
  if (binding.state === 'candidate' || adapter.status !== 'conformant') {
    throw new Error('selected binding or adapter is not active');
  }

  const ttlExpiry = new Date(Date.parse(now) + ttlSeconds * 1000).toISOString();
  const expiresAt = minTimestamp([
    ttlExpiry,
    request.expiresAt,
    binding.expiresAt,
    adapter.conformance.expiresAt,
  ].filter(Boolean));
  if (Date.parse(expiresAt) <= Date.parse(now)) {
    throw new Error('invocation plan would already be expired');
  }

  const adoptionDigest = projectAdoptionDigest(adoption);
  const bindingDigest = externalCapabilityProtocolDigest(binding);
  const adapterDigest = externalCapabilityProtocolDigest(adapter);
  const identityDigest = externalCapabilityProtocolDigest({
    requestDigest: request.digest,
    projectRef: request.projectRef,
    adoptionRegistryDigest: projectAdoptionRegistry.digest,
    adoptionDigest,
    providerRef: selected.providerRef,
    sourceDigest: selected.sourceDigest,
    bindingDigest,
    adapterDigest,
    inputRefs,
    outputWorkspaceRef,
    createdAt: now,
    expiresAt,
  });
  const plan = sealExternalCapabilityRecord({
    schemaVersion: 1,
    recordType: 'devrules-external-capability-invocation-plan',
    id: `invocation-plan:${identityDigest.slice('sha256:'.length, 'sha256:'.length + 32)}`,
    requestDigest: request.digest,
    projectRef: request.projectRef,
    adoptionRegistryDigest: projectAdoptionRegistry.digest,
    adoptionId: adoption.id,
    adoptionDigest,
    providerRef: selected.providerRef,
    sourceDigest: selected.sourceDigest,
    bindingId: binding.id,
    bindingDigest,
    adapterId: adapter.id,
    adapterDigest,
    capability: structuredClone(request.capability),
    inputRefs: [...inputRefs],
    outputWorkspaceRef,
    permissions: structuredClone(request.permissions),
    budget: structuredClone(request.budget),
    evidenceRequired: [...request.evidenceRequired],
    authority: zeroExternalCapabilityAuthority(),
    createdAt: now,
    expiresAt,
  });
  validateInvocationPlan(plan);
  return plan;
}
