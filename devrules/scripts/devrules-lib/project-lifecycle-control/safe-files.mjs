import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export function normalizeRelative(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
}

export async function resolveRepositoryPath(repo, requested, options = {}) {
  const requestedRoot = path.resolve(repo);
  const rootStat = await fs.lstat(requestedRoot).catch(() => null);
  if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error(`repository root must be a regular non-symlink directory: ${requestedRoot}`);
  }
  const root = await fs.realpath(requestedRoot);
  const normalized = normalizeRelative(requested);
  if (!normalized || path.isAbsolute(normalized) || normalized.split('/').includes('..')) {
    throw new Error(`${options.label || 'path'} must be a repository-relative child: ${requested}`);
  }
  const target = path.resolve(root, ...normalized.split('/'));
  if (!inside(root, target)) throw new Error(`${options.label || 'path'} escapes repository: ${requested}`);

  const rootReal = root;
  let current = root;
  for (const segment of path.relative(root, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const stat = await fs.lstat(current).catch(() => null);
    if (!stat) break;
    if (stat.isSymbolicLink()) {
      throw new Error(`${options.label || 'path'} must not traverse a symlink: ${normalizeRelative(path.relative(root, current))}`);
    }
    if (current !== target && !stat.isDirectory()) {
      throw new Error(`${options.label || 'path'} has a non-directory ancestor`);
    }
  }

  const stat = await fs.lstat(target).catch(() => null);
  if (options.mustExist && !stat) throw new Error(`${options.label || 'path'} does not exist: ${normalized}`);
  if (stat?.isSymbolicLink()) throw new Error(`${options.label || 'path'} cannot be a symlink: ${normalized}`);
  if (options.file && stat && !stat.isFile()) throw new Error(`${options.label || 'path'} must be a file: ${normalized}`);
  if (stat) {
    const real = await fs.realpath(target);
    if (!inside(rootReal, real)) throw new Error(`${options.label || 'path'} resolves outside repository: ${normalized}`);
  }
  return { root, rootReal, target, normalized, exists: Boolean(stat) };
}

export async function ensureDirectory(target) {
  const existing = await fs.lstat(target).catch((error) => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) {
    throw new Error(`directory must be a regular non-symlink directory: ${target}`);
  }
  await fs.mkdir(target, { recursive: true });
}

export async function atomicWrite(target, bytes) {
  await ensureDirectory(path.dirname(target));
  const temporary = `${target}.tmp-${process.pid}-${randomUUID()}`;
  await fs.writeFile(temporary, bytes, { flag: 'wx' });
  await fs.rename(temporary, target);
}

export async function readJson(target, fallback = null) {
  try {
    const stat = await fs.lstat(target);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`JSON state must be a regular non-symlink file: ${target}`);
    if (stat.size < 2 || stat.size > 8 * 1024 * 1024) throw new Error(`JSON state exceeds the supported size boundary: ${target}`);
    return JSON.parse(await fs.readFile(target, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== null) return fallback;
    throw error;
  }
}

export async function withDirectoryLock(lockPath, callback) {
  await ensureDirectory(path.dirname(lockPath));
  try {
    await fs.mkdir(lockPath);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`project lifecycle state is locked: ${lockPath}`);
    throw error;
  }
  try {
    return await callback();
  } finally {
    await fs.rm(lockPath, { recursive: true, force: true });
  }
}
