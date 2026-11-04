// Read-only dashboard snapshot aggregator (`devrules dashboard snapshot`).
//
// Consumes the device-local registries under `~/.config/devrules` through the
// existing fail-closed readers and emits a single versioned JSON contract for
// renderers (menu bar app, future TUI adapters). The command has no mutate
// surface: it never writes, never locks, never triggers resource admission
// sampling, and never performs host actions. Each source section fails closed
// independently (`available:false` + `error`), so a broken registry degrades
// one section instead of the whole snapshot.
//
// Contract details live in references/macos-menubar-dashboard-plan.md (§4).

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DASHBOARD_SNAPSHOT_SCHEMA_VERSION, dashboardThresholds, terminalAttemptMetrics, terminalIdentityKey } from './dashboard-contract.mjs';
import { collectDashboardSources, probeDiskFreePercent } from './dashboard-sources.mjs';
import { executionLanesSection, agentThreadsSection, agentBridgeSection } from './dashboard-activity.mjs';
import { resourcesSection, projectsSection, maintenanceSection } from './dashboard-resources.mjs';
import { deriveDashboardAlerts } from './dashboard-alerts.mjs';

export { DASHBOARD_SNAPSHOT_SCHEMA_VERSION, ATTEMPT_KEY_PREFIX_LENGTH, DASHBOARD_THRESHOLD_DEFAULTS, DASHBOARD_TUNING, attemptKeyPrefix, terminalAttemptMetrics, dashboardThresholds } from './dashboard-contract.mjs';
export { readLastJsonDocument, probeDiskFreePercent, collectDashboardSources } from './dashboard-sources.mjs';
export { executionLanesSection, agentThreadsSection, agentBridgeSection } from './dashboard-activity.mjs';
export { resourcesSection, projectsSection, maintenanceSection } from './dashboard-resources.mjs';
export { deriveDashboardAlerts } from './dashboard-alerts.mjs';

export function defaultDashboardConfigDir(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules');
}

function defaultDashboardRepoRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
}

const STATS_WINDOW_HOURS = 24;

export function buildDashboardStats(sources, sections, alerts, now = new Date()) {
  const statsLanes = {};
  if (sections.executionLanes.available) {
    const registry = sources.lanes.registry;
    const cutoffMs = now.getTime() - STATS_WINDOW_HOURS * 3600_000;
    for (const lane of sections.executionLanes.lanes) {
      const capacity = sections.executionLanes.capacities[lane.lane] ?? null;
      const used = lane.active.length + lane.ready.length + lane.queued.length;
      const waiting = lane.queued
        .map((entry) => entry.waitingSeconds)
        .filter((seconds) => seconds !== null);
      const avgWaiting = waiting.length
        ? Math.round(waiting.reduce((sum, seconds) => sum + seconds, 0) / waiting.length)
        : null;
      const oldestWaiting = waiting.length ? Math.max(...waiting) : null;
      const laneAttempts = registry.terminalAttempts.filter((attempt) => (
        attempt.lane === lane.lane && Date.parse(attempt.finishedAt) <= now.getTime()
      ));
      // Canonicalize before the window filter: a later duplicate cannot revive
      // an old terminal attempt as a new outcome in the current window.
      const recentKeys = new Set(terminalAttemptMetrics(laneAttempts).canonicalAttempts
        .filter(attempt => Date.parse(attempt.finishedAt) > cutoffMs).map(terminalIdentityKey));
      const outcomeMetrics = terminalAttemptMetrics(laneAttempts.filter(attempt => recentKeys.has(terminalIdentityKey(attempt))));
      const passed = outcomeMetrics.executedSuccess;
      const failed = outcomeMetrics.executedFailure;
      const blocked = outcomeMetrics.blocked;
      const completed = passed + failed + blocked + outcomeMetrics.cancellation;
      statsLanes[lane.lane] = {
        occupancy: {
          capacity,
          active: lane.active.length,
          ready: lane.ready.length,
          queued: lane.queued.length,
          usedPercent: capacity ? Math.round((used / capacity) * 100) : null,
        },
        queued: {
          depth: lane.queued.length,
          oldestWaitingSeconds: oldestWaiting,
          avgWaitingSeconds: avgWaiting,
        },
        recent24h: {
          completed,
          passed,
          failed,
          blocked,
          cancelled: outcomeMetrics.cancellation,
          retryChurn: outcomeMetrics.retryChurn,
          duplicateTerminalEvents: outcomeMetrics.duplicateTerminalEvents,
          supersededAttempts: outcomeMetrics.supersededAttempts,
          passRate: passed + failed ? Math.round((passed / (passed + failed)) * 1000) / 1000 : null,
        },
      };
    }
  }
  return {
    lanes: statsLanes,
    totals: {
      active: sections.executionLanes.lanes.reduce((sum, lane) => sum + lane.active.length, 0),
      ready: sections.executionLanes.lanes.reduce((sum, lane) => sum + lane.ready.length, 0),
      queued: sections.executionLanes.lanes.reduce((sum, lane) => sum + lane.queued.length, 0),
      projectsActive: sections.projects.entries.filter((entry) => entry.activityStatus === 'active').length,
      alerts: alerts.length,
    },
  };
}

