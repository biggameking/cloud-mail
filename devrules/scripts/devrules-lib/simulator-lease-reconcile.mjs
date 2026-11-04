import { snapshotSimulatorOwners } from './simulator-lease-owner.mjs';
import { summarizeSimulatorLeaseOwnership } from './simulator-lease-ownership.mjs';
import { isRecord, nonEmpty, parsedTimestamp, timestamp, sameProjectId, migrateSimulatorLeaseRegistry, normalizedMinutes, evidenceFor, SCHEMA_VERSION, SIMULATOR_LEASE_STATES, DEFAULT_HEARTBEAT_TTL_MINUTES, DEFAULT_REUSE_GRACE_MINUTES, DEFAULT_ORPHAN_GRACE_MINUTES } from './simulator-lease-contract.mjs';

function normalizeSimulatorInventory(input) {
  if (Array.isArray(input)) return { available: true, devices: input.map(normalizeSimulatorDevice) };
  if (!isRecord(input)) return { available: false, devices: [] };
  const source = Array.isArray(input.devices) ? input.devices : Array.isArray(input.entries) ? input.entries : Array.isArray(input.inventory) ? input.inventory : [];
  return { available: input.available === true || (input.available !== false && source.length > 0), devices: source.map(normalizeSimulatorDevice) };
}

function normalizeSimulatorDevice(device) {
  return {
    udid: String(device?.udid ?? device?.id ?? ''),
    name: String(device?.name ?? ''),
    deviceFamily: String(device?.deviceFamily ?? ''),
    state: String(device?.state ?? device?.deviceState ?? ''),
    isAvailable: device?.isAvailable !== false && device?.available !== false,
  };
}

const UUID_PATTERN = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

function normalizeOwner(owner) {
  const args = String(owner?.args ?? owner?.commandLine ?? owner?.command ?? '');
  const explicit = [...(Array.isArray(owner?.udids) ? owner.udids : []), owner?.udid]
    .map((value) => String(value || '').toUpperCase()).filter(Boolean);
  const discovered = (args.match(UUID_PATTERN) || []).map((value) => value.toUpperCase());
  const udids = [...new Set([...explicit, ...discovered])];
  const numericPid = Number(owner?.pid ?? owner?.processId ?? owner?.ownerPid);
  return {
    pid: Number.isInteger(numericPid) && numericPid >= 0 ? numericPid : null,
    startedAt: String(owner?.startedAt ?? owner?.ownerStartedAt ?? owner?.startTime ?? ''),
    projectId: String(owner?.projectId ?? owner?.ownerProjectId ?? ''),
    projectIds: Array.isArray(owner?.projectIds) ? owner.projectIds.map(String).filter(Boolean) : [],
    taskId: String(owner?.taskId ?? owner?.ownerTaskId ?? ''),
    taskIds: Array.isArray(owner?.taskIds) ? owner.taskIds.map(String).filter(Boolean) : [],
    scope: String(owner?.scope ?? (udids.length ? 'targeted' : 'unknown')),
    udids,
  };
}

function normalizeOwnerInventory(input) {
  if (Array.isArray(input)) return { available: true, owners: input.map(normalizeOwner) };
  if (!isRecord(input)) return { available: false, owners: [] };
  const source = Array.isArray(input.owners) ? input.owners : Array.isArray(input.processes) ? input.processes : Array.isArray(input.entries) ? input.entries : [];
  return {
    available: input.available === true || (input.available !== false && (Array.isArray(input.owners) || Array.isArray(input.processes) || Array.isArray(input.entries))),
    owners: source.map(normalizeOwner),
  };
}

function normalizeTaskEntry(entry) {
  return {
    projectId: String(entry?.projectId ?? ''),
    taskId: String(entry?.taskId ?? ''),
    state: String(entry?.state ?? ''),
    lastHeartbeatAt: String(entry?.lastHeartbeatAt ?? ''),
    activatedAt: String(entry?.activatedAt ?? ''),
    requestedAt: String(entry?.requestedAt ?? ''),
    parkedReason: String(entry?.parkedReason ?? ''),
  };
}

