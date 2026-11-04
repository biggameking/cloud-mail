import { DASHBOARD_TUNING, dashboardThresholds } from './dashboard-contract.mjs';

const SEVERITY_RANK = Object.freeze({ error: 0, warning: 1, attention: 2, info: 3 });

export function deriveDashboardAlerts(snapshot, { now = new Date(), thresholds = null } = {}) {
  const t = thresholds || dashboardThresholds({ available: true, value: { idleResourceMaintenance: {} } });
  const alerts = [];
  const add = (kind, severity, id, message) => {
    alerts.push({ id, severity, kind, message, at: now.toISOString() });
  };
  const sections = snapshot.sections;

  // 1. awaiting-review / 2. needs-decision (agent threads)
  for (const initiative of sections.agentThreads.initiatives) {
    for (const lane of initiative.lanes) {
      if (lane.state === 'awaiting-review' || lane.current?.state === 'completed-pending-review' || lane.current?.state === 'blocked-pending-review') {
        add('awaiting-review', 'attention', `awaiting-review:${initiative.id}:${lane.id}`, `Initiative ${initiative.id} lane ${lane.id} awaits your review`);
      }
      if (lane.state === 'awaiting-decision' || lane.current?.state === 'awaiting-decision') {
        add('needs-decision', 'attention', `needs-decision:${initiative.id}:${lane.id}`, `Initiative ${initiative.id} lane ${lane.id} needs a decision`);
      }
    }
  }
  // 2 (continued). needs-decision via bridge delivery reports
  for (const delivery of sections.agentBridge.deliveries) {
    if (delivery.report?.status === 'needs-decision') {
      add('needs-decision', 'attention', `needs-decision:bridge:${delivery.actionId}`, `Delivery ${delivery.actionId} needs a decision`);
    }
  }

  // 3. ready reservation expiring
  for (const lane of sections.executionLanes.lanes) {
    for (const entry of lane.ready) {
      if (entry.reservationExpiresAt && entry.expiresInSeconds !== null
        && entry.expiresInSeconds <= DASHBOARD_TUNING.readyReservationExpiringSeconds) {
        add(
          'ready-reservation-expiring',
          'warning',
          `ready-reservation-expiring:${lane.lane}:${entry.projectId}:${entry.attemptKeyPrefix}`,
          `${entry.projectId} ready reservation expires in ${entry.expiresInSeconds}s`,
        );
      }
    }
  }

  // 4. wake failed (queued entries carry lastWakeFailure; ready entries carry wakeState)
  for (const lane of sections.executionLanes.lanes) {
    for (const entry of lane.queued) {
      if (entry.lastWakeFailure) {
        add(
          'wake-failed',
          'warning',
          `wake-failed:${lane.lane}:${entry.projectId}:${entry.attemptKeyPrefix}`,
          `${entry.projectId} wake failed at ${entry.lastWakeFailure.failedAt}`,
        );
      }
    }
    for (const entry of lane.ready) {
      if (entry.wakeState === 'failed') {
        add(
          'wake-failed',
          'warning',
          `wake-failed:${lane.lane}:${entry.projectId}:${entry.attemptKeyPrefix}`,
          `${entry.projectId} wake dispatch failed and is still waiting`,
        );
      }
    }
  }

  // 5. heartbeat stale (lane entries, simulators, managed processes, task artifacts)
  for (const lane of sections.executionLanes.lanes) {
    for (const entry of lane.active) {
      if (!entry.heartbeatFresh) {
        add(
          'heartbeat-stale',
          'warning',
          `heartbeat-stale:lane:${lane.lane}:${entry.projectId}:${entry.attemptKeyPrefix}`,
          `${entry.projectId} active lane heartbeat is stale`,
        );
      }
    }
  }
  const resources = sections.resources;
  for (const entry of resources.simulators.entries) {
    if (!entry.heartbeatFresh) {
      add('heartbeat-stale', 'warning', `heartbeat-stale:simulator:${entry.projectId}:${entry.taskId}`, `${entry.projectId} simulator lease heartbeat is stale`);
    }
  }
  for (const entry of resources.managedProcesses.entries) {
    if (!entry.heartbeatFresh) {
      add('heartbeat-stale', 'warning', `heartbeat-stale:managed-process:${entry.projectId}:${entry.taskId}`, `${entry.projectId} managed process heartbeat is stale`);
    }
  }
  for (const entry of resources.taskArtifacts.entries) {
    if (!entry.heartbeatFresh) {
      add('heartbeat-stale', 'warning', `heartbeat-stale:task-artifact:${entry.projectId}:${entry.artifactId}`, `${entry.projectId} task artifact heartbeat is stale`);
    }
  }

  // 6. yield requested
  for (const lane of sections.executionLanes.lanes) {
    for (const entry of lane.active) {
      if (entry.yieldRequested) {
        add('yield-requested', 'attention', `yield-requested:${lane.lane}:${entry.projectId}:${entry.attemptKeyPrefix}`, `${entry.projectId} is asked to yield for a higher-priority waiter`);
      }
    }
  }

  // 7. watchdog silent (only when the log exists; a missing log means the
  // maintenance section reports the daemon as absent, not stale)
  const watchdog = sections.maintenance.watchdog;
  if (watchdog.available && !watchdog.fresh) {
    add('watchdog-silent', 'error', 'watchdog-silent:device', 'Execution lane watchdog has not reported recently');
  }

  // 8. bridge delivery idle (pending beyond the configured grace)
  for (const delivery of sections.agentBridge.deliveries) {
    if (delivery.state === 'pending' && delivery.ageSeconds !== null
      && delivery.ageSeconds > DASHBOARD_TUNING.bridgeDeliveryIdleMinutes * 60) {
      add('bridge-delivery-idle', 'attention', `bridge-delivery-idle:${delivery.actionId}`, `Delivery ${delivery.actionId} unclaimed for ${Math.round(delivery.ageSeconds / 60)}m`);
    }
  }

  // 9. disk reserve pressure (only meaningful while artifact reservations exist)
  if (resources.taskArtifacts.activeReservedBytes > 0
    && snapshot.device.diskFreePercent !== null
    && snapshot.device.diskFreePercent < t.values.taskArtifactAuditFreePercentWarn) {
    add('disk-reserve-pressure', 'warning', 'disk-reserve-pressure:device', `Free disk ${snapshot.device.diskFreePercent}% below warn threshold ${t.values.taskArtifactAuditFreePercentWarn}%`);
  }

  // 10. queue aging
  for (const lane of sections.executionLanes.lanes) {
    for (const entry of lane.queued) {
      if (entry.waitingSeconds !== null && entry.waitingSeconds > DASHBOARD_TUNING.queueAgingHours * 3600) {
        add('queue-aging', 'info', `queue-aging:${lane.lane}:${entry.projectId}:${entry.attemptKeyPrefix}`, `${entry.projectId} has been queued ${Math.round(entry.waitingSeconds / 3600)}h`);
      }
    }
  }

  alerts.sort((left, right) => SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity] || left.id.localeCompare(right.id));
  return alerts;
}

