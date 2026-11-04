import fs from 'node:fs/promises';
import path from 'node:path';

import {
  EXTERNAL_CAPABILITY_PROVIDER_CATALOG_ROLE,
  parseExternalCapabilityProviderIdentity,
  validateExternalCapabilityProviderCatalog,
} from './external-capability-provider-contract.mjs';

export const EXTERNAL_CAPABILITY_PROVIDER_DEFAULT_CATALOG = path.join(
  'integrations', 'external-capability-providers', 'catalog.json',
);

const RESULT_AUTHORITY = Object.freeze({
  candidateOnly: true,
  adoptionRequired: true,
  installAuthorized: false,
  executionAuthorized: false,
  credentialsAuthorized: false,
  networkAuthorized: false,
  globalMutationAuthorized: false,
  productionAuthorized: false,
  routeEligible: false,
});

function stableId(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9._:-]*$/.test(value);
}

function capabilityIdentity(value) {
  return `${value.id}@${value.version}`;
}

function sourceRevision(source) {
  return source?.ref || source?.version || null;
}

function activeAdoption(record) {
  return record && !['retired', 'rejected', 'superseded'].includes(record.lifecycle?.state);
}

function adoptionState(provider, host, adoptions) {
  const matching = (adoptions || []).filter((record) => (
    activeAdoption(record)
    && record.host === host
    && record.source?.identity === provider.source.identity
  ));
  const exact = matching.find((record) => (
    sourceRevision(record.source) === sourceRevision(provider.source)
    && record.source?.contentDigest === provider.source.contentDigest
  ));
  if (exact) return {
    status: 'exact-source-adopted',
    satisfiesCandidateRequirement: true,
    adoptionId: exact.id,
    lifecycleState: exact.lifecycle?.state || null,
    sourceRevision: sourceRevision(exact.source),
  };
  if (matching.length) return {
    status: 'revision-review-required',
    satisfiesCandidateRequirement: false,
    adoptionId: matching[0].id,
    lifecycleState: matching[0].lifecycle?.state || null,
    sourceRevision: sourceRevision(matching[0].source),
  };
  return {
    status: 'not-adopted',
    satisfiesCandidateRequirement: false,
    adoptionId: null,
    lifecycleState: null,
    sourceRevision: null,
  };
}

function validateQuery(query = {}) {
  const capability = parseExternalCapabilityProviderIdentity(query.capability);
  const host = typeof query.host === 'string' ? query.host.trim() : '';
  const platform = typeof query.platform === 'string' ? query.platform.trim() : '';
  const useCase = typeof query.useCase === 'string' ? query.useCase.trim() : '';
  const rawConstraints = query.projectConstraints ?? [];
  if (!stableId(host)) throw new Error('candidate discovery requires --host <stable-host-id>');
  if (!stableId(platform)) throw new Error('candidate discovery requires --platform <stable-platform-id>');
  if (useCase && !stableId(useCase)) throw new Error('--use-case must be a stable id');
  if (!Array.isArray(rawConstraints)) throw new Error('--project-constraint values must be supplied as an array');
  const projectConstraints = [...new Set(rawConstraints)];
  if (projectConstraints.some((item) => !stableId(item))) throw new Error('--project-constraint values must be stable ids');
  const now = String(query.now || new Date().toISOString());
  if (!Number.isFinite(Date.parse(now))) throw new Error('candidate discovery now must be ISO-compatible');
  return { capability, host, platform, useCase: useCase || null, projectConstraints, now };
}

function offerRejections(provider, offer, query, constraints) {
  const reasons = [];
  if (!provider.compatibility.hosts.includes(query.host)) reasons.push('host-ineligible');
  if (!offer) return [...reasons, 'capability-mismatch'];
  if (!offer.platforms.includes(query.platform)) reasons.push('platform-ineligible');
  if (query.useCase) {
    if (offer.excludedUseCases.includes(query.useCase)) reasons.push('use-case-excluded');
    else if (!offer.useCases.includes(query.useCase)) reasons.push('use-case-not-offered');
  }
  if (offer.requiredProjectConstraints.some((item) => !constraints.has(item))) reasons.push('project-constraints-missing');
  if (offer.excludedProjectConstraints.some((item) => constraints.has(item))) reasons.push('project-constraints-excluded');
  return reasons;
}

function healthRejections(provider, now) {
  const reasons = [];
  if (provider.health.status !== 'healthy') reasons.push(`health-${provider.health.status}`);
  if (!provider.source.contentDigest) reasons.push('source-digest-unverified');
  if (provider.health.sourceRef !== sourceRevision(provider.source)
    || provider.health.sourceDigest !== provider.source.contentDigest) reasons.push('health-source-mismatch');
  if (provider.health.expiresAt && Date.parse(provider.health.expiresAt) <= Date.parse(now)) reasons.push('health-stale');
  if (provider.health.checkedAt && Date.parse(provider.health.checkedAt) > Date.parse(now)) reasons.push('health-check-in-future');
  return reasons;
}

