#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cursorAgentGlobalOrientationContext } from '../hooks/cursor-agent-global-orientation.mjs';
import { cursorAgentCliAuditCheck, probeCursorAgentCli } from './devrules-lib/global-cursor-agent.mjs';
import { probeAgentBridgeAdapters } from './devrules-lib/agent-bridge-adapters.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hookPath = path.join(templateRoot, 'hooks', 'cursor-global-routing-hook.mjs');

function runHook(input, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [hookPath], {
      cwd: templateRoot,
      env: { ...process.env, ...env },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        try {
          resolve(JSON.parse(stdout));
        } catch (error) {
          reject(new Error(`hook stdout was not JSON: ${stdout.slice(0, 200)}`, { cause: error }));
        }
        return;
      }
      reject(new Error(`cursor-global-routing-hook exited ${code}: ${stderr}`));
    });
    child.stdin.end(JSON.stringify(input));
  });
}

const orientation = cursorAgentGlobalOrientationContext();
assert.match(orientation, /global-devrules\.mjs install --surface cursor/);
assert.match(orientation, /devrules routing query/);

const isolatedCwd = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-cursor-agent-hook-'));
try {
  const noRepoSession = await runHook({
    hook_event_name: 'sessionStart',
    session_id: 'cursor-agent-global',
    cwd: isolatedCwd,
    workspace_roots: [isolatedCwd],
  }, { HOME: os.homedir() });
  assert.match(noRepoSession.additional_context, /devrules global entry \(Cursor Agent\)/);

  const noRepoPrompt = await runHook({
    hook_event_name: 'beforeSubmitPrompt',
    conversation_id: 'cursor-agent-global',
    cwd: isolatedCwd,
  }, { HOME: os.homedir() });
  assert.deepEqual(noRepoPrompt, {});
} finally {
  await fs.rm(isolatedCwd, { recursive: true, force: true });
}

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-cursor-agent-bridge-'));
const probeBin = path.join(tempRoot, 'bin');
await fs.mkdir(probeBin, { recursive: true });
await fs.writeFile(path.join(probeBin, 'cursor-agent'), '#!/bin/sh\nexit 0\n', 'utf8');
await fs.chmod(path.join(probeBin, 'cursor-agent'), 0o700);
const bridge = await probeAgentBridgeAdapters({
  homeDir: path.join(tempRoot, 'home'),
  pathValue: probeBin,
  applicationsDir: path.join(tempRoot, 'Applications'),
});
const cursorAdapter = bridge.adapters.find(({ surface }) => surface === 'cursor');
assert.equal(cursorAdapter?.installed, true);
assert.equal(cursorAdapter?.evidence.commandAvailable, true);

const cliProbe = await probeCursorAgentCli({ pathValue: probeBin });
assert.equal(cliProbe.available, true);
assert.equal(cliProbe.command, 'cursor-agent');
assert.equal(cursorAgentCliAuditCheck({ available: false }, { required: true }).ok, false);
assert.equal(cursorAgentCliAuditCheck({ available: false }, { required: false }).ok, true);

process.stdout.write('cursor-agent integration selftest: PASS\n');
