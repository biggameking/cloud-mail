#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const launcher = path.join(root, 'scripts', 'antigravity-model-instance.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-model-instance-'));
const privateDir = path.join(temp, 'private');
const configPath = path.join(privateDir, 'instances.json');
const poolPath = path.join(privateDir, 'gemini-pool.json');
const logPath = path.join(temp, 'wrapper-args.log');
const target = {
  provider: 'antigravity',
  model: 'gemini-3.8-flash-high',
  effort: 'high',
  authPolicy: 'existing_device_login_only',
};

function invokeWithEnv(extraEnv, ...args) {
  const result = spawnSync(process.execPath, [launcher, ...args], {
    encoding: 'utf8',
    env: { ...process.env, FAKE_LOG: logPath, FAKE_PID_FILE: path.join(temp, 'wrapper.pid'), ...extraEnv },
  });
  let json = null;
  try { json = JSON.parse(result.stdout.trim()); } catch { /* Session output is intentionally plain text. */ }
  return { ...result, json };
}

function invoke(...args) {
  return invokeWithEnv({}, ...args);
}

function writeExecutable(filePath, contents, windowsCommand = null) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (isWindows && windowsCommand) {
    fs.writeFileSync(filePath, windowsCommand, { mode: 0o700 });
    fs.chmodSync(filePath, 0o700);
    return;
  }
  fs.writeFileSync(filePath, contents, { mode: 0o700 });
  fs.chmodSync(filePath, 0o700);
}

function windowsCommandFor(implementationPath) {
  return [
    '@echo off',
    `"${process.execPath}" "${implementationPath}" %*`,
    'exit /b %ERRORLEVEL%',
    '',
  ].join('\r\n');
}

function makeFakeCli() {
  const source = isWindows
    ? [
        '#!/usr/bin/env node',
        "import fs from 'node:fs';",
        'const args = process.argv.slice(2);',
        'const log = process.env.FAKE_LOG;',
        "if (args[0] === 'models') { process.stdout.write('gemini-3.8-flash-high\\nclaude-opus-4-6-thinking\\n'); process.exit(0); }",
        "if (log) fs.appendFileSync(log, args.join('\\n') + '\\n');",
        "const nonce = args.find((arg) => arg.includes('READY:'))?.split('READY:').pop() || '';",
        "if (args.includes('--print') && process.env.FAKE_MODE === 'transport') { process.stderr.write('TLS unexpected EOF\\n'); process.exit(1); }",
        "if (args.includes('--print')) {",
        "  process.stdout.write(JSON.stringify({ status: 'SUCCESS', conversation_id: 'fake-session', response: 'READY:' + nonce }) + '\\n');",
        '  process.exit(0);',
        '}',
        "if (process.env.FAKE_LONG_INTERACTIVE === '1') {",
        '  fs.writeFileSync(process.env.FAKE_PID_FILE, String(process.pid));',
        '  await new Promise((resolve) => setTimeout(resolve, 30_000));',
        '}',
        'process.exit(0);',
        '',
      ].join('\n')
    : [
        '#!/bin/sh',
        'set -eu',
        'log="${FAKE_LOG:?missing fake log}"',
        'if [ "${1:-}" = "models" ]; then',
        '  printf "gemini-3.8-flash-high\\nclaude-opus-4-6-thinking\\n"',
        '  exit 0',
        'fi',
        'printf "%s\\n" "$@" >> "$log"',
        'nonce=""',
        'for arg in "$@"; do',
        '  case "$arg" in *READY:*) nonce="${arg#*READY:}" ;; esac',
        'done',
        'has_print=0',
        'for arg in "$@"; do [ "$arg" = "--print" ] && has_print=1; done',
        'if [ "$has_print" -eq 1 ] && [ "${FAKE_MODE:-ready}" = "transport" ]; then',
        '  printf "TLS unexpected EOF\\n" >&2',
        '  exit 1',
        'fi',
        'if [ "$has_print" -eq 1 ]; then',
        '  printf \'{"status":"SUCCESS","conversation_id":"fake-session","response":"READY:%s"}\\n\' "$nonce"',
        '  exit 0',
        'fi',
        'if [ "${FAKE_LONG_INTERACTIVE:-0}" = "1" ]; then',
        '  printf "%s" "$$" > "${FAKE_PID_FILE:?missing fake pid file}"',
        '  sleep 30',
        'fi',
        'exit 0',
        '',
      ].join('\n');
  return source;
}

