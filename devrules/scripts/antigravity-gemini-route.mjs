#!/usr/bin/env node

import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newLoginGeneration } from './antigravity-gemini-continuity.mjs';
import { ANTIGRAVITY_ROUTE_TIMEOUT_MS } from './antigravity-gemini-timeouts.mjs';
import { inspectPrivatePath, validateRouteDestinations } from './antigravity-route-private-files.mjs';
import { TARGET, IS_WINDOWS, DEFAULTS, absolute, wrapperPath, accountLabelIsSafe,
  validateConfig, readConfig, defaultSelectionPath, writePrivateJson, installWrapper,
  ensureGeneratedWrapper, statusPayload,
} from './antigravity-route-config.mjs';
import { capture, commandEnv, parseJsonOutput, cliRunSucceeded, quotaFailureEvidence,
  containsSensitiveOutput, classifiedFailure, performPreflight, applyPreflightResult,
} from './antigravity-route-preflight.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const RESERVED_RUN_FLAG_RE = /^(--(?:model|effort|provider|agent|project|conversation|continue|prompt-interactive|dangerously-skip-permissions|sandbox)|-c$|-i$)/;

function usage() {
  return [
    'Usage:',
    '  node scripts/antigravity-gemini-route.mjs init --account-label <opaque-label> [options]',
    '  node scripts/antigravity-gemini-route.mjs status --config <private-config>',
    '  node scripts/antigravity-gemini-route.mjs preflight --config <private-config>',
    '  node scripts/antigravity-gemini-route.mjs provision-cockpit --config <private-config> --account-email <email> --apply',
    '  node scripts/antigravity-gemini-route.mjs run --config <private-config> -- <prompt>',
    '',
    'Options: --config, --account-label, --account-email, --cockpit-server, --agy-bin, --dedicated-home, --wrapper, --apply, --force',
  ].join('\n');
}

function fail(reason, details = {}) {
  process.stdout.write(`${JSON.stringify({ ok: false, reason, ...details })}\n`);
  process.exitCode = 78;
}

function ok(payload = {}) {
  process.stdout.write(`${JSON.stringify({ ok: true, ...payload })}\n`);
}

function parseArgs(argv) {
  const result = { command: argv[0] || 'help', options: {}, rest: [] };
  let afterSeparator = false;
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (afterSeparator) {
      result.rest.push(token);
      continue;
    }
    if (token === '--') {
      afterSeparator = true;
      continue;
    }
    if (token.startsWith('--')) {
      const equals = token.indexOf('=');
      const name = equals === -1 ? token.slice(2) : token.slice(2, equals);
      const boolean = name === 'force' || name === 'apply';
      const next = argv[index + 1];
      let value = equals !== -1 ? token.slice(equals + 1)
        : boolean && (next === undefined || next.startsWith('--')) ? true : argv[++index];
      if (boolean) {
        if (value === 'true') value = true;
        else if (value === 'false') value = false;
        else if (value !== true) throw new Error(`invalid-boolean:${name}`);
      } else if (!value || value.startsWith('--')) throw new Error(`missing-value:${name}`);
      result.options[name] = value;
      continue;
    }
    result.rest.push(token);
  }
  return result;
}

function accountEmailIsSafe(value) {
  return typeof value === 'string'
    && value.length >= 3
    && value.length <= 320
    && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
}

