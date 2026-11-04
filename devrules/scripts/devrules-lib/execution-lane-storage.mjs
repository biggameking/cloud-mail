import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { normalizeResourceWeight } from './resource-weight.mjs';

const SCHEMA_VERSION = 2;
const LEGACY_SCHEMA_VERSION = 1;
const ENTRY_STATES = new Set(['active', 'ready', 'queued', 'parked']);
const OUTCOMES = new Set(['passed', 'failed', 'blocked', 'cancelled']);
const WAKE_STATES = new Set(['armed', 'dispatching', 'dispatched', 'failed']);

export function defaultExecutionLaneFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'execution-lanes.json');
}

export function emptyExecutionLaneRegistry() {
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: '',
    nextSequence: 1,
    // ios-heavy capacity always comes from a live resource snapshot.
    capacities: {},
    entries: [],
    terminalAttempts: [],
  };
}

function validText(value) {
  return typeof value === 'string' && value.length > 0;
}

function validOptionalOneLine(value, maxLength) {
  return value === undefined
    || (typeof value === 'string'
      && value.length > 0
      && value.length <= maxLength
      && !value.includes('\n')
      && !value.includes('\r'));
}

function validPriority(priority) {
  return priority
    && Number.isInteger(priority.score) && priority.score >= 4 && priority.score <= 10
    && Number.isInteger(priority.bandRank) && priority.bandRank >= 10 && priority.bandRank <= 40
    && ['activity', 'manual'].includes(priority.source)
    && ['development', 'launched'].includes(priority.lifecycle)
    && typeof priority.band === 'string';
}

function validYieldRequest(request) {
  return request
    && validText(request.requestedAt)
    && validText(request.requesterProjectId)
    && validText(request.requesterTaskId)
    && validText(request.requesterAttemptKey)
    && validPriority(request.requesterPriority);
}

function validWakeTarget(value) {
  return value && value.surface === 'codex'
    && validText(value.sessionId)
    && path.isAbsolute(value.cwd)
    && path.isAbsolute(value.commandPath);
}

function validResourceWeight(value) {
  if (!Number.isFinite(Number(value)) || Number(value) < 0.1 || Number(value) > 4) return false;
  return normalizeResourceWeight(value) === Number(Number(value).toFixed(1));
}

function validWaiterIdentity(value) {
  return value
    && Number.isInteger(value.pid) && value.pid > 1
    && Number.isInteger(value.processGroupId) && value.processGroupId >= 0
    && validText(value.executable)
    && validText(value.claimedAt);
}

function validEntry(entry) {
  return entry
    && validText(entry.lane)
    && validText(entry.projectId)
    && validText(entry.taskId)
    && validText(entry.attemptKey)
    && (entry.attemptId === undefined || /^sha256:[a-f0-9]{64}$/.test(entry.attemptId))
    && (entry.dependencyDigest === undefined || /^sha256:[a-f0-9]{64}$/.test(entry.dependencyDigest))
    && validOptionalOneLine(entry.retryScope, 256)
    && validOptionalOneLine(entry.retryReason, 500)
    && (entry.supersededByAttemptId === undefined || /^sha256:[a-f0-9]{64}$/.test(entry.supersededByAttemptId))
    && ENTRY_STATES.has(entry.state)
    && Number.isInteger(entry.sequence) && entry.sequence > 0
    && validText(entry.requestedAt)
    && typeof entry.activatedAt === 'string'
    && typeof entry.readyAt === 'string'
    && typeof entry.lastHeartbeatAt === 'string'
    && (entry.resourceWeight === undefined || validResourceWeight(entry.resourceWeight))
    && (entry.resourceModel === undefined || entry.resourceModel === 'physical-concurrency-v1')
    && (entry.resourcePhase === undefined || (['starting', 'active', 'idle', 'unknown', 'released'].includes(entry.resourcePhase?.state) && Number.isFinite(Date.parse(entry.resourcePhase.observedAt)) && Number.isInteger(entry.resourcePhase.samples) && entry.resourcePhase.samples >= 0))
    && (entry.workloadKind === undefined || validText(entry.workloadKind))
    && (entry.waitMode === undefined || ['legacy', 'local', 'dispatch'].includes(entry.waitMode))
    && (entry.parkedReason === undefined || typeof entry.parkedReason === 'string')
    && (entry.processIdentity === undefined || (
      Number.isInteger(entry.processIdentity?.pid) && entry.processIdentity.pid > 0
      && Number.isInteger(entry.processIdentity?.processGroupId) && entry.processIdentity.processGroupId >= 0
      && validText(entry.processIdentity?.executable)
      && (entry.processIdentity.controllerPid === undefined || (
        Number.isInteger(entry.processIdentity.controllerPid) && entry.processIdentity.controllerPid > 0
        && validText(entry.processIdentity.controllerExecutable)
      ))
      && validText(entry.processIdentity?.boundAt)
    ))
    && (entry.waiterIdentity === undefined || validWaiterIdentity(entry.waiterIdentity))
    && (entry.projectRoot === undefined || entry.projectRoot === '' || path.isAbsolute(entry.projectRoot))
    && (entry.ownerProjectId === undefined || validText(entry.ownerProjectId))
    && (entry.workloadProjectId === undefined || validText(entry.workloadProjectId))
    && (entry.priority === undefined || validPriority(entry.priority))
    && (entry.yieldRequest === undefined || validYieldRequest(entry.yieldRequest))
    && (entry.reservationId === undefined || typeof entry.reservationId === 'string')
    && (entry.reservationExpiresAt === undefined || typeof entry.reservationExpiresAt === 'string')
    && (entry.wakeTarget === undefined || validWakeTarget(entry.wakeTarget))
    && (entry.wakeState === undefined || WAKE_STATES.has(entry.wakeState))
    && (entry.wakeDispatchAttemptId === undefined || typeof entry.wakeDispatchAttemptId === 'string')
    && (entry.wakeDispatchedAt === undefined || typeof entry.wakeDispatchedAt === 'string')
    && (entry.wakeError === undefined || typeof entry.wakeError === 'string')
    && (entry.lastWakeFailure === undefined || (
      validText(entry.lastWakeFailure?.failedAt) && typeof entry.lastWakeFailure.reason === 'string'
    ));
}

