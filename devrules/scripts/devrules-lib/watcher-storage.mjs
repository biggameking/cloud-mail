import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { withFileLock } from './safe-files.mjs';
import { assertPrivateWatcherPath } from './watcher-private-storage.mjs';
import { defaultWatcherStateFile } from './watcher-store.mjs';
import { atTime, integer } from './watcher-contract.mjs';
import { appendEvent, checkStatePath, readStateBytes, sealRegistry, serializeState, validateRegistry, writeState } from './watcher-journal.mjs';

export const WATCHER_STORAGE_ACTIONS = Object.freeze(['backup', 'backups', 'compact', 'restore']);
const byteId = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const currentIdentity = (bytes) => bytes === null ? 'missing' : `sha256:${byteId(bytes)}`;
function backupId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) throw new Error('backup must be an exact SHA-256 ID, not a path');
  return value;
}
function validated(bytes) {
  if (bytes === null) throw new Error('watcher state file is missing; no empty backup was created');
  let value;
  try { value = JSON.parse(bytes.toString('utf8')); }
  catch { throw new Error('invalid watcher snapshot JSON; original bytes are preserved'); }
  return validateRegistry(value);
}
function noActiveWriter(registry) {
  if (registry.missions.some((mission) => mission.status === 'active' || mission.lease)) {
    throw new Error('pause all missions before compact or restore; storage maintenance does not stop executors');
  }
}
async function privateDirectory(directory, create) {
  // A sentinel makes the existing path owner inspect every directory component.
  await checkStatePath(path.join(directory, '.path-check'), { checkLeaf: false });
  if (create) await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(directory).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
  if (!stat) return false;
  if (!stat.isDirectory() || stat.isSymbolicLink() || (process.platform !== 'win32' && (stat.mode & 0o077))) {
    throw new Error('watcher history directory must be private and must not be a symlink');
  }
  await assertPrivateWatcherPath(directory);
  return true;
}
async function syncDirectory(directory) {
  if (process.platform === 'win32') return;
  const handle = await fs.open(directory, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}
export async function historyDirectory(filePath, kind, create = false) {
  const root = `${filePath}.history`;
  if (!await privateDirectory(root, create)) return null;
  const directory = path.join(root, kind);
  if (!await privateDirectory(directory, create)) return null;
  if (create) { await syncDirectory(path.dirname(root)); await syncDirectory(root); }
  return directory;
}
export async function immutable(filePath, kind, bytes) {
  const id = byteId(bytes);
  const directory = await historyDirectory(filePath, kind, true);
  const target = path.join(directory, `${id}.${kind === 'snapshots' ? 'json' : 'raw'}`);
  // Publish a complete, flushed file atomically and without replacing any existing
  // archive. If linking is unsupported the operation fails; it never falls back
  // to an overwriting rename. Source state is still intact at this point.
  const temporary = path.join(directory, `.pending-${crypto.randomUUID()}`);
  const handle = await fs.open(temporary, 'wx', 0o600);
  let published = false;
  try {
    await handle.writeFile(bytes); await handle.sync(); await handle.close();
    try { await fs.link(temporary, target); published = true; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    await fs.unlink(temporary);
    const observed = await readStateBytes(target);
    if (!observed?.equals(bytes)) throw new Error('immutable history conflicts; source state was not replaced');
    const stat = await fs.lstat(target);
    if (process.platform !== 'win32' && (stat.mode & 0o077)) throw new Error('history file is not private');
    await syncDirectory(directory);
    return { id, created: published, size: bytes.length };
  } finally {
    await handle.close().catch(() => {});
    await fs.rm(temporary, { force: true });
  }
}
export async function loadBackup(filePath, id) {
  const directory = await historyDirectory(filePath, 'snapshots');
  if (!directory) throw new Error('watcher backup does not exist');
  const target = path.join(directory, `${backupId(id)}.json`);
  await assertPrivateWatcherPath(target, { allowMissing: true });
  const bytes = await readStateBytes(target);
  if (!bytes || byteId(bytes) !== id) throw new Error('backup missing or digest mismatch');
  const registry = validated(bytes);
  return { bytes, registry };
}
export async function verifyArchiveLineage(filePath, registry) {
  const loaded = new Map();
  const queue = [...registry.missions];
  while (queue.length) {
    const mission = queue.shift();
    const ref = mission.historyArchive;
    if (!ref) continue;
    if (!loaded.has(ref.backupId)) {
      if (loaded.size >= 128) throw new Error('archive chain exceeds online review limit; preserve files for offline review');
      const archive = (await loadBackup(filePath, ref.backupId)).registry;
      loaded.set(ref.backupId, archive);
      queue.push(...archive.missions);
    }
    const previous = loaded.get(ref.backupId).missions.find((entry) => entry.id === mission.id);
    if (!previous || previous.events.length !== ref.previousEventCount
      || previous.events.at(-1)?.hash !== ref.previousEventHead) throw new Error('archived mission history does not match its reference');
  }
  return loaded;
}
async function listBackups(filePath) {
  const directory = await historyDirectory(filePath, 'snapshots');
  if (!directory) return [];
  const names = (await fs.readdir(directory)).filter((name) => /^[a-f0-9]{64}\.json$/u.test(name)).sort();
  if (names.length > 1_000) throw new Error('too many snapshots for one listing; archive inventory needs offline review');
  const snapshots = [];
  for (const name of names) {
    const id = name.slice(0, -5);
    try {
      const { bytes, registry } = await loadBackup(filePath, id);
      await verifyArchiveLineage(filePath, registry);
      snapshots.push({ id, status: 'verified', size: bytes.length, missionCount: registry.missions.length, updatedAt: registry.updatedAt });
    } catch { snapshots.push({ id, status: 'invalid' }); }
  }
  return snapshots;
}
function compacted(registry, id, now) {
  const next = structuredClone(registry);
  for (const mission of next.missions) {
    if (mission.events.length <= 2) continue;
    const lineage = { schemaVersion: 1, backupId: id,
      previousEventHead: mission.events.at(-1).hash, previousEventCount: mission.events.length };
    mission.events = []; mission.historyArchive = lineage;
    appendEvent(mission, 'history-compacted', lineage, now.toISOString());
  }
  return sealRegistry(next, now);
}
function restored(registry, id, replacedState, now) {
  const next = structuredClone(registry);
  next.recoveryBarrier = { schemaVersion: 1, status: 'quarantined', id: crypto.randomUUID(),
    backupId: id, replacedState, restoredAt: now.toISOString() };
  for (const mission of next.missions) {
    mission.controlEpoch = integer((mission.controlEpoch ?? 0) + 1, 'controlEpoch', 1, Number.MAX_SAFE_INTEGER);
    mission.fence = integer(mission.fence + 1, 'fence', 1, Number.MAX_SAFE_INTEGER);
    if (mission.status !== 'stopped') mission.status = 'paused';
    mission.lease = null;
    if (mission.acceptance) mission.restoredAcceptanceCandidate = mission.acceptance;
    mission.acceptance = null;
    for (const item of mission.workItems) {
      if (item.status === 'claimed' || item.status === 'waiting') item.status = 'uncertain';
      if (item.status === 'completed') item.status = 'verifying';
      if (item.acceptance) item.restoredAcceptanceCandidate = item.acceptance;
      item.acceptance = null;
    }
    appendEvent(mission, 'state-restored-quarantined', { backupId: id, recoveryId: next.recoveryBarrier.id }, now.toISOString());
  }
  return sealRegistry(next, now);
}

// No model, credential, scheduler, service installation or external action is
// invoked here. Restore is deliberately data recovery, NOT automatic runtime
// recovery: missing post-backup task/effect history cannot be invented.
export async function runWatcherStorageCommand(command, options = {}, services = {}) {
  if (!WATCHER_STORAGE_ACTIONS.includes(command)) throw new Error('unknown watcher storage action');
  if (options.apply !== undefined && typeof options.apply !== 'boolean') throw new Error('apply must be an explicit boolean');
  const filePath = path.resolve(options.stateFile || defaultWatcherStateFile(options.homeDir));
  if (command === 'backups') return { command, status: 'pass', applied: false, snapshots: await listBackups(filePath) };
  const execute = async () => {
    services.signal?.throwIfAborted();
    await assertPrivateWatcherPath(filePath, { allowMissing: true });
    const bytes = await readStateBytes(filePath);
    const observed = currentIdentity(bytes);
    const now = atTime(services.now?.() ?? options.now ?? Date.now());
    if (command === 'restore') {
      const id = backupId(options.backup);
      const { registry } = await loadBackup(filePath, id);
      if (registry.missions.some((mission) => Date.parse(mission.updatedAt) > now.getTime())) throw new Error('storage clock moved backwards');
      await verifyArchiveLineage(filePath, registry);
      let live;
      if (bytes !== null) { try { live = validated(bytes); } catch { /* Preserve exact corrupt bytes before any replacement. */ } }
      if (live) noActiveWriter(live);
      const next = restored(registry, id, observed, now);
      serializeState(next); // Fail before backup writes on an impossible candidate.
      const preview = { command, status: 'dry-run', applied: false, backupId: id, currentState: observed,
        requiresReview: 'Restored data remains quarantined: no resume, new mission, execution or acceptance until missing history and external effects are reconciled.' };
      if (options.apply !== true) return preview;
      if (options.expectedCurrent !== observed) throw new Error('current state differs from --expected-current; preview again before restoring');
      if (bytes !== null) await immutable(filePath, 'preserved', bytes);
      services.signal?.throwIfAborted();
      // The shared lock excludes supported writers; also catch an external edit
      // made after the preview or during archive publication.
      if (currentIdentity(await readStateBytes(filePath)) !== observed) throw new Error('state changed during recovery; original bytes preserved, no replacement');
      await writeState(filePath, next);
      return { ...preview, status: 'recovery-quarantined', applied: true, recoveryId: next.recoveryBarrier.id };
    }
    const registry = validated(bytes);
    if (registry.recoveryBarrier) throw new Error('quarantined recovery requires offline review, not another maintenance mutation');
    const id = byteId(bytes);
    if (command === 'backup') {
      if (options.apply !== true) return { command, status: 'dry-run', applied: false, backupId: id, size: bytes.length };
      const snapshot = await immutable(filePath, 'snapshots', bytes);
      return { command, status: 'backed-up', applied: true, backupId: snapshot.id, created: snapshot.created, size: snapshot.size };
    }
    noActiveWriter(registry);
    await verifyArchiveLineage(filePath, registry);
    if (registry.missions.every((mission) => mission.events.length <= 2)) return { command, status: 'not-required', applied: false };
    if (registry.missions.some((mission) => Date.parse(mission.updatedAt) > now.getTime())) throw new Error('storage clock moved backwards');
    const next = compacted(registry, id, now);
    const after = serializeState(next);
    const result = { command, status: 'dry-run', applied: false, backupId: id, beforeBytes: bytes.length, afterBytes: after.length };
    if (after.length >= bytes.length) return { ...result, status: 'not-required' };
    if (options.apply !== true) return result;
    await immutable(filePath, 'snapshots', bytes);
    services.signal?.throwIfAborted();
    if (currentIdentity(await readStateBytes(filePath)) !== observed) throw new Error('state changed during compaction; no replacement');
    await writeState(filePath, next);
    return { ...result, status: 'compacted', applied: true };
  };
  if (options.apply !== true) return execute();
  await checkStatePath(filePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  return withFileLock(`${filePath}.lock`, execute, { waitMs: 5_000, staleMs: 60_000 });
}
