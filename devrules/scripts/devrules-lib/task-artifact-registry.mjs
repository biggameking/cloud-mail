import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { inspectArtifactTree } from './idle-artifact-safety.mjs';
import { inspectManagedProcesses } from './managed-process-registry.mjs';
import { inspectBuildActivity } from './active-build-processes.mjs';
import { inspectTaskArtifactCapacity } from './task-artifact-capacity.mjs';
import {
  canonicalProjectId,
  inspectStandardReusableCachePath,
  resolveProjectBuildCacheIdentity,
} from './project-build-cache.mjs';
import {
  TASK_ARTIFACT_DEFAULTS,
  TASK_ARTIFACT_LIFECYCLES,
  TASK_ARTIFACT_STATES,
  classifyTaskArtifact,
  isTaskArtifactRecordShape,
  sameReusableCacheIdentity,
} from './task-artifact-retention.mjs';

const SCHEMA_VERSION = 1;

export function defaultTaskArtifactFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'task-artifacts.json');
}

function emptyRegistry() {
  return { schemaVersion: SCHEMA_VERSION, updatedAt: '', artifacts: [] };
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function parseTimestamp(value) {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : NaN;
}

function identityFromStat(stat) {
  return {
    dev: String(stat.dev),
    ino: String(stat.ino),
    birthtimeMs: Number(stat.birthtimeMs || 0),
  };
}

export function sameTaskArtifactRootIdentity(left, right) {
  return left?.dev === right?.dev
    && left?.ino === right?.ino
    && Number(left?.birthtimeMs || 0) === Number(right?.birthtimeMs || 0);
}

export function sameTaskArtifactTreeIdentity(left, right) {
  return JSON.stringify(left || null) === JSON.stringify(right || null);
}

export function isPathWithinRoot(root, target, pathApi = path) {
  const resolvedRoot = pathApi.resolve(root);
  const resolvedTarget = pathApi.resolve(target);
  const relative = pathApi.relative(resolvedRoot, resolvedTarget);
  return relative !== ''
    && relative !== '..'
    && !relative.startsWith(`..${pathApi.sep}`)
    && !pathApi.isAbsolute(relative);
}

function filesystemRoot(target, pathApi = path) {
  const resolved = pathApi.resolve(target);
  return pathApi.parse(resolved).root === resolved;
}

export async function inspectExactTaskArtifactDirectory(root, target) {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  if (filesystemRoot(resolvedRoot)) throw new Error('artifact root must not be a filesystem root');
  if (!isPathWithinRoot(resolvedRoot, resolvedTarget)) throw new Error('artifact path must be a strict descendant of artifact root');
  const [rootStat, targetStat] = await Promise.all([fs.lstat(resolvedRoot), fs.lstat(resolvedTarget)]);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('artifact root must be a real directory');
  if (!targetStat.isDirectory() || targetStat.isSymbolicLink()) throw new Error('artifact path must be a real directory');
  const [rootRealpath, targetRealpath] = await Promise.all([fs.realpath(resolvedRoot), fs.realpath(resolvedTarget)]);
  if (!isPathWithinRoot(rootRealpath, targetRealpath)) throw new Error('artifact real path escapes its declared root');
  return {
    root: resolvedRoot,
    path: resolvedTarget,
    rootIdentity: identityFromStat(rootStat),
  };
}

export async function readTaskArtifactRegistry({ filePath = defaultTaskArtifactFile() } = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { available: false, filePath, registry: emptyRegistry(), error: 'task artifact registry must be a regular file' };
    }
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (parsed?.schemaVersion !== SCHEMA_VERSION || !Array.isArray(parsed.artifacts) || !parsed.artifacts.every(isTaskArtifactRecordShape)) {
      return { available: false, filePath, registry: emptyRegistry(), error: 'task artifact registry schema is invalid' };
    }
    return { available: true, filePath, registry: parsed, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') return { available: true, filePath, registry: emptyRegistry(), error: '' };
    return { available: false, filePath, registry: emptyRegistry(), error: error.message || String(error) };
  }
}

function requireIdentity(input) {
  for (const key of ['projectId', 'taskId', 'artifactId']) {
    if (!nonEmpty(input[key])) throw new Error(`${key} is required`);
  }
}

