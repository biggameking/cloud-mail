import { emptyProjectPriorityRegistry, resolveProjectPriority } from './project-priority-registry.mjs';
import { DASHBOARD_TUNING, timestampMs, heartbeatFresh } from './dashboard-contract.mjs';

function activeLeases(registry) {
  return registry.leases.filter((lease) => !lease.releasedAt);
}

export function resourcesSection({ simulators, processes, artifacts }, thresholds, now) {
  const t = thresholds.values;
  const simulatorBlock = simulators.available
    ? (() => {
        const leased = activeLeases(simulators.registry);
        return {
          available: true,
          error: '',
          leased: leased.length,
          manualReserved: leased.filter((lease) => timestampMs(lease.manualReservedUntil) > now.getTime()).length,
          staleHeartbeats: leased.filter(
            (lease) => !heartbeatFresh(lease.lastHeartbeatAt, t.simulatorLeaseHeartbeatTtlMinutes, now),
          ).length,
          entries: leased.map((lease) => ({
            projectId: lease.projectId,
            taskId: lease.taskId,
            udid: lease.udid,
            deviceFamily: lease.deviceFamily || '',
            claimedAt: lease.claimedAt,
            lastHeartbeatAt: lease.lastHeartbeatAt,
            heartbeatFresh: heartbeatFresh(lease.lastHeartbeatAt, t.simulatorLeaseHeartbeatTtlMinutes, now),
            manualReservedUntil: lease.manualReservedUntil || '',
          })),
        };
      })()
    : { available: false, error: simulators.error, leased: 0, manualReserved: 0, staleHeartbeats: 0, entries: [] };
  const processBlock = processes.available
    ? (() => {
        const active = processes.registry.processes.filter((record) => !record.releasedAt);
        return {
          available: true,
          error: '',
          active: active.length,
          orphanRisk: active.filter(
            (record) => !heartbeatFresh(record.lastHeartbeatAt, t.managedProcessHeartbeatTtlMinutes, now),
          ).length,
          entries: active.map((record) => ({
            projectId: record.projectId,
            taskId: record.taskId,
            pid: record.pid,
            name: record.name,
            commandKind: record.commandKind,
            lastHeartbeatAt: record.lastHeartbeatAt,
            heartbeatFresh: heartbeatFresh(record.lastHeartbeatAt, t.managedProcessHeartbeatTtlMinutes, now),
            orphanPolicy: record.orphanPolicy,
          })),
        };
      })()
    : { available: false, error: processes.error, active: 0, orphanRisk: 0, entries: [] };
  const artifactBlock = artifacts.available
    ? (() => {
        const active = artifacts.registry.artifacts.filter((record) => !record.releasedAt);
        const retained = artifacts.registry.artifacts.filter(
          (record) => record.releasedAt && timestampMs(record.retentionUntil) > now.getTime(),
        );
        return {
          available: true,
          error: '',
          activeReservedBytes: active.reduce((sum, record) => sum + (Number(record.reserveBytes) || 0), 0),
          retained: retained.length,
          entries: active.map((record) => ({
            projectId: record.projectId,
            taskId: record.taskId,
            artifactId: record.artifactId,
            kind: record.kind,
            lifecycle: record.lifecycle,
            requiredBytes: Number(record.requiredBytes) || 0,
            reserveBytes: Number(record.reserveBytes) || 0,
            retentionUntil: record.retentionUntil || '',
            lastHeartbeatAt: record.lastHeartbeatAt,
            heartbeatFresh: heartbeatFresh(record.lastHeartbeatAt, t.taskArtifactHeartbeatTtlMinutes, now),
          })),
        };
      })()
    : { available: false, error: artifacts.error, activeReservedBytes: 0, retained: 0, entries: [] };
  return {
    available: simulatorBlock.available && processBlock.available && artifactBlock.available,
    error: simulatorBlock.available && processBlock.available && artifactBlock.available
      ? ''
      : [simulatorBlock, processBlock, artifactBlock]
        .filter((block) => !block.available)
        .map((block) => block.error)
        .join('; '),
    simulators: simulatorBlock,
    managedProcesses: processBlock,
    taskArtifacts: artifactBlock,
  };
}

