import crypto from 'node:crypto';
import { execFile as execFileCallback } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { sensitiveRelativePath } from '../../../hooks/safeguard-safe-io.mjs';
import { designHubDigest } from './contract.mjs';
import { fail, digestRegularFile, assertStableDirectories } from './private-pilot-files.mjs';

const execFile = promisify(execFileCallback);
const MAX_GIT_OUTPUT = 16 * 1024 * 1024;
const MAX_SNAPSHOT_FILES = 250_000;
const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024 * 1024;
const GIT_TIMEOUT_MS = 2 * 60 * 1000;
const SHA = /^[a-f0-9]{40}$/;

function sha256(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

async function git(repo, args, { binary = false } = {}) {
  try {
    const result = await execFile('git', ['-C', repo, ...args], {
      encoding: binary ? null : 'utf8',
      maxBuffer: MAX_GIT_OUTPUT,
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    });
    return result.stdout;
  } catch {
    fail('git-command-failed');
  }
}

async function normalizedRemoteIdentity(remote, repositoryRoot) {
  const raw = String(remote || '').trim();
  if (!raw) fail('origin-remote-required');

  let host = '';
  let repositoryPath = '';
  const explicitUrl = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(raw);
  const scpLike = !explicitUrl && !path.isAbsolute(raw) && !path.win32.isAbsolute(raw)
    ? raw.match(/^(?:[^@\s]+@)?([^:\s]+):(.+)$/)
    : null;
  if (scpLike) {
    host = scpLike[1];
    repositoryPath = scpLike[2];
  } else if (explicitUrl) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'file:') {
        const localPath = path.resolve(decodeURIComponent(parsed.pathname));
        repositoryPath = await fs.realpath(localPath).catch(() => localPath);
      } else {
        host = parsed.hostname;
        repositoryPath = decodeURIComponent(parsed.pathname);
      }
    } catch {
      fail('origin-remote-invalid');
    }
  } else {
    const localPath = path.resolve(repositoryRoot, raw);
    repositoryPath = await fs.realpath(localPath).catch(() => localPath);
  }

  const normalizedPath = repositoryPath
    .replaceAll('\\', '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .toLowerCase();
  const normalizedHost = host.toLowerCase();
  if (!normalizedPath) fail('origin-remote-invalid');
  return sha256(`${normalizedHost}\0${normalizedPath}`);
}

function lexicalNameCompare(left, right) {
  return Buffer.compare(Buffer.from(left), Buffer.from(right));
}

export async function snapshotPrivatePilotWorkingTree(repositoryRoot, { contentPaths = null } = {}) {
  const aggregate = crypto.createHash('sha256');
  let fileCount = 0;
  let totalBytes = 0;
  let metadataOnlyFileCount = 0;

  async function visit(directory, relativeDirectory, directories) {
    await assertStableDirectories(directories);
    const entries = await fs.readdir(directory, { withFileTypes: true });
    await assertStableDirectories(directories);
    entries.sort((left, right) => lexicalNameCompare(left.name, right.name));
    const pendingFiles = [];
    async function flushFiles() {
      // Drain every started read, including on failure, and retain lexical order.
      const results = await Promise.all(pendingFiles.splice(0));
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
      for (const { value } of results) {
        totalBytes += value.bytes;
        if (totalBytes > MAX_SNAPSHOT_BYTES) fail('working-tree-byte-limit');
        aggregate.update(value.record);
      }
    }
    try {
      for (const entry of entries) {
        if (!relativeDirectory && entry.name === '.git') continue;
        const relativePath = relativeDirectory
          ? `${relativeDirectory}/${entry.name}`
          : entry.name;
        const absolutePath = path.join(directory, entry.name);
        const state = await fs.lstat(absolutePath, { bigint: true });
        const mode = Number(state.mode & 0o7777n).toString(8);

        if (state.isDirectory()) {
          await flushFiles();
          aggregate.update(`d\0${relativePath}\0${mode}\0`);
          await visit(absolutePath, relativePath, [...directories, { directory: absolutePath, state }]);
          continue;
        }
        if (state.isSymbolicLink()) {
          await flushFiles();
          const target = await fs.readlink(absolutePath);
          aggregate.update(`l\0${relativePath}\0${mode}\0${target}\0`);
          continue;
        }
        if (!state.isFile()) fail('working-tree-special-file-unsupported');

        fileCount += 1;
        if (fileCount > MAX_SNAPSHOT_FILES) fail('working-tree-file-count-limit');
        if (sensitiveRelativePath(relativePath) || (contentPaths && !contentPaths.has(relativePath))) {
          await flushFiles();
          metadataOnlyFileCount += 1;
          aggregate.update(`m\0${relativePath}\0${mode}\0${state.size}\0${state.dev}\0${state.ino}\0${state.mtimeNs}\0${state.ctimeNs}\0`);
          continue;
        }
        pendingFiles.push(digestRegularFile(absolutePath, state, directories).then(file => ({
          status: 'fulfilled',
          value: {
            bytes: file.bytes,
            record: `f\0${relativePath}\0${mode}\0${file.bytes}\0${file.digest}\0`,
          },
        }), reason => ({ status: 'rejected', reason })));
        if (pendingFiles.length === 8) await flushFiles();
      }
    } finally {
      await flushFiles();
    }
    await assertStableDirectories(directories);
  }

  const state = await fs.lstat(repositoryRoot, { bigint: true });
  await visit(repositoryRoot, '', [{ directory: repositoryRoot, state }]);
  return {
    digest: `sha256:${aggregate.digest('hex')}`,
    fileCount,
    totalBytes,
    metadataOnlyFileCount,
  };
}

