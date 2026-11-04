export const DASHBOARD_SNAPSHOT_SCHEMA_VERSION = 1;
export const ATTEMPT_KEY_PREFIX_LENGTH = 12;

// Thresholds that govern alerts are loaded from the template repo
// config.json `idleResourceMaintenance` section (see references plan §2.4);
// the values below are last-resort copies used only when that file cannot be
// read, and the snapshot exposes `thresholds.source` so consumers can tell.
export const DASHBOARD_THRESHOLD_DEFAULTS = Object.freeze({
  executionLaneWatchdogIntervalMinutes: 1,
  heavyLaneReadyReservationMinutes: 3,
  simulatorLeaseHeartbeatTtlMinutes: 60,
  managedProcessHeartbeatTtlMinutes: 60,
  managedProcessOrphanGraceMinutes: 120,
  taskArtifactHeartbeatTtlMinutes: 60,
  taskArtifactOrphanGraceMinutes: 240,
  taskArtifactReclaimGraceMinutes: 240,
  taskArtifactAuditFreePercentWarn: 15,
  memoryPressureFreeWarnPercent: 15,
});

const THRESHOLD_KEYS = Object.freeze(Object.keys(DASHBOARD_THRESHOLD_DEFAULTS));

// Dashboard-owned tuning knobs (not device thresholds; see plan §4.3).
export const DASHBOARD_TUNING = Object.freeze({
  readyReservationExpiringSeconds: 60,
  watchdogSilentMultiplier: 5,
  bridgeDeliveryIdleMinutes: 10,
  queueAgingHours: 6,
  // The watchdog heartbeats active lane entries every cycle; three missed
  // cycles is the "stale" definition used by the heartbeat-stale alert.
  laneHeartbeatStaleMultiplier: 3,
  recentTerminalLimit: 8,
  queuedPreviewLimit: 5,
});

export function attemptKeyPrefix(attemptKey, length = ATTEMPT_KEY_PREFIX_LENGTH) {
  return String(attemptKey || '').slice(0, length);
}

export function terminalIdentityKey(entry) {
  return `${entry.lane}|${entry.projectId}|${entry.taskId}|${entry.attemptId || entry.attemptKey}|${entry.dependencyDigest || ''}`;
}

export function terminalAttemptMetrics(attempts = []) {
  const ordered = [...attempts].sort((left, right) => Date.parse(left.finishedAt) - Date.parse(right.finishedAt));
  const canonical = [];
  const seen = new Set();
  for (const attempt of ordered) {
    const key = terminalIdentityKey(attempt);
    if (seen.has(key)) continue;
    seen.add(key);
    canonical.push(attempt);
  }
  const attemptsByTask = new Map();
  for (const attempt of canonical) {
    const key = `${attempt.lane}|${attempt.projectId}|${attempt.taskId}`;
    attemptsByTask.set(key, (attemptsByTask.get(key) || 0) + 1);
  }
  const count = (outcome) => canonical.filter((attempt) => attempt.outcome === outcome).length;
  return {
    executedSuccess: count('passed'),
    executedFailure: count('failed'),
    blocked: count('blocked'),
    cancellation: count('cancelled'),
    retryChurn: [...attemptsByTask.values()].reduce((sum, value) => sum + Math.max(0, value - 1), 0),
    duplicateTerminalEvents: attempts.length - canonical.length,
    supersededAttempts: canonical.filter((attempt) => attempt.supersededByAttemptId).length,
    canonicalAttempts: canonical,
  };
}

export function timestampMs(value) {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function waitingSeconds(now, iso) {
  const ms = timestampMs(iso);
  return Number.isFinite(ms) ? Math.max(0, Math.round((now.getTime() - ms) / 1000)) : null;
}

export function expiresInSeconds(now, iso) {
  const ms = timestampMs(iso);
  return Number.isFinite(ms) ? Math.max(0, Math.round((ms - now.getTime()) / 1000)) : null;
}

export function heartbeatFresh(lastHeartbeatAt, ttlMinutes, now) {
  const ms = timestampMs(lastHeartbeatAt);
  return Number.isFinite(ms) && ms <= now.getTime() && now.getTime() - ms <= ttlMinutes * 60_000;
}

export function dashboardThresholds(config) {
  const section = config?.available ? config.value?.idleResourceMaintenance : null;
  if (!section || typeof section !== 'object' || Array.isArray(section)) {
    return { source: 'defaults', values: { ...DASHBOARD_THRESHOLD_DEFAULTS } };
  }
  const values = {};
  for (const key of THRESHOLD_KEYS) {
    const value = section[key];
    const numeric = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
    values[key] = Number.isFinite(numeric) && numeric > 0 ? numeric : DASHBOARD_THRESHOLD_DEFAULTS[key];
  }
  return { source: 'config', values };
}
