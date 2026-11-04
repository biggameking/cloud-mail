

export const LEGACY_SCHEMA_VERSION = 1;

export const SCHEMA_VERSION = 2;

export const DEFAULT_HEARTBEAT_TTL_MINUTES = 60;

export const DEFAULT_REUSE_GRACE_MINUTES = 60;

export const ANDROID_EMULATOR_LEASE_SCHEMA_VERSION = SCHEMA_VERSION;

export const ANDROID_EMULATOR_LEASE_STATES = Object.freeze({
  ACTIVE: 'ACTIVE',
  MANUAL_RESERVED: 'MANUAL_RESERVED',
  REUSE_GRACE: 'REUSE_GRACE',
  PROVEN_INACTIVE: 'PROVEN_INACTIVE',
  UNKNOWN: 'UNKNOWN',
  INTERRUPTED: 'INTERRUPTED',
});

const LEASE_STATES = new Set(Object.values(ANDROID_EMULATOR_LEASE_STATES));

export function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function parsedTimestamp(value) {
  if (!nonEmpty(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function timestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('now must be a valid Date');
  return date.toISOString();
}

export function emptyRegistry() {
  return { schemaVersion: SCHEMA_VERSION, updatedAt: '', leases: [] };
}

function validOwnerPid(value) {
  return value === null || value === undefined || (Number.isInteger(value) && value >= 0);
}

export function validRecoveryEvidence(value) {
  if (!isRecord(value)) return false;
  if (value.kind !== undefined && !nonEmpty(value.kind)) return false;
  if (value.observedAt !== undefined && typeof value.observedAt !== 'string') return false;
  if (value.hostBootId !== undefined && typeof value.hostBootId !== 'string') return false;
  if (value.previousHostBootId !== undefined && typeof value.previousHostBootId !== 'string') return false;
  if (value.serial !== undefined && typeof value.serial !== 'string') return false;
  if (value.avdName !== undefined && typeof value.avdName !== 'string') return false;
  if (value.ownerPid !== undefined && !validOwnerPid(value.ownerPid)) return false;
  for (const key of ['adbInventoryAvailable', 'processInventoryAvailable', 'exactSerialObserved', 'exactAvdObserved']) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') return false;
  }
  if (value.exactProcessCount !== undefined && (!Number.isInteger(value.exactProcessCount) || value.exactProcessCount < 0)) return false;
  return true;
}

function validBaseLease(lease) {
  return lease
    && typeof lease.projectId === 'string' && lease.projectId.length > 0
    && typeof lease.taskId === 'string' && lease.taskId.length > 0
    && typeof lease.avdName === 'string' && lease.avdName.length > 0
    && typeof lease.serial === 'string' && lease.serial.length > 0
    && ['persistent', 'disposable'].includes(lease.leaseKind)
    && typeof lease.claimedAt === 'string'
    && typeof lease.lastHeartbeatAt === 'string'
    && typeof lease.releasedAt === 'string'
    && typeof lease.manualReservedUntil === 'string'
    && (lease.leaseKind !== 'disposable' || (
      nonEmpty(lease.sourceAvdName)
      && lease.sourceAvdName !== lease.avdName
      && nonEmpty(lease.disposableReason)
    ));
}

function validLease(lease, schemaVersion = SCHEMA_VERSION) {
  if (!validBaseLease(lease)) return false;
  if (schemaVersion === LEGACY_SCHEMA_VERSION) return true;
  if (typeof lease.hostBootId !== 'string' || typeof lease.sessionEpoch !== 'string') return false;
  if (!validOwnerPid(lease.ownerPid)) return false;
  if (lease.ownerStartedAt !== undefined && typeof lease.ownerStartedAt !== 'string') return false;
  if (!LEASE_STATES.has(lease.state)) return false;
  if (!validRecoveryEvidence(lease.recoveryEvidence)) return false;
  if (lease.reclaimAfterManualReservation !== undefined && typeof lease.reclaimAfterManualReservation !== 'boolean') return false;
  return true;
}

export function validRegistry(registry, schemaVersion = registry?.schemaVersion) {
  return isRecord(registry)
    && registry.schemaVersion === schemaVersion
    && typeof registry.updatedAt === 'string'
    && Array.isArray(registry.leases)
    && registry.leases.every((lease) => validLease(lease, schemaVersion));
}

function leaseStateFromLegacy(lease) {
  if (lease.releasedAt) return ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE;
  if (lease.manualReservedUntil) return ANDROID_EMULATOR_LEASE_STATES.MANUAL_RESERVED;
  return ANDROID_EMULATOR_LEASE_STATES.ACTIVE;
}

function migrationEvidence(lease, now) {
  return {
    kind: 'schema-v1-migration',
    observedAt: timestamp(now),
    sourceSchemaVersion: LEGACY_SCHEMA_VERSION,
    serial: lease.serial,
    avdName: lease.avdName,
  };
}

function normalizeV2Lease(lease, now) {
  const state = LEASE_STATES.has(lease.state) ? lease.state : leaseStateFromLegacy(lease);
  return {
    ...lease,
    hostBootId: typeof lease.hostBootId === 'string' ? lease.hostBootId : '',
    sessionEpoch: typeof lease.sessionEpoch === 'string' ? lease.sessionEpoch : '',
    ownerPid: validOwnerPid(lease.ownerPid) ? (lease.ownerPid ?? null) : null,
    ownerStartedAt: typeof lease.ownerStartedAt === 'string' ? lease.ownerStartedAt : '',
    state,
    reclaimAfterManualReservation: lease.reclaimAfterManualReservation === true
      || (Boolean(lease.manualReservedUntil) && !lease.releasedAt),
    recoveryEvidence: validRecoveryEvidence(lease.recoveryEvidence)
      ? lease.recoveryEvidence
      : migrationEvidence(lease, now),
  };
}

/**
 * Convert a v1 registry to v2 without guessing the current boot session.
 * Existing boot/session ownership is intentionally left blank until the next
 * exact claim/heartbeat supplies current evidence.
 */

export function migrateAndroidEmulatorLeaseRegistry(registry, { now = new Date() } = {}) {
  if (!validRegistry(registry, LEGACY_SCHEMA_VERSION)) {
    if (!validRegistry(registry, SCHEMA_VERSION)) throw new Error('lease registry schema is invalid');
    return {
      ...registry,
      schemaVersion: SCHEMA_VERSION,
      leases: registry.leases.map((lease) => normalizeV2Lease(lease, now)),
    };
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: registry.updatedAt,
    leases: registry.leases.map((lease) => normalizeV2Lease({
      ...lease,
      state: leaseStateFromLegacy(lease),
      recoveryEvidence: migrationEvidence(lease, now),
    }, now)),
  };
}

export function requireFields(input, fields) {
  for (const field of fields) {
    if (typeof input[field] !== 'string' || input[field].trim() === '') throw new Error(`${field} is required`);
  }
}

export function requireOwnerMetadata(input) {
  if (input.bootId !== undefined && typeof input.bootId !== 'string') throw new Error('bootId must be a string');
  if (input.ownerPid !== undefined && !validOwnerPid(input.ownerPid)) throw new Error('ownerPid must be a non-negative integer or null');
  if (input.ownerStartedAt !== undefined && typeof input.ownerStartedAt !== 'string') throw new Error('ownerStartedAt must be a string');
  if (input.hostBootId !== undefined && typeof input.hostBootId !== 'string') throw new Error('hostBootId must be a string');
  if (input.sessionEpoch !== undefined && typeof input.sessionEpoch !== 'string') throw new Error('sessionEpoch must be a string');
}

export function metadataFor(input, current = null) {
  requireOwnerMetadata(input);
  const hostBootId = input.hostBootId ?? input.bootId ?? current?.hostBootId ?? '';
  const sessionEpoch = input.sessionEpoch ?? input.bootId ?? current?.sessionEpoch ?? hostBootId;
  const ownerPid = input.ownerPid !== undefined ? input.ownerPid : (current?.ownerPid ?? null);
  const ownerStartedAt = input.ownerStartedAt !== undefined ? input.ownerStartedAt : (current?.ownerStartedAt || '');
  return { hostBootId, sessionEpoch, ownerPid: ownerPid ?? null, ownerStartedAt };
}

export function evidenceFor({ kind, now, lease, hostBootId = '', previousHostBootId = '', adbAvailable = false, processAvailable = false, exactSerialObserved = false, exactAvdObserved = false, exactProcessCount = 0 }) {
  return {
    kind,
    observedAt: timestamp(now),
    hostBootId,
    previousHostBootId,
    serial: lease.serial,
    avdName: lease.avdName,
    ownerPid: lease.ownerPid ?? null,
    adbInventoryAvailable: adbAvailable,
    processInventoryAvailable: processAvailable,
    exactSerialObserved,
    exactAvdObserved,
    exactProcessCount,
  };
}

export function normalizedMinutes(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) throw new Error(`${name} must be an integer between 1 and 1440`);
  return minutes;
}

export function active(registry) {
  return registry.leases.filter((lease) => (
    !lease.releasedAt
    && ![ANDROID_EMULATOR_LEASE_STATES.PROVEN_INACTIVE, ANDROID_EMULATOR_LEASE_STATES.INTERRUPTED].includes(lease.state)
  ));
}

export function releasedProtected(lease, now, reuseGraceMinutes) {
  if (!lease?.releasedAt) return false;
  const releasedAt = parsedTimestamp(lease.releasedAt);
  if (releasedAt === null) return true;
  return now.getTime() < releasedAt + reuseGraceMinutes * 60_000;
}
