import crypto from 'node:crypto';

import {
  DOMAIN_CONTRACTS,
  ROUTING_CONTRACTS,
} from '../../hooks/host-capability-definitions.mjs';

export const EXTERNAL_CAPABILITY_PROVIDER_SCHEMA_VERSION = 1;
export const EXTERNAL_CAPABILITY_PROVIDER_RECORD_TYPE = 'devrules-external-capability-provider-catalog';
export const EXTERNAL_CAPABILITY_PROVIDER_CATALOG_ROLE = 'descriptive-candidate-index';
export const EXTERNAL_CAPABILITY_PROVIDER_HEALTH_STATUSES = Object.freeze([
  'healthy', 'degraded', 'unknown', 'suspended',
]);

const KNOWN_CAPABILITIES = new Map([
  ...Object.keys(ROUTING_CONTRACTS).map((id) => [id, 1]),
  ...Object.keys(DOMAIN_CONTRACTS).map((id) => [id, 1]),
]);
const KINDS = new Set(['package', 'agent-plugin', 'skill', 'mcp-server', 'connector']);
const SOURCE_TYPES = new Set(['npm', 'git', 'local', 'registry', 'connector', 'opaque']);
const HEALTH = new Set(EXTERNAL_CAPABILITY_PROVIDER_HEALTH_STATUSES);
const CATALOG_KEYS = new Set(['schemaVersion', 'recordType', 'catalogRole', 'updatedAt', 'providers', 'digest']);
const PROVIDER_KEYS = new Set(['id', 'displayName', 'kind', 'source', 'provenance', 'compatibility', 'offers', 'health', 'authority', 'notes']);
const SOURCE_KEYS = new Set(['canonical', 'identity', 'type', 'version', 'ref', 'pinned', 'immutable', 'integrity', 'contentDigest']);
const PROVENANCE_KEYS = new Set(['publisher', 'repository', 'license', 'reviewedAt', 'reviewedBy']);
const COMPATIBILITY_KEYS = new Set(['hosts']);
const OFFER_KEYS = new Set(['capability', 'useCases', 'excludedUseCases', 'platforms', 'requiredProjectConstraints', 'excludedProjectConstraints', 'limitations']);
const CAPABILITY_KEYS = new Set(['id', 'version']);
const HEALTH_KEYS = new Set(['status', 'checkedAt', 'expiresAt', 'sourceRef', 'sourceDigest', 'evidenceRef', 'receiptDigest']);
const AUTHORITY_KEYS = new Set(['candidateOnly', 'adoptionRequired', 'installAuthorized', 'executionAuthorized', 'credentialsAuthorized', 'networkAuthorized', 'globalMutationAuthorized', 'productionAuthorized', 'routeEligible']);
const FALSE_AUTHORITY_KEYS = [...AUTHORITY_KEYS].filter((key) => !['candidateOnly', 'adoptionRequired'].includes(key));

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

function sha256(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, allowed, label, issues) {
  if (!object(value)) {
    issues.push(`${label} must be an object`);
    return false;
  }
  for (const key of Object.keys(value)) if (!allowed.has(key)) issues.push(`${label} has unsupported field ${key}`);
  return true;
}

function stableId(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9._:-]*$/.test(value);
}

function line(value, label, issues, { nullable = false, max = 700 } = {}) {
  if (nullable && value === null) return;
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\r\n\0]/.test(value)) {
    issues.push(`${label} must be ${nullable ? 'null or ' : ''}one bounded non-empty line`);
  }
}

function iso(value) {
  return typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value));
}

function nullableIso(value, label, issues) {
  if (value !== null && !iso(value)) issues.push(`${label} must be null or ISO-compatible`);
}

function digestOrNull(value, label, issues) {
  if (value !== null && !/^sha256:[a-f0-9]{64}$/.test(String(value || ''))) issues.push(`${label} must be null or a sha256 digest`);
}

function ids(value, label, issues, { min = 0, max = 60 } = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max || value.some((item) => !stableId(item))) {
    issues.push(`${label} must contain between ${min} and ${max} stable ids`);
    return;
  }
  if (new Set(value).size !== value.length) issues.push(`${label} must not contain duplicates`);
}

function lines(value, label, issues, max = 40) {
  if (!Array.isArray(value) || value.length > max || value.some((item) => (
    typeof item !== 'string' || !item.trim() || item.length > 300 || /[\r\n\0]/.test(item)
  ))) issues.push(`${label} must contain at most ${max} bounded lines`);
}

