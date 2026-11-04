import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_TARGET, defaultSelection, isValidTarget, targetFromSelection, validateSelection } from './antigravity-model-selection.mjs';
import { currentLoginBlock, posixDedicatedLoginGuard, resolveLoginGeneration,
  validateContinuityFields,
} from './antigravity-gemini-continuity.mjs';
import { readPrivateText, validateRouteDestinations, writePrivateFile } from './antigravity-route-private-files.mjs';

export const TARGET = DEFAULT_TARGET;

export const IS_WINDOWS = process.platform === 'win32';

export const DEFAULTS = Object.freeze({
  config: path.join(os.homedir(), '.config', 'devrules', 'external-agents', 'gemini', 'default.json'),
  binaryPath: path.join(os.homedir(), '.local', 'bin', IS_WINDOWS ? 'agy.cmd' : 'agy'),
  dedicatedHome: path.join(os.homedir(), '.gemini', 'antigravity-cli', 'profiles', 'dedicated-cli-home'),
  wrapperPath: path.join(os.homedir(), '.codex', 'bin', `agy-gemini${IS_WINDOWS ? '.ps1' : ''}`),
  cockpitServer: path.join(os.homedir(), '.antigravity_cockpit', 'server.json'),
});

const SECRET_KEY_RE = /(token|cookie|authorization|email|secret|credential|keychain|apikey|api_key)/i;

export function absolute(value, fallback) {
  return path.resolve(value || fallback);
}

export function wrapperPath(value, fallback) {
  const resolved = absolute(value, fallback);
  if (!IS_WINDOWS) return resolved;
  const extension = path.extname(resolved);
  if (extension.toLowerCase() === '.ps1') return resolved;
  return path.join(path.dirname(resolved), `${path.basename(resolved, extension)}.ps1`);
}

