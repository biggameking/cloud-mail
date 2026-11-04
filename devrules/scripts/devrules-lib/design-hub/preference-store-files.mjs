import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { designHubDigest } from './contract.mjs';
import { validateDesignPreferenceContract } from './preference-contract.mjs';
import { fail, inside, eventPath, emptyState, applyEventToState, comparePreferenceEvents } from './preference-store-state.mjs';

const MAX_EVENT_BYTES = 4 * 1024 * 1024;
const MAX_EVENTS = 100000;
const MAX_STORE_BYTES = 64 * 1024 * 1024;
const MAX_PURGE_EVENTS = 20000;
const MAX_PURGE_BYTES = 256 * 1024 * 1024;
const NO_FOLLOW = fsConstants.O_NOFOLLOW ?? 0;

export function assertRootShape(root) {
  if (!path.isAbsolute(root)) fail('preference-root-absolute-required', '$root');
  if (path.basename(root) !== 'preferences'
    || path.basename(path.dirname(root)) !== 'design-hub') {
    fail('preference-root-policy', '$root');
  }
}

export function assertOutsideForbiddenRoots(root, forbiddenRoots = []) {
  for (const forbidden of forbiddenRoots.filter(Boolean)) {
    const resolved = path.resolve(forbidden);
    if (inside(resolved, root)) {
      fail('preference-root-inside-forbidden-repository', '$root');
    }
  }
}

