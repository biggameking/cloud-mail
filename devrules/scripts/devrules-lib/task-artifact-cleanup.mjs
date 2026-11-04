import fs from 'node:fs/promises';
import path from 'node:path';

import { inspectArtifactTree } from './idle-artifact-safety.mjs';
import { inspectManagedProcesses } from './managed-process-registry.mjs';
import {
  TASK_ARTIFACT_DEFAULTS,
  classifyTaskArtifact,
  defaultTaskArtifactFile,
  inspectExactTaskArtifactDirectory,
  readTaskArtifactRegistry,
  sameTaskArtifactRootIdentity,
  sameTaskArtifactTreeIdentity,
  taskArtifactRecordForIdentity,
  withTaskArtifactRegistryLock,
  writeTaskArtifactRegistryUnlocked,
} from './task-artifact-registry.mjs';

async function inspectReclaimableArtifact(record) {
  try {
    const exact = await inspectExactTaskArtifactDirectory(record.root, record.path);
    if (!sameTaskArtifactRootIdentity(record.rootIdentity, exact.rootIdentity)) {
      return { safe: false, reason: 'artifact root identity changed after claim' };
    }
    const inspected = await inspectArtifactTree(record.path);
    if (!inspected.available) return { safe: false, reason: inspected.error || 'artifact tree is unavailable' };
    if (record.releaseIdentity && !sameTaskArtifactTreeIdentity(record.releaseIdentity, inspected.identity)) {
      return { safe: false, reason: 'artifact tree changed after explicit release' };
    }
    if (record.reclaimIdentity && !sameTaskArtifactTreeIdentity(record.reclaimIdentity, inspected.identity)) {
      return { safe: false, reason: 'artifact tree changed after reclaim confirmation' };
    }
    return { safe: true, inspected };
  } catch (error) {
    if (error?.code === 'ENOENT') return { safe: true, absent: true };
    return { safe: false, reason: error.message || String(error) };
  }
}

function stagedCleanupAction(record, key, states, nowMs, reclaimGraceMinutes) {
  const cleanupStartedAt = Date.parse(record.cleanupStartedAt || '');
  if (!Number.isFinite(cleanupStartedAt)) {
    states[key] = { state: 'UNKNOWN', reason: 'staged cleanup timestamp is invalid', path: record.cleanupPath };
    return null;
  }
  const graceMinutes = Math.max(TASK_ARTIFACT_DEFAULTS.reclaimGraceMinutes, Number(reclaimGraceMinutes) || 0);
  if (nowMs - cleanupStartedAt < graceMinutes * 60_000) {
    states[key] = {
      state: 'RECLAIM_GRACE',
      reason: 'interrupted staged cleanup remains protected by reclaim grace',
      path: record.cleanupPath,
    };
    return null;
  }
  return inspectExactTaskArtifactDirectory(record.root, record.cleanupPath)
    .then((exact) => {
      if (!sameTaskArtifactRootIdentity(record.rootIdentity, exact.rootIdentity)) {
        states[key] = { state: 'UNKNOWN', reason: 'artifact root identity changed during staged cleanup', path: record.cleanupPath };
        return null;
      }
      states[key] = { state: 'RECLAIMABLE', reason: 'staged cleanup is ready to resume', path: record.cleanupPath };
      return {
        kind: 'taskArtifact.removeQuarantine',
        projectId: record.projectId,
        taskId: record.taskId,
        artifactId: record.artifactId,
        path: record.cleanupPath,
        root: record.root,
        recordIdentity: JSON.stringify(record),
        reason: 'resume deletion of the exact staged task artifact',
      };
    })
    .catch((error) => {
      if (error?.code !== 'ENOENT') {
        states[key] = { state: 'UNKNOWN', reason: error.message || String(error), path: record.cleanupPath };
        return null;
      }
      states[key] = { state: 'RECLAIMABLE', reason: 'staged cleanup path is already absent', path: record.cleanupPath };
      return {
        kind: 'taskArtifact.retireMissing',
        projectId: record.projectId,
        taskId: record.taskId,
        artifactId: record.artifactId,
        path: record.cleanupPath,
        root: record.root,
        recordIdentity: JSON.stringify(record),
        reason: 'staged cleanup path is absent; retire only its registry record',
      };
    });
}

