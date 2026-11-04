import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { canonicalJson, sha256 } from './apple-app-store-launch-format.mjs';

// Single declarative authority for source-insensitive exclusions: committed
// changes on these boundaries never enter the signed application binary, so
// they may land after a candidate is signed without invalidating the frozen
// product source. The table only relaxes the committed-diff boundary; it never
// relaxes working-tree dirtiness, and entries that escape the repository or
// use an unknown kind are dropped fail-closed.
export const SOURCE_INSENSITIVE_BOUNDARIES = [
  { kind: 'path', value: '.gitignore', reason: 'Git working-tree hygiene configuration' },
  { kind: 'path', value: '.cursor/rules/devrules.mdc', reason: 'devrules Cursor entry adapter' },
  { kind: 'path', value: 'AGENTS.md', reason: 'devrules Agent entry adapter' },
  { kind: 'path', value: 'CLAUDE.md', reason: 'devrules Claude entry adapter' },
  { kind: 'prefix', value: 'devrules', reason: 'released devrules adoption and convergence' },
  {
    kind: 'prefix',
    value: 'docs/testflight',
    reason: 'canonical TestFlight release-control state and rendered evidence',
  },
  { kind: 'prefix', value: 'Tests', reason: 'repository-root test target outside the signed binary' },
  {
    kind: 'prefix',
    value: 'scripts/audit',
    reason: 'repository-root audit adapters are verification tooling, not application inputs',
  },
];

export function sourceInsensitivePathspecs(boundaries = SOURCE_INSENSITIVE_BOUNDARIES) {
  const pathspecs = [];
  for (const boundary of Array.isArray(boundaries) ? boundaries : []) {
    const value = normalizeRelative(boundary?.value);
    if (!value || value.split('/').includes('..') || path.posix.isAbsolute(value)) continue;
    if (boundary.kind === 'prefix') pathspecs.push(`:(exclude)${value}/**`);
    else if (boundary.kind === 'path') pathspecs.push(`:(exclude)${value}`);
  }
  return pathspecs;
}

export function isSourceInsensitivePath(relativePath, boundaries = SOURCE_INSENSITIVE_BOUNDARIES) {
  const relative = normalizeRelative(relativePath);
  if (!relative) return false;
  return (Array.isArray(boundaries) ? boundaries : []).some((boundary) => {
    const value = normalizeRelative(boundary?.value);
    if (!value || value.split('/').includes('..') || path.posix.isAbsolute(value)) return false;
    if (boundary.kind === 'path') return relative === value;
    if (boundary.kind === 'prefix') return relative === value || relative.startsWith(`${value}/`);
    return false;
  });
}

function runGit(repo, args, options = {}) {
  const result = spawnSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  const stdout = String(result.stdout || '');
  const stderr = String(result.stderr || '');
  return {
    ok: result.status === 0,
    stdout: options.trim === false ? stdout : stdout.trim(),
    stderr: options.trim === false ? stderr : stderr.trim(),
  };
}

export function normalizeRelative(filePath) {
  return String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function parseGitStatusV1Z(stdout) {
  const tokens = String(stdout || '').split('\0');
  const entries = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    if (token.length < 4 || token[2] !== ' ') {
      throw new Error('Git status returned malformed porcelain output');
    }
    const code = token.slice(0, 2);
    const paths = [token.slice(3)];
    if (/[RC]/.test(code)) {
      index += 1;
      if (!tokens[index]) throw new Error('Git status rename/copy record is incomplete');
      paths.push(tokens[index]);
    }
    entries.push({ code, paths });
  }
  return entries;
}

async function sha256FileStream(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function assertNoSymlinkPath(repo, target, label) {
  const relative = path.relative(repo, target);
  let current = repo;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const stat = await fs.lstat(current).catch(() => null);
    if (!stat) break;
    if (stat.isSymbolicLink()) {
      throw new Error(`${label} must not traverse a symlink: ${normalizeRelative(path.relative(repo, current))}`);
    }
    if (current !== target && !stat.isDirectory()) {
      throw new Error(`${label} has a non-directory ancestor: ${normalizeRelative(path.relative(repo, current))}`);
    }
  }
}

