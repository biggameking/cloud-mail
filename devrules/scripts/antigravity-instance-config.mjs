import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectPrivatePath, readPrivateText, validatePrivateDestinations, writePrivateFile } from './antigravity-route-private-files.mjs';
import { currentLoginBlock, validateContinuityFields } from './antigravity-gemini-continuity.mjs';
import { DEFAULT_TARGET, defaultSelection, isValidTarget, targetFromSelection, validateSelection } from './antigravity-model-selection.mjs';

const IS_WINDOWS = process.platform === 'win32';
const DEFAULT_CONFIG_ROOT = path.join(os.homedir(), '.config', 'devrules', 'external-agents');
export const DEFAULT_GEMINI_POOL = path.join(DEFAULT_CONFIG_ROOT, 'gemini', 'creative-pool.json');
export const DEFAULT_CONFIG = path.join(DEFAULT_CONFIG_ROOT, 'antigravity-instances.json');

export const TARGETS = Object.freeze({
  gemini: Object.freeze({
    ...DEFAULT_TARGET,
  }),
  opus: Object.freeze({
    ...DEFAULT_TARGET,
    model: 'claude-opus-4-6-thinking',
  }),
});

const SECRET_KEY_RE = /(token|cookie|authorization|email|secret|credential|keychain|apikey|api_key|refresh)/i;
const GLOBAL_HOME = path.resolve(os.homedir());

export function absolute(value, fallback) {
  return path.resolve(value || fallback);
}

export function labelIsSafe(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= 64
    && /^[A-Za-z0-9._-]+$/.test(value)
    && !value.includes('@');
}

function targetFor(value) {
  return value && TARGETS[value] ? TARGETS[value] : null;
}

export function defaultSelectionPath(configPath) {
  return path.join(path.dirname(configPath), 'gemini', 'model-selection.json');
}

export function readSelection(selectionPath) {
  if (!inspectPrivatePath(selectionPath)) return defaultSelection();
  return validateSelection(readJson(selectionPath));
}

export function selectionTarget(selectionPath) {
  return targetFromSelection(readSelection(selectionPath));
}

export function validateLegacyModelArgument(modelKey, target) {
  if (modelKey === undefined) return null;
  const legacyTarget = targetFor(modelKey);
  if (!legacyTarget) return 'unsupported-model';
  if (legacyTarget.model !== target.model) return 'selected-target-mismatch';
  return null;
}

