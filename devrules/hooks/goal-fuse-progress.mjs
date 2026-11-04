import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { isGoalProductPath } from './goal-product-delta.mjs';

const MEDIA = /\.(png|jpe?g|gif|webp|svg|ico|heic|mp4|mov|webm|m4v|avi)$/iu;
const PRIVATE = /(^|\/)(?:\.env(?:\.|$)|[^/]*(?:credential|secret|token|settings)\.local\.|id_rsa|id_ed25519)/iu;

function glob(pattern, value) {
  const text = pattern.replace(/\\/gu, '/');
  if (text.startsWith('/') || text.split('/').includes('..')) throw new Error('goalFuse patterns must be repository-relative');
  let regex = '^';
  for (let index = 0; index < text.length; index++) {
    if (text.slice(index, index + 3) === '**/') { regex += '(?:.*/)?'; index += 2; }
    else if (text.slice(index, index + 2) === '**') { regex += '.*'; index++; }
    else if (text[index] === '*') regex += '[^/]*';
    else if (text[index] === '?') regex += '[^/]';
    else regex += text[index].replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  }
  return new RegExp(`${regex}$`, 'u').test(value);
}

export function isGoalFuseProductPath(value, progressPaths = {}) {
  const normalized = String(value).replace(/\\/gu, '/');
  if (PRIVATE.test(normalized) || normalized.startsWith('/') || normalized.split('/').includes('..')) return false;
  const include = progressPaths.include || [];
  const exclude = progressPaths.exclude || [];
  if (![include, exclude].every((list) => Array.isArray(list) && list.every((pattern) => typeof pattern === 'string'))) throw new Error('invalid goalFuse progressPaths');
  // Explicit includes permit projects to count shipped media, but private
  // filenames are never eligible, even with a broad include.
  const included = include.length ? include.some((pattern) => glob(pattern, normalized))
    : isGoalProductPath(normalized) && !MEDIA.test(normalized);
  return included && !exclude.some((pattern) => glob(pattern, normalized));
}

// Drain Git records as they arrive. Repository size must not impose an
// aggregate stdout ceiling; only an invalid individual record is rejected.
async function* records(root, args, separator = '\0') {
  const child = spawn('git', ['-C', root, ...args], { timeout: 5000, stdio: ['ignore','pipe','ignore'] });
  const terminal = new Promise((resolve) => {
    child.once('error', (error) => resolve({ error }));
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  const decoder = new StringDecoder('utf8');
  let pending = '';
  try {
    for await (const chunk of child.stdout) {
      pending += decoder.write(chunk);
      let end;
      while ((end = pending.indexOf(separator)) !== -1) {
        yield pending.slice(0, end);
        pending = pending.slice(end + separator.length);
      }
      if (pending.length > 65536) throw new Error('invalid oversized Git record');
    }
    pending += decoder.end();
    const result = await terminal;
    if (result.error) throw result.error;
    if (result.code !== 0) {
      const error = new Error('Git product observation failed');
      error.code = result.code; error.killed = Boolean(result.signal); throw error;
    }
    if (pending) yield pending;
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await terminal;
  }
}

// Canonical effective file map: staged, unstaged and committed copies of the
// same bytes have the same identity. Deleted/untracked files and modes count.
// Read only eligible product files; never follow a working-tree symlink.
export async function goalFuseProductDigest(root, progressPaths = {}) {
  const includes = progressPaths.include || [];
  const excludes = progressPaths.exclude || [];
  if (![includes,excludes].every((list) => Array.isArray(list) && list.every((value) => typeof value === 'string'))) {
    throw new Error('invalid goalFuse progressPaths');
  }
  for (const pattern of [...includes,...excludes]) glob(pattern,'');
  // Query only the enclosing literal scopes of configured product paths.
  // This is a superset: the existing matcher still owns exact eligibility.
  const scopes = includes.map((pattern) => {
    const parts = pattern.replace(/\\/gu,'/').split('/').filter(Boolean);
    const wildcard = parts.findIndex((part) => /[*?]/u.test(part));
    return (wildcard < 0 ? parts : parts.slice(0,wildcard)).join('/');
  });
  const pathspec = scopes.length && scopes.every(Boolean)
    ? ['--',...new Set(scopes.map((scope) => `:(top,literal)${scope}`))] : [];
  let format = '';
  for await (const value of records(root, ['rev-parse', '--show-object-format'], '\n')) format = value;
  if (!['sha1', 'sha256'].includes(format)) throw new Error('unsupported Git object format');
  const entries = new Map();
  for await (const entry of records(root, ['ls-files', '-s', '-z',...pathspec])) {
    const tab = entry.indexOf('\t');
    const meta = entry.slice(0, tab), name = entry.slice(tab + 1);
    if (!isGoalFuseProductPath(name, progressPaths)) continue;
    const [mode, blob, stage] = meta.split(' ');
    if (stage !== '0') throw new Error('unmerged product entry');
    entries.set(name, `${mode}:${blob}`);
  }
  const changed = new Set();
  let renameSource = false;
  for await (const field of records(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all',...pathspec])) {
    const name = renameSource ? field : field.slice(3);
    if (isGoalFuseProductPath(name, progressPaths)) changed.add(name);
    renameSource = !renameSource && /[RC]/u.test(field.slice(0, 2));
  }
  for (const name of changed) {
    if (!isGoalFuseProductPath(name, progressPaths)) continue;
    const file = path.join(root, name);
    let info;
    try { info = await fs.lstat(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!info) { entries.delete(name); continue; }
    if (!info.isFile() && !info.isSymbolicLink()) throw new Error('unsupported product file kind');
    const content = crypto.createHash(format);
    if (info.isSymbolicLink()) {
      const bytes = Buffer.from(await fs.readlink(file));
      content.update(`blob ${bytes.length}\0`).update(bytes);
    } else {
      content.update(`blob ${info.size}\0`);
      for await (const bytes of createReadStream(file)) content.update(bytes);
    }
    const blob = content.digest('hex');
    const mode = info.isSymbolicLink() ? '120000' : (info.mode & 0o111) ? '100755' : '100644';
    entries.set(name, `${mode}:${blob}`);
  }
  return crypto.createHash('sha256').update(JSON.stringify([...entries].sort(([a], [b]) => a.localeCompare(b)))).digest('hex');
}