export function taskArtifactRecordForIdentity(registry, input) {
  const exact = registry.artifacts.find((record) => (
    record.projectId === input.projectId
      && record.taskId === input.taskId
      && record.artifactId === input.artifactId
  ));
  if (exact) return exact;
  return registry.artifacts.find((record) => sameReusableCacheIdentity(record, input));
}

async function observedOwner(input) {
  const ownerPid = Number(input.ownerPid || process.ppid);
  if (!Number.isInteger(ownerPid) || ownerPid < 2) throw new Error('ownerPid must be a valid process id');
  const inventory = input.refreshManagedProcessInventory || !input.inventory
    ? await (input.getManagedProcessInventory || inspectManagedProcesses)()
    : input.inventory;
  const owner = inventory.available ? inventory.processes.find((item) => item.pid === ownerPid) : null;
  if (!owner && !nonEmpty(input.ownerStartTime)) {
    throw new Error('exact artifact owner identity is unavailable; pass a verified owner start time or retry when process inventory works');
  }
  return {
    pid: ownerPid,
    name: path.basename(input.ownerName || owner?.name || ''),
    startTime: input.ownerStartTime || owner?.startTime || '',
    inventory,
  };
}

function exactArtifactOwnerMatch(record, owner) {
  return owner
    && record.ownerPid === owner.pid
    && path.basename(record.ownerName).toLowerCase() === path.basename(owner.name).toLowerCase()
    && nonEmpty(record.ownerStartTime)
    && nonEmpty(owner.startTime)
    && record.ownerStartTime === owner.startTime;
}

function reusableCacheWriterActivityReason(activity, projectRoot) {
  if (!activity?.available) return 'build process inventory is unavailable';
  if (!Array.isArray(activity.xcode?.processes) || !Array.isArray(activity.swift?.processes)) {
    return 'build process inventory is incomplete';
  }
  if ((activity.xcode.active && activity.xcode.processes.length === 0)
    || (activity.swift.active && activity.swift.processes.length === 0)) {
    return 'build process inventory is inconsistent';
  }

  const projectName = path.basename(projectRoot).toLowerCase();
  const unrelatedXcodeRoots = new Set();
  const unknownXcodeRoots = [];
  for (const process of activity.xcode.processes) {
    const rootPid = Number(process.rootPid || process.pid || 0);
    const targetName = String(process.target?.projectName || '').trim().toLowerCase();
    if (!targetName) {
      unknownXcodeRoots.push(rootPid);
      continue;
    }
    if (targetName === projectName) return 'an Xcode process still targets this project cache';
    if (rootPid > 1) unrelatedXcodeRoots.add(rootPid);
  }
  if (unknownXcodeRoots.some((rootPid) => rootPid < 2 || !unrelatedXcodeRoots.has(rootPid))) {
    return 'an active Xcode process has an unknown project target';
  }
  const unrelatedSwift = activity.swift.processes.filter((process) => (
    !unrelatedXcodeRoots.has(Number(process.rootPid || process.pid || 0))
  ));
  if (unrelatedSwift.length > 0) return 'an active Swift process may still write to this cache';
  return '';
}

