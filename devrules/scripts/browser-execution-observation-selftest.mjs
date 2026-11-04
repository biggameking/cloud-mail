#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assessBrowserExecutionHealth,
} from './devrules-lib/browser-execution-health.mjs';
import {
  guardBrowserExecutionTransition,
  preflightBrowserExecutionTransition,
  recordBrowserExecutionObservation,
  summarizeBrowserExecutionObservations,
} from './devrules-lib/browser-execution-observations.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const browserFixWorkflow = await fs.readFile(path.join(repositoryRoot, 'workflows', 'browser-automation-fix.md'), 'utf8');
const browserExecutionWorkflow = await fs.readFile(path.join(repositoryRoot, 'workflows', 'codex-browser-execution.md'), 'utf8');
assert.match(browserFixWorkflow, /Persistent Storage And Refresh-Loop Branch/);
assert.match(browserFixWorkflow, /storage-failure/);
assert.match(browserFixWorkflow, /Authenticated Session-Downgrade Branch/);
assert.match(browserFixWorkflow, /session-downgrade/);
assert.match(browserFixWorkflow, /awaiting-user-presence/);
assert.match(browserFixWorkflow, /Preventive landmark readback/);
assert.match(browserFixWorkflow, /recoverable quarantine/);
assert.match(browserFixWorkflow, /Preventive transition preflight/);
assert.match(browserFixWorkflow, /unchanged-retry/);
assert.match(browserFixWorkflow, /browser observation guard/);
assert.match(browserFixWorkflow, /browser observation health/);
assert.match(browserFixWorkflow, /storageProbe/);
assert.match(browserFixWorkflow, /Compatibility, Version-Skew, And Crash\/Modal Branch/);
assert.match(browserFixWorkflow, /version-mismatch/);
assert.match(browserFixWorkflow, /unchanged-transition/);
assert.match(browserExecutionWorkflow, /selective early health check/);
assert.match(browserExecutionWorkflow, /Authenticated Session-Downgrade Branch/);
assert.match(browserExecutionWorkflow, /fresh visible landmark read/);
assert.match(browserExecutionWorkflow, /advisory guard/);
assert.match(browserExecutionWorkflow, /browser observation health/);
assert.match(browserExecutionWorkflow, /transition preflight/);
assert.match(browserExecutionWorkflow, /changed state/);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-browser-observation-'));
const repo = path.join(root, 'repo');
const dataRoot = path.join(root, 'private-data');
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devrules.mjs');

function git(args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}

const baseline = {
  observedAt: '2026-08-09T01:00:00.000Z',
  parentObservationId: '',
  routeClass: 'external-source',
  lanes: ['in-app-browser'],
  outcome: 'succeeded',
  durationMs: 2000,
  stepCount: 3,
  navigationCount: 1,
  retryCount: 0,
  stallSignalCount: 0,
  fallbackClass: 'none',
  signals: [],
  verificationOutcome: 'passed',
  cleanupOutcome: 'complete',
};

