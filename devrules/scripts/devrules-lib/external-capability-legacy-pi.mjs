import { hostCapabilityRegistry } from '../../hooks/host-capability-registry.mjs';
import {
  adoptionRecordId,
  parseCapabilityIdentity,
  sealExternalCapabilityRegistry,
  validateExternalCapabilityRegistry,
} from './external-capability-adoption-contract.mjs';
import { redactRetrospectiveText } from './retrospective-privacy.mjs';
import { STUDIED_PI_CAPABILITY_IDS } from './pi-studied-capabilities.mjs';

function npmIdentity(source) {
  const spec = String(source || '').replace(/^npm:/, '');
  if (!spec) return null;
  const separator = spec.startsWith('@')
    ? (spec.lastIndexOf('@') > spec.indexOf('/') ? spec.lastIndexOf('@') : -1)
    : spec.lastIndexOf('@');
  const name = separator > 0 ? spec.slice(0, separator) : spec;
  const version = separator > 0 ? spec.slice(separator + 1) : '';
  if (!/^(?:@[a-z0-9._~-]+\/)?[a-z0-9._~-]+$/i.test(name)) return null;
  return {
    name,
    version: version || null,
    identity: `npm:${name}`,
    canonical: `npm:${name}${version ? `@${version}` : ''}`,
    pinned: /^(?:v)?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version),
  };
}

function legacySource(entry) {
  const source = typeof entry?.source === 'string' ? entry.source : entry?.source?.canonical;
  const npm = npmIdentity(source);
  return npm
    ? { ...npm, type: 'npm', ref: null, immutable: npm.pinned, integrity: null, contentDigest: null }
    : null;
}

function safeActor(value) {
  const actor = String(value || '').toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').replace(/^-+|-+$/g, '');
  return actor || 'legacy-review';
}

function timestamp(value, fallback = null) {
  return Number.isFinite(Date.parse(String(value || ''))) ? new Date(value).toISOString() : fallback;
}

function boundedLine(value, max) {
  const text = redactRetrospectiveText(value, { maxChars: max }).text.replace(/[\r\n\0]+/g, ' ').trim();
  return text || null;
}

function migratedRationale(entry) {
  return boundedLine(entry?.reason || 'Migrated from a reviewed legacy Pi manifest record.', 480)
    || 'Migrated from a reviewed legacy Pi manifest record.';
}

function knownMapping(source, entry) {
  return (STUDIED_PI_CAPABILITY_IDS[source?.name] || []).map((id) => ({
    id,
    version: 1,
    expectedUseCases: [],
    rationale: migratedRationale(entry),
  }));
}

function explicitMapping(source, mappings, entry) {
  const mapping = mappings.find((item) => item?.source === source.canonical || item?.source === source.identity);
  if (!mapping) return null;
  const allowed = new Set(['source', 'capabilities', 'reason', 'expectedUseCases']);
  if (typeof mapping !== 'object' || Array.isArray(mapping)
    || Object.keys(mapping).some((key) => !allowed.has(key))
    || !Array.isArray(mapping.capabilities) || !mapping.capabilities.length
    || !Array.isArray(mapping.expectedUseCases || [])) {
    return { error: 'Explicit migration mapping has an invalid shape.' };
  }
  const definitions = hostCapabilityRegistry().capabilities;
  const expectedUseCases = [...new Set((mapping.expectedUseCases || [])
    .map((value) => boundedLine(value, 160)).filter(Boolean))].slice(0, 12);
  const rationale = boundedLine(mapping.reason, 480) || migratedRationale(entry);
  const capabilities = [];
  for (const value of mapping.capabilities) {
    const identity = parseCapabilityIdentity(value);
    if (!definitions[identity.id] || definitions[identity.id].version !== identity.version) {
      return { error: `Explicit migration mapping contains unknown capability ${identity.id}@${identity.version}.` };
    }
    capabilities.push({ id: identity.id, version: identity.version, expectedUseCases, rationale });
  }
  return { capabilities, mapping };
}