async function inspectReusableCacheLeaseRecovery(record, owner, input, now) {
  if (record.lifecycle !== 'reusable-cache') {
    return { safe: false, reason: 'automatic stale-owner recovery is limited to reusable project caches' };
  }
  if (record.cleanupPath) {
    return { safe: false, reason: 'task artifact cleanup is already in progress' };
  }
  const inventory = owner.inventory;
  if (!inventory?.available || !Array.isArray(inventory.processes)) {
    return { safe: false, reason: 'managed process inventory is unavailable' };
  }
  if (!nonEmpty(record.ownerStartTime)) {
    return { safe: false, reason: 'recorded owner start time is missing; stale-owner recovery cannot prove exact identity' };
  }
  const requester = inventory.processes.find((process) => Number(process.pid) === owner.pid);
  if (!requester || !exactArtifactOwnerMatch({
    ownerPid: owner.pid,
    ownerName: owner.name,
    ownerStartTime: owner.startTime,
  }, {
    pid: Number(requester?.pid || 0),
    name: String(requester?.name || ''),
    startTime: String(requester?.startTime || ''),
  })) {
    return { safe: false, reason: 'requesting cache owner identity is not present in the managed-process inventory' };
  }
  const recordedPid = inventory.processes.find((process) => Number(process.pid) === record.ownerPid);
  if (recordedPid) {
    const recordedOwner = {
      pid: Number(recordedPid.pid),
      name: String(recordedPid.name || ''),
      startTime: String(recordedPid.startTime || ''),
    };
    return {
      safe: false,
      reason: exactArtifactOwnerMatch(record, recordedOwner)
        ? 'the exact recorded cache writer is still running'
        : 'the recorded owner PID belongs to a different process identity',
    };
  }

  const heartbeatAt = parseTimestamp(record.lastHeartbeatAt);
  const heartbeatTtlMinutes = Math.max(
    5,
    Number(input.heartbeatTtlMinutes) || TASK_ARTIFACT_DEFAULTS.heartbeatTtlMinutes,
  );
  const orphanGraceMinutes = Math.max(
    TASK_ARTIFACT_DEFAULTS.orphanGraceMinutes,
    Number(input.orphanGraceMinutes) || 0,
  );
  const requiredColdMs = (heartbeatTtlMinutes + orphanGraceMinutes) * 60_000;
  if (!Number.isFinite(heartbeatAt) || now.getTime() - heartbeatAt < requiredColdMs) {
    return { safe: false, reason: 'cache writer heartbeat has not been cold for the required TTL plus owner-exit grace' };
  }

  let activity;
  try {
    activity = await (input.getBuildActivity || inspectBuildActivity)();
  } catch (error) {
    return { safe: false, reason: `build process inventory failed: ${error.message || String(error)}` };
  }
  const activityReason = reusableCacheWriterActivityReason(activity, record.projectRoot || input.projectRoot || input.root);
  if (activityReason) return { safe: false, reason: activityReason };
  return { safe: true, reason: 'exact owner exit, cold heartbeat, and idle project cache writer state are proven' };
}

function sameTaskArtifactRootObjectExceptDevice(left, right) {
  return left?.ino === right?.ino
    && Number(left?.birthtimeMs || 0) === Number(right?.birthtimeMs || 0)
    && left?.dev !== right?.dev;
}

async function inspectReusableCacheRootIdentityRecovery(record, exact, owner, input, now) {
  if (sameTaskArtifactRootIdentity(record.rootIdentity, exact.rootIdentity)) {
    return { safe: true, rebound: false, reason: '' };
  }

  // macOS may assign a new st_dev value after remounting the same volume during
  // reboot. Rebind only the writer-claim identity for the exact same reusable
  // cache root object; release and cleanup keep their strict full-identity gate.
  const sameDirectoryAfterDeviceRenumber = (input.hostPlatform || process.platform) === 'darwin'
    && record.lifecycle === 'reusable-cache'
    && input.lifecycle === 'reusable-cache'
    && record.root === exact.root
    && sameTaskArtifactRootObjectExceptDevice(record.rootIdentity, exact.rootIdentity);
  if (!sameDirectoryAfterDeviceRenumber) {
    return { safe: false, rebound: false, reason: 'artifact root identity changed after its original claim' };
  }

  let bootTimeMs;
  try {
    bootTimeMs = Number(await (input.getHostBootTimeMs || ((at) => at.getTime() - os.uptime() * 1000))(now));
  } catch (error) {
    return { safe: false, rebound: false, reason: `host boot time is unavailable: ${error.message || String(error)}` };
  }
  const ownerStartTimeMs = parseTimestamp(record.ownerStartTime);
  if (!Number.isFinite(bootTimeMs) || !Number.isFinite(ownerStartTimeMs)
    || ownerStartTimeMs >= bootTimeMs - 60_000) {
    return {
      safe: false,
      rebound: false,
      reason: 'artifact root device ID changed, but the recorded writer is not proven to predate a host reboot',
    };
  }

  const inventory = owner.inventory;
  if (!inventory?.available || !Array.isArray(inventory.processes)) {
    return { safe: false, rebound: false, reason: 'managed process inventory is unavailable for cache-root recovery' };
  }
  const requester = inventory.processes.find((item) => Number(item.pid) === owner.pid);
  if (!requester || !exactArtifactOwnerMatch({
    ownerPid: owner.pid,
    ownerName: owner.name,
    ownerStartTime: owner.startTime,
  }, {
    pid: Number(requester.pid || 0),
    name: String(requester.name || ''),
    startTime: String(requester.startTime || ''),
  })) {
    return { safe: false, rebound: false, reason: 'requesting cache owner identity is not present in the managed-process inventory' };
  }
  if (inventory.processes.some((item) => Number(item.pid) === record.ownerPid)) {
    return { safe: false, rebound: false, reason: 'the recorded cache writer PID is still present or has been reused' };
  }

  // A completed prior claim has no stale-lease recovery pass to perform this
  // check for it, so prove that no writer currently targets the cache before
  // refreshing its root identity. Active claims still pass the full TTL and
  // writer-inventory recovery below.
  if (record.releasedAt) {
    let activity;
    try {
      activity = await (input.getBuildActivity || inspectBuildActivity)();
    } catch (error) {
      return { safe: false, rebound: false, reason: `build process inventory failed: ${error.message || String(error)}` };
    }
    const activityReason = reusableCacheWriterActivityReason(activity, record.projectRoot || input.projectRoot || input.root);
    if (activityReason) return { safe: false, rebound: false, reason: activityReason };
  }

  return {
    safe: true,
    rebound: true,
    reason: 'same reusable-cache root inode and birth time after host reboot; prior writer PID is absent',
  };
}

