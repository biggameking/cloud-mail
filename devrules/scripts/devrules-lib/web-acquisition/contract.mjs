import crypto from 'node:crypto';

export const WEB_ACQUISITION_SCHEMA_VERSION = 1;
export const WEB_ACQUISITION_OPERATIONS = Object.freeze(['search', 'fetch', 'check', 'retrieve']);
export const WEB_EGRESS_CLASSES = Object.freeze([
  'local-only',
  'provider-query',
  'public-direct',
  'authenticated-direct',
  'hosted-remote',
  'browser-cookie',
]);

const SECRET_PATTERNS = Object.freeze([
  /\b(?:authorization|proxy-authorization|x-api-key|x-subscription-token)\s*[:=]\s*[^\s,;]+/gi,
  /\b(?:bearer|basic)\s+[A-Za-z0-9._~+\/=:-]{8,}/gi,
  /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*[^\s,;]+/gi,
  /\b(?:sk|ghp|github_pat|xox[baprs])-?[A-Za-z0-9_-]{12,}\b/g,
]);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

export function webDigest(value) {
  const bytes = Buffer.isBuffer(value) || value instanceof Uint8Array
    ? Buffer.from(value)
    : Buffer.from(typeof value === 'string' ? value : JSON.stringify(canonical(value)), 'utf8');
  return `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
}

export function redactWebSecrets(value) {
  if (typeof value === 'string') {
    return SECRET_PATTERNS.reduce((text, pattern) => text.replace(pattern, '[REDACTED]'), value);
  }
  if (Array.isArray(value)) return value.map(redactWebSecrets);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (/^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-subscription-token)$/i.test(key)) {
      return [key, '[REDACTED]'];
    }
    return [key, redactWebSecrets(item)];
  }));
}

export function webOperationId(operation, seed = crypto.randomUUID()) {
  if (!WEB_ACQUISITION_OPERATIONS.includes(operation)) throw new Error(`unsupported web acquisition operation: ${operation}`);
  return `web-${operation}-${webDigest(String(seed)).slice('sha256:'.length, 'sha256:'.length + 20)}`;
}

export class WebAcquisitionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'WebAcquisitionError';
    this.code = String(code || 'WEB_ACQUISITION_FAILED');
    this.details = redactWebSecrets(details);
  }
}

function boundedStrings(values, maximum = 24) {
  return [...new Set((values || []).map((value) => String(value || '').trim()).filter(Boolean))].slice(0, maximum);
}

function selectedBackend(value = {}) {
  return {
    id: String(value.id || 'none'),
    version: Number.isSafeInteger(value.version) && value.version > 0 ? value.version : 1,
    kind: String(value.kind || 'local'),
  };
}

function fallbackState(value = {}) {
  return {
    used: value.used === true,
    state: String(value.state || (value.used ? 'fallback-selected' : 'not-needed')),
    attemptedBackends: boundedStrings(value.attemptedBackends, 12),
    reason: value.reason ? redactWebSecrets(String(value.reason)).slice(0, 500) : null,
  };
}

function truncationState(value = {}) {
  return {
    truncated: value.truncated === true,
    limitBytes: Number.isSafeInteger(value.limitBytes) && value.limitBytes >= 0 ? value.limitBytes : null,
    returnedBytes: Number.isSafeInteger(value.returnedBytes) && value.returnedBytes >= 0 ? value.returnedBytes : null,
    observedBytes: Number.isSafeInteger(value.observedBytes) && value.observedBytes >= 0 ? value.observedBytes : null,
    reason: value.reason ? String(value.reason).slice(0, 200) : null,
  };
}

function egressState(value = {}) {
  const egressClass = String(value.class || 'local-only');
  if (!WEB_EGRESS_CLASSES.includes(egressClass)) throw new Error(`unsupported web data-egress class: ${egressClass}`);
  return {
    class: egressClass,
    targetHost: value.targetHost ? String(value.targetHost).toLowerCase().slice(0, 253) : null,
    dataTypes: boundedStrings(value.dataTypes, 12),
    credentialMaterial: value.credentialMaterial === true,
    browserCookies: value.browserCookies === true,
  };
}

function cacheState(value = {}) {
  return {
    status: String(value.status || 'bypassed'),
    responseId: value.responseId ? String(value.responseId) : null,
    scope: String(value.scope || 'none'),
    expiresAt: value.expiresAt ? String(value.expiresAt) : null,
    reason: value.reason ? String(value.reason).slice(0, 300) : null,
  };
}

export function createWebReceipt(input = {}) {
  const operation = String(input.operation || '');
  if (!WEB_ACQUISITION_OPERATIONS.includes(operation)) throw new Error(`unsupported web acquisition operation: ${operation}`);
  const observedAt = String(input.observedAt || new Date().toISOString());
  if (!Number.isFinite(Date.parse(observedAt))) throw new Error('web acquisition observedAt must be an ISO timestamp');
  const contentHash = input.contentHash == null ? null : String(input.contentHash);
  if (contentHash && !/^sha256:[0-9a-f]{64}$/.test(contentHash)) throw new Error('web acquisition content hash must be SHA-256');
  const receipt = {
    schemaVersion: WEB_ACQUISITION_SCHEMA_VERSION,
    receiptType: 'devrules-web-acquisition',
    operation,
    operationId: String(input.operationId || webOperationId(operation)),
    sourceRef: String(input.sourceRef || `${operation}:unresolved`),
    observedAt,
    selectedBackend: selectedBackend(input.selectedBackend),
    fallback: fallbackState(input.fallback),
    contentHash,
    truncation: truncationState(input.truncation),
    dataEgress: egressState(input.dataEgress),
    cacheDisposition: cacheState(input.cacheDisposition),
    limitations: boundedStrings(input.limitations, 32),
    sourceProof: input.sourceProof === true,
  };
  const issues = validateWebReceipt(receipt);
  if (issues.length) throw new Error(`invalid web acquisition receipt: ${issues.join('; ')}`);
  return Object.freeze(receipt);
}

export function validateWebReceipt(receipt) {
  const issues = [];
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return ['receipt must be one object'];
  if (receipt.schemaVersion !== WEB_ACQUISITION_SCHEMA_VERSION) issues.push('unsupported schema version');
  if (receipt.receiptType !== 'devrules-web-acquisition') issues.push('receipt type is invalid');
  if (!WEB_ACQUISITION_OPERATIONS.includes(receipt.operation)) issues.push('operation is invalid');
  if (!/^web-(?:search|fetch|check|retrieve)-[0-9a-f]{20}$/.test(receipt.operationId || '')) issues.push('operationId is invalid');
  if (!receipt.sourceRef) issues.push('sourceRef is required');
  if (!Number.isFinite(Date.parse(String(receipt.observedAt || '')))) issues.push('observedAt is invalid');
  if (!receipt.selectedBackend?.id || !Number.isSafeInteger(receipt.selectedBackend?.version)) issues.push('selected backend is invalid');
  if (typeof receipt.fallback?.used !== 'boolean') issues.push('fallback state is invalid');
  if (receipt.contentHash && !/^sha256:[0-9a-f]{64}$/.test(receipt.contentHash)) issues.push('content hash is invalid');
  if (typeof receipt.truncation?.truncated !== 'boolean') issues.push('truncation state is invalid');
  if (!WEB_EGRESS_CLASSES.includes(receipt.dataEgress?.class)) issues.push('data-egress class is invalid');
  if (!receipt.cacheDisposition?.status) issues.push('cache disposition is invalid');
  if (!Array.isArray(receipt.limitations)) issues.push('limitations must be an array');
  if (typeof receipt.sourceProof !== 'boolean') issues.push('sourceProof must be boolean');
  if (JSON.stringify(receipt).includes('X-Subscription-Token')) issues.push('receipt exposes a credential header');
  return issues;
}

export function webErrorArtifact(error, input = {}) {
  const normalized = error instanceof WebAcquisitionError || /^WEB_[A-Z0-9_]+$/.test(String(error?.code || ''))
    ? error
    : new WebAcquisitionError('WEB_ACQUISITION_FAILED', error instanceof Error ? error.message : String(error));
  return {
    schemaVersion: WEB_ACQUISITION_SCHEMA_VERSION,
    status: 'error',
    operation: String(input.operation || 'unknown'),
    operationId: input.operationId || null,
    error: {
      code: normalized.code,
      message: redactWebSecrets(normalized.message),
      details: redactWebSecrets(normalized.details),
    },
  };
}
