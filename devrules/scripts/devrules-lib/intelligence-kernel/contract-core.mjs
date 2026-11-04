import crypto from 'node:crypto';

export const INTELLIGENCE_KERNEL_SCHEMA_VERSION = 1;
export const INTELLIGENCE_KERNEL_IMPLEMENTED_CAPABILITIES = Object.freeze([
  'intelligence.contract@1',
  'intelligence.feature-assessment@1',
  'intelligence.system-snapshot@1',
  'intelligence.activation-gate@1',
  'intelligence.self-growth@1',
  'intelligence.outcome-learning@1',
]);
export const INTELLIGENCE_KERNEL_PLANNED_CAPABILITIES = Object.freeze([
  'intelligence.bounded-autonomy@1',
]);
export const ACTIVATION_LEVELS = Object.freeze(['L0', 'L1', 'L2', 'L3']);
export const AUTONOMY_MODES = Object.freeze(['advisory', 'guarded', 'bounded-autonomous']);
export const DECISION_TYPES = Object.freeze([
  'NO_ACTION',
  'CLARIFY_OR_REFRAME',
  'REJECT_LOW_VALUE',
  'DEFER_MISSING_EVIDENCE',
  'REUSE_EXISTING',
  'MERGE_INTO_EXISTING',
  'EXTEND_EXISTING',
  'RUN_EXPERIMENT',
  'CREATE_NEW_CAPABILITY',
  'SYSTEMIC_UPGRADE',
]);
export const EVIDENCE_KINDS = Object.freeze([
  'user-stated',
  'repository-authority',
  'runtime-observation',
  'validated-history',
  'inference',
  'unknown',
]);
export const EXPERIENCE_STATES = Object.freeze([
  'observed',
  'outcome-verified',
  'pattern-candidate',
  'promotion-proposed',
  'promoted',
  'rejected',
  'superseded',
]);

export const SAFE_ID = /^[a-z0-9][a-z0-9._:-]{0,159}$/;
export const CAPABILITY = /^[a-z][a-z0-9.-]+@[1-9]\d*$/;
export const DIGEST = /^sha256:[a-f0-9]{64}$/;
export const COMMIT = /^(?:[a-f0-9]{7,64}|unavailable)$/;
export const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;


const SENSITIVE_FIELD = /(?:^|[_-])(?:api[_-]?key|access[_-]?key|secret|token|password|passwd|cookie|authorization|private[_-]?key|client[_-]?secret|connection[_-]?string|database[_-]?url|dsn)(?:$|[_-])/i;
const DATABASE_URL = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp(?:s)?):\/\/[^\s]+/i;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/;
const AWS_KEY = /\bAKIA[0-9A-Z]{16}\b/;
const COOKIE_HEADER = /\b(?:Cookie|Set-Cookie)\s*:\s*[^\s]+/i;
const SECRET_ASSIGNMENT = /\b[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|COOKIE|AUTHORIZATION|PRIVATE_KEY|API_KEY|ACCESS_KEY)[A-Z0-9_]*\s*=\s*\S+/i;
const MAX_PUBLIC_NODES = 20_000;
const MAX_PUBLIC_DEPTH = 24;

export class IntelligenceKernelContractError extends Error {
  constructor(code, contractPath = '$', detail = '') {
    super(`Intelligence Kernel contract failed (${code}) at ${contractPath}${detail ? `: ${detail}` : ''}`);
    this.name = 'IntelligenceKernelContractError';
    this.code = code;
    this.contractPath = contractPath;
    this.detail = detail;
  }
}

export function fail(code, contractPath, detail = '') {
  throw new IntelligenceKernelContractError(code, contractPath, detail);
}

export function object(value, contractPath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('object-required', contractPath);
  return value;
}

export function exact(value, allowed, required, contractPath) {
  object(value, contractPath);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail('unknown-field', `${contractPath}.${key}`);
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) fail('missing-field', `${contractPath}.${key}`);
  }
  return value;
}

export function string(value, contractPath, { min = 1, max = 4000, pattern = null, allowEmpty = false } = {}) {
  if (typeof value !== 'string') fail('string-required', contractPath);
  if (!allowEmpty && value.length < min) fail('string-too-short', contractPath);
  if (value.length > max) fail('string-too-long', contractPath);
  if (pattern && !pattern.test(value)) fail('string-pattern', contractPath);
  return value;
}

export function booleanValue(value, contractPath) {
  if (typeof value !== 'boolean') fail('boolean-required', contractPath);
  return value;
}

