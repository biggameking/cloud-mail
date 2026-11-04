import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

async function renameWithWindowsRetry(temporaryPath, filePath) {
  const attempts = process.platform === 'win32' ? 5 : 1;
  for (let attempt = 1; ; attempt += 1) {
    try {
      await fs.rename(temporaryPath, filePath);
      return;
    } catch (error) {
      // Windows rejects a replace while another handle still has the previous
      // file open (POSIX allows it). Retry covers transient scanner or reader
      // overlap; POSIX keeps a single attempt and rethrows immediately.
      if (process.platform !== 'win32' || error?.code !== 'EPERM' || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 20));
    }
  }
}

export async function atomicWriteFile(filePath, content, options = {}) {
  const directory = path.dirname(filePath);
  await fs.mkdir(directory, { recursive: true });

  const existingMode = await fs.stat(filePath).then((stat) => stat.mode & 0o777).catch(() => null);
  const mode = options.mode ?? existingMode ?? 0o644;
  const temporaryPath = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`,
  );

  try {
    await fs.writeFile(temporaryPath, content, { mode });
    await fs.chmod(temporaryPath, mode).catch(() => {});
    // A failed replacement must leave the old target available to callers and
    // transaction recovery. Deleting it before a retry breaks that guarantee.
    await renameWithWindowsRetry(temporaryPath, filePath);
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}

function processIsAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== 'ESRCH';
  }
}

async function reclaimStaleLock(lockPath, staleMs) {
  if (!Number.isFinite(staleMs) || staleMs <= 0) return false;
  const observed = await fs.lstat(lockPath).catch(() => null);
  if (!observed?.isFile() || observed.isSymbolicLink() || observed.size > 4_096) return false;
  const lease = await fs.readFile(lockPath, 'utf8').then(JSON.parse).catch(() => null);
  const createdAt = Date.parse(lease?.createdAt || '');
  if (lease?.schemaVersion !== 2
    || lease?.hostname !== os.hostname()
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(String(lease?.token || ''))
    || !Number.isFinite(createdAt) || Date.now() - createdAt < staleMs
    || processIsAlive(Number(lease?.pid))) return false;

  const quarantinePath = `${lockPath}.stale.${process.pid}.${crypto.randomUUID()}`;
  try {
    await fs.rename(lockPath, quarantinePath);
  } catch (error) {
    if (error?.code === 'ENOENT') return true;
    throw error;
  }
  const moved = await fs.lstat(quarantinePath);
  const movedLease = await fs.readFile(quarantinePath, 'utf8').then(JSON.parse).catch(() => null);
  const leaseMatches = movedLease?.schemaVersion === lease.schemaVersion
    && movedLease?.token === lease.token
    && Number(movedLease?.pid) === Number(lease.pid)
    && movedLease?.createdAt === lease.createdAt;
  if (moved.dev !== observed.dev || moved.ino !== observed.ino || !leaseMatches) {
    await fs.rename(quarantinePath, lockPath).catch(() => {});
    throw new Error(`devrules lock changed during stale recovery: ${lockPath}`);
  }
  await fs.rm(quarantinePath, { force: true });
  return true;
}

async function openExclusiveLock(lockPath, waitMs, retryDelayMs, staleMs) {
  const deadline = Date.now() + waitMs;
  while (true) {
    try {
      return await fs.open(lockPath, 'wx', 0o600);
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      if (await reclaimStaleLock(lockPath, staleMs)) continue;
      if (Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
}

export async function withFileLock(lockPath, callback, {
  waitMs = 0,
  retryDelayMs = 10,
  staleMs = 0,
} = {}) {
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  const token = crypto.randomUUID();
  let handle;
  try {
    handle = await openExclusiveLock(
      lockPath,
      Math.max(0, Number(waitMs) || 0),
      Math.max(1, Number(retryDelayMs) || 10),
      Math.max(0, Number(staleMs) || 0),
    );
  } catch (error) {
    if (error?.code === 'EEXIST') {
      const busy = new Error(`another devrules operation holds lock: ${lockPath}`);
      busy.code = 'ELOCKED';
      throw busy;
    }
    throw error;
  }
  let initialized = false;
  let ownedStat = null;
  try {
    ownedStat = await handle.stat();
    await handle.writeFile(`${JSON.stringify({
      schemaVersion: 2,
      hostname: os.hostname(),
      token,
      pid: process.pid,
      createdAt: new Date().toISOString(),
    }, null, 2)}\n`);
    initialized = true;
    return await callback();
  } finally {
    await handle?.close().catch(() => {});
    const currentStat = await fs.lstat(lockPath).catch(() => null);
    const currentToken = await fs.readFile(lockPath, 'utf8').then((content) => JSON.parse(content).token).catch(() => '');
    const ownsInode = ownedStat && currentStat && currentStat.dev === ownedStat.dev && currentStat.ino === ownedStat.ino;
    if (ownsInode && (!initialized || currentToken === token)) {
      await fs.rm(lockPath, { force: true }).catch(() => {});
    }
  }
}
