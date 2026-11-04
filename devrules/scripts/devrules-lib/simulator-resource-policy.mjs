const DEFAULT_SOFT_TARGET = 3;

export function parseMemoryPressureFreePercent(output) {
  const match = String(output || '').match(/System-wide memory free percentage:\s*([0-9]+(?:\.[0-9]+)?)%/i);
  return match ? Number(match[1]) : null;
}

export function summarizeMemoryPressure({
  samples = [],
  warningPercent = 15,
  requiredSamples = 5,
  explicitLagObserved = false,
  source = 'unavailable',
} = {}) {
  const validSamples = samples.filter((value) => Number.isFinite(value));
  const reliable = validSamples.length >= requiredSamples;
  const sustained = reliable
    && validSamples.slice(-requiredSamples).every((value) => value <= warningPercent);
  const warningSamples = validSamples.slice(-requiredSamples).filter((value) => value <= warningPercent).length;
  const lagCorroborated = explicitLagObserved === true
    && reliable
    && warningSamples >= Math.ceil(requiredSamples / 2);
  const pressure = sustained || lagCorroborated;
  return {
    source,
    samples: validSamples,
    requiredSamples,
    warningPercent,
    reliable,
    sustained,
    warningSamples,
    lagCorroborated,
    explicitLagObserved: explicitLagObserved === true,
    pressure,
    reason: sustained
      ? `${requiredSamples} reliable memory-pressure samples <= ${warningPercent}%`
      : lagCorroborated
        ? 'simulator lag is corroborated by reliable memory-pressure evidence'
        : explicitLagObserved === true
          ? 'simulator lag was observed but reliable pressure evidence did not corroborate it'
        : reliable
          ? 'reliable memory-pressure samples are healthy'
          : 'reliable memory-pressure samples unavailable',
  };
}

function bootedDevices(devices) {
  return devices.filter((device) => device.state === 'Booted' && device.isAvailable !== false);
}

function normalizedUdid(value) {
  return String(value || '').trim().toUpperCase();
}

function sameUdid(left, right) {
  const a = normalizedUdid(left);
  const b = normalizedUdid(right);
  return a.length > 0 && a === b;
}

function sameProjectId(left, right) {
  return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
}

function ownerTargetUdids(owner, devices) {
  const explicitUdids = Array.isArray(owner?.udids)
    ? owner.udids.map(normalizedUdid).filter(Boolean)
    : [];
  if (explicitUdids.length > 0) return explicitUdids;
  const args = String(owner?.args || '').toUpperCase();
  return devices.map((device) => normalizedUdid(device?.udid)).filter((udid) => udid && args.includes(udid));
}

function ownerBelongsToProject(owner, projectId = '') {
  if (!projectId) return true;
  if (owner?.projectId) return sameProjectId(owner.projectId, projectId);
  const projectIds = Array.isArray(owner?.projectIds)
    ? owner.projectIds.map((value) => String(value || '')).filter(Boolean)
    : [];
  return projectIds.length === 0 || projectIds.some((value) => sameProjectId(value, projectId));
}

function ownerTargetsDevice(owner, device, devices, projectId = '') {
  if (!ownerBelongsToProject(owner, projectId)) return false;
  const targets = ownerTargetUdids(owner, devices);
  return targets.length === 0 || targets.some((udid) => sameUdid(udid, device.udid));
}

function devicesForProject(devices, leases, projectId = '') {
  if (!projectId) return devices;
  const projectUdids = new Set(
    leases.filter((lease) => sameProjectId(lease?.projectId, projectId))
      .map((lease) => normalizedUdid(lease.udid)).filter(Boolean),
  );
  return devices.filter((device) => projectUdids.has(normalizedUdid(device.udid)));
}

export const SIMULATOR_LEASE_STATES = Object.freeze({
  ACTIVE: 'ACTIVE',
  MANUAL_RESERVED: 'MANUAL_RESERVED',
  REUSE_GRACE: 'REUSE_GRACE',
  PROVEN_INACTIVE: 'PROVEN_INACTIVE',
  UNKNOWN: 'UNKNOWN',
  INTERRUPTED: 'INTERRUPTED',
});

