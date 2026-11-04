import crypto from 'node:crypto';
import path from 'node:path';
import { normalizeResourceWeight } from './resource-weight.mjs';
import { DEFAULT_READY_RESERVATION_MINUTES } from './execution-lane-queue.mjs';

export function normalizeWakeTarget(input) {
  const sessionId = String(input.wakeSessionId || '').trim();
  const cwd = String(input.wakeCwd || '').trim();
  const commandPath = String(input.wakeCommandPath || '').trim();
  if (!sessionId && !cwd && !commandPath) return undefined;
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(sessionId)) throw new Error('wakeSessionId must be a Codex UUID');
  if (!path.isAbsolute(cwd)) throw new Error('wakeCwd must be an absolute path');
  if (!path.isAbsolute(commandPath)) throw new Error('wakeCommandPath must be an absolute path');
  return { surface: 'codex', sessionId, cwd: path.normalize(cwd), commandPath: path.normalize(commandPath) };
}

export function readyLeaseMilliseconds(input) {
  const minutes = Number(input.readyReservationMinutes ?? DEFAULT_READY_RESERVATION_MINUTES);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 24 * 60) {
    throw new Error('readyReservationMinutes must be between 1 and 1440');
  }
  return Math.round(minutes * 60_000);
}

export function executionIdentityFields(identity, input, timestamp = new Date().toISOString()) {
  const root = input.projectRoot ? path.resolve(input.projectRoot) : '';
  const ownerProjectId = root ? path.basename(root) : identity.projectId;
  const waiterPid = Number(input.waiterPid ?? 0);
  const waiterProcessGroupId = Number(input.waiterProcessGroupId ?? 0);
  const waiterExecutable = String(input.waiterExecutable || '').trim();
  if (!Number.isSafeInteger(waiterPid) || waiterPid < 0 || waiterPid === 1) throw new Error('waiterPid must be 0 or an integer greater than 1');
  if (waiterPid > 0 && !waiterExecutable) throw new Error('waiterExecutable is required when waiterPid is supplied');
  if (!Number.isInteger(waiterProcessGroupId) || waiterProcessGroupId < 0) throw new Error('waiterProcessGroupId must be a non-negative integer');
  const waitMode = input.waitMode || (input.wakeSessionId ? 'dispatch' : 'legacy');
  if (!['legacy', 'local', 'dispatch'].includes(waitMode)) throw new Error('waitMode must be legacy, local, or dispatch');
  return {
    attemptId: identity.attemptId,
    dependencyDigest: identity.dependencyDigest,
    retryScope: identity.retryScope,
    ...(identity.retryReason ? { retryReason: identity.retryReason } : {}),
    ownerProjectId,
    ...(ownerProjectId.toLowerCase() === identity.projectId.toLowerCase() ? {} : { workloadProjectId: identity.projectId }),
    resourceWeight: normalizeResourceWeight(input.resourceWeight, 1),
    ...(input.resourceAdmission?.model === 'physical-concurrency-v1' ? { resourceModel: 'physical-concurrency-v1', admissionKind: input.resourceAdmission.admissionKind || 'normal' } : {}),
    workloadKind: String(input.workloadKind || 'legacy-heavy'),
    waitMode,
    ...(waiterPid > 0 ? {
      waiterIdentity: {
        pid: waiterPid,
        processGroupId: waiterProcessGroupId,
        executable: path.resolve(waiterExecutable),
        claimedAt: String(input.waiterClaimedAt || timestamp),
      },
    } : {}),
  };
}

export function requireText(input, key) {
  if (typeof input[key] !== 'string' || input[key].trim() === '') throw new Error(`${key} is required`);
  const value = input[key].trim();
  if (value.includes('\n') || value.includes('\r')) throw new Error(`${key} must be one line`);
  return value;
}

function optionalOneLine(input, key, fallback, maxLength) {
  if (input[key] === undefined || input[key] === null || input[key] === '') return fallback;
  if (typeof input[key] !== 'string') throw new Error(`${key} must be a string`);
  const value = input[key].trim();
  if (!value) return fallback;
  if (value.includes('\n') || value.includes('\r')) throw new Error(`${key} must be one line`);
  if (value.length > maxLength) throw new Error(`${key} must be at most ${maxLength} characters`);
  return value;
}

export function requireLane(input) {
  const lane = requireText(input, 'lane');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(lane)) {
    throw new Error('lane must use 1-64 letters, numbers, dots, underscores, or hyphens');
  }
  return lane;
}

export function requireIdentity(input) {
  const lane = requireLane(input);
  const projectId = requireText(input, 'projectId');
  const taskId = requireText(input, 'taskId');
  const attemptKey = requireText(input, 'attemptKey');
  if (attemptKey.length > 512) throw new Error('attemptKey must be at most 512 characters');
  const retryScope = optionalOneLine(input, 'retryScope', taskId, 256);
  const retryReason = optionalOneLine(input, 'retryReason', '', 500);
  const attemptId = String(input.attemptId || `sha256:${crypto.createHash('sha256').update(`${taskId}\0${attemptKey}`).digest('hex')}`);
  const dependencyDigest = String(input.dependencyDigest || `sha256:${crypto.createHash('sha256').update(attemptKey).digest('hex')}`);
  if (!/^sha256:[a-f0-9]{64}$/.test(attemptId)) throw new Error('attemptId must be a SHA-256 digest');
  if (!/^sha256:[a-f0-9]{64}$/.test(dependencyDigest)) throw new Error('dependencyDigest must be a SHA-256 digest');
  return {
    lane, projectId, taskId, attemptKey, attemptId, dependencyDigest, retryScope,
    ...(retryReason ? { retryReason } : {}),
  };
}

export function sameOwner(entry, identity) {
  return entry.lane === identity.lane
    && entry.projectId === identity.projectId
    && entry.taskId === identity.taskId;
}

export function sameRetryScope(entry, identity) {
  return (entry.retryScope || entry.taskId) === identity.retryScope;
}

export function sameAttempt(entry, identity) {
  if (!sameOwner(entry, identity)) return false;
  if (entry.attemptId || entry.dependencyDigest) {
    return entry.attemptId === identity.attemptId
      && entry.dependencyDigest === identity.dependencyDigest;
  }
  return entry.attemptKey === identity.attemptKey;
}

