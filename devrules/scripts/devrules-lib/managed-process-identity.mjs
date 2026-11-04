import path from 'node:path';
import { nativeProcessStartMs } from './native-process-time.mjs';

export const MANAGED_PROCESS_STATES = Object.freeze(['ACTIVE', 'RELEASE_GRACE', 'PROVEN_ORPHAN', 'UNKNOWN']);
export const nonEmpty = value => typeof value === 'string' && value.trim() !== '';
const positivePid = value => Number.isSafeInteger(value) && value > 1;

function validProcess(record) {
  return record && nonEmpty(record.projectId) && nonEmpty(record.taskId)
    && positivePid(record.pid) && positivePid(record.processGroupId)
    && Number.isSafeInteger(record.parentPid) && record.parentPid >= 0 && record.parentPid !== record.pid
    && nonEmpty(record.name) && nonEmpty(record.commandKind)
    && nonEmpty(record.claimedAt) && nonEmpty(record.lastHeartbeatAt)
    && (record.releasedAt === undefined || typeof record.releasedAt === 'string')
    && ['release-only', 'parent-exit'].includes(record.orphanPolicy || 'release-only');
}

export function validManagedRegistry(registry) {
  if (registry?.schemaVersion !== 1 || !Array.isArray(registry.processes)) return false;
  const seen = new Set();
  for (const record of registry.processes) {
    if (!validProcess(record) || seen.has(record.pid)) return false;
    seen.add(record.pid);
  }
  return true;
}

export function managedProcessIdentity(entry) {
  const startTimeMs = nativeProcessStartMs(entry?.startTime);
  if (!positivePid(entry?.pid) || !positivePid(entry.processGroupId)
    || !nonEmpty(entry.name) || !Number.isFinite(startTimeMs)) return null;
  return { pid: entry.pid, processGroupId: entry.processGroupId,
    name: path.win32.basename(entry.name).toLowerCase(), startTimeMs };
}

export function sameManagedProcessIdentity(left, right) {
  const a = managedProcessIdentity(left), b = managedProcessIdentity(right);
  return Boolean(a && b) && ['pid', 'processGroupId', 'name', 'startTimeMs'].every(key => a[key] === b[key]);
}

export function validManagedAction(action) {
  return action?.kind === 'managedProcess.terminate' && positivePid(action.pid)
    && action.processGroupId === action.pid && nonEmpty(action.projectId) && nonEmpty(action.taskId)
    && action.observedProcess?.pid === action.pid && action.observedProcess.processGroupId === action.pid
    && Boolean(managedProcessIdentity(action.observedProcess));
}

export function managedTimingError({ nowMs, orphanGraceMinutes, heartbeatTtlMinutes }) {
  return Number.isFinite(nowMs) && nowMs > 0 && Number.isFinite(new Date(nowMs).getTime())
    && Number.isFinite(orphanGraceMinutes) && orphanGraceMinutes >= 30 && Number.isFinite(orphanGraceMinutes * 60_000)
    && Number.isFinite(heartbeatTtlMinutes) && heartbeatTtlMinutes >= 5
    && Number.isFinite((orphanGraceMinutes + heartbeatTtlMinutes) * 60_000)
    ? '' : 'managed process timing requires a valid clock, orphan grace >=30m and heartbeat TTL >=5m';
}

export function classifyManagedProcess(record, process, {
  nowMs = Date.now(), orphanGraceMinutes = 120, heartbeatTtlMinutes = 60, parentAlive,
} = {}) {
  const unknown = reason => ({ state: 'UNKNOWN', reason });
  if (!validProcess(record) || !sameManagedProcessIdentity(record, process)) return unknown('exact process identity is unavailable');
  const timingError = managedTimingError({ nowMs, orphanGraceMinutes, heartbeatTtlMinutes });
  if (timingError) return unknown(timingError);
  const claimedAt = nativeProcessStartMs(record.claimedAt);
  const lastHeartbeatAt = nativeProcessStartMs(record.lastHeartbeatAt);
  const releasedAt = nativeProcessStartMs(record.releasedAt);
  if (!Number.isFinite(claimedAt) || !Number.isFinite(lastHeartbeatAt)
    || claimedAt > nowMs || lastHeartbeatAt > nowMs || lastHeartbeatAt < claimedAt
    || (record.releasedAt && (!Number.isFinite(releasedAt) || releasedAt > nowMs || releasedAt < claimedAt))) {
    return unknown('managed lifecycle timestamps are invalid or inconsistent');
  }
  const graceMs = orphanGraceMinutes * 60_000, ttlMs = heartbeatTtlMinutes * 60_000;
  if (Number.isFinite(releasedAt)) {
    if (nowMs - releasedAt < graceMs) return { state: 'RELEASE_GRACE', reason: 'explicit release grace is still active' };
    return { state: 'PROVEN_ORPHAN', reason: 'exact registered process remained after explicit release grace' };
  }
  if (record.orphanPolicy === 'parent-exit' && record.parentPid <= 1) return unknown('parent-exit policy lacks a verifiable non-system parent PID');
  if (record.orphanPolicy === 'parent-exit' && nowMs - lastHeartbeatAt >= ttlMs + graceMs && parentAlive === false) {
    return { state: 'PROVEN_ORPHAN', reason: 'parent-exit policy, stale heartbeat, and orphan grace are all proven' };
  }
  if (nowMs - lastHeartbeatAt >= ttlMs) return unknown('heartbeat is stale without sufficient orphan proof');
  return { state: 'ACTIVE', reason: 'fresh managed process heartbeat' };
}
