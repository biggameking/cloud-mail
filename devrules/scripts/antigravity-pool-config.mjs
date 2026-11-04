import os from 'node:os';
import path from 'node:path';
import { DEFAULT_TARGET, defaultSelection, isValidTarget, targetFromSelection, validateSelection } from './antigravity-model-selection.mjs';
import { validateContinuityFields } from './antigravity-gemini-continuity.mjs';
import { readPrivateText, validatePrivateDestinations, writePrivateFile } from './antigravity-route-private-files.mjs';

export const TARGET = DEFAULT_TARGET;
export const IS_WINDOWS = process.platform === 'win32';
const DEFAULT_ROOT = path.join(os.homedir(), '.config', 'devrules', 'external-agents', 'gemini');
export const DEFAULT_CONFIG = path.join(DEFAULT_ROOT, 'creative-pool.json');
export const DEFAULT_STATE = path.join(DEFAULT_ROOT, 'creative-pool-state.json');
export const DEFAULT_LAUNCHER = path.join(os.homedir(), '.codex', 'bin', `agy-creative-gemini${IS_WINDOWS ? '.cmd' : ''}`);
const SECRET_KEY_RE = /(token|cookie|authorization|email|secret|credential|keychain|apikey|api_key)/i;

export function writePrivateJson(filePath, value) {
  assertNoSecretFields(value);
  writePrivateFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 0o600);
}

export function readJson(filePath) {
  const text = readPrivateText(filePath);
  return text === null ? null : JSON.parse(text);
}

export function assertNoSecretFields(value, location = '$') {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoSecretFields(entry, `${location}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, entry] of Object.entries(value)) {
    // Dynamic route-state keys are account labels; their values still receive
    // the same recursive secret-field checks as every other record.
    const routeLabel = location === '$.routes' && labelIsSafe(key);
    if (SECRET_KEY_RE.test(key) && !routeLabel) throw new Error(`secret-field:${location}.${key}`);
    assertNoSecretFields(entry, `${location}.${key}`);
  }
}

export function labelIsSafe(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= 64
    && /^[A-Za-z0-9._-]+$/.test(value)
    && !value.includes('@');
}

function exactTarget(value) {
  return isValidTarget(value);
}

export function validatePoolConfig(config) {
  assertNoSecretFields(config);
  if (config?.schemaVersion !== 1 || config?.kind !== 'external-gemini-route-pool') throw new Error('invalid-pool-config');
  for (const [name, value] of [
    ['statePath', config.statePath],
    ['launcherPath', config.launcherPath],
    ['routeScriptPath', config.routeScriptPath],
  ]) {
    if (typeof value !== 'string' || !path.isAbsolute(value)) throw new Error(`${name}-must-be-absolute`);
  }
  if (config.selectionPath !== undefined
    && (typeof config.selectionPath !== 'string' || !path.isAbsolute(config.selectionPath))) {
    throw new Error('selection-path-must-be-absolute');
  }
  if (!exactTarget(config.target)) throw new Error('target-drift');
  if (!Array.isArray(config.routes) || config.routes.length < 1 || config.routes.length > 16) throw new Error('invalid-routes');
  const labels = new Set();
  for (const route of config.routes) {
    if (!labelIsSafe(route.accountLabel) || labels.has(route.accountLabel)) throw new Error('invalid-route-label');
    labels.add(route.accountLabel);
    if (typeof route.configPath !== 'string' || !path.isAbsolute(route.configPath)) throw new Error('route-config-must-be-absolute');
    if (!Number.isInteger(route.priority) || route.priority < 1) throw new Error('invalid-route-priority');
    if (route.enabled !== true) throw new Error('disabled-routes-must-be-removed');
  }
  const strategy = config.strategy || {};
  if (strategy.mode !== 'quota-failover'
    || strategy.parallelAccounts !== false
    || strategy.maxRouteAttemptsPerRun !== 2
    || strategy.failoverReason !== 'upstream-quota-exhausted') {
    throw new Error('invalid-pool-strategy');
  }
  for (const name of ['unknownQuotaCooldownSeconds', 'maximumQuotaCooldownSeconds']) {
    if (!Number.isInteger(strategy[name]) || strategy[name] < 60) throw new Error(`invalid-${name}`);
  }
  return config;
}

export function validateRouteConfig(route, config) {
  assertNoSecretFields(config);
  if (config?.schemaVersion !== 1 || config?.kind !== 'external-gemini-route') throw new Error('invalid-route-config');
  if (config.accountLabel !== route.accountLabel || !exactTarget(config.target)) throw new Error('route-identity-drift');
  if (!['awaiting_provisioning', 'preflight_blocked', 'ready', 'blocked'].includes(config.state)) throw new Error('invalid-route-state');
  if (config.provisioningRequired !== false && config.state === 'ready') throw new Error('ready-route-requires-provisioning');
  validateContinuityFields(config);
  return config;
}

export function defaultSelectionPath(configPath) {
  return path.join(path.dirname(configPath), 'model-selection.json');
}

export function readSelection(config, configPath, explicitSelectionPath) {
  const selectionPath = path.resolve(explicitSelectionPath || config.selectionPath || defaultSelectionPath(configPath));
  const text = readPrivateText(selectionPath);
  if (text === null) return { path: selectionPath, selection: defaultSelection(), target: config.target || TARGET };
  const selection = validateSelection(JSON.parse(text));
  return { path: selectionPath, selection, target: targetFromSelection(selection) };
}

export function configuredPoolPath(options) {
  return path.resolve(options.config || process.env.DEVRULES_GEMINI_POOL_CONFIG || DEFAULT_CONFIG);
}

export function readPoolConfig(configPath) {
  const config = readJson(configPath);
  if (!config) throw new Error('pool-config-missing');
  validatePoolConfig(config);
  validatePrivateDestinations([
    configPath, config.statePath, `${config.statePath}.lock`, config.launcherPath,
    config.selectionPath || defaultSelectionPath(configPath),
  ], [config.routeScriptPath, ...config.routes.map(route => route.configPath)]);
  return config;
}
