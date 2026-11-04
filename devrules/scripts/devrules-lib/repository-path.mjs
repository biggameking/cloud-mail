import fs from 'node:fs/promises';
import path from 'node:path';

export async function resolveRepositoryChild(repo, requested, options = {}) {
  const root = path.resolve(repo);
  const target = path.resolve(root, requested);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${options.label ?? 'path'} must be a repository-relative child: ${requested}`);
  }
  const normalized = relative.split(path.sep).join('/');
  const stat = await fs.lstat(target).catch(() => null);
  if (stat?.isSymbolicLink()) {
    throw new Error(`${options.label ?? 'path'} cannot be a symlink: ${normalized}`);
  }
  if (options.mustExist && !stat) {
    throw new Error(`${options.label ?? 'path'} does not exist: ${normalized}`);
  }
  if (options.file && stat && !stat.isFile()) {
    throw new Error(`${options.label ?? 'path'} must be a file: ${normalized}`);
  }
  return { root, target, normalized, exists: Boolean(stat) };
}
