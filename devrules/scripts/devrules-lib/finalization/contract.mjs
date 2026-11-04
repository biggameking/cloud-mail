import crypto from 'node:crypto';
import path from 'node:path';

export const FINALIZATION_SCHEMA_VERSION = 1;
export const FINALIZATION_RECORD_TYPE = 'devrules-finalization-manifest';
export const FEATURE_IMPACTS = Object.freeze(['breaking', 'feature', 'fix', 'docs', 'internal']);
export const RELEASE_MODES = Object.freeze(['none', 'checkpoint', 'auto']);

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requiredText(value, label, max = 2000) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${label} is required`);
  if (text.length > max) throw new Error(`${label} must be at most ${max} characters`);
  return text;
}

function optionalText(value, label, max = 2000) {
  if (value === undefined || value === null || value === '') return '';
  return requiredText(value, label, max);
}

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function finalizationDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(stableJson(value)).digest('hex')}`;
}

export function safeFinalizationId(value, label = 'id') {
  const id = requiredText(value, label, 100);
  if (!/^[a-z][a-z0-9-]{1,99}$/.test(id)) {
    throw new Error(`${label} must use lowercase letters, digits, and hyphens`);
  }
  return id;
}

export function safeRelativePath(value, label = 'path') {
  const normalized = requiredText(value, label, 1000).replaceAll('\\', '/').replace(/^\.\//, '');
  if (path.posix.isAbsolute(normalized) || /^[A-Za-z]:\//.test(normalized)) {
    throw new Error(`${label} must be repository-relative`);
  }
  if (normalized.split('/').some((segment) => !segment || segment === '..')) {
    throw new Error(`${label} must not be empty or escape the repository`);
  }
  return normalized;
}

function uniqueStrings(values, normalize, label) {
  if (!Array.isArray(values)) throw new Error(`${label} must be an array`);
  const result = values.map((value, index) => normalize(value, `${label}[${index}]`));
  if (new Set(result).size !== result.length) throw new Error(`${label} must not contain duplicates`);
  return result;
}

function normalizeEvidence(raw, label) {
  if (!isRecord(raw)) throw new Error(`${label} must be an object`);
  const status = requiredText(raw.status, `${label}.status`, 20).toLowerCase();
  if (!['pass', 'fail', 'blocked', 'not-run'].includes(status)) {
    throw new Error(`${label}.status must be pass|fail|blocked|not-run`);
  }
  const observedAt = requiredText(raw.observedAt, `${label}.observedAt`, 100);
  if (!Number.isFinite(Date.parse(observedAt))) throw new Error(`${label}.observedAt must be an ISO timestamp`);
  const workspaceFingerprint = requiredText(raw.workspaceFingerprint, `${label}.workspaceFingerprint`, 100);
  if (!/^sha256:[a-f0-9]{64}$/.test(workspaceFingerprint)) {
    throw new Error(`${label}.workspaceFingerprint must be a sha256 digest`);
  }
  return {
    command: requiredText(raw.command, `${label}.command`, 1000),
    status,
    summary: optionalText(raw.summary, `${label}.summary`, 1000),
    observedAt,
    workspaceFingerprint,
    artifact: optionalText(raw.artifact, `${label}.artifact`, 1000),
  };
}

function normalizeCriterion(raw, label) {
  if (!isRecord(raw)) throw new Error(`${label} must be an object`);
  if (!Array.isArray(raw.evidence) || raw.evidence.length === 0) {
    throw new Error(`${label}.evidence must contain at least one result`);
  }
  return {
    id: safeFinalizationId(raw.id, `${label}.id`),
    text: requiredText(raw.text, `${label}.text`, 1000),
    evidence: raw.evidence.map((item, index) => normalizeEvidence(item, `${label}.evidence[${index}]`)),
  };
}

function normalizeFeature(raw, index) {
  const label = `features[${index}]`;
  if (!isRecord(raw)) throw new Error(`${label} must be an object`);
  const impact = requiredText(raw.impact, `${label}.impact`, 20).toLowerCase();
  if (!FEATURE_IMPACTS.includes(impact)) throw new Error(`${label}.impact is invalid`);
  const commitMessage = requiredText(raw.commitMessage, `${label}.commitMessage`, 200);
  if (!/^(?:feat|fix|docs|test|refactor|perf|build|ci|chore)(?:\([a-z0-9._/-]+\))?!?: .+/i.test(commitMessage)) {
    throw new Error(`${label}.commitMessage must be a conventional commit subject`);
  }
  const acceptance = Array.isArray(raw.acceptance)
    ? raw.acceptance.map((item, criterionIndex) => normalizeCriterion(item, `${label}.acceptance[${criterionIndex}]`))
    : [];
  if (acceptance.length === 0) throw new Error(`${label}.acceptance must not be empty`);
  const criterionIds = acceptance.map(({ id }) => id);
  if (new Set(criterionIds).size !== criterionIds.length) throw new Error(`${label}.acceptance ids must be unique`);
  const paths = uniqueStrings(raw.paths || [], safeRelativePath, `${label}.paths`);
  const hunks = uniqueStrings(raw.hunks || [], (value, itemLabel) => {
    const id = requiredText(value, itemLabel, 100);
    if (!/^hunk-[a-f0-9]{16,64}$/.test(id)) throw new Error(`${itemLabel} is invalid`);
    return id;
  }, `${label}.hunks`);
  const existingCommit = optionalText(raw.existingCommit, `${label}.existingCommit`, 64);
  if (existingCommit && !/^[a-f0-9]{7,64}$/.test(existingCommit)) throw new Error(`${label}.existingCommit is invalid`);
  if (existingCommit && (paths.length || hunks.length)) {
    throw new Error(`${label}.existingCommit cannot be combined with current paths or hunks`);
  }
  if (paths.length === 0 && hunks.length === 0 && !existingCommit) {
    throw new Error(`${label} must own paths or hunks, or identify an existing commit`);
  }
  return {
    id: safeFinalizationId(raw.id, `${label}.id`),
    title: requiredText(raw.title, `${label}.title`, 300),
    objective: requiredText(raw.objective, `${label}.objective`, 2000),
    impact,
    commitMessage,
    dependencies: uniqueStrings(raw.dependencies || [], safeFinalizationId, `${label}.dependencies`),
    releaseTrain: safeFinalizationId(raw.releaseTrain || 'default', `${label}.releaseTrain`),
    paths,
    hunks,
    acceptance,
    existingCommit,
  };
}

export function normalizeFinalizationManifest(raw) {
  if (!isRecord(raw)) throw new Error('finalization input must be one object');
  if (raw.schemaVersion !== FINALIZATION_SCHEMA_VERSION) {
    throw new Error(`schemaVersion must equal ${FINALIZATION_SCHEMA_VERSION}`);
  }
  if (raw.recordType && raw.recordType !== FINALIZATION_RECORD_TYPE) throw new Error('recordType is invalid');
  if (!Array.isArray(raw.features) || raw.features.length === 0 || raw.features.length > 64) {
    throw new Error('features must contain 1..64 entries');
  }
  if (raw.atomicBatch === false) throw new Error('partial batches require separate explicit finalization manifests');
  const features = raw.features.map(normalizeFeature);
  const ids = features.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) throw new Error('feature ids must be unique');
  const known = new Set(ids);
  for (const feature of features) {
    if (feature.dependencies.includes(feature.id)) throw new Error(`${feature.id} cannot depend on itself`);
    for (const dependency of feature.dependencies) {
      if (!known.has(dependency)) throw new Error(`${feature.id} has unknown dependency ${dependency}`);
    }
  }
  const releaseRaw = isRecord(raw.release) ? raw.release : {};
  const mode = String(releaseRaw.mode || 'none').trim().toLowerCase();
  if (!RELEASE_MODES.includes(mode)) throw new Error('release.mode must be none|checkpoint|auto');
  const version = optionalText(releaseRaw.version, 'release.version', 50).replace(/^v/, '');
  if (version && !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('release.version must be SemVer');
  return {
    schemaVersion: FINALIZATION_SCHEMA_VERSION,
    recordType: FINALIZATION_RECORD_TYPE,
    taskId: safeFinalizationId(raw.taskId, 'taskId'),
    objective: requiredText(raw.objective, 'objective', 4000),
    atomicBatch: true,
    repository: {
      expectedBranch: optionalText(raw.repository?.expectedBranch, 'repository.expectedBranch', 300),
      expectedHead: optionalText(raw.repository?.expectedHead, 'repository.expectedHead', 64),
      expectedUpstream: optionalText(raw.repository?.expectedUpstream, 'repository.expectedUpstream', 500),
    },
    excludedPaths: uniqueStrings(raw.excludedPaths || [], safeRelativePath, 'excludedPaths'),
    excludedHunks: uniqueStrings(raw.excludedHunks || [], (value, label) => {
      const id = requiredText(value, label, 100);
      if (!/^hunk-[a-f0-9]{16,64}$/.test(id)) throw new Error(`${label} is invalid`);
      return id;
    }, 'excludedHunks'),
    release: {
      mode,
      version,
      tagMessage: optionalText(releaseRaw.tagMessage, 'release.tagMessage', 500),
    },
    features,
  };
}

export function finalizationManifestDigest(manifest) {
  return finalizationDigest(normalizeFinalizationManifest(manifest));
}