function normalizeTaskInventory(input) {
  if (input === undefined || input === null) return { available: false, entries: [], terminalAttempts: [] };
  if (Array.isArray(input)) return { available: true, entries: input.map(normalizeTaskEntry), terminalAttempts: [] };
  if (!isRecord(input)) return { available: false, entries: [], terminalAttempts: [] };
  const entries = Array.isArray(input.entries) ? input.entries : [];
  const terminalAttempts = Array.isArray(input.terminalAttempts) ? input.terminalAttempts : [];
  return {
    available: input.available === true || (input.available !== false && (Array.isArray(input.entries) || Array.isArray(input.terminalAttempts))),
    entries: entries.map(normalizeTaskEntry),
    terminalAttempts: terminalAttempts.map((entry) => ({
      projectId: String(entry?.projectId ?? ''),
      taskId: String(entry?.taskId ?? ''),
      outcome: String(entry?.outcome ?? ''),
      finishedAt: String(entry?.finishedAt ?? ''),
    })),
  };
}

function taskLivenessForLease(lease, taskInventory, { nowMs, heartbeatTtlMinutes, orphanGraceMinutes }) {
  if (!taskInventory.available) return {
    state: 'unknown',
    protects: true,
    reason: 'execution-lane inventory is unavailable',
  };
  const entries = taskInventory.entries.filter((entry) => (
    sameProjectId(entry.projectId, lease.projectId) && entry.taskId === lease.taskId
  ));
  const terminalAttempts = taskInventory.terminalAttempts.filter((entry) => (
    sameProjectId(entry.projectId, lease.projectId) && entry.taskId === lease.taskId
  ));
  const liveEntries = entries.filter((entry) => ['active', 'queued', 'ready'].includes(entry.state));
  const freshnessWindowMs = (heartbeatTtlMinutes + orphanGraceMinutes) * 60_000;
  const classifyLiveEntry = (entry) => {
    const activityMs = parsedTimestamp(entry.lastHeartbeatAt)
      ?? parsedTimestamp(entry.activatedAt)
      ?? parsedTimestamp(entry.requestedAt);
    if (activityMs === null) return {
      state: 'unknown',
      protects: true,
      reason: `execution-lane attempt is ${entry.state} but has no valid activity timestamp`,
    };
    if (activityMs !== null && nowMs < activityMs + freshnessWindowMs) return {
      state: entry.state,
      protects: true,
      reason: `execution-lane attempt is ${entry.state} with a fresh activity record`,
    };
    return {
      state: `${entry.state}-stale`,
      protects: false,
      reason: `execution-lane attempt is ${entry.state} but its activity record exceeded the heartbeat TTL plus orphan grace`,
    };
  };
  const freshLiveEntry = liveEntries
    .map(classifyLiveEntry)
    .find((entry) => entry.protects);
  if (freshLiveEntry) return freshLiveEntry;
  if (liveEntries.length > 0) return classifyLiveEntry(liveEntries[0]);
  const parkedEntry = entries.find((entry) => entry.state === 'parked');
  if (parkedEntry) return {
    state: 'parked',
    protects: false,
    reason: parkedEntry.parkedReason || 'execution-lane attempt is parked',
  };
  if (terminalAttempts.length > 0) return {
    state: 'terminal',
    protects: false,
    reason: `execution-lane recorded ${terminalAttempts[0].outcome || 'terminal'} attempt`,
  };
  return {
    state: 'unobserved',
    protects: false,
    reason: 'no active execution-lane attempt was found for the lease owner',
  };
}

function reconcileOptions(options = {}, nowArg) {
  const now = nowArg instanceof Date ? nowArg : new Date(nowArg ?? options.now ?? Date.now());
  if (!Number.isFinite(now.getTime())) throw new Error('now must be a valid Date');
  const simulator = normalizeSimulatorInventory(options.simulatorInventory ?? options.deviceInventory ?? options.devices);
  const owners = normalizeOwnerInventory(options.ownerInventory ?? options.processInventory ?? options.controllerInventory ?? options.owners);
  return {
    now,
    hostBootId: String(options.hostBootId ?? options.bootId ?? options.sessionEpoch ?? ''),
    sessionEpoch: String(options.sessionEpoch ?? options.hostBootId ?? options.bootId ?? ''),
    simulator,
    owners,
    taskInventory: normalizeTaskInventory(options.taskInventory ?? options.executionLaneRegistry ?? options.executionLaneEntries),
    heartbeatTtlMinutes: normalizedMinutes(options.heartbeatTtlMinutes, DEFAULT_HEARTBEAT_TTL_MINUTES, 'heartbeatTtlMinutes'),
    reuseGraceMinutes: normalizedMinutes(options.reuseGraceMinutes, DEFAULT_REUSE_GRACE_MINUTES, 'reuseGraceMinutes'),
    orphanGraceMinutes: normalizedMinutes(options.orphanGraceMinutes, DEFAULT_ORPHAN_GRACE_MINUTES, 'orphanGraceMinutes'),
  };
}