async function planMutation(registry, command, input, now = new Date()) {
  requireIdentity(input);
  const timestamp = now.toISOString();
  // Claims normalize a linked-worktree alias while creating the record. The
  // heartbeat and release finalizers receive the same alias from the runner,
  // so normalize it before looking up the existing record as well. Without
  // this shared step a successful child process could strand an active cache
  // lease even though the artifact itself is valid.
  if (input.lifecycle === 'reusable-cache' && (input.projectRoot || input.root)) {
    const identity = await resolveProjectBuildCacheIdentity(input.projectRoot || input.root);
    const normalizedProjectId = canonicalProjectId(input.projectId);
    if (!identity.acceptedProjectIds.includes(normalizedProjectId)) {
      throw new Error(`projectId must match project identity (${identity.acceptedProjectIds.join(' or ')})`);
    }
    input.projectId = identity.projectId;
  }
  let current = taskArtifactRecordForIdentity(registry, input);
  if (command === 'artifact-claim') {
    if (!nonEmpty(input.path) || !nonEmpty(input.root) || !nonEmpty(input.kind)) {
      throw new Error('artifact path, root, and kind are required');
    }
    if (!TASK_ARTIFACT_LIFECYCLES.includes(input.lifecycle)) {
      throw new Error(`artifact lifecycle must be one of: ${TASK_ARTIFACT_LIFECYCLES.join(', ')}`);
    }
    let normalizedReusable = null;
    if (input.lifecycle === 'reusable-cache') {
      normalizedReusable = await inspectStandardReusableCachePath({
        projectRoot: input.projectRoot || input.root,
        projectId: input.projectId,
        cacheKey: input.artifactId,
        artifactRoot: input.root,
        artifactPath: input.path,
        taskId: input.taskId,
      });
      input.projectId = normalizedReusable.projectId;
      input.artifactId = normalizedReusable.cacheKey;
      current = taskArtifactRecordForIdentity(registry, input);
    }
    const exact = await inspectExactTaskArtifactDirectory(input.root, input.path);
    const capacity = await inspectTaskArtifactCapacity({
      artifactRoot: exact.root,
      requiredBytes: input.requiredBytes,
      reserveBytes: input.reserveBytes,
      statfs: input.statfs,
    });
    if (capacity.status !== 'pass') {
      return { status: 'blocked', reason: capacity.reason, registry, capacity };
    }
    const owner = await observedOwner(input);
    if (!nonEmpty(owner.name)) throw new Error('exact artifact owner name is unavailable');
    if (current && (current.path !== exact.path || current.root !== exact.root))
      return { status: 'blocked', reason: 'an existing artifact identity cannot be moved to a different path or root', registry };
    const rootIdentityRecovery = current
      ? await inspectReusableCacheRootIdentityRecovery(current, exact, owner, input, now)
      : { safe: true, rebound: false, reason: '' };
    if (!rootIdentityRecovery.safe) {
      return { status: 'blocked', reason: rootIdentityRecovery.reason, registry };
    }
    let recoveryReason = '';
    const sameLiveClaim = current
      && current.taskId === input.taskId
      && exactArtifactOwnerMatch(current, owner);
    if (current && !current.releasedAt && !sameLiveClaim) {
      if (current.lifecycle !== 'reusable-cache') {
        return { status: 'blocked', reason: 'an active artifact claim cannot be taken over by a different owner identity', registry };
      }
      const recovery = await inspectReusableCacheLeaseRecovery(current, owner, input, now);
      if (!recovery.safe) return { status: 'blocked', reason: recovery.reason, registry };
      recoveryReason = recovery.reason;
    }
    const pathConflict = registry.artifacts.find((record) => (
      record.path === exact.path
      && record !== current
      && !sameReusableCacheIdentity(record, input)
    ));
    if (pathConflict) return { status: 'blocked', reason: 'artifact path is already registered by another project or cache key', registry };
    const next = {
      schemaVersion: SCHEMA_VERSION,
      projectId: input.projectId,
      taskId: input.taskId,
      artifactId: input.artifactId,
      path: exact.path,
      root: exact.root,
      kind: input.kind,
      lifecycle: input.lifecycle,
      projectRoot: normalizedReusable?.projectRoot || current?.projectRoot || '',
      requiredBytes: capacity.requiredBytes,
      reserveBytes: capacity.reserveBytes,
      ownerPid: owner.pid,
      ownerName: owner.name,
      ownerStartTime: owner.startTime,
      orphanPolicy: input.orphanPolicy === 'owner-exit' ? 'owner-exit' : 'release-only',
      firstClaimedAt: current?.firstClaimedAt || current?.claimedAt || timestamp,
      claimedAt: current?.releasedAt ? timestamp : (current?.claimedAt || timestamp),
      lastHeartbeatAt: timestamp,
      releasedAt: '',
      retentionUntil: '',
      retentionReason: '',
      reclaimConfirmedAt: '',
      cleanupPath: '',
      cleanupStartedAt: '',
      rootIdentity: exact.rootIdentity,
      releaseIdentity: null,
      reclaimIdentity: null,
      lastKnownBytes: 0,
      lastKnownAllocatedBytes: 0,
    };
    const claimReason = recoveryReason
      ? `stale reusable cache writer lease recovered${rootIdentityRecovery.rebound ? ' after host-reboot root identity refresh' : ''}: ${recoveryReason}`
      : (rootIdentityRecovery.rebound
        ? 'reusable cache root identity refreshed after host reboot and exact writer claim resumed'
        : (current
        ? (input.lifecycle === 'reusable-cache' && current.taskId !== input.taskId
          ? 'project reusable cache writer lease transferred to the new task'
          : 'task artifact claim refreshed')
        : (input.lifecycle === 'reusable-cache' ? 'new project reusable cache registration' : 'new exact task artifact registration')));
    return {
      status: 'planned',
      reason: claimReason,
      registry: { ...registry, updatedAt: timestamp, artifacts: [...registry.artifacts.filter((record) => record !== current), next] },
      artifact: next,
      requiresOwnerRevalidation: Boolean(recoveryReason || rootIdentityRecovery.rebound),
    };
  }
  if (!current) return { status: 'blocked', reason: 'no exact task artifact registration exists', registry };
  if (current.taskId !== input.taskId) {
    return { status: 'blocked', reason: 'reusable cache writer lease belongs to a different task', registry };
  }
  if (current.cleanupPath) return { status: 'blocked', reason: 'task artifact cleanup is already in progress', registry };
  if (command === 'artifact-heartbeat') {
    const capacity = await inspectTaskArtifactCapacity({
      artifactRoot: current.root,
      requiredBytes: current.requiredBytes,
      reserveBytes: current.reserveBytes,
      statfs: input.statfs,
    });
    const pressureTriggered = capacity.availableBytes < current.reserveBytes;
    const next = {
      ...current,
      lastHeartbeatAt: timestamp,
      releasedAt: '',
      retentionUntil: '',
      retentionReason: '',
      releaseIdentity: null,
      reclaimConfirmedAt: '',
      reclaimIdentity: null,
    };
    return {
      status: 'planned',
      reason: pressureTriggered
        ? 'task artifact heartbeat refreshed; recovery reserve is breached, so hold new material lanes and run a triggered read-only audit'
        : 'task artifact heartbeat refreshed; no deep artifact scan was performed',
      registry: { ...registry, updatedAt: timestamp, artifacts: registry.artifacts.map((record) => record === current ? next : record) },
      artifact: next,
      capacity,
      pressureTriggered,
    };
  }
  if (command === 'artifact-release') {
    const exact = await inspectExactTaskArtifactDirectory(current.root, current.path);
    if (!sameTaskArtifactRootIdentity(current.rootIdentity, exact.rootIdentity)) {
      return { status: 'blocked', reason: 'artifact root identity changed after claim', registry };
    }
    const inspected = await inspectArtifactTree(current.path);
    if (!inspected.available) return { status: 'blocked', reason: inspected.error || 'artifact tree is unavailable', registry };
    const retentionUntil = input.retentionUntil || '';
    const retentionReason = input.retentionReason || '';
    if (Boolean(retentionUntil) !== Boolean(retentionReason)) {
      return { status: 'blocked', reason: 'retentionUntil and retentionReason must be provided together', registry };
    }
    if (retentionUntil && !Number.isFinite(parseTimestamp(retentionUntil))) {
      return { status: 'blocked', reason: 'retentionUntil must be a valid timestamp', registry };
    }
    if (retentionUntil && parseTimestamp(retentionUntil) <= now.getTime()) {
      return { status: 'blocked', reason: 'retentionUntil must be in the future', registry };
    }
    // Omitted retention on an unchanged retry preserves the previous choice.
    if (current.releasedAt
      && sameTaskArtifactTreeIdentity(current.releaseIdentity, inspected.identity)
      && (!retentionUntil || (retentionUntil === current.retentionUntil && retentionReason === current.retentionReason))) {
      return { status: 'unchanged', reason: 'exact unchanged artifact was already released', registry, artifact: current };
    }
    const next = {
      ...current,
      lastHeartbeatAt: timestamp,
      releasedAt: timestamp,
      retentionUntil,
      retentionReason,
      reclaimConfirmedAt: '',
      releaseIdentity: inspected.identity,
      reclaimIdentity: null,
      lastKnownBytes: inspected.bytes,
      lastKnownAllocatedBytes: inspected.allocatedBytes,
    };
    return {
      status: 'planned',
      reason: 'task artifact explicitly released; cleanup grace starts now',
      registry: { ...registry, updatedAt: timestamp, artifacts: registry.artifacts.map((record) => record === current ? next : record) },
      artifact: next,
    };
  }
  throw new Error(`unsupported task artifact command: ${command}`);
}