function legacyRecord(entry, source, capabilityMappings, projectRef, now) {
  const reviewedAt = timestamp(entry.lastReviewedAt, timestamp(entry.installedAt, now));
  const installedAt = timestamp(entry.installedAt, null);
  return {
    id: adoptionRecordId('pi', 'package', source.identity),
    host: 'pi',
    kind: 'package',
    source: {
      canonical: source.canonical,
      identity: source.identity,
      type: source.type,
      version: source.version,
      ref: source.ref,
      pinned: source.pinned,
      immutable: source.immutable,
      integrity: source.integrity,
      contentDigest: source.contentDigest,
    },
    scope: 'project',
    projectRef,
    provenance: {
      publisher: null,
      repository: null,
      license: null,
      retrievedAt: null,
      reviewedAt,
      reviewedBy: safeActor(entry.reviewedBy),
    },
    capabilities: capabilityMappings.map(({ id, version, expectedUseCases, rationale }) => ({
      id, version, expectedUseCases, nativeAlternatives: [], rationale,
    })),
    resources: (Array.isArray(entry.resources) ? entry.resources : []).map((kind) => ({
      kind: safeActor(kind), id: `declared-${safeActor(kind)}`, owner: 'package',
    })),
    authority: {
      installer: 'devrules:pi-plugin',
      decisionActor: safeActor(entry.reviewedBy),
      maxSideEffect: 'full-system',
      projectTrustRequired: true,
      globalMutationProhibited: true,
    },
    privacy: {
      credentialsOwner: 'package-defined',
      dataEgress: 'package-defined',
      cookieAuth: 'unknown',
      cachePolicy: 'package-defined',
      logPolicy: 'structural-only',
      sensitiveInputs: 'package-defined',
    },
    lifecycle: {
      state: entry.enabled === false ? 'reviewed' : installedAt ? 'installed' : 'reviewed',
      proposedAt: reviewedAt,
      reviewedAt,
      installedAt,
      updatedAt: now,
      retiredAt: null,
      supersededBy: null,
    },
    observation: {
      structuralStatus: 'unknown',
      aggregate: null,
      reviewedCases: [],
      failures: [],
      limitations: ['migrated-legacy-provenance-incomplete'],
      lastObservedAt: null,
    },
    evolution: {
      candidateId: null,
      existingOwner: null,
      disposition: 'experiment',
      promotionRef: null,
      monitoringRefs: [],
    },
  };
}

export function convertLegacyPiManifest(value, { projectRef, now, mappings = [] } = {}) {
  if (!Array.isArray(mappings)) {
    return { blockers: [{ code: 'legacy-mappings-invalid', message: 'Migration mappings must be an array.' }] };
  }
  if (value?.schemaVersion !== 1 || !Array.isArray(value?.entries)) {
    return { blockers: [{ code: 'legacy-manifest-invalid', message: 'Legacy Pi manifest schema is invalid.' }] };
  }
  const records = [];
  const blockers = [];
  const usedMappings = new Set();
  for (const [index, entry] of value.entries.entries()) {
    const source = legacySource(entry);
    if (!source) {
      blockers.push({ code: 'legacy-source-unmappable', entry: index, message: 'Legacy source requires an explicit canonical migration mapping.' });
      continue;
    }
    const explicit = explicitMapping(source, mappings, entry);
    if (explicit?.error) {
      blockers.push({ code: 'legacy-mapping-invalid', entry: index, source: source.canonical, message: explicit.error });
      continue;
    }
    if (explicit?.mapping) usedMappings.add(explicit.mapping);
    const capabilities = explicit?.capabilities || knownMapping(source, entry);
    if (!capabilities.length) {
      blockers.push({
        code: 'legacy-capability-unmappable',
        entry: index,
        source: source.canonical,
        message: 'Legacy package is not one of the reviewed Pi capability mappings; declare capabilities before migration.',
      });
      continue;
    }
    records.push(legacyRecord(entry, source, capabilities, projectRef, now));
  }
  for (const mapping of mappings) {
    if (!usedMappings.has(mapping)) {
      blockers.push({ code: 'unused-legacy-mapping', source: mapping?.source || null, message: 'Explicit migration mapping does not match a legacy source.' });
    }
  }
  if (blockers.length) return { blockers };
  const registry = sealExternalCapabilityRegistry({
    schemaVersion: 1,
    recordType: 'devrules-external-capability-adoptions',
    projectRef,
    updatedAt: now,
    adoptions: records.sort((left, right) => left.id.localeCompare(right.id)),
  });
  const issues = validateExternalCapabilityRegistry(registry);
  return issues.length
    ? { blockers: issues.map((message) => ({ code: 'migration-registry-invalid', message })) }
    : { registry, blockers: [] };
}
