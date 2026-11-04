#!/usr/bin/env node
// Selftest for the read-only dashboard snapshot aggregator
// (scripts/devrules-lib/dashboard-snapshot.mjs).
//
// Covers: empty registries, a full multi-queue fixture with golden assertions,
// per-section degradation (corrupt file / symlink / bad permissions), all ten
// alert kinds, sanitization (attemptKey prefix, bridge payload/handle
// stripping), zero-write proof on read-only fixtures, and a CLI dispatch
// smoke test. Discovered automatically by scripts/run-selftests.mjs.

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DASHBOARD_SNAPSHOT_SCHEMA_VERSION, buildDashboardSnapshot, collectDashboardSources, runDashboardSnapshotCommand } from './devrules-lib/dashboard-snapshot.mjs';
import { SCRIPT_DIR, REPO_ROOT, NOW, iso, FULL_ATTEMPT_KEY, writeFile, writeJson, readRepoThresholds, staleOffset, priority, laneEntry, terminal, threadLane, workItem, initiative, bridgeAgent, bridgeDelivery, simulatorLease, managedProcess, taskArtifact, assertSanitized, snapshotDirFingerprint } from './dashboard-snapshot-test-support.mjs';
import { testAllAlerts } from './dashboard-snapshot-alert-tests.mjs';

async function testEmptyRegistries(root) {
  const configDir = path.join(root, 'empty');
  await fs.mkdir(configDir, { recursive: true });
  const sources = await collectDashboardSources({ configDir, repoRoot: REPO_ROOT, now: NOW });
  const snapshot = buildDashboardSnapshot(sources, { now: NOW, diskFreePercent: 50 });
  assert.equal(snapshot.schemaVersion, DASHBOARD_SNAPSHOT_SCHEMA_VERSION);
  assert.equal(snapshot.thresholds.source, 'config');
  assert.equal(snapshot.sections.executionLanes.available, true);
  assert.deepEqual(snapshot.sections.executionLanes.capacities, {});
  assert.deepEqual(snapshot.sections.executionLanes.lanes, []);
  assert.deepEqual(snapshot.sections.executionLanes.recentTerminal, []);
  assert.equal(snapshot.sections.agentThreads.available, true);
  assert.deepEqual(snapshot.sections.agentThreads.initiatives, []);
  assert.equal(snapshot.sections.agentBridge.available, true);
  assert.deepEqual(snapshot.sections.agentBridge.agents, []);
  assert.equal(snapshot.sections.resources.simulators.available, true);
  assert.equal(snapshot.sections.resources.simulators.leased, 0);
  assert.equal(snapshot.sections.resources.managedProcesses.active, 0);
  assert.equal(snapshot.sections.resources.taskArtifacts.activeReservedBytes, 0);
  assert.deepEqual(snapshot.sections.projects.entries, []);
  // Missing watchdog log is reported as absent, not stale, and never alerts.
  assert.equal(snapshot.sections.maintenance.watchdog.available, false);
  assert.deepEqual(snapshot.alerts, [], 'empty device must not produce alerts');
  assertSanitized(snapshot);
}

