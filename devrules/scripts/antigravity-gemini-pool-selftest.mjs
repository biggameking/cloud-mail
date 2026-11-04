#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const poolSource = path.join(root, 'scripts', 'antigravity-gemini-pool.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-gemini-pool-'));
const privateDir = path.join(temp, 'private');
const configPath = path.join(privateDir, 'pool.json');
const statePath = path.join(privateDir, 'state.json');
const isWindows = process.platform === 'win32';
const launcherPath = path.join(temp, 'bin', `agy-creative-gemini${isWindows ? '.cmd' : ''}`);
const fakeRouteScript = path.join(temp, 'fake-route.mjs');
const routeAPath = path.join(privateDir, 'route-a.json');
const routeBPath = path.join(privateDir, 'route-b.json');

const target = {
  provider: 'antigravity',
  model: 'gemini-3.7-flash-high',
  effort: 'high',
  authPolicy: 'existing_device_login_only',
};

function writeRoute(filePath, accountLabel, behavior, state = 'ready', continuity = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify({
    schemaVersion: 1,
    kind: 'external-gemini-route',
    accountLabel,
    state,
    provisioningRequired: state === 'awaiting_provisioning',
    preflightBlockReason: state === 'preflight_blocked' ? 'upstream-quota-exhausted' : undefined,
    behavior,
    binaryPath: path.join(temp, 'fake-agy'),
    dedicatedHome: path.join(temp, `${accountLabel}-home`),
    wrapperPath: path.join(temp, `${accountLabel}-wrapper`),
    target,
    frontendSubagent: {
      enabled: false,
      laneId: 'frontend-gemini',
      requiresBakeoffAcceptance: true,
    },
    ...continuity,
  }, null, 2)}\n`, { mode: 0o600 });
}

function invoke(command, ...args) {
  const useCmd = isWindows && /\.(?:cmd|bat)$/i.test(command);
  const commandLine = useCmd
    ? `& '${String(command).replaceAll("'", "''")}' ${args.map((value) => (
      `'${String(value).replaceAll("'", "''")}'`
    )).join(' ')}`
    : null;
  const result = spawnSync(
    useCmd ? 'powershell.exe' : command,
    useCmd
      ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', commandLine]
      : args,
    {
      encoding: 'utf8',
      windowsHide: isWindows,
    },
  );
  let json = null;
  try { json = JSON.parse(result.stdout.trim()); } catch { /* Help is plain text. */ }
  return { ...result, json };
}

try {
  fs.writeFileSync(fakeRouteScript, [
    '#!/usr/bin/env node',
    "import fs from 'node:fs';",
    'const argv = process.argv.slice(2);',
    'const command = argv[0];',
    "const configPath = argv[argv.indexOf('--config') + 1];",
    "const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));",
    "const promptIndex = argv.indexOf('--');",
    "const prompt = promptIndex === -1 ? '' : argv.slice(promptIndex + 1).join(' ');",
    "if (config.behavior === 'quota') {",
    "  const payload = command === 'preflight'",
    "    ? {ok:false,reason:'upstream-quota-exhausted',retryAfterSeconds:120}",
    "    : {ok:false,reason:'preflight-required',preflight:{reason:'upstream-quota-exhausted',retryAfterSeconds:120}};",
    '  process.stdout.write(JSON.stringify(payload) + "\\n");',
    '  process.exit(78);',
    '}',
    "if (config.behavior === 'failure') {",
    "  process.stdout.write(JSON.stringify({ok:false,reason:'gemini-call-failed',failureReason:'upstream-call-failed'}) + '\\n');",
    '  process.exit(78);',
    '}',
    "if (command === 'preflight') {",
    "  process.stdout.write(JSON.stringify({ok:true,liveCheck:'passed'}) + '\\n');",
    '  process.exit(0);',
    '}',
    "process.stdout.write(JSON.stringify({status:'SUCCESS',conversation_id:'session-' + config.accountLabel,response:'from-' + config.accountLabel + ':' + prompt}) + '\\n');",
    '',
  ].join('\n'), { mode: 0o700 });

  writeRoute(routeAPath, 'creative-b', 'quota');
  writeRoute(routeBPath, 'trinh', 'success');

  const initialized = invoke(
    process.execPath,
    poolSource,
    'init',
    '--config', configPath,
    '--state', statePath,
    '--launcher', launcherPath,
    '--route-script', fakeRouteScript,
    '--route', `creative-b=${routeAPath}`,
    '--route', `trinh=${routeBPath}`,
  );
  assert.equal(initialized.status, 0);
  assert.equal(initialized.json.routeCount, 2);
  if (isWindows) {
    assert.equal(fs.statSync(configPath).isFile(), true);
    assert.equal(fs.statSync(launcherPath).isFile(), true);
  } else {
    assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
    assert.equal(fs.statSync(launcherPath).mode & 0o777, 0o700);
  }
  assert.equal(fs.readFileSync(configPath, 'utf8').includes('@'), false);

  const status = invoke(launcherPath, 'status');
  assert.equal(status.status, 0);
  assert.equal(status.json.availableRouteCount, 2);

  const failedOver = invoke(launcherPath, 'run', '--', 'chapter prompt');
  assert.equal(failedOver.status, 0);
  assert.equal(failedOver.json.response, 'from-trinh:chapter prompt');
  assert.equal(failedOver.json.pool.failoverOccurred, true);
  assert.deepEqual(failedOver.json.pool.attemptedLabels, ['creative-b', 'trinh']);
  const stateAfterFailover = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.equal(stateAfterFailover.activeLabel, 'trinh');
  assert.equal(stateAfterFailover.routes['creative-b'].lastReason, 'upstream-quota-exhausted');
  assert.equal(Date.parse(stateAfterFailover.routes['creative-b'].cooldownUntil) > Date.now(), true);

  const cooldownSkip = invoke(launcherPath, 'run', '--', 'next prompt');
  assert.equal(cooldownSkip.status, 0);
  assert.deepEqual(cooldownSkip.json.pool.attemptedLabels, ['trinh']);
  assert.equal(cooldownSkip.json.pool.failoverOccurred, false);

  writeRoute(routeAPath, 'creative-b', 'failure');
  const reinitialized = invoke(
    process.execPath,
    poolSource,
    'init',
    '--force',
    '--config', configPath,
    '--state', statePath,
    '--launcher', launcherPath,
    '--route-script', fakeRouteScript,
    '--route', `creative-b=${routeAPath}`,
    '--route', `trinh=${routeBPath}`,
  );
  assert.equal(reinitialized.status, 0);
  const nonQuota = invoke(launcherPath, 'run', '--', 'must not switch');
  assert.notEqual(nonQuota.status, 0);
  assert.equal(nonQuota.json.reason, 'route-call-failed');
  assert.equal(nonQuota.json.routeLabel, 'creative-b');
  assert.equal(nonQuota.json.failoverSuppressed, true);

  writeRoute(routeAPath, 'creative-b', 'success', 'awaiting_provisioning');
  const pendingPrimary = invoke(
    process.execPath,
    poolSource,
    'init',
    '--force',
    '--config', configPath,
    '--state', statePath,
    '--launcher', launcherPath,
    '--route-script', fakeRouteScript,
    '--route', `creative-b=${routeAPath}`,
    '--route', `trinh=${routeBPath}`,
  );
  assert.equal(pendingPrimary.status, 0);
  const pendingStatus = invoke(launcherPath, 'status');
  assert.equal(pendingStatus.json.routes[0].selectionState, 'awaiting-provisioning');
  assert.equal(pendingStatus.json.availableRouteCount, 1);
  const pendingRun = invoke(launcherPath, 'run', '--', 'use ready only');
  assert.equal(pendingRun.status, 0);
  assert.deepEqual(pendingRun.json.pool.attemptedLabels, ['trinh']);

  const currentGeneration = 'login-pool-current-generation';
  writeRoute(routeAPath, 'creative-b', 'success', 'preflight_blocked', {
    preflightBlockReason: 'transport-unavailable',
    loginGeneration: currentGeneration,
    lastFailure: {
      loginGeneration: currentGeneration,
      observedAt: '2026-08-31T10:00:00.000Z',
      stage: 'preflight',
      failureClass: 'transport',
      failureReason: 'transport-unavailable',
      loginStateEffect: 'preserve',
      userActionRequired: false,
      interactiveAuthAttempted: false,
    },
  });
  const silentRecheck = invoke(
    process.execPath,
    poolSource,
    'init',
    '--force',
    '--config', configPath,
    '--state', statePath,
    '--launcher', launcherPath,
    '--route-script', fakeRouteScript,
    '--route', `creative-b=${routeAPath}`,
    '--route', `trinh=${routeBPath}`,
  );
  assert.equal(silentRecheck.status, 0);
  const silentStatus = invoke(launcherPath, 'status');
  assert.equal(silentStatus.json.routes[0].selectionState, 'silent-recheck-due');
  assert.equal(silentStatus.json.availableRouteCount, 1);
  assert.equal(silentStatus.json.admissibleRouteCount, 2);
  assert.equal(silentStatus.json.routes[0].userActionRequired, false);
  const silentRun = invoke(launcherPath, 'run', '--', 'recheck then run');
  assert.equal(silentRun.status, 0);
  assert.deepEqual(silentRun.json.pool.attemptedLabels, ['creative-b']);

  writeRoute(routeAPath, 'creative-b', 'success', 'blocked', {
    loginGeneration: 'login-pool-renewed-generation',
    preflightBlockReason: 'existing-login-rejected',
    lastFailure: {
      loginGeneration: 'login-pool-old-generation',
      observedAt: '2026-08-31T10:00:00.000Z',
      stage: 'preflight',
      failureClass: 'authentication',
      failureReason: 'existing-login-rejected',
      loginStateEffect: 'block-generation',
      userActionRequired: true,
      interactiveAuthAttempted: false,
    },
  });
  invoke(
    process.execPath,
    poolSource,
    'init',
    '--force',
    '--config', configPath,
    '--state', statePath,
    '--launcher', launcherPath,
    '--route-script', fakeRouteScript,
    '--route', `creative-b=${routeAPath}`,
    '--route', `trinh=${routeBPath}`,
  );
  const staleFailureStatus = invoke(launcherPath, 'status');
  assert.equal(staleFailureStatus.json.routes[0].selectionState, 'silent-recheck-due');
  assert.equal(staleFailureStatus.json.routes[0].userActionRequired, false);

  const currentAuthFailure = (loginGeneration) => ({
    loginGeneration,
    preflightBlockReason: 'existing-login-rejected',
    lastFailure: {
      loginGeneration,
      observedAt: '2026-08-31T10:00:00.000Z',
      stage: 'preflight',
      failureClass: 'authentication',
      failureReason: 'existing-login-rejected',
      loginStateEffect: 'block-generation',
      userActionRequired: true,
      interactiveAuthAttempted: false,
    },
  });
  writeRoute(routeAPath, 'creative-b', 'success', 'blocked', currentAuthFailure('login-pool-a-current'));
  writeRoute(routeBPath, 'trinh', 'success', 'blocked', currentAuthFailure('login-pool-b-current'));
  invoke(
    process.execPath,
    poolSource,
    'init',
    '--force',
    '--config', configPath,
    '--state', statePath,
    '--launcher', launcherPath,
    '--route-script', fakeRouteScript,
    '--route', `creative-b=${routeAPath}`,
    '--route', `trinh=${routeBPath}`,
  );
  const authBlockedStatus = invoke(launcherPath, 'status');
  assert.equal(authBlockedStatus.json.admissibleRouteCount, 0);
  assert.equal(authBlockedStatus.json.routes.every((route) => route.selectionState === 'login-action-required'), true);
  const authBlockedRun = invoke(launcherPath, 'run', '--', 'must not authorize');
  assert.notEqual(authBlockedRun.status, 0);
  assert.equal(authBlockedRun.json.reason, 'no-available-route');
  assert.equal(authBlockedRun.json.failureClass, 'admission');
  assert.equal(authBlockedRun.json.interactiveAuthAttempted, false);
  assert.equal(authBlockedRun.json.userActionRequired, true);
  assert.deepEqual(authBlockedRun.json.attemptedLabels, []);

  process.stdout.write('antigravity-gemini-pool-selftest: ok\n');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
