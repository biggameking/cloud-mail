export const DESIGN_PROJECT_COMPILATION_CAPABILITY = 'design.project-compilation@1';
export const DESIGN_ADAPTER_CONTRACT_KINDS = Object.freeze([
  'production-adapter-registry',
  'production-adapter-descriptor',
  'project-adapter-snapshot',
  'project-compilation-request',
  'project-compilation-plan',
  'project-compilation-receipt',
]);

export const ADAPTER_TARGETS = Object.freeze([
  'web', 'apple', 'android', 'flutter', 'react-native', 'unity', 'godot', 'generic',
]);
export const ADAPTER_KINDS = Object.freeze([
  'project-native', 'design-tool', 'component-tooling', 'token-tooling',
  'color-tooling', 'motion-runtime', 'font-source', 'behavior-primitive',
  'interactive-asset', 'graphics-runtime', 'creative-coding', 'research-tooling',
]);
export const ADAPTER_CAPABILITIES = Object.freeze([
  'project-structure-read', 'component-owner-read', 'token-theme-read',
  'asset-source-read', 'preview-surface-read', 'structured-design-read',
  'component-state-read', 'color-diagnostics', 'motion-runtime', 'font-metadata',
  'behavior-primitives', 'interactive-assets', 'graphics-2d', 'graphics-3d',
  'creative-prototyping', 'token-transform',
]);
export const ADAPTER_PREREQUISITES = Object.freeze([
  'project-snapshot', 'project-authority', 'design-authority', 'component-owner',
  'token-theme', 'asset-source', 'preview-source', 'structured-design-source',
  'web-target', 'apple-target', 'android-target', 'flutter-target',
  'react-native-target', 'unity-target', 'godot-target', 'explicit-adoption',
  'local-runtime', 'runtime-evidence', 'asset-rights-review',
  'font-license-review', 'accessibility-evidence', 'performance-evidence',
  'reduced-motion-evidence',
]);

export const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
export const DIGEST = /^sha256:[a-f0-9]{64}$/;
export const PROJECT_REF = /^project-[a-f0-9]{16}$/;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const PRIORITIES = Object.freeze(['P0', 'P1', 'P2', 'P3', 'Research']);
export const SOURCE_STATUSES = Object.freeze([
  'project-owned', 'tool-adapter', 'runtime-candidate', 'research-only', 'blocked',
]);
export const INTEGRATION_MODES = Object.freeze([
  'project-native', 'optional-adapter', 'review-required', 'no-ingestion',
]);
export const ADAPTER_STATUSES = Object.freeze([
  'implemented-plan-only', 'descriptor-only', 'research-only', 'blocked',
]);
export const RIGHTS_MODES = Object.freeze(['project-owned', 'reference-only', 'review-required']);
export const INSTALL_MODES = Object.freeze(['none', 'explicit-local-only', 'forbidden']);
export const EXECUTION_MODES = Object.freeze(['read-only-plan', 'explicit-local-only', 'forbidden']);
export const NETWORK_MODES = Object.freeze(['none', 'explicit-local-only', 'forbidden']);
export const PROJECT_WRITE_MODES = Object.freeze([
  'none', 'explicit-project-workflow-only', 'forbidden',
]);
export const GENERATED_FILE_KINDS = Object.freeze([
  'token-output', 'structured-design-export', 'asset-export', 'component-preview',
  'motion-code', 'font-package', 'component-code', 'interactive-asset',
  'animation-asset', 'graphics-code', 'graphics-asset',
]);
export const OWNER_KINDS = Object.freeze([
  'component', 'pattern', 'token', 'asset', 'content', 'motion', 'navigation',
]);
export const STRUCTURED_SOURCE_KINDS = Object.freeze([
  'product-authority', 'design-authority', 'component', 'token-theme', 'asset',
  'manifest', 'preview', 'platform-config',
]);
export const SOURCE_PRIORITY = Object.freeze([
  'project-design-authority',
  'project-tokens-themes',
  'project-components',
  'project-assets',
  'external-structured-metadata',
  'pixel-reference-last',
]);

export class DesignAdapterContractError extends Error {
  constructor(code, contractPath = '$') {
    super(`Design Hub adapter contract failed (${code}) at ${contractPath}`);
    this.name = 'DesignAdapterContractError';
    this.code = code;
    this.contractPath = contractPath;
  }
}

export function fail(code, contractPath = '$') {
  throw new DesignAdapterContractError(code, contractPath);
}
export function object(value, contractPath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('object-required', contractPath);
  }
  return value;
}
export function exact(value, allowed, required, contractPath) {
  object(value, contractPath);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail('unknown-field', `${contractPath}.${key}`);
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      fail('missing-field', `${contractPath}.${key}`);
    }
  }
  return value;
}
export function string(value, contractPath, {
  min = 1,
  max = 2000,
  pattern = null,
  allowEmpty = false,
} = {}) {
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
export function numberValue(value, contractPath, {
  min = -Infinity,
  max = Infinity,
  integer = false,
} = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail('number-required', contractPath);
  }
  if (integer && !Number.isSafeInteger(value)) fail('integer-required', contractPath);
  if (value < min || value > max) fail('number-range', contractPath);
  return value;
}
export function enumValue(value, allowed, contractPath) {
  if (!allowed.includes(value)) fail('enum-value', contractPath);
  return value;
}
export function array(value, contractPath, { min = 0, max = 256 } = {}) {
  if (!Array.isArray(value)) fail('array-required', contractPath);
  if (value.length < min || value.length > max) fail('array-size', contractPath);
  return value;
}
export function stringArray(value, contractPath, {
  min = 0,
  max = 256,
  unique = false,
  pattern = null,
  itemMax = 500,
} = {}) {
  const values = array(value, contractPath, { min, max });
  const seen = new Set();
  values.forEach((entry, index) => {
    string(entry, `${contractPath}[${index}]`, { pattern, max: itemMax });
    if (unique && seen.has(entry)) fail('array-duplicate', `${contractPath}[${index}]`);
    seen.add(entry);
  });
  return values;
}
export function safeId(value, contractPath, { allowEmpty = false } = {}) {
  if (allowEmpty && value === '') return value;
  return string(value, contractPath, { pattern: SAFE_ID, max: 120 });
}
export function digest(value, contractPath) {
  return string(value, contractPath, { pattern: DIGEST, max: 71 });
}
export function projectRef(value, contractPath) {
  return string(value, contractPath, { pattern: PROJECT_REF, max: 24 });
}
export function date(value, contractPath) {
  string(value, contractPath, { pattern: DATE, max: 10 });
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) fail('invalid-date', contractPath);
  return value;
}
export function authority(value, contractPath) {
  exact(value, [
    'projectAuthorityDigest', 'productAuthorityDigest', 'designAuthorityDigest',
  ], [
    'projectAuthorityDigest', 'productAuthorityDigest', 'designAuthorityDigest',
  ], contractPath);
  for (const key of Object.keys(value)) digest(value[key], `${contractPath}.${key}`);
}
export function sameStringSet(left, right) {
  return left.length === right.length
    && [...left].sort().every((entry, index) => entry === [...right].sort()[index]);
}
