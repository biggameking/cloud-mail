import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { GENERATED_OR_HEAVY_PREFIXES } from './constants.mjs';
import { sha256, stableFingerprint } from './format.mjs';
import { normalizeRelative } from './safe-files.mjs';

const MAX_FILES = 50_000;
const MAX_HASH_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_HASH_BYTES = 512 * 1024 * 1024;

export function git(repo, args, options = {}) {
  const result = spawnSync('git', ['-C', repo, ...args], {
    encoding: options.binary ? null : 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0 && options.required) {
    throw new Error(`git ${args.join(' ')} failed: ${String(result.stderr || '').trim()}`);
  }
  const stdout = options.binary ? result.stdout : String(result.stdout || '');
  const stderr = options.binary ? result.stderr : String(result.stderr || '');
  return {
    ok: result.status === 0,
    stdout: options.binary || options.trim === false ? stdout : stdout.trim(),
    stderr: options.binary || options.trim === false ? stderr : stderr.trim(),
  };
}

export function parseStatusZ(value) {
  const tokens = String(value || '').split('\0');
  const entries = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    if (token.length < 4 || token[2] !== ' ') {
      entries.push({ code: '??', paths: [normalizeRelative(token.replace(/^.../, ''))].filter(Boolean) });
      continue;
    }
    const code = token.slice(0, 2);
    const paths = [normalizeRelative(token.slice(3))];
    if (/[RC]/.test(code)) {
      index += 1;
      if (tokens[index]) paths.push(normalizeRelative(tokens[index]));
    }
    entries.push({ code, paths: paths.filter(Boolean) });
  }
  return entries;
}

function excluded(relativePath) {
  const normalized = normalizeRelative(relativePath);
  return GENERATED_OR_HEAVY_PREFIXES.some((prefix) => (
    normalized === prefix.replace(/\/$/, '') || normalized.startsWith(prefix)
  ));
}

async function fallbackFiles(root) {
  const files = [];
  let truncated = false;
  const stack = [''];
  while (stack.length > 0 && !truncated) {
    const relativeDirectory = stack.pop();
    const absoluteDirectory = path.join(root, relativeDirectory);
    let entries;
    try {
      entries = await fs.readdir(absoluteDirectory, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of entries) {
      const relative = normalizeRelative(path.join(relativeDirectory, entry.name));
      if (!relative || excluded(`${relative}${entry.isDirectory() ? '/' : ''}`)) continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) stack.push(relative);
      else if (entry.isFile()) files.push(relative);
      if (files.length >= MAX_FILES) {
        truncated = true;
        break;
      }
    }
  }
  return { files: files.sort(), truncated, source: 'filesystem' };
}

export async function repositoryFiles(root, gitAvailable) {
  if (gitAvailable) {
    const result = git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { trim: false });
    if (result.ok) {
      const all = result.stdout.split('\0').map(normalizeRelative).filter(Boolean).filter((item) => !excluded(item));
      const unique = [...new Set(all)].sort();
      return {
        files: unique.slice(0, MAX_FILES),
        truncated: unique.length > MAX_FILES,
        source: 'git-index-and-untracked',
      };
    }
  }
  return fallbackFiles(root);
}

export async function hashDirtyBoundary(root, statusEntries) {
  const records = [];
  let bytesHashed = 0;
  let complete = true;
  const paths = [...new Set(statusEntries.flatMap((entry) => entry.paths))].sort();
  for (const relative of paths) {
    if (!relative || excluded(relative)) continue;
    const absolute = path.join(root, ...relative.split('/'));
    const stat = await fs.lstat(absolute).catch(() => null);
    if (!stat) {
      records.push({ path: relative, state: 'missing' });
      continue;
    }
    if (stat.isSymbolicLink()) {
      records.push({ path: relative, state: 'symlink-rejected' });
      complete = false;
      continue;
    }
    if (!stat.isFile()) {
      records.push({ path: relative, state: 'non-file' });
      complete = false;
      continue;
    }
    if (stat.size > MAX_HASH_FILE_BYTES || bytesHashed + stat.size > MAX_TOTAL_HASH_BYTES) {
      records.push({ path: relative, state: 'unhashed-limit', size: stat.size });
      complete = false;
      continue;
    }
    const body = await fs.readFile(absolute);
    bytesHashed += body.length;
    records.push({ path: relative, state: 'hashed', size: body.length, sha256: sha256(body) });
  }
  return { records, bytesHashed, complete, fingerprint: stableFingerprint(records) };
}
