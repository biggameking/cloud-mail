import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { atomicWriteFile } from './safe-files.mjs';
import { assertPrivateWatcherMode, assertPrivateWatcherPath } from './watcher-private-storage.mjs';
import { WATCHER_SCHEMA_VERSION, MISSION_STATES, ITEM_STATES, digest, integer, safeId, stringList, text, atTime, criterionIds } from './watcher-contract.mjs';

export const MAX_WATCHER_STATE_BYTES = 64 * 1024 * 1024;

export function missionSnapshot(mission) {
  const { events, ...snapshot } = mission;
  return structuredClone(snapshot);
}
export function appendEvent(mission, type, payload, at) {
  const event = { schemaVersion: WATCHER_SCHEMA_VERSION, sequence: mission.events.length + 1,
    type, at, previousHash: mission.events.at(-1)?.hash || '', payload };
  event.hash = digest(event);
  mission.events.push(event);
  mission.updatedAt = at;
}
function chainValid(events, legacy = false) {
  let previousHash = '';
  return events.every((event, index) => {
    const { hash, ...semantic } = event;
    const actual = legacy ? `sha256:${crypto.createHash('sha256').update(JSON.stringify(semantic)).digest('hex')}` : digest(semantic);
    const valid = event.sequence === index + 1 && event.previousHash === previousHash && hash === actual;
    previousHash = hash;
    return valid;
  });
}
export function isLegacyRegistry(value) {
  return value?.schemaVersion === 1 && Array.isArray(value.missions) && value.missions.every((mission) =>
    mission && MISSION_STATES.includes(mission.status) && typeof mission.objective === 'string'
    && Array.isArray(mission.criteria) && Array.isArray(mission.workItems)
    && Array.isArray(mission.events) && chainValid(mission.events, true));
}
export function sealRegistry(registry, now) {
  for (const mission of registry.missions) {
    const last = mission.events.at(-1);
    if (last?.type !== 'state-checkpoint' || digest(last.payload.snapshot) !== digest(missionSnapshot(mission))) {
      mission.updatedAt = now.toISOString();
      appendEvent(mission, 'state-checkpoint', { snapshot: missionSnapshot(mission) }, mission.updatedAt);
    }
  }
  registry.updatedAt = now.toISOString();
  const { integrity, ...body } = registry;
  registry.integrity = digest(body);
  return registry;
}
export function emptyRegistry() {
  const body = { schemaVersion: WATCHER_SCHEMA_VERSION, updatedAt: '', missions: [] };
  return { ...body, integrity: digest(body) };
}
function validateMission(mission) {
  safeId(mission.id, 'mission id');
  text(mission.objective, 'objective', 4_000);
  stringList(mission.criteria, 'criteria');
  integer(mission.contractRevision, 'contractRevision', 1, Number.MAX_SAFE_INTEGER);
  integer(mission.fence, 'fence', 0, Number.MAX_SAFE_INTEGER);
  if (mission.controlEpoch !== undefined) integer(mission.controlEpoch, 'controlEpoch', 0, Number.MAX_SAFE_INTEGER);
  integer(mission.planNoProgress, 'planNoProgress', 0, 3);
  integer(mission.nextItemSequence, 'nextItemSequence', 1, Number.MAX_SAFE_INTEGER);
  atTime(mission.createdAt); atTime(mission.updatedAt);
  if (mission.resourceWait != null) {
    const wait = mission.resourceWait;
    if (wait.schemaVersion !== 1 || !['planning', 'verification', 'reconciliation', 'resolve-adapter'].includes(wait.phase)) throw new Error('invalid resource wait');
    text(wait.adapterId, 'resource wait adapter', 300);
    if (!['429', '502', '503', '504', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENETUNREACH'].includes(wait.reasonCode)) throw new Error('invalid resource wait reason');
    if (atTime(wait.until) <= atTime(wait.observedAt)) throw new Error('invalid resource wait deadline');
  }
  if (!MISSION_STATES.includes(mission.status) || mission.objectiveDigest !== digest(mission.objective)
    || !Array.isArray(mission.workItems) || !Array.isArray(mission.events)
    || !chainValid(mission.events)) throw new Error('watcher mission schema or event chain is invalid');
  const checkpoint = mission.events.at(-1);
  if (checkpoint?.type !== 'state-checkpoint' || digest(checkpoint.payload.snapshot) !== digest(missionSnapshot(mission))) throw new Error('watcher state differs from its event checkpoint');
  if (mission.historyArchive != null) {
    const archive = mission.historyArchive;
    const first = mission.events[0];
    if (archive.schemaVersion !== 1 || !/^[a-f0-9]{64}$/u.test(archive.backupId || '')
      || !/^sha256:[a-f0-9]{64}$/u.test(archive.previousEventHead || '')
      || !Number.isSafeInteger(archive.previousEventCount) || archive.previousEventCount < 1
      || first?.type !== 'history-compacted' || digest(first.payload) !== digest(archive)) {
      throw new Error('watcher archive lineage is invalid');
    }
  }
  const ids = new Set();
  const criteria = new Set(criterionIds(mission));
  for (const item of mission.workItems) {
    safeId(item.id, 'work item id'); text(item.title, 'work item title', 500);
    if (ids.has(item.id) || !ITEM_STATES.includes(item.status)) throw new Error('duplicate or invalid work item');
    ids.add(item.id);
    integer(item.priority, 'priority', 0, 100);
    integer(item.attempts, 'attempts', 0, Number.MAX_SAFE_INTEGER);
    integer(item.maxAttempts, 'maxAttempts', 1, 20);
    integer(item.noProgress, 'noProgress', 0, Number.MAX_SAFE_INTEGER);
    stringList(item.dependsOn, 'dependsOn', { ids: true });
    stringList(item.criterionIds, 'criterionIds', { ids: true });
    if (item.criterionIds.some((id) => !criteria.has(id))) throw new Error('unknown item criterion');
    if (item.notBefore) atTime(item.notBefore);
    if (item.waitUntil) atTime(item.waitUntil);
    if (item.status === 'completed' && !item.acceptance) throw new Error('completed work lacks acceptance');
    if (item.status === 'uncertain' && !item.lastAttempt) throw new Error('uncertain work lacks attempt identity');
  }
  const visiting = new Set(); const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw new Error('cyclic watcher dependency');
    if (visited.has(id)) return;
    const item = mission.workItems.find((entry) => entry.id === id);
    if (!item) throw new Error('unknown watcher dependency');
    visiting.add(id); item.dependsOn.forEach(visit); visiting.delete(id); visited.add(id);
  }
  ids.forEach(visit);
  const claimed = mission.workItems.filter((item) => item.status === 'claimed');
  if (mission.lease) {
    const lease = mission.lease;
    if (mission.status !== 'active' || claimed.length !== 1 || claimed[0].id !== lease.itemId
      || lease.fence !== mission.fence || lease.fence !== claimed[0].lastAttempt?.fence
      || lease.contextId !== claimed[0].lastAttempt?.contextId) throw new Error('inconsistent watcher lease');
    text(lease.token, 'lease.token', 100); text(lease.owner, 'lease.owner', 300); atTime(lease.expiresAt);
  } else if (claimed.length) throw new Error('orphan claimed work item');
  if (mission.status === 'completed' && (!mission.acceptance || !mission.criteria.length
    || mission.workItems.some((item) => item.status !== 'completed'))) throw new Error('invalid completed mission');
}
export function validateRegistry(registry) {
  if (!registry || registry.schemaVersion !== WATCHER_SCHEMA_VERSION || !Array.isArray(registry.missions)) throw new Error('watcher schema requires explicit migration');
  if (registry.recoveryBarrier != null) {
    const barrier = registry.recoveryBarrier;
    if (barrier.schemaVersion !== 1 || barrier.status !== 'quarantined'
      || !/^[a-f0-9]{64}$/u.test(barrier.backupId || '')
      || !/^[a-f0-9-]{36}$/u.test(barrier.id || '')
      || !/^(missing|sha256:[a-f0-9]{64})$/u.test(barrier.replacedState || '')
      || registry.missions.some((mission) => !['paused', 'stopped'].includes(mission.status) || mission.lease)) {
      throw new Error('invalid watcher recovery quarantine');
    }
    atTime(barrier.restoredAt);
  }
  if (registry.recoveryHistory !== undefined) {
    if (!Array.isArray(registry.recoveryHistory)) throw new Error('invalid recovery audit history');
    const ids = new Set();
    for (const audit of registry.recoveryHistory) {
      if (audit.schemaVersion !== 1 || !/^[a-f0-9-]{36}$/u.test(audit.recoveryId || '')
        || !/^sha256:[a-f0-9]{64}$/u.test(audit.sourceState || '')
        || !/^sha256:[a-f0-9]{64}$/u.test(audit.previousQuarantine || '')
        || ids.has(audit.recoveryId) || audit.proof?.decision !== 'pass') throw new Error('invalid recovery audit record');
      atTime(audit.verifiedAt); ids.add(audit.recoveryId);
    }
  }
  for (const mission of registry.missions) {
    for (const subject of [mission, ...(mission.workItems || [])]) {
      const ref = subject.recoveryReconciled;
      if (ref && !(registry.recoveryHistory || []).some((audit) => audit.recoveryId === ref.recoveryId
        && audit.sourceState === ref.sourceState)) throw new Error('recovery reference lacks its audit record');
    }
  }
  const { integrity, ...body } = registry;
  if (integrity !== digest(body)) throw new Error('watcher registry integrity mismatch');
  const ids = new Set();
  for (const mission of registry.missions) {
    validateMission(mission);
    if (ids.has(mission.id)) throw new Error('duplicate watcher mission');
    ids.add(mission.id);
  }
  return registry;
}

// Hash chains detect mismatched/corrupted bytes, not an attacker able to rewrite
// all files as the same OS user. Runtime storage must be outside worker scope.
export async function checkStatePath(filePath, { checkLeaf = true } = {}) {
  let current = path.parse(filePath).root;
  for (const segment of path.resolve(filePath).slice(current.length).split(path.sep)) {
    current = path.join(current, segment);
    if (!checkLeaf && current === filePath) break;
    const stat = await fs.lstat(current).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
    if (!stat) break;
    if (stat.isSymbolicLink() || (current !== filePath && !stat.isDirectory())
      || (current === filePath && (!stat.isFile() || stat.nlink !== 1))) throw new Error('watcher state path must not traverse links or special files');
  }
}
export async function readStateBytes(filePath) {
  // Open one version and inspect/read that same descriptor. A concurrent atomic
  // replacement may unlink this version (nlink=0); it remains a valid snapshot.
  // Path-stat then path-read can instead observe two versions or report a normal
  // replacement as corruption. The writer still validates the current pathname.
  const noFollow = Number.isInteger(constants.O_NOFOLLOW) && constants.O_NOFOLLOW !== 0;
  await checkStatePath(filePath, { checkLeaf: !noFollow });
  let handle;
  try {
    handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  let bytes;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink > 1) throw new Error('watcher state must be a regular private file, not a link or special file');
    assertPrivateWatcherMode(stat);
    // Windows may not expose O_NOFOLLOW. Keep the prior pathname checks and
    // require the opened descriptor to still match a non-link leaf; a raced
    // replacement there fails closed rather than silently following a link.
    if (!noFollow) {
      const leaf = await fs.lstat(filePath);
      if (!leaf.isFile() || leaf.isSymbolicLink() || leaf.nlink !== 1
        || leaf.dev !== stat.dev || leaf.ino !== stat.ino) throw new Error('watcher snapshot path changed or is a link');
    }
    if (stat.size > MAX_WATCHER_STATE_BYTES) throw new Error('watcher registry exceeds the 64 MiB safety limit; archive through a reviewed migration');
    bytes = await handle.readFile();
    if (Buffer.byteLength(bytes) > MAX_WATCHER_STATE_BYTES) throw new Error('watcher registry grew beyond the safety limit during read');
  } finally { await handle.close(); }
  return bytes;
}

