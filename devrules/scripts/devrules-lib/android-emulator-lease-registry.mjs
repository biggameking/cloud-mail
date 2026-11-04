import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { nonEmpty, LEGACY_SCHEMA_VERSION, SCHEMA_VERSION, DEFAULT_REUSE_GRACE_MINUTES, ANDROID_EMULATOR_LEASE_STATES, timestamp, emptyRegistry, validRegistry, migrateAndroidEmulatorLeaseRegistry, requireFields, metadataFor, evidenceFor, normalizedMinutes, active, releasedProtected } from './android-emulator-lease-contract.mjs';
import { reconcileAndroidEmulatorLeaseRegistry } from './android-emulator-lease-reconcile.mjs';
export { ANDROID_EMULATOR_LEASE_SCHEMA_VERSION, ANDROID_EMULATOR_LEASE_STATES, migrateAndroidEmulatorLeaseRegistry } from './android-emulator-lease-contract.mjs';
export { reconcileAndroidEmulatorLeaseRegistry, reconcileAndroidEmulatorLeases, reconcileAndroidEmulatorLease, planAndroidEmulatorLeaseReconcile, planAndroidEmulatorLeaseReconciliation } from './android-emulator-lease-reconcile.mjs';

export function defaultAndroidEmulatorLeaseFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'android-emulator-leases.json');
}

export async function readAndroidEmulatorLeaseRegistry({ filePath = defaultAndroidEmulatorLeaseFile() } = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) return {
      available: false, filePath, registry: emptyRegistry(), migrationRequired: false,
      error: 'lease registry must be a regular file',
    };
    const registry = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const valid = registry?.schemaVersion === LEGACY_SCHEMA_VERSION
      ? validRegistry(registry, LEGACY_SCHEMA_VERSION)
      : registry?.schemaVersion === SCHEMA_VERSION && validRegistry(registry, SCHEMA_VERSION);
    if (!valid) return {
      available: false, filePath, registry: emptyRegistry(), migrationRequired: false,
      error: 'lease registry schema is invalid',
    };
    return {
      available: true,
      filePath,
      registry,
      migrationRequired: registry.schemaVersion === LEGACY_SCHEMA_VERSION,
      error: '',
    };
  } catch (error) {
    if (error?.code === 'ENOENT') return {
      available: true, filePath, registry: emptyRegistry(), migrationRequired: false, error: '',
    };
    return { available: false, filePath, registry: emptyRegistry(), migrationRequired: false, error: error.message || String(error) };
  }
}

function exactLease(registry, input) {
  return registry.leases.find((lease) => (
    (!input.avdName || lease.avdName === input.avdName)
    && (!input.serial || lease.serial === input.serial)
  ));
}

function leaseMatchesIdentity(lease, input) {
  return lease.projectId === input.projectId
    && lease.taskId === input.taskId
    && (!input.avdName || lease.avdName === input.avdName)
    && (!input.serial || lease.serial === input.serial);
}

