#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadCursorGateGuard, runCursorSafeguardHook } from '../hooks/cursor-safeguard-hook.mjs';
import {
  CURSOR_SAFEGUARD_EVENTS,
  applyCursorSafeguardActions,
  auditCursorSafeguard,
  commandFor,
  exactCursorSafeguardHook,
  planCursorSafeguard,
  projectCursorSafeguardHooks,
} from './devrules-lib/global-cursor-safeguard.mjs';
import { runGlobalDevrulesWrapper } from './global-devrules.mjs';

const HOOK_FILE = fileURLToPath(new URL('../hooks/cursor-safeguard-hook.mjs', import.meta.url));

function spawnHookRaw(argvEntry, raw) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [argvEntry, 'before-read'], {
      cwd: path.dirname(HOOK_FILE),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(raw);
  });
}

function spawnHook(argvEntry, payload) {
  return spawnHookRaw(argvEntry, `${JSON.stringify(payload)}\n`);
}

function spawnHookOpenStdin(argvEntry, payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [argvEntry, 'before-read'], {
      cwd: path.dirname(HOOK_FILE),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('hook did not exit while stdin stayed open'));
    }, 2000);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.write(`${JSON.stringify(payload)}\n`);
  });
}

async function main() {
  const hookFailure = runCursorSafeguardHook('before-read', {}, {
    beforeRead() { throw new Error('synthetic sensitive detail'); },
  });
  assert.equal(hookFailure.permission, 'deny');
  assert.equal(JSON.stringify(hookFailure).includes('synthetic sensitive detail'), false);
  assert.equal(runCursorSafeguardHook('unknown', {}).permission, 'deny');

  const ordinaryReadFailure = runCursorSafeguardHook('before-read', {
    file_path: 'src/components/Canvas/AgentPanel.tsx',
  }, {
    beforeRead() { throw new Error('synthetic sensitive detail'); },
  });
  assert.equal(ordinaryReadFailure.permission, 'allow');

  const secretReadFailure = runCursorSafeguardHook('before-read', {
    file_path: '.env.local',
  }, {
    beforeRead() { throw new Error('synthetic sensitive detail'); },
  });
  assert.equal(secretReadFailure.permission, 'deny');

  // The hook loads the sibling compiled gate registry for shell commands.
  // Fixture strings are never executed.
  const eraseDisk = runCursorSafeguardHook('before-shell', {
    command: 'diskutil eraseDisk APFS Fixture /dev/disk99', cwd: os.tmpdir(),
  });
  assert.equal(eraseDisk.permission, 'deny');
  assert.match(eraseDisk.agent_message, /safety-bottom-line/);
  assert.equal(runCursorSafeguardHook('before-shell', { command: 'git status --short', cwd: os.tmpdir() }).permission, 'allow');
  assert.equal(loadCursorGateGuard(os.tmpdir(), new URL('file:///nonexistent-devrules/gate-registry.json')).guard.degraded, true);
  assert.equal(runCursorSafeguardHook('before-shell', { command: 'node --version' }, { beforeShell() { throw new Error('fixture'); } }).permission, 'allow');
  assert.equal(runCursorSafeguardHook('before-shell', { command: 'rm -rf /' }, { beforeShell() { throw new Error('fixture'); } }).permission, 'deny');

  const existing = {
    version: 1,
    hooks: {
      beforeShellExecution: [{ command: 'echo human', timeout: 5 }],
      sessionStart: [{ command: 'node hooks/devrules-cursor-hook.mjs', timeout: 30 }],
    },
  };
  const cursorHome = path.join(os.tmpdir(), 'cursor-home-projection');
  const projected = projectCursorSafeguardHooks(existing, cursorHome);
  assert(projected.hooks.beforeShellExecution.some((entry) => entry.command === 'echo human'));
  for (const [event, meta] of Object.entries(CURSOR_SAFEGUARD_EVENTS)) {
    assert.equal(exactCursorSafeguardHook(projected, event, meta, cursorHome), true);
    assert.equal(commandFor(cursorHome, meta).includes(path.join(cursorHome, 'hooks')), true);
    assert.equal(commandFor(cursorHome, meta).startsWith('node hooks/'), false);
  }
  assert.deepEqual(projectCursorSafeguardHooks(projected, cursorHome), projected);

  const relativeSpawn = await spawnHook(path.basename(HOOK_FILE), {});
  assert.equal(relativeSpawn.code, 0, relativeSpawn.stderr);
  assert.equal(JSON.parse(relativeSpawn.stdout).permission, 'allow');

  const truncatedOrdinary = await spawnHookRaw(
    path.basename(HOOK_FILE),
    '{"file_path":"src/components/Canvas/AgentPanel.tsx","content":"Authorization: Bearer ',
  );
  assert.equal(truncatedOrdinary.code, 0, truncatedOrdinary.stderr);
  assert.equal(JSON.parse(truncatedOrdinary.stdout).permission, 'allow');

  const truncatedSecret = await spawnHookRaw(
    path.basename(HOOK_FILE),
    '{"file_path":".env.local","content":"EXAMPLE_TOKEN=synthetic',
  );
  assert.equal(truncatedSecret.code, 0, truncatedSecret.stderr);
  assert.equal(JSON.parse(truncatedSecret.stdout).permission, 'deny');

  const openStdinSpawn = await spawnHookOpenStdin(path.basename(HOOK_FILE), {});
  assert.equal(openStdinSpawn.code, 0, openStdinSpawn.stderr);
  assert.equal(JSON.parse(openStdinSpawn.stdout).permission, 'allow');

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cursor-safeguard-integration-'));
  const templateRoot = path.join(root, 'template');
  const nestedCursorHome = path.join(root, 'cursor');
  try {
    await fs.mkdir(path.join(templateRoot, 'hooks'), { recursive: true });
    await fs.mkdir(nestedCursorHome, { recursive: true });
    await fs.writeFile(path.join(templateRoot, 'hooks', 'cursor-safeguard-hook.mjs'), 'export {};\n', 'utf8');
    await fs.writeFile(path.join(nestedCursorHome, 'hooks.json'), `${JSON.stringify(existing, null, 2)}\n`, 'utf8');
    const actions = [];
    await planCursorSafeguard(templateRoot, nestedCursorHome, actions);
    assert.equal(actions.length, 2);
    await applyCursorSafeguardActions(actions);
    assert((await auditCursorSafeguard(templateRoot, nestedCursorHome)).every((check) => check.ok));
    const repeated = [];
    await planCursorSafeguard(templateRoot, nestedCursorHome, repeated);
    assert.deepEqual(repeated, []);

    let stdout = '';
    const wrapper = await runGlobalDevrulesWrapper([
      'audit', '--surface', 'cursor', '--cursor-home', nestedCursorHome, '--json',
    ], { stdout(value) { stdout += value; }, stderr() {} }, {
      templateRoot,
      spawnSyncImpl(_command, args, options) {
        assert(args.includes('--json'));
        assert.equal(options.stdio[0], 'inherit');
        return { status: 0, stdout: `${JSON.stringify({ command: 'audit', status: 'pass', checks: [] })}\n`, stderr: '' };
      },
    });
    assert.equal(wrapper.exitCode, 0);
    assert.equal(JSON.parse(stdout).status, 'pass');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
  console.log('Cursor Safeguard integration selftest passed');
}

main();