export async function readState(filePath) {
  const bytes = await readStateBytes(filePath);
  if (bytes === null) return emptyRegistry();
  const value = JSON.parse(bytes.toString('utf8'));
  if (value.schemaVersion === 1) {
    if (!isLegacyRegistry(value)) throw new Error('legacy watcher state schema or event chain is invalid');
    return value;
  }
  return validateRegistry(value);
}

export function serializeState(registry) {
  validateRegistry(registry);
  const bytes = Buffer.from(`${JSON.stringify(registry, null, 2)}\n`);
  if (bytes.length > MAX_WATCHER_STATE_BYTES) throw new Error('watcher write exceeds the 64 MiB safety limit; existing state was preserved');
  return bytes;
}

async function flushStateFile(filePath) {
  try {
    const handle = await fs.open(filePath, 'r');
    try { await handle.sync(); } finally { await handle.close(); }
  } catch (error) {
    // Windows denies FlushFileBuffers through a read-only handle (EPERM);
    // retry through a write-capable handle. POSIX keeps the read-only path.
    if (process.platform !== 'win32' || error?.code !== 'EPERM') throw error;
    const handle = await fs.open(filePath, 'r+');
    try { await handle.sync(); } finally { await handle.close(); }
  }
}

export async function writeState(filePath, registry) {
  const bytes = serializeState(registry);
  await checkStatePath(filePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await checkStatePath(filePath);
  await assertPrivateWatcherPath(path.dirname(filePath));
  await assertPrivateWatcherPath(filePath, { allowMissing: true });
  await atomicWriteFile(filePath, bytes, { mode: 0o600 });
  await flushStateFile(filePath);
  if (process.platform !== 'win32') {
    const directory = await fs.open(path.dirname(filePath), 'r');
    try { await directory.sync(); } finally { await directory.close(); }
  }
}
