import fs from 'node:fs/promises';
import path from 'node:path';

export const PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION = 1;

const ARRAY_FIELDS = [
  'installedModules',
  'enabledModules',
  'dormantModules',
  'detectedStack',
];
const KNOWN_FIELDS = new Set([
  'schemaVersion',
  'system',
  'projectId',
  'devrulesVersion',
  'devrulesRevision',
  'initializedAt',
  'updatedAt',
  'adoptionProfile',
  'selectedProfileLevel',
  'observedAdoptionLevel',
  'maturityLevel',
  'entryBindings',
  'installedModules',
  'enabledModules',
  'dormantModules',
  'configPath',
  'configSchemaVersion',
  'sourceRoots',
  'semanticModules',
  'anchorCandidates',
  'detectedStack',
  'legacyImports',
  'templateSyncApplied',
  'contextFractalProjection',
  'directoryContractProjection',
]);
const ENTRY_BINDING_FIELDS = new Set(['agents', 'claude', 'files']);
const ENTRY_FILE_FIELDS = new Set(['file', 'required', 'exists', 'bound', 'created']);
const CONTEXT_PROJECTION_FIELDS = new Set([
  'schemaVersion',
  'readmeAnchorSchemaVersion',
  'mode',
  'sourceRoots',
  'semanticModules',
  'anchorCount',
  'appliedAt',
]);
const DIRECTORY_CONTRACT_PROJECTION_FIELDS = new Set([
  'schemaVersion',
  'catalogVersion',
  'profile',
  'runtimeRoot',
  'contractPath',
  'extensionPath',
  'appliedAt',
]);
const ANCHOR_CANDIDATE_FIELDS = new Set(['path', 'reason']);
const LEGACY_IMPORT_FIELDS = new Set(['source', 'target', 'mode']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function issueForPath(field) {
  return `${field} must be a safe normalized repository-relative path`;
}

/**
 * Normalize a path that is stored in a project instance. The raw path is
 * checked before normalization so a traversal segment cannot be erased by
 * path.posix.normalize and later reintroduced through path.join.
 */
export function normalizeProjectRelativePath(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim().replaceAll('\\', '/');
  if (
    !raw
    || raw === '.'
    || raw.startsWith('/')
    || /^[A-Za-z]:/.test(raw)
    || raw.includes('\0')
  ) return null;

  const withoutLeadingDot = raw.replace(/^\.\/+/, '');
  if (!withoutLeadingDot || withoutLeadingDot === '.') return null;
  const segments = withoutLeadingDot.split('/');
  if (segments.some((segment) => !segment || segment === '..')) return null;

  const normalized = path.posix.normalize(withoutLeadingDot);
  if (
    !normalized
    || normalized === '.'
    || normalized === '..'
    || normalized.startsWith('../')
    || normalized.includes('/../')
    || normalized.startsWith('/')
  ) return null;
  return normalized;
}

export function projectInstancePathError(field, value) {
  const error = new Error(`project instance path is invalid: ${field}`);
  error.code = 'PROJECT_INSTANCE_PATH_INVALID';
  error.field = field;
  error.value = typeof value === 'string' ? value : typeof value;
  return error;
}

export async function assertSafeProjectDirectory(repoPath, relativePath, field = 'path') {
  const normalized = normalizeProjectRelativePath(relativePath);
  if (!normalized) throw projectInstancePathError(field, relativePath);
  let current = repoPath;
  for (const segment of normalized.split('/')) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = await fs.lstat(current);
    } catch (error) {
      if (error?.code === 'ENOENT') return normalized;
      throw error;
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw projectInstancePathError(field, relativePath);
    }
  }
  return normalized;
}

function validateObjectKeys(value, allowed, field, issues) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) issues.push(`${field} has unknown field: ${key}`);
  }
}

function normalizeStringArray(value, field, issues) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    issues.push(`${field} must be an array of non-empty strings`);
    return undefined;
  }
  const normalized = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) {
      issues.push(`${field} must be an array of non-empty strings`);
      continue;
    }
    normalized.push(item.trim());
  }
  return normalized;
}

function normalizePathArray(value, field, issues) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    issues.push(`${field} must be an array of safe repository-relative paths`);
    return undefined;
  }
  const normalized = [];
  for (const item of value) {
    const safe = normalizeProjectRelativePath(item);
    if (!safe) issues.push(issueForPath(field));
    else normalized.push(safe);
  }
  return normalized;
}

