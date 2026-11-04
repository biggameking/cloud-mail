import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const EXTERNAL_SIDECAR_SCHEMA_VERSION = 1;
export const EXTERNAL_SIDECAR_CATALOG_RECORD_TYPE = 'devrules-external-sidecar-catalog';
export const EXTERNAL_SIDECAR_DEVICE_RECORD_TYPE = 'devrules-external-sidecar-device-overlay';

const ID = /^[a-z0-9][a-z0-9._:-]{0,119}$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const GIT_SHA = /^[a-f0-9]{40}$/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const MAX_JSON_BYTES = 256 * 1024;
const INTENT_STATES = new Set(['candidate', 'approved', 'disabled']);
const INSTALLATION_STATES = new Set(['not-installed', 'installed']);
const AVAILABILITY = new Set(['unknown', 'available', 'unavailable']);
const HEALTH = new Set(['unknown', 'healthy', 'degraded', 'failed']);
const AUTHORITY_KEYS = [
  'installAuthorized', 'executionAuthorized', 'routingAuthorized',
  'credentialsAuthorized', 'globalMutationAuthorized', 'productionAuthorized',
  'publicationAuthorized',
];

export class ExternalSidecarError extends Error {
  constructor(code, message, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ExternalSidecarError';
    this.code = code;
  }
}

function fail(code, message, cause) { throw new ExternalSidecarError(code, message, cause); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}
export function externalSidecarDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}
function semantic(value) { const { digest: _digest, ...body } = value; return body; }
function shape(value, keys, label, code = 'external-sidecar-invalid') {
  if (!object(value) || Object.keys(value).sort().join('\0') !== [...keys].sort().join('\0')) {
    fail(code, `${label} has an invalid shape`);
  }
}
function id(value, label) {
  if (!ID.test(String(value || ''))) fail('external-sidecar-id-invalid', `${label} must be a stable id`);
  return value;
}
function line(value, label, max = 500) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\r\n\0]/.test(value)) {
    fail('external-sidecar-text-invalid', `${label} must be one bounded non-empty line`);
  }
  return value.trim();
}
function timestamp(value, label, nullable = false) {
  if (nullable && value === null) return;
  if (typeof value !== 'string' || !ISO.test(value) || Number.isNaN(Date.parse(value))) {
    fail('external-sidecar-timestamp-invalid', `${label} must be an exact UTC timestamp`);
  }
}
function stableIds(values, label) {
  if (!Array.isArray(values) || values.length > 40 || values.some((value) => !ID.test(String(value || '')))
    || new Set(values).size !== values.length) {
    fail('external-sidecar-capabilities-invalid', `${label} must be a unique bounded stable-id array`);
  }
  return [...values].sort();
}

export function zeroExternalSidecarAuthority() {
  return Object.freeze(Object.fromEntries(AUTHORITY_KEYS.map((key) => [key, false])));
}
function authority(value, label) {
  shape(value, AUTHORITY_KEYS, label, 'external-sidecar-authority-invalid');
  if (AUTHORITY_KEYS.some((key) => value[key] !== false)) {
    fail('external-sidecar-authority-invalid', `${label} must grant zero authority`);
  }
}

const UNIVERSAL = new Set(['', 'universal', 'common', 'shared', 'global', 'all-devices', 'cross-device', '通用', '全设备', '所有设备', '跨设备']);
const DEVICE = new Set(['device-local', 'device', 'local', 'local-only', 'current-device', 'this-device', 'machine-only', '本机', '当前设备', '设备专用', '仅此设备']);
export function normalizeExternalSidecarDistribution(value = 'universal') {
  if (object(value)) {
    shape(value, ['appliesTo', 'mode', 'synced'], 'sidecar distribution', 'external-sidecar-distribution-invalid');
    const expected = normalizeExternalSidecarDistribution(value.mode);
    if (value.synced !== expected.synced || value.appliesTo !== expected.appliesTo) {
      fail('external-sidecar-distribution-invalid', 'sidecar distribution fields contradict one another');
    }
    return expected;
  }
  const raw = String(value ?? '').trim().toLowerCase();
  if (UNIVERSAL.has(raw)) return { mode: 'universal', synced: true, appliesTo: 'all-devices' };
  if (DEVICE.has(raw)) return { mode: 'device-local', synced: false, appliesTo: 'current-device' };
  fail('external-sidecar-distribution-invalid', 'sidecar distribution must be universal or device-local');
}
export function inferExternalSidecarDistribution(text) {
  const value = String(text || '');
  if (/(?:\bdevice[- ]?local\b|\blocal[- ]?only\b|\bcurrent[- ]?device\b|\bthis[- ]?device\b|本机|当前设备|这台(?:电脑|设备)|设备专用|仅此设备|只在本地)/i.test(value)) {
    return normalizeExternalSidecarDistribution('device-local');
  }
  return normalizeExternalSidecarDistribution('universal');
}