function writeRoute(filePath, accountLabel, priority) {
  const routeRoot = path.join(temp, accountLabel);
  const binaryPath = path.join(routeRoot, isWindows ? 'fake-agy.cmd' : 'fake-agy');
  const wrapperPath = path.join(routeRoot, isWindows ? 'wrapper.cmd' : 'wrapper');
  const dedicatedHome = path.join(routeRoot, 'home');
  fs.mkdirSync(dedicatedHome, { recursive: true, mode: 0o700 });
  const keychainPath = path.join(dedicatedHome, 'Library', 'Keychains', 'login.keychain-db');
  fs.mkdirSync(path.dirname(keychainPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(keychainPath, 'selftest keychain placeholder\n', { mode: 0o600 });
  const implementationPath = path.join(routeRoot, isWindows ? 'fake-agy-impl.mjs' : 'fake-agy');
  const fakeSource = makeFakeCli();
  writeExecutable(binaryPath, fakeSource, isWindows ? windowsCommandFor(implementationPath) : null);
  writeExecutable(implementationPath, fakeSource);
  writeExecutable(wrapperPath, fakeSource, isWindows ? windowsCommandFor(implementationPath) : null);
  const config = {
    schemaVersion: 1,
    kind: 'external-gemini-route',
    accountLabel,
    state: 'ready',
    provisioningRequired: false,
    loginGeneration: `login-selftest-${accountLabel}`,
    binaryPath,
    dedicatedHome,
    wrapperPath,
    target,
    frontendSubagent: {
      enabled: false,
      laneId: 'frontend-gemini',
      requiresBakeoffAcceptance: true,
    },
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

function waitForChildExit(child, timeoutMs = 8_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('cleanup-test-timeout'));
    }, timeoutMs);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

async function exerciseTerminalCloseCleanup(args) {
  const child = spawn(process.execPath, [launcher, ...args], {
    env: {
      ...process.env,
      FAKE_LOG: logPath,
      FAKE_PID_FILE: path.join(temp, 'wrapper.pid'),
      FAKE_LONG_INTERACTIVE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('cleanup-test-preflight-timeout')), 8_000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.includes('关闭此 Terminal 窗口')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', () => {
      clearTimeout(timer);
      reject(new Error(`cleanup-test-exited-early:${output}`));
    });
  });
  const pidFile = path.join(temp, 'wrapper.pid');
  for (let attempt = 0; attempt < 80 && !fs.existsSync(pidFile); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const wrapperPid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.equal(Number.isInteger(wrapperPid) && wrapperPid > 0, true);
  child.kill('SIGHUP');
  const exit = await waitForChildExit(child);
  assert.equal(exit.code === null || exit.code !== 0, true);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      process.kill(wrapperPid, 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
    } catch (error) {
      if (error.code === 'ESRCH') return;
      throw error;
    }
  }
  throw new Error('interactive-wrapper-still-running-after-terminal-close');
}

