import { DEVICE_FAMILIES, SCHEMA_VERSION, DEFAULT_HEARTBEAT_TTL_MINUTES, DEFAULT_REUSE_GRACE_MINUTES, DEFAULT_ORPHAN_GRACE_MINUTES, SIMULATOR_LEASE_STATES, nonEmpty, timestamp, sameUdid, sameProjectId, requireFields, requireOwnerMetadata, metadataFor, evidenceFor, migrateSimulatorLeaseRegistry } from './simulator-lease-contract.mjs';
import { defaultSimulatorLeaseFile, readSimulatorLeaseRegistry, withRegistryLock, writeRegistryUnlocked } from './simulator-lease-storage.mjs';
import { reconcileSimulatorLeaseRegistry } from './simulator-lease-reconcile.mjs';
import { summarizeSimulatorLeaseOwnership } from './simulator-lease-ownership.mjs';

export { SIMULATOR_LEASE_RELATIONS } from './simulator-lease-ownership.mjs';
export { SIMULATOR_LEASE_SCHEMA_VERSION, SIMULATOR_LEASE_STATES, migrateSimulatorLeaseRegistry } from './simulator-lease-contract.mjs';
export { defaultSimulatorLeaseFile, readSimulatorLeaseRegistry } from './simulator-lease-storage.mjs';
export { reconcileSimulatorLeaseRegistry } from './simulator-lease-reconcile.mjs';

function activeLeases(registry) {
  return registry.leases.filter((lease) => (
    !lease.releasedAt
    && ![SIMULATOR_LEASE_STATES.PROVEN_INACTIVE, SIMULATOR_LEASE_STATES.INTERRUPTED].includes(lease.state)
  ));
}

function exactActiveLease(registry, udid) {
  return activeLeases(registry).find((lease) => sameUdid(lease.udid, udid)) || null;
}

function leaseKind(lease) {
  return lease.leaseKind || 'persistent';
}

function leaseMatchesIdentity(lease, input) {
  return sameProjectId(lease.projectId, input.projectId)
    && lease.taskId === input.taskId
    && (!input.udid || sameUdid(lease.udid, input.udid));
}

function activeLeaseForProjectFamily(registry, projectId, deviceFamily, udid, requestedKind) {
  return activeLeases(registry).find((lease) => (
    sameProjectId(lease.projectId, projectId)
    && !sameUdid(lease.udid, udid)
    && (!lease.deviceFamily || lease.deviceFamily === deviceFamily)
    && leaseKind(lease) === requestedKind
  ));
}

function blockedClaim(registry, reason, errorCode, conflict) {
  return { status: 'blocked', reason, errorCode, conflict, registry };
}

function familyForUdid(familiesByUdid, udid) {
  const direct = familiesByUdid?.[udid];
  if (direct) return direct;
  const key = Object.keys(familiesByUdid || {}).find((candidate) => sameUdid(candidate, udid));
  return key ? familiesByUdid[key] : '';
}