export function normalizeExternalSidecarSource(input, { distribution = 'universal' } = {}) {
  const value = line(String(input || ''), 'sidecar source', 900);
  if (/\?/.test(value) || /(?:https?|ssh):\/\/[^/\s]*@/i.test(value)) {
    fail('external-sidecar-source-invalid', 'sidecar source may not contain query data or embedded credentials');
  }
  const mode = normalizeExternalSidecarDistribution(distribution).mode;
  if (/^(?:git:)?https:\/\/github\.com\//i.test(value)) {
    const split = value.lastIndexOf('#');
    const repository = split >= 0 ? value.slice(0, split) : value;
    const ref = split >= 0 ? value.slice(split + 1).toLowerCase() : '';
    if (!GIT_SHA.test(ref) || !/^(?:git:)?https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/i.test(repository)) {
      fail('external-sidecar-source-invalid', 'Git sidecars require a credential-free GitHub URL and immutable commit');
    }
    const repo = repository.replace(/^git:/i, '').replace(/\.git$/i, '').toLowerCase();
    return { canonical: `git:${repo}.git#${ref}`, identity: `git:${externalSidecarDigest(repo)}`, type: 'git', version: null, ref, contentDigest: null };
  }
  for (const type of ['npm', 'registry', 'connector']) {
    if (!value.startsWith(`${type}:`)) continue;
    const spec = value.slice(type.length + 1);
    const split = spec.lastIndexOf('@');
    const name = split > 0 ? spec.slice(0, split) : '';
    const version = split > 0 ? spec.slice(split + 1) : '';
    if (!name || !SEMVER.test(version) || !/^[A-Za-z0-9@._:/-]+$/.test(name)) {
      fail('external-sidecar-source-invalid', `${type} sidecars require an exact semantic version`);
    }
    return { canonical: `${type}:${name}@${version}`, identity: `${type}:${name.toLowerCase()}`, type, version, ref: null, contentDigest: null };
  }
  if (value.startsWith('local:repo:')) {
    const relative = value.slice('local:repo:'.length);
    if (mode !== 'device-local' || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) {
      fail('external-sidecar-source-invalid', 'local sidecars are device-local and repository-relative only');
    }
    return { canonical: `local:repo:${relative.replaceAll('\\', '/')}`, identity: `local:${externalSidecarDigest(relative)}`, type: 'local', version: null, ref: null, contentDigest: null };
  }
  fail('external-sidecar-source-invalid', 'unsupported sidecar source');
}

function validateSource(value, distribution, label) {
  shape(value, ['canonical', 'contentDigest', 'identity', 'ref', 'type', 'version'], label, 'external-sidecar-source-invalid');
  line(value.canonical, `${label}.canonical`, 900); line(value.identity, `${label}.identity`, 300);
  if (value.contentDigest !== null && !SHA256.test(value.contentDigest)) fail('external-sidecar-source-invalid', `${label}.contentDigest is invalid`);
  if (value.type === 'git' && (!GIT_SHA.test(String(value.ref || '')) || value.version !== null)) fail('external-sidecar-source-invalid', `${label} Git ref is not immutable`);
  if (['npm', 'registry', 'connector'].includes(value.type) && (!SEMVER.test(String(value.version || '')) || value.ref !== null)) fail('external-sidecar-source-invalid', `${label} version is not exact`);
  if (value.type === 'local' && (distribution.mode !== 'device-local' || value.ref !== null || value.version !== null)) fail('external-sidecar-source-invalid', `${label} local source is not device-local`);
  if (!['git', 'npm', 'registry', 'connector', 'local'].includes(value.type)) fail('external-sidecar-source-invalid', `${label}.type is unsupported`);
}

