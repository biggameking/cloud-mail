import fs from 'node:fs/promises';
import path from 'node:path';

function positiveBytes(value, name) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be greater than zero`);
  return parsed;
}

export async function inspectTaskArtifactCapacity({
  artifactRoot,
  requiredBytes,
  reserveBytes,
  statfs = fs.statfs,
} = {}) {
  if (typeof artifactRoot !== 'string' || artifactRoot.trim() === '') throw new Error('artifact root is required');
  const exactRoot = path.resolve(artifactRoot);
  const rootStat = await fs.lstat(exactRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('artifact root must be a real directory');
  const required = positiveBytes(requiredBytes, 'requiredBytes');
  const reserve = positiveBytes(reserveBytes, 'reserveBytes');
  const stats = await statfs(exactRoot);
  const availableBytes = Number(stats.bavail) * Number(stats.bsize);
  if (!Number.isFinite(availableBytes) || availableBytes < 0) {
    throw new Error('artifact root available capacity is unavailable');
  }
  const neededBytes = required + reserve;
  return {
    command: 'artifact-preflight',
    status: availableBytes >= neededBytes ? 'pass' : 'fail',
    applied: false,
    artifactRoot: exactRoot,
    availableBytes,
    requiredBytes: required,
    reserveBytes: reserve,
    neededBytes,
    trigger: availableBytes >= neededBytes ? '' : 'preflight-failed',
    reason: availableBytes >= neededBytes
      ? 'artifact root has the declared build budget plus recovery reserve'
      : 'artifact root lacks the declared build budget plus recovery reserve; hold the new material lane and run a triggered read-only audit',
  };
}

export const taskArtifactPreflight = inspectTaskArtifactCapacity;
