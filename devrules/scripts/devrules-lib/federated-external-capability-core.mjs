import crypto from 'node:crypto';

export const FEDERATED_EXTERNAL_CAPABILITY_SCHEMA_VERSION = 1;
export const FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES = Object.freeze({
  request: 'devrules-capability-request',
  domainBindings: 'devrules-external-capability-domain-binding-catalog',
  adapters: 'devrules-external-capability-adapter-catalog',
  realizations: 'devrules-external-capability-realization-catalog',
  matchPlan: 'devrules-external-capability-match-plan',
  invocationPlan: 'devrules-external-capability-invocation-plan',
  invocationReceipt: 'devrules-external-capability-invocation-receipt',
});
export const FEDERATED_EXTERNAL_CAPABILITY_MATCH_STATUSES = Object.freeze([
  'READY',
  'READY_DEGRADED',
  'NEEDS_REALIZATION',
  'NEEDS_REVIEW',
  'BLOCKED',
]);
export const FEDERATED_EXTERNAL_CAPABILITY_ADAPTER_KINDS = Object.freeze([
  'reference',
  'manual-handoff',
  'local-cli',
  'library',
  'mcp',
  'openapi-http',
  'container',
  'native-connector',
]);

export const MATCH_STATUS = new Set(FEDERATED_EXTERNAL_CAPABILITY_MATCH_STATUSES);
export const ADAPTER_KINDS = new Set(FEDERATED_EXTERNAL_CAPABILITY_ADAPTER_KINDS);
export const BINDING_STATES = new Set(['candidate', 'pilot', 'approved', 'suspended', 'retired']);
export const ADAPTER_STATES = new Set(['candidate', 'conformant', 'suspended', 'retired']);
export const INSTALLATION_STATES = new Set(['not-installed', 'installed']);
export const AVAILABILITY = new Set(['unknown', 'available', 'unavailable']);
export const HEALTH = new Set(['unknown', 'healthy', 'degraded', 'failed']);
export const FALLBACK_MODES = new Set(['internal', 'manual', 'block']);
export const INVOCATION_STATUSES = new Set(['succeeded', 'failed', 'cancelled', 'result-unknown']);
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const STABLE_ID = /^[a-z0-9][a-z0-9._:-]{0,159}$/;
const PROJECT_REF = /^project-[a-f0-9]{16}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
export const PERMISSION_KEYS = Object.freeze([
  'network',
  'dataEgress',
  'secrets',
  'projectRead',
  'workspaceWrite',
  'projectWrite',
  'accountAccess',
  'paidAction',
  'publication',
  'production',
]);
export const BUDGET_KEYS = Object.freeze([
  'maxCostUsd',
  'maxDurationSeconds',
  'maxCpuSeconds',
  'maxGpuSeconds',
  'maxOutputBytes',
]);
const ZERO_AUTHORITY_KEYS = Object.freeze([
  'installAuthorized',
  'executionAuthorized',
  'routingAuthorized',
  'credentialsAuthorized',
  'networkAuthorized',
  'globalMutationAuthorized',
  'publicationAuthorized',
  'productionAuthorized',
  'financialAuthorized',
]);

export class FederatedExternalCapabilityError extends Error {
  constructor(code, message, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = 'FederatedExternalCapabilityError';
    this.code = code;
  }
}

export function fail(code, message, cause) {
  throw new FederatedExternalCapabilityError(code, message, cause);
}

export function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

export function externalCapabilityProtocolDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

export function semantic(value) {
  const { digest: _digest, ...body } = value;
  return body;
}

export function exactShape(value, keys, label, code = 'federated-external-capability-invalid') {
  if (!object(value) || Object.keys(value).sort().join('\0') !== [...keys].sort().join('\0')) {
    fail(code, `${label} has an invalid shape`);
  }
}

export function stableId(value, label) {
  if (!STABLE_ID.test(String(value || ''))) fail('stable-id-invalid', `${label} must be a stable id`);
  return value;
}

