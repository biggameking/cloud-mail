import fs from 'node:fs/promises';

export async function readSchedulerLastRun(filePath, {
  maxBytes = 262144,
  successfulStatuses = ['pass', 'reconciled'],
} = {}) {
  const successful = new Set(successfulStatuses.map((status) => String(status)));
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const handle = await fs.open(filePath, 'r');
    try {
      const start = Math.max(0, stat.size - maxBytes);
      const buffer = Buffer.alloc(stat.size - start);
      await handle.read(buffer, 0, buffer.length, start);
      const lines = buffer.toString('utf8').split('\n');
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        if (!lines[index].trimStart().startsWith('{')) continue;
        try {
          const value = JSON.parse(lines.slice(index).join('\n'));
          return {
            status: successful.has(String(value.status)) ? 'pass' : 'fail',
            observedAt: value.checkedAt || value.observedAt || new Date(stat.mtimeMs).toISOString(),
          };
        } catch {
          // Continue to an earlier complete document in a truncated tail.
        }
      }
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
  return null;
}

export function aggregateSchedulerHealth({
  configuration = {},
  lastRun = null,
  now = Date.now(),
  freshnessMs = 15 * 60 * 1000,
} = {}) {
  const configurationHealthy = configuration.healthy === true;
  const observedAt = Date.parse(String(lastRun?.observedAt || ''));
  const fresh = Number.isFinite(observedAt) && Math.max(0, Number(now) - observedAt) <= freshnessMs;
  const runStatus = !lastRun
    ? 'unknown'
    : lastRun.status === 'pass'
      ? 'pass'
      : lastRun.status === 'fail'
        ? 'fail'
        : 'unknown';
  let status = 'pass';
  if (!configurationHealthy) status = 'fail';
  else if (runStatus === 'fail' && fresh) status = 'degraded';
  else if (runStatus !== 'pass' || !fresh) status = 'degraded';
  return {
    schemaVersion: 1,
    status,
    configuration: {
      healthy: configurationHealthy,
      installed: configuration.installed === true,
      registered: configuration.registered === true,
      current: configuration.current === true,
    },
    operation: {
      status: runStatus,
      observedAt: Number.isFinite(observedAt) ? new Date(observedAt).toISOString() : '',
      fresh,
    },
  };
}
