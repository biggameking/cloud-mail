import crypto from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { isSensitivePath } from './safeguard-sensitive-paths.mjs';

const SKIP_DIRECTORIES = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'vendor', 'dist', 'build', '.next', '.nuxt',
  'coverage', 'target', '.venv', 'venv', '__pycache__', '.cache', 'DerivedData', '.gradle',
]);
const TEXT_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.css', '.go', '.h', '.hpp', '.html', '.java', '.js', '.jsx',
  '.json', '.kt', '.kts', '.md', '.mdx', '.mjs', '.cjs', '.php', '.ps1', '.py', '.rb',
  '.rs', '.sh', '.sql', '.swift', '.toml', '.ts', '.tsx', '.txt', '.xml', '.yaml', '.yml',
]);
const TEXT_FILENAMES = new Set(['Dockerfile', 'Makefile', 'Gemfile', 'Podfile', 'Procfile']);

function digestReference(value) {
  return `sha256:${crypto.createHash('sha256').update(String(value)).digest('hex')}`;
}

function portable(value) {
  return String(value || '').split(path.sep).join('/');
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function sensitiveRelativePath(relativePath) {
  return isSensitivePath(portable(relativePath).replace(/^\.\//, ''));
}

async function realRepositoryRoot(repo) {
  const nominal = path.resolve(String(repo || process.cwd()));
  const root = await fs.realpath(nominal);
  const stat = await fs.stat(root);
  if (!stat.isDirectory()) throw new Error('Safeguard repository root must be a directory');
  return root;
}

async function resolveBoundedTarget(root, inputPath) {
  const nominal = path.resolve(root, String(inputPath || '.'));
  if (!inside(root, nominal)) throw new Error('Safeguard path must remain inside the selected repository');
  const relative = path.relative(root, nominal);
  let current = root;
  const directories = [{ directory: root, state: await fs.lstat(root, { bigint: true }) }];
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const state = await fs.lstat(current, { bigint: true }).catch((error) => {
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    if (!state) return { nominal, relative: portable(relative), state: null };
    if (state.isSymbolicLink()) throw new Error('Safeguard path may not traverse a symbolic link');
    if (state.isDirectory()) directories.push({ directory: current, state });
  }
  return { nominal, relative: portable(relative), state: await fs.lstat(nominal, { bigint: true }), directories };
}

export async function safeguardPathStatus(inputPath, options = {}) {
  const root = await realRepositoryRoot(options.repo);
  const target = await resolveBoundedTarget(root, inputPath);
  const state = target.state;
  const kind = !state ? 'missing' : state.isFile() ? 'file' : state.isDirectory() ? 'directory' : 'other';
  return Object.freeze({
    schemaVersion: 1,
    recordType: 'devrules-safeguard-path-status',
    reference: digestReference(target.relative),
    exists: Boolean(state),
    kind,
    nonEmpty: state?.isFile() ? state.size > 0 : state?.isDirectory() ? true : false,
    sensitive: sensitiveRelativePath(target.relative),
    symlink: false,
    withinRepository: true,
  });
}

function textCandidate(name) {
  return TEXT_FILENAMES.has(name) || TEXT_EXTENSIONS.has(path.extname(name).toLowerCase());
}

function lineMatches(text, literal, caseSensitive) {
  const needle = caseSensitive ? literal : literal.toLocaleLowerCase();
  const lines = text.split(/\r?\n/);
  const matches = [];
  for (let index = 0; index < lines.length; index += 1) {
    const value = caseSensitive ? lines[index] : lines[index].toLocaleLowerCase();
    if (value.includes(needle)) matches.push(index + 1);
  }
  return matches;
}

function sameFileState(left, right) {
  return ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs'].every(key => left[key] === right[key]);
}

async function assertSearchDirectories(directories) {
  for (const { directory, state } of directories) {
    const current = await fs.lstat(directory, { bigint: true });
    if (!current.isDirectory() || !sameFileState(state, current)) {
      throw new Error('Safeguard search directory changed during traversal');
    }
  }
}

async function readSearchFile(target, state, directories) {
  const handle = await fs.open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = await handle.stat({ bigint: true });
    const current = await fs.lstat(target, { bigint: true });
    if (!before.isFile() || !current.isFile()
      || !sameFileState(state, before) || !sameFileState(before, current)) {
      throw new Error('Safeguard search file changed before read');
    }
    await assertSearchDirectories(directories);
    // Read only the admitted size plus one byte, even if a concurrent writer grows it.
    const buffer = Buffer.alloc(Number(before.size) + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await handle.stat({ bigint: true });
    const finalPath = await fs.lstat(target, { bigint: true });
    if (BigInt(offset) !== before.size || !sameFileState(before, after)
      || !finalPath.isFile() || !sameFileState(after, finalPath)) {
      throw new Error('Safeguard search file changed during read');
    }
    await assertSearchDirectories(directories);
    return buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

export async function safeguardSafeSearch(literal, options = {}) {
  const query = String(literal || '');
  if (!query || query.length > 200 || /[\0\r\n]/.test(query)) {
    throw new Error('Safeguard safe-search requires a single-line literal of 1-200 characters');
  }
  const root = await realRepositoryRoot(options.repo);
  const roots = (options.roots?.length ? options.roots : ['.']);
  const pending = [];
  for (const entry of roots) {
    const bounded = await resolveBoundedTarget(root, entry);
    if (!bounded.state?.isDirectory()) throw new Error('Safeguard search roots must be existing directories');
    pending.push({ directory: bounded.nominal, directories: bounded.directories });
  }
  const maxFiles = Number.isSafeInteger(options.maxFiles) ? Math.max(1, Math.min(options.maxFiles, 20_000)) : 5_000;
  const maxFileBytes = Number.isSafeInteger(options.maxFileBytes) ? Math.max(1, Math.min(options.maxFileBytes, 5_000_000)) : 1_000_000;
  const maxMatches = Number.isSafeInteger(options.maxMatches) ? Math.max(1, Math.min(options.maxMatches, 1_000)) : 200;
  const matches = [];
  const counters = { visitedFiles: 0, searchedFiles: 0, skippedSensitive: 0, skippedSymlink: 0, skippedBinaryOrLarge: 0 };
  while (pending.length && counters.visitedFiles < maxFiles && matches.length < maxMatches) {
    const { directory: current, directories } = pending.pop();
    await assertSearchDirectories(directories);
    const entries = await fs.readdir(current, { withFileTypes: true });
    await assertSearchDirectories(directories);
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (counters.visitedFiles >= maxFiles || matches.length >= maxMatches) break;
      const target = path.join(current, entry.name);
      const relative = portable(path.relative(root, target));
      if (entry.isSymbolicLink()) {
        counters.skippedSymlink += 1;
        continue;
      }
      if (entry.isDirectory()) {
        if (!SKIP_DIRECTORIES.has(entry.name) && !sensitiveRelativePath(relative)) {
          const state = await fs.lstat(target, { bigint: true });
          if (!state.isDirectory()) throw new Error('Safeguard search directory changed during traversal');
          pending.push({ directory: target, directories: [...directories, { directory: target, state }] });
        }
        else if (sensitiveRelativePath(relative)) counters.skippedSensitive += 1;
        continue;
      }
      if (!entry.isFile()) continue;
      counters.visitedFiles += 1;
      if (sensitiveRelativePath(relative)) {
        counters.skippedSensitive += 1;
        continue;
      }
      if (!textCandidate(entry.name)) continue;
      const stat = await fs.lstat(target, { bigint: true });
      if (!stat.isFile()) throw new Error('Safeguard search file changed before read');
      if (stat.size > maxFileBytes) {
        counters.skippedBinaryOrLarge += 1;
        continue;
      }
      const content = await readSearchFile(target, stat, directories);
      if (content.includes(0)) {
        counters.skippedBinaryOrLarge += 1;
        continue;
      }
      counters.searchedFiles += 1;
      const lineNumbers = lineMatches(content.toString('utf8'), query, options.caseSensitive !== false);
      if (!lineNumbers.length) continue;
      matches.push({ path: relative, lineNumbers: lineNumbers.slice(0, 50) });
      if (matches.length >= maxMatches) break;
    }
    await assertSearchDirectories(directories);
  }
  return Object.freeze({
    schemaVersion: 1,
    recordType: 'devrules-safeguard-safe-search',
    status: pending.length || counters.visitedFiles >= maxFiles || matches.length >= maxMatches ? 'bounded' : 'complete',
    matchCount: matches.reduce((sum, match) => sum + match.lineNumbers.length, 0),
    filesWithMatches: matches.length,
    matches,
    counters,
    queryReturned: false,
    contentReturned: false,
  });
}
