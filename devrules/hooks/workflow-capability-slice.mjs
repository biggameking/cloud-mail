import crypto from 'node:crypto';

import { resolveHostCapabilities } from './host-capability-registry.mjs';

const EVIDENCE_RANK = new Map(['E0', 'E1', 'E2', 'E3'].map((value, index) => [value, index]));

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function mergeRequirements(routeRequirements) {
  const requirements = new Map();
  for (const route of routeRequirements) {
    for (const item of route.capabilities || []) {
      const identity = `${item.id}@${item.version}`;
      const current = requirements.get(identity);
      const minimumEvidenceLevel = !current
        || EVIDENCE_RANK.get(item.minimumEvidenceLevel) > EVIDENCE_RANK.get(current.minimumEvidenceLevel)
        ? item.minimumEvidenceLevel
        : current.minimumEvidenceLevel;
      requirements.set(identity, {
        id: item.id,
        version: item.version,
        identity,
        requirement: current?.requirement === 'required' || item.requirement === 'required' ? 'required' : 'recommended',
        minimumEvidenceLevel,
        routes: unique([...(current?.routes || []), route.routeId]),
      });
    }
  }
  return [...requirements.values()];
}

export function resolveWorkflowCapabilitySlice(hostId, routeRequirements, sessionCapabilityModes) {
  const requirements = mergeRequirements(routeRequirements);
  if (!requirements.length) {
    return {
      schemaVersion: 1,
      status: 'not-required',
      requestedCount: 0,
      capabilities: [],
      unknown: [],
      sliceDigest: digest({ hostId, requirements: [] }),
    };
  }
  const capabilities = [];
  const unknown = [];
  let registryRevision = null;
  let registryDigest = null;
  for (const requirement of requirements) {
    let resolution;
    try {
      resolution = resolveHostCapabilities(hostId, [requirement.identity], {
        minimumEvidenceLevel: requirement.minimumEvidenceLevel,
      });
    } catch (error) {
      unknown.push({
        id: requirement.id,
        version: requirement.version,
        routes: requirement.routes,
        reason: `host-profile-unavailable: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }
    registryRevision = resolution.registryRevision;
    registryDigest = resolution.registryDigest;
    unknown.push(...resolution.unknown.map((entry) => ({ ...entry, routes: requirement.routes })));
    capabilities.push(...resolution.capabilities.map((entry) => ({
      ...entry,
      ...(sessionCapabilityModes && ['native', 'devrules-adapter'].includes(entry.mode)
        && !['native', 'devrules-adapter'].includes(sessionCapabilityModes[entry.capability.id])
        ? { mode: 'degraded', limitations: [...entry.limitations, 'session-capability-not-observed'] } : {}),
      requirement: requirement.requirement,
      minimumEvidenceLevel: requirement.minimumEvidenceLevel,
      routes: requirement.routes,
    })));
  }
  const required = capabilities.filter((entry) => entry.requirement === 'required');
  const blocked = unknown.length || required.some(({ mode }) => mode === 'unavailable');
  const degraded = required.some(({ mode }) => mode === 'degraded');
  return {
    schemaVersion: 1,
    status: blocked ? 'blocked' : degraded ? 'degraded' : 'pass',
    registryRevision,
    registryDigest,
    requestedCount: requirements.length,
    capabilities,
    unknown,
    sliceDigest: digest({ hostId, registryRevision, requirements, capabilities, unknown }),
  };
}
