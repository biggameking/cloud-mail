import fs from 'node:fs';
import { assertNoSecretFields, labelIsSafe } from './antigravity-pool-config.mjs';
import { ensurePrivateParents, readPrivateText } from './antigravity-route-private-files.mjs';

export function defaultState() {
  return {
    schemaVersion: 1,
    kind: 'external-gemini-pool-state',
    activeLabel: null,
    routes: Object.create(null),
  };
}

export function readState(config) {
  const text = readPrivateText(config.statePath);
  if (text === null) return defaultState();
  const value = JSON.parse(text);
  assertNoSecretFields(value);
  const record = entry => entry !== null && typeof entry === 'object' && !Array.isArray(entry);
  if (!record(value) || value.schemaVersion !== 1 || value.kind !== 'external-gemini-pool-state'
    || !record(value.routes)) throw new Error('invalid-pool-state');
  if (value.activeLabel !== undefined && value.activeLabel !== null && !labelIsSafe(value.activeLabel)) {
    throw new Error('invalid-pool-state-active-label');
  }
  for (const [label, runtime] of Object.entries(value.routes)) {
    if (!labelIsSafe(label) || !record(runtime)) throw new Error('invalid-pool-state-route');
    if (runtime.quotaFailureCount !== undefined
      && (!Number.isSafeInteger(runtime.quotaFailureCount) || runtime.quotaFailureCount < 0)) {
      throw new Error('invalid-pool-state-quota-count');
    }
    for (const field of ['cooldownUntil', 'lastObservedAt', 'lastSuccessAt']) {
      const timestamp = runtime[field];
      if (timestamp !== undefined && timestamp !== null
        && (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)))) {
        throw new Error(`invalid-pool-state-${field}`);
      }
    }
    if (runtime.lastReason !== undefined && runtime.lastReason !== null && typeof runtime.lastReason !== 'string') {
      throw new Error('invalid-pool-state-last-reason');
    }
  }
  value.routes = Object.assign(Object.create(null), value.routes);
  return value;
}

export function routeRuntimeState(state, label) {
  return Object.hasOwn(state.routes, label) ? state.routes[label] : {};
}

export function cooldownActive(runtime, nowMs) {
  const value = Date.parse(runtime.cooldownUntil || '');
  return Number.isFinite(value) && value > nowMs;
}

function nextCooldown(strategy, runtime, evidence, nowMs) {
  const explicitReset = Date.parse(evidence.quotaResetAt || '');
  if (Number.isFinite(explicitReset) && explicitReset > nowMs) return new Date(explicitReset + 60_000).toISOString();
  const retrySeconds = Number(evidence.retryAfterSeconds);
  if (Number.isFinite(retrySeconds) && retrySeconds > 0) return new Date(nowMs + (retrySeconds * 1000) + 60_000).toISOString();
  const failureCount = Math.max(0, Number(runtime.quotaFailureCount) || 0) + 1;
  const seconds = Math.min(
    strategy.maximumQuotaCooldownSeconds,
    strategy.unknownQuotaCooldownSeconds * (2 ** Math.min(failureCount - 1, 8)),
  );
  return new Date(nowMs + (seconds * 1000)).toISOString();
}

export function recordQuotaFailure(config, state, label, evidence, nowMs) {
  const runtime = routeRuntimeState(state, label);
  state.routes[label] = {
    ...runtime,
    quotaFailureCount: Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Number(runtime.quotaFailureCount) || 0) + 1),
    cooldownUntil: nextCooldown(config.strategy, runtime, evidence, nowMs),
    lastReason: evidence.reason,
    lastObservedAt: new Date(nowMs).toISOString(),
  };
  if (state.activeLabel === label) state.activeLabel = null;
}

export function recordSuccess(state, label, nowMs) {
  const runtime = routeRuntimeState(state, label);
  state.activeLabel = label;
  state.routes[label] = {
    ...runtime,
    quotaFailureCount: 0,
    cooldownUntil: null,
    lastReason: null,
    lastObservedAt: new Date(nowMs).toISOString(),
    lastSuccessAt: new Date(nowMs).toISOString(),
  };
}

export function acquireLock(statePath) {
  const lockPath = `${statePath}.lock`;
  ensurePrivateParents(lockPath);
  let descriptor = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      descriptor = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeFileSync(descriptor, `${process.pid}\n`);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = Number(readPrivateText(lockPath)?.trim());
      if (!Number.isInteger(owner) || owner <= 0) throw new Error('pool-lock-invalid');
      try {
        process.kill(owner, 0);
        throw new Error('pool-busy');
      } catch (probeError) {
        if (probeError.message === 'pool-busy' || probeError.code === 'EPERM') throw new Error('pool-busy');
        if (probeError.code !== 'ESRCH') throw probeError;
      }
      fs.unlinkSync(lockPath);
    }
  }
  if (descriptor === null) throw new Error('pool-lock-unavailable');
  return () => {
    try { fs.closeSync(descriptor); } catch { /* Already closed. */ }
    try {
      if (fs.existsSync(lockPath)
        && Number(readPrivateText(lockPath)?.trim()) === process.pid) {
        fs.unlinkSync(lockPath);
      }
    } catch {
      // Preserve an ambiguous replacement instead of deleting another process's lock.
    }
  };
}
