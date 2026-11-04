import path from 'node:path';

const DEFAULT_HEARTBEAT_TTL_MINUTES = 60;
const DEFAULT_ORPHAN_GRACE_MINUTES = 240;
const DEFAULT_RECLAIM_GRACE_MINUTES = 240;

export const TASK_ARTIFACT_LIFECYCLES = Object.freeze([
  'ephemeral',
  'reusable-cache',
  'evidence',
  'release',
  'migration-snapshot',
]);

export const TASK_ARTIFACT_STATES = Object.freeze([
  'ACTIVE',
  'RELEASE_GRACE',
  'PENDING_CONFIRMATION',
  'RECLAIM_GRACE',
  'RECLAIMABLE',
  'UNKNOWN',
]);

const LIFECYCLE_RELEASE_GRACE_MINUTES = Object.freeze({
  ephemeral: 240,
  'reusable-cache': 1440,
  evidence: 1440,
  release: 1440,
  'migration-snapshot': 1440,
});

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function parseTimestamp(value) {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function isTaskArtifactRecordShape(record) {
  return record
    && nonEmpty(record.projectId)
    && nonEmpty(record.taskId)
    && nonEmpty(record.artifactId)
    && nonEmpty(record.path)
    && nonEmpty(record.root)
    && nonEmpty(record.kind)
    && TASK_ARTIFACT_LIFECYCLES.includes(record.lifecycle)
    && Number.isFinite(record.requiredBytes) && record.requiredBytes > 0
    && Number.isFinite(record.reserveBytes) && record.reserveBytes > 0
    && Number.isInteger(record.ownerPid) && record.ownerPid > 1
    && nonEmpty(record.ownerName)
    && nonEmpty(record.claimedAt)
    && nonEmpty(record.lastHeartbeatAt)
    && record.rootIdentity && typeof record.rootIdentity === 'object'
    && (!record.ownerStartTime || typeof record.ownerStartTime === 'string')
    && (!record.releasedAt || typeof record.releasedAt === 'string')
    && (!record.retentionUntil || typeof record.retentionUntil === 'string')
    && (!record.retentionReason || typeof record.retentionReason === 'string')
    && (!record.reclaimConfirmedAt || typeof record.reclaimConfirmedAt === 'string')
    && (!record.cleanupPath || typeof record.cleanupPath === 'string')
    && (!record.cleanupStartedAt || typeof record.cleanupStartedAt === 'string')
    && (!record.releaseIdentity || typeof record.releaseIdentity === 'object')
    && (!record.reclaimIdentity || typeof record.reclaimIdentity === 'object')
    && ['release-only', 'owner-exit'].includes(record.orphanPolicy || 'release-only');
}

export function sameTaskArtifactOwnerIdentity(record, owner) {
  return owner
    && record.ownerPid === owner.pid
    && path.basename(record.ownerName).toLowerCase() === path.basename(owner.name).toLowerCase()
    && (!record.ownerStartTime || !owner.startTime || record.ownerStartTime === owner.startTime);
}

export function taskArtifactProjectIdentity(value) {
  return String(value || '').trim().toLowerCase();
}

export function sameReusableCacheIdentity(record, input) {
  return record?.lifecycle === 'reusable-cache'
    && taskArtifactProjectIdentity(record.projectId) === taskArtifactProjectIdentity(input.projectId)
    && record.artifactId === input.artifactId;
}

function postReleaseState(record, nowMs, reclaimGraceMinutes, reason) {
  const confirmedAt = parseTimestamp(record.reclaimConfirmedAt);
  if (!Number.isFinite(confirmedAt)) {
    return { state: 'PENDING_CONFIRMATION', reason: `${reason}; a separate reclaim confirmation is required` };
  }
  const graceMinutes = Math.max(DEFAULT_RECLAIM_GRACE_MINUTES, Number(reclaimGraceMinutes) || 0);
  if (nowMs - confirmedAt < graceMinutes * 60_000) {
    return { state: 'RECLAIM_GRACE', reason: 'reclaim confirmation grace is still active; the original path remains reusable' };
  }
  return { state: 'RECLAIMABLE', reason: `${reason}; the separate reclaim confirmation grace also elapsed` };
}

export function classifyTaskArtifact(record, owner, {
  nowMs = Date.now(),
  orphanGraceMinutes = DEFAULT_ORPHAN_GRACE_MINUTES,
  heartbeatTtlMinutes = DEFAULT_HEARTBEAT_TTL_MINUTES,
  reclaimGraceMinutes = DEFAULT_RECLAIM_GRACE_MINUTES,
} = {}) {
  if (!isTaskArtifactRecordShape(record)) return { state: 'UNKNOWN', reason: 'task artifact record is invalid' };
  const lifecycleFloor = LIFECYCLE_RELEASE_GRACE_MINUTES[record.lifecycle] || DEFAULT_ORPHAN_GRACE_MINUTES;
  const releaseGraceMs = Math.max(lifecycleFloor, Number(orphanGraceMinutes) || 0) * 60_000;
  const ttlMs = Math.max(1, Number(heartbeatTtlMinutes)) * 60_000;
  const releasedAt = parseTimestamp(record.releasedAt);
  if (Number.isFinite(releasedAt)) {
    const retentionUntil = parseTimestamp(record.retentionUntil);
    if (Number.isFinite(retentionUntil) && nowMs < retentionUntil) {
      return { state: 'RELEASE_GRACE', reason: `bounded retention remains active: ${record.retentionReason}` };
    }
    if (nowMs - releasedAt < releaseGraceMs) {
      return { state: 'RELEASE_GRACE', reason: `lifecycle release grace is still active (${releaseGraceMs / 60_000} minutes)` };
    }
    return postReleaseState(record, nowMs, reclaimGraceMinutes, 'explicit release protection elapsed');
  }
  if (sameTaskArtifactOwnerIdentity(record, owner)) return { state: 'ACTIVE', reason: 'exact registered owner process is active' };
  if (owner) return { state: 'UNKNOWN', reason: 'owner PID was reused by a different process identity' };
  const heartbeatAt = parseTimestamp(record.lastHeartbeatAt);
  if (
    record.orphanPolicy === 'owner-exit'
    && Number.isFinite(heartbeatAt)
    && nowMs - heartbeatAt >= ttlMs + releaseGraceMs
  ) {
    return postReleaseState(record, nowMs, reclaimGraceMinutes,
      'owner-exit policy, missing exact owner, stale heartbeat, and lifecycle release grace are proven');
  }
  return { state: 'UNKNOWN', reason: 'artifact was not explicitly released and owner-exit proof is incomplete' };
}

export const TASK_ARTIFACT_DEFAULTS = Object.freeze({
  heartbeatTtlMinutes: DEFAULT_HEARTBEAT_TTL_MINUTES,
  orphanGraceMinutes: DEFAULT_ORPHAN_GRACE_MINUTES,
  reclaimGraceMinutes: DEFAULT_RECLAIM_GRACE_MINUTES,
});