export async function planTaskArtifactCleanup({
  filePath = defaultTaskArtifactFile(),
  artifactIdentity,
  releasedTaskId,
  maxArtifacts = Infinity,
  inventory,
  getInventory,
  nowMs = Date.now(),
  orphanGraceMinutes = TASK_ARTIFACT_DEFAULTS.orphanGraceMinutes,
  heartbeatTtlMinutes = TASK_ARTIFACT_DEFAULTS.heartbeatTtlMinutes,
  reclaimGraceMinutes = TASK_ARTIFACT_DEFAULTS.reclaimGraceMinutes,
} = {}) {
  const loaded = await readTaskArtifactRegistry({ filePath });
  if (!loaded.available) return { available: false, filePath, error: loaded.error, registryCount: 0, states: {}, actions: [] };
  if (loaded.registry.artifacts.length === 0) {
    return { available: true, filePath, error: '', registryCount: 0, states: {}, actions: [] };
  }
  if (releasedTaskId !== undefined && !loaded.registry.artifacts.some((record) => record.taskId === releasedTaskId && record.releasedAt)) {
    if (typeof releasedTaskId !== 'string' || !releasedTaskId.trim()) throw new Error('released task cleanup requires an exact nonempty task identity');
    return { available: true, filePath, error: '', registryCount: loaded.registry.artifacts.length, states: {}, actions: [] };
  }
  const currentInventory = inventory || await (getInventory ? getInventory() : inspectManagedProcesses());
  if (!currentInventory.available) {
    return { available: false, filePath, error: currentInventory.error, registryCount: loaded.registry.artifacts.length, states: {}, actions: [] };
  }
  const byPid = new Map(currentInventory.processes.map((item) => [item.pid, item]));
  const states = {};
  const actions = [];
  // Apply revalidates one exact record against fresh process and tree evidence.
  // Rewalking unrelated trees for every action makes a batch quadratic.
  let records = artifactIdentity
    ? [taskArtifactRecordForIdentity(loaded.registry, artifactIdentity)].filter(Boolean)
    : loaded.registry.artifacts;
  if (releasedTaskId !== undefined) {
    if (typeof releasedTaskId !== 'string' || !releasedTaskId.trim()) {
      throw new Error('released task cleanup requires an exact nonempty task identity');
    }
    records = records.filter((record) => record.taskId === releasedTaskId && record.releasedAt
      && (record.cleanupPath || ['PENDING_CONFIRMATION', 'RECLAIMABLE'].includes(classifyTaskArtifact(
        record, byPid.get(record.ownerPid), { nowMs, orphanGraceMinutes, heartbeatTtlMinutes, reclaimGraceMinutes },
      ).state)));
  }
  records = records.slice(0, maxArtifacts);
  for (const record of records) {
    const key = `${record.projectId}/${record.taskId}/${record.artifactId}`;
    if (record.cleanupPath) {
      const action = await stagedCleanupAction(record, key, states, nowMs, reclaimGraceMinutes);
      if (action) actions.push(action);
      continue;
    }
    const classification = classifyTaskArtifact(record, byPid.get(record.ownerPid), {
      nowMs,
      orphanGraceMinutes,
      heartbeatTtlMinutes,
      reclaimGraceMinutes,
    });
    states[key] = { state: classification.state, reason: classification.reason, path: record.path };
    if (!['PENDING_CONFIRMATION', 'RECLAIMABLE'].includes(classification.state)) continue;
    const inspected = await inspectReclaimableArtifact(record);
    if (!inspected.safe) {
      states[key] = { ...states[key], state: 'UNKNOWN', reason: inspected.reason };
      continue;
    }
    if (inspected.absent) {
      actions.push({
        kind: 'taskArtifact.retireMissing',
        projectId: record.projectId,
        taskId: record.taskId,
        artifactId: record.artifactId,
        path: record.path,
        root: record.root,
        recordIdentity: JSON.stringify(record),
        reason: 'exact released artifact is already absent; retire only its stale registry record',
      });
      continue;
    }
    if (classification.state === 'PENDING_CONFIRMATION') {
      actions.push({
        kind: 'taskArtifact.confirmReclaim',
        projectId: record.projectId,
        taskId: record.taskId,
        artifactId: record.artifactId,
        path: record.path,
        root: record.root,
        observedIdentity: inspected.inspected.identity,
        recordIdentity: JSON.stringify(record),
        reason: classification.reason,
      });
      continue;
    }
    actions.push({
      kind: 'taskArtifact.remove',
      projectId: record.projectId,
      taskId: record.taskId,
      artifactId: record.artifactId,
      path: record.path,
      root: record.root,
      bytes: inspected.inspected.bytes,
      allocatedBytes: inspected.inspected.allocatedBytes,
      observedIdentity: inspected.inspected.identity,
      recordIdentity: JSON.stringify(record),
      reason: classification.reason,
    });
  }
  return {
    available: true,
    filePath,
    error: '',
    registryCount: loaded.registry.artifacts.length,
    states,
    actions,
  };
}