export async function snapshotPrivatePilotRepository(
  repoPath,
  { expectedBranch = '', requireClean = true } = {},
) {
  const nominal = path.resolve(String(repoPath || ''));
  const state = await fs.lstat(nominal).catch(() => null);
  if (!state?.isDirectory() || state.isSymbolicLink()) fail('repository-root-unsafe');
  const root = await fs.realpath(nominal);
  const insideWorktree = String(await git(root, ['rev-parse', '--is-inside-work-tree'])).trim();
  if (insideWorktree !== 'true') fail('git-worktree-required');
  const top = await fs.realpath(String(await git(root, ['rev-parse', '--show-toplevel'])).trim());
  if (top !== root) fail('repository-root-mismatch');

  const status = await git(root, [
    'status', '--porcelain=v2', '--untracked-files=all', '-z',
  ], { binary: true });
  const clean = status.length === 0;
  if (requireClean && !clean) fail('clean-checkout-required');

  const head = String(await git(root, ['rev-parse', 'HEAD'])).trim();
  const branch = String(await git(root, ['branch', '--show-current'])).trim();
  if (!SHA.test(head)) fail('git-head-invalid');
  if (expectedBranch && branch !== expectedBranch) fail('feature-branch-mismatch');

  const originRaw = String(await git(root, ['remote', 'get-url', 'origin'])).trim();
  const originIdentity = await normalizedRemoteIdentity(originRaw, root);
  const commonDirText = String(await git(root, ['rev-parse', '--git-common-dir'])).trim();
  const commonDirCandidate = path.isAbsolute(commonDirText)
    ? commonDirText
    : path.resolve(root, commonDirText);
  const commonDir = await fs.realpath(commonDirCandidate).catch(() => '');
  if (!commonDir) fail('git-common-directory-unavailable');
  const sourcePaths = await git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']);
  const contentPaths = new Set(sourcePaths.split('\0').filter(Boolean));
  const workingTree = await snapshotPrivatePilotWorkingTree(root, { contentPaths });
  const statusDigest = sha256(status);

  return {
    root,
    head,
    branch,
    clean,
    statusDigest,
    originRaw,
    originIdentity,
    commonDir,
    commonDirIdentity: sha256(path.normalize(commonDir)),
    workingTreeDigest: workingTree.digest,
    workingTreeFileCount: workingTree.fileCount,
    workingTreeBytes: workingTree.totalBytes,
    metadataOnlyFileCount: workingTree.metadataOnlyFileCount,
    stateDigest: designHubDigest({
      head,
      branch,
      clean,
      statusDigest,
      originIdentity,
      commonDirIdentity: sha256(path.normalize(commonDir)),
      workingTreeDigest: workingTree.digest,
      workingTreeFileCount: workingTree.fileCount,
      workingTreeBytes: workingTree.totalBytes,
      metadataOnlyFileCount: workingTree.metadataOnlyFileCount,
    }),
  };
}

export function privatePilotRepositoryStatesEqual(before, after) {
  return before.root === after.root
    && before.stateDigest === after.stateDigest
    && before.head === after.head
    && before.branch === after.branch
    && before.clean === after.clean
    && before.originIdentity === after.originIdentity
    && before.commonDirIdentity === after.commonDirIdentity
    && before.workingTreeDigest === after.workingTreeDigest;
}

export function assertDistinctPrivatePilotRepositories(snapshots) {
  for (let left = 0; left < snapshots.length; left += 1) {
    for (let right = left + 1; right < snapshots.length; right += 1) {
      if (snapshots[left].root === snapshots[right].root) {
        fail('distinct-repositories-required');
      }
      if (snapshots[left].commonDirIdentity === snapshots[right].commonDirIdentity) {
        fail('distinct-git-repositories-required');
      }
      if (snapshots[left].originIdentity === snapshots[right].originIdentity) {
        fail('distinct-origin-repositories-required');
      }
    }
  }
}