export function projectRef(value, label) {
  if (!PROJECT_REF.test(String(value || ''))) {
    fail('project-ref-invalid', `${label} must be a privacy-safe project reference`);
  }
  return value;
}

export function boundedLine(value, label, { nullable = false, max = 700 } = {}) {
  if (nullable && value === null) return value;
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\r\n\0]/.test(value)) {
    fail('bounded-text-invalid', `${label} must be ${nullable ? 'null or ' : ''}one bounded line`);
  }
  return value.trim();
}

export function timestamp(value, label, { nullable = false } = {}) {
  if (nullable && value === null) return value;
  if (typeof value !== 'string' || !ISO.test(value) || Number.isNaN(Date.parse(value))) {
    fail('timestamp-invalid', `${label} must be an exact UTC timestamp`);
  }
  return value;
}

export function digest(value, label, { nullable = false } = {}) {
  if (nullable && value === null) return value;
  if (!SHA256.test(String(value || ''))) fail('digest-invalid', `${label} must be a sha256 digest`);
  return value;
}

export function positiveInteger(value, label, { zero = true } = {}) {
  if (!Number.isSafeInteger(value) || value < (zero ? 0 : 1)) {
    fail('integer-invalid', `${label} must be a ${zero ? 'non-negative' : 'positive'} safe integer`);
  }
  return value;
}

export function nonNegativeNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    fail('number-invalid', `${label} must be a finite non-negative number`);
  }
  return value;
}

export function stableIdList(value, label, { min = 0, max = 60 } = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    fail('stable-id-list-invalid', `${label} must contain between ${min} and ${max} stable ids`);
  }
  value.forEach((item, index) => stableId(item, `${label}[${index}]`));
  if (new Set(value).size !== value.length) fail('stable-id-list-invalid', `${label} must not contain duplicates`);
  return [...value].sort();
}

export function lineList(value, label, { min = 0, max = 60 } = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    fail('line-list-invalid', `${label} must contain between ${min} and ${max} lines`);
  }
  const normalized = value.map((item, index) => boundedLine(item, `${label}[${index}]`, { max: 500 }));
  if (new Set(normalized).size !== normalized.length) fail('line-list-invalid', `${label} must not contain duplicates`);
  return normalized;
}

export function governedRef(value, label) {
  const text = boundedLine(value, label, { max: 500 });
  if (!/^(?:artifact|evidence|receipt|repo|test|workspace|input|output|request|binding|adapter|provider|adoption):[A-Za-z0-9._:/@#-]+$/.test(text)) {
    fail('reference-invalid', `${label} must be a governed reference`);
  }
  return text;
}

export function governedRefList(value, label, { min = 0, max = 60 } = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    fail('reference-list-invalid', `${label} must contain between ${min} and ${max} references`);
  }
  const normalized = value.map((item, index) => governedRef(item, `${label}[${index}]`));
  if (new Set(normalized).size !== normalized.length) fail('reference-list-invalid', `${label} must not contain duplicates`);
  return normalized;
}

export function capability(value, label) {
  exactShape(value, ['id', 'version'], label, 'capability-invalid');
  stableId(value.id, `${label}.id`);
  positiveInteger(value.version, `${label}.version`, { zero: false });
  return value;
}

export function capabilityIdentity(value) {
  capability(value, 'capability');
  return `${value.id}@${value.version}`;
}

export function zeroExternalCapabilityAuthority() {
  return Object.freeze(Object.fromEntries(ZERO_AUTHORITY_KEYS.map((key) => [key, false])));
}

export function authority(value, label) {
  exactShape(value, ZERO_AUTHORITY_KEYS, label, 'authority-invalid');
  for (const key of ZERO_AUTHORITY_KEYS) {
    if (value[key] !== false) fail('authority-invalid', `${label}.${key} must be false`);
  }
  return value;
}

