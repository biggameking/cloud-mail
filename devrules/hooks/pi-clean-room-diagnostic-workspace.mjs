import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  OrchestrationError,
  normalizeAllowedPath,
  orchestrationDigest,
} from './orchestration/index.mjs';

export const PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS = Object.freeze({
  list: 'devrules_clean_room_list_files',
  read: 'devrules_clean_room_read_file',
  search: 'devrules_clean_room_search',
});

const MAX_FILE_BYTES = 256 * 1024;
const MAX_SEARCH_BYTES = 8 * 1024 * 1024;
const MAX_GIT_OUTPUT_BYTES = 16 * 1024 * 1024;

function boundedQuery(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', 'search.query must contain 1-200 characters');
  }
  return value.trim();
}

function runProcess(command, args, options = {}) {
  const maxBytes = Number(options.maxBytes || MAX_GIT_OUTPUT_BYTES);
  const timeoutMs = Number(options.timeoutMs || 30_000);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env || process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    let bytes = 0;
    let overflow = false;
    let timer;
    const collect = (target) => (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        overflow = true;
        child.kill('SIGKILL');
        return;
      }
      target.push(chunk);
    };
    child.stdout.on('data', collect(stdout));
    child.stderr.on('data', collect(stderr));
    child.once('error', (error) => {
      if (timer) clearTimeout(timer);
      reject(error);
    });
    child.stdin.on('error', (error) => {
      if (error?.code !== 'EPIPE') reject(error);
    });
    child.once('close', (code, signal) => {
      if (timer) clearTimeout(timer);
      const out = Buffer.concat(stdout);
      const err = Buffer.concat(stderr).toString('utf8');
      if (overflow) {
        reject(new OrchestrationError('ORCH_GIT_OUTPUT_TOO_LARGE', `${command} output exceeded ${maxBytes} bytes`));
      } else {
        resolve({ code, signal, stdout: out, stderr: err });
      }
    });
    timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdin.end(options.input || '');
  });
}

async function git(repository, args, options = {}) {
  const result = await runProcess('git', ['-C', repository, ...args], options);
  if (result.code !== 0) {
    throw new OrchestrationError('ORCH_GIT_FAILED', `git ${args[0]} failed: ${result.stderr.trim() || `exit ${result.code}`}`);
  }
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
  if (absolute === path.parse(absolute).root) throw new OrchestrationError('ORCH_WORKSPACE_ROOT_UNSAFE', `unsafe clean-room root: ${absolute}`);
  let cursor = absolute;
  while (cursor !== path.dirname(cursor)) {
    const stat = await lstatOrNull(cursor);
    if (stat?.isSymbolicLink()) throw new OrchestrationError('ORCH_WORKSPACE_PATH_UNSAFE', `clean-room path traverses a symlink: ${cursor}`);
    cursor = path.dirname(cursor);
  }
  await fs.mkdir(absolute, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(absolute);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new OrchestrationError('ORCH_WORKSPACE_PATH_UNSAFE', `unsafe clean-room directory: ${absolute}`);
  if (process.platform !== 'win32') await fs.chmod(absolute, 0o700);
}

function nulList(buffer) {
  return buffer.toString('utf8').split('\0').filter(Boolean).map((value) => value.replaceAll('\\', '/'));
}

function pathAllowed(relative, allowedPaths) {
  return allowedPaths.some((scope) => relative === scope || relative.startsWith(`${scope}/`));
}

const SENSITIVE_FILE_NAMES = new Set([
  '.env', '.git-credentials', '.netrc', '.npmrc',
  'credentials.json', 'application_default_credentials.json',
  'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519',
]);
const SENSITIVE_PATH_SEGMENTS = new Set(['.aws', '.gnupg', '.ssh']);

export function sensitiveDiagnosticPathReason(relative) {
  const normalized = String(relative || '').replaceAll('\\', '/').toLocaleLowerCase('en-US');
  const segments = normalized.split('/').filter(Boolean);
  const name = segments.at(-1) || '';
  if (SENSITIVE_PATH_SEGMENTS.size && segments.some((segment) => SENSITIVE_PATH_SEGMENTS.has(segment))) {
    return 'credential-directory';
  }
  if (SENSITIVE_FILE_NAMES.has(name) || name.startsWith('.env.')) return 'credential-file';
  if (/\.(?:key|pem|p12|pfx|keystore|jks)$/i.test(name)) return 'private-key-material';
  if (/^(?:service[-_.]?account|credentials?)[-_.].*\.json$/i.test(name)) return 'credential-file';
  return '';
}

function assertDiagnosticPathSafe(relative) {
  const reason = sensitiveDiagnosticPathReason(relative);
  if (reason) {
    throw new OrchestrationError('ORCH_SENSITIVE_PATH_BLOCKED', `diagnostic access is blocked for sensitive path (${reason}): ${relative}`);
  }
}

async function scopedPath(workspacePath, requested, allowedPaths) {
  const relative = normalizeAllowedPath(requested);
  assertDiagnosticPathSafe(relative);
  if (!pathAllowed(relative, allowedPaths)) {
    throw new OrchestrationError('ORCH_ALLOWED_PATH_VIOLATION', `path is outside the diagnostic closure: ${relative}`);
  }
  const root = await fs.realpath(workspacePath);
  const absolute = path.resolve(root, ...relative.split('/'));
  const relation = path.relative(root, absolute);
  if (!relation || relation === '..' || relation.startsWith(`..${path.sep}`) || path.isAbsolute(relation)) {
    throw new OrchestrationError('ORCH_PATH_ESCAPE', `path escapes the diagnostic worktree: ${relative}`);
  }
  let cursor = root;
  for (const segment of relation.split(path.sep)) {
    cursor = path.join(cursor, segment);
    const stat = await lstatOrNull(cursor);
    if (!stat) throw new OrchestrationError('ORCH_FILE_MISSING', `diagnostic path is missing: ${relative}`);
    if (stat.isSymbolicLink()) throw new OrchestrationError('ORCH_PATH_SYMLINK_BLOCKED', `diagnostic path traverses a symlink: ${relative}`);
  }
  const stat = await fs.stat(absolute);
  if (!stat.isFile()) throw new OrchestrationError('ORCH_FILE_INVALID', `diagnostic path is not a regular file: ${relative}`);
  return { relative, absolute, stat };
}

async function trackedFiles(workspacePath, allowedPaths) {
  return nulList(await git(workspacePath, ['ls-files', '-z', '--', ...allowedPaths], { maxBytes: MAX_GIT_OUTPUT_BYTES }))
    .filter((relative) => !sensitiveDiagnosticPathReason(relative));
}

function textToolResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    details: value,
    ...(isError ? { isError: true } : {}),
  };
}

