import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_SUCCESS_MAX_AGE_MS = 36 * 60 * 60 * 1000;

export function defaultArtifactAuditRoots(platform, temporaryRoot = os.tmpdir()) {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const roots = [pathApi.resolve(temporaryRoot)];
  if (platform === 'darwin') roots.push('/private/tmp');
  if (platform === 'linux') roots.push('/tmp', '/var/tmp');
  return [...new Set(roots)];
}

export async function executionFreshness(spec, options = {}) {
  const nowMs = Number(options.nowMs ?? Date.now());
  const maxAgeMs = Number(options.successMaxAgeMs ?? DEFAULT_SUCCESS_MAX_AGE_MS);
  try {
    const stat = await fs.lstat(spec.successPath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { executionFresh: false, lastSuccessAt: '', freshnessSource: 'invalid-success-marker' };
    }
    const ageMs = Math.max(0, nowMs - stat.mtimeMs);
    return {
      executionFresh: ageMs <= maxAgeMs,
      lastSuccessAt: stat.mtime.toISOString(),
      freshnessSource: ageMs <= maxAgeMs ? 'success-marker' : 'stale-success-marker',
    };
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      return { executionFresh: false, lastSuccessAt: '', freshnessSource: 'unreadable-success-marker' };
    }
  }
  try {
    const wrapperStat = await fs.lstat(spec.wrapper);
    const ageMs = Math.max(0, nowMs - wrapperStat.mtimeMs);
    return {
      executionFresh: ageMs <= maxAgeMs,
      lastSuccessAt: '',
      freshnessSource: ageMs <= maxAgeMs ? 'installation-grace' : 'missing-success-marker',
    };
  } catch {
    return { executionFresh: false, lastSuccessAt: '', freshnessSource: 'missing-success-marker' };
  }
}
