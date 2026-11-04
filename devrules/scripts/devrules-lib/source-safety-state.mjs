import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  inspectGitRepository,
  isExactGitWorktree,
  runGit,
  sanitizeRemoteUrl,
} from './git-repository.mjs';

export const SOURCE_JOURNAL_DIR = '.devrules-source-journal';

const UNSAFE_UNTRACKED_PATH = /(^|\/)(?:\.env(?:\.|$)|[^/]*(?:credential|secret|token|private[-_]?key)[^/]*|[^/]*\.(?:p8|p12|pfx|pem|key|ipa|mobileprovision|provisionprofile))$/i;
const SYNC_CONFLICT_REPLICA_PATTERNS = Object.freeze([
  /^(.*?)-NSConflict-.+(\.[^/.]+)$/iu,
  /^(.*)-冲突-.+_[^/]+(\.[^/.]+)$/u,
  /^(.*)\.sync-conflict-\d{8}-\d{6}-[^/.]+(\.[^/.]+)?$/iu,
  /^(.*) \((?:[^)]* )?conflicted copy(?: [^)]*)?\)(\.[^/.]+)?$/iu,
]);
const EXTERNAL_SYNC_ARTIFACT_PATTERNS = Object.freeze([
  { kind: 'provider-sidecar', pattern: /\.nssyncsc$/iu },
  { kind: 'cloud-placeholder', pattern: /\.icloud$/iu },
  {
    kind: 'provider-control',
    pattern: /(^|\/)(?:\.csync_journal\.db|\.owncloudsync\.log|\.dropbox(?:\.attr|\.device)?)$/iu,
  },
  {
    kind: 'provider-partial',
    pattern: /(^|\/)\.(?:syncthing|sync)[^/]*\.(?:tmp|partial)$/iu,
  },
]);
const IN_PROGRESS_MARKERS = [
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'BISECT_LOG',
  'rebase-apply',
  'rebase-merge',
];

function normalizeRelative(value) {
  return String(value || '').replaceAll('\\', '/').replace(/^\.\/+/, '');
}

function parseStatusEntries(raw) {
  const records = String(raw || '').split('\0');
  const changes = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record) continue;
    const status = record.slice(0, 2);
    const entry = { status, path: normalizeRelative(record.slice(3)) };
    if (/[RC]/.test(status)) {
      entry.originalPath = normalizeRelative(records[index + 1] || '');
      index += 1;
    }
    changes.push(entry);
  }
  return changes;
}

function canonicalPathForSyncConflictReplica(relativePath) {
  const normalized = normalizeRelative(relativePath);
  const separator = normalized.lastIndexOf('/');
  const directory = separator >= 0 ? normalized.slice(0, separator + 1) : '';
  const filename = separator >= 0 ? normalized.slice(separator + 1) : normalized;
  for (const pattern of SYNC_CONFLICT_REPLICA_PATTERNS) {
    const match = filename.match(pattern);
    if (match) return `${directory}${match[1]}${match[2] || ''}`;
  }
  return '';
}

function externalSyncArtifact(relativePath) {
  const normalized = normalizeRelative(relativePath);
  if (canonicalPathForSyncConflictReplica(normalized)) return null;
  const matched = EXTERNAL_SYNC_ARTIFACT_PATTERNS.find(({ pattern }) => pattern.test(normalized));
  return matched ? { path: normalized, kind: matched.kind } : null;
}

async function gitBlobHash(repo, revision, relativePath = '') {
  const args = relativePath
    ? ['rev-parse', `${revision}:${relativePath}`]
    : ['hash-object', '--', revision];
  const result = await runGit(repo, args, { allowFailure: true });
  return result.ok && /^[0-9a-f]{40,64}$/i.test(result.stdout) ? result.stdout.toLowerCase() : '';
}

async function gitObjectType(repo, revision, relativePath) {
  const result = await runGit(repo, ['cat-file', '-t', `${revision}:${relativePath}`], { allowFailure: true });
  return result.ok ? result.stdout : '';
}

