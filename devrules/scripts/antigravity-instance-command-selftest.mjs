#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ANTIGRAVITY_BUILD_POLICY,
  ensureAntigravityInstances,
  inspectAntigravityInstances,
  parseAntigravityArgs,
  runAntigravityInstanceCli,
} from './devrules-lib/antigravity-instance-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-antigravity-manager-'));
const configRoot = path.join(temp, 'config');
const externalRoot = path.join(configRoot, 'external-agents');
const geminiRoot = path.join(externalRoot, 'gemini');
const routeConfigPath = path.join(geminiRoot, 'route-a.json');
const poolConfigPath = path.join(geminiRoot, 'creative-pool.json');
const statePath = path.join(geminiRoot, 'creative-pool-state.json');
const instanceScript = path.join(root, 'scripts', 'antigravity-model-instance.mjs');
const poolScript = path.join(root, 'scripts', 'antigravity-gemini-pool.mjs');
const target = {
  provider: 'antigravity',
  model: 'gemini-3.8-flash-high',
  effort: 'high',
  authPolicy: 'existing_device_login_only',
};

function writeJson(filePath, value, mode = 0o600) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode });
  fs.chmodSync(filePath, mode);
}

function writeExecutable(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const contents = filePath.toLowerCase().endsWith('.cmd')
    ? '@echo off\r\nexit /b 0\r\n'
    : '#!/bin/sh\nexit 0\n';
  fs.writeFileSync(filePath, contents, { mode: 0o700 });
  fs.chmodSync(filePath, 0o700);
}

