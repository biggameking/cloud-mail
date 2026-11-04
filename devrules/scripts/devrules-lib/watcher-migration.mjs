import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { digest, integer, optionalText, safeId, stringList, text } from './watcher-contract.mjs';
import { appendEvent, checkStatePath, emptyRegistry, isLegacyRegistry, sealRegistry, validateRegistry, writeState } from './watcher-journal.mjs';

function migrateMission(old, sourceDigest, now) {
  const at = now.toISOString();
  const mission = {
    id: safeId(old.id, 'legacy mission'), name: optionalText(old.name, 'name', 200) || old.id,
    objective: text(old.objective, 'objective', 4_000), objectiveDigest: digest(old.objective),
    criteria: stringList(old.criteria, 'criteria'), contractRevision: 1,
    goalRef: optionalText(old.goalRef, 'goalRef', 300),
    status: ['draft', 'stopped'].includes(old.status) ? old.status : 'paused',
    acceptance: null, planNoProgress: 0, createdAt: old.createdAt, updatedAt: at,
    nextItemSequence: integer(old.nextItemSequence, 'legacy nextItemSequence', 1, Number.MAX_SAFE_INTEGER),
    fence: integer(old.fence, 'legacy fence', 0, Number.MAX_SAFE_INTEGER), lease: null,
    legacy: { status: old.status, sourceDigest, eventDigest: digest(old.events), requiresRevalidation: true },
    events: [], workItems: old.workItems.map((entry) => {
      if (!['queued', 'claimed', 'waiting', 'completed', 'blocked'].includes(entry.status)) throw new Error('invalid legacy item state');
      const id = safeId(entry.id, 'legacy item');
      const attempts = integer(entry.attempts, 'legacy attempts', 0, Number.MAX_SAFE_INTEGER);
      const workKey = digest({ missionId: old.id, itemId: id, sourceDigest });
      const contextId = `legacy-${workKey.slice(7)}`;
      return { id, title: text(entry.title, 'title', 500), criterionIds: [], workKey,
        status: entry.status === 'completed' ? 'verifying' : ['claimed', 'waiting'].includes(entry.status) ? 'uncertain' : entry.status,
        priority: integer(entry.priority, 'legacy priority', 0, 100), dependsOn: stringList(entry.dependsOn, 'dependsOn', { ids: true }),
        attempts, maxAttempts: integer(entry.maxAttempts, 'legacy maxAttempts', 1, 20), noProgress: Math.min(attempts, 3), reviews: 0,
        createdAt: entry.createdAt, updatedAt: at,
        notBefore: entry.status === 'waiting' ? entry.waitUntil || entry.notBefore || '' : entry.notBefore || '',
        waitUntil: entry.waitUntil || '',
        lastError: optionalText(entry.lastError, 'lastError'), evidence: '', acceptance: null, reconciliation: null,
        lastAttempt: attempts > 0 || ['claimed', 'waiting'].includes(entry.status) ? { contextId, executionContextId: contextId,
          owner: 'legacy-unknown', fence: old.lease?.itemId === id ? old.lease.fence : old.fence,
          mode: 'execute', startedAt: entry.updatedAt || old.updatedAt, workKey } : null,
        legacy: { status: entry.status, evidenceCandidate: entry.evidence || '', sourceDigest } };
    }),
  };
  appendEvent(mission, 'legacy-migrated-unverified', { sourceDigest }, at);
  return mission;
}

export async function migrateWatcherRegistry(filePath, registry, options, now) {
  if (registry.schemaVersion === 2) return { command: 'migrate', status: 'not-required', applied: false, filePath };
  if (!isLegacyRegistry(registry)) throw new Error('legacy watcher state is invalid; preserve it for manual recovery');
  const bytes = await fs.readFile(filePath);
  if (digest(JSON.parse(bytes.toString('utf8'))) !== digest(registry)) throw new Error('legacy state changed during migration');
  const sourceDigest = `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
  const backupPath = `${filePath}.v1.${sourceDigest.slice(7)}.bak`;
  const next = emptyRegistry();
  next.missions = registry.missions.map((old) => migrateMission(old, sourceDigest, now));
  sealRegistry(next, now); validateRegistry(next);
  if (options.apply !== true) return { command: 'migrate', status: 'dry-run', applied: false,
    filePath, backupPath, sourceDigest, missions: next.missions.map(({ id, status }) => ({ id, status })) };
  await checkStatePath(backupPath);
  let handle;
  try { handle = await fs.open(backupPath, 'wx', 0o600); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!(await fs.readFile(backupPath)).equals(bytes)) throw new Error('migration backup conflicts; nothing overwritten');
  }
  if (handle) { try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); } }
  await writeState(filePath, next);
  return { command: 'migrate', status: 'migrated', applied: true, filePath, backupPath, sourceDigest,
    requiresRevalidation: true, reason: 'Legacy results remain historical; bind criteria and reverify. Outstanding effects require reconciliation.' };
}