async function classifySecretLikeUntracked(repo, changes, files, repository, fetchRequested) {
  const fileByPath = new Map(files.map((entry) => [entry.path, entry]));
  const unsafeUntracked = [];
  const upstreamMaterializedUntracked = [];
  for (const entry of changes) {
    if (entry.status !== '??' || !UNSAFE_UNTRACKED_PATH.test(entry.path)) continue;
    const local = fileByPath.get(entry.path);
    const upstreamType = fetchRequested
      && repository.fetch?.attempted
      && repository.fetch.ok
      && repository.upstreamSha
      ? await gitObjectType(repo, repository.upstreamSha, entry.path)
      : '';
    const [localHash, upstreamHash] = upstreamType === 'blob'
      ? await Promise.all([
        local?.kind === 'file' ? gitBlobHash(repo, entry.path) : Promise.resolve(''),
        gitBlobHash(repo, repository.upstreamSha, entry.path),
      ])
      : ['', ''];
    if (local?.kind === 'file' && upstreamType === 'blob' && localHash && localHash === upstreamHash) {
      upstreamMaterializedUntracked.push(entry.path);
    } else {
      unsafeUntracked.push(entry.path);
    }
  }
  return { unsafeUntracked, upstreamMaterializedUntracked };
}

async function inspectSyncConflictReplicas(repo, changes, upstreamSha) {
  const replicas = [];
  for (const entry of changes) {
    if (entry.status !== '??') continue;
    const canonicalPath = canonicalPathForSyncConflictReplica(entry.path);
    if (!canonicalPath) continue;
    const replicaHash = await gitBlobHash(repo, entry.path);
    const canonicalHash = await gitBlobHash(repo, canonicalPath);
    const upstreamHash = upstreamSha ? await gitBlobHash(repo, upstreamSha, canonicalPath) : '';
    replicas.push({
      path: entry.path,
      canonicalPath,
      matchesCanonical: Boolean(replicaHash && canonicalHash && replicaHash === canonicalHash),
      matchesUpstream: Boolean(replicaHash && upstreamHash && replicaHash === upstreamHash),
      canonicalExists: Boolean(canonicalHash),
      upstreamExists: Boolean(upstreamHash),
    });
  }
  return replicas;
}

async function pathSnapshot(repo, relativePath) {
  const absolute = path.resolve(repo, relativePath);
  const relative = normalizeRelative(path.relative(repo, absolute));
  if (!relative || relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) {
    throw new Error(`source snapshot path escapes the repository: ${relativePath}`);
  }
  const stat = await fs.lstat(absolute).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (!stat) return { path: relative, kind: 'missing', mode: 0, size: 0, hash: '' };
  if (stat.isSymbolicLink()) {
    const target = await fs.readlink(absolute);
    return {
      path: relative,
      kind: 'symlink',
      mode: stat.mode & 0o777,
      size: Buffer.byteLength(target),
      hash: crypto.createHash('sha256').update(target).digest('hex'),
      target,
    };
  }
  if (!stat.isFile()) {
    return { path: relative, kind: 'unsupported', mode: stat.mode & 0o777, size: stat.size, hash: '' };
  }
  const content = await fs.readFile(absolute);
  return {
    path: relative,
    kind: 'file',
    mode: stat.mode & 0o777,
    size: stat.size,
    hash: crypto.createHash('sha256').update(content).digest('hex'),
  };
}

async function inProgressOperations(repo) {
  const gitDirectory = await runGit(repo, ['rev-parse', '--absolute-git-dir'], { allowFailure: true });
  if (!gitDirectory.ok || !gitDirectory.stdout) return ['unknown-git-directory'];
  const found = [];
  for (const marker of IN_PROGRESS_MARKERS) {
    if (await fs.lstat(path.join(gitDirectory.stdout, marker)).then(() => true).catch(() => false)) found.push(marker);
  }
  return found;
}

