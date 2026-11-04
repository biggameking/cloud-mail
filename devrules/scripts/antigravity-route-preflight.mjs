import crypto from 'node:crypto';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { IS_WINDOWS, readSelection, staticChecks, windowsPowerShellPath } from './antigravity-route-config.mjs';
import { classifyAntigravityFailure, currentLoginBlock, failureReceipt, resolveLoginGeneration,
  silentCheckReceipt,
} from './antigravity-gemini-continuity.mjs';
import { ANTIGRAVITY_ROUTE_TIMEOUT_MS } from './antigravity-gemini-timeouts.mjs';

export function capture(command, args, env, timeout = 90_000) {
  const extension = path.extname(command).toLowerCase();
  const executable = IS_WINDOWS && extension === '.ps1' ? windowsPowerShellPath() : command;
  const commandArgs = IS_WINDOWS && extension === '.ps1'
    ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', command, ...args]
    : args;
  const child = spawnSync(executable, commandArgs, {
    env,
    encoding: 'utf8',
    input: '',
    timeout,
    maxBuffer: 2 * 1024 * 1024,
    shell: false,
    windowsHide: IS_WINDOWS,
  });
  return {
    status: child.status,
    signal: child.signal,
    timedOut: child.error?.code === 'ETIMEDOUT',
    stdout: child.stdout || '',
    stderr: child.stderr || '',
    errorCode: child.error?.code || null,
  };
}

export function commandEnv() {
  return { ...process.env, AGY_ADC_AUTH: '__blocked-by-external-gemini-route__' };
}

function exactModelInCatalog(text, target) {
  return text.split(/\s+/).some((token) => token.trim() === target.model);
}