function normalizeAnchorCandidates(value, field, issues) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    issues.push(`${field} must be an array`);
    return undefined;
  }
  const normalized = [];
  for (const candidate of value) {
    if (!isPlainObject(candidate)) {
      issues.push(`${field} must contain objects with safe path strings`);
      continue;
    }
    validateObjectKeys(candidate, ANCHOR_CANDIDATE_FIELDS, field, issues);
    const candidatePath = normalizeProjectRelativePath(candidate.path);
    if (!candidatePath) issues.push(issueForPath(`${field}[].path`));
    if (candidate.reason !== undefined && typeof candidate.reason !== 'string') {
      issues.push(`${field}[].reason must be a string when present`);
    }
    if (candidatePath && (candidate.reason === undefined || typeof candidate.reason === 'string')) {
      normalized.push({
        path: candidatePath,
        ...(candidate.reason === undefined ? {} : { reason: candidate.reason }),
      });
    }
  }
  return normalized;
}

function normalizeLegacyImports(value, field, issues) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    issues.push(`${field} must be an array`);
    return undefined;
  }
  const normalized = [];
  for (const item of value) {
    if (!isPlainObject(item)) {
      issues.push(`${field} must contain objects with source, target, and mode strings`);
      continue;
    }
    validateObjectKeys(item, LEGACY_IMPORT_FIELDS, field, issues);
    const source = normalizeProjectRelativePath(item.source);
    const target = normalizeProjectRelativePath(item.target);
    if (!source) issues.push(issueForPath(`${field}[].source`));
    if (!target) issues.push(issueForPath(`${field}[].target`));
    if (typeof item.mode !== 'string' || !item.mode.trim()) {
      issues.push(`${field}[].mode must be a non-empty string`);
    }
    if (source && target && typeof item.mode === 'string' && item.mode.trim()) {
      normalized.push({ source, target, mode: item.mode.trim() });
    }
  }
  return normalized;
}

function normalizeEntryBindings(value, field, issues) {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) {
    issues.push(`${field} must be an object`);
    return undefined;
  }
  validateObjectKeys(value, ENTRY_BINDING_FIELDS, field, issues);
  const normalized = { ...value };
  for (const key of ['agents', 'claude']) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') {
      issues.push(`${field}.${key} must be a boolean when present`);
    }
  }
  if (value.files !== undefined) {
    if (!Array.isArray(value.files)) {
      issues.push(`${field}.files must be an array`);
    } else {
      normalized.files = [];
      for (const entry of value.files) {
        if (!isPlainObject(entry)) {
          issues.push(`${field}.files must contain objects`);
          continue;
        }
        validateObjectKeys(entry, ENTRY_FILE_FIELDS, `${field}.files[]`, issues);
        const file = normalizeProjectRelativePath(entry.file);
        if (!file) issues.push(issueForPath(`${field}.files[].file`));
        for (const key of ['required', 'exists', 'bound', 'created']) {
          if (entry[key] !== undefined && typeof entry[key] !== 'boolean') {
            issues.push(`${field}.files[].${key} must be a boolean when present`);
          }
        }
        if (file) normalized.files.push({ ...entry, file });
      }
    }
  }
  return normalized;
}

function normalizeContextProjection(value, field, issues) {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) {
    issues.push(`${field} must be an object`);
    return undefined;
  }
  validateObjectKeys(value, CONTEXT_PROJECTION_FIELDS, field, issues);
  const normalized = { ...value };
  if (value.schemaVersion !== undefined && value.schemaVersion !== PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION) {
    issues.push(`${field}.schemaVersion must be ${PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION}`);
  }
  if (value.readmeAnchorSchemaVersion !== undefined && !Number.isInteger(value.readmeAnchorSchemaVersion)) {
    issues.push(`${field}.readmeAnchorSchemaVersion must be an integer when present`);
  }
  if (value.mode !== undefined && typeof value.mode !== 'string') issues.push(`${field}.mode must be a string when present`);
  normalized.sourceRoots = normalizePathArray(value.sourceRoots, `${field}.sourceRoots`, issues);
  normalized.semanticModules = normalizePathArray(value.semanticModules, `${field}.semanticModules`, issues);
  if (value.anchorCount !== undefined && (!Number.isInteger(value.anchorCount) || value.anchorCount < 0)) {
    issues.push(`${field}.anchorCount must be a non-negative integer`);
  }
  if (value.appliedAt !== undefined && typeof value.appliedAt !== 'string') {
    issues.push(`${field}.appliedAt must be a string when present`);
  }
  return normalized;
}

function normalizeDirectoryContractProjection(value, field, issues) {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) {
    issues.push(`${field} must be an object`);
    return undefined;
  }
  validateObjectKeys(value, DIRECTORY_CONTRACT_PROJECTION_FIELDS, field, issues);
  const normalized = { ...value };
  if (value.schemaVersion !== PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION) {
    issues.push(`${field}.schemaVersion must be ${PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION}`);
  }
  for (const key of ['catalogVersion', 'profile', 'appliedAt']) {
    if (typeof value[key] !== 'string' || !value[key].trim()) {
      issues.push(`${field}.${key} must be a non-empty string`);
    } else {
      normalized[key] = value[key].trim();
    }
  }
  for (const key of ['runtimeRoot', 'contractPath', 'extensionPath']) {
    const safe = normalizeProjectRelativePath(value[key]);
    if (!safe) issues.push(issueForPath(`${field}.${key}`));
    else normalized[key] = safe;
  }
  return normalized;
}