function relationFor(repository) {
  if (
    repository.unborn
    || repository.detached
    || !repository.upstream
    || !repository.upstreamRemote
    || !repository.remoteTopologyValid
    || repository.fetch?.attempted && !repository.fetch.ok
  ) return 'invalid';
  if (repository.ahead > 0 && repository.behind > 0) return 'diverged';
  if (repository.ahead > 0) return 'ahead';
  if (repository.behind > 0) return 'behind';
  return 'equal';
}

function planFor(state) {
  if (state.relation === 'invalid' || state.operationsInProgress.length) {
    return {
      operation: 'blocked',
      checkpointRequired: state.hasUniqueLocalContent,
      mutationAllowed: false,
      reason: state.operationsInProgress.length
        ? `Git operation already in progress: ${state.operationsInProgress.join(', ')}`
        : 'source or remote topology cannot be verified',
    };
  }
  if (state.syncConflictReplicas?.length) {
    return {
      operation: 'checkpoint-then-block',
      checkpointRequired: true,
      mutationAllowed: false,
      reason: `Detected synchronized conflict replicas: ${state.syncConflictReplicas
        .map((entry) => `${entry.path} -> ${entry.canonicalPath} (${entry.matchesUpstream
          ? 'matches upstream'
          : entry.matchesCanonical
            ? 'matches canonical'
            : 'distinct content'})`)
        .join(', ')}. Preserve them, then quarantine or manually merge each reviewed replica before integration.`,
    };
  }
  if (state.externalSyncArtifacts?.length) {
    return {
      operation: 'checkpoint-then-block',
      checkpointRequired: true,
      mutationAllowed: false,
      reason: `Detected out-of-band synchronization artifacts: ${state.externalSyncArtifacts
        .map((entry) => `${entry.path} (${entry.kind})`)
        .join(', ')}. Preserve and quarantine the reviewed artifacts before integration.`,
    };
  }
  if (state.relation === 'equal') {
    return {
      operation: state.dirty ? 'checkpoint-only' : 'none',
      checkpointRequired: state.dirty,
      mutationAllowed: false,
      reason: state.dirty ? 'local draft content is newer than the released remote history' : 'source already matches upstream',
    };
  }
  if (state.relation === 'behind') {
    return {
      operation: 'fast-forward',
      checkpointRequired: state.dirty,
      mutationAllowed: true,
      reason: state.dirty
        ? 'upstream is newer; preserve the local draft before a non-overwriting fast-forward'
        : 'upstream is newer and the local worktree has no unique content',
    };
  }
  if (state.relation === 'ahead') {
    return {
      operation: 'checkpoint-only',
      checkpointRequired: true,
      mutationAllowed: false,
      reason: 'local history is newer; fetching is safe but there is nothing to integrate from upstream',
    };
  }
  if (state.dirty) {
    return {
      operation: 'checkpoint-then-block',
      checkpointRequired: true,
      mutationAllowed: false,
      reason: 'local committed history and upstream diverged while uncommitted content is present',
    };
  }
  return {
    operation: 'merge',
    checkpointRequired: true,
    mutationAllowed: true,
    reason: 'both histories contain unique commits; preserve local history and create a reviewed non-destructive merge',
  };
}

export function sourceRepositoryKey(repo, remote = '') {
  const identity = sanitizeRemoteUrl(remote) || path.resolve(repo);
  return crypto.createHash('sha256').update(identity).digest('hex').slice(0, 20);
}

