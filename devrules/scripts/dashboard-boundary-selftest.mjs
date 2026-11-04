import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  readLastJsonDocument, collectDashboardSources, terminalAttemptMetrics, executionLanesSection,
  dashboardThresholds, buildDashboardStats, maintenanceSection, projectsSection,
} from './devrules-lib/dashboard-snapshot.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-boundary-')));
try {
  const file = path.join(root, 'log.jsonl');
  const earlier = { status: 'earlier-complete', detail: { nested: true } };
  for (const prefix of [JSON.stringify(earlier), JSON.stringify(earlier, null, 2)]) {
    await fs.writeFile(file, `${prefix}\n{\n  "status": "truncated"`);
    assert.deepEqual(await readLastJsonDocument(file), earlier);
  }
  await fs.writeFile(file, '{\n  "wrapper":\n  {"status":"nested-only"}\n');
  assert.equal(await readLastJsonDocument(file), null);
  const latest = { status: 'latest', escaped: '\\"}\n{' };
  await fs.writeFile(file, `${JSON.stringify(earlier)}\n${JSON.stringify(latest, null, 2)}\n`);
  assert.deepEqual(await readLastJsonDocument(file), latest);
  // A bounded tail beginning partway through a line cannot promote it to a document start.
  await fs.writeFile(file, `prefix${JSON.stringify(latest)}`);
  assert.equal(await readLastJsonDocument(file, { maxBytes: Buffer.byteLength(JSON.stringify(latest)) }), null);
  for (const maxBytes of [0, -1, 1.5, NaN, Infinity, '10']) {
    assert.equal(await readLastJsonDocument(file, { maxBytes }), null);
  }

  for (const source of ['log', 'config']) {
    for (const kind of ['replace', ...(process.platform === 'win32' ? [] : ['symlink'])]) {
      const directory = path.join(root, `${source}-${kind}`);
      await fs.mkdir(directory);
      const target = path.join(directory, source === 'log' ? 'log.jsonl' : 'config.json');
      const replacement = path.join(directory, 'synthetic-protected.json');
      await fs.writeFile(target, '{"status":"original"}\n');
      await fs.writeFile(replacement, '{"status":"synthetic-target"}\n');
      const original = { open: fs.open, readFile: fs.readFile };
      let changed = false;
      let reads = 0;
      const handles = [];
      async function replace(filePath) {
        if (filePath !== target || changed) return;
        await fs.rename(target, path.join(directory, 'old.json'));
        if (kind === 'symlink') await fs.symlink(replacement, target);
        else await fs.copyFile(replacement, target);
        changed = true;
      }
      fs.readFile = async function(filePath, ...args) {
        await replace(filePath);
        if (filePath === target) reads += 1;
        return original.readFile.call(this, filePath, ...args);
      };
      fs.open = async function(filePath, ...args) {
        await replace(filePath);
        const handle = await original.open.call(this, filePath, ...args);
        if (filePath === target) {
          handles.push(handle);
          for (const method of ['read', 'readFile']) {
            const originalRead = handle[method];
            handle[method] = function(...input) { reads += 1; return originalRead.apply(this, input); };
          }
        }
        return handle;
      };
      try {
        if (source === 'log') assert.equal(await readLastJsonDocument(target), null);
        else {
          const sources = await collectDashboardSources({ repoRoot: directory, configDir: path.join(directory, 'state') });
          assert.equal(sources.config.available, false);
          assert.equal(sources.config.value, null);
        }
        assert.equal(changed, true);
        assert.equal(reads, 0, `${source}/${kind}: reject changed identity before content reads`);
        assert(handles.every(handle => handle.fd === -1));
      } finally { Object.assign(fs, original); }
    }
  }
} finally { await fs.rm(root, { recursive: true, force: true }); }