function claimLease(registry, input, now) {
  requireFields(input, ['projectId', 'taskId', 'udid', 'deviceFamily']);
  if (!DEVICE_FAMILIES.has(input.deviceFamily)) return { status: 'blocked', reason: 'deviceFamily must be verified as iphone or ipad before claiming a Simulator', registry };
  const timestampNow = timestamp(now);
  const current = exactActiveLease(registry, input.udid);
  const sameOwner = current && leaseMatchesIdentity(current, input);
  if (current && !sameOwner) return blockedClaim(
    registry,
    `exact Simulator UDID ${input.udid} is already leased by ${current.projectId}/${current.taskId}; this blocks only that device resource, while independent same-project work remains parallel`,
    'exact-udid-conflict',
    {
      scope: 'exact-udid',
      udid: current.udid,
      owner: { projectId: current.projectId, taskId: current.taskId, leaseKind: leaseKind(current) },
    },
  );
  const requestedKind = input.sourceUdid ? 'disposable' : 'persistent';
  if ((requestedKind === 'disposable') !== Boolean(input.disposableReason)) return { status: 'blocked', reason: 'disposable lease requires both sourceUdid and disposableReason', registry };
  if (requestedKind === 'disposable' && (sameUdid(input.sourceUdid, input.udid) || !['sourceUdid', 'disposableReason', 'deviceTypeIdentifier', 'runtimeIdentifier'].every((field) => nonEmpty(input[field])))) return { status: 'blocked', reason: 'disposable lease lineage is incomplete or self-referential', registry };
  if (sameOwner && (
    leaseKind(current) !== requestedKind
    || (requestedKind === 'disposable' && (
      !sameUdid(current.sourceUdid, input.sourceUdid)
      || current.disposableReason !== input.disposableReason
      || current.deviceTypeIdentifier !== input.deviceTypeIdentifier
      || current.runtimeIdentifier !== input.runtimeIdentifier
    ))
  )) return { status: 'blocked', reason: 'existing exact-UDID lease lineage does not match the claim', registry };
  const projectLease = activeLeaseForProjectFamily(registry, input.projectId, input.deviceFamily, input.udid, requestedKind);
  if (projectLease) return blockedClaim(
    registry,
    `project ${input.projectId} device-profile capacity already owns ${requestedKind} ${input.deviceFamily} Simulator ${projectLease.udid} via ${projectLease.taskId}; one active Simulator per project, device family, and lease kind is allowed; this is a profile capacity limit, not a project-wide task mutex, so independent same-project source, build, docs, and other-resource work remains parallel`,
    'project-family-capacity',
    {
      scope: 'project-family-capacity',
      projectId: input.projectId,
      deviceFamily: input.deviceFamily,
      leaseKind: requestedKind,
      owner: { projectId: projectLease.projectId, taskId: projectLease.taskId, udid: projectLease.udid },
    },
  );
  const metadata = metadataFor(input, sameOwner ? current : null);
  const lease = sameOwner ? {
    ...current,
    ...metadata,
    deviceFamily: input.deviceFamily,
    lastHeartbeatAt: timestampNow,
    manualReservedUntil: '',
    reclaimAfterManualReservation: false,
    state: SIMULATOR_LEASE_STATES.ACTIVE,
    recoveryEvidence: evidenceFor({ kind: 'claim-refresh', now, lease: { ...current, ...metadata }, hostBootId: metadata.hostBootId }),
  } : {
    projectId: input.projectId,
    taskId: input.taskId,
    udid: input.udid,
    deviceFamily: input.deviceFamily,
    leaseKind: requestedKind,
    sourceUdid: requestedKind === 'disposable' ? input.sourceUdid : '',
    disposableReason: requestedKind === 'disposable' ? input.disposableReason : '',
    deviceTypeIdentifier: requestedKind === 'disposable' ? input.deviceTypeIdentifier : '',
    runtimeIdentifier: requestedKind === 'disposable' ? input.runtimeIdentifier : '',
    claimedAt: timestampNow,
    lastHeartbeatAt: timestampNow,
    manualReservedUntil: '',
    releasedAt: '',
    ...metadata,
    state: SIMULATOR_LEASE_STATES.ACTIVE,
    reclaimAfterManualReservation: false,
    recoveryEvidence: evidenceFor({ kind: 'claim', now, lease: { ...input, ...metadata }, hostBootId: metadata.hostBootId }),
  };
  return {
    status: 'planned',
    reason: sameOwner ? 'refreshed the existing exact iOS Simulator lease' : 'claimed the exact iOS Simulator resource; other same-project tasks remain independent',
    lease,
    registry: {
      ...registry,
      schemaVersion: SCHEMA_VERSION,
      updatedAt: timestampNow,
      leases: sameOwner ? registry.leases.map((item) => item === current ? lease : item) : [...registry.leases.filter((item) => !sameUdid(item.udid, input.udid)), lease],
    },
  };
}