export async function resolveRepoPath(repo, relativePath, options = {}) {
  const normalized = normalizeRelative(relativePath);
  if (!normalized || path.isAbsolute(normalized) || normalized.split('/').includes('..')) {
    throw new Error(`${options.label || 'path'} must be a repository-relative path: ${relativePath}`);
  }
  const target = path.resolve(repo, ...normalized.split('/'));
  if (!inside(repo, target)) {
    throw new Error(`${options.label || 'path'} escapes repository: ${relativePath}`);
  }
  await assertNoSymlinkPath(repo, target, options.label || 'path');

  if (options.mustExist) {
    const stat = await fs.lstat(target).catch(() => null);
    if (!stat) throw new Error(`${options.label || 'path'} does not exist: ${normalized}`);
    if (stat.isSymbolicLink()) {
      throw new Error(`${options.label || 'path'} must not be a symlink: ${normalized}`);
    }
    if (options.file && !stat.isFile()) {
      throw new Error(`${options.label || 'path'} must be a regular file: ${normalized}`);
    }
    const real = await fs.realpath(target);
    if (!inside(await fs.realpath(repo), real)) {
      throw new Error(`${options.label || 'path'} resolves outside repository: ${normalized}`);
    }
  }
  return { normalized, target };
}

export async function hashFile(filePath) {
  return sha256(await fs.readFile(filePath));
}

function parsePng(buffer) {
  const signature = '89504e470d0a1a0a';
  if (buffer.length < 33 || buffer.subarray(0, 8).toString('hex') !== signature) return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const colorType = buffer[25];
  let hasTransparencyChunk = false;
  let offset = 8;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    if (type === 'tRNS') hasTransparencyChunk = true;
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  return {
    format: 'png',
    width,
    height,
    hasAlpha: [4, 6].includes(colorType) || hasTransparencyChunk,
    colorType,
  };
}

function parseJpeg(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  const startOfFrame = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7,
    0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);
  let offset = 2;
  while (offset + 4 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (buffer[offset] === 0xff) offset += 1;
    const marker = buffer[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    if (offset + 2 > buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) break;
    if (startOfFrame.has(marker) && length >= 7) {
      return {
        format: 'jpeg',
        width: buffer.readUInt16BE(offset + 5),
        height: buffer.readUInt16BE(offset + 3),
        hasAlpha: false,
      };
    }
    offset += length;
  }
  return null;
}

export async function inspectImage(filePath) {
  const buffer = await fs.readFile(filePath);
  const parsed = parsePng(buffer) || parseJpeg(buffer);
  if (!parsed) {
    return {
      format: 'unknown',
      width: 0,
      height: 0,
      hasAlpha: null,
      sha256: sha256(buffer),
    };
  }
  return { ...parsed, sha256: sha256(buffer) };
}