// ---------------------------------------------------------------------------
// Snapshot assembly + CLI entry
// ---------------------------------------------------------------------------

export function buildDashboardSnapshot(sources, { now = new Date(), diskFreePercent = null, hostname = os.hostname() } = {}) {
  const thresholds = dashboardThresholds(sources.config);
  const sections = {
    executionLanes: executionLanesSection(sources.lanes, sources.priorities, thresholds, now),
    agentThreads: agentThreadsSection(sources.threads, now),
    agentBridge: agentBridgeSection(sources.bridge, now),
    resources: resourcesSection(sources, thresholds, now),
    projects: projectsSection(sources, now),
    maintenance: maintenanceSection(sources, thresholds, now),
  };
  const snapshot = {
    schemaVersion: DASHBOARD_SNAPSHOT_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    tool: {
      templateVersion: sources.template?.available ? String(sources.template.value?.version || '') : '',
      revision: sources.template?.available ? Number(sources.template.value?.revision) || 0 : 0,
    },
    thresholds: {
      source: thresholds.source,
      values: thresholds.values,
    },
    device: {
      hostname,
      configDir: sources.configDir,
      diskFreePercent,
    },
    sections,
    alerts: [],
  };
  snapshot.alerts = deriveDashboardAlerts(snapshot, { now, thresholds });
  snapshot.stats = buildDashboardStats(sources, sections, snapshot.alerts, now);
  return snapshot;
}

export async function runDashboardSnapshotCommand(options = {}) {
  const configDir = path.resolve(String(
    options['config-dir'] ?? options.configDir ?? defaultDashboardConfigDir(),
  ));
  const repoRoot = path.resolve(String(
    options['repo'] ?? options.repo ?? options['repo-root'] ?? defaultDashboardRepoRoot(),
  ));
  const now = new Date();
  const sources = await collectDashboardSources({ configDir, repoRoot, now });
  const diskFreePercent = await probeDiskFreePercent(configDir);
  return buildDashboardSnapshot(sources, { now, diskFreePercent });
}

export function renderDashboardSnapshotSummary(snapshot) {
  const sections = snapshot.sections;
  const laneText = sections.executionLanes.lanes.map((lane) => {
    const capacity = sections.executionLanes.capacities[lane.lane] ?? '?';
    return `${lane.lane} active=${lane.active.length} ready=${lane.ready.length} queued=${lane.queued.length} (cap ${capacity})`;
  }).join(' · ') || 'none';
  const lines = [
    `Dashboard snapshot v${snapshot.schemaVersion} (${snapshot.generatedAt})`,
    `Lanes: ${laneText}`,
    `Threads: initiatives=${sections.agentThreads.initiatives.length} pendingReviews=${sections.agentThreads.pendingReviews} pendingDecisions=${sections.agentThreads.pendingDecisions}`,
    `Bridge: agents=${sections.agentBridge.agents.length} deliveries=${sections.agentBridge.deliveries.length} pending=${sections.agentBridge.pendingCount}`,
    `Resources: simulators=${sections.resources.simulators.leased} processes=${sections.resources.managedProcesses.active} artifacts=${sections.resources.taskArtifacts.entries.length}`,
    `Projects: ${sections.projects.entries.length}`,
    `Maintenance: watchdog=${sections.maintenance.watchdog.available ? (sections.maintenance.watchdog.fresh ? 'fresh' : 'stale') : 'absent'}`,
    `Alerts: ${snapshot.alerts.length}`,
  ];
  for (const alert of snapshot.alerts) {
    lines.push(`- [${alert.severity}] ${alert.kind}: ${alert.message}`);
  }
  return lines.join('\n');
}