function evidenceRef(value) {
  return /^(?:test|repo|artifact|receipt|sha256):[a-zA-Z0-9._:/#-]+$/.test(String(value || ''));
}

function knownSecret(value) {
  const text = JSON.stringify(value);
  return [
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
    /\bsk-[A-Za-z0-9_-]{16,}\b/,
    /\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b/,
    /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i,
    /(^|[\s("'`=:\[])(\/(?:Users|Volumes|private|var|tmp|home|mnt)\/)/m,
  ].some((pattern) => pattern.test(text));
}

function sourceRevision(source) {
  return source?.ref || source?.version || null;
}

function healthSemantic(value) {
  const { receiptDigest: _receiptDigest, ...semantic } = value;
  return semantic;
}

export function externalCapabilityProviderHealthDigest(value) {
  return sha256(healthSemantic(value));
}

export function sealExternalCapabilityProviderHealth(value) {
  const semantic = structuredClone(healthSemantic(value));
  return { ...semantic, receiptDigest: externalCapabilityProviderHealthDigest(semantic) };
}

function validateSource(value, label, issues) {
  if (!exactKeys(value, SOURCE_KEYS, label, issues)) return;
  line(value.canonical, `${label}.canonical`, issues);
  line(value.identity, `${label}.identity`, issues, { max: 300 });
  if (!stableId(value.identity)) issues.push(`${label}.identity must be stable`);
  if (!SOURCE_TYPES.has(value.type)) issues.push(`${label}.type is unsupported`);
  for (const key of ['version', 'ref', 'integrity']) line(value[key], `${label}.${key}`, issues, { nullable: true, max: 300 });
  digestOrNull(value.contentDigest, `${label}.contentDigest`, issues);
  if (value.pinned !== true || value.immutable !== true) issues.push(`${label} must be pinned and immutable`);
  if (!value.ref && !value.version) issues.push(`${label} requires an exact ref or version`);
  if (/\?/.test(String(value.canonical || '')) || /(?:https?|ssh):\/\/[^/\s]*@/i.test(String(value.canonical || ''))) {
    issues.push(`${label}.canonical may not contain query data or embedded credentials`);
  }
}

function validateProvenance(value, label, issues) {
  if (!exactKeys(value, PROVENANCE_KEYS, label, issues)) return;
  for (const key of ['publisher', 'repository', 'license']) line(value[key], `${label}.${key}`, issues, { nullable: true });
  if (!iso(value.reviewedAt)) issues.push(`${label}.reviewedAt must be ISO-compatible`);
  if (!stableId(value.reviewedBy)) issues.push(`${label}.reviewedBy must be stable`);
}

function validateOffer(value, label, issues) {
  if (!exactKeys(value, OFFER_KEYS, label, issues)) return;
  if (!exactKeys(value.capability, CAPABILITY_KEYS, `${label}.capability`, issues)) return;
  if (!stableId(value.capability.id)) issues.push(`${label}.capability.id must be stable`);
  if (!Number.isSafeInteger(value.capability.version) || value.capability.version < 1) issues.push(`${label}.capability.version must be positive`);
  if (KNOWN_CAPABILITIES.get(value.capability.id) !== value.capability.version) {
    issues.push(`${label}.capability must reference a known provider-neutral capability version`);
  }
  ids(value.useCases, `${label}.useCases`, issues, { min: 1 });
  ids(value.excludedUseCases, `${label}.excludedUseCases`, issues);
  ids(value.platforms, `${label}.platforms`, issues, { min: 1, max: 30 });
  ids(value.requiredProjectConstraints, `${label}.requiredProjectConstraints`, issues);
  ids(value.excludedProjectConstraints, `${label}.excludedProjectConstraints`, issues);
  lines(value.limitations, `${label}.limitations`, issues);
  for (const item of Array.isArray(value.excludedUseCases) ? value.excludedUseCases : []) if (Array.isArray(value.useCases) && value.useCases.includes(item)) issues.push(`${label} both offers and excludes ${item}`);
  for (const item of Array.isArray(value.excludedProjectConstraints) ? value.excludedProjectConstraints : []) if (Array.isArray(value.requiredProjectConstraints) && value.requiredProjectConstraints.includes(item)) issues.push(`${label} both requires and excludes ${item}`);
}

function validateHealth(value, source, label, issues) {
  if (!exactKeys(value, HEALTH_KEYS, label, issues)) return;
  if (!HEALTH.has(value.status)) issues.push(`${label}.status is unsupported`);
  nullableIso(value.checkedAt, `${label}.checkedAt`, issues);
  nullableIso(value.expiresAt, `${label}.expiresAt`, issues);
  line(value.sourceRef, `${label}.sourceRef`, issues, { nullable: true, max: 300 });
  digestOrNull(value.sourceDigest, `${label}.sourceDigest`, issues);
  if (value.evidenceRef !== null && !evidenceRef(value.evidenceRef)) issues.push(`${label}.evidenceRef must be governed`);
  if (value.receiptDigest !== externalCapabilityProviderHealthDigest(value)) issues.push(`${label}.receiptDigest is stale or invalid`);
  if (value.sourceRef !== sourceRevision(source)) issues.push(`${label}.sourceRef must bind the exact source revision`);
  if (value.sourceDigest !== (source?.contentDigest || null)) issues.push(`${label}.sourceDigest must bind the exact source digest`);
  if (value.status === 'unknown') {
    if (value.checkedAt !== null || value.expiresAt !== null || value.evidenceRef !== null) issues.push(`${label} unknown status may not claim health evidence`);
  } else {
    if (!iso(value.checkedAt) || !iso(value.expiresAt) || !evidenceRef(value.evidenceRef)) issues.push(`${label} non-unknown status requires checkedAt, expiresAt, and evidenceRef`);
    if (!source?.contentDigest) issues.push(`${label} non-unknown status requires source contentDigest`);
    if (iso(value.checkedAt) && iso(value.expiresAt) && Date.parse(value.expiresAt) <= Date.parse(value.checkedAt)) issues.push(`${label}.expiresAt must follow checkedAt`);
  }
}

function validateAuthority(value, label, issues) {
  if (!exactKeys(value, AUTHORITY_KEYS, label, issues)) return;
  if (value.candidateOnly !== true || value.adoptionRequired !== true) issues.push(`${label} must remain candidate-only and adoption-required`);
  for (const key of FALSE_AUTHORITY_KEYS) if (value[key] !== false) issues.push(`${label}.${key} must be false`);
}

export function validateExternalCapabilityProvider(provider, { label = 'provider' } = {}) {
  const issues = [];
  if (!exactKeys(provider, PROVIDER_KEYS, label, issues)) return issues;
  if (!stableId(provider.id) || !provider.id.startsWith('provider:')) issues.push(`${label}.id must be a provider stable id`);
  line(provider.displayName, `${label}.displayName`, issues, { max: 160 });
  if (!KINDS.has(provider.kind)) issues.push(`${label}.kind is unsupported`);
  validateSource(provider.source, `${label}.source`, issues);
  validateProvenance(provider.provenance, `${label}.provenance`, issues);
  if (exactKeys(provider.compatibility, COMPATIBILITY_KEYS, `${label}.compatibility`, issues)) {
    ids(provider.compatibility.hosts, `${label}.compatibility.hosts`, issues, { min: 1, max: 30 });
  }
  if (!Array.isArray(provider.offers) || !provider.offers.length || provider.offers.length > 40) issues.push(`${label}.offers must contain between 1 and 40 entries`);
  else provider.offers.forEach((offer, index) => validateOffer(offer, `${label}.offers[${index}]`, issues));
  const offers = Array.isArray(provider.offers) && provider.offers.length <= 40 ? provider.offers : [];
  const identities = offers.map((offer) => `${offer?.capability?.id}@${offer?.capability?.version}`);
  if (new Set(identities).size !== identities.length) issues.push(`${label}.offers must not duplicate capability identities`);
  validateHealth(provider.health, provider.source, `${label}.health`, issues);
  validateAuthority(provider.authority, `${label}.authority`, issues);
  lines(provider.notes, `${label}.notes`, issues);
  if (knownSecret(provider)) issues.push(`${label} contains prohibited private data`);
  return [...new Set(issues)];
}

function catalogSemantic(value) {
  const { digest: _digest, ...semantic } = value;
  return semantic;
}

export function externalCapabilityProviderCatalogDigest(value) {
  return sha256(catalogSemantic(value));
}

export function sealExternalCapabilityProviderCatalog(value) {
  const semantic = structuredClone(catalogSemantic(value));
  return { ...semantic, digest: externalCapabilityProviderCatalogDigest(semantic) };
}

export function validateExternalCapabilityProviderCatalog(catalog) {
  const issues = [];
  if (!exactKeys(catalog, CATALOG_KEYS, 'provider catalog', issues)) return issues;
  if (catalog.schemaVersion !== EXTERNAL_CAPABILITY_PROVIDER_SCHEMA_VERSION) issues.push('provider catalog schemaVersion is unsupported');
  if (catalog.recordType !== EXTERNAL_CAPABILITY_PROVIDER_RECORD_TYPE) issues.push('provider catalog recordType is unsupported');
  if (catalog.catalogRole !== EXTERNAL_CAPABILITY_PROVIDER_CATALOG_ROLE) issues.push('provider catalog role is unsupported');
  if (!iso(catalog.updatedAt)) issues.push('provider catalog updatedAt must be ISO-compatible');
  if (!Array.isArray(catalog.providers) || catalog.providers.length > 200) issues.push('provider catalog providers must be a bounded array');
  const idsSeen = new Set();
  for (const [index, provider] of (Array.isArray(catalog.providers) && catalog.providers.length <= 200 ? catalog.providers : []).entries()) {
    issues.push(...validateExternalCapabilityProvider(provider, { label: `provider catalog.providers[${index}]` }));
    if (idsSeen.has(provider?.id)) issues.push(`provider catalog duplicates id ${provider.id}`);
    idsSeen.add(provider?.id);
  }
  if (catalog.digest !== externalCapabilityProviderCatalogDigest(catalog)) issues.push('provider catalog digest is stale or invalid');
  if (knownSecret(catalog)) issues.push('provider catalog contains prohibited private data');
  return [...new Set(issues)];
}

export function parseExternalCapabilityProviderIdentity(value) {
  const text = String(value || '').trim();
  const match = /^(.*)@(\d+)$/.exec(text);
  const id = match ? match[1] : text;
  const version = match ? Number(match[2]) : 1;
  if (!stableId(id) || !Number.isSafeInteger(version) || version < 1) throw new Error('capability identity must be <stable-id>[@positive-version]');
  return { id, version };
}
