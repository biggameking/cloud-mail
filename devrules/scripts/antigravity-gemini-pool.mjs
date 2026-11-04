#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { currentLoginBlock, resolveLoginGeneration } from './antigravity-gemini-continuity.mjs';
import { poolRouteTimeoutMs } from './antigravity-gemini-timeouts.mjs';
import { IS_WINDOWS, configuredPoolPath, readJson, readPoolConfig, readSelection,
  validateRouteConfig, writePrivateJson,
} from './antigravity-pool-config.mjs';
import { acquireLock, cooldownActive, readState, recordQuotaFailure, recordSuccess,
  routeRuntimeState,
} from './antigravity-pool-state.mjs';
import { initializePool } from './antigravity-pool-install.mjs';

const SELF_PATH = fileURLToPath(import.meta.url);

function usage() {
  return [
    'Usage:',
    '  node scripts/antigravity-gemini-pool.mjs init --route <label>=<config> [--route ...] [options]',
    '  node scripts/antigravity-gemini-pool.mjs status [--config <private-config>]',
    '  node scripts/antigravity-gemini-pool.mjs run [--config <private-config>] -- <prompt>',
    '',
    'Options: --config, --state, --launcher, --route-script, --installed-dir, --route, --force',
  ].join('\n');
}

function emit(payload, exitCode = 0) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exitCode = exitCode;
}

function fail(reason, details = {}) {
  emit({ ok: false, reason, ...details }, 78);
}

function parseArgs(argv) {
  const parsed = { command: argv[0] || 'help', options: {}, rest: [] };
  let afterSeparator = false;
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (afterSeparator) {
      parsed.rest.push(token);
      continue;
    }
    if (token === '--') {
      afterSeparator = true;
      continue;
    }
    if (!token.startsWith('--')) {
      parsed.rest.push(token);
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token.slice(2) : token.slice(2, equals);
    const next = argv[index + 1];
    let value = equals !== -1 ? token.slice(equals + 1)
      : name === 'force' && (next === undefined || next.startsWith('--')) ? true : argv[++index];
    if (name === 'force') {
      if (value === 'true') value = true;
      else if (value === 'false') value = false;
      else if (value !== true) throw new Error('invalid-boolean:force');
    } else if (!value || value.startsWith('--')) throw new Error(`missing-value:${name}`);
    if (name === 'route') {
      parsed.options.route = [...(parsed.options.route || []), value];
    } else {
      parsed.options[name] = value;
    }
  }
  return parsed;
}

function safeRouteSnapshot(route, state, nowMs) {
  const runtime = routeRuntimeState(state, route.accountLabel);
  try {
    const routeConfig = validateRouteConfig(route, readJson(route.configPath));
    const coolingDown = cooldownActive(runtime, nowMs);
    const quotaBlocked = routeConfig.state === 'preflight_blocked'
      && routeConfig.preflightBlockReason === 'upstream-quota-exhausted';
    const loginBlock = currentLoginBlock(routeConfig);
    let selectionState = 'unavailable';
    if (coolingDown) selectionState = 'quota-cooldown';
    else if (routeConfig.state === 'awaiting_provisioning' || routeConfig.provisioningRequired) selectionState = 'awaiting-provisioning';
    else if (loginBlock) selectionState = 'login-action-required';
    else if (routeConfig.state === 'ready') selectionState = 'ready';
    else if (quotaBlocked) selectionState = 'quota-recheck-due';
    else if (['preflight_blocked', 'blocked'].includes(routeConfig.state)) selectionState = 'silent-recheck-due';
    else selectionState = routeConfig.preflightBlockReason || routeConfig.state;
    return {
      accountLabel: route.accountLabel,
      priority: route.priority,
      routeState: routeConfig.state,
      selectionState,
      cooldownUntil: coolingDown ? runtime.cooldownUntil : null,
      lastReason: runtime.lastReason || routeConfig.preflightBlockReason || null,
      loginGeneration: resolveLoginGeneration(routeConfig),
      lastFailureClass: routeConfig.lastFailure?.failureClass || null,
      userActionRequired: Boolean(loginBlock?.userActionRequired),
      routeConfig,
    };
  } catch (error) {
    return {
      accountLabel: route.accountLabel,
      priority: route.priority,
      routeState: 'invalid',
      selectionState: 'invalid',
      cooldownUntil: null,
      lastReason: error.message,
      loginGeneration: null,
      lastFailureClass: null,
      userActionRequired: false,
      routeConfig: null,
    };
  }
}

