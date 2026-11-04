#!/usr/bin/env node
// Fault injection uses owned fixtures. Policy command strings are never run.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildGateGuard } from '../hooks/pi-gate-guard.mjs';
import { runClaudeCodeSafeguardHook } from '../hooks/claude-code-safeguard-hook.mjs';
import { runCursorSafeguardHook } from '../hooks/cursor-safeguard-hook.mjs';
import { stageGoalExtension, goalExtensionHarness } from './pi-goal-test-harness.mjs';
import { stageReviewExchangeExtension, reviewExchangeHarness } from './pi-review-exchange-test-harness.mjs';

const source = fileURLToPath(new URL('..', import.meta.url));
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-recovery-proof-'));
const failure = () => { throw new Error('owned checker storage failure'); };
try {
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  await fs.writeFile(path.join(repo, 'README.md'), 'fixture\n');
  const registry = JSON.parse(await fs.readFile(path.join(source, 'hooks/gate-registry.json'), 'utf8'));
  for (const guard of [buildGateGuard(registry, { repoRoot: repo }), buildGateGuard(null, { repoRoot: repo })]) {
    for (const command of ['node --version', 'git status --short', 'rg --files .github/workflows',
      'rg -n " .github/workflows " README.md', 'rg -n "rm -rf /" README.md']) {
      assert.notEqual(guard.evaluate('bash', { command }, { cwd: repo })?.mode, 'enforce', command);
    }
    for (const command of ['rm -rf /', 'touch .github/workflows/test.yml', 'cat .env.local',
      'rg --files .github/workflows > .github/workflows/test.yml', 'sh -c "touch .github/workflows/test.yml"']) {
      assert.equal(guard.evaluate('bash', { command }, { cwd: repo })?.mode, 'enforce', command);
    }
  }
  const recovery = buildGateGuard(null, { repoRoot: repo });
  assert.notEqual(recovery.evaluate('bash', { command: 'node scripts/global-devrules.mjs audit --surface codex --json' }, { cwd: repo })?.mode, 'enforce');
  assert.notEqual(recovery.evaluate('edit', { path: 'hooks/gate-registry.json' }, { cwd: repo })?.mode, 'enforce');
  const payload = { hook_event_name: 'PreToolUse', cwd: repo, tool_name: 'Read', tool_input: { file_path: 'README.md' } };
  assert.deepEqual(runClaudeCodeSafeguardHook(payload, { evaluatePre: failure }), {});
  assert.equal(runCursorSafeguardHook('before-shell', { command: 'node --version', cwd: repo }, { beforeShell: failure }).permission, 'allow');
  for (const command of ['rm -rf /', 'cat .env.local']) {
    assert.equal(runClaudeCodeSafeguardHook({ ...payload, tool_name: 'Bash', tool_input: { command } }, { evaluatePre: failure }).hookSpecificOutput.permissionDecision, 'deny');
    assert.equal(runCursorSafeguardHook('before-shell', { command, cwd: repo }, { beforeShell: failure }).permission, 'deny');
  }

  // Actual installed-shape entry processes, with the sibling registry damaged.
  const fixture = path.join(root, 'runtime');
  await fs.cp(path.join(source, 'hooks'), path.join(fixture, 'hooks'), { recursive: true });
  await fs.symlink(path.join(source, 'scripts'), path.join(fixture, 'scripts'), process.platform === 'win32' ? 'junction' : 'dir');
  await fs.writeFile(path.join(fixture, 'hooks/gate-registry.json'), '{');
  for (const [entry, args, hostPayload, allowed] of [
    ['codex-global-code-health-hook.mjs', [], payload, (v) => v.decision !== 'block'],
    ['claude-code-safeguard-hook.mjs', [], payload, (v) => v.hookSpecificOutput?.permissionDecision !== 'deny'],
    ['cursor-safeguard-hook.mjs', ['before-shell'], { cwd: repo, command: 'node --version' }, (v) => v.permission === 'allow'],
  ]) {
    const result = spawnSync(process.execPath, [path.join(fixture, 'hooks', entry), ...args], {
      cwd: repo, input: JSON.stringify(hostPayload), encoding: 'utf8', timeout: 15000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(allowed(JSON.parse(result.stdout)), true, entry);
  }

  const goalRoot = path.join(root, 'goal');
  await stageGoalExtension(goalRoot);
  const goalModule = await import(pathToFileURL(path.join(goalRoot, 'goal-extension.ts')).href);
  const h = goalExtensionHarness();
  goalModule.default(h.pi);
  await h.emit('session_start', { reason: 'new' });
  await h.tools.get('create_goal').execute('fixture-create', { objective: 'Repair parser and pass its check', acceptance_criteria: ['Check passes'] }, new AbortController().signal, () => {}, h.ctx);
  h.setActiveTools(h.getActiveTools().filter((name) => name !== 'update_goal'));
  await h.emit('agent_settled', {});
  assert.equal(h.getActiveTools().includes('update_goal'), true);
  assert.equal((await h.tools.get('get_goal').execute()).details.goal.status, 'active');
  await h.commands.get('goal').handler('pause', h.ctx);
  const sent = h.messages.length;
  await h.emit('agent_settled', {});
  assert.equal((await h.tools.get('get_goal').execute()).details.goal.status, 'paused');
  assert.equal(h.messages.length, sent, 'explicit user pause remains authoritative');

  const reviewRoot = path.join(root, 'review');
  await stageReviewExchangeExtension(reviewRoot);
  const reviewModule = await import(pathToFileURL(path.join(reviewRoot, 'pi-review-exchange-extension.ts')).href);
  const r = reviewExchangeHarness({ cwd: repo, editorResponses: ['# Fixture plan'] });
  const dataRoot = path.join(root, 'review-state');
  const controller = reviewModule.default(r.pi, { dataRoot });
  await r.commands.get('devrules-review').handler('create Fixture', r.ctx);
  const record = await controller.get(r.ctx);
  let damaged;
  async function damage(directory) {
    for (const item of await fs.readdir(directory, { withFileTypes: true })) {
      const target = path.join(directory, item.name);
      if (item.isDirectory()) await damage(target);
      else {
        const value = JSON.parse(await fs.readFile(target, 'utf8'));
        if (value.reviewId === record.reviewId) { await fs.writeFile(target, '{'); damaged = target; }
      }
    }
  }
  await damage(dataRoot);
  assert.ok(damaged);
  assert.equal((await r.emit('tool_call', { toolName: 'read', input: { path: 'README.md' } })).at(-1), undefined);
  assert.equal((await r.emit('tool_call', { toolName: 'write', input: { path: 'src.ts', content: 'x' } })).at(-1).block, true);
  console.log('hook recovery continuation selftest: PASS (kernel, 3 host processes, Goal visibility/user pause, damaged review)');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