export function projectsSection({ lanes, priorities, lifecycle }, now) {
  const priorityEntries = priorities.available ? priorities.registry.entries : [];
  const laneProjects = lanes.available
    ? [...new Set(lanes.registry.entries.map((entry) => entry.projectId))]
    : [];
  const projectIds = [];
  for (const entry of priorityEntries) {
    if (!projectIds.includes(entry.projectId)) projectIds.push(entry.projectId);
  }
  for (const projectId of laneProjects) {
    if (!projectIds.includes(projectId)) projectIds.push(projectId);
  }
  const priorityRegistry = priorities.available ? priorities.registry : emptyProjectPriorityRegistry();
  const waitingOn = new Map();
  if (lanes.available) {
    for (const entry of lanes.registry.entries) {
      const list = waitingOn.get(entry.projectId) || [];
      list.push({
        lane: entry.lane,
        state: entry.state,
        position: entry.state === 'queued'
          ? lanes.registry.entries
              .filter((candidate) => candidate.lane === entry.lane && candidate.state === 'queued')
              .sort((left, right) => left.sequence - right.sequence)
              .findIndex((candidate) => (
                candidate.projectId === entry.projectId
                && candidate.taskId === entry.taskId
                && candidate.attemptKey === entry.attemptKey
              )) + 1
          : null,
      });
      waitingOn.set(entry.projectId, list);
    }
  }
  const entries = projectIds.map((projectId) => {
    const configured = priorityEntries.find((entry) => entry.projectId === projectId);
    const resolved = resolveProjectPriority({
      registry: priorityRegistry,
      projectId,
      projectRoot: configured?.projectRoot || '',
      now,
    });
    return {
      projectId,
      projectRoot: configured?.projectRoot || '',
      manualScore: resolved.manualScore,
      score: resolved.score,
      band: resolved.band,
      lifecycle: resolved.lifecycle,
      activityStatus: resolved.activityStatus,
      waitingOn: waitingOn.get(projectId) || [],
    };
  }).sort((left, right) => (right.score || 0) - (left.score || 0) || left.projectId.localeCompare(right.projectId));
  const lifecycleBlock = lifecycle.available
    ? {
        available: true,
        error: '',
        handoffs: lifecycle.registry.handoffs.map((handoff) => ({
          id: handoff.id,
          initiativeId: handoff.initiativeId,
          currentTaskId: handoff.currentTaskId,
          currentPhaseId: handoff.currentPhaseId,
          nextPhaseId: handoff.nextPhaseId,
          state: handoff.state,
          createdAt: handoff.createdAt,
        })),
      }
    : { available: false, error: lifecycle.error, handoffs: [] };
  return {
    available: lanes.available && priorities.available,
    error: [lanes, priorities].filter(source => !source.available).map(source => source.error).join('; '),
    entries,
    lifecyclePhaseHandoffs: lifecycleBlock,
  };
}

function maintenanceLastRun(probe, now) {
  if (!probe.available) return { available: false, lastRunAt: '', error: probe.error };
  return { available: true, lastRunAt: new Date(probe.mtimeMs).toISOString(), error: '' };
}

function watchdogCapacityEvidence(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const resourceCapacity = doc.resourceCapacity;
  if (!resourceCapacity || typeof resourceCapacity !== 'object') return null;
  const memory = resourceCapacity.memory;
  return {
    capacity: Number.isInteger(doc.capacity) ? doc.capacity : null,
    targetCapacity: Number.isInteger(resourceCapacity.targetCapacity) ? resourceCapacity.targetCapacity : null,
    minimumCapacity: Number.isInteger(resourceCapacity.minimumCapacity) ? resourceCapacity.minimumCapacity : null,
    pressure: resourceCapacity.pressure === true,
    reason: String(resourceCapacity.reason || ''),
    memory: memory && typeof memory === 'object'
      ? {
          totalBytes: Number.isFinite(memory.totalBytes) ? memory.totalBytes : null,
          availableBytes: Number.isFinite(memory.availableBytes) ? memory.availableBytes : null,
          freePercent: Number.isFinite(memory.freePercent) ? memory.freePercent : null,
          pressure: memory.pressure === true,
        }
      : null,
    memoryPerUnitBytes: Number.isFinite(resourceCapacity.memoryPerUnitBytes) ? resourceCapacity.memoryPerUnitBytes : null,
  };
}

export function maintenanceSection({ watchdogLog, watchdogLogDoc, idleMaintenanceLog, templateUpdateLog, templateUpdateLogDoc, templateUpdateStatus, trust }, thresholds, now) {
  const intervalMinutes = thresholds.values.executionLaneWatchdogIntervalMinutes;
  const watchdog = maintenanceLastRun(watchdogLog, now);
  if (watchdog.available) {
    const silenceMs = DASHBOARD_TUNING.watchdogSilentMultiplier * intervalMinutes * 60_000;
    watchdog.fresh = watchdogLog.mtimeMs <= now.getTime() && now.getTime() - watchdogLog.mtimeMs <= silenceMs;
    watchdog.intervalMinutes = intervalMinutes;
    watchdog.capacityEvidence = watchdogCapacityEvidence(watchdogLogDoc);
  } else {
    watchdog.fresh = false;
  }
  const idleMaintenance = maintenanceLastRun(idleMaintenanceLog, now);
  const templateAutoUpdate = maintenanceLastRun(templateUpdateLog, now);
  if (templateUpdateStatus.available && templateUpdateStatus.value) {
    templateAutoUpdate.status = String(templateUpdateStatus.value.status || '');
    templateAutoUpdate.checkedAt = String(templateUpdateStatus.value.checkedAt || '');
    templateAutoUpdate.apply = templateUpdateStatus.value.apply === true;
    templateAutoUpdate.authorization = String(templateUpdateStatus.value.authorization || '');
    // The status file alone is enough to render the maintenance panel block.
    if (!templateAutoUpdate.available) templateAutoUpdate.available = true;
  } else if (templateUpdateLogDoc && typeof templateUpdateLogDoc === 'object') {
    templateAutoUpdate.status = String(templateUpdateLogDoc.status || '');
    templateAutoUpdate.checkedAt = String(templateUpdateLogDoc.checkedAt || '');
  }
  const laneTrust = trust.available
    ? {
        available: true,
        error: '',
        initialized: trust.initialized,
        permissionsSecure: trust.permissionsSecure !== false,
        updatedAt: trust.registry?.updatedAt || '',
        trustedRealpathCount: trust.registry?.codexRealpaths?.length || 0,
      }
    : { available: false, error: trust.error, initialized: false, permissionsSecure: false, updatedAt: '', trustedRealpathCount: 0 };
  return {
    available: watchdog.available || idleMaintenance.available || templateAutoUpdate.available || laneTrust.available,
    error: '',
    watchdog,
    idleMaintenance,
    templateAutoUpdate,
    laneTrust,
  };
}