function claimLease(registry, input, now) {
  requireFields(input, ['projectId', 'taskId', 'avdName', 'serial']);
  const timestampNow = timestamp(now);
  const reuseGraceMinutes = normalizedMinutes(input.reuseGraceMinutes, DEFAULT_REUSE_GRACE_MINUTES, 'reuseGraceMinutes');
  const leaseKind = input.leaseKind || 'persistent';
  if (!['persistent', 'disposable'].includes(leaseKind)) return { status: 'blocked', reason: 'leaseKind must be persistent or disposable', registry };
  const exactActive = active(registry).find((lease) => lease.avdName === input.avdName || lease.serial === input.serial);
  const protectedHistory = registry.leases.filter((lease) => (lease.avdName === input.avdName || lease.serial === input.serial)
    && releasedProtected(lease, now, reuseGraceMinutes));
  const reclaimOwnRelease = protectedHistory.length > 0
    && nonEmpty(input.hostBootId) && nonEmpty(input.sessionEpoch)
    && protectedHistory.every((lease) => leaseMatchesIdentity(lease, input)
      && lease.leaseKind === leaseKind && lease.hostBootId === input.hostBootId
      && lease.sessionEpoch === input.sessionEpoch
      && Number.isFinite(Date.parse(lease.releasedAt)) && Date.parse(lease.releasedAt) <= now.getTime());
  const sameOwner = exactActive && leaseMatchesIdentity(exactActive, input);
  if (exactActive && !sameOwner) return { status: 'blocked', reason: `${exactActive.avdName}/${exactActive.serial} is already leased by ${exactActive.projectId}/${exactActive.taskId}`, registry };
  if (!exactActive && protectedHistory.length && !reclaimOwnRelease) {
    return { status: 'blocked', reason: `${protectedHistory[0].avdName}/${protectedHistory[0].serial} remains in ${reuseGraceMinutes}-minute reuse grace after release`, registry };
  }
  if (leaseKind === 'persistent') {
    const projectSlot = registry.leases.find((lease) => {
      if (lease.projectId !== input.projectId || lease.leaseKind !== 'persistent' || lease.avdName === input.avdName) return false;
      return active({ leases: [lease] }).length > 0 || releasedProtected(lease, now, reuseGraceMinutes);
    });
    if (projectSlot) return { status: 'blocked', reason: `project ${input.projectId} already owns persistent AVD ${projectSlot.avdName}`, registry };
  } else if (!nonEmpty(input.sourceAvdName) || input.sourceAvdName === input.avdName || !nonEmpty(input.disposableReason)) {
    return { status: 'blocked', reason: 'disposable lease requires a distinct sourceAvdName and disposableReason', registry };
  }
  if (sameOwner && exactActive.leaseKind !== leaseKind) return { status: 'blocked', reason: 'existing exact AVD lease kind does not match the claim', registry };
  const metadata = metadataFor(input, sameOwner ? exactActive : null);
  const lease = sameOwner ? {
    ...exactActive,
    ...metadata,
    lastHeartbeatAt: timestampNow,
    manualReservedUntil: '',
    reclaimAfterManualReservation: false,
    state: ANDROID_EMULATOR_LEASE_STATES.ACTIVE,
    recoveryEvidence: evidenceFor({ kind: 'claim-refresh', now, lease: { ...exactActive, ...metadata }, hostBootId: metadata.hostBootId }),
  } : {
    projectId: input.projectId,
    taskId: input.taskId,
    avdName: input.avdName,
    serial: input.serial,
    leaseKind,
    sourceAvdName: leaseKind === 'disposable' ? input.sourceAvdName : '',
    disposableReason: leaseKind === 'disposable' ? input.disposableReason : '',
    claimedAt: timestampNow,
    lastHeartbeatAt: timestampNow,
    manualReservedUntil: '',
    releasedAt: '',
    ...metadata,
    state: ANDROID_EMULATOR_LEASE_STATES.ACTIVE,
    reclaimAfterManualReservation: false,
    recoveryEvidence: evidenceFor({ kind: reclaimOwnRelease ? 'same-owner-reclaim' : 'claim', now, lease: { ...input, ...metadata }, hostBootId: metadata.hostBootId }),
  };
  return {
    status: 'planned',
    reason: sameOwner ? 'refreshed the existing exact Android Emulator lease' : 'claimed the exact Android Emulator boot session',
    lease,
    registry: {
      ...registry,
      schemaVersion: SCHEMA_VERSION,
      updatedAt: timestampNow,
      leases: sameOwner ? registry.leases.map((item) => item === exactActive ? lease : item) : [...registry.leases, lease],
    },
  };
}

function planAndroidEmulatorTaskReleaseMutation(registry, input, now) {
  requireFields(input, ['projectId', 'taskId']);
  const timestampNow = timestamp(now);
  const targets = active(registry).filter((lease) => leaseMatchesIdentity(lease, input));
  const targetSet = new Set(targets);
  const releasedLeases = targets.map((lease) => ({
    ...lease,
    lastHeartbeatAt: timestampNow,
    manualReservedUntil: '',
    reclaimAfterManualReservation: false,
    releasedAt: timestampNow,
    state: ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE,
    recoveryEvidence: evidenceFor({ kind: 'task-release', now, lease }),
  }));
  const releasedByLease = new Map(releasedLeases.map((lease, index) => [targets[index], lease]));
  return {
    status: 'planned',
    reason: targets.length ? `released ${targets.length} Android Emulator lease(s)` : 'no matching active Android Emulator lease',
    registry: {
      ...registry,
      schemaVersion: SCHEMA_VERSION,
      updatedAt: timestampNow,
      leases: registry.leases.map((lease) => targetSet.has(lease) ? releasedByLease.get(lease) : lease),
    },
    leases: releasedLeases,
    releasedLeases,
  };
}

