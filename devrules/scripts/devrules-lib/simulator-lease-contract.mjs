export const LEGACY_SCHEMA_VERSION = 1;
export const SCHEMA_VERSION = 2;
export const DEFAULT_HEARTBEAT_TTL_MINUTES = 60;
export const DEFAULT_REUSE_GRACE_MINUTES = 60;
export const DEFAULT_ORPHAN_GRACE_MINUTES = 240;
export const DEVICE_FAMILIES = new Set(['iphone', 'ipad']);
export const LEASE_KINDS = new Set(['persistent', 'disposable']);

export const SIMULATOR_LEASE_SCHEMA_VERSION = SCHEMA_VERSION;
export const SIMULATOR_LEASE_STATES = Object.freeze({
  ACTIVE: 'ACTIVE',
  MANUAL_RESERVED: 'MANUAL_RESERVED',
  REUSE_GRACE: 'REUSE_GRACE',
  PROVEN_INACTIVE: 'PROVEN_INACTIVE',
  UNKNOWN: 'UNKNOWN',
  INTERRUPTED: 'INTERRUPTED',
});
export const LEASE_STATES = new Set(Object.values(SIMULATOR_LEASE_STATES));

export function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function normalizedUdid(value) {
  return String(value || '').trim().toUpperCase();
}

export function sameUdid(left, right) {
  const a = normalizedUdid(left);
  const b = normalizedUdid(right);
  return a.length > 0 && a === b;
}

export function sameProjectId(left, right) {
  return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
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

export function validOwnerPid(value) {
  return value === null || value === undefined || (Number.isInteger(value) && value >= 0);
}

export function validRecoveryEvidence(value) {
  if (!isRecord(value)) return false;
  if (value.kind !== undefined && !nonEmpty(value.kind)) return false;
  for (const key of ['observedAt', 'hostBootId', 'previousHostBootId', 'udid', 'deviceFamily', 'ownerTaskState', 'reason']) {
    if (value[key] !== undefined && typeof value[key] !== 'string') return false;
  }
  if (value.ownerPid !== undefined && !validOwnerPid(value.ownerPid)) return false;
  for (const key of ['simulatorInventoryAvailable', 'processInventoryAvailable', 'exactDeviceObserved', 'exactDeviceBooted']) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') return false;
  }
  for (const key of ['exactOwnerCount', 'unresolvedOwnerCount', 'sourceSchemaVersion']) {
    if (value[key] !== undefined && (!Number.isInteger(value[key]) || value[key] < 0)) return false;
  }
  return true;
}

export function validBaseLease(lease, schemaVersion) {
  const baseValid = isRecord(lease)
    && nonEmpty(lease.projectId)
    && nonEmpty(lease.taskId)
    && nonEmpty(lease.udid)
    && typeof lease.claimedAt === 'string'
    && typeof lease.lastHeartbeatAt === 'string'
    && (lease.deviceFamily === undefined || lease.deviceFamily === '' || DEVICE_FAMILIES.has(lease.deviceFamily))
    && (lease.leaseKind === undefined || LEASE_KINDS.has(lease.leaseKind))
    && (lease.sourceUdid === undefined || typeof lease.sourceUdid === 'string')
    && (lease.disposableReason === undefined || typeof lease.disposableReason === 'string')
    && (lease.deviceTypeIdentifier === undefined || typeof lease.deviceTypeIdentifier === 'string')
    && (lease.runtimeIdentifier === undefined || typeof lease.runtimeIdentifier === 'string');
  if (!baseValid) return false;
  if (schemaVersion === LEGACY_SCHEMA_VERSION) return true;
  return typeof lease.releasedAt === 'string'
    && typeof lease.manualReservedUntil === 'string'
    && typeof lease.hostBootId === 'string'
    && typeof lease.sessionEpoch === 'string'
    && validOwnerPid(lease.ownerPid)
    && (lease.ownerStartedAt === undefined || typeof lease.ownerStartedAt === 'string')
    && LEASE_STATES.has(lease.state)
    && validRecoveryEvidence(lease.recoveryEvidence)
    && (lease.reclaimAfterManualReservation === undefined || typeof lease.reclaimAfterManualReservation === 'boolean');
}