export function createCleanRoomDiagnosticTools(workspacePath, allowedPaths) {
  const definitions = [];
  definitions.push({
    name: PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS.list,
    label: 'List frozen diagnostic files',
    description: 'List tracked files inside the exact read-only clean-room path closure.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        prefix: { type: 'string', maxLength: 512 },
        maxResults: { type: 'integer', minimum: 1, maximum: 500 },
      },
    },
    execute: async (_id, params = {}) => {
      try {
        const prefix = params.prefix ? normalizeAllowedPath(params.prefix) : null;
        if (prefix && !pathAllowed(prefix, allowedPaths)) {
          throw new OrchestrationError('ORCH_ALLOWED_PATH_VIOLATION', `prefix is outside the diagnostic closure: ${prefix}`);
        }
        const maxResults = Number.isSafeInteger(params.maxResults) ? params.maxResults : 200;
        const files = (await trackedFiles(workspacePath, allowedPaths))
          .filter((file) => !prefix || file === prefix || file.startsWith(`${prefix}/`))
          .slice(0, Math.max(1, Math.min(maxResults, 500)));
        return textToolResult({ files, truncated: files.length >= maxResults, closureDigest: orchestrationDigest(allowedPaths) });
      } catch (error) {
        return textToolResult({ error: { code: error.code || 'ORCH_FILE_LIST_FAILED', message: error.message } }, true);
      }
    },
  });
  definitions.push({
    name: PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS.read,
    label: 'Read frozen diagnostic file',
    description: 'Read one regular UTF-8 file from the frozen detached worktree and exact path closure.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['path'],
      properties: { path: { type: 'string', minLength: 1, maxLength: 512 } },
    },
    execute: async (_id, params) => {
      try {
        const target = await scopedPath(workspacePath, params.path, allowedPaths);
        if (target.stat.size > MAX_FILE_BYTES) throw new OrchestrationError('ORCH_FILE_TOO_LARGE', `diagnostic file exceeds ${MAX_FILE_BYTES} bytes`);
        const buffer = await fs.readFile(target.absolute);
        if (buffer.includes(0)) throw new OrchestrationError('ORCH_FILE_BINARY', 'diagnostic file is not UTF-8 text');
        const content = buffer.toString('utf8');
        return textToolResult({ path: target.relative, content, contentDigest: orchestrationDigest(content) });
      } catch (error) {
        return textToolResult({ error: { code: error.code || 'ORCH_FILE_READ_FAILED', message: error.message } }, true);
      }
    },
  });
  definitions.push({
    name: PI_CLEAN_ROOM_DIAGNOSTIC_TOOLS.search,
    label: 'Search frozen diagnostic files',
    description: 'Run a bounded case-insensitive literal text search inside tracked files in the exact closure.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['query'],
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200 },
        maxResults: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    execute: async (_id, params) => {
      try {
        const query = boundedQuery(params.query).toLocaleLowerCase('en-US');
        const maxResults = Number.isSafeInteger(params.maxResults) ? Math.max(1, Math.min(params.maxResults, 100)) : 40;
        const results = [];
        let scannedBytes = 0;
        for (const file of await trackedFiles(workspacePath, allowedPaths)) {
          if (results.length >= maxResults || scannedBytes >= MAX_SEARCH_BYTES) break;
          let target;
          try { target = await scopedPath(workspacePath, file, allowedPaths); } catch { continue; }
          if (target.stat.size > MAX_FILE_BYTES || scannedBytes + target.stat.size > MAX_SEARCH_BYTES) continue;
          const buffer = await fs.readFile(target.absolute);
          scannedBytes += buffer.length;
          if (buffer.includes(0)) continue;
          const lines = buffer.toString('utf8').split(/\r?\n/);
          for (let index = 0; index < lines.length && results.length < maxResults; index += 1) {
            if (lines[index].toLocaleLowerCase('en-US').includes(query)) {
              results.push({ path: file, line: index + 1, text: lines[index].slice(0, 500) });
            }
          }
        }
        return textToolResult({ results, scannedBytes, truncated: results.length >= maxResults || scannedBytes >= MAX_SEARCH_BYTES });
      } catch (error) {
        return textToolResult({ error: { code: error.code || 'ORCH_FILE_SEARCH_FAILED', message: error.message } }, true);
      }
    },
  });
  return Object.freeze(definitions);
}