export function buildExternalSidecarRecord({ id: sidecarId, displayName = sidecarId, distribution = 'universal', source, capabilities = [], state = 'candidate', now = new Date().toISOString() }) {
  const dist = normalizeExternalSidecarDistribution(distribution); timestamp(now, 'sidecar now');
  const record = {
    id: id(sidecarId, 'sidecar id'), displayName: line(displayName, 'sidecar displayName', 160),
    distribution: dist, source: normalizeExternalSidecarSource(source, { distribution: dist }),
    capabilities: stableIds(capabilities, 'sidecar capabilities'), state,
    authority: { ...zeroExternalSidecarAuthority() }, createdAt: now, updatedAt: now,
  };
  return validateExternalSidecarRecord(record);
}
export function validateExternalSidecarRecord(record, { label = 'sidecar' } = {}) {
  shape(record, ['authority', 'capabilities', 'createdAt', 'displayName', 'distribution', 'id', 'source', 'state', 'updatedAt'], label);
  id(record.id, `${label}.id`); line(record.displayName, `${label}.displayName`, 160);
  const dist = normalizeExternalSidecarDistribution(record.distribution);
  validateSource(record.source, dist, `${label}.source`); stableIds(record.capabilities, `${label}.capabilities`);
  if (!INTENT_STATES.has(record.state)) fail('external-sidecar-state-invalid', `${label}.state is unsupported`);
  authority(record.authority, `${label}.authority`); timestamp(record.createdAt, `${label}.createdAt`); timestamp(record.updatedAt, `${label}.updatedAt`);
  if (Date.parse(record.updatedAt) < Date.parse(record.createdAt)) fail('external-sidecar-timestamp-invalid', `${label}.updatedAt precedes createdAt`);
  return record;
}

export function sealExternalSidecarCatalog(value) { return { ...structuredClone(semantic(value)), digest: externalSidecarDigest(semantic(value)) }; }
export function emptyExternalSidecarCatalog(now = new Date().toISOString()) {
  return sealExternalSidecarCatalog({ schemaVersion: 1, recordType: EXTERNAL_SIDECAR_CATALOG_RECORD_TYPE, defaultDistribution: 'universal', updatedAt: now, sidecars: [] });
}
export function validateExternalSidecarCatalog(catalog) {
  shape(catalog, ['defaultDistribution', 'digest', 'recordType', 'schemaVersion', 'sidecars', 'updatedAt'], 'sidecar catalog', 'external-sidecar-catalog-invalid');
  if (catalog.schemaVersion !== 1 || catalog.recordType !== EXTERNAL_SIDECAR_CATALOG_RECORD_TYPE || catalog.defaultDistribution !== 'universal' || !Array.isArray(catalog.sidecars) || catalog.sidecars.length > 200) fail('external-sidecar-catalog-invalid', 'sidecar catalog metadata is invalid');
  timestamp(catalog.updatedAt, 'sidecar catalog.updatedAt');
  const seen = new Set();
  catalog.sidecars.forEach((record, index) => {
    validateExternalSidecarRecord(record, { label: `sidecar catalog.sidecars[${index}]` });
    if (record.distribution.mode !== 'universal') fail('external-sidecar-catalog-device-local-forbidden', 'shared catalog may contain universal sidecars only');
    if (seen.has(record.id)) fail('external-sidecar-catalog-invalid', `sidecar catalog duplicates ${record.id}`); seen.add(record.id);
  });
  if (catalog.digest !== externalSidecarDigest(semantic(catalog))) fail('external-sidecar-catalog-digest-invalid', 'sidecar catalog digest is stale');
  return catalog;
}

