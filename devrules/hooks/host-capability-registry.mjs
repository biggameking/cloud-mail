import {
  CAPABILITIES,
  EVIDENCE_RANK,
  HOST_ADAPTER_EVENTS,
  HOST_CAPABILITY_EVIDENCE_LEVELS,
  HOST_CAPABILITY_MODES,
  HOST_CAPABILITY_REGISTRY_REVISION,
  HOST_CAPABILITY_SCHEMA_VERSION,
  conformance,
  digest,
} from './host-capability-contract.mjs';
import { HOSTS } from './host-capability-profiles.mjs';
import { LEGACY_WORKFLOW_CAPABILITY_MAP } from './host-capability-definitions.mjs';

export {
  HOST_ADAPTER_EVENTS,
  HOST_CAPABILITY_EVIDENCE_LEVELS,
  HOST_CAPABILITY_MODES,
  HOST_CAPABILITY_REGISTRY_REVISION,
  HOST_CAPABILITY_SCHEMA_VERSION,
} from './host-capability-contract.mjs';
export { LEGACY_WORKFLOW_CAPABILITY_MAP } from './host-capability-definitions.mjs';

function registryValue() {
  return {
    schemaVersion: HOST_CAPABILITY_SCHEMA_VERSION,
    revision: HOST_CAPABILITY_REGISTRY_REVISION,
    capabilities: CAPABILITIES,
    hosts: HOSTS,
  };
}

const REGISTRY_DIGEST = digest(registryValue());

function requestedIdentity(value) {
  const text = typeof value === 'string' ? value : String(value?.id || '');
  const match = /^(.*)@(\d+)$/.exec(text);
  return { id: match ? match[1] : text, version: match ? Number(match[2]) : Number(value?.version || 1) };
}

function unavailable(definition, reason = 'host-support-not-observed') {
  return {
    capability: definition,
    mode: 'unavailable',
    adapter: null,
    requiredEvents: [],
    limitations: [reason],
    conformance: conformance('absent', 'E0'),
    fallback: { ...definition.fallback },
  };
}

export function hostCapabilityRegistry() {
  return structuredClone({ ...registryValue(), digest: REGISTRY_DIGEST });
}

export function hostCapabilityProfile(host = 'generic') {
  const id = String(host || 'generic').toLowerCase();
  const profile = HOSTS[id];
  if (!profile) throw new Error(`unsupported capability host: ${host}`);
  return structuredClone({
    schemaVersion: HOST_CAPABILITY_SCHEMA_VERSION,
    registryRevision: HOST_CAPABILITY_REGISTRY_REVISION,
    registryDigest: REGISTRY_DIGEST,
    ...profile,
  });
}

export function resolveHostCapabilities(host, requested, options = {}) {
  const profile = hostCapabilityProfile(host);
  const observation = options.sessionObservation;
  if (observation !== undefined && (!observation || !options.sessionRef
    || observation.sessionRef !== options.sessionRef || observation.host !== profile.id
    || !Array.isArray(observation.events) || observation.events.some((event) => !HOST_ADAPTER_EVENTS.includes(event))
    || !Array.isArray(observation.availableCapabilities)
    || observation.availableCapabilities.some((id) => !CAPABILITIES[id])
    || typeof observation.source !== 'string' || !observation.source.trim())) {
    throw new Error('Session capability observation must bind the exact session and host with known events, capabilities and an evidence source.');
  }
  const minimumLevel = String(options.minimumEvidenceLevel || 'E1').toUpperCase();
  if (!EVIDENCE_RANK.has(minimumLevel)) throw new Error(`unsupported minimum evidence level: ${minimumLevel}`);
  const unknown = [];
  const capabilities = [];
  for (const input of requested || []) {
    const identity = requestedIdentity(input);
    const definition = CAPABILITIES[identity.id];
    if (!definition || definition.version !== identity.version) {
      unknown.push({ id: identity.id, version: identity.version, reason: 'unknown-capability-or-version' });
      continue;
    }
    const declared = profile.support[identity.id];
    let resolved = declared
      ? { capability: definition, ...declared, fallback: { ...definition.fallback } }
      : unavailable(definition);
    const observedLevel = EVIDENCE_RANK.get(resolved.conformance.level) ?? 0;
    if (['native', 'devrules-adapter'].includes(resolved.mode)
      && observedLevel < EVIDENCE_RANK.get(minimumLevel)) {
      resolved = {
        ...resolved,
        mode: 'degraded',
        limitations: [...resolved.limitations, `conformance-below-${minimumLevel}`],
      };
    }
    if (observation && ['native', 'devrules-adapter'].includes(resolved.mode)) {
      const missing = (resolved.requiredEvents || []).filter((event) => !observation.events.includes(event));
      if (!observation.availableCapabilities.includes(identity.id) || missing.length) {
        resolved = { ...resolved, mode: 'degraded', limitations: [...resolved.limitations,
          ...missing.map((event) => `session-event-unavailable:${event}`),
          ...(!observation.availableCapabilities.includes(identity.id) ? ['session-capability-unavailable'] : []),
        ] };
      }
    }
    capabilities.push(resolved);
  }
  const unavailableCount = capabilities.filter(({ mode }) => mode === 'unavailable').length;
  const degradedCount = capabilities.filter(({ mode }) => mode === 'degraded').length;
  const status = unknown.length || unavailableCount ? 'blocked' : degradedCount ? 'degraded' : 'pass';
  const semantic = {
    host: profile.id,
    registryRevision: profile.registryRevision,
    minimumEvidenceLevel: minimumLevel,
    evidenceScope: observation ? 'session-constrained-registry' : 'registry-only',
    sessionObservation: observation || null,
    capabilities,
    unknown,
  };
  return {
    schemaVersion: HOST_CAPABILITY_SCHEMA_VERSION,
    command: 'capability resolve',
    status,
    host: { id: profile.id, tier: profile.tier, adapterStatus: profile.adapterStatus },
    registryRevision: profile.registryRevision,
    registryDigest: profile.registryDigest,
    minimumEvidenceLevel: minimumLevel,
    evidenceScope: semantic.evidenceScope,
    sessionObservation: semantic.sessionObservation,
    requestedCount: (requested || []).length,
    capabilities,
    unknown,
    summary: {
      native: capabilities.filter(({ mode }) => mode === 'native').length,
      devrulesAdapter: capabilities.filter(({ mode }) => mode === 'devrules-adapter').length,
      degraded: degradedCount,
      unavailable: unavailableCount,
      unknown: unknown.length,
    },
    sliceDigest: digest(semantic),
  };
}