function publicSnapshot(snapshot) {
  return {
    accountLabel: snapshot.accountLabel,
    priority: snapshot.priority,
    routeState: snapshot.routeState,
    selectionState: snapshot.selectionState,
    cooldownUntil: snapshot.cooldownUntil,
    lastReason: snapshot.lastReason,
    loginGeneration: snapshot.loginGeneration,
    lastFailureClass: snapshot.lastFailureClass,
    userActionRequired: snapshot.userActionRequired,
  };
}

function handleStatus(options) {
  const configPath = configuredPoolPath(options);
  try {
    const config = readPoolConfig(configPath);
    const selected = readSelection(config, configPath, options.selection);
    const state = readState(config);
    const nowMs = Date.now();
    const routes = [...config.routes]
      .sort((left, right) => left.priority - right.priority)
      .map((route) => publicSnapshot(safeRouteSnapshot(route, state, nowMs)));
    emit({
      ok: true,
      configPath,
      selectionPath: selected.path,
      selection: selected.selection,
      target: selected.target,
      strategy: config.strategy,
      activeLabel: state.activeLabel,
      availableRouteCount: routes.filter((route) => route.selectionState === 'ready').length,
      admissibleRouteCount: routes.filter((route) => ['ready', 'quota-recheck-due', 'silent-recheck-due'].includes(route.selectionState)).length,
      liveCallability: 'requires-per-call-silent-preflight',
      routes,
    });
  } catch (error) {
    fail(error.message, { configPath });
  }
}

function parseLastJson(text) {
  const lines = String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).reverse();
  for (const line of lines) {
    try {
      const value = JSON.parse(line);
      if (value && typeof value === 'object') return value;
    } catch {
      // Continue to the next privacy-safe JSON line.
    }
  }
  return null;
}

function invokeRoute(config, command, route, prompt = null, selectionPath = null) {
  const args = [config.routeScriptPath, command, '--config', route.configPath];
  if (selectionPath) args.push('--selection', selectionPath);
  if (prompt !== null) args.push('--', prompt);
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    timeout: poolRouteTimeoutMs(command),
    maxBuffer: 4 * 1024 * 1024,
    shell: false,
    windowsHide: IS_WINDOWS,
    env: { ...process.env, AGY_ADC_AUTH: '__blocked-by-external-gemini-pool__' },
  });
  return {
    status: result.status,
    signal: result.signal,
    timedOut: result.error?.code === 'ETIMEDOUT',
    payload: parseLastJson(result.stdout),
  };
}

function invocationFailureReason(invocation, fallback) {
  if (invocation.timedOut) return 'route-process-timeout';
  if (invocation.signal) return 'route-process-interrupted';
  return invocation.payload?.failureReason || invocation.payload?.reason || fallback;
}

function invocationFailureDetails(invocation, fallback) {
  const payload = invocation.payload?.preflight || invocation.payload || {};
  return {
    detail: invocationFailureReason(invocation, fallback),
    failureClass: payload.failureClass
      || (invocation.timedOut ? 'timeout' : invocation.signal ? 'orchestration' : 'unknown'),
    interactiveAuthAttempted: payload.interactiveAuthAttempted === true,
    userActionRequired: payload.userActionRequired === true,
  };
}

function quotaFailure(invocation) {
  const payload = invocation.payload || {};
  const reason = payload.failureReason || payload.preflight?.reason || payload.reason || null;
  if (reason !== 'upstream-quota-exhausted') return null;
  return {
    reason,
    quotaResetAt: payload.quotaResetAt || payload.preflight?.quotaResetAt || null,
    retryAfterSeconds: payload.retryAfterSeconds || payload.preflight?.retryAfterSeconds || null,
  };
}

function invocationPassed(invocation, command = 'generic') {
  const payload = invocation.payload;
  const runSucceeded = command !== 'run'
    || (typeof payload?.status === 'string' && payload.status.toLowerCase() === 'success');
  return invocation.status === 0
    && !invocation.signal
    && !invocation.timedOut
    && payload
    && payload.ok !== false
    && !payload.error
    && runSucceeded;
}