export function privacySafeDevicePath(value) { return `device-path:${externalSidecarDigest(line(String(value || ''), 'device path', 2000))}`; }
function validateRealization(value, target, label) {
  shape(value, ['availability', 'checkedAt', 'checkoutRef', 'distribution', 'enabled', 'health', 'id', 'installationState', 'sourceDigest', 'sourceIdentity', 'sourceRef'], label, 'external-sidecar-realization-invalid');
  id(value.id, `${label}.id`); const dist = normalizeExternalSidecarDistribution(value.distribution);
  if (!target || target.id !== value.id || target.distribution.mode !== dist.mode) fail('external-sidecar-overlay-drift', `${label} has no matching sidecar intent`);
  if (value.sourceIdentity !== target.source.identity || value.sourceRef !== (target.source.ref || target.source.version || null) || value.sourceDigest !== target.source.contentDigest) fail('external-sidecar-overlay-drift', `${label} source drifted from intent`);
  if (!INSTALLATION_STATES.has(value.installationState) || !AVAILABILITY.has(value.availability) || !HEALTH.has(value.health) || typeof value.enabled !== 'boolean') fail('external-sidecar-realization-invalid', `${label} state is invalid`);
  if (value.checkoutRef !== null && !/^device-path:sha256:[a-f0-9]{64}$/.test(value.checkoutRef)) fail('external-sidecar-realization-invalid', `${label}.checkoutRef is invalid`);
  timestamp(value.checkedAt, `${label}.checkedAt`, true);
  if (value.installationState === 'not-installed') {
    if (value.checkoutRef !== null || value.checkedAt !== null || value.enabled || !['unknown', 'unavailable'].includes(value.availability) || value.health !== 'unknown') fail('external-sidecar-realization-invalid', `${label} not-installed state claims runtime evidence`);
  } else {
    if (value.checkoutRef === null) fail('external-sidecar-realization-invalid', `${label} installed state requires checkoutRef`);
    if (value.checkedAt === null && (value.availability !== 'unknown' || value.health !== 'unknown' || value.enabled)) fail('external-sidecar-realization-invalid', `${label} unchecked installation claims runtime evidence`);
    if (value.checkedAt !== null) {
      if (value.availability === 'unknown' || value.health === 'unknown') fail('external-sidecar-realization-invalid', `${label} checked installation requires concrete status`);
      if (value.availability === 'available' && !['healthy', 'degraded'].includes(value.health)) fail('external-sidecar-realization-invalid', `${label} available health is incompatible`);
      if (value.availability === 'unavailable' && value.health !== 'failed') fail('external-sidecar-realization-invalid', `${label} unavailable runtime must be failed`);
      if (value.enabled && (value.availability !== 'available' || !['healthy', 'degraded'].includes(value.health))) fail('external-sidecar-realization-invalid', `${label} cannot be enabled`);
    }
  }
}
export function buildExternalSidecarRealization({ sidecar, installationState = 'not-installed', checkoutPath = null, availability = 'unknown', health = 'unknown', enabled = false, checkedAt = null }) {
  validateExternalSidecarRecord(sidecar);
  const value = { id: sidecar.id, distribution: sidecar.distribution, sourceIdentity: sidecar.source.identity, sourceRef: sidecar.source.ref || sidecar.source.version || null, sourceDigest: sidecar.source.contentDigest, installationState, checkoutRef: checkoutPath === null ? null : privacySafeDevicePath(checkoutPath), availability, health, enabled: Boolean(enabled), checkedAt };
  validateRealization(value, sidecar, `realization ${sidecar.id}`); return value;
}