async function buildFullFixture(root, thresholds) {
  const configDir = path.join(root, 'full');
  await writeJson(configDir, 'execution-lanes.json', {
    schemaVersion: 2,
    updatedAt: iso(-60),
    nextSequence: 50,
    capacities: { 'ios-heavy': 2 },
    entries: [
      laneEntry({ projectId: 'project-a', taskId: 'release-check', attemptKey: FULL_ATTEMPT_KEY, state: 'active', sequence: 1, priorityValue: priority(9), extras: { projectRoot: '/tmp/fixture-repo/project-a' } }),
      laneEntry({ projectId: 'project-d', taskId: 'build-verify', attemptKey: 'project-d-attempt-key-1', state: 'active', sequence: 2, priorityValue: priority(8, { lifecycle: 'launched' }), extras: { lastHeartbeatAt: iso(-staleOffset(thresholds.values.executionLaneWatchdogIntervalMinutes * 3)) } }),
      laneEntry({ projectId: 'project-b', taskId: 'ui-pass', attemptKey: 'project-b-attempt-key-1', state: 'ready', sequence: 3, extras: { reservationId: 'res-1', reservationExpiresAt: iso(140), wakeState: 'dispatched' } }),
      laneEntry({ projectId: 'project-c', taskId: 'ui-pass', attemptKey: 'project-c-attempt-key-1', state: 'queued', sequence: 4, priorityValue: priority(6, { source: 'activity' }), extras: { requestedAt: iso(-5400) } }),
      laneEntry({ projectId: 'project-e', taskId: 'test-suite', attemptKey: 'project-e-attempt-key-1', state: 'queued', sequence: 5, priorityValue: priority(4, { source: 'activity' }) }),
    ],
    terminalAttempts: [
      terminal('ios-heavy', 'project-a', 'old-run', 'old-attempt-key-1', 'passed', -86400),
      terminal('ios-heavy', 'project-f', 'failed-run', 'failed-attempt-key-1', 'failed', -3600),
      terminal('ios-heavy', 'project-g', 'recent-run', 'recent-attempt-key-1', 'passed', -600),
    ],
  });
  await writeJson(configDir, 'project-priorities.json', {
    schemaVersion: 1,
    updatedAt: iso(-3600),
    entries: [
      { projectId: 'project-a', projectRoot: '', manualScore: 10, lifecycle: 'development', reason: 'fixture', updatedAt: iso(-3600) },
      { projectId: 'project-c', projectRoot: '', manualScore: 6, lifecycle: 'development', reason: 'fixture', updatedAt: iso(-3600) },
    ],
  });
  await writeJson(configDir, 'simulator-leases.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    leases: [
      simulatorLease({ projectId: 'project-a', taskId: 'sim-task', udid: 'ABC-123', claimedOffset: -3600, heartbeatOffset: -60 }),
      simulatorLease({ projectId: 'project-b', taskId: 'sim-stale', udid: 'DEF-456', claimedOffset: -7200, heartbeatOffset: -staleOffset(thresholds.values.simulatorLeaseHeartbeatTtlMinutes) }),
      simulatorLease({ projectId: 'project-x', taskId: 'sim-released', udid: 'GHI-789', claimedOffset: -86400, heartbeatOffset: -80000, releasedOffset: -3600 }),
    ],
  });
  await writeJson(configDir, 'managed-processes.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    processes: [
      managedProcess({ projectId: 'project-a', taskId: 'build-keep', pid: 9001, heartbeatOffset: -30 }),
    ],
  });
  await writeJson(configDir, 'task-artifacts.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    artifacts: [
      taskArtifact({ projectId: 'project-a', taskId: 'art-a', artifactId: 'artifact-a', reserveBytes: 10737418240, heartbeatOffset: -30 }),
      taskArtifact({ projectId: 'project-b', taskId: 'art-b', artifactId: 'artifact-b', reserveBytes: 10737418240, heartbeatOffset: -60 }),
      taskArtifact({ projectId: 'project-x', taskId: 'art-x', artifactId: 'artifact-x', reserveBytes: 1024, heartbeatOffset: -80000, releasedOffset: -3600, retentionUntil: iso(86400) }),
    ],
  });
  await writeJson(configDir, 'agent-thread-orchestration.json', {
    schemaVersion: 1,
    updatedAt: iso(-60),
    initiatives: [
      initiative({
        lanes: [
          threadLane({ id: 'detail-lane', theme: 'detail polish', state: 'awaiting-review', activeWorkItemId: 'item-7', bridgeAgentId: 'helper-1' }),
          threadLane({ id: 'test-lane', theme: 'test hardening', state: 'idle' }),
        ],
        workItems: [
          workItem({ id: 'item-7', laneId: 'detail-lane', sequence: 7, state: 'completed-pending-review', queuedAt: iso(-3600) }),
          workItem({ id: 'item-8', laneId: 'detail-lane', sequence: 8, state: 'queued', queuedAt: iso(-1800) }),
          workItem({ id: 'item-9', laneId: 'detail-lane', sequence: 9, state: 'queued', queuedAt: iso(-1200) }),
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
      bridgeDelivery({ actionId: 'del-1', state: 'pending', createdAt: iso(-300) }),
      bridgeDelivery({
        actionId: 'del-2',
        report: { id: 'report-1', status: 'needs-decision', summary: 'fixture summary', changedPaths: [], actualEffects: ['local-read'], evidence: [], risks: [], decisionNeeded: 'approve the fixture change' },
      }),
    ],
    history: [],
  }, 0o600);
  await writeFile(configDir, 'logs/execution-lane-watchdog.jsonl', `${JSON.stringify({ command: 'lane-watchdog', status: 'reconciled', state: 'reconciled' })}\n`);
  await fs.utimes(path.join(configDir, 'logs/execution-lane-watchdog.jsonl'), NOW, NOW);
  await writeFile(configDir, 'logs/idle-resource-maintenance.jsonl', 'Idle resource apply: PASS\n');
  await writeFile(configDir, 'logs/template-auto-update.jsonl', `${JSON.stringify({ schemaVersion: 1, kind: 'template-auto-update', status: 'idle', checkedAt: iso(-3600) })}\n`);
  await writeJson(configDir, 'template-auto-update-status.json', {
    schemaVersion: 1,
    kind: 'devrules-template-auto-update-status',
    status: 'deferred',
    checkedAt: iso(-3600),
    apply: true,
    authorization: 'manual-apply',
  });
  return configDir;
}

async function testFullFixture(root, thresholds) {
  const configDir = await buildFullFixture(root, thresholds);
  const sources = await collectDashboardSources({ configDir, repoRoot: REPO_ROOT, now: NOW });
  const snapshot = buildDashboardSnapshot(sources, { now: NOW, diskFreePercent: 50 });

  // Execution lanes golden.
  const lanes = snapshot.sections.executionLanes;
  assert.equal(lanes.available, true);
  assert.deepEqual(lanes.capacities, { 'ios-heavy': 2 });
  assert.equal(lanes.lanes.length, 1);
  const lane = lanes.lanes[0];
  assert.equal(lane.lane, 'ios-heavy');
  assert.equal(lane.active.length, 2);
  assert.equal(lane.active[0].projectId, 'project-a');
  assert.equal(lane.active[0].projectRoot, '/tmp/fixture-repo/project-a');
  assert.equal(lane.active[0].requestedAt, iso(-7200));
  assert.equal(lane.active[0].since, iso(-3600));
  assert.equal(lane.active[0].attemptKeyPrefix, FULL_ATTEMPT_KEY.slice(0, 12));
  assert.equal(lane.active[0].heartbeatFresh, true);
  assert.deepEqual(lane.active[0].priority, { score: 9, band: 'high', lifecycle: 'development', source: 'manual' });
  assert.equal(lane.active[0].yieldRequested, false);
  assert.equal(lane.active[1].projectId, 'project-d');
  assert.equal(lane.active[1].heartbeatFresh, false);
  assert.equal(lane.ready.length, 1);
  assert.equal(lane.ready[0].expiresInSeconds, 140);
  assert.equal(lane.ready[0].wakeState, 'dispatched');
  assert.equal(lane.ready[0].readyAt, iso(-120));
  assert.equal(lane.queued.length, 2);
  assert.equal(lane.queued[0].projectRoot, ''); // queued fixture entries carry no root
  assert.equal(lane.queued[0].requestedAt, iso(-5400));
  assert.deepEqual(lane.queued.map((entry) => entry.position), [1, 2]);
  assert.equal(lane.queued[0].projectId, 'project-c');
  assert.equal(lane.queued[0].waitingSeconds, 5400);
  assert.deepEqual(lane.queued[0].priority, { score: 6, band: 'standard', lifecycle: 'development', source: 'activity' });
  assert.equal(lane.queued[0].lastWakeFailure, null);
  assert.equal(lane.queued[1].waitingSeconds, 7200);
  assert.deepEqual(lanes.recentTerminal.map((entry) => entry.outcome), ['passed', 'failed', 'passed']);

  // Agent threads golden.
  const threads = snapshot.sections.agentThreads;
  assert.equal(threads.pendingReviews, 1);
  assert.equal(threads.pendingDecisions, 0);
  const detailLane = threads.initiatives[0].lanes[0];
  assert.equal(detailLane.state, 'awaiting-review');
  assert.equal(detailLane.queueDepth, 2);
  assert.equal(detailLane.current.workItemId, 'item-7');
  assert.equal(detailLane.current.state, 'completed-pending-review');
  assert.deepEqual(detailLane.queued.map((item) => [item.position, item.workItemId]), [[1, 'item-8'], [2, 'item-9']]);

  // Bridge golden + sanitization.
  const bridge = snapshot.sections.agentBridge;
  assert.equal(bridge.available, true);
  assert.equal(bridge.agents.length, 1);
  assert.equal(bridge.agents[0].id, 'helper-1');
  assert.equal(bridge.agents[0].heartbeatFresh, true);
  assert.equal(bridge.deliveries.length, 2);
  assert.equal(bridge.deliveries[0].state, 'pending');
  assert.equal(bridge.deliveries[0].attemptKeyPrefix, 'delivery-key');
  assert.equal(bridge.deliveries[1].report.status, 'needs-decision');
  assertSanitized(snapshot);

  // Resources golden.
  const resources = snapshot.sections.resources;
  assert.equal(resources.simulators.leased, 2);
  assert.equal(resources.simulators.staleHeartbeats, 1);
  assert.equal(resources.simulators.manualReserved, 0);
  assert.equal(resources.managedProcesses.active, 1);
  assert.equal(resources.taskArtifacts.activeReservedBytes, 21474836480);
  assert.equal(resources.taskArtifacts.retained, 1);

  // Projects golden.
  const projectA = snapshot.sections.projects.entries.find((entry) => entry.projectId === 'project-a');
  assert.equal(projectA.manualScore, 10);
  assert.equal(projectA.band, 'critical');
  const projectC = snapshot.sections.projects.entries.find((entry) => entry.projectId === 'project-c');
  assert.deepEqual(projectC.waitingOn, [{ lane: 'ios-heavy', state: 'queued', position: 1 }]);
  const projectB = snapshot.sections.projects.entries.find((entry) => entry.projectId === 'project-b');
  assert.deepEqual(projectB.waitingOn, [{ lane: 'ios-heavy', state: 'ready', position: null }]);

  // Maintenance golden.
  const maintenance = snapshot.sections.maintenance;
  assert.equal(maintenance.watchdog.available, true);
  assert.equal(maintenance.watchdog.fresh, true);
  // Fixture watchdog logs carry no resourceCapacity → evidence stays null.
  assert.equal(maintenance.watchdog.capacityEvidence, null);
  assert.equal(maintenance.templateAutoUpdate.status, 'deferred');
  assert.equal(maintenance.laneTrust.available, true); // ENOENT trust file is empty-but-usable
  assert.equal(maintenance.laneTrust.initialized, false);

  // Golden alert list for this fixture: two stale heartbeats (lane + simulator),
  // one awaiting-review thread lane, one needs-decision bridge report.
  const alerts = snapshot.alerts.map((alert) => [alert.kind, alert.severity, alert.id]);
  assert.deepEqual(alerts, [
    ['heartbeat-stale', 'warning', 'heartbeat-stale:lane:ios-heavy:project-d:project-d-at'],
    ['heartbeat-stale', 'warning', 'heartbeat-stale:simulator:project-b:sim-stale'],
    ['awaiting-review', 'attention', 'awaiting-review:initiative-x:detail-lane'],
    ['needs-decision', 'attention', 'needs-decision:bridge:del-2'],
  ]);

  // Stats golden (analytics layer).
  const stats = snapshot.stats;
  assert.ok(stats, 'snapshot must include derived stats');
  assert.deepEqual(stats.totals, { active: 2, ready: 1, queued: 2, projectsActive: 0, alerts: 4 });
  const laneStats = stats.lanes['ios-heavy'];
  assert.deepEqual(laneStats.occupancy, { capacity: 2, active: 2, ready: 1, queued: 2, usedPercent: 250 });
  assert.equal(laneStats.queued.depth, 2);
  assert.equal(laneStats.queued.oldestWaitingSeconds, 7200);
  assert.equal(laneStats.queued.avgWaitingSeconds, 6300);
  // terminalAttempts: -86400s is outside the 24h window; -3600 and -600 count.
  assert.deepEqual(laneStats.recent24h, {
    completed: 2, passed: 1, failed: 1, blocked: 0, cancelled: 0,
    retryChurn: 0, duplicateTerminalEvents: 0, supersededAttempts: 0, passRate: 0.5,
  });
  return configDir;
}

async function testDegradedSections(root) {
  const configDir = path.join(root, 'degraded');
  await fs.mkdir(path.join(configDir, 'agent-bridge'), { recursive: true });
  await writeFile(configDir, 'execution-lanes.json', 'not valid json {{{');
  const target = path.join(configDir, 'simulator-leases-target.json');
  await writeJson(configDir, 'simulator-leases-target.json', { schemaVersion: 1, updatedAt: '', leases: [] });
  await fs.symlink(target, path.join(configDir, 'simulator-leases.json'));
  // Use malformed content rather than POSIX mode bits so the degradation
  // fixture behaves consistently on Windows (where chmod(0o000) does not
  // make a file unreadable to its owner) and macOS/Linux.
  await writeFile(configDir, 'managed-processes.json', 'not valid json {{{');
  await writeJson(configDir, 'task-artifacts.json', {
    schemaVersion: 1,
    updatedAt: '',
    artifacts: [taskArtifact({ projectId: 'project-a', taskId: 'art-only', artifactId: 'artifact-only', reserveBytes: 1024, heartbeatOffset: -30 })],
  });

  const sources = await collectDashboardSources({ configDir, repoRoot: REPO_ROOT, now: NOW });
  const snapshot = buildDashboardSnapshot(sources, { now: NOW, diskFreePercent: 50 });

  assert.equal(snapshot.sections.executionLanes.available, false);
  assert.match(snapshot.sections.executionLanes.error, /json|invalid/i);
  assert.equal(snapshot.sections.resources.simulators.available, false);
  assert.match(snapshot.sections.resources.simulators.error, /regular file/i);
  assert.equal(snapshot.sections.resources.managedProcesses.available, false);
  assert.ok(snapshot.sections.resources.managedProcesses.error.length > 0);
  assert.equal(snapshot.sections.resources.taskArtifacts.available, true);
  assert.equal(snapshot.sections.resources.taskArtifacts.entries.length, 1);
  assert.equal(snapshot.sections.agentThreads.available, true);
  assert.equal(snapshot.sections.agentBridge.available, true);
  // Degraded sections must not fabricate alerts from empty fallback data.
  assert.deepEqual(snapshot.alerts, []);
  // The command entry point itself still succeeds (per-section degradation).
  const viaCommand = await runDashboardSnapshotCommand({ configDir, repo: REPO_ROOT });
  assert.equal(viaCommand.sections.executionLanes.available, false);
  assert.equal(viaCommand.sections.resources.taskArtifacts.available, true);

}

async function testReadOnlyZeroWrites(root, fullConfigDir) {
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    process.stdout.write('  (skipped read-only test as root)\n');
    return;
  }
  const readOnlyDir = path.join(root, 'readonly');
  await fs.cp(fullConfigDir, readOnlyDir, { recursive: true });
  const walk = async (directory) => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await fs.chmod(full, 0o500);
        await walk(full);
      } else if (entry.isFile()) {
        await fs.chmod(full, 0o400);
      }
    }
  };
  await fs.chmod(readOnlyDir, 0o500);
  await walk(readOnlyDir);
  const before = await snapshotDirFingerprint(readOnlyDir);
  const sources = await collectDashboardSources({ configDir: readOnlyDir, repoRoot: REPO_ROOT, now: NOW });
  const snapshot = buildDashboardSnapshot(sources, { now: NOW, diskFreePercent: 50 });
  assert.equal(snapshot.sections.executionLanes.available, true, 'read-only fixture must still aggregate');
  assert.ok(snapshot.alerts.length >= 1, 'read-only fixture must still derive alerts');
  const after = await snapshotDirFingerprint(readOnlyDir);
  assert.equal(after, before, 'aggregation must not write a single byte into the config directory');
  // Restore permissions so cleanup can remove the tree.
  const restore = async (directory) => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await restore(full);
        await fs.chmod(full, 0o700);
      } else if (entry.isFile()) {
        await fs.chmod(full, 0o600);
      }
    }
  };
  await restore(readOnlyDir);
  await fs.chmod(readOnlyDir, 0o700); // restore the root too, so cleanup can remove it
}

