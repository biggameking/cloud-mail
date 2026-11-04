import crypto from 'node:crypto';

import { assertNoKnownSecrets } from './retrospective-privacy.mjs';

export const EXTERNAL_CAPABILITY_ADOPTION_SCHEMA_VERSION = 1;
export const EXTERNAL_CAPABILITY_RECORD_TYPE = 'devrules-external-capability-adoptions';
export const EXTERNAL_CAPABILITY_KINDS = Object.freeze([
  'package',
  'agent-plugin',
  'skill',
  'mcp-server',
  'connector',
]);
export const EXTERNAL_CAPABILITY_LIFECYCLE_STATES = Object.freeze([
  'proposed',
  'reviewed',
  'installed',
  'observing',
  'retained',
  'superseded',
  'retired',
  'rejected',
]);
export const EXTERNAL_CAPABILITY_DISPOSITIONS = Object.freeze([
  'retain-project',
  'native-map',
  'strengthen-existing',
  'add-shared',
  'experiment',
  'defer',
  'reject-risk',
  'retire-supersede',
]);
export const EXTERNAL_CAPABILITY_OUTCOMES = Object.freeze(['pass', 'partial', 'fail', 'cancelled']);

const KINDS = new Set(EXTERNAL_CAPABILITY_KINDS);
const STATES = new Set(EXTERNAL_CAPABILITY_LIFECYCLE_STATES);
const DISPOSITIONS = new Set(EXTERNAL_CAPABILITY_DISPOSITIONS);
const OUTCOMES = new Set(EXTERNAL_CAPABILITY_OUTCOMES);
const SCOPES = new Set(['project']);
const SOURCE_TYPES = new Set(['npm', 'git', 'local', 'registry', 'connector', 'opaque']);
const SIDE_EFFECTS = new Set(['none', 'read-only', 'project-files', 'external-state', 'full-system']);
const STRUCTURAL_STATUSES = new Set(['planned', 'current', 'missing', 'drifted', 'unmanaged', 'retired', 'unknown']);
const REGISTRY_KEYS = new Set(['schemaVersion', 'recordType', 'projectRef', 'updatedAt', 'adoptions', 'digest']);
const RECORD_KEYS = new Set([
  'id', 'host', 'kind', 'source', 'scope', 'projectRef', 'provenance', 'capabilities',
  'resources', 'authority', 'privacy', 'lifecycle', 'observation', 'evolution',
]);
const SOURCE_KEYS = new Set([
  'canonical', 'identity', 'type', 'version', 'ref', 'pinned', 'immutable', 'integrity', 'contentDigest',
]);
const PROVENANCE_KEYS = new Set(['publisher', 'repository', 'license', 'retrievedAt', 'reviewedAt', 'reviewedBy']);
const CAPABILITY_KEYS = new Set(['id', 'version', 'expectedUseCases', 'nativeAlternatives', 'rationale']);
const RESOURCE_KEYS = new Set(['kind', 'id', 'owner']);
const AUTHORITY_KEYS = new Set([
  'installer', 'decisionActor', 'maxSideEffect', 'projectTrustRequired', 'globalMutationProhibited',
]);
const PRIVACY_KEYS = new Set([
  'credentialsOwner', 'dataEgress', 'cookieAuth', 'cachePolicy', 'logPolicy', 'sensitiveInputs',
]);
const LIFECYCLE_KEYS = new Set([
  'state', 'proposedAt', 'reviewedAt', 'installedAt', 'updatedAt', 'retiredAt', 'supersededBy',
]);
const OBSERVATION_KEYS = new Set([
  'structuralStatus', 'aggregate', 'reviewedCases', 'failures', 'limitations', 'lastObservedAt',
]);
const EVOLUTION_KEYS = new Set(['candidateId', 'existingOwner', 'disposition', 'promotionRef', 'monitoringRefs']);
const REVIEWED_CASE_KEYS = new Set([
  'caseId', 'observedAt', 'outcome', 'summary', 'evidenceRef', 'acceptedAt', 'acceptedBy',
]);
const AGGREGATE_KEYS = new Set([
  'windowStart', 'windowEnd', 'count', 'outcomes', 'durationMsP50', 'durationMsP90',
  'retryCount', 'acceptedAt', 'acceptedBy',
]);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