function planAndroidEmulatorLeaseMutationV2(registry, command, input, now) {
  const normalized = migrateAndroidEmulatorLeaseRegistry(registry, { now });
  if (command === 'lease-reconcile') return reconcileAndroidEmulatorLeaseRegistry(normalized, input, now);
  if (command === 'lease-release-task') return planAndroidEmulatorTaskReleaseMutation(normalized, input, now);
  if (command === 'lease-claim') return claimLease(normalized, input, now);
  requireFields(input, ['projectId', 'taskId', 'avdName', 'serial']);
  const timestampNow = timestamp(now);
  const exact = active(normalized).find((lease) => lease.avdName === input.avdName || lease.serial === input.serial);
  const sameOwner = exact && leaseMatchesIdentity(exact, input);
  if (!sameOwner) return { status: 'blocked', reason: `no active exact Android Emulator lease is owned by ${input.projectId}/${input.taskId}`, registry: normalized };
  const metadata = metadataFor(input, exact);
  if (command === 'lease-heartbeat') {
    const lease = {
      ...exact,
      ...metadata,
      lastHeartbeatAt: timestampNow,
      manualReservedUntil: '',
      reclaimAfterManualReservation: false,
      state: ANDROID_EMULATOR_LEASE_STATES.ACTIVE,
      recoveryEvidence: evidenceFor({ kind: 'heartbeat', now, lease: { ...exact, ...metadata }, hostBootId: metadata.hostBootId }),
    };
    return { status: 'planned', reason: 'refreshed Android Emulator lease heartbeat', lease, registry: { ...normalized, updatedAt: timestampNow, leases: normalized.leases.map((item) => item === exact ? lease : item) } };
  }
  if (command === 'lease-reserve-manual') {
    const minutes = Number(input.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return { status: 'blocked', reason: 'manual reservation minutes must be an integer between 1 and 1440', registry: normalized };
    const lease = {
      ...exact,
      ...metadata,
      lastHeartbeatAt: timestampNow,
      manualReservedUntil: new Date(now.getTime() + minutes * 60_000).toISOString(),
      reclaimAfterManualReservation: true,
      state: ANDROID_EMULATOR_LEASE_STATES.MANUAL_RESERVED,
      recoveryEvidence: evidenceFor({ kind: 'manual-reservation', now, lease: { ...exact, ...metadata }, hostBootId: metadata.hostBootId }),
    };
    return { status: 'planned', reason: `reserved Android Emulator for manual use until ${lease.manualReservedUntil}`, lease, registry: { ...normalized, updatedAt: timestampNow, leases: normalized.leases.map((item) => item === exact ? lease : item) } };
  }
  if (command === 'lease-release') {
    const lease = {
      ...exact,
      ...metadata,
      lastHeartbeatAt: timestampNow,
      manualReservedUntil: '',
      reclaimAfterManualReservation: false,
      releasedAt: timestampNow,
      state: ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE,
      recoveryEvidence: evidenceFor({ kind: 'explicit-release', now, lease: { ...exact, ...metadata }, hostBootId: metadata.hostBootId }),
    };
    return { status: 'planned', reason: 'released the exact Android Emulator lease; shutdown remains independent', lease, registry: { ...normalized, updatedAt: timestampNow, leases: normalized.leases.map((item) => item === exact ? lease : item) } };
  }
  throw new Error(`unsupported Android Emulator lease command: ${command}`);
}

export function planAndroidEmulatorLeaseMutation(registry, command, input = {}, now = new Date()) {
  return planAndroidEmulatorLeaseMutationV2(registry, command, input, now);
}

export async function mutateAndroidEmulatorLeaseRegistry({
  command,
  input,
  filePath = defaultAndroidEmulatorLeaseFile(),
  apply = false,
  now = new Date(),
} = {}) {
  if (!command) throw new Error('command is required');
  const execute = async () => {
    const loaded = await readAndroidEmulatorLeaseRegistry({ filePath });
    if (!loaded.available) return { status: 'blocked', applied: false, filePath, reason: loaded.error, registry: loaded.registry };
    let result;
    try {
      result = planAndroidEmulatorLeaseMutation(loaded.registry, command, input || {}, now);
    } catch (error) {
      return { status: 'blocked', applied: false, filePath, reason: error.message || String(error), registry: loaded.registry };
    }
    if (!apply || result.status !== 'planned') return { ...result, applied: false, filePath };
    await atomicWriteFile(filePath, `${JSON.stringify(result.registry, null, 2)}\n`, { mode: 0o600 });
    return { ...result, status: 'pass', applied: true, filePath };
  };
  if (!apply) return execute();
  return withFileLock(`${filePath}.lock`, execute);
}