const LOCK_STALE_MS = 5 * 60 * 1000;

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export async function withTaskArtifactRegistryLock(filePath, operation) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const lockPath = `${filePath}.lock`;
  try {
    await fs.writeFile(lockPath, `${process.pid}\n`, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    const content = await fs.readFile(lockPath, 'utf8').catch(() => '');
    const lockPid = Number.parseInt(content.trim(), 10);
    const stat = await fs.stat(lockPath).catch(() => null);
    if ((Number.isInteger(lockPid) && lockPid > 1 && isProcessAlive(lockPid)) || (stat && Date.now() - stat.mtimeMs < LOCK_STALE_MS)) {
      throw new Error(`task artifact registry is locked: ${lockPath}`);
    }
    await fs.rm(lockPath, { force: true });
    await fs.writeFile(lockPath, `${process.pid}\n`, { flag: 'wx', mode: 0o600 });
  }
  try {
    return await operation();
  } finally {
    await fs.rm(lockPath, { force: true }).catch(() => {});
  }
}

export async function writeTaskArtifactRegistryUnlocked(filePath, registry) {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(registry, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tempPath, filePath);
  } finally {
    await fs.rm(tempPath, { force: true }).catch(() => {});
  }
}

export async function runTaskArtifactCommand({
  command,
  apply = false,
  filePath = defaultTaskArtifactFile(),
  projectId = '',
  taskId = '',
  artifactId = '',
  artifactPath = '',
  artifactRoot = '',
  artifactKind = 'build',
  artifactLifecycle = 'ephemeral',
  projectRoot = '',
  requiredBytes = 0,
  reserveBytes = 0,
  ownerPid = process.ppid,
  ownerName = '',
  ownerStartTime = '',
  orphanPolicy = 'release-only',
  heartbeatTtlMinutes = TASK_ARTIFACT_DEFAULTS.heartbeatTtlMinutes,
  orphanGraceMinutes = TASK_ARTIFACT_DEFAULTS.orphanGraceMinutes,
  getBuildActivity,
  getManagedProcessInventory = inspectManagedProcesses,
  getHostBootTimeMs,
  hostPlatform,
  retentionUntil = '',
  retentionReason = '',
  inventory,
  statfs,
  now = new Date(),
} = {}) {
  const current = await readTaskArtifactRegistry({ filePath });
  if (!current.available) return { command, status: 'fail', applied: false, filePath, error: current.error, artifacts: [] };
  if (command === 'artifact-status') {
    return { command, status: 'report', applied: false, filePath, artifacts: current.registry.artifacts };
  }
  let planned;
  try {
    planned = await planMutation(current.registry, command, {
      projectId,
      taskId,
      artifactId,
      path: artifactPath,
      root: artifactRoot,
      kind: artifactKind,
      lifecycle: artifactLifecycle,
      projectRoot,
      requiredBytes,
      reserveBytes,
      ownerPid,
      ownerName,
      ownerStartTime,
      orphanPolicy,
      heartbeatTtlMinutes,
      orphanGraceMinutes,
      getBuildActivity,
      getManagedProcessInventory,
      getHostBootTimeMs,
      hostPlatform,
      retentionUntil,
      retentionReason,
      inventory,
      statfs,
    }, now);
  } catch (error) {
    return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), artifacts: current.registry.artifacts };
  }
  if (planned.status === 'blocked') return { command, status: 'fail', applied: false, filePath, error: planned.reason, artifacts: current.registry.artifacts };
  if (!apply) return { command, status: 'dry-run', applied: false, filePath, reason: planned.reason, artifact: planned.artifact, artifacts: current.registry.artifacts };
  try {
    return await withTaskArtifactRegistryLock(filePath, async () => {
      const fresh = await readTaskArtifactRegistry({ filePath });
      if (!fresh.available) throw new Error(fresh.error);
      if (command === 'artifact-release') {
        // `planned.artifact` carries the normalized logical project identity
        // for linked worktrees. Use it for the compare-and-swap readback too;
        // comparing the caller's task-directory alias would make a valid
        // release look like a concurrent registry mutation.
        const releaseIdentity = {
          projectId: planned.artifact?.projectId || projectId,
          taskId,
          artifactId: planned.artifact?.artifactId || artifactId,
        };
        const original = taskArtifactRecordForIdentity(current.registry, releaseIdentity);
        const latest = taskArtifactRecordForIdentity(fresh.registry, releaseIdentity);
        if (!original || !latest || JSON.stringify(original) !== JSON.stringify(latest)) {
          throw new Error('task artifact registry changed while release identity was inspected');
        }
        if (planned.status === 'unchanged') {
          return { command, status: 'pass', applied: false, filePath, reason: planned.reason,
            artifact: latest, artifacts: fresh.registry.artifacts };
        }
        const registry = {
          ...fresh.registry,
          updatedAt: now.toISOString(),
          artifacts: fresh.registry.artifacts.map((record) => record === latest ? planned.artifact : record),
        };
        await writeTaskArtifactRegistryUnlocked(filePath, registry);
        return {
          command,
          status: 'pass',
          applied: true,
          filePath,
          reason: planned.reason,
          artifact: planned.artifact,
          artifacts: registry.artifacts,
        };
      }
      const freshPlan = await planMutation(fresh.registry, command, {
        projectId,
        taskId,
        artifactId,
        path: artifactPath,
        root: artifactRoot,
        kind: artifactKind,
        lifecycle: artifactLifecycle,
        projectRoot,
        requiredBytes,
        reserveBytes,
        ownerPid,
        ownerName,
        ownerStartTime,
        orphanPolicy,
        heartbeatTtlMinutes,
        orphanGraceMinutes,
        getBuildActivity,
        getManagedProcessInventory,
        refreshManagedProcessInventory: planned.requiresOwnerRevalidation === true,
        getHostBootTimeMs,
        hostPlatform,
        retentionUntil,
        retentionReason,
        inventory,
        statfs,
      }, now);
      if (freshPlan.status === 'blocked') throw new Error(freshPlan.reason);
      await writeTaskArtifactRegistryUnlocked(filePath, freshPlan.registry);
      return {
        command,
        status: 'pass',
        applied: true,
        filePath,
        reason: freshPlan.reason,
        artifact: freshPlan.artifact,
        artifacts: freshPlan.registry.artifacts,
      };
    });
  } catch (error) {
    return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), artifacts: current.registry.artifacts };
  }
}

export {
  TASK_ARTIFACT_DEFAULTS,
  TASK_ARTIFACT_LIFECYCLES,
  TASK_ARTIFACT_STATES,
  classifyTaskArtifact,
};