export function parseJsonOutput(text) {
  const candidates = text.split('\n').map((line) => line.trim()).filter(Boolean).reverse();
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // Try the next line without printing the CLI response.
    }
  }
  try {
    const parsed = JSON.parse(text.trim());
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function sessionId(payload) {
  for (const key of ['conversation_id', 'conversationId', 'session_id', 'sessionId', 'id']) {
    if (typeof payload?.[key] === 'string' && payload[key].length > 0) return payload[key];
  }
  return null;
}

function responseText(payload) {
  const value = payload?.response ?? payload?.output ?? payload?.text;
  return typeof value === 'string' ? value : '';
}

export function cliRunSucceeded(payload) {
  return typeof payload?.status === 'string'
    && payload.status.toLowerCase() === 'success'
    && !payload.error;
}

export function quotaFailureEvidence(diagnostic) {
  const text = String(diagnostic || '');
  const exhausted = /RESOURCE_EXHAUSTED|individual quota reached|quota reached/i.test(text);
  if (!exhausted) return { exhausted: false, resetAt: null, retryAfterSeconds: null };

  let resetAt = null;
  const isoMatch = text.match(
    /(?:reset(?:At|_at|Time|_time)?|retry(?:At|_at)?)[^0-9]{0,48}(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/i,
  );
  if (isoMatch && Number.isFinite(Date.parse(isoMatch[1]))) resetAt = isoMatch[1];

  let retryAfterSeconds = null;
  const secondsMatch = text.match(
    /(?:retry(?:After|_after|Delay|_delay)?|reset_in_seconds)[^0-9]{0,32}(\d{1,9})/i,
  );
  if (secondsMatch) {
    const seconds = Number(secondsMatch[1]);
    if (Number.isInteger(seconds) && seconds > 0 && seconds <= 31_536_000) {
      retryAfterSeconds = seconds;
    }
  }
  return { exhausted: true, resetAt, retryAfterSeconds };
}

export function containsSensitiveOutput(value) {
  return /(-----BEGIN [A-Z ]+PRIVATE KEY-----|refresh_token|access_token|set-cookie|authorization:\s*bearer|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(value);
}

export function classifiedFailure({ diagnostic = '', fallbackReason, stage, timedOut = false, signal = false }) {
  const failure = classifyAntigravityFailure({ diagnostic, fallbackReason, stage, timedOut, signal });
  return {
    reason: failure.failureReason,
    failureClass: failure.failureClass,
    failureReason: failure.failureReason,
    loginStateEffect: failure.loginStateEffect,
    userActionRequired: failure.userActionRequired,
    interactiveAuthAttempted: failure.interactiveAuthAttempted,
  };
}

export function performPreflight(config, { configPath, allowPendingPreflight = false, selectionPath } = {}) {
  const selected = readSelection(configPath, selectionPath);
  const target = selected.target;
  const checks = staticChecks(config, { requireReady: !allowPendingPreflight });
  if (checks.issues.length > 0) {
    const failure = classifiedFailure({
      fallbackReason: checks.issues[0],
      stage: 'route-static-check',
    });
    return {
      ok: false,
      ...failure,
      target,
      liveCheck: 'blocked',
      staticChecks: { binary: checks.binary, dedicatedHome: checks.home, wrapper: checks.wrapper },
    };
  }
  const env = commandEnv();
  const catalog = capture(
    config.wrapperPath,
    ['models'],
    env,
    ANTIGRAVITY_ROUTE_TIMEOUT_MS.modelCatalog,
  );
  if (catalog.status !== 0 || catalog.signal || catalog.timedOut || !exactModelInCatalog(`${catalog.stdout}\n${catalog.stderr}`, target)) {
    const fallbackReason = catalog.timedOut
      ? 'model-catalog-check-timeout'
      : catalog.signal
        ? 'model-catalog-check-interrupted'
        : 'model-catalog-check-failed';
    const failure = classifiedFailure({
      diagnostic: `${catalog.stdout}\n${catalog.stderr}`,
      fallbackReason,
      stage: 'model-catalog-check',
      timedOut: catalog.timedOut,
      signal: Boolean(catalog.signal),
    });
    return {
      ok: false,
      ...failure,
      target,
      liveCheck: 'blocked',
    };
  }
  const nonce = crypto.randomUUID();
  const prompt = `Reply with only READY:${nonce}`;
  const response = capture(config.wrapperPath, [
    '--model', target.model,
    '--effort', target.effort,
    '--mode', 'accept-edits',
    '--output-format', 'json',
    '--disable-slash-commands',
    '--print-timeout', '60s',
    '--print',
    prompt,
  ], env, ANTIGRAVITY_ROUTE_TIMEOUT_MS.livePreflight);
  const payload = parseJsonOutput(response.stdout);
  const status = typeof payload?.status === 'string' ? payload.status.toLowerCase() : '';
  const text = responseText(payload);
  const diagnostic = `${response.stdout}\n${response.stderr}`;
  const quota = quotaFailureEvidence(diagnostic);
  const locationUnsupported = /user location is not supported for the API use|location is not supported/i.test(diagnostic);
  const passed = response.status === 0
    && !response.signal
    && !response.timedOut
    && status === 'success'
    && text.includes(`READY:${nonce}`)
    && Boolean(sessionId(payload))
    && !payload.error
    && !containsSensitiveOutput(text);
  if (!passed) {
    const fallbackReason = locationUnsupported
      ? 'upstream-location-unsupported'
      : quota.exhausted
        ? 'upstream-quota-exhausted'
        : response.timedOut
          ? 'live-preflight-timeout'
          : response.signal
            ? 'live-preflight-interrupted'
            : !text
              ? 'empty-output'
              : 'live-preflight-failed';
    const failure = classifiedFailure({
      diagnostic,
      fallbackReason,
      stage: 'live-preflight',
      timedOut: response.timedOut,
      signal: Boolean(response.signal),
    });
    return {
      ok: false,
      ...failure,
      target,
      liveCheck: 'failed',
      sessionPresent: Boolean(sessionId(payload)),
      noncePresent: text.includes(`READY:${nonce}`),
      errorFree: !payload?.error,
      quotaResetAt: quota.resetAt,
      retryAfterSeconds: quota.retryAfterSeconds,
    };
  }
  return {
    ok: true,
    target,
    liveCheck: 'passed',
    actualProvider: target.provider,
    modelEvidence: target.model,
    effortEvidence: target.effort,
    authEvidence: 'dedicated-wrapper-existing-session',
    loginGeneration: resolveLoginGeneration(config),
    interactiveAuthAttempted: false,
    userActionRequired: false,
    sessionPresent: true,
    noncePresent: true,
    errorFree: true,
  };
}

export function applyPreflightResult(config, preflight, {
  observedAt = new Date().toISOString(),
  forcePendingOnFailure = false,
  stage = 'preflight',
} = {}) {
  if (preflight.ok) {
    return {
      ...config,
      state: 'ready',
      preflightRequired: false,
      preflightBlockReason: undefined,
      lastPreflightAt: observedAt,
      lastSilentCheck: silentCheckReceipt(config, preflight.target, observedAt),
    };
  }
  const receipt = failureReceipt(config, preflight, { stage, observedAt });
  let state = config.state;
  if (receipt.loginStateEffect === 'block-generation') state = 'blocked';
  else if (receipt.loginStateEffect === 'recheck-silently' || forcePendingOnFailure) state = 'preflight_blocked';
  else if (state === 'blocked' && !currentLoginBlock(config)) state = 'preflight_blocked';
  return {
    ...config,
    state,
    preflightRequired: true,
    preflightBlockReason: receipt.failureReason,
    lastFailure: receipt,
  };
}