function parsedTimestamp(value) {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : null;
}

function timestamp(value) {
  return parsedTimestamp(value) ?? 0;
}

export function classifySimulatorDevices(devices, {
  leases = [],
  leaseRegistryAvailable = false,
  owners = [],
  ownerInventoryAvailable = false,
  projectId = '',
  leaseHeartbeatTtlMinutes = 60,
  reuseGraceMinutes = 60,
  nowMs = Date.now(),
} = {}) {
  return bootedDevices(devices).map((device) => {
    const lease = leases.find((item) => sameUdid(item.udid, device.udid) && !item.releasedAt)
      || leases.find((item) => sameUdid(item.udid, device.udid))
      || null;
    const targetedOwners = owners.filter((owner) => (
      ownerBelongsToProject(owner, projectId)
      && ownerTargetUdids(owner, devices).some((udid) => sameUdid(udid, device.udid))
    ));
    const unresolvedOwners = owners.filter((owner) => (
      ownerBelongsToProject(owner, projectId) && ownerTargetUdids(owner, devices).length === 0
    ));
    let leaseState = SIMULATOR_LEASE_STATES.UNKNOWN;
    let stateReason = 'no exact task lease exists';
    let idleSinceMs = 0;
    let reclaimEligibleAtMs = 0;
    if (!leaseRegistryAvailable || !ownerInventoryAvailable) {
      stateReason = 'lease or owner inventory is unavailable';
    } else if (targetedOwners.length > 0) {
      leaseState = SIMULATOR_LEASE_STATES.ACTIVE;
      stateReason = 'an active controller targets the exact UDID';
    } else if (lease?.releasedAt) {
      const releasedAtMs = parsedTimestamp(lease.releasedAt);
      if (releasedAtMs === null) {
        stateReason = 'the explicit release timestamp is invalid';
      } else {
        idleSinceMs = releasedAtMs;
        reclaimEligibleAtMs = releasedAtMs + reuseGraceMinutes * 60_000;
        if (nowMs < reclaimEligibleAtMs) {
          leaseState = SIMULATOR_LEASE_STATES.REUSE_GRACE;
          const remainingMinutes = Math.ceil((reclaimEligibleAtMs - nowMs) / 60_000);
          stateReason = `the task released its lease, but ${remainingMinutes} minute(s) remain in the ${reuseGraceMinutes}-minute reuse grace`;
        } else {
          leaseState = SIMULATOR_LEASE_STATES.PROVEN_INACTIVE;
          stateReason = `the explicit release exceeded the ${reuseGraceMinutes}-minute reuse grace`;
        }
      }
    } else if (lease && timestamp(lease.manualReservedUntil) > nowMs) {
      leaseState = SIMULATOR_LEASE_STATES.MANUAL_RESERVED;
      stateReason = 'the device is reserved for user verification';
    } else if (lease && lease.reclaimAfterManualReservation && timestamp(lease.manualReservedUntil) > 0) {
      idleSinceMs = timestamp(lease.manualReservedUntil);
      reclaimEligibleAtMs = idleSinceMs + reuseGraceMinutes * 60_000;
      if (nowMs < reclaimEligibleAtMs) {
        leaseState = SIMULATOR_LEASE_STATES.REUSE_GRACE;
        const remainingMinutes = Math.ceil((reclaimEligibleAtMs - nowMs) / 60_000);
        stateReason = `the manual reservation expired, but ${remainingMinutes} minute(s) remain in the ${reuseGraceMinutes}-minute reuse grace`;
      } else {
        leaseState = SIMULATOR_LEASE_STATES.PROVEN_INACTIVE;
        stateReason = `the manual reservation and ${reuseGraceMinutes}-minute reuse grace both expired`;
      }
    } else if (lease && timestamp(lease.lastHeartbeatAt) >= nowMs - leaseHeartbeatTtlMinutes * 60_000) {
      leaseState = SIMULATOR_LEASE_STATES.ACTIVE;
      stateReason = 'the task lease has a fresh heartbeat';
    } else if (unresolvedOwners.length > 0) {
      stateReason = 'an unresolved controller exists, but its exact target cannot be established';
    } else if (lease) {
      stateReason = 'the task lease heartbeat is stale without an explicit release';
    }
    return { ...device, lease, leaseState, stateReason, idleSinceMs, reclaimEligibleAtMs };
  });
}

