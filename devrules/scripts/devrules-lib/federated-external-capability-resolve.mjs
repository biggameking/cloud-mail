import {
  capabilityIdentity,
  sealExternalCapabilityRecord,
  timestamp,
  validateAdapterCatalog,
  validateCapabilityRequest,
  validateDomainBindingCatalog,
  validateMatchPlan,
  validateRealizationCatalog,
  zeroExternalCapabilityAuthority,
} from './federated-external-capability-contract.mjs';
import {
  aggregateMatchStatus,
  budgetWithin,
  candidateSort,
  capabilityMatches,
  containsAll,
  expired,
  externalCapabilityOfferDigest,
  finalCandidateStatus,
  findProjectAdoption,
  intersects,
  permissionsCover,
  permissionsWithin,
  projectAdoptionDigest,
  projectAdoptionDisposition,
  uniqueReasons,
  validateProjectAdoptionRegistryForFederation,
  validateProviderCatalogForFederation,
} from './federated-external-capability-resolver-primitives.mjs';

function baseCandidate(provider, adoption = null, binding = null, adapter = null) {
  return {
    providerRef: provider.id,
    adoptionId: adoption?.id ?? null,
    adoptionDigest: adoption ? projectAdoptionDigest(adoption) : null,
    bindingId: binding?.id ?? null,
    adapterId: adapter?.id ?? null,
    sourceDigest: provider.source?.contentDigest ?? null,
    status: 'BLOCKED',
    degraded: false,
    reasons: [],
  };
}

function addProviderOfferChecks({ provider, offer, request, now, blocked, review, degraded }) {
  if (provider.source?.pinned !== true || provider.source?.immutable !== true) {
    blocked.push('provider.source.not-immutable');
  }
  if (!provider.source?.contentDigest) review.push('provider.source.digest-missing');
  if (!provider.compatibility?.hosts?.includes(request.host)) blocked.push('provider.host.unsupported');
  if (request.useCase && offer.excludedUseCases.includes(request.useCase)) {
    blocked.push('offer.use-case.excluded');
  } else if (request.useCase && !offer.useCases.includes(request.useCase)) {
    blocked.push('offer.use-case.unsupported');
  }
  if (!offer.platforms.includes(request.platform)) blocked.push('offer.platform.unsupported');
  if (!containsAll(request.projectConstraints, offer.requiredProjectConstraints)) {
    blocked.push('offer.project-constraint.missing');
  }
  if (intersects(request.projectConstraints, offer.excludedProjectConstraints)) {
    blocked.push('offer.project-constraint.excluded');
  }

  const health = provider.health;
  if (health?.sourceDigest !== (provider.source?.contentDigest ?? null)) {
    blocked.push('provider.health.source-drift');
  }
  if (health?.sourceRef !== (provider.source?.ref ?? provider.source?.version ?? null)) {
    blocked.push('provider.health.revision-drift');
  }
  if (health?.status === 'unknown') review.push('provider.health.unknown');
  else if (health?.status === 'suspended') blocked.push('provider.health.suspended');
  else if (health?.status === 'degraded') degraded.push('provider.health.degraded');
  else if (health?.status !== 'healthy') blocked.push('provider.health.invalid');
  if (health?.expiresAt && expired(health.expiresAt, now)) review.push('provider.health.expired');
}

function addBindingChecks({ binding, provider, offer, request, now, blocked, review, degraded }) {
  if (!binding) {
    review.push('binding.missing');
    return;
  }
  if (binding.sourceDigest !== provider.source.contentDigest) blocked.push('binding.source-drift');
  if (binding.offerDigest !== externalCapabilityOfferDigest(provider, offer)) blocked.push('binding.offer-drift');
  if (!binding.scenarios.includes(request.scenario)) blocked.push('binding.scenario.unsupported');
  if (!binding.hosts.includes(request.host)) blocked.push('binding.host.unsupported');
  if (!binding.platforms.includes(request.platform)) blocked.push('binding.platform.unsupported');
  if (!permissionsWithin(request.permissions, binding.permissionsCeiling)) {
    blocked.push('binding.permissions.exceeded');
  }
  if (!budgetWithin(request.budget, binding.budgetCeiling)) blocked.push('binding.budget.exceeded');
  if (binding.state === 'candidate') review.push('binding.review-required');
  else if (binding.state === 'pilot') degraded.push('binding.pilot');
  else if (binding.state !== 'approved') blocked.push('binding.inactive');
  if (binding.expiresAt && expired(binding.expiresAt, now)) review.push('binding.expired');
}

