import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  OrchestrationError,
  normalizeAllowedPath,
  orchestrationDigest,
  safeOrchestrationId,
  safeRunId,
} from './contract.mjs';

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.once('error', reject);
    child.stdin.on('error', (error) => {
      if (error?.code !== 'EPIPE') reject(error);
    });
    child.once('close', (code, signal) => resolve({
      code,
      signal,
      stdout: Buffer.concat(stdout),
      stderr: Buffer.concat(stderr).toString('utf8'),
    }));
    child.stdin.end(options.input ?? '');
  });
}

async function git(repo, args, options = {}) {
  const result = await run('git', ['-C', repo, ...args], options);
  if (result.code !== 0) throw new OrchestrationError('ORCH_GIT_FAILED', `git ${args[0]} failed: ${result.stderr.trim() || `exit ${result.code}`}`);
  return result.stdout;
}

async function lstatOrNull(target) {
  return fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
}

async function ensurePrivateDirectory(directory) {
  const absolute = path.resolve(directory);
  let ancestor = absolute;
  while (ancestor !== path.dirname(ancestor)) {
    const stat = await lstatOrNull(ancestor);
    if (stat?.isSymbolicLink()) throw new OrchestrationError('ORCH_WORKSPACE_PATH_UNSAFE', `orchestration workspace path traverses a symlink: ${ancestor}`);
    if (ancestor === absolute && stat && !stat.isDirectory()) throw new OrchestrationError('ORCH_WORKSPACE_PATH_UNSAFE', `unsafe orchestration workspace root: ${absolute}`);
    ancestor = path.dirname(ancestor);
  }
  await fs.mkdir(absolute, { recursive: true, mode: 0o700 });
  const final = await fs.lstat(absolute);
  if (final.isSymbolicLink() || !final.isDirectory()) throw new OrchestrationError('ORCH_WORKSPACE_PATH_UNSAFE', `unsafe orchestration workspace root: ${directory}`);
  if (process.platform !== 'win32') await fs.chmod(absolute, 0o700);
}

function nulList(buffer) {
  return buffer.toString('utf8').split('\0').filter(Boolean).map((value) => value.replaceAll('\\', '/'));
}

function allowed(candidate, allowedPaths) {
  const normalized = normalizeAllowedPath(candidate);
  return allowedPaths.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`));
}

export function createGitWorktreeAdapter(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'orchestration-worktrees'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) throw new OrchestrationError('ORCH_WORKSPACE_ROOT_UNSAFE', `unsafe worktree root: ${dataRoot}`);
  const maxPatchBytes = Math.max(64 * 1024, Math.min(Number(options.maxPatchBytes || 4 * 1024 * 1024), 32 * 1024 * 1024));

  const adapter = {
    kind: 'git-worktree',
    dataRoot,
    async create({ runId, nodeId, repository, allowedPaths }) {
      safeRunId(runId);
      safeOrchestrationId(nodeId, 'node id');
      const repo = await fs.realpath(path.resolve(repository));
      const top = (await git(repo, ['rev-parse', '--show-toplevel'])).toString('utf8').trim();
      if (await fs.realpath(top) !== repo) throw new OrchestrationError('ORCH_REPOSITORY_MISMATCH', 'workspace repository must be the exact Git root');
      const head = (await git(repo, ['rev-parse', 'HEAD'])).toString('utf8').trim();
      await ensurePrivateDirectory(dataRoot);
      const runRoot = path.join(dataRoot, runId);
      await ensurePrivateDirectory(runRoot);
      const workspacePath = path.join(runRoot, nodeId);
      if (await lstatOrNull(workspacePath)) throw new OrchestrationError('ORCH_WORKSPACE_EXISTS', `task-owned workspace already exists: ${workspacePath}`);
      await git(repo, ['worktree', 'add', '--detach', workspacePath, head]);
      const normalizedAllowed = allowedPaths.map(normalizeAllowedPath);
      let cleaned = false;
      async function collect() {
        await git(workspacePath, ['add', '--intent-to-add', '--', '.']);
        const changed = nulList(await git(workspacePath, ['diff', '--name-only', '-z', 'HEAD', '--']));
        const disallowed = changed.filter((candidate) => !allowed(candidate, normalizedAllowed));
        if (disallowed.length) throw new OrchestrationError('ORCH_ALLOWED_PATH_VIOLATION', `workspace changed disallowed path(s): ${disallowed.join(', ')}`);
        const patch = await git(workspacePath, ['diff', '--binary', '--no-ext-diff', 'HEAD', '--']);
        if (patch.byteLength > maxPatchBytes) throw new OrchestrationError('ORCH_PATCH_TOO_LARGE', `workspace patch exceeds ${maxPatchBytes} bytes`);
        return Object.freeze({
          changedPaths: Object.freeze(changed),
          patch: patch.toString('utf8'),
          patchDigest: orchestrationDigest(patch.toString('base64')),
          patchBytes: patch.byteLength,
        });
      }
      async function cleanup() {
        if (cleaned) return { state: 'already-clean' };
        cleaned = true;
        await git(repo, ['worktree', 'remove', '--force', workspacePath]);
        await git(repo, ['worktree', 'prune']);
        if (await lstatOrNull(workspacePath)) throw new OrchestrationError('ORCH_WORKSPACE_CLEANUP_FAILED', `workspace still exists after cleanup: ${workspacePath}`);
        const runEntries = await fs.readdir(runRoot).catch((error) => error?.code === 'ENOENT' ? [] : Promise.reject(error));
        if (!runEntries.length) await fs.rmdir(runRoot).catch((error) => { if (error?.code !== 'ENOENT') throw error; });
        return { state: 'removed' };
      }
      return Object.freeze({
        kind: 'git-worktree',
        path: workspacePath,
        identity: orchestrationDigest({ repo, workspacePath, head, runId, nodeId }),
        repository: repo,
        baseRevision: head,
        allowedPaths: Object.freeze(normalizedAllowed),
        collect,
        cleanup,
      });
    },
    async createFromPatch({ patch, patchDigest, ...createOptions }) {
      if (typeof patch !== 'string') throw new OrchestrationError('ORCH_PATCH_INVALID', 'candidate patch must be a string');
      if (Buffer.byteLength(patch, 'utf8') > maxPatchBytes) {
        throw new OrchestrationError('ORCH_PATCH_TOO_LARGE', `candidate patch exceeds ${maxPatchBytes} bytes`);
      }
      const observedDigest = orchestrationDigest(Buffer.from(patch, 'utf8').toString('base64'));
      if (patchDigest && patchDigest !== observedDigest) throw new OrchestrationError('ORCH_PATCH_DIGEST_STALE', 'candidate patch digest does not match its bytes');
      const workspace = await adapter.create(createOptions);
      try {
        if (patch) {
          const applied = await run('git', ['-C', workspace.path, 'apply', '--binary', '--whitespace=nowarn', '-'], {
            env: process.env,
            input: patch,
          });
          if (applied.code !== 0) throw new OrchestrationError('ORCH_PATCH_APPLY_FAILED', `candidate patch could not be materialized: ${applied.stderr.trim() || `exit ${applied.code}`}`);
        }
        const seed = await workspace.collect();
        return Object.freeze({
          ...workspace,
          kind: 'git-worktree-candidate',
          identity: orchestrationDigest({ workspaceIdentity: workspace.identity, patchDigest: observedDigest }),
          seed: Object.freeze({ ...seed, patchDigest: observedDigest }),
        });
      } catch (error) {
        await workspace.cleanup().catch(() => undefined);
        throw error;
      }
    },
  };
  return Object.freeze(adapter);
}