function testCliDispatch(configDir) {
  const result = spawnSync(process.execPath, [
    path.join(SCRIPT_DIR, 'devrules.mjs'),
    'dashboard', 'snapshot',
    '--config-dir', configDir,
    '--repo', REPO_ROOT,
    '--json',
  ], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60_000 });
  assert.equal(result.status, 0, `CLI exit 0 expected, got ${result.status}: ${result.stderr}`);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.schemaVersion, DASHBOARD_SNAPSHOT_SCHEMA_VERSION);
  assert.ok(parsed.generatedAt.length > 0);
  for (const section of ['executionLanes', 'agentThreads', 'agentBridge', 'resources', 'projects', 'maintenance']) {
    assert.ok(section in parsed.sections, `CLI snapshot must include section ${section}`);
  }
  assert.equal(typeof parsed.device.hostname, 'string');
  assertSanitized(parsed);
  return result.stdout;
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-snapshot-selftest-'));
  const previousActivityDir = process.env.DEVRULES_PROJECT_ACTIVITY_DIR;
  process.env.DEVRULES_PROJECT_ACTIVITY_DIR = path.join(root, 'project-activity');
  try {
    const thresholds = await readRepoThresholds();

    const startedAt = Date.now();
    await testEmptyRegistries(root);
    const fullConfigDir = await testFullFixture(root, thresholds);
    await testDegradedSections(root);
    await testAllAlerts(root, thresholds);
    await testReadOnlyZeroWrites(root, fullConfigDir);
    testCliDispatch(fullConfigDir);

    // Performance budget: the plan requires a typical device snapshot well
    // under 200ms; the bound here is generous to avoid flakiness on loaded
    // machines while still catching pathological regressions.
    const timingStart = Date.now();
    const sources = await collectDashboardSources({ configDir: fullConfigDir, repoRoot: REPO_ROOT, now: NOW });
    buildDashboardSnapshot(sources, { now: NOW, diskFreePercent: 50 });
    const timingMs = Date.now() - timingStart;
    assert.ok(timingMs < 1000, `aggregation took ${timingMs}ms; expected < 1000ms`);

    process.stdout.write(`dashboard snapshot selftest: PASS (fixture aggregation ${timingMs}ms, total ${Date.now() - startedAt}ms)\n`);
  } finally {
    if (previousActivityDir === undefined) delete process.env.DEVRULES_PROJECT_ACTIVITY_DIR;
    else process.env.DEVRULES_PROJECT_ACTIVITY_DIR = previousActivityDir;
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.stack || String(error));
  process.exitCode = 1;
});