function handleProvisionCockpit(options) {
  const configPath = absolute(options.config, DEFAULTS.config);
  if (!options.apply) return fail('explicit-apply-required', { configPath });
  if (IS_WINDOWS) return fail('cockpit-provisioning-unsupported-on-windows', { configPath, platform: process.platform });
  const accountEmail = options['account-email'];
  if (!accountEmailIsSafe(accountEmail)) return fail('account-email-required-or-unsafe', { configPath });
  const cockpitServer = absolute(options['cockpit-server'], DEFAULTS.cockpitServer);
  try {
    const config = readConfig(configPath);
    if (!config) return fail('config-missing-account-selection-required', { configPath });
    if (config.state === 'ready' && !options.force) {
      return fail('config-ready-use-force-to-reprovision', { configPath });
    }
    installWrapper(config.wrapperPath, config.binaryPath, config.dedicatedHome);
    const helper = path.join(SCRIPT_DIR, 'antigravity-cockpit-provision.py');
    const result = spawnSync('python3', [
      helper,
      '--account-email', accountEmail,
      '--target-home', config.dedicatedHome,
      '--cockpit-server', cockpitServer,
    ], {
      encoding: 'utf8',
      timeout: 90_000,
      maxBuffer: 2 * 1024 * 1024,
      shell: false,
    });
    const provisioned = parseJsonOutput(result.stdout || '');
    if (result.status !== 0 || result.signal || result.error?.code === 'ETIMEDOUT' || !provisioned?.ok) {
      return fail('cockpit-provisioning-failed', {
        configPath,
        backend: provisioned?.backend || null,
        detail: provisioned?.reason || null,
      });
    }
    const updated = {
      ...config,
      state: 'ready',
      provisioningRequired: false,
      provisioningAuthority: 'cockpit-local-ws',
      provisionedBackend: provisioned.backend || 'dedicated-macos-keychain',
      provisionedAt: new Date().toISOString(),
      loginGeneration: newLoginGeneration(),
      preflightRequired: false,
      preflightBlockReason: undefined,
    };
    validateConfig(updated);
    const preflight = performPreflight(updated, { configPath });
    const persisted = applyPreflightResult(updated, preflight, { forcePendingOnFailure: true });
    validateConfig(persisted);
    writePrivateJson(configPath, persisted);
    if (!preflight.ok) {
      return fail('cockpit-provisioning-live-check-failed', {
        configPath,
        provisioned: true,
        state: persisted.state,
        backend: persisted.provisionedBackend,
        preflight,
      });
    }
    ok({
      provisioned: true,
      state: persisted.state,
      provisioningRequired: persisted.provisioningRequired,
      configPath,
      backend: persisted.provisionedBackend,
      loginGeneration: persisted.loginGeneration,
      liveCheck: preflight.liveCheck,
      target: preflight.target,
    });
  } catch (error) {
    fail(error.message, { configPath });
  }
}

function handleInit(options) {
  const accountLabel = options['account-label'];
  if (!accountLabelIsSafe(accountLabel)) return fail('account-label-required-or-unsafe');
  const configPath = absolute(options.config, DEFAULTS.config);
  if (inspectPrivatePath(configPath) && !options.force) return fail('config-exists-use-force', { configPath });
  const binaryPath = absolute(options['agy-bin'], DEFAULTS.binaryPath);
  const dedicatedHome = absolute(options['dedicated-home'], DEFAULTS.dedicatedHome.replace('dedicated-cli-home', `${accountLabel}-cli-home`));
  const wrapperPathValue = options.wrapper || path.join(os.homedir(), '.codex', 'bin', `agy-${accountLabel}-gemini${IS_WINDOWS ? '.ps1' : ''}`);
  const wrapperPathValueResolved = wrapperPath(wrapperPathValue, DEFAULTS.wrapperPath);
  const config = {
    schemaVersion: 1,
    kind: 'external-gemini-route',
    accountLabel,
    state: 'awaiting_provisioning',
    provisioningRequired: true,
    binaryPath,
    dedicatedHome,
    wrapperPath: wrapperPathValueResolved,
    target: TARGET,
    frontendSubagent: {
      enabled: false,
      laneId: 'frontend-gemini',
      profile: 'antigravity_gemini_3_7_flash_high',
      requiresBakeoffAcceptance: true,
    },
  };
  validateConfig(config);
  validateRouteDestinations(configPath, config);
  writePrivateJson(configPath, config);
  installWrapper(config.wrapperPath, binaryPath, dedicatedHome);
  ok({ initialized: true, state: config.state, provisioningRequired: true, configPath, wrapperPath: config.wrapperPath, target: TARGET });
}

function handleStatus(options) {
  const configPath = absolute(options.config, DEFAULTS.config);
  try {
    const config = readConfig(configPath);
    process.stdout.write(`${JSON.stringify(statusPayload(configPath, config))}\n`);
  } catch (error) {
    fail(error.message);
  }
}