export function resolveExternalCapabilityProviderCandidates({ catalog, adoptions = [], query }) {
  const normalized = validateQuery(query);
  const issues = validateExternalCapabilityProviderCatalog(catalog);
  if (issues.length) return {
    schemaVersion: 1,
    command: 'capability adoption candidates',
    status: 'blocked',
    readOnly: true,
    query: { ...normalized, capability: capabilityIdentity(normalized.capability) },
    catalog: { role: catalog?.catalogRole || null, digest: catalog?.digest || null },
    candidates: [], adopted: [], rejected: [], issues,
    authority: { ...RESULT_AUTHORITY },
    summary: { providers: Array.isArray(catalog?.providers) ? catalog.providers.length : 0, candidates: 0, adopted: 0, rejected: 0 },
  };

  const constraints = new Set(normalized.projectConstraints);
  const candidates = [];
  const adopted = [];
  const rejected = [];
  for (const provider of catalog.providers) {
    const offer = provider.offers.find(({ capability }) => (
      capability.id === normalized.capability.id && capability.version === normalized.capability.version
    ));
    const reasons = [
      ...offerRejections(provider, offer, normalized, constraints),
      ...healthRejections(provider, normalized.now),
    ];
    if (reasons.length) {
      rejected.push({
        providerId: provider.id,
        capability: offer ? capabilityIdentity(offer.capability) : null,
        reasons: [...new Set(reasons)].sort(),
      });
      continue;
    }

    const adoption = adoptionState(provider, normalized.host, adoptions);
    const projection = {
      providerId: provider.id,
      displayName: provider.displayName,
      kind: provider.kind,
      source: structuredClone(provider.source),
      capability: structuredClone(offer.capability),
      useCases: [...offer.useCases],
      limitations: [...offer.limitations],
      health: {
        status: provider.health.status,
        checkedAt: provider.health.checkedAt,
        expiresAt: provider.health.expiresAt,
        evidenceRef: provider.health.evidenceRef,
        sourceRef: provider.health.sourceRef,
        sourceDigest: provider.health.sourceDigest,
      },
      adoption,
      catalogAuthority: { ...RESULT_AUTHORITY },
    };
    if (adoption.status === 'exact-source-adopted') {
      adopted.push({ ...projection, nextLane: 'devrules capability adoption inventory' });
    } else {
      candidates.push({
        ...projection,
        authority: { ...RESULT_AUTHORITY },
        nextLane: 'devrules capability adoption plan',
      });
    }
  }
  candidates.sort((left, right) => left.providerId.localeCompare(right.providerId));
  adopted.sort((left, right) => left.providerId.localeCompare(right.providerId));
  rejected.sort((left, right) => left.providerId.localeCompare(right.providerId));
  return {
    schemaVersion: 1,
    command: 'capability adoption candidates',
    status: candidates.length ? 'candidates' : 'no-eligible-candidates',
    readOnly: true,
    query: {
      capability: capabilityIdentity(normalized.capability),
      host: normalized.host,
      platform: normalized.platform,
      useCase: normalized.useCase,
      projectConstraints: normalized.projectConstraints,
      observedAt: normalized.now,
    },
    catalog: { role: EXTERNAL_CAPABILITY_PROVIDER_CATALOG_ROLE, digest: catalog.digest },
    candidates, adopted, rejected, issues: [],
    authority: { ...RESULT_AUTHORITY },
    summary: { providers: catalog.providers.length, candidates: candidates.length, adopted: adopted.length, rejected: rejected.length },
  };
}

async function exists(target) {
  try { await fs.access(target); return true; } catch { return false; }
}

async function devrulesRoot(repo) {
  const canonical = await fs.realpath(path.resolve(String(repo || ''))).catch((error) => {
    throw new Error(`repository path is unavailable: ${error.message}`);
  });
  if (await exists(path.join(canonical, 'always-readme.md'))) return canonical;
  const nested = await fs.realpath(path.join(canonical, 'devrules')).catch((error) => {
    throw new Error(`devrules root is unavailable: ${error.message}`);
  });
  if (!await exists(path.join(nested, 'always-readme.md'))) throw new Error('devrules root is missing always-readme.md');
  return nested;
}

function contained(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export async function readExternalCapabilityProviderCatalog(repo, requestedPath = '') {
  const root = await devrulesRoot(repo);
  if (requestedPath && path.isAbsolute(String(requestedPath))) throw new Error('--provider-catalog must be relative to the devrules root');
  const unresolved = requestedPath
    ? path.resolve(root, String(requestedPath))
    : path.join(root, EXTERNAL_CAPABILITY_PROVIDER_DEFAULT_CATALOG);
  if (!contained(root, unresolved)) throw new Error('provider catalog must remain inside the devrules root');
  const stat = await fs.lstat(unresolved).catch((error) => {
    throw new Error(`provider catalog is unavailable: ${unresolved} (${error.message})`);
  });
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('provider catalog must be a regular non-symlink file');
  if (stat.size > 1024 * 1024) throw new Error('provider catalog exceeds 1 MiB');
  const target = await fs.realpath(unresolved);
  if (!contained(root, target)) throw new Error('provider catalog must remain inside the devrules root');
  const catalog = JSON.parse(await fs.readFile(target, 'utf8'));
  return { path: target, catalog };
}