export function evaluateSimulatorAppIdleGrace(leases, {
  leaseRegistryAvailable = false,
  idleGraceMinutes = 60,
  activityTimestampsMs = [],
  nowMs = Date.now(),
} = {}) {
  if (!leaseRegistryAvailable) return { safe: false, reason: 'lease registry is unavailable' };
  if (!Array.isArray(leases) || leases.length === 0) {
    return { safe: false, reason: 'no managed lease history proves when Simulator.app became idle' };
  }
  const idleMarkers = [];
  const protectedLeases = [];
  for (const lease of leases) {
    if (lease.releasedAt) {
      const releasedAtMs = parsedTimestamp(lease.releasedAt);
      if (releasedAtMs === null) return { safe: false, reason: 'a release timestamp is invalid' };
      idleMarkers.push(releasedAtMs);
      continue;
    }
    const reservationEndMs = parsedTimestamp(lease.manualReservedUntil);
    if (lease.reclaimAfterManualReservation === true && reservationEndMs !== null && reservationEndMs <= nowMs) {
      idleMarkers.push(reservationEndMs);
      continue;
    }
    protectedLeases.push({
      projectId: String(lease.projectId || ''),
      taskId: String(lease.taskId || ''),
      udid: String(lease.udid || ''),
      state: String(lease.state || 'UNKNOWN'),
    });
  }
  if (protectedLeases.length > 0) {
    const identities = protectedLeases
      .map((lease) => `${lease.projectId}/${lease.taskId} ${lease.udid} [${lease.state}]`)
      .join(', ');
    return {
      safe: false,
      protectedLeases,
      reason: `an active, reserved, stale, or unknown lease still protects Simulator.app: ${identities}`,
    };
  }
  const observedActivity = activityTimestampsMs.filter((value) => Number.isFinite(value) && value > 0);
  const idleSinceMs = Math.max(...idleMarkers, ...observedActivity);
  const eligibleAtMs = idleSinceMs + idleGraceMinutes * 60_000;
  if (nowMs < eligibleAtMs) {
    return {
      safe: false,
      reason: `${Math.ceil((eligibleAtMs - nowMs) / 60_000)} minute(s) remain in the ${idleGraceMinutes}-minute Simulator.app idle grace`,
      idleSinceMs,
      eligibleAtMs,
    };
  }
  return {
    safe: true,
    protectedLeases: [],
    reason: `all managed lease and device activity has remained idle beyond the ${idleGraceMinutes}-minute Simulator.app idle grace`,
    idleSinceMs,
    eligibleAtMs,
  };
}

export function unresolvedSimulatorOwners(devices, owners, { projectId = '' } = {}) {
  return owners.filter((owner) => {
    if (!ownerBelongsToProject(owner, projectId)) return false;
    const targets = ownerTargetUdids(owner, devices);
    if (targets.length === 0) return true;
    const knownUdids = new Set(devices.map((device) => normalizedUdid(device?.udid)).filter(Boolean));
    return targets.some((udid) => !knownUdids.has(normalizedUdid(udid)));
  });
}