function reconcileLease(lease, context) {
  const {
    now, hostBootId, sessionEpoch, simulator, owners, taskInventory,
    heartbeatTtlMinutes, reuseGraceMinutes, orphanGraceMinutes,
  } = context;
  const nowMs = now.getTime();
  const exactDevices = simulator.devices.filter((device) => device.udid.toUpperCase() === lease.udid.toUpperCase());
  const exactDevice = exactDevices[0] || null;
  const exactDeviceObserved = Boolean(exactDevice);
  const exactDeviceBooted = exactDevices.some((device) => device.state === 'Booted' && device.isAvailable !== false);
  const ownerView = snapshotSimulatorOwners(owners.owners, lease);
  const heartbeatMs = parsedTimestamp(lease.lastHeartbeatAt);
  const claimedMs = parsedTimestamp(lease.claimedAt);
  const releaseMs = parsedTimestamp(lease.releasedAt);
  const reservationMs = parsedTimestamp(lease.manualReservedUntil);
  const reservationActive = reservationMs !== null && reservationMs > nowMs && !lease.releasedAt;
  const hostRebooted = nonEmpty(hostBootId) && nonEmpty(lease.hostBootId) && hostBootId !== lease.hostBootId;
  const completeAbsence = simulator.available && owners.available && !exactDeviceBooted && ownerView.targeted.length === 0 && ownerView.unresolved.length === 0;
  const taskLiveness = taskLivenessForLease(lease, taskInventory, {
    nowMs,
    heartbeatTtlMinutes,
    orphanGraceMinutes,
  });
  const exactDeviceShutdown = exactDevice?.state === 'Shutdown' && exactDevice.isAvailable !== false;
  const completeOrphanAbsence = completeAbsence && exactDeviceShutdown && taskInventory.available;
  const lastActivityMs = heartbeatMs ?? claimedMs;
  const orphanEligibleAtMs = lastActivityMs === null
    ? null
    : lastActivityMs + (heartbeatTtlMinutes + orphanGraceMinutes) * 60_000;
  const evidence = (kind, extra = {}) => evidenceFor({
    kind, now, lease, hostBootId, previousHostBootId: lease.hostBootId || '',
    simulatorInventoryAvailable: simulator.available, processInventoryAvailable: owners.available,
    exactDeviceObserved, exactDeviceBooted, exactOwnerCount: ownerView.targeted.length,
    unresolvedOwnerCount: ownerView.unresolved.length, ...extra,
  });
  const base = {
    projectId: lease.projectId, taskId: lease.taskId, udid: lease.udid, lease,
    evidence: null, recoveryEvidence: null, state: SIMULATOR_LEASE_STATES.UNKNOWN,
    leaseState: SIMULATOR_LEASE_STATES.UNKNOWN, reason: '', hostRebooted, canReuse: false, plan: null,
    ownerSummary: ownerView.summary, taskLiveness,
  };
  if (reservationActive) return { ...base, state: SIMULATOR_LEASE_STATES.MANUAL_RESERVED, leaseState: SIMULATOR_LEASE_STATES.MANUAL_RESERVED, reason: 'the exact Simulator is reserved for manual use', evidence: evidence('manual-reservation') };
  if (exactDevices.length > 1 || ownerView.conflictingPid) return { ...base, reason: 'current inventory conflicts with the stored exact UDID or owner identity', evidence: evidence('identity-conflict') };
  if (hostRebooted && !lease.releasedAt && completeAbsence) {
    const interrupted = {
      ...lease, hostBootId, sessionEpoch: sessionEpoch || hostBootId, lastHeartbeatAt: timestamp(now),
      manualReservedUntil: '', reclaimAfterManualReservation: false, releasedAt: timestamp(now),
      state: SIMULATOR_LEASE_STATES.INTERRUPTED,
      recoveryEvidence: evidence('host-reboot-interrupted'),
    };
    const plan = {
      kind: 'simulator.lease-interrupt', action: 'release-project-slot', projectId: lease.projectId,
      taskId: lease.taskId, udid: lease.udid, previousHostBootId: lease.hostBootId || '', hostBootId,
      ownerPid: lease.ownerPid ?? null,
      reason: 'host boot/session changed and complete simctl/process inventories prove the old Simulator owner cannot still be active',
      evidence: interrupted.recoveryEvidence, lease: interrupted,
    };
    return { ...base, lease: interrupted, state: SIMULATOR_LEASE_STATES.INTERRUPTED, leaseState: SIMULATOR_LEASE_STATES.INTERRUPTED, reason: plan.reason, evidence: interrupted.recoveryEvidence, recoveryEvidence: interrupted.recoveryEvidence, plan };
  }
  if (ownerView.targeted.length > 0 && !ownerView.trusted) return { ...base, reason: 'an unresolved Simulator or Xcode automation owner targets the exact UDID', evidence: evidence('unresolved-owner') };
  if (ownerView.trusted) return { ...base, state: SIMULATOR_LEASE_STATES.ACTIVE, leaseState: SIMULATOR_LEASE_STATES.ACTIVE, reason: 'an exact project/task-owned Simulator controller is alive', evidence: evidence('active-owner-process') };
  if (hostRebooted && !lease.releasedAt) return { ...base, reason: 'host boot/session changed but complete absence evidence is unavailable or contradictory', evidence: evidence('reboot-evidence-unavailable') };
  const manualReservationExpired = lease.reclaimAfterManualReservation === true && reservationMs !== null && reservationMs <= nowMs && !lease.releasedAt;
  if (manualReservationExpired) {
    if (!completeAbsence) return { ...base, reason: 'manual reservation expired but exact runtime or complete absence evidence is unavailable', evidence: evidence('manual-reservation-expired-unknown') };
    const graceEnds = reservationMs + reuseGraceMinutes * 60_000;
    if (nowMs < graceEnds) return { ...base, state: SIMULATOR_LEASE_STATES.REUSE_GRACE, leaseState: SIMULATOR_LEASE_STATES.REUSE_GRACE, reason: `${Math.ceil((graceEnds - nowMs) / 60_000)} minute(s) remain after the manual reservation grace start`, evidence: evidence('manual-reservation-grace') };
    return { ...base, state: SIMULATOR_LEASE_STATES.PROVEN_INACTIVE, leaseState: SIMULATOR_LEASE_STATES.PROVEN_INACTIVE, reason: `manual reservation and ${reuseGraceMinutes}-minute reuse grace both expired with no exact runtime/controller`, evidence: evidence('manual-reservation-proven-inactive'), canReuse: true };
  }
  if (
    completeOrphanAbsence
    && !taskLiveness.protects
    && orphanEligibleAtMs !== null
    && nowMs >= orphanEligibleAtMs
  ) {
    const releasedAt = timestamp(now);
    const reason = `the exact Simulator is Shutdown, complete process/device evidence shows no owner, and the lease has been inactive beyond the ${heartbeatTtlMinutes}-minute heartbeat TTL plus ${orphanGraceMinutes}-minute orphan grace; only the resource slot is released and task state is unchanged`;
    const released = {
      ...lease,
      lastHeartbeatAt: releasedAt,
      manualReservedUntil: '',
      reclaimAfterManualReservation: false,
      releasedAt,
      state: SIMULATOR_LEASE_STATES.REUSE_GRACE,
      recoveryEvidence: {
        ...evidence('automatic-inactivity-release', {
          ownerTaskState: taskLiveness.state,
          reason,
        }),
        taskInventoryAvailable: taskInventory.available,
        taskLiveness: taskLiveness.state,
      },
    };
    const plan = {
      kind: 'simulator.lease-inactivity-recovery',
      action: 'release-project-slot',
      projectId: lease.projectId,
      taskId: lease.taskId,
      udid: lease.udid,
      reason,
      evidence: released.recoveryEvidence,
      lease: released,
    };
    return {
      ...base,
      lease: released,
      state: SIMULATOR_LEASE_STATES.REUSE_GRACE,
      leaseState: SIMULATOR_LEASE_STATES.REUSE_GRACE,
      reason,
      evidence: released.recoveryEvidence,
      recoveryEvidence: released.recoveryEvidence,
      plan,
    };
  }
  if (exactDeviceBooted && !lease.releasedAt) {
    if (heartbeatMs !== null && nowMs - heartbeatMs <= heartbeatTtlMinutes * 60_000) return { ...base, state: SIMULATOR_LEASE_STATES.ACTIVE, leaseState: SIMULATOR_LEASE_STATES.ACTIVE, reason: 'the exact Simulator is Booted and the lease heartbeat is fresh', evidence: evidence('active-heartbeat') };
    return { ...base, reason: 'the exact Simulator is Booted but the lease heartbeat is stale or invalid', evidence: evidence('stale-heartbeat-online') };
  }
  if (lease.releasedAt) {
    if (releaseMs === null) return { ...base, reason: 'the release timestamp is invalid', evidence: evidence('invalid-release') };
    if (!completeAbsence) return { ...base, reason: 'explicit release exists but current Simulator/process evidence is unavailable or contradictory', evidence: evidence('release-evidence-unavailable') };
    const graceEnds = releaseMs + reuseGraceMinutes * 60_000;
    if (nowMs < graceEnds) return { ...base, state: SIMULATOR_LEASE_STATES.REUSE_GRACE, leaseState: SIMULATOR_LEASE_STATES.REUSE_GRACE, reason: `${Math.ceil((graceEnds - nowMs) / 60_000)} minute(s) remain in the ${reuseGraceMinutes}-minute reuse grace`, evidence: evidence('reuse-grace') };
    return { ...base, state: SIMULATOR_LEASE_STATES.PROVEN_INACTIVE, leaseState: SIMULATOR_LEASE_STATES.PROVEN_INACTIVE, reason: `explicit release exceeded the ${reuseGraceMinutes}-minute reuse grace and no exact runtime/controller remains`, evidence: evidence('proven-inactive'), canReuse: true };
  }
  if (heartbeatMs !== null && nowMs - heartbeatMs <= heartbeatTtlMinutes * 60_000 && (!simulator.available || !owners.available)) return { ...base, state: SIMULATOR_LEASE_STATES.ACTIVE, leaseState: SIMULATOR_LEASE_STATES.ACTIVE, reason: 'the lease heartbeat is fresh; inventory is incomplete so no takeover is permitted', evidence: evidence('active-heartbeat-inventory-unavailable') };
  return { ...base, reason: 'heartbeat is stale or missing without explicit release; complete current evidence is required before recovery', evidence: evidence('unknown-stale-or-missing-evidence') };
}