export function defaultExternalCapabilityPermissions(overrides = {}) {
  const defaults = {
    network: false,
    dataEgress: false,
    secrets: false,
    projectRead: false,
    workspaceWrite: false,
    projectWrite: false,
    accountAccess: false,
    paidAction: false,
    publication: false,
    production: false,
  };
  const value = { ...defaults, ...overrides };
  exactShape(value, PERMISSION_KEYS, 'permissions', 'permissions-invalid');
  for (const key of PERMISSION_KEYS) {
    if (typeof value[key] !== 'boolean') fail('permissions-invalid', `permissions.${key} must be boolean`);
  }
  if (value.dataEgress && !value.network) fail('permissions-invalid', 'dataEgress requires network');
  if (value.publication && !value.network) fail('permissions-invalid', 'publication requires network');
  if (value.accountAccess && !value.network) fail('permissions-invalid', 'accountAccess requires network');
  if (value.paidAction && !value.network) fail('permissions-invalid', 'paidAction requires network');
  if (value.production && !value.projectWrite && !value.publication && !value.accountAccess) {
    fail('permissions-invalid', 'production must bind a concrete mutating permission');
  }
  return value;
}

export function permissions(value, label) {
  const normalized = defaultExternalCapabilityPermissions(value);
  for (const key of PERMISSION_KEYS) {
    if (normalized[key] !== value[key]) fail('permissions-invalid', `${label}.${key} is invalid`);
  }
  return value;
}

export function defaultExternalCapabilityBudget(overrides = {}) {
  const value = {
    maxCostUsd: 0,
    maxDurationSeconds: 0,
    maxCpuSeconds: 0,
    maxGpuSeconds: 0,
    maxOutputBytes: 0,
    ...overrides,
  };
  exactShape(value, BUDGET_KEYS, 'budget', 'budget-invalid');
  nonNegativeNumber(value.maxCostUsd, 'budget.maxCostUsd');
  for (const key of BUDGET_KEYS.filter((item) => item !== 'maxCostUsd')) {
    positiveInteger(value[key], `budget.${key}`);
  }
  return value;
}

export function budget(value, label) {
  const normalized = defaultExternalCapabilityBudget(value);
  for (const key of BUDGET_KEYS) {
    if (normalized[key] !== value[key]) fail('budget-invalid', `${label}.${key} is invalid`);
  }
  return value;
}

export function fallback(value, label) {
  exactShape(value, ['capability', 'mode', 'note'], label, 'fallback-invalid');
  if (!FALLBACK_MODES.has(value.mode)) fail('fallback-invalid', `${label}.mode is unsupported`);
  if (value.capability !== null) capability(value.capability, `${label}.capability`);
  boundedLine(value.note, `${label}.note`, { max: 300 });
  if (value.mode === 'internal' && value.capability === null) {
    fail('fallback-invalid', `${label}.capability is required for internal fallback`);
  }
  if (value.mode !== 'internal' && value.capability !== null) {
    fail('fallback-invalid', `${label}.capability must be null outside internal fallback`);
  }
  return value;
}

export function sealed(value, label) {
  digest(value.digest, `${label}.digest`);
  if (value.digest !== externalCapabilityProtocolDigest(semantic(value))) {
    fail('record-digest-invalid', `${label}.digest is stale or invalid`);
  }
  return value;
}

export function sealExternalCapabilityRecord(value) {
  const body = structuredClone(semantic(value));
  return { ...body, digest: externalCapabilityProtocolDigest(body) };
}

export function containsSensitiveMaterial(value) {
  const text = JSON.stringify(value);
  return [
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
    /\bsk-[A-Za-z0-9_-]{16,}\b/,
    /\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b/,
    /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i,
    /(?:https?|ssh):\/\/[^/\s]*@/i,
    /(^|[\s("'`=:\[])(\/(?:Users|Volumes|private|var|tmp|home|mnt)\/)/m,
  ].some((pattern) => pattern.test(text));
}

export function rejectSensitiveMaterial(value, label) {
  if (containsSensitiveMaterial(value)) fail('sensitive-material-forbidden', `${label} contains prohibited private data`);
}

export const FEDERATED_EXTERNAL_CAPABILITY_PERMISSION_KEYS = PERMISSION_KEYS;
export const FEDERATED_EXTERNAL_CAPABILITY_BUDGET_KEYS = BUDGET_KEYS;
