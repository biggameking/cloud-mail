import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
export const encode = (value) => `${JSON.stringify(value, null, 2)}\n`;
export const sameFile = (a, b) => a?.dev === b?.dev && a?.ino === b?.ino;

export function rejectParentTraversal(value) {
  if (typeof value !== 'string' || /(?:^|[/\\])\.\.(?:[/\\]|$)/u.test(value)) {
    throw new Error('parent-traversal-rejected');
  }
}

// Reject lexical traversal before normalization can erase a link component.
// Callers using platform aliases must supply the already reviewed real path.
export async function checkedPath(value, { missing = false, kind = 'directory' } = {}) {
  if (typeof value !== 'string' || !value || value.length > 4096
    || /[\x00-\x1f]/u.test(value) || !path.isAbsolute(value)) throw new Error('absolute-path-required');
  rejectParentTraversal(value);
  const resolved = path.resolve(value);
  const root = path.parse(resolved).root;
  let current = root;
  let absent = false;
  for (const part of resolved.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (absent) continue;
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) throw new Error('symlink-path-rejected');
      if (current !== resolved && !stat.isDirectory()) throw new Error('parent-is-not-directory');
      if (current === resolved && !(kind === 'file' ? stat.isFile() : stat.isDirectory())) {
        throw new Error('unexpected-path-type');
      }
    } catch (error) {
      if (error.code !== 'ENOENT' || !missing) throw error;
      absent = true;
    }
  }
  return resolved;
}

export async function readBounded(file, limit = 128 * 1024) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1024 * 1024) throw new Error('invalid-read-limit');
  await checkedPath(file, { kind: 'file' });
  const before = await fs.lstat(file);
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || !sameFile(before, opened)) throw new Error('file-identity-changed');
    if (opened.size > limit) throw new Error('file-over-budget');
    const bytes = Buffer.alloc(limit + 1);
    let used = 0;
    while (used < bytes.length) {
      const result = await handle.read(bytes, used, bytes.length - used, null);
      if (!result.bytesRead) break;
      used += result.bytesRead;
    }
    if (used > limit) throw new Error('file-over-budget');
    const after = await handle.stat();
    await checkedPath(file, { kind: 'file' });
    if (!sameFile(opened, await fs.lstat(file)) || opened.size !== after.size
      || opened.mtimeMs !== after.mtimeMs || opened.ctimeMs !== after.ctimeMs) {
      throw new Error('file-identity-changed');
    }
    return bytes.subarray(0, used);
  } finally { await handle.close(); }
}

export function exactKeys(value, expected) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join('\0') !== [...expected].sort().join('\0')) {
    throw new Error('invalid-contract-keys');
  }
}
