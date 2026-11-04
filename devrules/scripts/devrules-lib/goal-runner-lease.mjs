import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from './safe-files.mjs';

export function defaultGoalRunnerLeasePath(sessionFile, homeDir = os.homedir()) {
  const id = crypto.createHash('sha256').update(path.resolve(sessionFile)).digest('hex').slice(0, 24);
  return path.join(homeDir, '.config', 'devrules', 'pi-goal-runner', `${id}.lease.json`);
}

async function readLease(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('runner lease must be a regular file');
    const value = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (
      value?.schemaVersion !== 1
      || typeof value.token !== 'string'
      || value.token === ''
      || !Number.isSafeInteger(value.pid)
      || value.pid <= 0
      || typeof value.sessionFile !== 'string'
      || !path.isAbsolute(value.sessionFile)
      || typeof value.goalId !== 'string'
      || value.goalId === ''
      || !Number.isFinite(Date.parse(value.acquiredAt))
      || !Number.isFinite(Date.parse(value.heartbeatAt))
    ) {
      throw new Error('runner lease schema is invalid');
    }
    return value;
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

function defaultPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

async function createExclusiveLease(filePath, lease) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const handle = await fs.open(filePath, 'wx', 0o600);
  try {
    await handle.writeFile(`${JSON.stringify(lease, null, 2)}\n`);
  } finally {
    await handle.close();
  }
}

export async function acquireGoalRunnerLease(options = {}) {
  if (!options.sessionFile) throw new Error('sessionFile is required for a Pi Goal runner lease');
  const sessionFile = await fs.realpath(path.resolve(options.sessionFile));
  const goalId = options.goalId;
  const leasePath = options.leasePath || defaultGoalRunnerLeasePath(sessionFile);
  const pid = options.pid ?? process.pid;
  const pidAlive = options.pidAlive || defaultPidAlive;
  const now = options.now || new Date();
  if (typeof goalId !== 'string' || goalId.trim() === '') throw new Error('goalId is required for a Pi Goal runner lease');
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('runner lease pid must be a positive safe integer');
  if (!Number.isFinite(now.getTime())) throw new Error('runner lease timestamp must be valid');
  const token = crypto.randomUUID();
  const lease = {
    schemaVersion: 1,
    token,
    pid,
    sessionFile: path.resolve(sessionFile),
    goalId,
    acquiredAt: now.toISOString(),
    heartbeatAt: now.toISOString(),
  };
  try {
    await createExclusiveLease(leasePath, lease);
    return { leasePath, lease, recovered: false };
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
  return withFileLock(`${leasePath}.reconcile.lock`, async () => {
    const current = await readLease(leasePath);
    if (current && current.sessionFile !== sessionFile) {
      throw new Error(`Pi Goal runner lease path belongs to another session: ${current.sessionFile}`);
    }
    if (current && pidAlive(current.pid)) {
      throw new Error(`Pi Goal session already has an active runner lease (pid ${current.pid})`);
    }
    if (current) await fs.rm(leasePath, { force: true });
    await createExclusiveLease(leasePath, lease);
    return { leasePath, lease, recovered: Boolean(current) };
  });
}

export async function renewGoalRunnerLease(handle, now = new Date()) {
  const current = await readLease(handle.leasePath);
  if (!current || current.token !== handle.lease.token) throw new Error('Pi Goal runner no longer owns its lease');
  const lease = { ...current, heartbeatAt: now.toISOString() };
  await atomicWriteFile(handle.leasePath, `${JSON.stringify(lease, null, 2)}\n`, { mode: 0o600 });
  handle.lease = lease;
  return handle;
}

export async function releaseGoalRunnerLease(handle) {
  const current = await readLease(handle.leasePath);
  if (!current) return false;
  if (current.token !== handle.lease.token) throw new Error('refusing to release a Pi Goal runner lease owned by another process');
  await fs.rm(handle.leasePath, { force: true });
  return true;
}

export async function inspectGoalRunnerLease(options = {}) {
  if (!options.sessionFile) throw new Error('sessionFile is required to inspect a Pi Goal runner lease');
  const sessionFile = await fs.realpath(path.resolve(options.sessionFile));
  const leasePath = options.leasePath || defaultGoalRunnerLeasePath(sessionFile);
  const pidAlive = options.pidAlive || defaultPidAlive;
  const lease = await readLease(leasePath);
  return { leasePath, lease, active: Boolean(lease && lease.sessionFile === sessionFile && pidAlive(lease.pid)) };
}
