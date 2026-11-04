import path from 'node:path';
import { resourceWeightForWorkload } from './resource-weight.mjs';

export const ANDROID_HEAVY_OPERATIONS = Object.freeze([
  'boot',
  'build',
  'install',
  'ui-test',
]);
export const ANDROID_HEAVY_LANE = 'ios-heavy';
export const ANDROID_HEAVY_QUEUED_EXIT = 75;
export const DEFAULT_ANDROID_HEAVY_HEARTBEAT_SECONDS = 300;

export function androidWorkload(operation) {
  const workloadKind = operation === 'boot'
    ? 'android-emulator-boot'
    : operation === 'ui-test'
      ? 'android-instrumentation'
      : 'android-build';
  return { workloadKind, resourceWeight: resourceWeightForWorkload(workloadKind) };
}

export function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function positiveInteger(value, name) {
  const parsed = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${name} must be a positive safe integer`);
  return parsed;
}

export function safeString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

export function basename(value) {
  return path.basename(String(value || '')).replace(/\.(?:cmd|bat|exe)$/i, '') || 'unknown';
}

export function errorText(error) {
  return error instanceof Error ? error.message || error.name : String(error || 'unknown error');
}

export function genericError(kind) {
  return `${kind} response was unavailable or invalid; execution was not started`;
}

export function boundedError(value, fallback) {
  const text = safeString(value, fallback).replace(/[\r\n]+/g, ' ').trim();
  return text ? text.slice(0, 300) : fallback;
}

export function normalizeJsonResponse(value, kind) {
  if (!isRecord(value)) return {
    ok: false,
    status: 'fail',
    error: genericError(kind),
  };
  return { ok: true, value };
}

export function laneResultSafe(result) {
  const normalized = normalizeJsonResponse(result, 'lane admission');
  if (!normalized.ok) return normalized;
  const value = normalized.value;
  return {
    ok: true,
    value: {
      command: safeString(value.command),
      status: safeString(value.status),
      state: safeString(value.state),
      applied: value.applied === true,
      startAllowed: value.startAllowed === true,
      reason: boundedError(value.reason, ''),
      error: boundedError(value.error, ''),
      resourceCapacity: Number.isSafeInteger(value.resourceCapacity?.recheckMs)
        && value.resourceCapacity.recheckMs > 0 && value.resourceCapacity.recheckMs <= 2_147_483_647
        ? { recheckMs: value.resourceCapacity.recheckMs } : undefined,
    },
  };
}

export function leaseResultSafe(result, command) {
  const normalized = normalizeJsonResponse(result, `Android lease ${command}`);
  if (!normalized.ok) return normalized;
  const value = normalized.value;
  return {
    ok: true,
    value: {
      command: safeString(value.command, command),
      status: safeString(value.status),
      applied: value.applied === true,
      reason: boundedError(value.reason, ''),
      error: boundedError(value.error, ''),
      lease: isRecord(value.lease) ? {
        projectId: safeString(value.lease.projectId),
        taskId: safeString(value.lease.taskId),
        avdName: safeString(value.lease.avdName),
        serial: safeString(value.lease.serial),
      } : undefined,
    },
  };
}

export function childResultSafe(child) {
  return {
    exitCode: Number.isInteger(child?.exitCode) ? child.exitCode : null,
    signal: safeString(child?.signal),
    error: boundedError(child?.error, ''),
  };
}

export function outputResult(result) {
  const safe = {
    command: 'android-heavy-run',
    operation: result.operation,
    status: result.status,
    applied: result.applied === true,
    started: result.started === true,
    executed: result.executed === true,
    exitCode: result.exitCode,
    child: childResultSafe(result.child),
    executable: result.executable,
    argumentCount: result.argumentCount,
    laneClaim: result.laneClaim,
    laneRelease: result.laneRelease,
    leaseClaim: result.leaseClaim,
    leaseRelease: result.leaseRelease,
    heartbeatFailures: result.heartbeatFailures || [],
    heartbeatCount: result.heartbeatCount || 0,
    profile: result.profile,
    reason: result.reason,
    error: result.error,
  };
  return JSON.parse(JSON.stringify(safe, (_key, value) => value === undefined ? undefined : value));
}
