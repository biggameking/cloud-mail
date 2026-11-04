import {
  FEDERATED_EXTERNAL_CAPABILITY_BUDGET_KEYS,
  FEDERATED_EXTERNAL_CAPABILITY_PERMISSION_KEYS,
  capabilityIdentity,
  externalCapabilityProtocolDigest,
} from './federated-external-capability-core.mjs';
import {
  externalCapabilityDigest,
  validateExternalCapabilityRegistry,
} from './external-capability-adoption-contract.mjs';
import { validateExternalCapabilityProviderCatalog } from './external-capability-provider-contract.mjs';

const STATUS_PRIORITY = Object.freeze({
  READY: 0,
  READY_DEGRADED: 1,
  NEEDS_REALIZATION: 2,
  NEEDS_REVIEW: 3,
  BLOCKED: 4,
});
const ACTIVE_ADOPTION_STATES = new Set(['reviewed', 'installed', 'observing', 'retained']);
const REVIEW_ADOPTION_STATES = new Set(['proposed']);
const BLOCKED_ADOPTION_STATES = new Set(['rejected', 'retired', 'superseded']);

export function externalCapabilityOfferDigest(provider, offer) {
  return externalCapabilityProtocolDigest({
    providerRef: provider.id,
    sourceDigest: provider.source?.contentDigest ?? null,
    sourceRevision: provider.source?.ref ?? provider.source?.version ?? null,
    offer,
  });
}

export function validateProviderCatalogForFederation(catalog) {
  const issues = validateExternalCapabilityProviderCatalog(catalog);
  return [...new Set(issues)].sort();
}

export function validateProjectAdoptionRegistryForFederation(registry) {
  const issues = validateExternalCapabilityRegistry(registry);
  return [...new Set(issues)].sort();
}

export function projectAdoptionDigest(adoption) {
  return externalCapabilityDigest(adoption);
}

export function capabilityMatches(left, right) {
  return capabilityIdentity(left) === capabilityIdentity(right);
}

export function containsAll(container, requested) {
  const available = new Set(container || []);
  return (requested || []).every((item) => available.has(item));
}

export function intersects(left, right) {
  const values = new Set(left || []);
  return (right || []).some((item) => values.has(item));
}

export function permissionsWithin(requested, ceiling) {
  return FEDERATED_EXTERNAL_CAPABILITY_PERMISSION_KEYS.every((key) => (
    requested[key] === false || ceiling[key] === true
  ));
}

export function permissionsCover(required, granted) {
  return FEDERATED_EXTERNAL_CAPABILITY_PERMISSION_KEYS.every((key) => (
    required[key] === false || granted[key] === true
  ));
}

export function budgetWithin(requested, ceiling) {
  return FEDERATED_EXTERNAL_CAPABILITY_BUDGET_KEYS.every((key) => requested[key] <= ceiling[key]);
}

export function expired(expiresAt, now) {
  return expiresAt !== null && Date.parse(expiresAt) <= Date.parse(now);
}

export function uniqueReasons(reasons) {
  return [...new Set(reasons)].sort();
}

function lexical(left, right) {
  const a = String(left);
  const b = String(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

export function candidateSort(left, right) {
  return STATUS_PRIORITY[left.status] - STATUS_PRIORITY[right.status]
    || lexical(left.providerRef, right.providerRef)
    || lexical(left.adoptionId || '', right.adoptionId || '')
    || lexical(left.bindingId || '', right.bindingId || '')
    || lexical(left.adapterId || '', right.adapterId || '');
}

export function aggregateMatchStatus(candidates) {
  if (!candidates.length) return 'BLOCKED';
  return [...candidates].sort(candidateSort)[0].status;
}

export function finalCandidateStatus({ blocked, review, realization, degraded, allowDegraded }) {
  if (blocked.length) return 'BLOCKED';
  if (review.length) return 'NEEDS_REVIEW';
  if (realization.length) return 'NEEDS_REALIZATION';
  if (degraded.length) return allowDegraded ? 'READY_DEGRADED' : 'BLOCKED';
  return 'READY';
}

function adoptionOffersCapability(adoption, capability) {
  return adoption.capabilities.some((entry) => (
    entry.id === capability.id && entry.version === capability.version
  ));
}

export function findProjectAdoption({ registry, provider, request }) {
  const capabilityCandidates = registry.adoptions.filter((entry) => (
    entry.projectRef === request.projectRef
    && entry.host === request.host
    && entry.kind === provider.kind
    && adoptionOffersCapability(entry, request.capability)
  ));
  const exactIdentity = capabilityCandidates.filter((entry) => (
    entry.source?.identity === provider.source?.identity
  ));
  if (!exactIdentity.length) return null;
  return [...exactIdentity].sort((left, right) => lexical(left.id, right.id))[0];
}

export function projectAdoptionDisposition({ adoption, provider, request }) {
  const blocked = [];
  const review = [];
  if (!adoption) {
    review.push('project-adoption.missing');
    return { blocked, review };
  }
  if (adoption.projectRef !== request.projectRef) blocked.push('project-adoption.project-drift');
  if (adoption.host !== request.host) blocked.push('project-adoption.host-drift');
  if (adoption.kind !== provider.kind) blocked.push('project-adoption.kind-drift');
  if (!adoptionOffersCapability(adoption, request.capability)) {
    blocked.push('project-adoption.capability-drift');
  }
  for (const [key, reasonKey] of [
    ['identity', 'identity'],
    ['canonical', 'canonical'],
    ['version', 'version'],
    ['ref', 'ref'],
    ['contentDigest', 'content-digest'],
  ]) {
    if ((adoption.source?.[key] ?? null) !== (provider.source?.[key] ?? null)) {
      blocked.push(`project-adoption.source-${reasonKey}-drift`);
    }
  }
  if (REVIEW_ADOPTION_STATES.has(adoption.lifecycle.state)) {
    review.push('project-adoption.review-required');
  } else if (BLOCKED_ADOPTION_STATES.has(adoption.lifecycle.state)) {
    blocked.push('project-adoption.inactive');
  } else if (!ACTIVE_ADOPTION_STATES.has(adoption.lifecycle.state)) {
    blocked.push('project-adoption.state-unsupported');
  }
  return { blocked, review };
}

export function projectAdoptionIsActive(adoption) {
  return Boolean(adoption && ACTIVE_ADOPTION_STATES.has(adoption.lifecycle?.state));
}