export function selectSimulatorShutdowns(devices, {
  softBootedTarget = DEFAULT_SOFT_TARGET,
  pressureConfirmed = false,
  owners = [],
  ownerInventoryAvailable = false,
  leases = [],
  leaseRegistryAvailable = false,
  leaseHeartbeatTtlMinutes = 60,
  reuseGraceMinutes = 60,
  projectId = '',
  nowMs = Date.now(),
} = {}) {
  const scopedDevices = devicesForProject(devices, leases, projectId);
  const booted = bootedDevices(scopedDevices);
  if (!pressureConfirmed || !ownerInventoryAvailable || booted.length <= softBootedTarget) return [];
  if (unresolvedSimulatorOwners(devices, owners, { projectId }).length > 0) return [];
  const classified = classifySimulatorDevices(booted, {
    leases, leaseRegistryAvailable, owners, ownerInventoryAvailable, projectId, leaseHeartbeatTtlMinutes, reuseGraceMinutes, nowMs,
  });
  const ranked = classified
    .filter((device) => (
      device.leaseState === SIMULATOR_LEASE_STATES.PROVEN_INACTIVE
      && (!projectId || sameProjectId(device.lease?.projectId, projectId))
    ))
    .sort((a, b) => {
      const aStarted = a.idleSinceMs || timestamp(a.lease?.claimedAt) || Number(a.claimedAtMs || a.bootedAtMs || a.dataMtime || 0);
      const bStarted = b.idleSinceMs || timestamp(b.lease?.claimedAt) || Number(b.claimedAtMs || b.bootedAtMs || b.dataMtime || 0);
      return aStarted - bStarted || String(a.udid).localeCompare(String(b.udid));
    });
  const candidate = ranked[0];
  if (!candidate) return [];
  return [{
    kind: 'simulator.shutdown',
    udid: candidate.udid,
    name: candidate.name,
    reason: `${candidate.stateReason}; sustained pressure with ${booted.length} Booted simulators above soft target ${softBootedTarget}`,
    idleSinceMs: candidate.idleSinceMs,
    reclaimEligibleAtMs: candidate.reclaimEligibleAtMs,
    orderingTimestampMs: candidate.idleSinceMs || timestamp(candidate.lease?.claimedAt) || Number(candidate.claimedAtMs || candidate.bootedAtMs || candidate.dataMtime || 0),
    projectId: candidate.lease?.projectId || '',
    taskId: candidate.lease?.taskId || '',
  }];
}

export function selectPressureEscalation(devices, {
  pressureConfirmed = false,
  ownerInventoryAvailable = false,
  shutdownPlanned = false,
  owners = [],
  leases = [],
  leaseRegistryAvailable = false,
  leaseHeartbeatTtlMinutes = 60,
  reuseGraceMinutes = 60,
  projectId = '',
  nowMs = Date.now(),
} = {}) {
  if (!pressureConfirmed || !ownerInventoryAvailable || shutdownPlanned) return null;
  const scopedDevices = devicesForProject(devices, leases, projectId);
  const booted = bootedDevices(scopedDevices);
  if (booted.length === 0) return null;
  const classified = classifySimulatorDevices(booted, {
    leases, leaseRegistryAvailable, owners, ownerInventoryAvailable, projectId, leaseHeartbeatTtlMinutes, reuseGraceMinutes, nowMs,
  });
  return {
    kind: 'pressure.escalation',
    bootedCount: booted.length,
    booted: classified.map((device) => ({
      udid: device.udid,
      name: device.name,
      leaseState: device.leaseState,
      leaseStateReason: device.stateReason,
    })),
    reason: `confirmed memory pressure with ${booted.length} Booted simulator(s) but no safely managed shutdown candidate; ownership gates preserved`,
    authority: 'report-only; any Simulator shutdown requires explicit user confirmation',
  };
}