// A turn ending is not a task-completion signal. This host entry can only
// advance explicit releases already owned by the exact native task.
export async function cleanupReleasedTaskArtifacts(taskId, options = {}) {
  const plan = await planTaskArtifactCleanup({ ...options, releasedTaskId: taskId, maxArtifacts: 4 });
  if (!plan.available) return { status: 'unavailable', error: plan.error };
  const results = [];
  for (const action of plan.actions) results.push(await applyTaskArtifactRemoval(action, options));
  const pendingIdentity = Object.values(plan.states).filter(({ state }) => state === 'UNKNOWN').length;
  return { status: pendingIdentity || results.some((result) => !result.applied) ? 'deferred' : 'pass', pendingIdentity, results };
}

async function confirmReclaimAction(filePath, action, nowMs) {
  return withTaskArtifactRegistryLock(filePath, async () => {
    const fresh = await readTaskArtifactRegistry({ filePath });
    if (!fresh.available) throw new Error(fresh.error);
    const record = taskArtifactRecordForIdentity(fresh.registry, action);
    if (!record || JSON.stringify(record) !== action.recordIdentity || record.cleanupPath) {
      return { ...action, applied: false, deferred: true, detail: 'registry record changed before reclaim confirmation' };
    }
    const exact = await inspectExactTaskArtifactDirectory(record.root, record.path);
    if (!sameTaskArtifactRootIdentity(record.rootIdentity, exact.rootIdentity)) {
      return { ...action, applied: false, deferred: true, detail: 'artifact root identity changed before reclaim confirmation' };
    }
    const next = {
      ...record,
      reclaimConfirmedAt: new Date(nowMs).toISOString(),
      reclaimIdentity: action.observedIdentity,
    };
    const registry = {
      ...fresh.registry,
      updatedAt: new Date(nowMs).toISOString(),
      artifacts: fresh.registry.artifacts.map((item) => item === record ? next : item),
    };
    await writeTaskArtifactRegistryUnlocked(filePath, registry);
    return {
      ...action,
      applied: true,
      deferred: true,
      detail: 'recorded reclaim confirmation without moving the artifact; final removal waits for a separate grace window',
    };
  });
}

async function retireRecord(filePath, action, expectedPath, nowMs) {
  return withTaskArtifactRegistryLock(filePath, async () => {
    const fresh = await readTaskArtifactRegistry({ filePath });
    if (!fresh.available) throw new Error(fresh.error);
    const record = taskArtifactRecordForIdentity(fresh.registry, action);
    if (!record || (expectedPath && record.cleanupPath !== expectedPath)) {
      throw new Error('task artifact registry changed before cleanup finalization');
    }
    const registry = {
      ...fresh.registry,
      updatedAt: new Date(nowMs).toISOString(),
      artifacts: fresh.registry.artifacts.filter((item) => item !== record),
    };
    await writeTaskArtifactRegistryUnlocked(filePath, registry);
  });
}

async function retireMissingAction(filePath, action, nowMs) {
  return withTaskArtifactRegistryLock(filePath, async () => {
    const fresh = await readTaskArtifactRegistry({ filePath });
    if (!fresh.available) throw new Error(fresh.error);
    const record = taskArtifactRecordForIdentity(fresh.registry, action);
    if (!record || JSON.stringify(record) !== action.recordIdentity) {
      return { ...action, applied: false, deferred: true, detail: 'registry record changed before missing-path retirement' };
    }
    const target = record.cleanupPath || record.path;
    const exists = await fs.lstat(target).then(() => true).catch((error) => {
      if (error?.code === 'ENOENT') return false;
      throw error;
    });
    if (exists) return { ...action, applied: false, deferred: true, detail: 'artifact path reappeared before registry retirement' };
    const registry = {
      ...fresh.registry,
      updatedAt: new Date(nowMs).toISOString(),
      artifacts: fresh.registry.artifacts.filter((item) => item !== record),
    };
    await writeTaskArtifactRegistryUnlocked(filePath, registry);
    return { ...action, applied: true, detail: 'retired the stale registry record for an already absent exact artifact' };
  });
}