try {
  const labels = ['creative-b', 'trinh', 'jojoeyred'];
  const routePaths = labels.map((label) => path.join(privateDir, `${label}.json`));
  labels.forEach((label, index) => writeRoute(routePaths[index], label, index + 1));
  fs.writeFileSync(poolPath, `${JSON.stringify({
    schemaVersion: 1,
    kind: 'external-gemini-route-pool',
    routes: labels.map((accountLabel, index) => ({
      accountLabel,
      priority: index + 1,
      configPath: routePaths[index],
    })),
  }, null, 2)}\n`, { mode: 0o600 });

  const planned = invoke(
    'init',
    '--config', configPath,
    '--gemini-pool', poolPath,
  );
  assert.equal(planned.status, 0);
  assert.equal(planned.json.planned, true);
  assert.equal(planned.json.apply, false);
  assert.equal(fs.existsSync(configPath), false);

  const initialized = invoke(
    'init',
    '--config', configPath,
    '--gemini-pool', poolPath,
    '--apply',
  );
  assert.equal(initialized.status, 0);
  assert.equal(initialized.json.initialized, true);
  assert.equal(initialized.json.routeCount, 3);
  assert.equal(initialized.json.targets.opus.model, 'claude-opus-4-6-thinking');
  assert.equal(initialized.json.selection.model, 'gemini-3.8-flash');

  const privateConfig = fs.readFileSync(configPath, 'utf8');
  assert.equal(privateConfig.includes('@'), false);
  assert.equal(/token|cookie|authorization|email|secret|credential|keychain/i.test(privateConfig), false);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
  } else {
    assert.equal(fs.statSync(configPath).isFile(), true);
  }

  const status = invoke('status', '--config', configPath);
  assert.equal(status.status, 0);
  assert.equal(status.json.launch.parallelAccounts, false);
  assert.equal(status.json.launch.processGroupCleanup, 'signal-process-group-on-terminal-close');
  assert.equal(status.json.routes.length, 3);
  assert.equal(status.json.launchableRouteCount, 3);

  const selectedOpus = invoke(
    'set-selection',
    '--config', configPath,
    '--model', 'claude-opus-4-6',
    '--effort', 'high',
    '--lock',
  );
  assert.equal(selectedOpus.status, 0, `${selectedOpus.stdout}\n${selectedOpus.stderr}`);
  assert.equal(selectedOpus.json.selection.model, 'claude-opus-4-6');
  assert.equal(selectedOpus.json.target.model, 'claude-opus-4-6-thinking');

  // Interactive session + Terminal-close cleanup are macOS-only contracts
  // (Terminal.app relaunch, SIGHUP process groups, osascript); the static
  // route launchability and selection management work on both platforms.
  if (!isWindows) {
    const opusSession = invoke(
      'session',
      '--config', configPath,
      '--model', 'opus',
      '--route', 'jojoeyred',
    );
    assert.equal(opusSession.status, 0, `${opusSession.stdout}\n${opusSession.stderr}`);
    const recorded = fs.readFileSync(logPath, 'utf8');
    assert.equal(recorded.includes('claude-opus-4-6-thinking'), true);
    assert.equal(recorded.includes('--effort'), true);
    assert.equal(recorded.includes('high'), true);
    assert.equal(recorded.includes('--disable-slash-commands'), true);
    assert.equal(recorded.includes('--prompt-interactive'), true);

    const logBeforeTransport = fs.readFileSync(logPath, 'utf8').length;
    const transportFailure = invokeWithEnv(
      { FAKE_MODE: 'transport' },
      'session',
      '--config', configPath,
      '--model', 'opus',
      '--route', 'jojoeyred',
    );
    assert.notEqual(transportFailure.status, 0);
    assert.equal(transportFailure.stdout.includes('静默调用不可用：transport-unavailable（transport）'), true);
    assert.equal(transportFailure.stdout.includes('未尝试交互授权'), true);
    const transportLog = fs.readFileSync(logPath, 'utf8').slice(logBeforeTransport);
    assert.equal(transportLog.includes('--prompt-interactive'), false);
    const sourceAfterTransport = JSON.parse(fs.readFileSync(routePaths[2], 'utf8'));
    assert.equal(sourceAfterTransport.state, 'ready');
    assert.equal(sourceAfterTransport.lastFailure.failureClass, 'transport');
    assert.equal(sourceAfterTransport.lastFailure.userActionRequired, false);

    await exerciseTerminalCloseCleanup([
      'session',
      '--config', configPath,
      '--model', 'opus',
      '--route', 'jojoeyred',
    ]);
  }

  const unsupported = invoke(
    'session',
    '--config', configPath,
    '--model', 'claude-opus-4-6-thinking',
    '--route', 'jojoeyred',
  );
  assert.notEqual(unsupported.status, 0);
  assert.equal(unsupported.json.reason, 'unsupported-model');

  const source = fs.readFileSync(launcher, 'utf8');
  assert.equal(source.includes('detached: true'), true);
  assert.equal(source.includes('process.kill(-child.pid'), true);
  assert.equal(source.includes('--disable-slash-commands'), true);
  assert.equal(source.includes('--dangerously-skip-permissions'), false);

  process.stdout.write('antigravity-model-instance-selftest: ok\n');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