export async function inspectSourceState(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  if (!(await isExactGitWorktree(repo))) {
    return {
      schemaVersion: 1,
      kind: 'devrules-source-safety-state',
      repo,
      relation: 'invalid',
      dirty: false,
      hasUniqueLocalContent: false,
      upstreamMaterializedUntracked: [],
      syncConflictReplicas: [],
      externalSyncArtifacts: [],
      operationsInProgress: [],
      fingerprint: '',
      repository: { state: 'blocked', reasons: ['source root is not an exact Git worktree'] },
      plan: {
        operation: 'blocked',
        checkpointRequired: false,
        mutationAllowed: false,
        reason: 'source root is not an exact Git worktree',
      },
    };
  }
  const repository = await inspectGitRepository(repo, {
    fetch: options.fetch === true,
    fetchTimeout: options.fetchTimeout,
  });
  const status = await runGit(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
    trimOutput: false,
  });
  const changes = parseStatusEntries(status.stdout)
    .filter((entry) => entry.path !== SOURCE_JOURNAL_DIR && !entry.path.startsWith(`${SOURCE_JOURNAL_DIR}/`));
  const snapshotPaths = [...new Set(changes.flatMap((entry) => [entry.path, entry.originalPath]).filter(Boolean))].sort();
  const files = [];
  for (const relativePath of snapshotPaths) files.push(await pathSnapshot(repo, relativePath));
  const indexTree = await runGit(repo, ['write-tree'], { allowFailure: true });
  const operationsInProgress = await inProgressOperations(repo);
  const { unsafeUntracked, upstreamMaterializedUntracked } = await classifySecretLikeUntracked(
    repo,
    changes,
    files,
    repository,
    options.fetch === true,
  );
  const unsupported = files.filter((entry) => entry.kind === 'unsupported').map((entry) => entry.path);
  const syncConflictReplicas = await inspectSyncConflictReplicas(repo, changes, repository.upstreamSha);
  const externalSyncArtifacts = changes
    .filter((entry) => entry.status === '??')
    .map((entry) => externalSyncArtifact(entry.path))
    .filter(Boolean);
  const relation = relationFor(repository);
  const dirty = changes.length > 0;
  const fingerprintPayload = {
    head: repository.head || '',
    upstream: repository.upstream || '',
    upstreamSha: repository.upstreamSha || '',
    indexTree: indexTree.ok ? indexTree.stdout : '',
    changes,
    files: files.map(({ path: relPath, kind, mode, size, hash, target }) => ({
      path: relPath,
      kind,
      mode,
      size,
      hash,
      ...(target === undefined ? {} : { target }),
    })),
    operationsInProgress,
  };
  const fingerprint = crypto.createHash('sha256')
    .update(JSON.stringify(fingerprintPayload))
    .digest('hex');
  const state = {
    schemaVersion: 1,
    kind: 'devrules-source-safety-state',
    repo,
    checkedAt: new Date().toISOString(),
    remoteFreshness: options.fetch === true && repository.fetch?.ok ? 'verified' : 'unchecked',
    relation,
    dirty,
    changes,
    files,
    unsafeUntracked,
    upstreamMaterializedUntracked,
    unsupported,
    syncConflictReplicas,
    externalSyncArtifacts,
    operationsInProgress,
    hasUniqueLocalContent: dirty || repository.ahead > 0 || !repository.upstream,
    fingerprint,
    repository: {
      branch: repository.branch || '',
      head: repository.head || '',
      upstream: repository.upstream || '',
      upstreamSha: repository.upstreamSha || '',
      upstreamRemote: repository.upstreamRemote || '',
      remote: repository.remote || '',
      ahead: repository.ahead || 0,
      behind: repository.behind || 0,
      fetch: repository.fetch || { attempted: false, ok: true, error: '' },
      remoteTopologyValid: repository.remoteTopologyValid === true,
      reasons: repository.reasons || [],
    },
  };
  return { ...state, plan: planFor(state) };
}

export function checkpointBlockers(state) {
  const blockers = [];
  if (!state.repository?.head) blockers.push('source repository has no committed HEAD to anchor recovery');
  if (state.unsafeUntracked?.length) {
    blockers.push(`secret-like untracked paths require explicit review and cannot enter a shared checkpoint: ${state.unsafeUntracked.join(', ')}`);
  }
  if (state.unsupported?.length) {
    blockers.push(`unsupported changed filesystem entries cannot be checkpointed losslessly: ${state.unsupported.join(', ')}`);
  }
  return blockers;
}