function handleRun(options, rest) {
  const configPath = configuredPoolPath(options);
  if (rest.length === 0) return fail('prompt-required');
  const prompt = rest.join(' ');
  let releaseLock = null;
  try {
    const config = readPoolConfig(configPath);
    const selected = readSelection(config, configPath, options.selection);
    releaseLock = acquireLock(config.statePath);
    const state = readState(config);
    const startedAt = Date.now();
    const snapshots = [...config.routes]
      .sort((left, right) => left.priority - right.priority)
      .map((route) => safeRouteSnapshot(route, state, startedAt));
    const candidates = snapshots.filter((snapshot) => ['ready', 'quota-recheck-due', 'silent-recheck-due'].includes(snapshot.selectionState));
    const attemptedLabels = [];
    for (const snapshot of candidates) {
      if (attemptedLabels.length >= config.strategy.maxRouteAttemptsPerRun) break;
      attemptedLabels.push(snapshot.accountLabel);
      const route = config.routes.find((entry) => entry.accountLabel === snapshot.accountLabel);
      if (['quota-recheck-due', 'silent-recheck-due'].includes(snapshot.selectionState)) {
        const preflight = invokeRoute(config, 'preflight', route, null, selected.path);
        if (!invocationPassed(preflight)) {
          const evidence = quotaFailure(preflight);
          if (evidence) {
            recordQuotaFailure(config, state, route.accountLabel, evidence, Date.now());
            writePrivateJson(config.statePath, state);
            continue;
          }
          state.routes[route.accountLabel] = {
            ...routeRuntimeState(state, route.accountLabel),
            lastReason: invocationFailureReason(preflight, 'route-preflight-failed'),
            lastObservedAt: new Date().toISOString(),
          };
          writePrivateJson(config.statePath, state);
          const details = invocationFailureDetails(preflight, 'route-preflight-failed');
          return fail('route-preflight-failed', {
            routeLabel: route.accountLabel,
            ...details,
            failoverSuppressed: true,
          });
        }
      }

      const invocation = invokeRoute(config, 'run', route, prompt, selected.path);
      if (invocationPassed(invocation, 'run')) {
        recordSuccess(state, route.accountLabel, Date.now());
        writePrivateJson(config.statePath, state);
        const payload = invocation.payload;
        return emit({
          ...payload,
          pool: {
            routeLabel: route.accountLabel,
            attemptedLabels,
            failoverOccurred: attemptedLabels.length > 1,
            target: selected.target,
          },
        });
      }
      const evidence = quotaFailure(invocation);
      if (evidence) {
        recordQuotaFailure(config, state, route.accountLabel, evidence, Date.now());
        writePrivateJson(config.statePath, state);
        continue;
      }
      state.routes[route.accountLabel] = {
        ...routeRuntimeState(state, route.accountLabel),
        lastReason: invocationFailureReason(invocation, 'route-call-failed'),
        lastObservedAt: new Date().toISOString(),
      };
      writePrivateJson(config.statePath, state);
      const details = invocationFailureDetails(invocation, 'route-call-failed');
      return fail('route-call-failed', {
        routeLabel: route.accountLabel,
        ...details,
        failoverSuppressed: true,
      });
    }

    const freshSnapshots = [...config.routes]
      .sort((left, right) => left.priority - right.priority)
      .map((route) => publicSnapshot(safeRouteSnapshot(route, state, Date.now())));
    fail('no-available-route', {
      attemptedLabels,
      target: selected.target,
      routes: freshSnapshots,
      failureClass: 'admission',
      interactiveAuthAttempted: false,
      userActionRequired: freshSnapshots.some((route) => route.userActionRequired),
    });
  } catch (error) {
    fail(error.message, { configPath });
  } finally {
    if (releaseLock) releaseLock();
  }
}

try {
  const parsed = parseArgs(process.argv.slice(2));
  switch (parsed.command) {
    case 'init':
      initializePool(parsed.options, { sourcePath: SELF_PATH, emit, fail });
      break;
    case 'status':
      handleStatus(parsed.options);
      break;
    case 'run':
      handleRun(parsed.options, parsed.rest);
      break;
    case 'help':
    case '--help':
    case '-h':
      process.stdout.write(`${usage()}\n`);
      break;
    default:
      fail('unknown-command', { usage: usage() });
  }
} catch (error) {
  fail(error.message);
}