export function externalCapabilityDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

function stableId(value) {
  return /^[a-z0-9][a-z0-9._:-]*$/.test(String(value || ''));
}

function isoOrNull(value) {
  return value === null || value === '' || Number.isFinite(Date.parse(String(value || '')));
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, allowed, label, issues) {
  for (const key of Object.keys(value || {})) {
    if (!allowed.has(key)) issues.push(`${label} has unsupported field ${key}`);
  }
}

function strings(value, label, issues, { max = 40, bounded = 200 } = {}) {
  if (!Array.isArray(value) || value.length > max || value.some((item) => (
    typeof item !== 'string' || !item.trim() || item.length > bounded || /[\r\n\0]/.test(item)
  ))) issues.push(`${label} must contain at most ${max} bounded non-empty strings`);
}

function nullableString(value, label, issues, max = 500) {
  if (value !== null && (typeof value !== 'string' || value.length > max || /[\r\n\0]/.test(value))) {
    issues.push(`${label} must be null or one bounded line`);
  }
}

function nonNegativeInteger(value, label, issues) {
  if (!Number.isSafeInteger(value) || value < 0) issues.push(`${label} must be a non-negative safe integer`);
}

function validateSource(value, label, issues) {
  if (!isObject(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  exactKeys(value, SOURCE_KEYS, label, issues);
  if (!String(value.canonical || '').trim() || /[\r\n\0]/.test(value.canonical)) issues.push(`${label}.canonical is required`);
  if (!String(value.identity || '').trim() || /[\r\n\0]/.test(value.identity)) issues.push(`${label}.identity is required`);
  if (!SOURCE_TYPES.has(value.type)) issues.push(`${label}.type is unsupported`);
  for (const key of ['version', 'ref', 'integrity', 'contentDigest']) nullableString(value[key], `${label}.${key}`, issues);
  if (typeof value.pinned !== 'boolean' || typeof value.immutable !== 'boolean') {
    issues.push(`${label}.pinned and ${label}.immutable must be booleans`);
  }
  if (value.immutable && !value.pinned) issues.push(`${label}.immutable contradicts an unpinned source`);
  if (/\?/.test(value.canonical) || /(?:https?|ssh):\/\/[^/\s]*@/i.test(value.canonical)) {
    issues.push(`${label}.canonical may not contain URL query or embedded credentials`);
  }
}

function validateProvenance(value, label, issues) {
  if (!isObject(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  exactKeys(value, PROVENANCE_KEYS, label, issues);
  for (const key of ['publisher', 'repository', 'license', 'reviewedBy']) nullableString(value[key], `${label}.${key}`, issues);
  for (const key of ['retrievedAt', 'reviewedAt']) if (!isoOrNull(value[key])) issues.push(`${label}.${key} must be null or ISO-compatible`);
  if (typeof value.repository === 'string' && (/\?/.test(value.repository) || /(?:https?|ssh):\/\/[^/\s]*@/i.test(value.repository))) {
    issues.push(`${label}.repository may not contain URL query or embedded credentials`);
  }
}

function validateCapabilities(value, label, issues) {
  if (!Array.isArray(value) || !value.length) {
    issues.push(`${label} must contain at least one capability mapping`);
    return;
  }
  const identities = new Set();
  for (const [index, item] of value.entries()) {
    const itemLabel = `${label}[${index}]`;
    if (!isObject(item)) {
      issues.push(`${itemLabel} must be an object`);
      continue;
    }
    exactKeys(item, CAPABILITY_KEYS, itemLabel, issues);
    if (!stableId(item.id)) issues.push(`${itemLabel}.id must be stable`);
    if (!Number.isSafeInteger(item.version) || item.version < 1) issues.push(`${itemLabel}.version must be positive`);
    const identity = `${item.id}@${item.version}`;
    if (identities.has(identity)) issues.push(`${label} duplicates ${identity}`);
    identities.add(identity);
    strings(item.expectedUseCases, `${itemLabel}.expectedUseCases`, issues, { max: 12, bounded: 160 });
    strings(item.nativeAlternatives, `${itemLabel}.nativeAlternatives`, issues, { max: 12, bounded: 160 });
    if (typeof item.rationale !== 'string' || !item.rationale.trim() || item.rationale.length > 500 || /[\r\n\0]/.test(item.rationale)) {
      issues.push(`${itemLabel}.rationale must be one bounded non-empty line`);
    }
  }
}

function validateResources(value, label, issues) {
  if (!Array.isArray(value) || value.length > 200) {
    issues.push(`${label} must be an array with at most 200 entries`);
    return;
  }
  for (const [index, item] of value.entries()) {
    const itemLabel = `${label}[${index}]`;
    if (!isObject(item)) {
      issues.push(`${itemLabel} must be an object`);
      continue;
    }
    exactKeys(item, RESOURCE_KEYS, itemLabel, issues);
    for (const key of RESOURCE_KEYS) if (!stableId(item[key])) issues.push(`${itemLabel}.${key} must be stable`);
  }
}

function validateAuthority(value, label, issues) {
  if (!isObject(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  exactKeys(value, AUTHORITY_KEYS, label, issues);
  if (!stableId(value.installer) || !stableId(value.decisionActor)) issues.push(`${label} installer and decisionActor must be stable`);
  if (!SIDE_EFFECTS.has(value.maxSideEffect)) issues.push(`${label}.maxSideEffect is unsupported`);
  if (typeof value.projectTrustRequired !== 'boolean' || value.globalMutationProhibited !== true) {
    issues.push(`${label} must explicitly prohibit global mutation and declare project trust`);
  }
}

function validatePrivacy(value, label, issues) {
  if (!isObject(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  exactKeys(value, PRIVACY_KEYS, label, issues);
  for (const key of PRIVACY_KEYS) if (!stableId(value[key])) issues.push(`${label}.${key} must be a stable policy id`);
  if (!['structural-only', 'local-aggregate-only', 'none'].includes(value.logPolicy)) {
    issues.push(`${label}.logPolicy may not authorize raw telemetry`);
  }
}

function validateLifecycle(value, label, issues) {
  if (!isObject(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  exactKeys(value, LIFECYCLE_KEYS, label, issues);
  if (!STATES.has(value.state)) issues.push(`${label}.state is unsupported`);
  for (const key of ['proposedAt', 'reviewedAt', 'installedAt', 'updatedAt', 'retiredAt']) {
    if (!isoOrNull(value[key])) issues.push(`${label}.${key} must be null or ISO-compatible`);
  }
  nullableString(value.supersededBy, `${label}.supersededBy`, issues);
  if (value.state === 'retired' && !value.retiredAt) issues.push(`${label}.retiredAt is required for retired state`);
  if (value.state === 'superseded' && !value.supersededBy) issues.push(`${label}.supersededBy is required for superseded state`);
}

function validateReviewedCase(value, label, issues) {
  if (!isObject(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  exactKeys(value, REVIEWED_CASE_KEYS, label, issues);
  if (!stableId(value.caseId)) issues.push(`${label}.caseId must be stable`);
  if (!isoOrNull(value.observedAt) || !value.observedAt || !isoOrNull(value.acceptedAt) || !value.acceptedAt) {
    issues.push(`${label} observedAt and acceptedAt must be ISO-compatible`);
  }
  if (!OUTCOMES.has(value.outcome)) issues.push(`${label}.outcome is unsupported`);
  if (typeof value.summary !== 'string' || !value.summary.trim() || value.summary.length > 400 || /[\r\n\0]/.test(value.summary)) {
    issues.push(`${label}.summary must be one bounded non-empty paraphrase`);
  }
  if (!/^(?:test|repo|artifact|receipt|sha256):[a-zA-Z0-9._:/#-]+$/.test(String(value.evidenceRef || ''))) {
    issues.push(`${label}.evidenceRef must be an opaque governed reference`);
  }
  if (!stableId(value.acceptedBy)) issues.push(`${label}.acceptedBy must be stable`);
}

function validateAggregate(value, label, issues) {
  if (value === null) return;
  if (!isObject(value)) {
    issues.push(`${label} must be null or an object`);
    return;
  }
  exactKeys(value, AGGREGATE_KEYS, label, issues);
  for (const key of ['windowStart', 'windowEnd', 'acceptedAt']) {
    if (!value[key] || !isoOrNull(value[key])) issues.push(`${label}.${key} must be ISO-compatible`);
  }
  for (const key of ['count', 'durationMsP50', 'durationMsP90', 'retryCount']) nonNegativeInteger(value[key], `${label}.${key}`, issues);
  if (!isObject(value.outcomes)) issues.push(`${label}.outcomes must be an object`);
  else {
    exactKeys(value.outcomes, OUTCOMES, `${label}.outcomes`, issues);
    for (const outcome of OUTCOMES) nonNegativeInteger(value.outcomes[outcome], `${label}.outcomes.${outcome}`, issues);
  }
  if (!stableId(value.acceptedBy)) issues.push(`${label}.acceptedBy must be stable`);
}

function validateObservation(value, label, issues) {
  if (!isObject(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  exactKeys(value, OBSERVATION_KEYS, label, issues);
  if (!STRUCTURAL_STATUSES.has(value.structuralStatus)) issues.push(`${label}.structuralStatus is unsupported`);
  validateAggregate(value.aggregate, `${label}.aggregate`, issues);
  if (!Array.isArray(value.reviewedCases) || value.reviewedCases.length > 100) issues.push(`${label}.reviewedCases must be bounded`);
  else value.reviewedCases.forEach((item, index) => validateReviewedCase(item, `${label}.reviewedCases[${index}]`, issues));
  strings(value.failures, `${label}.failures`, issues);
  strings(value.limitations, `${label}.limitations`, issues);
  if (!isoOrNull(value.lastObservedAt)) issues.push(`${label}.lastObservedAt must be null or ISO-compatible`);
}

function validateEvolution(value, label, issues) {
  if (!isObject(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  exactKeys(value, EVOLUTION_KEYS, label, issues);
  for (const key of ['candidateId', 'existingOwner', 'promotionRef']) nullableString(value[key], `${label}.${key}`, issues);
  if (!DISPOSITIONS.has(value.disposition)) issues.push(`${label}.disposition is unsupported`);
  strings(value.monitoringRefs, `${label}.monitoringRefs`, issues);
}

export function validateExternalCapabilityAdoption(record, { label = 'adoption' } = {}) {
  const issues = [];
  if (!isObject(record)) return [`${label} must be an object`];
  exactKeys(record, RECORD_KEYS, label, issues);
  if (!/^adoption-[a-f0-9]{16}$/.test(String(record.id || ''))) issues.push(`${label}.id is invalid`);
  if (!stableId(record.host)) issues.push(`${label}.host must be stable`);
  if (!KINDS.has(record.kind)) issues.push(`${label}.kind is unsupported`);
  if (!SCOPES.has(record.scope)) issues.push(`${label}.scope must be project`);
  if (!/^project-[a-f0-9]{16}$/.test(String(record.projectRef || ''))) issues.push(`${label}.projectRef is invalid`);
  validateSource(record.source, `${label}.source`, issues);
  validateProvenance(record.provenance, `${label}.provenance`, issues);
  validateCapabilities(record.capabilities, `${label}.capabilities`, issues);
  validateResources(record.resources, `${label}.resources`, issues);
  validateAuthority(record.authority, `${label}.authority`, issues);
  validatePrivacy(record.privacy, `${label}.privacy`, issues);
  validateLifecycle(record.lifecycle, `${label}.lifecycle`, issues);
  validateObservation(record.observation, `${label}.observation`, issues);
  validateEvolution(record.evolution, `${label}.evolution`, issues);
  const privateIssues = assertNoKnownSecrets(JSON.stringify(record));
  for (const issue of privateIssues) issues.push(`${label} contains prohibited private data (${issue})`);
  return issues;
}

function registrySemantic(registry) {
  const { digest: _digest, ...semantic } = registry;
  return semantic;
}

export function sealExternalCapabilityRegistry(registry) {
  const semantic = structuredClone(registrySemantic(registry));
  return { ...semantic, digest: externalCapabilityDigest(semantic) };
}

export function emptyExternalCapabilityRegistry(projectRef, observedAt = new Date().toISOString()) {
  return sealExternalCapabilityRegistry({
    schemaVersion: EXTERNAL_CAPABILITY_ADOPTION_SCHEMA_VERSION,
    recordType: EXTERNAL_CAPABILITY_RECORD_TYPE,
    projectRef,
    updatedAt: observedAt,
    adoptions: [],
  });
}

export function validateExternalCapabilityRegistry(registry) {
  const issues = [];
  if (!isObject(registry)) return ['adoption registry must be an object'];
  exactKeys(registry, REGISTRY_KEYS, 'adoption registry', issues);
  if (registry.schemaVersion !== EXTERNAL_CAPABILITY_ADOPTION_SCHEMA_VERSION) issues.push('adoption registry schemaVersion is unsupported');
  if (registry.recordType !== EXTERNAL_CAPABILITY_RECORD_TYPE) issues.push('adoption registry recordType is unsupported');
  if (!/^project-[a-f0-9]{16}$/.test(String(registry.projectRef || ''))) issues.push('adoption registry projectRef is invalid');
  if (!registry.updatedAt || !isoOrNull(registry.updatedAt)) issues.push('adoption registry updatedAt must be ISO-compatible');
  if (!Array.isArray(registry.adoptions)) issues.push('adoption registry adoptions must be an array');
  const ids = new Set();
  const identities = new Set();
  for (const [index, record] of (registry.adoptions || []).entries()) {
    issues.push(...validateExternalCapabilityAdoption(record, { label: `adoption registry.adoptions[${index}]` }));
    if (ids.has(record?.id)) issues.push(`adoption registry duplicates id ${record.id}`);
    ids.add(record?.id);
    const identity = `${record?.host}:${record?.kind}:${record?.source?.identity}`;
    if (identities.has(identity)) issues.push(`adoption registry duplicates identity ${identity}`);
    identities.add(identity);
    if (record?.projectRef !== registry.projectRef) issues.push(`${record?.id || index} projectRef differs from registry`);
  }
  if (registry.digest !== externalCapabilityDigest(registrySemantic(registry))) issues.push('adoption registry digest is stale or invalid');
  const privateIssues = assertNoKnownSecrets(JSON.stringify(registry));
  for (const issue of privateIssues) issues.push(`adoption registry contains prohibited private data (${issue})`);
  return [...new Set(issues)];
}

export function adoptionRecordId(host, kind, sourceIdentity) {
  return `adoption-${crypto.createHash('sha256').update(`${host}\0${kind}\0${sourceIdentity}`).digest('hex').slice(0, 16)}`;
}

export function parseCapabilityIdentity(value) {
  const text = String(value || '').trim();
  const match = /^(.*)@(\d+)$/.exec(text);
  return { id: match ? match[1] : text, version: match ? Number(match[2]) : 1 };
}
