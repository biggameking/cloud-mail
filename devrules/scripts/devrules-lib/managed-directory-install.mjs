import fs from 'node:fs/promises';
import path from 'node:path';

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function replaceManagedDirectory(action) {
  if (action?.kind !== 'replace-directory' || !Array.isArray(action.files)) {
    throw new Error('replaceManagedDirectory requires a replace-directory action');
  }
  const parent = path.dirname(action.path);
  const name = path.basename(action.path);
  await fs.mkdir(parent, { recursive: true });
  const staging = await fs.mkdtemp(path.join(parent, `.${name}.devrules-staging-`));
  const backup = path.join(parent, `.${name}.devrules-backup-${process.pid}-${Date.now()}`);
  let movedCurrent = false;
  try {
    const seen = new Set();
    for (const file of action.files) {
      const segments = typeof file.relativePath === 'string' ? file.relativePath.split('/') : [];
      if (
        segments.length === 0
        || segments.some((segment) => segment === '' || segment === '.' || segment === '..')
        || file.relativePath.includes('\\')
        || file.relativePath.includes('\0')
        || path.isAbsolute(file.relativePath)
      ) throw new Error(`Managed directory file path is unsafe: ${String(file.relativePath)}`);
      if (seen.has(file.relativePath)) throw new Error(`Managed directory file path is duplicated: ${file.relativePath}`);
      seen.add(file.relativePath);
      const target = path.resolve(staging, ...segments);
      if (!target.startsWith(`${staging}${path.sep}`)) {
        throw new Error(`Managed directory file path escapes its staging root: ${file.relativePath}`);
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, file.content, 'utf8');
    }
    if (await pathExists(action.path)) {
      const stat = await fs.lstat(action.path);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Managed directory target is unsafe: ${action.path}`);
      await fs.rename(action.path, backup);
      movedCurrent = true;
    }
    await fs.rename(staging, action.path);
    if (movedCurrent) await fs.rm(backup, { recursive: true, force: true });
  } catch (error) {
    if (movedCurrent && !(await pathExists(action.path)) && await pathExists(backup)) {
      await fs.rename(backup, action.path).catch(() => {});
    }
    throw error;
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}