const now = new Date('2026-09-20T12:00:00Z');
const iso = offsetSeconds => new Date(now.getTime() + offsetSeconds * 1000).toISOString();
const truthfulTerminalMetrics = terminalAttemptMetrics([
  { lane: 'ios-heavy', projectId: 'p', taskId: 't', attemptKey: 'a', outcome: 'passed', finishedAt: iso(-30) },
  { lane: 'ios-heavy', projectId: 'p', taskId: 't', attemptKey: 'a', outcome: 'cancelled', finishedAt: iso(-20) },
  { lane: 'ios-heavy', projectId: 'p', taskId: 't', attemptKey: 'b', outcome: 'failed', finishedAt: iso(-10) },
]);
assert.equal(truthfulTerminalMetrics.executedSuccess, 1, 'first terminal outcome is immutable');
assert.equal(truthfulTerminalMetrics.cancellation, 0, 'duplicate cancellation cannot regress a passed attempt');
assert.equal(truthfulTerminalMetrics.executedFailure, 1);
assert.equal(truthfulTerminalMetrics.retryChurn, 1);
assert.equal(truthfulTerminalMetrics.duplicateTerminalEvents, 1);


const thresholds = dashboardThresholds({ available: false });
const missing = { available: false, error: 'fixture-unavailable' };
const attempt = { lane: 'heavy', projectId: 'fixture', taskId: 'task', attemptId: 'a', attemptKey: 'a' };
const metrics = terminalAttemptMetrics([
  { ...attempt, finishedAt: '2026-09-20T10:00:00+02:00', outcome: 'passed' },
  { ...attempt, finishedAt: '2026-09-20T09:00:00Z', outcome: 'failed' },
]);
assert.equal(metrics.executedSuccess, 1);
assert.equal(metrics.executedFailure, 0);
assert.equal(metrics.duplicateTerminalEvents, 1);
const registry = { capacities: { heavy: 1 }, entries: [
  { ...attempt, state: 'active', sequence: 1, lastHeartbeatAt: '2027-01-01T00:00:00Z' },
], terminalAttempts: [
  { ...attempt, finishedAt: '2027-01-01T00:00:00Z', outcome: 'passed' },
  { ...attempt, attemptId: 'b', finishedAt: now.toISOString(), outcome: 'failed' },
] };
const lanes = { available: true, registry };
const executionLanes = executionLanesSection(lanes, missing, thresholds, now);
assert.equal(executionLanes.lanes[0].active[0].heartbeatFresh, false);
const stats = buildDashboardStats({ lanes }, { executionLanes, projects: { entries: [] } }, [], now);
assert.equal(stats.lanes.heavy.recent24h.completed, 1);
assert.equal(stats.lanes.heavy.recent24h.passed, 0);
registry.terminalAttempts = [
  { ...attempt, finishedAt: '2026-09-18T12:00:00Z', outcome: 'passed' },
  { ...attempt, finishedAt: '2026-09-20T11:00:00Z', outcome: 'cancelled' },
];
assert.equal(buildDashboardStats({ lanes }, { executionLanes, projects: { entries: [] } }, [], now)
  .lanes.heavy.recent24h.completed, 0, 'a duplicate cannot revive an old terminal attempt');
registry.terminalAttempts = [
  { ...attempt, finishedAt: '2026-09-20T10:00:00+02:00', outcome: 'passed' },
  { ...attempt, attemptId: 'b', finishedAt: '2026-09-20T09:00:00Z', outcome: 'failed' },
];
assert.equal(executionLanesSection(lanes, missing, thresholds, now).recentTerminal[0].outcome, 'failed');
const maintenance = maintenanceSection({ watchdogLog: { available: true, mtimeMs: now.getTime() + 60_000 },
  idleMaintenanceLog: missing, templateUpdateLog: missing, templateUpdateStatus: missing, trust: missing,
}, thresholds, now);
assert.equal(maintenance.watchdog.fresh, false);
for (const value of [true, false, [1], {}, null]) {
  assert.equal(dashboardThresholds({ available: true, value: { idleResourceMaintenance: { simulatorLeaseHeartbeatTtlMinutes: value } } })
    .values.simulatorLeaseHeartbeatTtlMinutes, thresholds.values.simulatorLeaseHeartbeatTtlMinutes);
}
assert.equal(dashboardThresholds({ available: true, value: { idleResourceMaintenance: { simulatorLeaseHeartbeatTtlMinutes: '30' } } })
  .values.simulatorLeaseHeartbeatTtlMinutes, 30);
const projects = projectsSection({ lanes: missing, priorities: missing, lifecycle: missing }, now);
assert.equal(projects.available, false);
assert.match(projects.error, /fixture-unavailable/);
console.log('dashboard boundary selftest: PASS');