/** Pure classification; callers apply the returned candidate under the file lock. */
export function reconcileSimulatorLeaseRegistry(registry, options = {}, nowArg = undefined) {
  const context = reconcileOptions(options, nowArg);
  const normalized = migrateSimulatorLeaseRegistry(registry, { now: context.now });
  const states = normalized.leases.map((lease) => {
    const state = reconcileLease(lease, context);
    return { ...state, recoveryEvidence: state.evidence };
  });
  const plans = states.map((entry) => entry.plan).filter(Boolean);
  const plannedLeases = normalized.leases.map((lease, index) => {
    const state = states[index];
    return state ? { ...state.lease, state: state.state, recoveryEvidence: state.evidence || lease.recoveryEvidence } : lease;
  });
  const knownUdids = new Set(normalized.leases.map((lease) => lease.udid.toUpperCase()));
  const unmanaged = context.simulator.devices.filter((device) => device.udid && !knownUdids.has(device.udid.toUpperCase())).map((device) => ({
    udid: device.udid, name: device.name, state: SIMULATOR_LEASE_STATES.UNKNOWN, leaseState: SIMULATOR_LEASE_STATES.UNKNOWN, reason: 'Simulator exists without an exact managed project lease',
  }));
  return {
    status: 'planned', hostBootId: context.hostBootId, sessionEpoch: context.sessionEpoch, now: timestamp(context.now), ownership: summarizeSimulatorLeaseOwnership(normalized.leases, options),
    states, unmanaged, plans, recoveryPlans: plans,
    applyAllowed: plans.length > 0 || normalized.schemaVersion !== registry.schemaVersion,
    reason: plans.length ? `${plans.length} iOS Simulator lease recovery plan(s) require apply-time lock/revalidation` : 'no automatic iOS Simulator lease recovery mutation is authorized by current evidence',
    registry: { ...normalized, schemaVersion: SCHEMA_VERSION, updatedAt: timestamp(context.now), leases: plannedLeases },
  };
}