async function stageArtifactRemoval(filePath, action, nowMs) {
  return withTaskArtifactRegistryLock(filePath, async () => {
    const fresh = await readTaskArtifactRegistry({ filePath });
    if (!fresh.available) throw new Error(fresh.error);
    const record = taskArtifactRecordForIdentity(fresh.registry, action);
    if (!record || JSON.stringify(record) !== action.recordIdentity) {
      throw new Error('task artifact registry changed before cleanup staging');
    }
    const exact = await inspectExactTaskArtifactDirectory(record.root, record.path);
    if (!sameTaskArtifactRootIdentity(record.rootIdentity, exact.rootIdentity)) {
      throw new Error('artifact root identity changed before cleanup staging');
    }
    const suffix = `${process.pid}-${nowMs}-${String(record.artifactId).replaceAll(/[^A-Za-z0-9_.-]/g, '_')}`;
    const stagedPath = path.join(record.root, `.devrules-reclaim-${suffix}`);
    await fs.rename(record.path, stagedPath);
    const next = { ...record, cleanupPath: stagedPath, cleanupStartedAt: new Date(nowMs).toISOString() };
    const registry = {
      ...fresh.registry,
      updatedAt: new Date(nowMs).toISOString(),
      artifacts: fresh.registry.artifacts.map((item) => item === record ? next : item),
    };
    try {
      await writeTaskArtifactRegistryUnlocked(filePath, registry);
    } catch (error) {
      await fs.rename(stagedPath, record.path).catch(() => {});
      throw error;
    }
    return stagedPath;
  });
}

export async function applyTaskArtifactRemoval(action, {
  filePath = defaultTaskArtifactFile(),
  inventory,
  nowMs = Date.now(),
  orphanGraceMinutes = TASK_ARTIFACT_DEFAULTS.orphanGraceMinutes,
  heartbeatTtlMinutes = TASK_ARTIFACT_DEFAULTS.heartbeatTtlMinutes,
  reclaimGraceMinutes = TASK_ARTIFACT_DEFAULTS.reclaimGraceMinutes,
  removeTree = (target) => fs.rm(target, { recursive: true, force: true }),
} = {}) {
  try {
    if (action.kind === 'taskArtifact.retireMissing') return await retireMissingAction(filePath, action, nowMs);
    if (action.kind === 'taskArtifact.removeQuarantine') {
      const planned = await planTaskArtifactCleanup({
        filePath, artifactIdentity: action, inventory, nowMs, orphanGraceMinutes, heartbeatTtlMinutes, reclaimGraceMinutes,
      });
      const match = planned.available && planned.actions.find((item) => (
        item.kind === 'taskArtifact.removeQuarantine'
        && item.projectId === action.projectId
        && item.taskId === action.taskId
        && item.artifactId === action.artifactId
        && item.path === action.path
        && item.recordIdentity === action.recordIdentity
      ));
      if (!match) return { ...action, applied: false, deferred: true, detail: 'staged cleanup grace or registry identity check failed' };
      await inspectExactTaskArtifactDirectory(match.root, match.path);
      await removeTree(match.path);
      await retireRecord(filePath, match, match.path, nowMs);
      return { ...action, applied: true, detail: 'resumed staged deletion outside the registry lock and retired its record' };
    }

    const planned = await planTaskArtifactCleanup({
      filePath,
      artifactIdentity: action,
      inventory,
      nowMs,
      orphanGraceMinutes,
      heartbeatTtlMinutes,
      reclaimGraceMinutes,
    });
    if (!planned.available) throw new Error(planned.error);
    if (action.kind === 'taskArtifact.confirmReclaim') {
      const match = planned.actions.find((item) => (
        item.kind === 'taskArtifact.confirmReclaim'
          && item.projectId === action.projectId
          && item.taskId === action.taskId
          && item.artifactId === action.artifactId
          && item.path === action.path
          && item.recordIdentity === action.recordIdentity
          && sameTaskArtifactTreeIdentity(item.observedIdentity, action.observedIdentity)
      ));
      if (!match) return { ...action, applied: false, deferred: true, detail: 'apply-time reclaim confirmation safety check failed' };
      return await confirmReclaimAction(filePath, match, nowMs);
    }
    const match = planned.actions.find((item) => (
      item.kind === 'taskArtifact.remove'
        && item.projectId === action.projectId
        && item.taskId === action.taskId
        && item.artifactId === action.artifactId
        && item.path === action.path
        && item.recordIdentity === action.recordIdentity
        && sameTaskArtifactTreeIdentity(item.observedIdentity, action.observedIdentity)
    ));
    if (!match) return { ...action, applied: false, deferred: true, detail: 'apply-time exact task-artifact safety check failed' };
    const cleanupPath = await stageArtifactRemoval(filePath, action, nowMs);
    await removeTree(cleanupPath);
    await retireRecord(filePath, action, cleanupPath, nowMs);
    return { ...action, applied: true, detail: 'atomically staged the exact artifact, deleted it outside the registry lock, and retired its record' };
  } catch (error) {
    return { ...action, applied: false, detail: error.message || String(error) };
  }
}