export function accountLabelIsSafe(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= 64
    && /^[A-Za-z0-9._-]+$/.test(value)
    && !value.includes('@');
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

function ensureAbsolute(label, value) {
  if (!path.isAbsolute(value)) throw new Error(`${label}-must-be-absolute`);
}

export function validateConfig(config) {
  assertNoSecretFields(config);
  if (config.schemaVersion !== 1) throw new Error('unsupported-schema');
  if (config.kind !== 'external-gemini-route') throw new Error('wrong-kind');
  if (!accountLabelIsSafe(config.accountLabel)) throw new Error('unsafe-account-label');
  if (!['missing', 'awaiting_provisioning', 'preflight_blocked', 'ready', 'blocked'].includes(config.state)) {
    throw new Error('invalid-state');
  }
  if (typeof config.provisioningRequired !== 'boolean') throw new Error('invalid-provisioning-flag');
  if (config.preflightRequired !== undefined && typeof config.preflightRequired !== 'boolean') {
    throw new Error('invalid-preflight-flag');
  }
  if (config.preflightBlockReason !== undefined && typeof config.preflightBlockReason !== 'string') {
    throw new Error('invalid-preflight-reason');
  }
  for (const [label, value] of [['binaryPath', config.binaryPath], ['dedicatedHome', config.dedicatedHome], ['wrapperPath', config.wrapperPath]]) {
    if (typeof value !== 'string') throw new Error(`missing-${label}`);
    ensureAbsolute(label, value);
  }
  if (!isValidTarget(config.target)) {
    throw new Error('target-drift');
  }
  if (config.frontendSubagent?.laneId !== 'frontend-gemini'
    || config.frontendSubagent?.requiresBakeoffAcceptance !== true
    || typeof config.frontendSubagent?.enabled !== 'boolean') {
    throw new Error('invalid-frontend-lane');
  }
  const globalHome = path.resolve(os.homedir());
  const dedicatedHome = path.resolve(config.dedicatedHome);
  if (dedicatedHome === globalHome || dedicatedHome === path.join(globalHome, '.gemini')) {
    throw new Error('dedicated-home-is-global');
  }
  if (path.resolve(config.wrapperPath) === path.resolve(config.binaryPath)) {
    throw new Error('wrapper-binary-collision');
  }
  validateContinuityFields(config);
  return config;
}

export function readConfig(configPath) {
  const text = readPrivateText(configPath);
  if (text === null) return null;
  const parsed = JSON.parse(text);
  validateConfig(parsed);
  validateRouteDestinations(configPath, parsed);
  return parsed;
}

export function defaultSelectionPath(configPath) {
  return path.join(path.dirname(configPath), 'model-selection.json');
}

export function readSelection(configPath, explicitSelectionPath) {
  const selectionPath = path.resolve(explicitSelectionPath || defaultSelectionPath(configPath || DEFAULTS.config));
  const text = readPrivateText(selectionPath);
  if (text === null) return { path: selectionPath, target: TARGET, selection: defaultSelection() };
  const rawSelection = JSON.parse(text);
  assertNoSecretFields(rawSelection);
  const selection = validateSelection(rawSelection);
  return { path: selectionPath, target: targetFromSelection(selection), selection };
}

export function writePrivateJson(filePath, value) {
  writePrivateFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 0o600);
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function powershellQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function wrapperText(binaryPath, dedicatedHome) {
  if (IS_WINDOWS) {
    return [
      '$ErrorActionPreference = "Stop"',
      `$agyBin = ${powershellQuote(binaryPath)}`,
      `$agyHome = ${powershellQuote(dedicatedHome)}`,
      '$env:HOME = $agyHome',
      '$env:USERPROFILE = $agyHome',
      '$env:XDG_CONFIG_HOME = Join-Path $agyHome ".config"',
      '$env:AGY_CLI_INTERACTIVE_HEADLESS = "1"',
      '$env:AGY_CLI_DISABLE_AUTO_UPDATE = "1"',
      'Remove-Item Env:AGY_ADC_AUTH, Env:GOOGLE_API_KEY, Env:GEMINI_API_KEY, Env:GOOGLE_APPLICATION_CREDENTIALS -ErrorAction SilentlyContinue',
      '& $agyBin @args',
      'if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }',
      'exit 0',
      '',
    ].join('\r\n');
  }
  return [
    '#!/bin/sh',
    'set -eu',
    `agy_bin=${shellQuote(binaryPath)}`,
    `agy_home=${shellQuote(dedicatedHome)}`,
    'agy_keychain="$agy_home/Library/Keychains/login.keychain-db"',
    'export HOME="$agy_home"',
    'export XDG_CONFIG_HOME="$agy_home/.config"',
    'export AGY_CLI_INTERACTIVE_HEADLESS=1',
    'export AGY_CLI_DISABLE_AUTO_UPDATE=1',
    'unset AGY_ADC_AUTH GOOGLE_API_KEY GEMINI_API_KEY GOOGLE_APPLICATION_CREDENTIALS',
    ...posixDedicatedLoginGuard({ required: true }),
    'exec "$agy_bin" "$@"',
    '',
  ].join('\n');
}

export function installWrapper(wrapperPath, binaryPath, dedicatedHome) {
  writePrivateFile(wrapperPath, wrapperText(binaryPath, dedicatedHome), 0o700);
}

export function ensureGeneratedWrapper(config) {
  const expected = wrapperText(config.binaryPath, config.dedicatedHome);
  const current = readPrivateText(config.wrapperPath);
  if (current !== expected) installWrapper(config.wrapperPath, config.binaryPath, config.dedicatedHome);
}

export function windowsPowerShellPath() {
  const systemRoot = process.env.SystemRoot || process.env.WINDIR;
  if (systemRoot) {
    return path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  }
  return 'powershell.exe';
}

function isWindowsExecutable(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (['.bat', '.cmd', '.com', '.exe', '.ps1'].includes(extension)) return true;
  let descriptor = null;
  try {
    descriptor = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(2);
    const bytesRead = fs.readSync(descriptor, header, 0, header.length, 0);
    return bytesRead === header.length && header.equals(Buffer.from('MZ'));
  } catch {
    return false;
  } finally {
    if (descriptor !== null) {
      try { fs.closeSync(descriptor); } catch { /* Preserve the absence-only status contract. */ }
    }
  }
}

function existsInfo(filePath) {
  let exists = false;
  let directory = false;
  let executable = false;
  try {
    const stat = fs.statSync(filePath);
    exists = true;
    directory = stat.isDirectory();
    executable = !directory && (IS_WINDOWS ? isWindowsExecutable(filePath) : (stat.mode & 0o111) !== 0);
  } catch {
    // A privacy-safe status response reports only absence.
  }
  return { exists, directory, executable };
}

export function statusPayload(configPath, config) {
  const selected = readSelection(configPath);
  if (!config) {
    return {
      ok: true,
      state: 'missing',
      accountRequired: true,
      provisioningRequired: true,
      fallbackAllowed: false,
      configPath,
      selectionPath: selected.path,
      selection: selected.selection,
      target: selected.target,
    };
  }
  const loginGeneration = resolveLoginGeneration(config);
  const loginBlock = currentLoginBlock(config);
  return {
    ok: true,
    state: config.state,
    accountRequired: false,
    provisioningRequired: config.provisioningRequired,
    fallbackAllowed: false,
    accountLabel: config.accountLabel,
    configPath,
    binaryPath: { path: config.binaryPath, ...existsInfo(config.binaryPath) },
    dedicatedHome: { path: config.dedicatedHome, ...existsInfo(config.dedicatedHome) },
    wrapperPath: { path: config.wrapperPath, ...existsInfo(config.wrapperPath) },
    selectionPath: selected.path,
    selection: selected.selection,
    target: selected.target,
    provisioningAuthority: config.provisioningAuthority || null,
    provisionedBackend: config.provisionedBackend || null,
    loginGeneration,
    loginState: loginBlock
      ? 'user-action-required'
      : config.preflightRequired
        ? 'silent-recheck-required'
        : 'silent-check-required-at-launch',
    lastFailure: config.lastFailure || null,
    lastSilentCheck: config.lastSilentCheck || null,
    preflightRequired: config.preflightRequired === true,
    preflightBlockReason: config.preflightBlockReason || null,
    frontendSubagent: config.frontendSubagent,
  };
}

export function staticChecks(config, { requireReady = true } = {}) {
  const issues = [];
  const binary = existsInfo(config.binaryPath);
  const home = existsInfo(config.dedicatedHome);
  const wrapper = existsInfo(config.wrapperPath);
  if (!binary.exists || !binary.executable) issues.push('binary-missing-or-not-executable');
  if (!home.exists || !home.directory) issues.push('dedicated-home-missing');
  if (!wrapper.exists || !wrapper.executable) issues.push('wrapper-missing-or-not-executable');
  if (wrapper.exists) {
    let text = '';
    try {
      text = fs.readFileSync(config.wrapperPath, 'utf8');
    } catch {
      issues.push('wrapper-unreadable');
    }
    const required = IS_WINDOWS
      ? [
        '$env:HOME =',
        '$env:XDG_CONFIG_HOME =',
        '$env:AGY_CLI_INTERACTIVE_HEADLESS =',
        '$env:AGY_CLI_DISABLE_AUTO_UPDATE =',
        'Remove-Item Env:AGY_ADC_AUTH',
        '& $agyBin @args',
      ]
      : [
        'export HOME=',
        'export XDG_CONFIG_HOME=',
        'AGY_CLI_INTERACTIVE_HEADLESS=1',
        'AGY_CLI_DISABLE_AUTO_UPDATE=1',
        'unset AGY_ADC_AUTH',
        'devrules-route-error:existing-login-missing',
        'exec "$agy_bin" "$@"',
      ];
    for (const requiredText of required) {
      if (!text.includes(requiredText)) issues.push(`wrapper-contract-missing:${requiredText}`);
    }
    if ((!IS_WINDOWS && (text.includes('AGY_BIN=') || text.includes('AGY_HOME=') || text.includes('exec agy ')))
      || (IS_WINDOWS && (text.includes('$env:AGY_BIN') || text.includes('$env:AGY_HOME')))) {
      issues.push('wrapper-ambient-variable');
    }
  }
  if ((requireReady && config.state !== 'ready') || config.provisioningRequired) {
    issues.push('provisioning-required');
  }
  return { issues, binary, home, wrapper };
}