function addAdapterChecks({ adapter, provider, request, binding, now, blocked, review }) {
  if (!adapter) {
    review.push('adapter.missing');
    return;
  }
  if (adapter.sourceDigest !== provider.source.contentDigest) blocked.push('adapter.source-drift');
  if (!containsAll(adapter.inputKinds, request.inputKinds)) blocked.push('adapter.input.unsupported');
  if (!containsAll(adapter.outputKinds, request.outputKinds)) blocked.push('adapter.output.unsupported');
  if (!permissionsCover(adapter.permissionsRequired, request.permissions)) {
    blocked.push('adapter.permission.not-requested');
  }
  if (binding && !permissionsCover(adapter.permissionsRequired, binding.permissionsCeiling)) {
    blocked.push('adapter.permission.outside-binding');
  }
  if (!budgetWithin(request.budget, adapter.budgetCeiling)) blocked.push('adapter.budget.exceeded');
  if (adapter.status === 'candidate') review.push('adapter.conformance.required');
  else if (adapter.status !== 'conformant') blocked.push('adapter.inactive');
  if (adapter.conformance?.expiresAt && expired(adapter.conformance.expiresAt, now)) {
    review.push('adapter.conformance.expired');
  }
}

function addRealizationChecks({
  realization,
  adapter,
  provider,
  now,
  blocked,
  review,
  missing,
  degraded,
}) {
  if (adapter && ['reference', 'manual-handoff'].includes(adapter.kind)) return;
  if (!realization || realization.installationState === 'not-installed') {
    missing.push('realization.installation.missing');
    return;
  }
  if (realization.sourceDigest !== provider.source.contentDigest) blocked.push('realization.source-drift');
  if (realization.expiresAt && expired(realization.expiresAt, now)) {
    review.push('realization.health.expired');
  }
  if (!realization.enabled) missing.push('realization.not-enabled');
  if (realization.availability !== 'available') missing.push('realization.unavailable');
  if (realization.health === 'degraded') degraded.push('realization.health.degraded');
  else if (realization.health !== 'healthy') missing.push('realization.health.not-healthy');
  if (adapter && !realization.adapterIds.includes(adapter.id)) {
    missing.push('realization.adapter.missing');
  }
}

function evaluateCandidate({
  provider,
  offer,
  adoption,
  binding,
  adapter,
  realization,
  request,
  now,
}) {
  const blocked = [];
  const review = [];
  const missing = [];
  const degraded = [];
  addProviderOfferChecks({ provider, offer, request, now, blocked, review, degraded });
  const adoptionDisposition = projectAdoptionDisposition({ adoption, provider, request });
  blocked.push(...adoptionDisposition.blocked);
  review.push(...adoptionDisposition.review);
  addBindingChecks({ binding, provider, offer, request, now, blocked, review, degraded });
  addAdapterChecks({ adapter, provider, request, binding, now, blocked, review });
  addRealizationChecks({
    realization,
    adapter,
    provider,
    now,
    blocked,
    review,
    missing,
    degraded,
  });
  if (degraded.length && !request.allowDegraded) blocked.push('degraded.not-allowed');
  const candidate = baseCandidate(provider, adoption, binding, adapter);
  candidate.status = finalCandidateStatus({
    blocked,
    review,
    realization: missing,
    degraded,
    allowDegraded: request.allowDegraded,
  });
  candidate.degraded = degraded.length > 0;
  candidate.reasons = uniqueReasons([...blocked, ...review, ...missing, ...degraded]);
  return candidate;
}

function blockedPlan(request, now, issues, adoptionRegistryDigest = null) {
  return sealExternalCapabilityRecord({
    schemaVersion: 1,
    recordType: 'devrules-external-capability-match-plan',
    requestDigest: request.digest,
    projectRef: request.projectRef,
    adoptionRegistryDigest,
    status: 'BLOCKED',
    selected: null,
    candidates: [],
    issues: uniqueReasons(issues),
    authority: zeroExternalCapabilityAuthority(),
    createdAt: now,
  });
}