function planSimulatorTaskReleaseMutation(registry, input, now) {
  requireFields(input, ['projectId', 'taskId']);
  const timestampNow = timestamp(now);
  const targets = activeLeases(registry).filter((lease) => leaseMatchesIdentity(lease, input));
  const targetSet = new Set(targets);
  const releasedLeases = targets.map((lease) => {
    const released = {
      ...lease,
      lastHeartbeatAt: timestampNow,
      manualReservedUntil: '',
      reclaimAfterManualReservation: false,
      releasedAt: timestampNow,
      state: SIMULATOR_LEASE_STATES.REUSE_GRACE,
    };
    return { ...released, recoveryEvidence: evidenceFor({ kind: 'task-release', now, lease: released }) };
  });
  const releasedByLease = new Map(releasedLeases.map((lease, index) => [targets[index], lease]));
  return {
    status: 'planned',
    reason: targets.length ? `project task ${input.projectId}/${input.taskId} released ${targets.length} Simulator lease(s); device maintenance remains independent` : `project task ${input.projectId}/${input.taskId} has no active Simulator lease to release`,
    registry: {
      ...registry,
      schemaVersion: SCHEMA_VERSION,
      updatedAt: timestampNow,
      leases: registry.leases.map((lease) => targetSet.has(lease) ? releasedByLease.get(lease) : lease),
    },
    releasedLeases,
  };
}

function planTerminalRecovery(registry, input, now) {
  requireFields(input, ['projectId', 'taskId', 'udid']);
  if (input.ownerState !== 'terminal') return { status: 'blocked', reason: 'lease-recover requires --owner-state terminal; an abandoned heartbeat is not terminal evidence', registry };
  if (!nonEmpty(input.recoveryReason)) return { status: 'blocked', reason: 'lease-recover requires a non-empty recovery reason', registry };
  const current = exactActiveLease(registry, input.udid);
  if (!current || !leaseMatchesIdentity(current, input)) return { status: 'blocked', reason: `no active exact lease owned by ${input.projectId}/${input.taskId} for ${input.udid}`, registry };
  const observed = input.recoveryEvidence;
  const requiredEvidence = observed && observed.simulatorInventoryAvailable === true && observed.processInventoryAvailable === true && observed.exactDeviceObserved === true && observed.exactDeviceBooted === false && observed.exactOwnerCount === 0 && observed.unresolvedOwnerCount === 0;
  if (!requiredEvidence) return { status: 'blocked', reason: 'lease-recover requires complete Simulator/process inventories, a non-Booted exact device, and zero targeted or unresolved owners', registry };
  const timestampNow = timestamp(now);
  const metadata = metadataFor(input, current);
  const lease = {
    ...current, ...metadata, lastHeartbeatAt: timestampNow, manualReservedUntil: '', reclaimAfterManualReservation: false,
    releasedAt: timestampNow, state: SIMULATOR_LEASE_STATES.REUSE_GRACE,
    recoveryEvidence: evidenceFor({
      kind: 'explicit-terminal-recovery', now, lease: { ...current, ...metadata }, hostBootId: metadata.hostBootId,
      previousHostBootId: current.hostBootId || '', simulatorInventoryAvailable: observed.simulatorInventoryAvailable,
      processInventoryAvailable: observed.processInventoryAvailable, exactDeviceObserved: observed.exactDeviceObserved,
      exactDeviceBooted: observed.exactDeviceBooted, exactOwnerCount: observed.exactOwnerCount,
      unresolvedOwnerCount: observed.unresolvedOwnerCount, ownerTaskState: 'terminal', reason: input.recoveryReason,
    }),
  };
  const plan = { kind: 'simulator.lease-terminal-recovery', action: 'release-project-slot', projectId: current.projectId, taskId: current.taskId, udid: current.udid, reason: input.recoveryReason, evidence: lease.recoveryEvidence, lease };
  return { status: 'planned', reason: 'terminal owner recovery recorded with complete exact-device absence evidence; reuse grace starts now', lease, recoveryPlan: plan, registry: { ...registry, schemaVersion: SCHEMA_VERSION, updatedAt: timestampNow, leases: registry.leases.map((item) => item === current ? lease : item) } };
}