async function auditWorktree(workspacePath) {
  const lists = await Promise.all([
    git(workspacePath, ['diff', '--name-only', '-z', 'HEAD', '--']),
    git(workspacePath, ['diff', '--cached', '--name-only', '-z', 'HEAD', '--']),
    git(workspacePath, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  const changedPaths = [...new Set(lists.flatMap(nulList))].sort();
  return Object.freeze({
    status: changedPaths.length ? 'mutated' : 'clean',
    changedPaths: Object.freeze(changedPaths),
    digest: orchestrationDigest(changedPaths),
  });
}

export async function createFrozenDiagnosticWorktree(ctx, request, runId, options = {}) {
  const startingDirectory = path.resolve(ctx?.cwd || '');
  if (!ctx?.cwd) throw new OrchestrationError('ORCH_REPOSITORY_INVALID', 'Pi context has no current repository directory');
  const top = (await git(startingDirectory, ['rev-parse', '--show-toplevel'])).toString('utf8').trim();
  const repository = await fs.realpath(top);
  const verified = (await git(repository, ['rev-parse', '--verify', `${request.baselineRevision}^{commit}`])).toString('utf8').trim();
  if (verified !== request.baselineRevision) {
    throw new OrchestrationError('ORCH_BASELINE_REVISION_STALE', 'baselineRevision does not resolve to the exact requested commit');
  }
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const root = path.resolve(options.worktreeRoot || process.env.DEVRULES_CLEAN_ROOM_WORKTREE_ROOT
    || path.join(homeDir, '.local', 'share', 'devrules', 'clean-room-worktrees'));
  if (root === homeDir || root === repository || root === path.parse(root).root) {
    throw new OrchestrationError('ORCH_WORKSPACE_ROOT_UNSAFE', `unsafe clean-room worktree root: ${root}`);
  }
  await ensurePrivateDirectory(root);
  const runRoot = path.join(root, runId);
  await ensurePrivateDirectory(runRoot);
  const workspacePath = path.join(runRoot, 'workspace');
  if (await lstatOrNull(workspacePath)) throw new OrchestrationError('ORCH_WORKSPACE_EXISTS', `clean-room workspace already exists: ${workspacePath}`);
  await git(repository, ['worktree', 'add', '--detach', workspacePath, request.baselineRevision], { timeoutMs: 120_000 });
  if (process.platform !== 'win32') await fs.chmod(workspacePath, 0o700).catch(() => undefined);
  let cleaned = false;
  async function cleanup() {
    if (cleaned) return Object.freeze({ state: 'already-removed' });
    cleaned = true;
    await git(repository, ['worktree', 'remove', '--force', workspacePath], { timeoutMs: 120_000 });
    await git(repository, ['worktree', 'prune']);
    if (await lstatOrNull(workspacePath)) {
      throw new OrchestrationError('ORCH_WORKSPACE_CLEANUP_FAILED', `clean-room workspace remains after cleanup: ${workspacePath}`);
    }
    const entries = await fs.readdir(runRoot).catch((error) => error?.code === 'ENOENT' ? [] : Promise.reject(error));
    if (!entries.length) await fs.rmdir(runRoot).catch((error) => { if (error?.code !== 'ENOENT') throw error; });
    return Object.freeze({ state: 'removed' });
  }
  return Object.freeze({
    repository,
    path: workspacePath,
    baseRevision: request.baselineRevision,
    identity: orchestrationDigest({ repository, workspacePath, runId, baselineRevision: request.baselineRevision }),
    audit: () => auditWorktree(workspacePath),
    cleanup,
  });
}