try {
  const parsed = parseAntigravityArgs([
    'ensure', '--purpose', 'frontend', '--purpose=novel', '--config-root', configRoot, '--apply', '--json',
  ]);
  assert.deepEqual(parsed.purposes, ['frontend', 'novel']);
  assert.equal(parsed.apply, true);
  assert.equal(parsed.json, true);
  assert.throws(() => parseAntigravityArgs(['ensure', '--mystery']), /unknown antigravity option/);

  assert.throws(() => parseAntigravityArgs(['ensure', '--mystery']), /unknown antigravity option/);

  const isWindows = process.platform === 'win32';
  const binaryPath = path.join(temp, 'route-a', isWindows ? 'agy.cmd' : 'agy');
  const wrapperPath = path.join(temp, 'route-a', isWindows ? 'wrapper.cmd' : 'wrapper');
  const dedicatedHome = path.join(temp, 'route-a', 'home');
  fs.mkdirSync(dedicatedHome, { recursive: true, mode: 0o700 });
  writeExecutable(binaryPath);
  writeExecutable(wrapperPath);
  writeJson(routeConfigPath, {
    schemaVersion: 1,
    kind: 'external-gemini-route',
    accountLabel: 'route-a',
    state: 'ready',
    provisioningRequired: false,
    binaryPath,
    dedicatedHome,
    wrapperPath,
    target,
    frontendSubagent: {
      enabled: false,
      laneId: 'frontend-gemini',
      requiresBakeoffAcceptance: true,
    },
  });
  writeJson(statePath, {
    schemaVersion: 1,
    kind: 'external-gemini-pool-state',
    activeLabel: null,
    routes: {},
  });
  writeJson(poolConfigPath, {
    schemaVersion: 1,
    kind: 'external-gemini-route-pool',
    statePath,
    launcherPath: path.join(temp, 'agy-creative-gemini'),
    routeScriptPath: path.join(root, 'scripts', 'antigravity-gemini-route.mjs'),
    selectionPath: path.join(geminiRoot, 'model-selection.json'),
    target,
    strategy: {
      mode: 'quota-failover',
      parallelAccounts: false,
      maxRouteAttemptsPerRun: 2,
      failoverReason: 'upstream-quota-exhausted',
      unknownQuotaCooldownSeconds: 3600,
      maximumQuotaCooldownSeconds: 86400,
    },
    routes: [{ accountLabel: 'route-a', priority: 1, configPath: routeConfigPath, enabled: true }],
  });

  const common = { configRoot, instanceScript, poolScript };
  const unused = inspectAntigravityInstances(common, {
    agentCapabilities: { antigravityInstancePool: 'unused' },
  });
  assert.equal(unused.status, 'unused');
  assert.equal(unused.instancePoolScope, 'per-device');
  assert.equal(unused.instancePoolPolicy, 'unused');
  assert.deepEqual(unused.blockers, []);

  const unusedEnsure = ensureAntigravityInstances(
    { ...common, purposes: ['novel'], apply: true },
    { agentCapabilities: { antigravityInstancePool: 'unused' } },
  );
  assert.equal(unusedEnsure.status, 'blocked');
  assert.equal(unusedEnsure.changed, false);
  assert.ok(unusedEnsure.blockers.includes('antigravity-instance-pool-unused-on-device'));
  assert.equal(fs.existsSync(path.join(externalRoot, 'antigravity-instances.json')), false);

  const initial = inspectAntigravityInstances(common);
  assert.equal(initial.status, 'not-configured');
  assert.equal(initial.buildPolicy, ANTIGRAVITY_BUILD_POLICY);
  assert.equal(initial.automaticConstruction, false);
  assert.equal(fs.existsSync(path.join(externalRoot, 'antigravity-instances.json')), false);

  const missingPurpose = ensureAntigravityInstances({ ...common, purposes: [], apply: true });
  assert.equal(missingPurpose.status, 'blocked');
  assert.ok(missingPurpose.blockers.includes('ensure-requires-explicit-purpose'));

  const frontendPlan = ensureAntigravityInstances({ ...common, purposes: ['frontend'], apply: false });
  assert.equal(frontendPlan.status, 'planned');
  assert.equal(frontendPlan.changed, false);
  assert.equal(fs.existsSync(path.join(externalRoot, 'antigravity-instances.json')), false);
  assert.equal(fs.existsSync(path.join(externalRoot, 'opus', 'model-selection.json')), false);

  const frontendApply = ensureAntigravityInstances({ ...common, purposes: ['frontend'], apply: true });
  assert.equal(frontendApply.status, 'applied', JSON.stringify(frontendApply, null, 2));
  assert.equal(fs.existsSync(path.join(externalRoot, 'antigravity-instances.json')), true);
  assert.equal(fs.existsSync(path.join(externalRoot, 'opus', 'model-selection.json')), true);
  assert.equal(fs.existsSync(path.join(externalRoot, 'gemini', 'model-selection.json')), false);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(externalRoot, 'opus', 'model-selection.json')).mode & 0o777, 0o600);
  } else {
    assert.equal(fs.statSync(path.join(externalRoot, 'opus', 'model-selection.json')).isFile(), true);
  }

  const frontendStatus = inspectAntigravityInstances({ ...common, purposes: ['frontend'] });
  assert.equal(frontendStatus.status, 'ready');
  assert.equal(frontendStatus.purposes[0].target.model, 'claude-opus-4-6-thinking');
  assert.equal(frontendStatus.purposes[0].persistentAutomation, false);

  const novelApply = ensureAntigravityInstances({ ...common, purposes: ['novel'], apply: true });
  assert.equal(novelApply.status, 'applied', JSON.stringify(novelApply, null, 2));
  const combined = inspectAntigravityInstances(common);
  assert.equal(combined.status, 'ready', JSON.stringify(combined, null, 2));
  assert.deepEqual(combined.purposes.map(({ id }) => id), ['frontend', 'novel']);
  assert.equal(combined.purposes.find(({ id }) => id === 'novel').target.model, 'gemini-3.8-flash-high');
  assert.equal(combined.purposes.find(({ id }) => id === 'novel').availablePoolRouteCount, 1);

  const windows = inspectAntigravityInstances(common, { platform: 'win32', pathExists: () => false });
  assert.equal(windows.platform.metadataManagement, true);
  assert.equal(windows.platform.inlineSession, true);
  assert.equal(windows.platform.guiLaunch, false);
  assert.equal(windows.platform.provisioningAdapter, 'approved-device-specific-existing-session-required');

  let output = '';
  const cli = await runAntigravityInstanceCli(
    ['status', '--config-root', configRoot, '--instance-script', instanceScript, '--pool-script', poolScript, '--json'],
    { stdout: (value) => { output += value; } },
    { agentCapabilities: { antigravityInstancePool: 'optional' } },
  );
  assert.equal(cli.exitCode, 0);
  assert.equal(JSON.parse(output).status, 'ready');

  const source = fs.readFileSync(path.join(root, 'workflows', 'external-gemini-cli-routing.md'), 'utf8');
  assert.match(source, /explicit-user-request-only/);
  assert.match(source, /per-device/);
  assert.match(source, /ordinary frontend or novel task/i);
  assert.match(source, /SessionStart/);
  assert.match(source, /bounded substep/i);
  assert.match(source, /control plane/i);
  assert.match(source, /Never reload Mihomo\/Clash/i);
  assert.match(source, /restore the exact pre-change state/i);
  assert.match(source, /network as the last hypothesis/i);
  assert.match(source, /network test\s+that can disconnect it is invalid/i);
  assert.match(source, /independent\s+control channel/i);
  assert.match(source, /exact caller stage/i);

  process.stdout.write('antigravity-instance-command-selftest: ok\n');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