export function planSimulatorLeaseMutation(registry, command, input = {}, now = new Date()) {
  const normalized = migrateSimulatorLeaseRegistry(registry, { now });
  if (command === 'lease-migrate-families') {
    const timestampNow = timestamp(now);
    const families = input.deviceFamiliesByUdid || {};
    const leases = normalized.leases.map((lease) => {
      const observed = familyForUdid(families, lease.udid);
      if (lease.deviceFamily && observed && lease.deviceFamily !== observed) throw new Error(`stored family for ${lease.udid} conflicts with simctl metadata`);
      return observed && DEVICE_FAMILIES.has(observed) ? { ...lease, deviceFamily: observed } : lease;
    });
    const unresolved = activeLeases({ ...normalized, leases }).filter((lease) => !DEVICE_FAMILIES.has(lease.deviceFamily));
    if (unresolved.length) return { status: 'blocked', reason: `active Simulator family is unresolved for ${unresolved.map((lease) => lease.udid).join(', ')}`, registry: normalized };
    const activeSlots = new Map();
    for (const lease of activeLeases({ ...normalized, leases })) {
      const slot = `${lease.projectId.toLowerCase()}/${lease.deviceFamily}/${leaseKind(lease)}`;
      const prior = activeSlots.get(slot);
      if (prior && prior.udid !== lease.udid) return { status: 'blocked', reason: `duplicate active project/device-family slot ${slot}: ${prior.udid}, ${lease.udid}`, registry: normalized };
      activeSlots.set(slot, lease);
    }
    return { status: 'planned', reason: `Simulator family metadata migrated for ${leases.filter((lease) => lease.deviceFamily).length} lease record(s)`, registry: { ...normalized, updatedAt: timestampNow, leases } };
  }
  if (command === 'lease-reconcile') return reconcileSimulatorLeaseRegistry(normalized, input, now);
  if (command === 'lease-recover') return planTerminalRecovery(normalized, input, now);
  if (command === 'lease-release-task') return planSimulatorTaskReleaseMutation(normalized, input, now);
  if (command === 'lease-claim') return claimLease(normalized, input, now);
  requireFields(input, ['projectId', 'taskId', 'udid']);
  const current = exactActiveLease(normalized, input.udid);
  if (!current || !leaseMatchesIdentity(current, input)) return { status: 'blocked', reason: `no active lease owned by ${input.projectId}/${input.taskId} for ${input.udid}`, registry: normalized };
  const timestampNow = timestamp(now);
  const metadata = metadataFor(input, current);
  if (command === 'lease-heartbeat') {
    const lease = { ...current, ...metadata, lastHeartbeatAt: timestampNow, manualReservedUntil: '', reclaimAfterManualReservation: false, state: SIMULATOR_LEASE_STATES.ACTIVE, recoveryEvidence: evidenceFor({ kind: 'heartbeat', now, lease: { ...current, ...metadata }, hostBootId: metadata.hostBootId }) };
    return { status: 'planned', reason: 'refreshed iOS Simulator lease heartbeat', lease, registry: { ...normalized, updatedAt: timestampNow, leases: normalized.leases.map((item) => item === current ? lease : item) } };
  }
  if (command === 'lease-reserve-manual') {
    const minutes = Number(input.manualReservationMinutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return { status: 'blocked', reason: 'manualReservationMinutes must be an integer between 1 and 1440', registry: normalized };
    const lease = { ...current, ...metadata, lastHeartbeatAt: timestampNow, manualReservedUntil: new Date(now.getTime() + minutes * 60_000).toISOString(), reclaimAfterManualReservation: true, state: SIMULATOR_LEASE_STATES.MANUAL_RESERVED, recoveryEvidence: evidenceFor({ kind: 'manual-reservation', now, lease: { ...current, ...metadata }, hostBootId: metadata.hostBootId }) };
    return { status: 'planned', reason: `manual verification reserved for ${minutes} minute(s)`, lease, registry: { ...normalized, updatedAt: timestampNow, leases: normalized.leases.map((item) => item === current ? lease : item) } };
  }
  if (command === 'lease-release') {
    const lease = { ...current, ...metadata, lastHeartbeatAt: timestampNow, manualReservedUntil: '', reclaimAfterManualReservation: false, releasedAt: timestampNow, state: SIMULATOR_LEASE_STATES.REUSE_GRACE, recoveryEvidence: evidenceFor({ kind: 'explicit-release', now, lease: { ...current, ...metadata }, hostBootId: metadata.hostBootId }) };
    return { status: 'planned', reason: 'explicitly released the exact iOS Simulator lease; shutdown remains independent', lease, registry: { ...normalized, updatedAt: timestampNow, leases: normalized.leases.map((item) => item === current ? lease : item) } };
  }
  throw new Error(`unsupported Simulator lease command: ${command}`);
}

export async function runSimulatorLeaseCommand({
  command, apply = false, filePath = defaultSimulatorLeaseFile(), projectId = '', taskId = '', udid = '', deviceFamily = '',
  sourceUdid = '', disposableReason = '', deviceTypeIdentifier = '', runtimeIdentifier = '', deviceFamiliesByUdid = {},
  manualReservationMinutes = 60, heartbeatTtlMinutes = DEFAULT_HEARTBEAT_TTL_MINUTES, reuseGraceMinutes = DEFAULT_REUSE_GRACE_MINUTES, orphanGraceMinutes = DEFAULT_ORPHAN_GRACE_MINUTES,
  hostBootId = '', sessionEpoch = '', ownerPid = null, ownerStartedAt = '', ownerState = '', recoveryReason = '', recoveryEvidence = null,
  simulatorInventory = null, ownerInventory = null, taskInventory = null, now = new Date(),
} = {}) {
  const input = { projectId, taskId, udid, deviceFamily, sourceUdid, disposableReason, deviceTypeIdentifier, runtimeIdentifier, deviceFamiliesByUdid, manualReservationMinutes, heartbeatTtlMinutes, reuseGraceMinutes, orphanGraceMinutes, hostBootId, sessionEpoch, ownerPid, ownerStartedAt, ownerState, recoveryReason, recoveryEvidence, simulatorInventory, ownerInventory, taskInventory };
  const ownershipFor = (leases) => summarizeSimulatorLeaseOwnership(leases, input);
  const current = await readSimulatorLeaseRegistry({ filePath });
  if (!current.available) return { command, status: 'fail', applied: false, filePath, error: current.error, ownership: ownershipFor([]), leases: [] };
  let normalized;
  try { normalized = migrateSimulatorLeaseRegistry(current.registry, { now }); }
  catch (error) { return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), ownership: ownershipFor([]), leases: [] }; }
  if (command === 'lease-status') return { command, status: 'report', applied: false, filePath, schemaVersion: normalized.schemaVersion, migrationRequired: current.migrationRequired, ownership: ownershipFor(normalized.leases), leases: normalized.leases };
  let planned;
  try { planned = planSimulatorLeaseMutation(normalized, command, input, now); }
  catch (error) { return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), ownership: ownershipFor(normalized.leases), leases: normalized.leases }; }
  if (planned.status === 'blocked') return { command, status: 'fail', applied: false, filePath, error: planned.reason, errorCode: planned.errorCode || null, conflict: planned.conflict || null, ownership: ownershipFor(normalized.leases), leases: normalized.leases };
  if (!apply) return {
    command, status: 'dry-run', applied: false, filePath, reason: planned.reason, lease: planned.lease,
    releasedLeases: planned.releasedLeases || [], recoveryPlans: planned.recoveryPlans || (planned.recoveryPlan ? [planned.recoveryPlan] : []),
    states: planned.states || [], ownership: ownershipFor(planned.registry?.leases || normalized.leases),
    leases: planned.registry?.leases || normalized.leases,
  };
  try {
    return await withRegistryLock(filePath, async () => {
      const fresh = await readSimulatorLeaseRegistry({ filePath });
      if (!fresh.available) throw new Error(fresh.error);
      const freshRegistry = migrateSimulatorLeaseRegistry(fresh.registry, { now });
      const freshPlan = planSimulatorLeaseMutation(freshRegistry, command, input, now);
      if (freshPlan.status === 'blocked') {
        const error = new Error(freshPlan.reason);
        error.errorCode = freshPlan.errorCode || null;
        error.conflict = freshPlan.conflict || null;
        throw error;
      }
      await writeRegistryUnlocked(filePath, freshPlan.registry);
      return {
        command, status: 'pass', applied: true, filePath, reason: freshPlan.reason, lease: freshPlan.lease,
        releasedLeases: freshPlan.releasedLeases || [], recoveryPlans: freshPlan.recoveryPlans || (freshPlan.recoveryPlan ? [freshPlan.recoveryPlan] : []),
        states: freshPlan.states || [], ownership: ownershipFor(freshPlan.registry.leases),
        leases: freshPlan.registry.leases,
      };
    });
  } catch (error) {
    return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), errorCode: error.errorCode || null, conflict: error.conflict || null, ownership: ownershipFor(normalized.leases), leases: normalized.leases };
  }
}