function assertNoSecretFields(value, location = '$') {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoSecretFields(entry, `${location}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, entry] of Object.entries(value)) {
    if (SECRET_KEY_RE.test(key)) throw new Error(`secret-field:${location}.${key}`);
    assertNoSecretFields(entry, `${location}.${key}`);
  }
}

export function readJson(filePath) {
  const text = readPrivateText(filePath);
  if (text === null) return null;
  const value = JSON.parse(text);
  assertNoSecretFields(value);
  return value;
}

export function writePrivateJson(filePath, value) {
  assertNoSecretFields(value);
  writePrivateFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 0o600);
}

export function validateInstanceDestinations(configPath, selectionPath, config) {
  validatePrivateDestinations([configPath, selectionPath], [config.sourcePoolPath,
    ...config.routes.flatMap(route => [route.sourceConfigPath, route.binaryPath, route.wrapperPath])]);
}

function existsInfo(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const extension = path.extname(filePath).toLowerCase();
    const executable = IS_WINDOWS
      ? ['.bat', '.cmd', '.com', '.exe', '.ps1'].includes(extension)
      : Boolean(stat.mode & 0o111);
    return { path: filePath, exists: true, directory: stat.isDirectory(), executable };
  } catch {
    return { path: filePath, exists: false, directory: false, executable: false };
  }
}

function validateTarget(target) {
  return isValidTarget(target);
}

export function validatePoolConfig(config) {
  assertNoSecretFields(config);
  if (config?.schemaVersion !== 1 || config.kind !== 'external-antigravity-instance-pool') throw new Error('invalid-instance-config');
  if (!path.isAbsolute(config.sourcePoolPath)) throw new Error('source-pool-path-must-be-absolute');
  if (!Array.isArray(config.routes) || config.routes.length < 1 || config.routes.length > 16) throw new Error('invalid-instance-routes');
  const labels = new Set();
  for (const route of config.routes) {
    if (!labelIsSafe(route.accountLabel) || labels.has(route.accountLabel)) throw new Error('invalid-instance-route-label');
    labels.add(route.accountLabel);
    for (const field of ['sourceConfigPath', 'binaryPath', 'dedicatedHome', 'wrapperPath']) {
      if (typeof route[field] !== 'string' || !path.isAbsolute(route[field])) throw new Error(`invalid-instance-${field}`);
    }
    if (!Number.isInteger(route.priority) || route.priority < 1) throw new Error('invalid-instance-priority');
  }
  for (const modelKey of ['gemini', 'opus']) {
    if (!validateTarget(config.targets?.[modelKey])) {
      throw new Error('instance-target-drift');
    }
  }
  if (config.launch?.parallelAccounts !== false || config.launch?.terminal !== 'Terminal.app') {
    throw new Error('invalid-instance-launch-policy');
  }
  return config;
}

export function readInstanceConfig(configPath) {
  const config = readJson(configPath);
  return config ? validatePoolConfig(config) : null;
}

export function validateSourceRoute(route, sourceConfig, { requireProvisioned = true } = {}) {
  assertNoSecretFields(sourceConfig);
  if (sourceConfig?.kind !== 'external-gemini-route') throw new Error(`source-route-kind-invalid:${route.accountLabel}`);
  if (sourceConfig.accountLabel !== route.accountLabel) throw new Error(`source-route-label-drift:${route.accountLabel}`);
  if (sourceConfig.target?.provider !== 'antigravity' || sourceConfig.target?.authPolicy !== 'existing_device_login_only') {
    throw new Error(`source-route-provider-drift:${route.accountLabel}`);
  }
  if (typeof sourceConfig.provisioningRequired !== 'boolean') throw new Error(`source-route-provisioning-state-invalid:${route.accountLabel}`);
  if (requireProvisioned && sourceConfig.provisioningRequired !== false) throw new Error(`source-route-not-provisioned:${route.accountLabel}`);
  for (const field of ['binaryPath', 'dedicatedHome', 'wrapperPath']) {
    if (typeof sourceConfig[field] !== 'string' || !path.isAbsolute(sourceConfig[field])) throw new Error(`source-route-${field}-invalid:${route.accountLabel}`);
  }
  const dedicatedHome = path.resolve(sourceConfig.dedicatedHome);
  if (dedicatedHome === GLOBAL_HOME || dedicatedHome === path.join(GLOBAL_HOME, '.gemini')) {
    throw new Error(`source-route-global-home:${route.accountLabel}`);
  }
  validateContinuityFields(sourceConfig);
  return sourceConfig;
}

export function routeStaticStatus(route) {
  let source = null;
  let reason = null;
  try {
    source = validateSourceRoute(route, readJson(route.sourceConfigPath));
    for (const field of ['binaryPath', 'dedicatedHome', 'wrapperPath']) {
      if (path.resolve(source[field]) !== path.resolve(route[field])) throw new Error(`source-route-path-drift:${field}`);
    }
  } catch (error) {
    reason = error.message;
  }
  const loginBlock = source ? currentLoginBlock(source) : null;
  if (loginBlock) reason = 'login-action-required';
  const binary = existsInfo(route.binaryPath);
  const home = existsInfo(route.dedicatedHome);
  const wrapper = existsInfo(route.wrapperPath);
  const launchable = !reason
    && binary.exists && binary.executable
    && home.exists && home.directory
    && wrapper.exists && wrapper.executable;
  if (!launchable && !reason) reason = 'dedicated-route-files-missing';
  return {
    accountLabel: route.accountLabel,
    priority: route.priority,
    sourceState: source?.state || null,
    sourcePreflightBlockReason: source?.preflightBlockReason || null,
    loginGeneration: source?.loginGeneration || null,
    lastFailureClass: source?.lastFailure?.failureClass || null,
    userActionRequired: Boolean(loginBlock),
    launchable,
    reason,
    binary,
    dedicatedHome: home,
    wrapper,
  };
}

export function defaultConfig() {
  return {
    schemaVersion: 1,
    kind: 'external-antigravity-instance-pool',
    sourcePoolPath: '',
    targets: {
      gemini: TARGETS.gemini,
      opus: TARGETS.opus,
    },
    launch: {
      terminal: 'Terminal.app',
      parallelAccounts: false,
      processGroupCleanup: 'signal-process-group-on-terminal-close',
    },
    routes: [],
  };
}

export function loadGeminiPool(poolPath) {
  const pool = readJson(poolPath);
  if (!pool || pool.kind !== 'external-gemini-route-pool' || pool.schemaVersion !== 1) throw new Error('gemini-pool-missing-or-invalid');
  if (!Array.isArray(pool.routes) || pool.routes.length < 1) throw new Error('gemini-pool-has-no-routes');
  return pool;
}