export function resolveFederatedExternalCapabilities({
  request,
  providerCatalog,
  projectAdoptionRegistry,
  bindingCatalog,
  adapterCatalog,
  realizationCatalog,
  now = new Date().toISOString(),
}) {
  timestamp(now, 'resolver.now');
  validateCapabilityRequest(request);
  if (Date.parse(request.expiresAt) <= Date.parse(now)) {
    const result = blockedPlan(request, now, ['request.expired']);
    validateMatchPlan(result);
    return result;
  }

  const providerIssues = validateProviderCatalogForFederation(providerCatalog);
  const adoptionIssues = validateProjectAdoptionRegistryForFederation(projectAdoptionRegistry);
  try {
    validateDomainBindingCatalog(bindingCatalog);
    validateAdapterCatalog(adapterCatalog);
    validateRealizationCatalog(realizationCatalog);
  } catch {
    const result = blockedPlan(
      request,
      now,
      ['federation.catalog.invalid'],
      adoptionIssues.length ? null : projectAdoptionRegistry.digest,
    );
    validateMatchPlan(result);
    return result;
  }
  if (providerIssues.length) {
    const result = blockedPlan(
      request,
      now,
      ['provider.catalog.invalid'],
      adoptionIssues.length ? null : projectAdoptionRegistry.digest,
    );
    validateMatchPlan(result);
    return result;
  }
  if (adoptionIssues.length) {
    const result = blockedPlan(request, now, ['project-adoption.registry.invalid']);
    validateMatchPlan(result);
    return result;
  }
  if (projectAdoptionRegistry.projectRef !== request.projectRef) {
    const result = blockedPlan(
      request,
      now,
      ['project-adoption.registry-project-drift'],
      projectAdoptionRegistry.digest,
    );
    validateMatchPlan(result);
    return result;
  }

  const candidates = [];
  const identity = capabilityIdentity(request.capability);
  for (const provider of providerCatalog.providers) {
    for (const offer of provider.offers.filter((entry) => (
      capabilityIdentity(entry.capability) === identity
    ))) {
      const adoption = findProjectAdoption({ registry: projectAdoptionRegistry, provider, request });
      const bindings = bindingCatalog.bindings.filter((entry) => (
        entry.providerRef === provider.id && capabilityMatches(entry.capability, request.capability)
      ));
      if (!bindings.length) {
        candidates.push(evaluateCandidate({
          provider,
          offer,
          adoption,
          binding: null,
          adapter: null,
          realization: null,
          request,
          now,
        }));
        continue;
      }
      for (const binding of bindings) {
        const adapters = adapterCatalog.adapters.filter((entry) => (
          entry.providerRef === provider.id && capabilityMatches(entry.capability, request.capability)
        ));
        if (!adapters.length) {
          candidates.push(evaluateCandidate({
            provider,
            offer,
            adoption,
            binding,
            adapter: null,
            realization: null,
            request,
            now,
          }));
          continue;
        }
        for (const adapter of adapters) {
          const realization = realizationCatalog.providerRealizations.find((entry) => (
            entry.providerRef === provider.id
          )) || null;
          candidates.push(evaluateCandidate({
            provider,
            offer,
            adoption,
            binding,
            adapter,
            realization,
            request,
            now,
          }));
        }
      }
    }
  }

  candidates.sort(candidateSort);
  const selectedCandidate = candidates.find((entry) => (
    ['READY', 'READY_DEGRADED'].includes(entry.status)
  )) || null;
  const status = aggregateMatchStatus(candidates);
  const result = sealExternalCapabilityRecord({
    schemaVersion: 1,
    recordType: 'devrules-external-capability-match-plan',
    requestDigest: request.digest,
    projectRef: request.projectRef,
    adoptionRegistryDigest: projectAdoptionRegistry.digest,
    status,
    selected: selectedCandidate ? {
      providerRef: selectedCandidate.providerRef,
      adoptionId: selectedCandidate.adoptionId,
      adoptionDigest: selectedCandidate.adoptionDigest,
      bindingId: selectedCandidate.bindingId,
      adapterId: selectedCandidate.adapterId,
      sourceDigest: selectedCandidate.sourceDigest,
    } : null,
    candidates,
    issues: candidates.length ? [] : ['provider.offer.missing'],
    authority: zeroExternalCapabilityAuthority(),
    createdAt: now,
  });
  validateMatchPlan(result);
  return result;
}