function validTerminalAttempt(entry) {
  return entry
    && validText(entry.lane)
    && validText(entry.projectId)
    && validText(entry.taskId)
    && validText(entry.attemptKey)
    && (entry.attemptId === undefined || /^sha256:[a-f0-9]{64}$/.test(entry.attemptId))
    && (entry.dependencyDigest === undefined || /^sha256:[a-f0-9]{64}$/.test(entry.dependencyDigest))
    && validOptionalOneLine(entry.retryScope, 256)
    && validOptionalOneLine(entry.retryReason, 500)
    && OUTCOMES.has(entry.outcome)
    && validText(entry.finishedAt);
}

function uniqueEntryIdentities(registry) {
  const sequences = new Set();
  const owners = new Set();
  for (const entry of registry.entries) {
    const owner = JSON.stringify([entry.lane, entry.projectId, entry.taskId]);
    if (entry.sequence >= registry.nextSequence || sequences.has(entry.sequence) || owners.has(owner)) return false;
    sequences.add(entry.sequence);
    owners.add(owner);
  }
  return true;
}

export function validExecutionLaneRegistry(registry) {
  return registry?.schemaVersion === SCHEMA_VERSION
    && Number.isInteger(registry.nextSequence) && registry.nextSequence > 0
    && registry.capacities && typeof registry.capacities === 'object'
    && !Array.isArray(registry.capacities)
    && Object.entries(registry.capacities).every(
      ([lane, capacity]) => validText(lane) && Number.isInteger(capacity) && capacity >= 1,
    )
    && Array.isArray(registry.entries) && registry.entries.every(validEntry)
    && uniqueEntryIdentities(registry)
    && Array.isArray(registry.terminalAttempts) && registry.terminalAttempts.every(validTerminalAttempt);
}

function migrateRegistry(registry) {
  if (registry?.schemaVersion === SCHEMA_VERSION) {
    return { registry, changed: false, fromSchemaVersion: SCHEMA_VERSION, reasons: [] };
  }
  if (registry?.schemaVersion !== LEGACY_SCHEMA_VERSION || !Array.isArray(registry.entries)) {
    return { registry, changed: false, fromSchemaVersion: registry?.schemaVersion ?? null, reasons: [] };
  }
  const entries = registry.entries.map((entry) => {
    const root = entry.projectRoot || entry.wakeTarget?.cwd || '';
    const ownerProjectId = root ? path.basename(path.normalize(root)) : entry.projectId;
    const workloadProjectId = ownerProjectId.toLowerCase() === entry.projectId.toLowerCase()
      ? undefined
      : entry.projectId;
    return { ...entry, ownerProjectId, ...(workloadProjectId ? { workloadProjectId } : {}) };
  });
  return {
    registry: { ...registry, schemaVersion: SCHEMA_VERSION, entries },
    changed: true,
    fromSchemaVersion: LEGACY_SCHEMA_VERSION,
    reasons: ['schema-v1-owner-workload-identity'],
  };
}

export async function readExecutionLaneRegistry({ filePath = defaultExecutionLaneFile() } = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { available: false, filePath, registry: emptyExecutionLaneRegistry(), error: 'execution lane registry must be a regular file' };
    }
    const migration = migrateRegistry(JSON.parse(await fs.readFile(filePath, 'utf8')));
    if (!validExecutionLaneRegistry(migration.registry)) {
      return { available: false, filePath, registry: emptyExecutionLaneRegistry(), error: 'execution lane registry schema is invalid' };
    }
    return { available: true, filePath, registry: migration.registry, migration, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return {
        available: true, filePath, registry: emptyExecutionLaneRegistry(),
        migration: { changed: false, fromSchemaVersion: SCHEMA_VERSION, reasons: [] }, error: '',
      };
    }
    return { available: false, filePath, registry: emptyExecutionLaneRegistry(), error: error.message || String(error) };
  }
}