export function validateProjectInstanceManifest(value) {
  const issues = [];
  if (!isPlainObject(value)) {
    issues.push('top-level value must be an object');
    return { valid: false, issues };
  }

  validateObjectKeys(value, KNOWN_FIELDS, 'manifest', issues);
  if (value.schemaVersion !== PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION) {
    issues.push(`schemaVersion must be ${PROJECT_INSTANCE_MANIFEST_SCHEMA_VERSION}`);
  }
  if (value.system !== undefined && value.system !== 'devrules') {
    issues.push('system must be devrules when present');
  }
  for (const field of ['system', 'projectId', 'devrulesVersion', 'initializedAt', 'updatedAt', 'adoptionProfile']) {
    if (value[field] !== undefined && typeof value[field] !== 'string') issues.push(`${field} must be a string when present`);
  }
  for (const field of ['devrulesRevision', 'selectedProfileLevel', 'observedAdoptionLevel', 'maturityLevel', 'configSchemaVersion']) {
    if (value[field] !== undefined && !Number.isInteger(value[field])) issues.push(`${field} must be an integer when present`);
  }
  if (value.templateSyncApplied !== undefined && typeof value.templateSyncApplied !== 'boolean') {
    issues.push('templateSyncApplied must be a boolean when present');
  }

  const normalized = structuredClone(value);
  for (const field of ARRAY_FIELDS) {
    const fieldValue = normalizeStringArray(value[field], field, issues);
    if (fieldValue !== undefined) normalized[field] = fieldValue;
  }
  for (const field of ['sourceRoots', 'semanticModules']) {
    const fieldValue = normalizePathArray(value[field], field, issues);
    if (fieldValue !== undefined) normalized[field] = fieldValue;
  }
  const configPath = value.configPath === undefined ? undefined : normalizeProjectRelativePath(value.configPath);
  if (value.configPath !== undefined && !configPath) issues.push(issueForPath('configPath'));
  if (configPath) normalized.configPath = configPath;
  const anchorCandidates = normalizeAnchorCandidates(value.anchorCandidates, 'anchorCandidates', issues);
  if (anchorCandidates !== undefined) normalized.anchorCandidates = anchorCandidates;
  const legacyImports = normalizeLegacyImports(value.legacyImports, 'legacyImports', issues);
  if (legacyImports !== undefined) normalized.legacyImports = legacyImports;
  const entryBindings = normalizeEntryBindings(value.entryBindings, 'entryBindings', issues);
  if (entryBindings !== undefined) normalized.entryBindings = entryBindings;
  const contextProjection = normalizeContextProjection(value.contextFractalProjection, 'contextFractalProjection', issues);
  if (contextProjection !== undefined) normalized.contextFractalProjection = contextProjection;
  const directoryProjection = normalizeDirectoryContractProjection(
    value.directoryContractProjection,
    'directoryContractProjection',
    issues,
  );
  if (directoryProjection !== undefined) normalized.directoryContractProjection = directoryProjection;

  return { valid: issues.length === 0, issues, normalized };
}

export function projectInstanceManifestError(manifestPath, issues, cause = null) {
  const detail = issues.join('; ');
  const error = new Error(`project manifest is invalid: ${manifestPath}${detail ? `: ${detail}` : ''}`);
  error.code = 'PROJECT_INSTANCE_MANIFEST_INVALID';
  error.manifestPath = manifestPath;
  error.issues = [...issues];
  if (cause) error.cause = cause;
  return error;
}

export function assertValidProjectInstanceManifest(value, manifestPath) {
  const validation = validateProjectInstanceManifest(value);
  if (!validation.valid) throw projectInstanceManifestError(manifestPath, validation.issues);
  return validation.normalized;
}

export async function readProjectInstanceManifest(manifestPath) {
  const parentPath = path.dirname(manifestPath);
  let parentStat;
  try {
    parentStat = await fs.lstat(parentPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (parentStat && (parentStat.isSymbolicLink() || !parentStat.isDirectory())) {
    throw projectInstanceManifestError(manifestPath, ['manifest parent must be a regular directory']);
  }

  let stat;
  try {
    stat = await fs.lstat(manifestPath);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw projectInstanceManifestError(manifestPath, ['manifest must be a regular file']);
  }

  let content;
  try {
    content = await fs.readFile(manifestPath, 'utf8');
  } catch (error) {
    throw projectInstanceManifestError(manifestPath, ['manifest could not be read'], error);
  }

  let value;
  try {
    value = JSON.parse(content);
  } catch (error) {
    throw projectInstanceManifestError(manifestPath, ['JSON is malformed'], error);
  }
  return assertValidProjectInstanceManifest(value, manifestPath);
}