export async function assertOutsideGit(root) {
  let current = path.resolve(root);
  while (true) {
    if (await lstatOrNull(path.join(current, '.git'))) fail('preference-root-inside-git-repository', '$root');
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

export async function noSymlinkChain(target, { allowMissing = false } = {}) {
  const absolute = path.resolve(target);
  const parsed = path.parse(absolute);
  let current = parsed.root;
  let missing = false;
  for (const segment of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    if (missing) continue;
    const state = await fs.lstat(current).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (!state) {
      if (!allowMissing) fail('preference-path-unavailable', '$root');
      missing = true;
      continue;
    }
    if (state.isSymbolicLink()) fail('preference-symlink-forbidden', '$root');
  }
}

export async function ensureDirectory(target, mode = 0o700) {
  const state = await fs.lstat(target).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state) {
    await fs.mkdir(target, { mode });
    return;
  }
  if (!state.isDirectory() || state.isSymbolicLink() || (process.platform !== 'win32' && (state.mode & 0o077))) {
    fail('preference-directory-unsafe', '$root');
  }
}

export async function ensureRoot(root) {
  await noSymlinkChain(path.dirname(root));
  await ensureDirectory(root);
  await noSymlinkChain(root);
  const eventsRoot = path.join(root, 'events');
  await ensureDirectory(eventsRoot);
  await noSymlinkChain(eventsRoot);
}

export async function lstatOrNull(target) {
  return fs.lstat(target, {bigint: true}).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
}

export function sameFile(left, right) { return left && right && left.dev === right.dev && left.ino === right.ino; }

export async function removeOwned(target, identity) {
  const current = await lstatOrNull(target);
  if (!current) return;
  if (!sameFile(current, identity) || current.isSymbolicLink()) fail('preference-file-ownership-changed', '$root');
  await fs.unlink(target);
}

export async function syncDirectory(target) {
  // POSIX directory durability is unavailable through Node on Windows.
  if (process.platform === 'win32') return;
  const handle = await fs.open(target, fsConstants.O_RDONLY | NO_FOLLOW);
  try { await handle.sync(); } finally { await handle.close(); }
}

export function withCleanup(error, cleanup) {
  return new AggregateError([error, cleanup], 'Design Hub preference operation and cleanup both failed');
}

export async function acquireLock(root) {
  await ensureRoot(root);
  const rootIdentity = await lstatOrNull(root);
  const eventsIdentity = await lstatOrNull(path.join(root, 'events'));
  const lockPath = path.join(root, '.preference-store.lock');
  let handle;
  let identity;
  try {
    handle = await fs.open(lockPath, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | NO_FOLLOW, 0o600);
    identity = await handle.stat({bigint: true});
    await handle.writeFile(`${process.pid}\n`, 'utf8');
    await handle.sync();
  } catch (error) {
    if (handle) {
      try { await handle.close(); await removeOwned(lockPath, identity); }
      catch (cleanup) { throw withCleanup(error, cleanup); }
    }
    if (error.code === 'EEXIST') fail('preference-store-lock-busy', '$root');
    throw error;
  }
  return {
    async verify() {
      await noSymlinkChain(root);
      if (!sameFile(rootIdentity, await lstatOrNull(root))
        || !sameFile(eventsIdentity, await lstatOrNull(path.join(root, 'events')))
        || !sameFile(identity, await lstatOrNull(lockPath))) fail('preference-store-ownership-changed', '$root');
    },
    async release({preserve = false} = {}) {
      let error;
      try { await handle.close(); } catch (caught) { error = caught; }
      try { if (!preserve) await removeOwned(lockPath, identity); } catch (caught) { error = error ? withCleanup(error, caught) : caught; }
      if (error) throw error;
    },
  };
}

export async function readFileNoFollow(target) {
  const handle = await fs.open(target, fsConstants.O_RDONLY | NO_FOLLOW);
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || before.size < 2n || before.size > BigInt(MAX_EVENT_BYTES)) {
      fail('preference-event-file-unsafe', '$events');
    }
    const buffer = Buffer.alloc(Number(before.size) + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const {bytesRead} = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const bytes = buffer.subarray(0, offset);
    const after = await handle.stat({ bigint: true });
    const current = await fs.lstat(target, { bigint: true });
    if (!current.isFile() || current.isSymbolicLink()
      || before.dev !== after.dev || before.ino !== after.ino
      || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs
      || current.dev !== after.dev || current.ino !== after.ino
      || BigInt(bytes.length) !== after.size) {
      fail('preference-event-file-changed-during-read', '$events');
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

export async function readEventFile(target) {
  const bytes = await readFileNoFollow(target);
  let event;
  try {
    event = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  } catch {
    fail('preference-event-json-invalid', '$events');
  }
  validateDesignPreferenceContract('preference-store-event', event);
  if (event.status !== 'applied') fail('stored-event-not-applied', '$events');
  return {
    event,
    digest: designHubDigest(event),
    target,
    bytes: bytes.length,
    content: bytes,
  };
}

async function finishStoreRead(root, rootState, eventsState, result, allowLocked) {
  const lockPath = path.join(root, '.preference-store.lock');
  if (!allowLocked && await lstatOrNull(lockPath)) fail('preference-store-lock-busy', '$root');
  await noSymlinkChain(path.join(root, 'events'), { allowMissing: true });
  for (const [target, before] of [[root, rootState], [path.join(root, 'events'), eventsState]]) {
    const after = await lstatOrNull(target);
    if (!before && !after) continue;
    if (!before || !after || !sameFile(before, after) || !after.isDirectory()) {
      fail('preference-store-ownership-changed', '$root');
    }
    if (before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) {
      fail('preference-store-changed-during-read', '$root');
    }
  }
  if (!allowLocked && await lstatOrNull(lockPath)) fail('preference-store-lock-busy', '$root');
  return result;
}

export async function readStore(root, {allowLocked = false} = {}) {
  await noSymlinkChain(root, {allowMissing: true});
  if (!allowLocked && await lstatOrNull(path.join(root, '.preference-store.lock'))) fail('preference-store-lock-busy', '$root');
  const rootState = await lstatOrNull(root);
  if (!rootState) return finishStoreRead(root, null, null, emptyState(root), allowLocked);
  if (!rootState.isDirectory() || rootState.isSymbolicLink()) {
    fail('preference-root-unsafe', '$root');
  }
  await noSymlinkChain(root);
  const eventsRoot = path.join(root, 'events');
  const eventsState = await lstatOrNull(eventsRoot);
  const result = emptyState(root);
  if (!eventsState) return finishStoreRead(root, rootState, null, result, allowLocked);
  if (!eventsState.isDirectory() || eventsState.isSymbolicLink()) {
    fail('preference-events-root-unsafe', '$root');
  }
  await noSymlinkChain(eventsRoot);
  const entries = await fs.readdir(eventsRoot, { withFileTypes: true });
  if (entries.length > MAX_EVENTS) fail('preference-event-count-limit', '$events');
  if (entries.some((entry) => (
    !entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith('.json')
  ))) {
    fail('preference-event-directory-content', '$events');
  }
  let totalBytes = 0;
  for (const entry of entries) {
    const metadata = await fs.lstat(path.join(eventsRoot, entry.name));
    totalBytes += metadata.size;
    if (totalBytes > MAX_STORE_BYTES) fail('preference-store-byte-limit', '$events');
  }
  const stored = [];
  let loadedBytes = 0;
  for (const entry of entries) {
    const target = path.join(eventsRoot, entry.name);
    const loaded = await readEventFile(target);
    loadedBytes += loaded.bytes;
    if (loadedBytes > MAX_STORE_BYTES) fail('preference-store-byte-limit', '$events');
    if (entry.name !== `${loaded.event.eventId}.json`) fail('preference-event-filename-binding', '$events');
    stored.push(loaded);
  }
  stored.sort((left, right) => comparePreferenceEvents(left.event, right.event));
  for (const entry of stored) {
    applyEventToState(result, entry.event, entry.digest);
  }
  return finishStoreRead(root, rootState, eventsState, result, allowLocked);
}

export async function writeCreateOnly(target, bytes) {
  await noSymlinkChain(path.dirname(target));
  const handle = await fs.open(target, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | NO_FOLLOW, 0o600);
  let identity;
  let failure;
  try {
    identity = await handle.stat({bigint: true});
    await handle.writeFile(bytes);
    await handle.sync();
    const current = await readFileNoFollow(target);
    if (!current.equals(bytes) || !sameFile(identity, await lstatOrNull(target))) fail('preference-event-write-readback', '$events');
    await syncDirectory(path.dirname(target));
  } catch (error) { failure = error; }
  try { await handle.close(); } catch (error) { failure = failure ? withCleanup(failure, error) : error; }
  if (failure) {
    try { await removeOwned(target, identity); } catch (cleanup) { failure = withCleanup(failure, cleanup); }
    throw failure;
  }
  return {target, identity};
}

export async function capturePurgeFiles(root, eventIds) {
  if (eventIds.length > MAX_PURGE_EVENTS) {
    fail('preference-purge-event-count-limit', '$event');
  }
  const captured = [];
  let total = 0;
  for (const eventId of eventIds) {
    const target = eventPath(root, eventId);
    const entry = await readEventFile(target);
    total += entry.content.length;
    if (total > MAX_PURGE_BYTES) {
      fail('preference-purge-byte-limit', '$event');
    }
    captured.push({ target, content: entry.content, identity: await lstatOrNull(target), deleted: false });
  }
  return captured;
}

export async function rollbackPurge(captured, created) {
  const errors = [];
  if (created) {
    try { await removeOwned(created.target, created.identity); } catch (error) { errors.push(error); }
  }
  for (const entry of captured.filter(value => value.deleted)) {
    try {
      const state = await lstatOrNull(entry.target);
      if (state) fail('preference-rollback-target-exists', '$events');
      await writeCreateOnly(entry.target, entry.content);
    } catch (error) { errors.push(error); }
  }
  if (errors.length) throw new AggregateError(errors, 'Design Hub preference rollback incomplete; preserve private state for owner recovery');
}
