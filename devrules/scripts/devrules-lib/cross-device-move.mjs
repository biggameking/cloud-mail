import crypto from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_OPERATIONS = {
  chmod: (...args) => fs.chmod(...args),
  copyFile: (...args) => fs.copyFile(...args),
  lstat: (...args) => fs.lstat(...args),
  mkdir: (...args) => fs.mkdir(...args),
  readdir: (...args) => fs.readdir(...args),
  readlink: (...args) => fs.readlink(...args),
  rename: (...args) => fs.rename(...args),
  rm: (...args) => fs.rm(...args),
  stat: (...args) => fs.stat(...args),
  symlink: (...args) => fs.symlink(...args),
  unlink: (...args) => fs.unlink(...args),
  utimes: (...args) => fs.utimes(...args),
};

function codedError(code, message, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  return error;
}

async function pathExists(filePath, operations) {
  try {
    await operations.lstat(filePath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function copyEntryPreservingLinks(source, destination, operations, platform) {
  const sourceStat = await operations.lstat(source);
  if (sourceStat.isSymbolicLink()) {
    let linkTarget = await operations.readlink(source);
    let linkType;
    if (platform === 'win32') {
      const targetStat = await operations.stat(source);
      if (targetStat.isDirectory()) {
        linkType = 'junction';
        if (!path.isAbsolute(linkTarget)) {
          linkTarget = path.resolve(path.dirname(source), linkTarget);
        }
      } else {
        linkType = 'file';
      }
    }
    await operations.symlink(linkTarget, destination, linkType);
    return sourceStat;
  }
  if (sourceStat.isDirectory()) {
    await operations.mkdir(destination, { mode: sourceStat.mode & 0o777 });
    const children = (await operations.readdir(source)).sort();
    for (const child of children) {
      await copyEntryPreservingLinks(
        path.join(source, child),
        path.join(destination, child),
        operations,
        platform,
      );
    }
    await operations.chmod(destination, sourceStat.mode & 0o777);
    await operations.utimes(destination, sourceStat.atime, sourceStat.mtime);
    return sourceStat;
  }
  if (sourceStat.isFile()) {
    await operations.copyFile(source, destination, constants.COPYFILE_EXCL);
    await operations.chmod(destination, sourceStat.mode & 0o777);
    await operations.utimes(destination, sourceStat.atime, sourceStat.mtime);
    return sourceStat;
  }
  throw codedError('ENOTSUP', `Cross-device move does not support this file type: ${source}`);
}

async function removeEntry(entryPath, entryStat, operations) {
  if (entryStat.isDirectory() && !entryStat.isSymbolicLink()) {
    await operations.rm(entryPath, { recursive: true, force: false });
    return;
  }
  await operations.unlink(entryPath);
}

export async function movePathAcrossDevices(source, destination, options = {}) {
  const operations = { ...DEFAULT_OPERATIONS, ...(options.operations || {}) };
  const platform = options.platform || process.platform;
  const resolvedSource = path.resolve(source);
  const resolvedDestination = path.resolve(destination);
  if (resolvedSource === resolvedDestination) {
    throw codedError('EINVAL', `Move source and destination are identical: ${resolvedSource}`);
  }
  if (await pathExists(resolvedDestination, operations)) {
    throw codedError('EEXIST', `Move destination already exists: ${resolvedDestination}`);
  }
  await operations.mkdir(path.dirname(resolvedDestination), { recursive: true });
  try {
    await operations.rename(resolvedSource, resolvedDestination);
    return { method: 'rename' };
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
  }

  const temporary = path.join(
    path.dirname(resolvedDestination),
    `.devrules-move-${crypto.randomUUID()}`,
  );
  let sourceStat;
  try {
    sourceStat = await copyEntryPreservingLinks(
      resolvedSource,
      temporary,
      operations,
      platform,
    );
    await operations.rename(temporary, resolvedDestination);
    try {
      await removeEntry(resolvedSource, sourceStat, operations);
    } catch (removeError) {
      try {
        await removeEntry(resolvedDestination, sourceStat, operations);
      } catch (rollbackError) {
        throw new AggregateError(
          [removeError, rollbackError],
          `Cross-device move retained both source and destination after rollback failed: ${resolvedSource}`,
        );
      }
      throw codedError(
        removeError.code || 'EIO',
        `Cross-device move copied the path but could not remove its source; the destination copy was rolled back: ${resolvedSource}`,
        removeError,
      );
    }
    return { method: 'copy-remove' };
  } finally {
    await operations.rm(temporary, { recursive: true, force: true });
  }
}
