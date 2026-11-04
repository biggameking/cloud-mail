#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ANTIGRAVITY_POOL_TIMEOUT_MS,
  ANTIGRAVITY_ROUTE_TIMEOUT_MS,
  poolRouteTimeoutMs,
  timeoutBudgetIssues,
} from './antigravity-gemini-timeouts.mjs';
import { classifyAntigravityFailure } from './antigravity-gemini-continuity.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const route = path.join(root, 'scripts', 'antigravity-gemini-route.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-gemini-route-'));
const configPath = path.join(temp, 'private', 'trinh.json');
const isWindows = process.platform === 'win32';
const fakeImplementationPath = path.join(temp, 'bin', 'fake-agy.mjs');
const binaryPath = path.join(temp, 'bin', isWindows ? 'fake-agy.cmd' : 'fake-agy');
const dedicatedHome = path.join(temp, 'dedicated-home');
const requestedWrapperPath = path.join(temp, 'bin', 'agy-trinh-gemini');
const wrapperPath = isWindows ? `${requestedWrapperPath}.ps1` : requestedWrapperPath;
const temporaryKeychainPath = path.join(dedicatedHome, 'Library', 'Keychains', 'login.keychain-db');

function invoke(...args) {
  const result = spawnSync(process.execPath, [route, ...args], { encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(result.stdout.trim());
  } catch {
    // Help output is intentionally not JSON.
  }
  return { ...result, json };
}

function writeFakeBinary({ mode = 'ready' } = {}) {
  fs.mkdirSync(path.dirname(binaryPath), { recursive: true });
  if (isWindows) {
    const implementation = [
      "import fs from 'node:fs';",
      "import path from 'node:path';",
      'const args = process.argv.slice(2);',
      'const home = process.env.HOME || process.env.USERPROFILE;',
      "if (args[0] === 'models') { process.stdout.write('gemini-3.8-flash-high\\n'); process.exit(0); }",
      "fs.mkdirSync(home, { recursive: true });",
      "fs.writeFileSync(path.join(home, 'last-args'), `${args.join('\\n')}\\n`);",
      "const nonce = args.find((arg) => arg.includes('READY:'))?.split('READY:').pop() || '';",
      `const mode = '${mode}';`,
      "if (mode === 'transport') { process.stderr.write('TLS unexpected EOF\\n'); process.exit(1); }",
      "if (mode === 'auth') { process.stderr.write('invalid_grant: existing credential rejected\\n'); process.exit(1); }",
      'if (mode === \'quota\') {',
      "  const countFile = path.join(home, 'call-count');",
      "  let count = 0;",
      "  if (fs.existsSync(countFile)) count = Number(fs.readFileSync(countFile, 'utf8')) || 0;",
      "  fs.writeFileSync(countFile, String(count + 1));",
      "  if (count > 0) {",
      "    process.stdout.write(JSON.stringify({ status: 'ERROR', conversation_id: 'fake-session', error: { code: 'RESOURCE_EXHAUSTED', message: 'individual quota reached', retryAfterSeconds: 120 } }) + '\\n');",
      '    process.exit(1);',
      '  }',
      '}',
      "if (mode === 'canceled' && !nonce) {",
      "  process.stdout.write(JSON.stringify({ status: 'CANCELED', conversation_id: 'fake-session', response: '' }) + '\\n');",
      '  process.exit(0);',
      '}',
      "process.stdout.write(JSON.stringify({ status: 'SUCCESS', conversation_id: 'fake-session', response: 'READY:' + nonce }) + '\\n');",
      '',
    ].join('\n');
    fs.writeFileSync(fakeImplementationPath, implementation, { mode: 0o700 });
    fs.writeFileSync(binaryPath, [
      '@echo off',
      `"${process.execPath}" "${fakeImplementationPath}" %*`,
      'exit /b %ERRORLEVEL%',
      '',
    ].join('\r\n'), { mode: 0o700 });
    fs.chmodSync(fakeImplementationPath, 0o700);
  } else {
    const body = mode === 'transport' ? [
      '#!/bin/sh',
      'set -eu',
      'if [ "${1:-}" = "models" ]; then',
      '  printf "gemini-3.8-flash-high\\n"',
      '  exit 0',
      'fi',
      'printf "TLS unexpected EOF\\n" >&2',
      'exit 1',
      '',
    ].join('\n') : mode === 'auth' ? [
      '#!/bin/sh',
      'set -eu',
      'if [ "${1:-}" = "models" ]; then',
      '  printf "gemini-3.8-flash-high\\n"',
      '  exit 0',
      'fi',
      'printf "invalid_grant: existing credential rejected\\n" >&2',
      'exit 1',
      '',
    ].join('\n') : mode === 'quota' ? [
      '#!/bin/sh',
      'set -eu',
      'if [ "${1:-}" = "models" ]; then',
      '  printf "gemini-3.8-flash-high\\n"',
      '  exit 0',
      'fi',
      'count_file="$HOME/call-count"',
      'count=0',
      'if [ -f "$count_file" ]; then count=$(cat "$count_file"); fi',
      'printf "%s" "$((count + 1))" > "$count_file"',
      'if [ "$count" -eq 0 ]; then',
      '  nonce=""',
      '  for arg in "$@"; do',
      '    case "$arg" in *READY:*) nonce="${arg#*READY:}" ;; esac',
      '  done',
      '  printf \'{"status":"SUCCESS","conversation_id":"fake-session","response":"READY:%s"}\\n\' "$nonce"',
      '  exit 0',
      'fi',
      'printf \'{"status":"ERROR","conversation_id":"fake-session","error":{"code":"RESOURCE_EXHAUSTED","message":"individual quota reached","retryAfterSeconds":120}}\\n\'',
      'exit 1',
      '',
    ].join('\n') : mode === 'canceled' ? [
      '#!/bin/sh',
      'set -eu',
      'if [ "${1:-}" = "models" ]; then',
      '  printf "gemini-3.8-flash-high\\n"',
      '  exit 0',
      'fi',
      'printf "%s\\n" "$@" > "$HOME/last-args"',
      'nonce=""',
      'for arg in "$@"; do',
      '  case "$arg" in *READY:*) nonce="${arg#*READY:}" ;; esac',
      'done',
      'if [ -n "$nonce" ]; then',
      '  printf \'{"status":"SUCCESS","conversation_id":"fake-session","response":"READY:%s"}\\n\' "$nonce"',
      'else',
      '  printf \'{"status":"CANCELED","conversation_id":"fake-session","response":""}\\n\'',
      'fi',
      '',
    ].join('\n') : [
      '#!/bin/sh',
      'set -eu',
      'if [ "${1:-}" = "models" ]; then',
      '  printf "gemini-3.8-flash-high\\n"',
      '  exit 0',
      'fi',
      'printf "%s\\n" "$@" > "$HOME/last-args"',
      'nonce=""',
      'for arg in "$@"; do',
      '  case "$arg" in *READY:*) nonce="${arg#*READY:}" ;; esac',
      'done',
      'printf \'{"status":"SUCCESS","conversation_id":"fake-session","response":"READY:%s"}\\n\' "$nonce"',
      '',
    ].join('\n');
    fs.writeFileSync(binaryPath, body, { mode: 0o700 });
  }
  fs.chmodSync(binaryPath, 0o700);
}

function createTemporaryKeychain() {
  fs.mkdirSync(path.dirname(temporaryKeychainPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(temporaryKeychainPath, 'selftest keychain placeholder\n', { mode: 0o600 });
}

try {
  assert.deepEqual(timeoutBudgetIssues(), []);
  assert.equal(poolRouteTimeoutMs('preflight'), ANTIGRAVITY_POOL_TIMEOUT_MS.preflight);
  assert.equal(poolRouteTimeoutMs('run'), ANTIGRAVITY_POOL_TIMEOUT_MS.run);
  assert.equal(
    ANTIGRAVITY_ROUTE_TIMEOUT_MS.livePreflight > 75_000,
    true,
    'live preflight must outlive the observed cold-start boundary',
  );
  const lockedLogin = classifyAntigravityFailure({
    diagnostic: 'security: user interaction is not allowed for locked keychain',
    fallbackReason: 'live-preflight-failed',
    stage: 'live-preflight',
  });
  assert.equal(lockedLogin.failureClass, 'authentication');
  assert.equal(lockedLogin.failureReason, 'existing-login-unavailable');
  assert.equal(lockedLogin.userActionRequired, false);

  const signedOutCatalog = classifyAntigravityFailure({
    diagnostic: 'Error: Please sign in to view available models. Launch the CLI without arguments to sign in.',
    fallbackReason: 'model-catalog-check-failed',
    stage: 'model-catalog-check',
  });
  assert.equal(signedOutCatalog.failureClass, 'authentication');
  assert.equal(signedOutCatalog.failureReason, 'existing-login-missing');
  assert.equal(signedOutCatalog.userActionRequired, true);
  assert.equal(signedOutCatalog.interactiveAuthAttempted, false);
  assert.equal(signedOutCatalog.loginStateEffect, 'block-generation');
  assert.equal(classifyAntigravityFailure({ diagnostic: 'Please try again' }).failureClass, 'unknown');
  assert.equal(classifyAntigravityFailure({ diagnostic: 'route-lease-unavailable' }).failureClass, 'lease');

  const missing = invoke('status', '--config', path.join(temp, 'missing.json'));
  assert.equal(missing.status, 0);
  assert.equal(missing.json.state, 'missing');
  assert.equal(missing.json.accountRequired, true);

  const noAccount = invoke('init', '--config', configPath);
  assert.notEqual(noAccount.status, 0);
  assert.equal(noAccount.json.reason, 'account-label-required-or-unsafe');

  const initialized = invoke(
    'init',
    '--config', configPath,
    '--account-label', 'trinh',
    '--agy-bin', binaryPath,
    '--dedicated-home', dedicatedHome,
    '--wrapper', requestedWrapperPath,
  );
  assert.equal(initialized.status, 0);
  assert.equal(initialized.json.state, 'awaiting_provisioning');
  const pending = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(pending.accountLabel, 'trinh');
  assert.equal(Object.keys(pending).some((key) => /email|token|cookie|secret/i.test(key)), false);
  const pendingPreflight = invoke('preflight', '--config', configPath);
  assert.notEqual(pendingPreflight.status, 0);
  assert.equal(
    ['binary-missing-or-not-executable', 'dedicated-home-missing'].includes(pendingPreflight.json.reason),
    true,
  );

  fs.mkdirSync(dedicatedHome, { recursive: true, mode: 0o700 });
  createTemporaryKeychain();
  writeFakeBinary();

  const ready = {
    ...pending,
    state: 'ready',
    provisioningRequired: false,
    loginGeneration: 'login-selftest-initial',
  };
  fs.writeFileSync(configPath, `${JSON.stringify(ready, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(configPath, 0o600);

  const preflight = invoke('preflight', '--config', configPath);
  assert.equal(preflight.status, 0);
  assert.equal(preflight.json.ok, true);
  assert.equal(preflight.json.actualProvider, 'antigravity');
  assert.equal(preflight.json.modelEvidence, 'gemini-3.8-flash-high');
  assert.equal(preflight.json.sessionPresent, true);
  assert.equal(preflight.json.noncePresent, true);
  const preflightArgs = fs.readFileSync(path.join(dedicatedHome, 'last-args'), 'utf8').trim().split('\n');
  assert.equal(preflightArgs.at(-2), '--print');
  assert.equal(preflightArgs.at(-1).startsWith('Reply with only READY:'), true);

  const status = invoke('status', '--config', configPath);
  assert.equal(status.status, 0);
  assert.equal(status.json.frontendSubagent.enabled, false);
  assert.equal(status.json.fallbackAllowed, false);
  assert.equal(
    fs.readFileSync(wrapperPath, 'utf8').includes(isWindows ? 'Remove-Item Env:AGY_ADC_AUTH' : 'unset AGY_ADC_AUTH'),
    true,
  );
  if (!isWindows) {
    const wrapper = fs.readFileSync(wrapperPath, 'utf8');
    assert.equal(wrapper.includes('devrules-route-error:existing-login-missing'), true);
    assert.equal(wrapper.includes('unlock-keychain'), false);
  }

  writeFakeBinary({ mode: 'canceled' });
  const canceledRun = invoke('run', '--config', configPath, '--', 'creative prompt');
  assert.notEqual(canceledRun.status, 0);
  assert.equal(canceledRun.json.reason, 'gemini-call-failed');
  assert.equal(canceledRun.json.failureReason, 'upstream-call-failed');
  assert.equal(JSON.parse(fs.readFileSync(configPath, 'utf8')).state, 'ready');

  writeFakeBinary({ mode: 'transport' });
  const transportPreflight = invoke('preflight', '--config', configPath);
  assert.notEqual(transportPreflight.status, 0);
  assert.equal(transportPreflight.json.failureClass, 'transport');
  assert.equal(transportPreflight.json.interactiveAuthAttempted, false);
  assert.equal(transportPreflight.json.userActionRequired, false);
  const afterTransport = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(afterTransport.state, 'ready');
  assert.equal(afterTransport.lastFailure.failureClass, 'transport');
  assert.equal(afterTransport.lastFailure.loginGeneration, ready.loginGeneration);

  writeFakeBinary({ mode: 'auth' });
  const authPreflight = invoke('preflight', '--config', configPath);
  assert.notEqual(authPreflight.status, 0);
  assert.equal(authPreflight.json.failureClass, 'authentication');
  assert.equal(authPreflight.json.userActionRequired, true);
  const afterAuth = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(afterAuth.state, 'blocked');
  assert.equal(afterAuth.lastFailure.loginGeneration, ready.loginGeneration);

  writeFakeBinary();
  fs.writeFileSync(configPath, `${JSON.stringify({
    ...afterAuth,
    loginGeneration: 'login-selftest-renewed',
  }, null, 2)}\n`, { mode: 0o600 });
  const renewedPreflight = invoke('preflight', '--config', configPath);
  assert.equal(renewedPreflight.status, 0, `${renewedPreflight.stdout}\n${renewedPreflight.stderr}`);
  const afterRenewal = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(afterRenewal.state, 'ready');
  assert.equal(afterRenewal.lastSilentCheck.loginGeneration, 'login-selftest-renewed');

  writeFakeBinary({ mode: 'quota' });
  const quotaRun = invoke('run', '--config', configPath, '--', 'creative prompt');
  assert.notEqual(quotaRun.status, 0);
  assert.equal(quotaRun.json.reason, 'gemini-call-failed');
  assert.equal(quotaRun.json.failureReason, 'upstream-quota-exhausted');
  assert.equal(quotaRun.json.retryAfterSeconds, 120);
  const afterQuota = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(afterQuota.state, 'ready');
  assert.equal(afterQuota.lastFailure.failureClass, 'quota');
  assert.equal(afterQuota.lastFailure.userActionRequired, false);

  process.stdout.write('antigravity-gemini-route-selftest: ok\n');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
