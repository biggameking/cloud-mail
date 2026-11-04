import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from '../safe-files.mjs';
import {
  REVIEW_EXCHANGE_SCHEMA_VERSION,
  REVIEW_STATUSES,
  deepFreezeReview,
  reviewContentContainsSecret,
  reviewDigest,
  reviewIntegrityDigest,
} from './contract.mjs';
import { reviewRecoveryStatus } from './state-machine.mjs';

const RECORD_TYPE = 'devrules-review-exchange';
const ACTIVE_PLANNING_STATUSES = new Set(['drafting', 'review_requested', 'revision_requested', 'accepted']);

function stableRef(prefix, value, length = 20) {
  return `${prefix}-${reviewDigest(value).slice('sha256:'.length, 'sha256:'.length + length)}`;
}

function safeReviewId(value) {
  const id = String(value || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(id)) throw new Error('review id is not a safe stable identifier');
  return id;
}

function storage(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'review-exchange'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe review exchange root: ${dataRoot}`);
  }
  return { dataRoot };
}

export function reviewExchangeRepoRef(repo) {
  if (!repo) throw new Error('review exchange requires an exact repository root');
  return stableRef('project', path.resolve(String(repo)), 16);
}

function repositoryIdentity(repo) {
  return reviewDigest(path.resolve(String(repo || '')));
}

async function ensurePrivateDirectory(directory) {
  let ancestor = path.dirname(path.resolve(directory));
  while (ancestor !== path.dirname(ancestor)) {
    const component = await fs.lstat(ancestor).catch((error) => {
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    if (component) {
      if (component.isSymbolicLink()) throw new Error(`review exchange parent may not be a symlink: ${ancestor}`);
      break;
    }
    ancestor = path.dirname(ancestor);
  }
  const before = await fs.lstat(directory).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (before?.isSymbolicLink()) throw new Error(`review exchange directory may not be a symlink: ${directory}`);
  if (before && !before.isDirectory()) throw new Error(`review exchange directory is not a directory: ${directory}`);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const after = await fs.lstat(directory);
  if (after.isSymbolicLink() || !after.isDirectory()) throw new Error(`unsafe review exchange directory: ${directory}`);
  if (process.platform !== 'win32') await fs.chmod(directory, 0o700);
}

async function assertRegularOrMissing(target) {
  const stat = await fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (stat?.isSymbolicLink() || (stat && !stat.isFile())) throw new Error(`unsafe review exchange record path: ${target}`);
  return stat;
}

function artifactValid(artifact) {
  return artifact && typeof artifact.content === 'string'
    && artifact.digest === reviewDigest(artifact.content)
    && Number.isSafeInteger(artifact.revision)
    && artifact.revision > 0;
}

function semanticDigest(value) {
  const semantic = structuredClone(value);
  delete semantic.digest;
  return reviewDigest(semantic);
}

function handoffDigest(handoff) {
  const semantic = structuredClone(handoff);
  delete semantic.digest;
  semantic.acceptedAt = null;
  return reviewDigest(semantic);
}

export function validateReviewExchangeRecord(record, options = {}) {
  const issues = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) return ['record must be one object'];
  if (record.schemaVersion !== REVIEW_EXCHANGE_SCHEMA_VERSION) issues.push('unsupported schema version');
  try { safeReviewId(record.reviewId); } catch (error) { issues.push(error.message); }
  if (!REVIEW_STATUSES.includes(record.status)) issues.push('unsupported review status');
  if (!record.repository?.cwd || !path.isAbsolute(record.repository.cwd)) issues.push('repository cwd must be absolute');
  if (record.repository?.identityDigest !== repositoryIdentity(record.repository?.cwd)) issues.push('repository identity digest mismatch');
  if (options.repo && path.resolve(record.repository?.cwd || '') !== path.resolve(options.repo)) issues.push('record repository does not match store repository');
  if (!artifactValid(record.artifact)) issues.push('current artifact digest or revision is invalid');
  if (!Array.isArray(record.revisions) || !record.revisions.length || record.revisions.some((artifact) => !artifactValid(artifact))) {
    issues.push('artifact revision history is invalid');
  } else {
    const current = record.revisions.at(-1);
    if (current.digest !== record.artifact?.digest || current.revision !== record.artifact?.revision) issues.push('current artifact is not the latest revision');
    if (record.revisions.some((artifact, index) => artifact.revision !== index + 1)) issues.push('artifact revisions are not contiguous');
  }
  if (!Array.isArray(record.diffs) || record.diffs.some((diff, index) => (
    diff?.before?.digest !== record.revisions?.[index]?.digest
      || diff?.after?.digest !== record.revisions?.[index + 1]?.digest
      || diff?.before?.revision !== index + 1
      || diff?.after?.revision !== index + 2
      || semanticDigest(diff) !== diff?.digest
  ))) issues.push('revision diff chain is invalid');
  if (Array.isArray(record.revisions) && Array.isArray(record.diffs) && record.diffs.length !== record.revisions.length - 1) {
    issues.push('revision diff count does not match revision history');
  }
  if (!Array.isArray(record.annotations)) issues.push('annotations must be an array');
  else {
    const ids = new Set();
    const revisionDigests = new Set((record.revisions || []).map(({ digest }) => digest));
    for (const annotation of record.annotations) {
      if (!annotation?.annotationId || ids.has(annotation.annotationId)) issues.push('annotation identities must be present and unique');
      ids.add(annotation?.annotationId);
      if (!revisionDigests.has(annotation?.artifactDigest)) issues.push('annotation artifact digest is outside the revision chain');
      if (!/^sha256:[0-9a-f]{64}$/.test(annotation?.selectedTextHash || '')) issues.push('annotation selected-text hash is invalid');
      if (!['info', 'warning', 'error', 'blocker'].includes(annotation?.severity)) issues.push('annotation severity is invalid');
      if (!['open', 'resolved', 'dismissed', 'superseded'].includes(annotation?.disposition)) issues.push('annotation disposition is invalid');
      if (typeof annotation?.anchorState?.stale !== 'boolean' || annotation.anchorState.checkedAgainstDigest !== record.artifact?.digest) {
        issues.push('annotation anchor state is not checked against the current artifact');
      }
      if (!Number.isFinite(Date.parse(String(annotation?.createdAt || '')))) issues.push('annotation timestamp is invalid');
    }
  }
  if (!Array.isArray(record.history) || record.history.some((event, index) => event.sequence !== index + 1)) issues.push('history sequence is invalid');
  if (!record.approvalPolicy || !['agent-review', 'user-gate'].includes(record.approvalPolicy.mode)) issues.push('approval policy is invalid');
  if (!record.phase || typeof record.phase.active !== 'boolean') issues.push('planning phase state is invalid');
  if (ACTIVE_PLANNING_STATUSES.has(record.status) && record.phase?.active !== true) issues.push('active planning status must retain its phase gate');
  if (['handed_off', 'executing', 'closed', 'cancelled'].includes(record.status) && record.phase?.active !== false) issues.push('terminal or execution status must exit its phase gate');
  if (record.handoff && handoffDigest(record.handoff) !== record.handoff.digest) issues.push('handoff digest is invalid');
  if (record.handoff && (record.handoff.artifact?.digest !== record.artifact?.digest
    || record.handoff.cwd !== record.repository?.cwd
    || record.handoff.repositoryIdentityDigest !== record.repository?.identityDigest)) issues.push('handoff scope does not match the accepted review');
  if (record.approvalPolicy?.mode === 'user-gate' && ['accepted', 'handed_off', 'executing', 'closed'].includes(record.status)) {
    const accepted = [...(record.history || [])].reverse().find(({ event }) => event === 'accepted');
    if (!['user', 'project-owner'].includes(accepted?.actor?.kind)) issues.push('protected review lacks user/project-owner acceptance');
  }
  if (record.artifact?.repoRelativePath) {
    const absolute = path.resolve(record.repository?.cwd || '', record.artifact.repoRelativePath);
    const relative = path.relative(record.repository?.cwd || '', absolute);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) issues.push('artifact path escapes or equals repository root');
  }
  if (reviewContentContainsSecret(JSON.stringify(record))) issues.push('durable review state contains credential-like material');
  if (!Number.isFinite(Date.parse(String(record.createdAt || ''))) || !Number.isFinite(Date.parse(String(record.updatedAt || '')))) {
    issues.push('review timestamps are invalid');
  }
  return issues;
}

function envelope(record, repoRef) {
  return {
    schemaVersion: 1,
    recordType: RECORD_TYPE,
    reviewId: record.reviewId,
    repoRef,
    record,
    integrityDigest: reviewIntegrityDigest(record),
  };
}

function validateEnvelope(value, repo, repoRef) {
  if (!value || value.schemaVersion !== 1 || value.recordType !== RECORD_TYPE || value.repoRef !== repoRef
    || value.reviewId !== value.record?.reviewId || value.integrityDigest !== reviewIntegrityDigest(value.record)) {
    throw new Error('stored review exchange envelope failed integrity validation');
  }
  const issues = validateReviewExchangeRecord(value.record, { repo });
  if (issues.length) throw new Error(`stored review exchange is invalid: ${issues.join('; ')}`);
  return deepFreezeReview(structuredClone(value.record));
}

export function createReviewExchangeStore(options = {}) {
  const repo = path.resolve(String(options.repo || ''));
  if (!options.repo) throw new Error('review exchange store requires an exact repository root');
  const repoRef = reviewExchangeRepoRef(repo);
  const { dataRoot } = storage(options);
  const directory = path.join(dataRoot, repoRef);
  const lockPath = path.join(directory, '.review-exchange.lock');

  function target(reviewId) {
    return path.join(directory, `${safeReviewId(reviewId)}.json`);
  }

  async function prepare() {
    await ensurePrivateDirectory(dataRoot);
    await ensurePrivateDirectory(directory);
  }

  async function storageExists() {
    for (const candidate of [dataRoot, directory]) {
      const stat = await fs.lstat(candidate).catch((error) => {
        if (error?.code === 'ENOENT') return null;
        throw error;
      });
      if (!stat) return false;
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`unsafe review exchange directory: ${candidate}`);
    }
    return true;
  }

  async function read(reviewId) {
    const file = target(reviewId);
    const stat = await assertRegularOrMissing(file);
    if (!stat) return null;
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    return validateEnvelope(value, repo, repoRef);
  }

  async function write(record) {
    const issues = validateReviewExchangeRecord(record, { repo });
    if (issues.length) throw new Error(`review exchange record is invalid: ${issues.join('; ')}`);
    const file = target(record.reviewId);
    await assertRegularOrMissing(file);
    await atomicWriteFile(file, `${JSON.stringify(envelope(record, repoRef), null, 2)}\n`, { mode: 0o600 });
    if (process.platform !== 'win32') await fs.chmod(file, 0o600);
    return deepFreezeReview(structuredClone(record));
  }

  async function create(record) {
    await prepare();
    return withFileLock(lockPath, async () => {
      if (await read(record.reviewId)) throw new Error(`review exchange already exists: ${record.reviewId}`);
      return write(record);
    }, { waitMs: Number(options.lockWaitMs || 250) });
  }

  async function get(reviewId) {
    if (!await storageExists()) return null;
    return read(reviewId);
  }

  async function list() {
    if (!await storageExists()) return [];
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const records = [];
    for (const entry of entries.filter(({ name }) => name.endsWith('.json')).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink() || !entry.isFile()) throw new Error(`unsafe review exchange directory entry: ${entry.name}`);
      records.push(await read(entry.name.slice(0, -'.json'.length)));
    }
    return records.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async function update(reviewId, mutate, expected = {}) {
    await prepare();
    return withFileLock(lockPath, async () => {
      const current = await read(reviewId);
      if (!current) throw new Error(`review exchange is missing: ${reviewId}`);
      const currentIntegrity = reviewIntegrityDigest(current);
      if (expected.integrityDigest && expected.integrityDigest !== currentIntegrity) {
        const error = new Error(`review exchange changed concurrently: ${reviewId}`);
        error.code = 'REVIEW_CONCURRENT_CHANGE';
        throw error;
      }
      if (expected.artifactDigest && expected.artifactDigest !== current.artifact.digest) {
        const error = new Error(`review artifact changed concurrently: ${reviewId}`);
        error.code = 'REVIEW_ARTIFACT_CHANGED';
        throw error;
      }
      const next = await mutate(current);
      if (!next || next.reviewId !== current.reviewId || next.createdAt !== current.createdAt) {
        throw new Error('review exchange mutation changed stable record identity');
      }
      return write(next);
    }, { waitMs: Number(options.lockWaitMs || 250) });
  }

  async function findActive() {
    const active = (await list()).filter((record) => record.phase.active && ACTIVE_PLANNING_STATUSES.has(record.status));
    if (active.length > 1) {
      const error = new Error(`multiple active planning reviews exist for repository ${repoRef}`);
      error.code = 'REVIEW_ACTIVE_AMBIGUOUS';
      throw error;
    }
    return active[0] || null;
  }

  async function recover(reviewId) {
    const record = await get(reviewId);
    if (!record) return reviewRecoveryStatus(null, { reviewId });
    if (record.artifact.source === 'file' && record.artifact.repoRelativePath) {
      const root = path.resolve(repo);
      const file = path.resolve(root, record.artifact.repoRelativePath);
      const relative = path.relative(root, file);
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        return deepFreezeReview({ state: 'stale', reviewId, status: record.status, reason: 'artifact-path-escaped' });
      }
      const content = await fs.readFile(file, 'utf8').catch((error) => {
        if (error?.code === 'ENOENT') return null;
        throw error;
      });
      if (content == null) return deepFreezeReview({ state: 'stale', reviewId, status: record.status, reason: 'artifact-file-missing' });
      return reviewRecoveryStatus(record, { currentArtifactDigest: reviewDigest(content) });
    }
    return reviewRecoveryStatus(record);
  }

  return Object.freeze({
    repo,
    repoRef,
    dataRoot,
    create,
    get,
    list,
    update,
    findActive,
    recover,
  });
}
