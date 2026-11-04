import {
  BOOK_TO_SKILL_COMMIT,
  BOOK_TO_SKILL_CRITICAL_BLOBS,
  BOOK_TO_SKILL_CRITICAL_PATHS,
  BOOK_TO_SKILL_ENTRYPOINT,
  BOOK_TO_SKILL_OUTPUT_META,
  BOOK_TO_SKILL_OUTPUT_TEXT,
  BOOK_TO_SKILL_PROVIDER_ID,
  BOOK_TO_SKILL_REPOSITORY,
  BOOK_TO_SKILL_TREE_SHA,
  BOOK_TO_SKILL_VERSION,
} from './constants.mjs';
import {
  canonicalValue,
  exactKeys,
  GIT_BLOB_PATTERN,
  line,
  safeRepositoryRelative,
  sha256,
  stableId,
} from './primitives.mjs';

const PROVIDER_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'providerId',
  'displayName',
  'source',
  'entrypoint',
  'outputs',
  'execution',
  'authority',
]);
const SOURCE_FIELDS = new Set([
  'repository', 'commit', 'treeSha', 'version', 'license', 'pinned', 'immutable',
]);
const EXECUTION_FIELDS = new Set([
  'runtime',
  'modes',
  'workdirEnvironment',
  'installMissing',
  'network',
  'generatedSkill',
  'normalRunDependencyInstallation',
]);
const AUTHORITY_FIELDS = new Set([
  'candidateOnly',
  'extractionOnly',
  'installAuthorized',
  'networkAuthorized',
  'modelAuthorized',
  'candidateRenderingAuthorized',
  'promotionAuthorized',
  'projectionAuthorized',
  'publicationAuthorized',
]);
const LOCK_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'providerId',
  'repository',
  'commit',
  'treeSha',
  'version',
  'entrypoint',
  'checkoutReceiptRequired',
  'criticalBlobs',
]);
const BLOB_FIELDS = new Set(['path', 'gitBlobSha']);

const FALSE_AUTHORITY_FIELDS = [...AUTHORITY_FIELDS].filter(
  (key) => !['candidateOnly', 'extractionOnly'].includes(key),
);

export function bookToSkillProviderDigest(provider, lock) {
  return sha256({ provider: canonicalValue(provider), lock: canonicalValue(lock) });
}

export function validateBookToSkillProvider(provider, lock) {
  exactKeys(provider, PROVIDER_FIELDS, 'provider');
  if (provider.schemaVersion !== 1) throw new Error('provider.schemaVersion must equal 1');
  if (provider.recordType !== 'devrules-knowledge-extraction-provider') {
    throw new Error('provider.recordType is invalid');
  }
  if (provider.providerId !== BOOK_TO_SKILL_PROVIDER_ID) throw new Error('provider.providerId mismatch');
  line(provider.displayName, 'provider.displayName', { max: 160 });

  exactKeys(provider.source, SOURCE_FIELDS, 'provider.source');
  const expectedSource = {
    repository: BOOK_TO_SKILL_REPOSITORY,
    commit: BOOK_TO_SKILL_COMMIT,
    treeSha: BOOK_TO_SKILL_TREE_SHA,
    version: BOOK_TO_SKILL_VERSION,
    license: 'MIT',
  };
  for (const [key, expected] of Object.entries(expectedSource)) {
    if (provider.source[key] !== expected) throw new Error(`provider.source.${key} mismatch`);
  }
  if (provider.source.pinned !== true || provider.source.immutable !== true) {
    throw new Error('provider.source must be pinned and immutable');
  }

  if (provider.entrypoint !== BOOK_TO_SKILL_ENTRYPOINT) throw new Error('provider.entrypoint mismatch');
  if (JSON.stringify(provider.outputs) !== JSON.stringify([
    BOOK_TO_SKILL_OUTPUT_TEXT,
    BOOK_TO_SKILL_OUTPUT_META,
  ])) throw new Error('provider.outputs mismatch');

  exactKeys(provider.execution, EXECUTION_FIELDS, 'provider.execution');
  if (provider.execution.runtime !== 'python>=3.9') throw new Error('provider.execution.runtime mismatch');
  if (JSON.stringify(provider.execution.modes) !== JSON.stringify(['text', 'technical'])) {
    throw new Error('provider.execution.modes mismatch');
  }
  const expectedExecution = {
    workdirEnvironment: 'BOOK_SKILL_WORKDIR',
    installMissing: 'no',
    network: 'deny',
    generatedSkill: 'disabled',
    normalRunDependencyInstallation: false,
  };
  for (const [key, expected] of Object.entries(expectedExecution)) {
    if (provider.execution[key] !== expected) throw new Error(`provider.execution.${key} mismatch`);
  }

  exactKeys(provider.authority, AUTHORITY_FIELDS, 'provider.authority');
  if (provider.authority.candidateOnly !== true || provider.authority.extractionOnly !== true) {
    throw new Error('provider authority must remain candidate-only and extraction-only');
  }
  for (const key of FALSE_AUTHORITY_FIELDS) {
    if (provider.authority[key] !== false) throw new Error(`provider.authority.${key} must be false`);
  }

  exactKeys(lock, LOCK_FIELDS, 'lock');
  if (lock.schemaVersion !== 1) throw new Error('lock.schemaVersion must equal 1');
  if (lock.recordType !== 'devrules-provider-lock') throw new Error('lock.recordType is invalid');
  const expectedLock = {
    providerId: BOOK_TO_SKILL_PROVIDER_ID,
    repository: BOOK_TO_SKILL_REPOSITORY,
    commit: BOOK_TO_SKILL_COMMIT,
    treeSha: BOOK_TO_SKILL_TREE_SHA,
    version: BOOK_TO_SKILL_VERSION,
    entrypoint: BOOK_TO_SKILL_ENTRYPOINT,
  };
  for (const [key, expected] of Object.entries(expectedLock)) {
    if (lock[key] !== expected) throw new Error(`lock.${key} mismatch`);
  }
  if (lock.checkoutReceiptRequired !== true) throw new Error('lock.checkoutReceiptRequired must be true');
  if (!Array.isArray(lock.criticalBlobs) || lock.criticalBlobs.length !== BOOK_TO_SKILL_CRITICAL_PATHS.length) {
    throw new Error('lock.criticalBlobs must contain the complete execution closure');
  }

  const seen = new Set();
  for (const [index, entry] of lock.criticalBlobs.entries()) {
    exactKeys(entry, BLOB_FIELDS, `lock.criticalBlobs[${index}]`);
    const relativePath = safeRepositoryRelative(entry.path, `lock.criticalBlobs[${index}].path`);
    line(entry.gitBlobSha, `lock.criticalBlobs[${index}].gitBlobSha`, { max: 40 });
    if (!GIT_BLOB_PATTERN.test(entry.gitBlobSha)) {
      throw new Error(`lock.criticalBlobs[${index}].gitBlobSha must be a Git blob SHA`);
    }
    if (seen.has(relativePath)) throw new Error(`lock.criticalBlobs duplicates ${relativePath}`);
    seen.add(relativePath);
    if (BOOK_TO_SKILL_CRITICAL_BLOBS[relativePath] !== entry.gitBlobSha) {
      throw new Error(`lock.criticalBlobs has the wrong digest for ${relativePath}`);
    }
  }
  for (const required of BOOK_TO_SKILL_CRITICAL_PATHS) {
    if (!seen.has(required)) throw new Error(`lock.criticalBlobs is missing ${required}`);
  }

  stableId(provider.providerId, 'provider.providerId');
  return Object.freeze({ providerDigest: bookToSkillProviderDigest(provider, lock) });
}