export function sealExternalSidecarDeviceOverlay(value) { return { ...structuredClone(semantic(value)), digest: externalSidecarDigest(semantic(value)) }; }
export function emptyExternalSidecarDeviceOverlay(deviceId, sharedCatalogDigest, now = new Date().toISOString()) {
  id(deviceId, 'deviceId'); if (!SHA256.test(sharedCatalogDigest)) fail('external-sidecar-overlay-invalid', 'sharedCatalogDigest is invalid'); timestamp(now, 'device overlay now');
  return sealExternalSidecarDeviceOverlay({ schemaVersion: 1, recordType: EXTERNAL_SIDECAR_DEVICE_RECORD_TYPE, deviceId, sharedCatalogDigest, updatedAt: now, realizations: [], deviceLocalSidecars: [] });
}
export function validateExternalSidecarDeviceOverlay(overlay, catalog) {
  validateExternalSidecarCatalog(catalog);
  shape(overlay, ['deviceId', 'deviceLocalSidecars', 'digest', 'realizations', 'recordType', 'schemaVersion', 'sharedCatalogDigest', 'updatedAt'], 'sidecar device overlay', 'external-sidecar-overlay-invalid');
  if (overlay.schemaVersion !== 1 || overlay.recordType !== EXTERNAL_SIDECAR_DEVICE_RECORD_TYPE || !ID.test(String(overlay.deviceId || '')) || overlay.sharedCatalogDigest !== catalog.digest || !Array.isArray(overlay.realizations) || overlay.realizations.length > 400 || !Array.isArray(overlay.deviceLocalSidecars) || overlay.deviceLocalSidecars.length > 200) fail('external-sidecar-overlay-invalid', 'sidecar device overlay metadata is invalid or stale');
  timestamp(overlay.updatedAt, 'sidecar device overlay.updatedAt');
  const shared = new Map(catalog.sidecars.map((record) => [record.id, record])); const local = new Map();
  overlay.deviceLocalSidecars.forEach((record, index) => {
    validateExternalSidecarRecord(record, { label: `sidecar device overlay.deviceLocalSidecars[${index}]` });
    if (record.distribution.mode !== 'device-local') fail('external-sidecar-overlay-universal-forbidden', 'device overlay may not own universal intent');
    if (shared.has(record.id)) fail('external-sidecar-overlay-shadow-forbidden', `device-local sidecar shadows ${record.id}`);
    if (local.has(record.id)) fail('external-sidecar-overlay-invalid', `device-local sidecars duplicate ${record.id}`); local.set(record.id, record);
  });
  const seen = new Set();
  overlay.realizations.forEach((value, index) => {
    const mode = normalizeExternalSidecarDistribution(value?.distribution).mode;
    validateRealization(value, mode === 'universal' ? shared.get(value?.id) : local.get(value?.id), `sidecar device overlay.realizations[${index}]`);
    const key = `${mode}:${value.id}`; if (seen.has(key)) fail('external-sidecar-overlay-invalid', `device overlay duplicates ${key}`); seen.add(key);
  });
  if (overlay.digest !== externalSidecarDigest(semantic(overlay))) fail('external-sidecar-overlay-digest-invalid', 'sidecar device overlay digest is stale');
  return overlay;
}

async function readJson(filePath) {
  const resolved = path.resolve(filePath);
  try {
    const stat = await fs.lstat(resolved);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size < 2 || stat.size > MAX_JSON_BYTES || await fs.realpath(resolved) !== resolved) fail('external-sidecar-file-unsafe', 'sidecar state must be a bounded canonical file');
    return JSON.parse(await fs.readFile(resolved, 'utf8'));
  } catch (error) {
    if (error instanceof ExternalSidecarError) throw error;
    fail('external-sidecar-file-invalid', `cannot read sidecar state ${resolved}`, error);
  }
}
export async function loadExternalSidecarCatalog(filePath) { return validateExternalSidecarCatalog(await readJson(filePath)); }
export async function loadExternalSidecarDeviceOverlay(filePath, catalog, { allowMissing = false, allowCatalogRefresh = false } = {}) {
  try {
    let overlay = await readJson(filePath);
    if (allowCatalogRefresh && overlay.sharedCatalogDigest !== catalog.digest) {
      // Authenticate the persisted envelope before changing its catalogue pointer.
      // Each realization is still checked against its exact current source below.
      if (!SHA256.test(overlay.sharedCatalogDigest) || overlay.digest !== externalSidecarDigest(semantic(overlay))) {
        fail('external-sidecar-overlay-digest-invalid', 'cannot refresh an invalid device overlay');
      }
      overlay = sealExternalSidecarDeviceOverlay({ ...overlay, sharedCatalogDigest: catalog.digest });
    }
    return validateExternalSidecarDeviceOverlay(overlay, catalog);
  } catch (error) { if (allowMissing && error?.cause?.code === 'ENOENT') return null; throw error; }
}
export function resolveExternalSidecarIntent(catalog, overlay, sidecarId, distribution = 'universal') {
  validateExternalSidecarCatalog(catalog); validateExternalSidecarDeviceOverlay(overlay, catalog);
  const mode = normalizeExternalSidecarDistribution(distribution).mode;
  const record = (mode === 'universal' ? catalog.sidecars : overlay.deviceLocalSidecars).find(({ id: value }) => value === sidecarId);
  if (!record) fail('external-sidecar-not-found', `${mode} sidecar not found: ${sidecarId}`); return record;
}