export async function inspectRepositorySnapshot(repo, options = {}) {
  const gitRunner = typeof options.gitRunner === 'function' ? options.gitRunner : runGit;
  const head = gitRunner(repo, ['rev-parse', 'HEAD']);
  if (!head.ok) {
    return {
      available: false,
      head: '',
      clean: false,
      dirtyCount: 0,
      sourceSensitiveDirtyCount: 0,
      sourceInsensitiveDirtyCount: 0,
      workingTreeSha256: '',
      reason: head.stderr || 'not a Git worktree',
    };
  }

  const status = gitRunner(
    repo,
    ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
    { trim: false },
  );
  const planRel = normalizeRelative(options.planPath || '');
  const generatedPrefix = normalizeRelative(options.generatedPrefix || '');
  const sourceArtifactPrefix = normalizeRelative(options.sourceArtifactPrefix || '');
  const sourceEvidencePrefixes = [...new Set(
    (Array.isArray(options.sourceEvidencePrefixes) ? options.sourceEvidencePrefixes : [])
      .map((value) => normalizeRelative(value))
      .filter(Boolean),
  )];
  const sourceCommit = String(options.sourceCommit || '');
  let sourceCommitMatches = null;
  if (sourceCommit) {
    if (/^[0-9a-f]{40}$/i.test(sourceCommit) && sourceCommit === head.stdout) {
      sourceCommitMatches = true;
    } else if (/^[0-9a-f]{40}$/i.test(sourceCommit)) {
      const ancestor = gitRunner(repo, ['merge-base', '--is-ancestor', sourceCommit, head.stdout]);
      const sourceDiff = gitRunner(repo, [
        'diff',
        '--quiet',
        sourceCommit,
        head.stdout,
        '--',
        '.',
        ...(sourceArtifactPrefix ? [`:(exclude)${sourceArtifactPrefix}/**`] : []),
        ...sourceEvidencePrefixes.map((prefix) => `:(exclude)${prefix}/**`),
        ...(generatedPrefix ? [`:(exclude)${generatedPrefix}/**`] : []),
        ...(planRel ? [`:(exclude)${planRel}`] : []),
        ...sourceInsensitivePathspecs(),
      ]);
      sourceCommitMatches = ancestor.ok && sourceDiff.ok;
    } else {
      sourceCommitMatches = false;
    }
  }
  const diff = gitRunner(repo, [
    'diff',
    '--binary',
    'HEAD',
    '--',
    '.',
    ...(generatedPrefix ? [`:(exclude)${generatedPrefix}/**`] : []),
    ...(planRel ? [`:(exclude)${planRel}`] : []),
  ]);
  const untracked = gitRunner(
    repo,
    ['ls-files', '--others', '--exclude-standard', '-z'],
    { trim: false },
  );
  if (!status.ok || !diff.ok || !untracked.ok) {
    return {
      available: false,
      head: head.stdout,
      clean: false,
      dirtyCount: 0,
      sourceSensitiveDirtyCount: 0,
      sourceInsensitiveDirtyCount: 0,
      workingTreeSha256: '',
      reason: status.stderr || diff.stderr || untracked.stderr || 'Git source fingerprint failed',
    };
  }
  if ([status.stdout, untracked.stdout].some((value) => String(value).includes('\uFFFD'))) {
    return {
      available: false,
      head: head.stdout,
      clean: false,
      dirtyCount: 0,
      sourceSensitiveDirtyCount: 0,
      sourceInsensitiveDirtyCount: 0,
      workingTreeSha256: '',
      reason: 'Git source fingerprint does not support a non-UTF-8 repository path',
    };
  }
  let statusEntries;
  try {
    statusEntries = parseGitStatusV1Z(status.stdout);
  } catch (error) {
    return {
      available: false,
      head: head.stdout,
      clean: false,
      dirtyCount: 0,
      sourceSensitiveDirtyCount: 0,
      sourceInsensitiveDirtyCount: 0,
      workingTreeSha256: '',
      reason: error.message,
    };
  }
  const excluded = (relative) => (
    relative === planRel
    || (generatedPrefix && (
      relative === generatedPrefix
      || relative.startsWith(`${generatedPrefix}/`)
    ))
  );
  const relevantEntries = statusEntries.filter((entry) => (
    entry.paths.some((relative) => !excluded(relative))
  ));
  const sourceSensitiveEntries = relevantEntries.filter((entry) => (
    entry.paths.some((relative) => !excluded(relative) && !isSourceInsensitivePath(relative))
  ));
  const sourceInsensitiveDirtyCount = relevantEntries.length - sourceSensitiveEntries.length;
  const confidentialArtifact = /(?:^|\/)\.env(?:\.|$)|\.(?:cer|crt|der|key|p8|p12|pem|pfx|ipa|mobileprovision|provisionprofile)$/i;
  const untrackedFingerprints = [];
  const untrackedPaths = untracked.stdout
    .split('\0')
    .map((relative) => String(relative || ''))
    .filter(Boolean)
    .filter((relative) => !excluded(relative))
    .sort();
  try {
    for (const relative of untrackedPaths) {
      const target = path.resolve(repo, ...relative.split('/'));
      if (!inside(repo, target)) {
        untrackedFingerprints.push({ path: relative, kind: 'outside-repository' });
        continue;
      }
      const stat = await fs.lstat(target).catch(() => null);
      if (!stat) {
        untrackedFingerprints.push({ path: relative, kind: 'missing' });
      } else if (stat.isSymbolicLink()) {
        untrackedFingerprints.push({
          path: relative,
          kind: 'symlink',
          link: await fs.readlink(target).catch(() => ''),
        });
      } else if (!stat.isFile()) {
        untrackedFingerprints.push({ path: relative, kind: 'non-file' });
      } else if (confidentialArtifact.test(relative)) {
        untrackedFingerprints.push({
          path: relative,
          kind: 'confidential-artifact',
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        });
      } else {
        untrackedFingerprints.push({
          path: relative,
          kind: 'file',
          sha256: await sha256FileStream(target),
        });
      }
    }
  } catch {
    return {
      available: false,
      head: head.stdout,
      clean: false,
      dirtyCount: relevantEntries.length,
      sourceSensitiveDirtyCount: sourceSensitiveEntries.length,
      sourceInsensitiveDirtyCount,
      workingTreeSha256: '',
      reason: 'An untracked source file could not be fingerprinted',
    };
  }
  const fingerprintSource = canonicalJson({
    status: relevantEntries,
    diffSha256: sha256(diff.stdout),
    untracked: untrackedFingerprints,
  });
  return {
    available: true,
    head: head.stdout,
    sourceCommitMatches,
    clean: relevantEntries.length === 0,
    dirtyCount: relevantEntries.length,
    sourceSensitiveDirtyCount: sourceSensitiveEntries.length,
    sourceInsensitiveDirtyCount,
    workingTreeSha256: sha256(fingerprintSource),
  };
}