export function selectSimulatorCoordinationRequest(devices, options = {}) {
  const scopedDevices = devicesForProject(devices, options.leases || [], options.projectId || '');
  const booted = bootedDevices(scopedDevices);
  if (!options.pressureConfirmed || !options.ownerInventoryAvailable || !options.leaseRegistryAvailable) return null;
  if (booted.length <= (options.softBootedTarget ?? DEFAULT_SOFT_TARGET)) return null;
  if (unresolvedSimulatorOwners(devices, options.owners || [], { projectId: options.projectId || '' }).length > 0) return null;
  const classified = classifySimulatorDevices(booted, options);
  const scopedClassified = classified.filter((device) => (
    !options.projectId || sameProjectId(device.lease?.projectId, options.projectId)
  ));
  if (scopedClassified.some((device) => device.leaseState === SIMULATOR_LEASE_STATES.PROVEN_INACTIVE)) return null;
  if (scopedClassified.length === 0 || scopedClassified.some((device) => device.leaseState !== SIMULATOR_LEASE_STATES.ACTIVE)) return null;
  const active = scopedClassified
    .filter((device) => (
      device.leaseState === SIMULATOR_LEASE_STATES.ACTIVE
      && device.lease
      && (!options.projectId || sameProjectId(device.lease.projectId, options.projectId))
    ))
    .sort((a, b) => timestamp(a.lease.claimedAt) - timestamp(b.lease.claimedAt));
  const candidate = active[0];
  if (!candidate) return null;
  return {
    kind: 'simulator.release-request',
    udid: candidate.udid,
    name: candidate.name,
    projectId: candidate.lease.projectId,
    taskId: candidate.lease.taskId,
    claimedAt: candidate.lease.claimedAt,
    reason: 'sustained pressure remains above the soft target after no proven-inactive device was found',
    authority: 'request release only; never stop or interrupt the owning task',
  };
}

export function validateSimulatorShutdown(action, devices, {
  softBootedTarget = DEFAULT_SOFT_TARGET,
  pressureConfirmed = false,
  owners = [],
  ownerInventoryAvailable = false,
  leases = [],
  leaseRegistryAvailable = false,
  leaseHeartbeatTtlMinutes = 60,
  reuseGraceMinutes = 60,
  projectId = '',
  nowMs = Date.now(),
} = {}) {
  if (!pressureConfirmed) return { safe: false, reason: 'memory pressure is no longer confirmed' };
  if (!ownerInventoryAvailable) return { safe: false, reason: 'simulator owner inventory is unavailable' };
  const scopedDevices = devicesForProject(devices, leases, projectId);
  const booted = bootedDevices(scopedDevices);
  if (booted.length <= softBootedTarget) {
    return { safe: false, reason: `Booted count ${booted.length} is at or below soft target ${softBootedTarget}` };
  }
  if (!booted.some((device) => sameUdid(device.udid, action.udid))) {
    return { safe: false, reason: 'target simulator is no longer Booted and available' };
  }
  if (unresolvedSimulatorOwners(devices, owners, { projectId }).length > 0) {
    return { safe: false, reason: 'one or more simulator owners cannot be resolved to a managed device or project' };
  }
  if (owners.some((owner) => ownerTargetsDevice(owner, action, devices, projectId))) {
    return { safe: false, reason: 'target simulator acquired an active owner after planning' };
  }
  const target = classifySimulatorDevices(booted, {
    leases, leaseRegistryAvailable, owners, ownerInventoryAvailable, projectId, leaseHeartbeatTtlMinutes, reuseGraceMinutes, nowMs,
  }).find((device) => sameUdid(device.udid, action.udid));
  if (projectId && !sameProjectId(target?.lease?.projectId, projectId)) {
    return { safe: false, reason: 'target simulator does not belong to the requested project' };
  }
  if (target?.leaseState !== SIMULATOR_LEASE_STATES.PROVEN_INACTIVE) {
    return { safe: false, reason: `target lease is ${target?.leaseState || SIMULATOR_LEASE_STATES.UNKNOWN}, not PROVEN_INACTIVE` };
  }
  if (action.idleSinceMs && target.idleSinceMs !== action.idleSinceMs) {
    return { safe: false, reason: 'target inactivity evidence changed after planning' };
  }
  return { safe: true, reason: 'pressure and exact-UDID ownership revalidated' };
}