try {
  await fs.mkdir(repo);
  git(['init']);
  git(['config', 'user.name', 'Browser Observation Selftest']);
  git(['config', 'user.email', 'browser-observation@example.invalid']);
  await fs.writeFile(path.join(repo, 'README.md'), '# fixture\n');
  git(['add', 'README.md']);
  git(['commit', '-m', 'fixture']);

  const dryRun = await recordBrowserExecutionObservation(baseline, {
    repo,
    dataRoot,
    homeDir: root,
    devrulesVersion: '5.10.0',
  });
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.access(dataRoot));

  const recorded = await recordBrowserExecutionObservation(baseline, {
    repo,
    dataRoot,
    homeDir: root,
    devrulesVersion: '5.10.0',
    apply: true,
  });
  assert.equal(recorded.status, 'recorded');
  assert.doesNotMatch(JSON.stringify(recorded), new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const storedPath = path.join(dataRoot, recorded.observation.repoRef, `${recorded.observation.observationId}.json`);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(storedPath)).mode & 0o777, 0o600);
    assert.equal((await fs.stat(path.dirname(storedPath))).mode & 0o777, 0o700);
  }

  const repeated = await recordBrowserExecutionObservation(baseline, {
    repo,
    dataRoot,
    homeDir: root,
    devrulesVersion: '5.10.0',
    apply: true,
  });
  assert.equal(repeated.status, 'current');

  await recordBrowserExecutionObservation({
    ...baseline,
    observedAt: '2026-08-09T02:00:00.000Z',
    lanes: ['in-app-browser', 'exact-profile-chrome'],
    outcome: 'succeeded',
    durationMs: 5000,
    stepCount: 8,
    navigationCount: 3,
    retryCount: 1,
    stallSignalCount: 2,
    fallbackClass: 'exact-session',
    signals: ['page-stagnation', 'refresh-loop', 'storage-failure', 'session-downgrade', 'version-mismatch', 'challenge', 'challenge'],
    cleanupOutcome: 'handoff-preserved',
  }, {
    repo,
    dataRoot,
    homeDir: root,
    devrulesVersion: '5.10.0',
    apply: true,
  });

  const summary = await summarizeBrowserExecutionObservations({ repo, dataRoot, homeDir: root });
  assert.equal(summary.overall.count, 2);
  assert.deepEqual(summary.overall.durationMs, { p50: 2000, p90: 5000 });
  assert.equal(summary.overall.fallbackRate, 50);
  assert.equal(summary.overall.retryCount, 1);
  assert.equal(summary.overall.stallSignalCount, 2);
  assert.equal(summary.overall.signals.challenge, 1);
  assert.equal(summary.overall.signals['refresh-loop'], 1);
  assert.equal(summary.overall.signals['storage-failure'], 1);
  assert.equal(summary.overall.signals['session-downgrade'], 1);
  assert.equal(summary.overall.signals['version-mismatch'], 1);
  assert.equal(summary.byVersion['5.10.0'].count, 2);

  const guardBefore = await guardBrowserExecutionTransition({
    phase: 'before-transition',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: [],
  }, { repo });
  assert.equal(guardBefore.guard.recommendedAction, 'continue');
  assert.equal(guardBefore.guard.automaticAction, 'none');
  assert.equal(guardBefore.guard.retryDisposition, 'single-transition');

  const guardDowngrade = await guardBrowserExecutionTransition({
    phase: 'after-transition',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'unauthenticated-shell',
    signals: [],
  }, { repo });
  assert.equal(guardDowngrade.guard.recommendedAction, 'stop-preserve');
  assert.equal(guardDowngrade.guard.reasonCode, 'session-downgrade');
  assert.equal(guardDowngrade.guard.recoveryMode, 'await-changed-state');
  assert.equal(guardDowngrade.guard.retryDisposition, 'blocked-until-changed-state');
  assert.equal(guardDowngrade.guard.changedStateRequired, true);

  const guardLoop = await guardBrowserExecutionTransition({
    phase: 'after-transition',
    lane: 'in-app-browser',
    baselineState: 'unknown',
    currentState: 'unknown',
    signals: ['refresh-loop'],
  }, { repo });
  assert.equal(guardLoop.guard.recommendedAction, 'stop-preserve');
  assert.equal(guardLoop.guard.reasonCode, 'refresh-loop');

  const guardVersionMismatch = await guardBrowserExecutionTransition({
    phase: 'before-transition',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: ['version-mismatch'],
  }, { repo });
  assert.equal(guardVersionMismatch.guard.recommendedAction, 'stop-preserve');
  assert.equal(guardVersionMismatch.guard.reasonCode, 'version-mismatch');
  assert.equal(guardVersionMismatch.guard.changedStateRequired, true);

  const guardCrashModal = await guardBrowserExecutionTransition({
    phase: 'recovery',
    lane: 'in-app-browser',
    baselineState: 'unknown',
    currentState: 'unknown',
    signals: ['app-crash', 'persistent-modal'],
  }, { repo });
  assert.equal(guardCrashModal.guard.recommendedAction, 'stop-preserve');
  assert.equal(guardCrashModal.guard.reasonCode, 'app-crash');

  const guardUnchanged = await guardBrowserExecutionTransition({
    phase: 'recovery',
    lane: 'in-app-browser',
    baselineState: 'unauthenticated-shell',
    currentState: 'unauthenticated-shell',
    signals: ['unchanged-transition'],
  }, { repo });
  assert.equal(guardUnchanged.guard.recommendedAction, 'stop-preserve');
  assert.equal(guardUnchanged.guard.reasonCode, 'unchanged-transition');

  const guardPresence = await guardBrowserExecutionTransition({
    phase: 'recovery',
    lane: 'in-app-browser',
    baselineState: 'unauthenticated-shell',
    currentState: 'unauthenticated-shell',
    signals: ['user-presence'],
  }, { repo });
  assert.equal(guardPresence.guard.recommendedAction, 'awaiting-user-presence');
  assert.equal(guardPresence.guard.recoveryMode, 'same-lane-user-presence');
  assert.equal(guardPresence.guard.retryDisposition, 'blocked-until-user-presence');

  const guardInspect = await guardBrowserExecutionTransition({
    phase: 'after-transition',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: ['repeated-action'],
  }, { repo });
  assert.equal(guardInspect.guard.recommendedAction, 'pause-and-inspect');

  const guardCallerIdentity = await guardBrowserExecutionTransition({
    phase: 'after-transition',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: ['caller-identity'],
  }, { repo });
  assert.equal(guardCallerIdentity.guard.recommendedAction, 'pause-and-inspect');
  assert.equal(guardCallerIdentity.guard.reasonCode, 'caller-identity');
  assert.equal(guardCallerIdentity.guard.retryDisposition, 'one-bounded-readback');
  assert.equal(guardCallerIdentity.guard.changedStateRequired, false);
  assert.match(guardCallerIdentity.guard.nextStep, /exact managed browser\/tab binding/);
  assert.match(guardCallerIdentity.guard.nextStep, /ChatGPT stays on its verified paired Chrome profile, never the in-app browser or another profile/);

  for (const [signal, expectedAction] of [
    ['ownership-conflict', 'stop-preserve'],
    ['user-presence', 'awaiting-user-presence'],
  ]) {
    const combined = await guardBrowserExecutionTransition({
      phase: 'after-transition',
      lane: 'exact-profile-chrome',
      baselineState: 'authenticated-target',
      currentState: 'authenticated-target',
      signals: ['caller-identity', signal],
    }, { repo });
    assert.equal(combined.guard.recommendedAction, expectedAction,
      `caller identity must not override ${signal}`);
    assert.equal(combined.guard.changedStateRequired, true);
  }

  const preflightFirst = await preflightBrowserExecutionTransition({
    action: 'navigation',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: [],
    repeatCount: 0,
    stateChangedSinceLastRead: false,
  }, { repo });
  assert.equal(preflightFirst.command, 'browser observation preflight');
  assert.equal(preflightFirst.guard.recommendedAction, 'continue');
  assert.equal(preflightFirst.guard.reasonCode, 'no-actionable-signal');

  const preflightChangedRetry = await preflightBrowserExecutionTransition({
    action: 'relaunch',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: [],
    repeatCount: 1,
    stateChangedSinceLastRead: true,
  }, { repo });
  assert.equal(preflightChangedRetry.guard.recommendedAction, 'continue');
  assert.equal(preflightChangedRetry.guard.reasonCode, 'changed-state-retry');
  assert.equal(preflightChangedRetry.guard.retryDisposition, 'single-transition-after-change');

  const preflightUnchangedRetry = await preflightBrowserExecutionTransition({
    action: 'reload',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: [],
    repeatCount: 1,
    stateChangedSinceLastRead: false,
  }, { repo });
  assert.equal(preflightUnchangedRetry.guard.recommendedAction, 'stop-preserve');
  assert.equal(preflightUnchangedRetry.guard.reasonCode, 'unchanged-retry');
  assert.equal(preflightUnchangedRetry.guard.retryDisposition, 'blocked-until-changed-state');
  assert.equal(preflightUnchangedRetry.guard.changedStateRequired, true);

  const preflightIncident = await preflightBrowserExecutionTransition({
    action: 'dismissal',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: ['persistent-modal'],
    repeatCount: 0,
    stateChangedSinceLastRead: false,
  }, { repo });
  assert.equal(preflightIncident.guard.recommendedAction, 'stop-preserve');
  assert.equal(preflightIncident.guard.reasonCode, 'persistent-modal');

  const healthUnavailable = await assessBrowserExecutionHealth({
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    storageProbe: 'unsupported',
    signals: [],
    repeatCount: 0,
    stateChangedSinceLastRead: false,
  }, { repo });
  assert.equal(healthUnavailable.command, 'browser observation health');
  assert.equal(healthUnavailable.guard.recommendedAction, 'continue');
  assert.equal(healthUnavailable.guard.reasonCode, 'health-check-unavailable');
  assert.equal(healthUnavailable.guard.changedStateRequired, false);

  const healthPassed = await assessBrowserExecutionHealth({
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    storageProbe: 'healthy',
    signals: [],
    repeatCount: 0,
    stateChangedSinceLastRead: false,
  }, { repo });
  assert.equal(healthPassed.guard.reasonCode, 'health-check-passed');

  const healthFailed = await assessBrowserExecutionHealth({
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    storageProbe: 'timeout',
    signals: [],
    repeatCount: 0,
    stateChangedSinceLastRead: false,
  }, { repo });
  assert.equal(healthFailed.guard.recommendedAction, 'stop-preserve');
  assert.equal(healthFailed.guard.reasonCode, 'storage-failure');
  assert.equal(healthFailed.guard.changedStateRequired, true);

  const healthUnchanged = await assessBrowserExecutionHealth({
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    storageProbe: 'not-run',
    signals: [],
    repeatCount: 1,
    stateChangedSinceLastRead: false,
  }, { repo });
  assert.equal(healthUnchanged.guard.recommendedAction, 'stop-preserve');
  assert.equal(healthUnchanged.guard.reasonCode, 'unchanged-retry');

  await assert.rejects(
    () => assessBrowserExecutionHealth({
      lane: 'in-app-browser',
      baselineState: 'authenticated-target',
      currentState: 'authenticated-target',
      storageProbe: 'healthy',
      signals: [],
      repeatCount: 0,
      stateChangedSinceLastRead: 'false',
    }, { repo }),
    /stateChangedSinceLastRead must be a boolean/,
  );

  await assert.rejects(
    () => recordBrowserExecutionObservation({ ...baseline, lanes: ['exact-profile-chrome'] }, { repo, dataRoot }),
    /begin with the in-app browser lane/,
  );
  await assert.rejects(
    () => recordBrowserExecutionObservation({ ...baseline, rawUrl: 'https:\/\/example.invalid' }, { repo, dataRoot }),
    /unsupported fields: rawUrl/,
  );
  await assert.rejects(
    () => recordBrowserExecutionObservation({ ...baseline, signals: 'page text is not a signal array' }, { repo, dataRoot }),
    /signals must be an array/,
  );
  await assert.rejects(
    () => recordBrowserExecutionObservation({ ...baseline, lanes: ['in-app-browser', 'exact-profile-chrome'] }, { repo, dataRoot }),
    /fallbackClass must be none/,
  );
  await assert.rejects(
    () => guardBrowserExecutionTransition({ phase: 'after-transition', lane: 'in-app-browser', baselineState: 'authenticated-target', currentState: 'authenticated-target', signals: [], rawUrl: 'https://example.invalid' }, { repo }),
    /unsupported fields: rawUrl/,
  );
  await assert.rejects(
    () => preflightBrowserExecutionTransition({
      action: 'reload',
      lane: 'in-app-browser',
      baselineState: 'authenticated-target',
      currentState: 'authenticated-target',
      signals: [],
      repeatCount: 1,
      stateChangedSinceLastRead: 'false',
    }, { repo }),
    /stateChangedSinceLastRead must be a boolean/,
  );

  const cliSummary = JSON.parse(execFileSync(process.execPath, [
    cli,
    'browser',
    'observation',
    'summary',
    '--repo',
    repo,
    '--data-root',
    dataRoot,
    '--json',
  ], { encoding: 'utf8' }));
  assert.equal(cliSummary.command, 'browser observation summary');
  assert.equal(cliSummary.overall.count, 2);

  const guardInput = path.join(root, 'guard.json');
  await fs.writeFile(guardInput, JSON.stringify({
    phase: 'after-transition',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'unauthenticated-shell',
    signals: [],
  }));
  const cliGuard = JSON.parse(execFileSync(process.execPath, [
    cli,
    'browser',
    'observation',
    'guard',
    '--repo',
    repo,
    '--input',
    guardInput,
    '--json',
  ], { encoding: 'utf8' }));
  assert.equal(cliGuard.command, 'browser observation guard');
  assert.equal(cliGuard.guard.recommendedAction, 'stop-preserve');

  const preflightInput = path.join(root, 'preflight.json');
  await fs.writeFile(preflightInput, JSON.stringify({
    action: 'reload',
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    signals: [],
    repeatCount: 1,
    stateChangedSinceLastRead: false,
  }));
  const cliPreflight = JSON.parse(execFileSync(process.execPath, [
    cli,
    'browser',
    'observation',
    'preflight',
    '--repo',
    repo,
    '--input',
    preflightInput,
    '--json',
  ], { encoding: 'utf8' }));
  assert.equal(cliPreflight.command, 'browser observation preflight');
  assert.equal(cliPreflight.guard.reasonCode, 'unchanged-retry');

  const healthInput = path.join(root, 'health.json');
  await fs.writeFile(healthInput, JSON.stringify({
    lane: 'in-app-browser',
    baselineState: 'authenticated-target',
    currentState: 'authenticated-target',
    storageProbe: 'timeout',
    signals: [],
    repeatCount: 0,
    stateChangedSinceLastRead: false,
  }));
  const cliHealth = JSON.parse(execFileSync(process.execPath, [
    cli,
    'browser',
    'observation',
    'health',
    '--repo',
    repo,
    '--input',
    healthInput,
    '--json',
  ], { encoding: 'utf8' }));
  assert.equal(cliHealth.command, 'browser observation health');
  assert.equal(cliHealth.guard.reasonCode, 'storage-failure');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('browser execution observation selftest: PASS');
