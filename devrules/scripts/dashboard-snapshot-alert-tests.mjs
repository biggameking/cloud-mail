// Complete alert-kind matrix, including severity, identity and sanitization.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildDashboardSnapshot, collectDashboardSources } from './devrules-lib/dashboard-snapshot.mjs';
import { REPO_ROOT, NOW, iso, writeFile, writeJson, staleOffset, priority, laneEntry, threadLane, workItem, initiative, bridgeAgent, bridgeDelivery, simulatorLease, managedProcess, taskArtifact, assertSanitized } from './dashboard-snapshot-test-support.mjs';

export async function testAllAlerts(root, thresholds) {
  const configDir = path.join(root, 'alerts');
  const laneStaleTtlMinutes = thresholds.values.executionLaneWatchdogIntervalMinutes * 3;
  await writeJson(configDir, 'execution-lanes.json', {
    schemaVersion: 2,
    updatedAt: iso(-60),
    nextSequence: 50,
    capacities: { 'ios-heavy': 2 },
    entries: [
      laneEntry({ projectId: 'project-stale', taskId: 'stale-run', attemptKey: 'stale-attempt-key-1', state: 'active', sequence: 1, priorityValue: priority(5, { source: 'activity' }), extras: { lastHeartbeatAt: iso(-staleOffset(laneStaleTtlMinutes)) } }),
      laneEntry({ projectId: 'project-yield', taskId: 'yield-run', attemptKey: 'yield-attempt-key-1', state: 'active', sequence: 2, priorityValue: priority(5, { source: 'activity' }), extras: { yieldRequest: { requestedAt: iso(-300), requesterProjectId: 'project-hp', requesterTaskId: 'hp-task', requesterAttemptKey: 'hp-attempt-key', requesterPriority: priority(10) } } }),
      laneEntry({ projectId: 'project-ready', taskId: 'ready-run', attemptKey: 'ready-attempt-key-1', state: 'ready', sequence: 3, extras: { reservationId: 'res-2', reservationExpiresAt: iso(30), wakeState: 'dispatched' } }),
      laneEntry({ projectId: 'project-wake-ready', taskId: 'wake-ready-run', attemptKey: 'wake-ready-attempt-key-1', state: 'ready', sequence: 6, extras: { reservationId: 'res-3', reservationExpiresAt: iso(600), wakeState: 'failed', wakeError: 'fixture wake error' } }),
      laneEntry({ projectId: 'project-wake', taskId: 'wake-run', attemptKey: 'wake-attempt-key-1', state: 'queued', sequence: 4, extras: { lastWakeFailure: { failedAt: iso(-3600), reason: 'fixture wake failure' } } }),
      laneEntry({ projectId: 'project-old', taskId: 'old-run', attemptKey: 'old-attempt-key-1', state: 'queued', sequence: 5, extras: { requestedAt: iso(-7 * 3600) } }),
    ],
    terminalAttempts: [],
  });
  await writeJson(configDir, 'agent-thread-orchestration.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    initiatives: [
      initiative({
        lanes: [
          threadLane({ id: 'review-lane', theme: 'review', state: 'awaiting-review', activeWorkItemId: 'item-r' }),
          threadLane({ id: 'decision-lane', theme: 'decision', state: 'awaiting-decision', activeWorkItemId: 'item-d' }),
        ],
        workItems: [
          workItem({ id: 'item-r', laneId: 'review-lane', sequence: 1, state: 'completed-pending-review' }),
          workItem({ id: 'item-d', laneId: 'decision-lane', sequence: 2, state: 'awaiting-decision' }),
        ],
      }),
    ],
  });
  await writeJson(configDir, 'agent-bridge/state.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    nextSequence: 10,
    agents: [bridgeAgent('helper-1')],
    deliveries: [
      bridgeDelivery({ actionId: 'del-idle', state: 'pending', createdAt: iso(-1800) }),
    ],
    history: [],
  }, 0o600);
  await writeJson(configDir, 'simulator-leases.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    leases: [simulatorLease({ projectId: 'project-sim', taskId: 'sim-stale', udid: 'SIM-1', claimedOffset: -7200, heartbeatOffset: -staleOffset(thresholds.values.simulatorLeaseHeartbeatTtlMinutes) })],
  });
  await writeJson(configDir, 'managed-processes.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    processes: [managedProcess({ projectId: 'project-proc', taskId: 'proc-stale', pid: 9002, heartbeatOffset: -staleOffset(thresholds.values.managedProcessHeartbeatTtlMinutes) })],
  });
  await writeJson(configDir, 'task-artifacts.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    artifacts: [taskArtifact({ projectId: 'project-art', taskId: 'art-stale', artifactId: 'artifact-stale', reserveBytes: 1024, heartbeatOffset: -staleOffset(thresholds.values.taskArtifactHeartbeatTtlMinutes) })],
  });
  const watchdogLog = path.join(configDir, 'logs', 'execution-lane-watchdog.jsonl');
  await writeFile(configDir, 'logs/execution-lane-watchdog.jsonl', `${JSON.stringify({ command: 'lane-watchdog', status: 'reconciled' })}\n`);
  const old = new Date(NOW.getTime() - (thresholds.values.executionLaneWatchdogIntervalMinutes * 5 + 5) * 60_000);
  await fs.utimes(watchdogLog, old, old);

  const sources = await collectDashboardSources({ configDir, repoRoot: REPO_ROOT, now: NOW });
  const snapshot = buildDashboardSnapshot(sources, { now: NOW, diskFreePercent: 5 });

  const kinds = snapshot.alerts.map((alert) => alert.kind);
  assert.deepEqual([...new Set(kinds)].sort(), [
    'awaiting-review',
    'bridge-delivery-idle',
    'disk-reserve-pressure',
    'heartbeat-stale',
    'needs-decision',
    'queue-aging',
    'ready-reservation-expiring',
    'wake-failed',
    'watchdog-silent',
    'yield-requested',
  ]);
  const severityOf = Object.fromEntries(snapshot.alerts.map((alert) => [alert.kind, alert.severity]));
  assert.equal(severityOf['watchdog-silent'], 'error');
  assert.equal(severityOf['awaiting-review'], 'attention');
  assert.equal(severityOf['yield-requested'], 'attention');
  assert.equal(severityOf['needs-decision'], 'attention');
  assert.equal(severityOf['bridge-delivery-idle'], 'attention');
  assert.equal(severityOf['queue-aging'], 'info');
  assert.equal(severityOf['ready-reservation-expiring'], 'warning');
  assert.equal(severityOf['wake-failed'], 'warning');
  assert.equal(snapshot.alerts.filter((alert) => alert.kind === 'wake-failed').length, 2); // queued lastWakeFailure + ready wakeState failed
  assert.equal(severityOf['disk-reserve-pressure'], 'warning');
  assert.equal(snapshot.alerts.filter((alert) => alert.kind === 'heartbeat-stale').length, 4);
  // Alert ids are stable and unique.
  assert.equal(new Set(snapshot.alerts.map((alert) => alert.id)).size, snapshot.alerts.length);
  assertSanitized(snapshot);
}
