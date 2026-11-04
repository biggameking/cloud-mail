import fs from 'node:fs';
import path from 'node:path';
import { defaultSelection } from './antigravity-model-selection.mjs';
import { DEFAULT_CONFIG, DEFAULT_STATE, DEFAULT_LAUNCHER, IS_WINDOWS, TARGET,
  defaultSelectionPath, labelIsSafe, readJson, validatePoolConfig, validateRouteConfig, writePrivateJson,
} from './antigravity-pool-config.mjs';
import { defaultState, recordQuotaFailure } from './antigravity-pool-state.mjs';
import { inspectPrivatePath, readPrivateText, validatePrivateDestinations, writePrivateFile } from './antigravity-route-private-files.mjs';

function parseRouteSpec(value, priority) {
  const separator = value.indexOf('=');
  if (separator <= 0) throw new Error('route-must-be-label-equals-config');
  const accountLabel = value.slice(0, separator);
  const configPath = path.resolve(value.slice(separator + 1));
  if (!labelIsSafe(accountLabel)) throw new Error('invalid-route-label');
  return { accountLabel, configPath, priority, enabled: true };
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function cmdQuote(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function resolveLauncherPath(value, fallback) {
  const resolved = path.resolve(value || fallback);
  if (!IS_WINDOWS || path.extname(resolved)) return resolved;
  return `${resolved}.cmd`;
}

function installLauncher(launcherPath, runtimePath, configPath) {
  if (IS_WINDOWS) {
    const body = [
      '@echo off',
      'setlocal',
      `set "DEVRULES_GEMINI_POOL_CONFIG=${String(configPath).replaceAll('"', '""')}"`,
      `if "%~1"=="" (${cmdQuote(process.execPath)} ${cmdQuote(runtimePath)} status) else (${cmdQuote(process.execPath)} ${cmdQuote(runtimePath)} %*)`,
      'exit /b %ERRORLEVEL%',
      '',
    ].join('\r\n');
    writePrivateFile(launcherPath, body, 0o700);
    return;
  }
  const body = [
    '#!/bin/sh',
    'set -eu',
    'pool_command="${1:-status}"',
    'if [ "$#" -gt 0 ]; then shift; fi',
    `exec /usr/bin/env node ${shellQuote(runtimePath)} "$pool_command" --config ${shellQuote(configPath)} "$@"`,
    '',
  ].join('\n');
  writePrivateFile(launcherPath, body, 0o700);
}

export function initializePool(options, { sourcePath, emit, fail }) {
  const SELF_PATH = sourcePath;
  const routeSpecs = options.route || [];
  if (routeSpecs.length === 0) return fail('at-least-one-route-required');
  const configPath = path.resolve(options.config || DEFAULT_CONFIG);
  if (inspectPrivatePath(configPath) && !options.force) return fail('config-exists-use-force', { configPath });
  const statePath = path.resolve(options.state || DEFAULT_STATE);
  const launcherPath = resolveLauncherPath(options.launcher, DEFAULT_LAUNCHER);
  const selectionPath = path.resolve(options.selection || defaultSelectionPath(configPath));
  const installedDir = path.resolve(options['installed-dir'] || path.join(path.dirname(configPath), 'bin'));
  const routeScriptSource = path.resolve(options['route-script'] || path.join(path.dirname(SELF_PATH), 'antigravity-gemini-route.mjs'));
  const poolRuntimePath = path.join(installedDir, 'antigravity-gemini-pool.mjs');
  const routeRuntimePath = path.join(installedDir, 'antigravity-gemini-route.mjs');
  const runtimes = [
    { source: SELF_PATH, destination: poolRuntimePath },
    { source: routeScriptSource, destination: routeRuntimePath },
    ...['antigravity-model-selection.mjs', 'antigravity-gemini-timeouts.mjs',
      'antigravity-gemini-continuity.mjs', 'antigravity-route-private-files.mjs',
      'antigravity-pool-config.mjs', 'antigravity-pool-state.mjs', 'antigravity-pool-install.mjs',
      'antigravity-route-config.mjs', 'antigravity-route-preflight.mjs'].map(name => ({
      source: path.join(path.dirname(SELF_PATH), name), destination: path.join(installedDir, name),
    })),
  ];
  const routes = routeSpecs.map((entry, index) => parseRouteSpec(entry, index + 1));
  const config = {
    schemaVersion: 1,
    kind: 'external-gemini-route-pool',
    statePath,
    launcherPath,
    routeScriptPath: routeRuntimePath,
    selectionPath,
    target: TARGET,
    strategy: {
      mode: 'quota-failover',
      parallelAccounts: false,
      maxRouteAttemptsPerRun: 2,
      failoverReason: 'upstream-quota-exhausted',
      unknownQuotaCooldownSeconds: 3600,
      maximumQuotaCooldownSeconds: 86400,
    },
    routes,
  };
  validatePoolConfig(config);
  const outputs = [configPath, statePath, `${statePath}.lock`, selectionPath, launcherPath,
    ...runtimes.map(runtime => runtime.destination)];
  validatePrivateDestinations(outputs, routes.map(route => route.configPath));
  for (const runtime of runtimes) {
    // An installed pool can reinstall itself, but cannot overwrite a different
    // source or another output. Read the complete runtime before any writes.
    validatePrivateDestinations(outputs.filter(output => output !== runtime.destination), [runtime.source]);
    const reinstallingSameFile = inspectPrivatePath(runtime.destination)
      && fs.realpathSync(runtime.source) === fs.realpathSync(runtime.destination);
    if (!reinstallingSameFile) validatePrivateDestinations([runtime.destination], [runtime.source]);
    runtime.content = readPrivateText(runtime.source);
    if (runtime.content === null) throw new Error('runtime-source-missing');
  }
  for (const runtime of runtimes) writePrivateFile(runtime.destination, runtime.content, 0o700);
  installLauncher(launcherPath, poolRuntimePath, configPath);
  writePrivateJson(configPath, config);
  if (!fs.existsSync(selectionPath)) writePrivateJson(selectionPath, defaultSelection());
  if (!fs.existsSync(statePath) || options.force) {
    const initialState = defaultState();
    const observedAt = Date.now();
    for (const route of routes) {
      try {
        const routeConfig = validateRouteConfig(route, readJson(route.configPath));
        if (routeConfig.state === 'preflight_blocked'
          && routeConfig.preflightBlockReason === 'upstream-quota-exhausted') {
          recordQuotaFailure(config, initialState, route.accountLabel, {
            reason: 'upstream-quota-exhausted',
            quotaResetAt: null,
            retryAfterSeconds: null,
          }, observedAt);
        }
      } catch {
        // Status reports an invalid or missing route without making init guess a repair.
      }
    }
    writePrivateJson(statePath, initialState);
  }
  emit({
    ok: true,
    initialized: true,
    configPath,
    statePath,
    launcherPath,
    selectionPath,
    routeCount: routes.length,
    target: TARGET,
    strategy: config.strategy,
  });
}
