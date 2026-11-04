import { requireOwnerMetadata, SCHEMA_VERSION, DEFAULT_HEARTBEAT_TTL_MINUTES, DEFAULT_REUSE_GRACE_MINUTES, ANDROID_EMULATOR_LEASE_STATES, isRecord, nonEmpty, parsedTimestamp, timestamp, validRecoveryEvidence, migrateAndroidEmulatorLeaseRegistry, evidenceFor, normalizedMinutes } from './android-emulator-lease-contract.mjs';

function sourceArray(input, keys) {
  for (const key of keys) if (Array.isArray(input?.[key])) return input[key];
  return [];
}

function normalizeAdbInventory(input) {
  if (Array.isArray(input)) return { available: true, entries: input.map(normalizeAdbEntry).filter((entry) => entry.serial || entry.avdName) };
  if (input instanceof Map) return { available: true, entries: [...input.entries()].map(([serial, avdName]) => normalizeAdbEntry({ serial, avdName })) };
  if (!isRecord(input)) return { available: false, entries: [] };
  let source = sourceArray(input, ['devices', 'entries', 'inventory']);
  if (!source.length && input.serialToAvd instanceof Map) {
    source = [...input.serialToAvd.entries()].map(([serial, avdName]) => ({ serial, avdName }));
  } else if (!source.length && isRecord(input.serialToAvd)) {
    source = Object.entries(input.serialToAvd).map(([serial, avdName]) => ({ serial, avdName }));
  }
  if (!source.length && !('available' in input) && !('error' in input)) {
    source = Object.entries(input).map(([serial, avdName]) => ({ serial, avdName }));
  }
  const available = input.available === true || (input.available !== false && source.length > 0);
  return { available, entries: source.map(normalizeAdbEntry).filter((entry) => entry.serial || entry.avdName) };
}

function normalizeAdbEntry(entry) {
  if (Array.isArray(entry)) return { serial: String(entry[0] || ''), avdName: String(entry[1] || ''), online: true };
  if (typeof entry === 'string') return { serial: entry, avdName: '', online: true };
  const state = String(entry?.state || entry?.deviceState || '').toLowerCase();
  return {
    serial: String(entry?.serial ?? entry?.deviceId ?? entry?.id ?? ''),
    avdName: String(entry?.avdName ?? entry?.avd ?? entry?.name ?? ''),
    online: entry?.online !== false && entry?.available !== false && !['offline', 'unknown', 'unauthorized'].includes(state),
    state,
  };
}

function normalizeProcessInventory(input) {
  if (Array.isArray(input)) return { available: true, processes: input.map(normalizeProcessEntry) };
  if (!isRecord(input)) return { available: false, processes: [] };
  const processes = sourceArray(input, ['processes', 'entries', 'inventory']).map(normalizeProcessEntry);
  return { available: input.available === true || (input.available !== false && (Array.isArray(input.processes) || Array.isArray(input.entries) || Array.isArray(input.inventory))), processes };
}

function normalizeProcessEntry(entry) {
  const serials = new Set();
  const avdNames = new Set();
  const addValues = (set, values) => {
    for (const value of Array.isArray(values) ? values : [values]) if (nonEmpty(String(value || ''))) set.add(String(value));
  };
  addValues(serials, entry?.serial);
  addValues(serials, entry?.serials);
  addValues(serials, entry?.targetSerial);
  addValues(serials, entry?.targetSerials);
  addValues(avdNames, entry?.avdName);
  addValues(avdNames, entry?.avdNames);
  addValues(avdNames, entry?.targetAvd);
  addValues(avdNames, entry?.targetAvdNames);
  const args = String(entry?.args ?? entry?.commandLine ?? entry?.command ?? '');
  const rawPid = entry?.pid ?? entry?.processId ?? entry?.ownerPid;
  const numericPid = Number(rawPid);
  const lanes = Array.isArray(entry?.lanes) ? entry.lanes.map((value) => String(value)) : [];
  return {
    pid: Number.isInteger(numericPid) && numericPid >= 0 ? numericPid : null,
    startedAt: String(entry?.startedAt ?? entry?.ownerStartedAt ?? entry?.startTime ?? ''),
    projectId: String(entry?.projectId ?? entry?.ownerProjectId ?? ''),
    taskId: String(entry?.taskId ?? entry?.ownerTaskId ?? ''),
    projectIds: Array.isArray(entry?.projectIds) ? entry.projectIds.map(String) : [],
    taskIds: Array.isArray(entry?.taskIds) ? entry.taskIds.map(String) : [],
    name: String(entry?.name ?? entry?.imageName ?? entry?.executable ?? ''),
    kind: String(entry?.kind ?? entry?.category ?? (lanes.includes('emulator') ? 'emulator' : lanes.includes('controller') ? 'controller' : '')),
    serials: [...serials],
    avdNames: [...avdNames],
    args,
  };
}

