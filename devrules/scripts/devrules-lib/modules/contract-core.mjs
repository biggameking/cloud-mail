import crypto from 'node:crypto';

export const MODULE_SCHEMA_VERSION = 1;
export const MODULE_CATALOG_SCHEMA_VERSION = 1;
export const MODULE_ARCHETYPES = Object.freeze([
  'foundation',
  'capability',
  'skill',
  'mcp',
  'workflow',
  'connector',
]);
export const MODULE_RESOURCE_KINDS = Object.freeze([
  'kernel',
  'runtime-support',
  'host-adapter',
  'host-entry',
  'skill',
  'mcp-server',
  'workflow',
  'rule',
  'route',
  'template',
  'connector',
]);
export const MODULE_RESOURCE_MODES = Object.freeze(['file', 'set', 'tree']);
export const MODULE_PROJECTION_STRATEGIES = Object.freeze(['auto', 'resource', 'unsupported']);
export const MODULE_PROJECTION_CHANNELS = Object.freeze([
  'pi-extension',
  'global-hooks',
  'managed-skill',
  'module-bundle',
  'workflow-bundle',
]);
export const MODULE_DISTRIBUTION_MODES = Object.freeze(['default', 'on-demand', 'explicit']);
export const MODULE_ACTIVATION_MODES = Object.freeze(['always', 'on-demand', 'explicit']);
export const MODULE_EFFECTS = Object.freeze([
  'none',
  'local-read',
  'local-write',
  'provider-read',
  'provider-write',
  'production-write',
  'financial',
]);
export const MODULE_CREDENTIAL_MODES = Object.freeze(['none', 'reference-only']);
export const MODULE_EGRESS_MODES = Object.freeze(['none', 'public-network', 'declared-provider']);
export const MODULE_GLOBAL_MUTATION_MODES = Object.freeze(['forbidden', 'installer-only']);
export const MODULE_BACKGROUND_MODES = Object.freeze(['forbidden', 'explicit-opt-in']);
export const MODULE_EVIDENCE_LEVELS = Object.freeze(['E0', 'E1', 'E2', 'E3']);
export const MODULE_TEXT_EXTENSIONS = Object.freeze([
  '.mjs', '.js', '.cjs', '.ts', '.tsx', '.json', '.md', '.yaml', '.yml', '.txt', '.toml', '.css', '.html',
]);

export class ModuleContractError extends Error {
  constructor(message, issues = []) {
    super(message);
    this.name = 'ModuleContractError';
    this.issues = [...issues];
  }
}

export function canonicalModuleValue(value) {
  if (Array.isArray(value)) return value.map(canonicalModuleValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonicalModuleValue(value[key])]]
  )));
}

export function moduleDigest(value) {
  return `sha256:${crypto.createHash('sha256')
    .update(JSON.stringify(canonicalModuleValue(value)))
    .digest('hex')}`;
}

export function deepFreezeModuleValue(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreezeModuleValue(child);
  return Object.freeze(value);
}

export function safeModuleId(value) {
  return /^[a-z0-9][a-z0-9-]{0,79}$/.test(String(value || ''));
}

export function safeCapabilityIdentity(value) {
  return /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+@[1-9]\d*$/.test(String(value || ''));
}

export function normalizeModuleRelativePath(value, { allowEmpty = false } = {}) {
  const normalized = String(value ?? '').replaceAll('\\', '/');
  if (allowEmpty && normalized === '') return '';
  if (!normalized
    || normalized.startsWith('/')
    || /^[A-Za-z]:\//.test(normalized)
    || normalized.endsWith('/')
    || normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
    return null;
  }
  return normalized;
}
