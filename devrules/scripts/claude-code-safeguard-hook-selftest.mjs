#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  loadClaudeCodeSafeguardRuntime,
  runClaudeCodeSafeguardHook,
} from '../hooks/claude-code-safeguard-hook.mjs';

const HOOKS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks');

function pre(tool_name, tool_input, cwd = '/tmp') {
  return { hook_event_name: 'PreToolUse', cwd, tool_name, tool_input };
}

function runHookProcess(entry, payload, cwd) {
  const output = execFileSync(process.execPath, [entry], {
    cwd, input: `${JSON.stringify(payload)}\n`, encoding: 'utf8',
  });
  return JSON.parse(output);
}

async function main() {
  const runtime = await loadClaudeCodeSafeguardRuntime();

  const injectedDeny = runClaudeCodeSafeguardHook({ hook_event_name: 'PreToolUse', cwd: '/tmp' }, {
    evaluatePre() { return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'blocked' } }; },
  });
  assert.equal(injectedDeny.hookSpecificOutput.permissionDecision, 'deny');

  const preFailure = runClaudeCodeSafeguardHook({ hook_event_name: 'PreToolUse', cwd: '/tmp' }, {
    evaluatePre() { throw new Error('synthetic'); },
  });
  assert.equal(preFailure.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(preFailure.hookSpecificOutput.permissionDecisionReason, /this action/);

  const synthetic = 'synthetic-credential-material';
  const postFailure = runClaudeCodeSafeguardHook({
    hook_event_name: 'PostToolUse', cwd: '/tmp',
    tool_response: { stdout: synthetic, stderr: synthetic, interrupted: false, isImage: false },
  }, {
    runtime,
    evaluatePost() { throw new Error('synthetic'); },
  });
  assert.equal(postFailure.hookSpecificOutput.updatedToolOutput.stdout.includes(synthetic), false);
  assert.equal(postFailure.hookSpecificOutput.updatedToolOutput.stderr, '');
  assert.equal(JSON.stringify(postFailure).includes(synthetic), false);

  const other = runClaudeCodeSafeguardHook({ hook_event_name: 'SessionStart' });
  assert.deepEqual(other, {});

  // Without a loadable runtime the hook must deny PreToolUse and must not claim
  // that an uninspected PostToolUse result was quarantined.
  assert.deepEqual(runClaudeCodeSafeguardHook(pre('Bash', { command: 'git status --short' })), {});
  assert.deepEqual(runClaudeCodeSafeguardHook(pre('Read', { file_path: 'README.md' }), { evaluatePre() { throw new Error('fixture'); } }), {});
  assert.equal(runClaudeCodeSafeguardHook(pre('Bash', { command: 'rm -rf /' })).hookSpecificOutput.permissionDecision, 'deny');
  const uninspected = runClaudeCodeSafeguardHook({
    hook_event_name: 'PostToolUse', cwd: '/tmp', tool_name: 'Bash', tool_input: { command: 'true' },
    tool_response: { stdout: 'ok', stderr: '', interrupted: false, isImage: false },
  });
  assert.equal(uninspected.hookSpecificOutput.updatedToolOutput, undefined);
  assert.match(uninspected.hookSpecificOutput.additionalContext, /not inspected/);

  // Compiled enforce gates from hooks/gate-registry.json. Fixture strings are
  // never executed; only the hook decision is observed.
  for (const command of [
    'rm -rf /',
    'rm -rf "$HOME"',
    'rm -rf /Users/example',
    'diskutil eraseDisk APFS Fixture /dev/disk99',
    'csrutil disable',
  ]) {
    const decision = runClaudeCodeSafeguardHook(pre('Bash', { command }), { runtime });
    assert.equal(decision.hookSpecificOutput?.permissionDecision, 'deny', command);
    assert.match(decision.hookSpecificOutput.permissionDecisionReason, /safety-bottom-line/, command);
  }
  const workflowWrite = runClaudeCodeSafeguardHook(
    pre('Write', { file_path: '/fixture/repo/.github/workflows/ci.yml', content: 'name: ci\n' }), { runtime },
  );
  assert.equal(workflowWrite.hookSpecificOutput?.permissionDecision, 'deny');
  assert.match(workflowWrite.hookSpecificOutput.permissionDecisionReason, /hosted-automation-policy/);
  for (const [tool, input] of [
    ['Bash', { command: 'git status --short' }],
    ['Bash', { command: 'rm -rf /Users/example/generated-cache' }],
    ['Write', { file_path: '/fixture/repo/src/app.js', content: 'export {};\n' }],
    ['Edit', { file_path: '/fixture/repo/README.md', old_string: 'a', new_string: 'b' }],
  ]) {
    assert.deepEqual(runClaudeCodeSafeguardHook(pre(tool, input), { runtime }), {}, `${tool}: ${JSON.stringify(input)}`);
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-safeguard-hook-'));
  try {
    const aliasHooks = path.join(root, 'alias-hooks');
    fs.symlinkSync(HOOKS_DIR, aliasHooks, process.platform === 'win32' ? 'junction' : 'dir');
    const aliasEntry = path.join(aliasHooks, 'claude-code-safeguard-hook.mjs');
    assert.deepEqual(runHookProcess(aliasEntry, {}, root), {}, 'Claude hook must execute through a directory alias');

    const eraseDisk = pre('Bash', { command: 'diskutil eraseDisk APFS Fixture /dev/disk99' }, root);
    const processDeny = runHookProcess(aliasEntry, eraseDisk, root);
    assert.equal(processDeny.hookSpecificOutput?.permissionDecision, 'deny', 'installed-shape hook enforces compiled gates');
    assert.deepEqual(runHookProcess(aliasEntry, pre('Bash', { command: 'git status --short' }, root), root), {});

    // WorkBuddy installs the same source under its own entry name.
    const workbuddyHooks = path.join(root, 'workbuddy-hooks');
    fs.mkdirSync(workbuddyHooks);
    const workbuddyEntry = path.join(workbuddyHooks, 'devrules-workbuddy-safeguard-hook.mjs');
    fs.symlinkSync(path.join(HOOKS_DIR, 'claude-code-safeguard-hook.mjs'), workbuddyEntry);
    assert.equal(runHookProcess(workbuddyEntry, eraseDisk, root).hookSpecificOutput?.permissionDecision, 'deny');

    // A partially installed hook (entry file without its dependencies) must
    // fail closed instead of crashing before it can deny.
    const brokenHooks = path.join(root, 'broken-hooks');
    fs.mkdirSync(brokenHooks);
    const brokenEntry = path.join(brokenHooks, 'claude-code-safeguard-hook.mjs');
    fs.copyFileSync(path.join(HOOKS_DIR, 'claude-code-safeguard-hook.mjs'), brokenEntry);
    assert.deepEqual(runHookProcess(brokenEntry, pre('Bash', { command: 'git status --short' }, root), root), {}, 'partial installation retains bounded metadata diagnosis');
    const brokenDeny = runHookProcess(brokenEntry, pre('Bash', { command: 'rm -rf /' }, root), root);
    assert.equal(brokenDeny.hookSpecificOutput?.permissionDecision, 'deny');
    assert.match(brokenDeny.hookSpecificOutput.permissionDecisionReason, /failed closed/i);
    await assert.rejects(loadClaudeCodeSafeguardRuntime(new URL(`file://${brokenEntry}`).href));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  console.log('Claude Code Safeguard hook selftest passed');
}

await main();