export function validLease(lease, schemaVersion) {
  if (!validBaseLease(lease, schemaVersion)) return false;
  if ((lease.leaseKind || 'persistent') !== 'disposable') return true;
  return nonEmpty(lease.sourceUdid)
    && !sameUdid(lease.sourceUdid, lease.udid)
    && nonEmpty(lease.disposableReason)
    && nonEmpty(lease.deviceTypeIdentifier)
    && nonEmpty(lease.runtimeIdentifier);
}

export function validRegistry(registry, schemaVersion = registry?.schemaVersion) {
  return isRecord(registry)
    && registry.schemaVersion === schemaVersion
    && typeof registry.updatedAt === 'string'
    && Array.isArray(registry.leases)
    && registry.leases.every((lease) => validLease(lease, schemaVersion));
}

export function leaseStateFromLegacy(lease) {
  if (lease.releasedAt) return SIMULATOR_LEASE_STATES.REUSE_GRACE;
  if (lease.manualReservedUntil) return SIMULATOR_LEASE_STATES.MANUAL_RESERVED;
  return SIMULATOR_LEASE_STATES.ACTIVE;
}

export function migrationEvidence(lease, now) {
  return {
    kind: 'schema-v1-migration',
    observedAt: timestamp(now),
    sourceSchemaVersion: LEGACY_SCHEMA_VERSION,
    udid: lease.udid,
    deviceFamily: lease.deviceFamily || '',
  };
}

export function normalizeV2Lease(lease, now) {
  const leaseKind = lease.leaseKind || 'persistent';
  const state = LEASE_STATES.has(lease.state) ? lease.state : leaseStateFromLegacy(lease);
  return {
    ...lease,
    deviceFamily: DEVICE_FAMILIES.has(lease.deviceFamily) ? lease.deviceFamily : '',
    leaseKind,
    sourceUdid: leaseKind === 'disposable' ? String(lease.sourceUdid || '') : '',
    disposableReason: leaseKind === 'disposable' ? String(lease.disposableReason || '') : '',
    deviceTypeIdentifier: leaseKind === 'disposable' ? String(lease.deviceTypeIdentifier || '') : '',
    runtimeIdentifier: leaseKind === 'disposable' ? String(lease.runtimeIdentifier || '') : '',
    claimedAt: String(lease.claimedAt || ''),
    lastHeartbeatAt: String(lease.lastHeartbeatAt || ''),
    manualReservedUntil: String(lease.manualReservedUntil || ''),
    releasedAt: String(lease.releasedAt || ''),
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

/** Convert a legacy registry without guessing the current host boot session. */
export function migrateSimulatorLeaseRegistry(registry, { now = new Date() } = {}) {
  if (validRegistry(registry, SCHEMA_VERSION)) {
    return {
      ...registry,
      schemaVersion: SCHEMA_VERSION,
      leases: registry.leases.map((lease) => normalizeV2Lease(lease, now)),
    };
  }
  if (!validRegistry(registry, LEGACY_SCHEMA_VERSION)) throw new Error('lease registry schema is invalid');
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: registry.updatedAt,
    leases: registry.leases.map((lease) => normalizeV2Lease(lease, now)),
  };
}

export function requireFields(input, fields) {
  for (const field of fields) {
    if (typeof input[field] !== 'string' || input[field].trim() === '') throw new Error(`${field} is required`);
  }
}

export function requireOwnerMetadata(input) {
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

export function evidenceFor({
  kind, now, lease, hostBootId = '', previousHostBootId = '', simulatorInventoryAvailable = false,
  processInventoryAvailable = false, exactDeviceObserved = false, exactDeviceBooted = false,
  exactOwnerCount = 0, unresolvedOwnerCount = 0, ownerTaskState = '', reason = '',
} = {}) {
  return {
    kind,
    observedAt: timestamp(now),
    hostBootId,
    previousHostBootId,
    udid: lease.udid,
    deviceFamily: lease.deviceFamily || '',
    ownerPid: lease.ownerPid ?? null,
    simulatorInventoryAvailable,
    processInventoryAvailable,
    exactDeviceObserved,
    exactDeviceBooted,
    exactOwnerCount,
    unresolvedOwnerCount,
    ...(ownerTaskState ? { ownerTaskState } : {}),
    ...(reason ? { reason } : {}),
  };
}

export function normalizedMinutes(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) throw new Error(`${name} must be an integer between 1 and 1440`);
  return minutes;
}