function argsContainExact(args, value) {
  if (!nonEmpty(value)) return false;
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[\\s=:/"'])${escaped}(?:$|[\\s,\\]}"'])`).test(args);
}

function processTargetMatches(process, lease) {
  const serialMatch = process.serials.includes(lease.serial) || argsContainExact(process.args, lease.serial);
  const avdMatch = process.avdNames.includes(lease.avdName) || argsContainExact(process.args, lease.avdName);
  const pidMatch = lease.ownerPid !== null && lease.ownerPid !== undefined && process.pid === lease.ownerPid;
  return { serialMatch, avdMatch, pidMatch, targets: serialMatch || avdMatch || pidMatch };
}

function processIsTrustedOwner(process, lease, target) {
  if (!target.targets) return false;
  if (process.kind === 'emulator' && process.avdNames.includes(lease.avdName)) return true;
  if (target.pidMatch) {
    if (nonEmpty(lease.ownerStartedAt) && nonEmpty(process.startedAt)) return lease.ownerStartedAt === process.startedAt;
    return true;
  }
  const projectMatch = process.projectId === lease.projectId || process.projectIds.includes(lease.projectId);
  const taskMatch = !process.taskId && process.taskIds.length === 0
    ? true
    : process.taskId === lease.taskId || process.taskIds.includes(lease.taskId);
  return projectMatch && taskMatch;
}

function processSnapshot(processes, lease) {
  const targeted = [];
  let trusted = false;
  let conflictingPid = false;
  for (const process of processes) {
    const target = processTargetMatches(process, lease);
    if (!target.targets) continue;
    targeted.push(process);
    if (target.pidMatch && nonEmpty(lease.ownerStartedAt) && nonEmpty(process.startedAt) && lease.ownerStartedAt !== process.startedAt) conflictingPid = true;
    if (processIsTrustedOwner(process, lease, target)) trusted = true;
  }
  return { targeted, trusted, conflictingPid };
}

function adbSnapshot(adb, lease) {
  const bySerial = adb.entries.filter((entry) => entry.serial === lease.serial);
  const byAvd = adb.entries.filter((entry) => entry.avdName === lease.avdName);
  const exact = bySerial.find((entry) => !entry.avdName || entry.avdName === lease.avdName) || null;
  const conflict = bySerial.some((entry) => entry.avdName && entry.avdName !== lease.avdName)
    || byAvd.some((entry) => entry.serial && entry.serial !== lease.serial);
  return { exact, conflict, runtimePresent: Boolean(exact?.online) };
}

function reconcileOptions(options = {}, nowArg) {
  requireOwnerMetadata(options);
  const now = nowArg instanceof Date ? nowArg : new Date(nowArg ?? options.now ?? Date.now());
  if (!Number.isFinite(now.getTime())) throw new Error('now must be a valid Date');
  const hostBootId = String(options.hostBootId ?? options.bootId ?? options.sessionEpoch ?? '');
  const adb = normalizeAdbInventory(options.adbInventory ?? options.currentAdbInventory ?? options.adbSerialToAvd ?? options.deviceInventory);
  const processes = normalizeProcessInventory(options.processInventory ?? options.emulatorProcessInventory ?? options.controllerInventory ?? options.processes);
  return {
    now,
    hostBootId,
    sessionEpoch: String(options.sessionEpoch ?? options.hostBootId ?? options.bootId ?? ''),
    adb,
    processes,
    heartbeatTtlMinutes: normalizedMinutes(options.heartbeatTtlMinutes, DEFAULT_HEARTBEAT_TTL_MINUTES, 'heartbeatTtlMinutes'),
    reuseGraceMinutes: normalizedMinutes(options.reuseGraceMinutes, DEFAULT_REUSE_GRACE_MINUTES, 'reuseGraceMinutes'),
  };
}

function reconcileLease(lease, context) {
  const {
    now, hostBootId, sessionEpoch, adb, processes, heartbeatTtlMinutes, reuseGraceMinutes,
  } = context;
  const nowMs = now.getTime();
  const adbView = adbSnapshot(adb, lease);
  const processView = processSnapshot(processes.processes, lease);
  const heartbeatMs = parsedTimestamp(lease.lastHeartbeatAt);
  const releaseMs = parsedTimestamp(lease.releasedAt);
  const reservationMs = parsedTimestamp(lease.manualReservedUntil);
  const reservationActive = reservationMs !== null && reservationMs > nowMs && !lease.releasedAt;
  const hostRebooted = nonEmpty(hostBootId) && nonEmpty(lease.hostBootId) && hostBootId !== lease.hostBootId;
  const evidence = (kind) => evidenceFor({
    kind,
    now,
    lease,
    hostBootId,
    previousHostBootId: lease.hostBootId || '',
    adbAvailable: adb.available,
    processAvailable: processes.available,
    exactSerialObserved: Boolean(adbView.exact),
    exactAvdObserved: Boolean(adbView.exact?.avdName === lease.avdName || adbView.exact?.serial === lease.serial),
    exactProcessCount: processView.targeted.length,
  });
  const base = {
    projectId: lease.projectId,
    taskId: lease.taskId,
    avdName: lease.avdName,
    serial: lease.serial,
    lease,
    evidence: null,
    state: ANDROID_EMULATOR_LEASE_STATES.UNKNOWN,
    leaseState: ANDROID_EMULATOR_LEASE_STATES.UNKNOWN,
    reason: '',
    hostRebooted,
    canReuse: false,
    plan: null,
  };
  if (reservationActive) {
    return { ...base, state: ANDROID_EMULATOR_LEASE_STATES.MANUAL_RESERVED, leaseState: ANDROID_EMULATOR_LEASE_STATES.MANUAL_RESERVED, reason: 'the exact AVD is reserved for manual use', evidence: evidence('manual-reservation'), canReuse: false };
  }
  if (processView.conflictingPid || adbView.conflict) {
    return { ...base, reason: 'current inventory conflicts with the stored exact PID, serial, or AVD mapping', evidence: evidence('identity-conflict'), canReuse: false };
  }
  if (hostRebooted && !lease.releasedAt && adb.available && processes.available && !adbView.runtimePresent && processView.targeted.length === 0) {
    const interruptedLease = {
      ...lease,
      hostBootId,
      sessionEpoch: sessionEpoch || hostBootId,
      lastHeartbeatAt: timestamp(now),
      manualReservedUntil: '',
      reclaimAfterManualReservation: false,
      releasedAt: timestamp(now),
      state: ANDROID_EMULATOR_LEASE_STATES.INTERRUPTED,
      recoveryEvidence: evidence('host-reboot-interrupted'),
    };
    const plan = {
      kind: 'android-emulator.lease-interrupt',
      action: 'release-project-slot',
      projectId: lease.projectId,
      taskId: lease.taskId,
      avdName: lease.avdName,
      serial: lease.serial,
      previousHostBootId: lease.hostBootId || '',
      hostBootId,
      ownerPid: lease.ownerPid ?? null,
      reason: 'host boot/session changed and complete current inventories prove the old emulator/controller cannot still be active',
      evidence: interruptedLease.recoveryEvidence,
      lease: interruptedLease,
    };
    return {
      ...base,
      lease: interruptedLease,
      state: ANDROID_EMULATOR_LEASE_STATES.INTERRUPTED,
      leaseState: ANDROID_EMULATOR_LEASE_STATES.INTERRUPTED,
      reason: plan.reason,
      evidence: interruptedLease.recoveryEvidence,
      plan,
      canReuse: false,
    };
  }
  if (processView.targeted.length > 0 && !processView.trusted) {
    return { ...base, reason: 'an unresolved emulator/controller process targets the exact AVD or serial', evidence: evidence('unresolved-controller'), canReuse: false };
  }
  if (processView.trusted) {
    return { ...base, state: ANDROID_EMULATOR_LEASE_STATES.ACTIVE, leaseState: ANDROID_EMULATOR_LEASE_STATES.ACTIVE, reason: 'an exact project-owned emulator/controller process is alive', evidence: evidence('active-owner-process'), canReuse: false };
  }
  if (hostRebooted && !lease.releasedAt) {
    return { ...base, reason: 'host boot/session changed but complete absence evidence is unavailable or contradictory', evidence: evidence('reboot-evidence-unavailable'), canReuse: false };
  }
  const manualReservationExpired = lease.reclaimAfterManualReservation === true
    && reservationMs !== null
    && reservationMs <= nowMs
    && !lease.releasedAt;
  if (manualReservationExpired) {
    if (!adb.available || !processes.available || adbView.runtimePresent) {
      return { ...base, reason: 'manual reservation expired but exact runtime or complete absence evidence is unavailable', evidence: evidence('manual-reservation-expired-unknown'), canReuse: false };
    }
    const graceEnds = reservationMs + reuseGraceMinutes * 60_000;
    if (nowMs < graceEnds) {
      return { ...base, state: ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE, leaseState: ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE, reason: `${Math.ceil((graceEnds - nowMs) / 60_000)} minute(s) remain after the manual reservation grace start`, evidence: evidence('manual-reservation-grace'), canReuse: false };
    }
    return { ...base, state: ANDROID_EMULATOR_LEASE_STATES.PROVEN_INACTIVE, leaseState: ANDROID_EMULATOR_LEASE_STATES.PROVEN_INACTIVE, reason: `manual reservation and ${reuseGraceMinutes}-minute reuse grace both expired with no exact runtime/controller`, evidence: evidence('manual-reservation-proven-inactive'), canReuse: true };
  }
  if (adbView.runtimePresent && !lease.releasedAt) {
    if (heartbeatMs !== null && nowMs - heartbeatMs <= heartbeatTtlMinutes * 60_000) {
      return { ...base, state: ANDROID_EMULATOR_LEASE_STATES.ACTIVE, leaseState: ANDROID_EMULATOR_LEASE_STATES.ACTIVE, reason: 'the exact AVD is online and the lease heartbeat is fresh', evidence: evidence('active-heartbeat'), canReuse: false };
    }
    return { ...base, reason: 'the exact AVD is online but the lease heartbeat is stale or invalid', evidence: evidence('stale-heartbeat-online'), canReuse: false };
  }
  if (lease.releasedAt) {
    if (releaseMs === null) return { ...base, reason: 'the release timestamp is invalid', evidence: evidence('invalid-release'), canReuse: false };
    if (adbView.runtimePresent) return { ...base, reason: 'explicit release does not prove the exact online emulator is inactive', evidence: evidence('released-runtime-present'), canReuse: false };
    if (!adb.available || !processes.available) return { ...base, reason: 'explicit release exists but current ADB/process evidence is unavailable', evidence: evidence('release-evidence-unavailable'), canReuse: false };
    const graceEnds = releaseMs + reuseGraceMinutes * 60_000;
    if (nowMs < graceEnds) {
      return { ...base, state: ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE, leaseState: ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE, reason: `${Math.ceil((graceEnds - nowMs) / 60_000)} minute(s) remain in the ${reuseGraceMinutes}-minute reuse grace`, evidence: evidence('reuse-grace'), canReuse: false };
    }
    return { ...base, state: ANDROID_EMULATOR_LEASE_STATES.PROVEN_INACTIVE, leaseState: ANDROID_EMULATOR_LEASE_STATES.PROVEN_INACTIVE, reason: `explicit release exceeded the ${reuseGraceMinutes}-minute reuse grace and no exact runtime/controller remains`, evidence: evidence('proven-inactive'), canReuse: true };
  }
  if (heartbeatMs !== null && nowMs - heartbeatMs <= heartbeatTtlMinutes * 60_000 && (!adb.available || !processes.available)) {
    return { ...base, state: ANDROID_EMULATOR_LEASE_STATES.ACTIVE, leaseState: ANDROID_EMULATOR_LEASE_STATES.ACTIVE, reason: 'the lease heartbeat is fresh; one or more inventories are unavailable so no takeover is permitted', evidence: evidence('active-heartbeat-inventory-unavailable'), canReuse: false };
  }
  return { ...base, reason: 'heartbeat is stale or missing without explicit release and no complete absence evidence exists', evidence: evidence('unknown-stale-or-missing-evidence'), canReuse: false };
}

/**
 * Purely classify exact project leases against current host evidence. The
 * returned registry is a candidate only; mutateAndroidEmulatorLeaseRegistry
 * applies it under the same file lock and atomic-write boundary as claims.
 */

export function reconcileAndroidEmulatorLeaseRegistry(registry, options = {}, nowArg = undefined, bootIdArg = undefined, nowPositional = undefined) {
  // Also accept the compact positional form
  // (registry, adbInventory, processInventory, hostBootId, now) for callers
  // collecting the two inventories independently.
  let reconcileInput = options;
  let effectiveNow = nowArg;
  if (arguments.length >= 4 && (Array.isArray(options) || options instanceof Map || isRecord(options))) {
    const hasNamedInventory = isRecord(options) && (
      'adbInventory' in options
      || 'currentAdbInventory' in options
      || 'processInventory' in options
      || 'hostBootId' in options
      || 'bootId' in options
      || 'sessionEpoch' in options
    );
    if (!hasNamedInventory) {
      reconcileInput = { adbInventory: options, processInventory: nowArg, hostBootId: bootIdArg };
      effectiveNow = nowPositional;
    }
  }
  const context = reconcileOptions(reconcileInput, effectiveNow);
  const normalized = migrateAndroidEmulatorLeaseRegistry(registry, { now: context.now });
  const states = normalized.leases.map((lease) => {
    const state = reconcileLease(lease, context);
    return { ...state, recoveryEvidence: state.evidence };
  });
  const plans = states.map((entry) => entry.plan).filter(Boolean);
  const plannedLeases = normalized.leases.map((lease, index) => {
    const state = states[index];
    if (!state) return lease;
    const shouldUpdate = state.lease !== lease || state.state !== lease.state || !validRecoveryEvidence(lease.recoveryEvidence);
    return shouldUpdate ? {
      ...state.lease,
      state: state.state,
      recoveryEvidence: state.evidence || lease.recoveryEvidence,
    } : lease;
  });
  const knownSerials = new Set(normalized.leases.map((lease) => lease.serial));
  const unmanaged = context.adb.entries
    .filter((entry) => entry.serial && !knownSerials.has(entry.serial))
    .map((entry) => ({
      serial: entry.serial,
      avdName: entry.avdName,
      state: ANDROID_EMULATOR_LEASE_STATES.UNKNOWN,
      leaseState: ANDROID_EMULATOR_LEASE_STATES.UNKNOWN,
      reason: 'online ADB serial has no exact managed project lease',
    }));
  return {
    status: 'planned',
    hostBootId: context.hostBootId,
    sessionEpoch: context.sessionEpoch,
    now: timestamp(context.now),
    states,
    leases: states,
    unmanaged,
    plans,
    plan: plans,
    actions: plans,
    recoveryPlans: plans,
    applyPlan: plans,
    applyAllowed: plans.length > 0,
    reason: plans.length
      ? `${plans.length} Android Emulator lease recovery plan(s) require apply-time lock/revalidation`
      : 'no automatic lease recovery mutation is authorized by current evidence',
    registry: {
      ...normalized,
      schemaVersion: SCHEMA_VERSION,
      updatedAt: timestamp(context.now),
      leases: plannedLeases,
    },
  };
}

// Compatibility aliases for callers that use the shorter/planner naming.

export const reconcileAndroidEmulatorLeases = reconcileAndroidEmulatorLeaseRegistry;

export const reconcileAndroidEmulatorLease = reconcileAndroidEmulatorLeaseRegistry;

export const planAndroidEmulatorLeaseReconcile = reconcileAndroidEmulatorLeaseRegistry;

export const planAndroidEmulatorLeaseReconciliation = reconcileAndroidEmulatorLeaseRegistry;