export function legacyWorkflowHostProfile(host = 'generic') {
  const profile = hostCapabilityProfile(host);
  const capabilities = profile.legacyCapabilityOrder.flatMap((legacyId) => {
    const capabilityId = LEGACY_WORKFLOW_CAPABILITY_MAP[legacyId];
    const support = profile.support[capabilityId];
    return support && ['native', 'devrules-adapter'].includes(support.mode) ? [legacyId] : [];
  });
  return {
    id: profile.id,
    tier: profile.tier,
    adapterStatus: profile.adapterStatus,
    limitations: [...profile.limitations],
    capabilities,
    events: [...profile.events],
  };
}

export function validateHostCapabilityRegistry(registry = hostCapabilityRegistry()) {
  const issues = [];
  if (registry.schemaVersion !== HOST_CAPABILITY_SCHEMA_VERSION) issues.push('registry schemaVersion is unsupported');
  if (!Number.isSafeInteger(registry.revision) || registry.revision < 1) issues.push('registry revision must be a positive integer');
  const expectedDigest = digest({
    schemaVersion: registry.schemaVersion,
    revision: registry.revision,
    capabilities: registry.capabilities,
    hosts: registry.hosts,
  });
  if (registry.digest !== expectedDigest) issues.push('registry digest is stale or invalid');
  for (const [id, definition] of Object.entries(registry.capabilities || {})) {
    if (!/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(id)) issues.push(`invalid capability id ${id}`);
    if (definition.id !== id || definition.identity !== `${id}@${definition.version}`) issues.push(`${id} identity is inconsistent`);
    if (!Number.isSafeInteger(definition.version) || definition.version < 1) issues.push(`${id} version is invalid`);
    if (!Array.isArray(definition.operations) || !definition.operations.length) issues.push(`${id} operations are required`);
    if (!definition.fallback?.instruction) issues.push(`${id} fallback instruction is required`);
  }
  for (const [hostId, profile] of Object.entries(registry.hosts || {})) {
    if (profile.id !== hostId) issues.push(`${hostId} profile identity is inconsistent`);
    for (const legacyId of profile.legacyCapabilityOrder || []) {
      const capabilityId = LEGACY_WORKFLOW_CAPABILITY_MAP[legacyId];
      if (!capabilityId || !profile.support?.[capabilityId]) issues.push(`${hostId} legacy projection lacks canonical support for ${legacyId}`);
    }
    for (const event of profile.events || []) if (!HOST_ADAPTER_EVENTS.includes(event)) issues.push(`${hostId} declares unknown event ${event}`);
    for (const [capabilityId, support] of Object.entries(profile.support || {})) {
      if (!registry.capabilities?.[capabilityId]) {
        issues.push(`${hostId} declares unknown capability ${capabilityId}`);
        continue;
      }
      if (!HOST_CAPABILITY_MODES.includes(support.mode)) issues.push(`${hostId}/${capabilityId} has invalid mode`);
      if (!support.adapter?.id || !Number.isSafeInteger(support.adapter?.version)) issues.push(`${hostId}/${capabilityId} adapter identity is required`);
      for (const event of support.requiredEvents || []) {
        if (!profile.events?.includes(event)) issues.push(`${hostId}/${capabilityId} requires unavailable event ${event}`);
      }
      if (['native', 'devrules-adapter'].includes(support.mode)) {
        if (support.conformance?.status !== 'pass' || !support.conformance.evidence?.length) {
          issues.push(`${hostId}/${capabilityId} supported mode lacks conformance evidence`);
        }
        if (support.mode === 'native' && !support.adapter.id.startsWith('host-native/')) {
          issues.push(`${hostId}/${capabilityId} native mode must use a host-native adapter id`);
        }
        if (support.mode === 'devrules-adapter' && !support.adapter.id.startsWith('devrules/')) {
          issues.push(`${hostId}/${capabilityId} devrules-adapter mode must use a devrules adapter id`);
        }
      }
    }
    const completion = profile.support?.['completion.gate'];
    if (completion && ['native', 'devrules-adapter'].includes(completion.mode)
      && profile.limitations?.includes('no-completion-gate')) {
      issues.push(`${hostId} contradicts its completion.gate support`);
    }
  }
  return issues;
}