export function numberValue(value, contractPath, { min = 0, max = 1, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail('number-required', contractPath);
  if (integer && !Number.isSafeInteger(value)) fail('integer-required', contractPath);
  if (value < min || value > max) fail('number-range', contractPath);
  return value;
}

export function enumValue(value, allowed, contractPath) {
  if (!allowed.includes(value)) fail('enum-value', contractPath, `expected one of ${allowed.join(', ')}`);
  return value;
}

export function array(value, contractPath, { min = 0, max = 256, unique = false } = {}) {
  if (!Array.isArray(value)) fail('array-required', contractPath);
  if (value.length < min || value.length > max) fail('array-size', contractPath);
  if (unique) {
    const seen = new Set();
    value.forEach((entry, index) => {
      const identity = JSON.stringify(canonicalIntelligenceValue(entry));
      if (seen.has(identity)) fail('array-duplicate', `${contractPath}[${index}]`);
      seen.add(identity);
    });
  }
  return value;
}

export function stringArray(value, contractPath, options = {}) {
  const values = array(value, contractPath, options);
  values.forEach((entry, index) => string(entry, `${contractPath}[${index}]`, {
    min: options.itemMin ?? 1,
    max: options.itemMax ?? 1000,
    pattern: options.pattern ?? null,
    allowEmpty: options.allowEmpty ?? false,
  }));
  return values;
}

export function optional(value, fn) {
  if (value !== undefined) fn();
}

export function datetime(value, contractPath) {
  string(value, contractPath, { pattern: DATETIME, max: 24 });
  if (Number.isNaN(Date.parse(value))) fail('invalid-datetime', contractPath);
  return value;
}

export function validateEvidenceRef(value, contractPath) {
  exact(value, ['id', 'kind', 'ref', 'claim', 'freshness', 'observedAt'], ['id', 'kind', 'ref', 'claim', 'freshness'], contractPath);
  string(value.id, `${contractPath}.id`, { pattern: SAFE_ID, max: 160 });
  enumValue(value.kind, EVIDENCE_KINDS, `${contractPath}.kind`);
  string(value.ref, `${contractPath}.ref`, { max: 1000 });
  string(value.claim, `${contractPath}.claim`, { max: 2000 });
  enumValue(value.freshness, ['fresh', 'stale', 'unknown'], `${contractPath}.freshness`);
  optional(value.observedAt, () => datetime(value.observedAt, `${contractPath}.observedAt`));
}

export function validateUnknown(value, contractPath) {
  exact(value, ['id', 'question', 'impact', 'blocking', 'resolution'], ['id', 'question', 'impact', 'blocking'], contractPath);
  string(value.id, `${contractPath}.id`, { pattern: SAFE_ID, max: 160 });
  string(value.question, `${contractPath}.question`, { max: 2000 });
  enumValue(value.impact, ['low', 'medium', 'high', 'critical'], `${contractPath}.impact`);
  booleanValue(value.blocking, `${contractPath}.blocking`);
  optional(value.resolution, () => string(value.resolution, `${contractPath}.resolution`, { max: 2000 }));
}

export function assertIntelligencePublicSafe(value, contractPath = '$') {
  const stack = new WeakSet();
  let nodes = 0;
  function visit(current, currentPath, depth) {
    nodes += 1;
    if (nodes > MAX_PUBLIC_NODES) fail('public-value-too-large', currentPath);
    if (depth > MAX_PUBLIC_DEPTH) fail('public-value-too-deep', currentPath);
    if (current === null || typeof current === 'boolean') return;
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) fail('non-json-number', currentPath);
      return;
    }
    if (typeof current === 'string') {
      if (DATABASE_URL.test(current) || JWT.test(current) || AWS_KEY.test(current)
        || COOKIE_HEADER.test(current) || SECRET_ASSIGNMENT.test(current)) {
        fail('unsafe-public-value', currentPath);
      }
      return;
    }
    if (typeof current !== 'object') fail('non-json-value', currentPath);
    if (stack.has(current)) fail('cyclic-value', currentPath);
    stack.add(current);
    if (Array.isArray(current)) {
      current.forEach((entry, index) => visit(entry, `${currentPath}[${index}]`, depth + 1));
    } else {
      const prototype = Object.getPrototypeOf(current);
      if (prototype !== Object.prototype && prototype !== null) fail('plain-object-required', currentPath);
      for (const [key, child] of Object.entries(current)) {
        if (key.length > 160) fail('public-key-too-long', `${currentPath}.${key}`);
        if (SENSITIVE_FIELD.test(key)) fail('sensitive-field', `${currentPath}.${key}`);
        visit(child, `${currentPath}.${key}`, depth + 1);
      }
    }
    stack.delete(current);
  }
  visit(value, contractPath, 0);
  return value;
}

export function canonicalIntelligenceValue(value, stack = new WeakSet()) {
  if (!value || typeof value !== 'object') return value;
  if (stack.has(value)) fail('cyclic-value', '$');
  stack.add(value);
  let result;
  if (Array.isArray(value)) result = value.map((entry) => canonicalIntelligenceValue(entry, stack));
  else result = Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonicalIntelligenceValue(value[key], stack)]]
  )));
  stack.delete(value);
  return result;
}

export function intelligenceDigest(value) {
  return `sha256:${crypto.createHash('sha256')
    .update(JSON.stringify(canonicalIntelligenceValue(value)))
    .digest('hex')}`;
}

export function intelligenceJson(value) {
  return `${JSON.stringify(canonicalIntelligenceValue(value), null, 2)}\n`;
}