function handlePreflight(options) {
  const configPath = absolute(options.config, DEFAULTS.config);
  const selectionPath = absolute(options.selection, defaultSelectionPath(configPath));
  try {
    const config = readConfig(configPath);
    if (!config) return fail('config-missing-account-selection-required', { configPath });
    ensureGeneratedWrapper(config);
    const result = performPreflight(config, {
      configPath,
      allowPendingPreflight: config.provisioningRequired === false,
      selectionPath,
    });
    if (config.provisioningRequired === false) {
      const persisted = applyPreflightResult(config, result);
      validateConfig(persisted);
      writePrivateJson(configPath, persisted);
    }
    if (!result.ok) process.exitCode = 78;
    process.stdout.write(`${JSON.stringify({ configPath, selectionPath, ...result })}\n`);
  } catch (error) {
    fail(error.message, { configPath });
  }
}

function handleRun(options, rest) {
  const configPath = absolute(options.config, DEFAULTS.config);
  const selectionPath = absolute(options.selection, defaultSelectionPath(configPath));
  if (rest.length === 0) return fail('prompt-required');
  if (rest.some((arg) => RESERVED_RUN_FLAG_RE.test(arg))) return fail('caller-routing-flag-rejected');
  try {
    const config = readConfig(configPath);
    if (!config) return fail('config-missing-account-selection-required', { configPath });
    ensureGeneratedWrapper(config);
    const preflight = performPreflight(config, {
      configPath,
      allowPendingPreflight: config.provisioningRequired === false,
      selectionPath,
    });
    const preflightState = config.provisioningRequired === false
      ? applyPreflightResult(config, preflight)
      : config;
    if (config.provisioningRequired === false) {
      validateConfig(preflightState);
      writePrivateJson(configPath, preflightState);
    }
    if (!preflight.ok) {
      return fail('silent-call-unavailable', {
        preflight,
        interactiveAuthAttempted: preflight.interactiveAuthAttempted,
        userActionRequired: preflight.userActionRequired,
      });
    }
    const response = capture(config.wrapperPath, [
      '--model', preflight.target.model,
      '--effort', preflight.target.effort,
      '--mode', 'accept-edits',
      '--output-format', 'json',
      '--disable-slash-commands',
      '--print-timeout', '5m',
      '--print',
      rest.join(' '),
    ], commandEnv(), ANTIGRAVITY_ROUTE_TIMEOUT_MS.generation);
    const payload = parseJsonOutput(response.stdout);
    const output = JSON.stringify(payload ?? { status: response.status, response: response.stdout });
    if (containsSensitiveOutput(output) || containsSensitiveOutput(response.stderr)) return fail('sensitive-output-rejected');
    if (response.status !== 0 || response.signal || response.timedOut || !cliRunSucceeded(payload)) {
      const diagnostic = `${response.stdout}\n${response.stderr}`;
      const quota = quotaFailureEvidence(diagnostic);
      const locationUnsupported = /user location is not supported for the API use|location is not supported/i.test(diagnostic);
      const fallbackReason = locationUnsupported
        ? 'upstream-location-unsupported'
        : quota.exhausted
          ? 'upstream-quota-exhausted'
          : response.timedOut
            ? 'upstream-timeout'
            : 'upstream-call-failed';
      const failure = classifiedFailure({
        diagnostic,
        fallbackReason,
        stage: 'generation',
        timedOut: response.timedOut,
        signal: Boolean(response.signal),
      });
      const persisted = applyPreflightResult(
        preflightState,
        { ok: false, target: preflight.target, ...failure },
        { stage: 'generation' },
      );
      validateConfig(persisted);
      writePrivateJson(configPath, persisted);
      return fail('gemini-call-failed', {
        ...failure,
        reason: 'gemini-call-failed',
        quotaResetAt: quota.resetAt,
        retryAfterSeconds: quota.retryAfterSeconds,
      });
    }
    process.stdout.write(`${output}\n`);
  } catch (error) {
    fail(error.message, { configPath });
  }
}

try {
  const parsed = parseArgs(process.argv.slice(2));
  switch (parsed.command) {
    case 'init':
      handleInit(parsed.options);
      break;
    case 'provision-cockpit':
      handleProvisionCockpit(parsed.options);
      break;
    case 'status':
      handleStatus(parsed.options);
      break;
    case 'preflight':
      handlePreflight(parsed.options);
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
