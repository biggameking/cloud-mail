import fs from 'node:fs/promises';

import {
  PRESENCE_TTL_MS,
  classifyPresence,
  pidAlive,
  presenceFilePath,
  validPresenceRecord,
} from './contract.mjs';

export { classifyPresence, sessionKey } from './contract.mjs';

export async function readPresenceRecord(paths, sessionFile) {
  try {
    const raw = JSON.parse(await fs.readFile(presenceFilePath(paths, sessionFile), 'utf8'));
    return validPresenceRecord(raw) ? raw : null;
  } catch {
    return null;
  }
}

export async function presenceState(paths, sessionFile, { now = new Date(), ttlMs = PRESENCE_TTL_MS, pidProbe } = {}) {
  const record = await readPresenceRecord(paths, sessionFile);
  if (!record) return { state: 'none', record: null };
  if (record.state === 'closed') return { state: 'closed', record };
  // Owner liveness is the pid, not the heartbeat age: a suspended or stopped
  // Pi keeps its heartbeat frozen while still owning the session file.
  return { state: pidAlive(record.pid, pidProbe) ? 'live' : 'stale', record };
}

// Presence records are small; stale entries older than a week are pruned by the
// tick so deleted sessions cannot accumulate heartbeat files forever.
export async function prunePresence(paths, { now = new Date(), maxAgeMs = 7 * 24 * 3600_000 } = {}) {
  let names = [];
  try {
    names = await fs.readdir(paths.presenceDir);
  } catch (error) {
    if (error?.code === 'ENOENT') return 0;
    throw error;
  }
  let removed = 0;
  for (const name of names) {
    if (!/^[a-f0-9]{24}\.json$/.test(name)) continue;
    const filePath = `${paths.presenceDir}/${name}`;
    try {
      const raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
      const age = new Date(now).getTime() - Date.parse(raw?.heartbeatAt || '');
      if (Number.isFinite(age) && age > maxAgeMs && !pidAlive(raw?.pid)) {
        await fs.unlink(filePath);
        removed += 1;
      }
    } catch {
      // Unreadable or foreign files are left alone; the supervisor never
      // repairs another owner's bytes.
    }
  }
  return removed;
}
