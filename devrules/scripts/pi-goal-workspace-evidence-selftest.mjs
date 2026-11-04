#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { createPiGoalWorkspaceEvidence } from './devrules-lib/pi-goal-workspace-evidence.mjs';

const execFileAsync = promisify(execFile);

async function run(command, args, options = {}) {
  try {
    const result = await execFileAsync(command, args, { cwd: options.cwd, encoding: 'utf8' });
    return { stdout: result.stdout, stderr: result.stderr, code: 0, killed: false };
  } catch (error) {
    return {
      stdout: error.stdout || '', stderr: error.stderr || '', code: error.code ?? 1,
      killed: Boolean(error.killed),
    };
  }
}

async function git(root, ...args) {
  const result = await run('git', ['-C', root, ...args]);
  assert.equal(result.code, 0, result.stderr);
  return result.stdout;
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-workspace-'));
  try {
    await git(root, 'init', '--quiet');
    await git(root, 'config', 'user.name', 'DevRules Test');
    await git(root, 'config', 'user.email', 'devrules-test@example.invalid');
    await fs.writeFile(path.join(root, 'tracked.txt'), 'base\n');
    await git(root, 'add', 'tracked.txt');
    await git(root, 'commit', '--quiet', '-m', 'baseline');

    const tracked = createPiGoalWorkspaceEvidence({ exec: run });
    await fs.writeFile(path.join(root, 'tracked.txt'), 'dirty-one\n');
    const initial = await tracked.prime(root);
    assert.equal(initial.mode, 'git');
    assert.equal(initial.restored, false);

    const restored = createPiGoalWorkspaceEvidence({ exec: run });
    const sameWorkspace = await restored.prime(root, initial.observation);
    assert.equal(sameWorkspace.restored, true);
    assert.equal(sameWorkspace.changed, false, 'the persisted anonymous observation restores an unchanged workspace');
    await fs.writeFile(path.join(root, 'tracked.txt'), 'dirty-two\n');
    assert.equal((await tracked.reconcile(root)).changed, true, 'content changes must be detected even when porcelain status remains M');

    const offline = createPiGoalWorkspaceEvidence({ exec: run });
    const offlineResult = await offline.prime(root, initial.observation);
    assert.equal(offlineResult.changed, true, 'content changed while Pi was closed must differ from the persisted observation');

    const committed = createPiGoalWorkspaceEvidence({ exec: run });
    const beforeCommit = await committed.prime(root);
    await git(root, 'add', 'tracked.txt');
    await git(root, 'commit', '--quiet', '-m', 'changed while goal active');
    assert.equal((await committed.reconcile(root)).changed, true, 'a clean worktree at a new HEAD must invalidate the prior fingerprint');
    const restoredAfterCommit = createPiGoalWorkspaceEvidence({ exec: run });
    assert.equal((await restoredAfterCommit.prime(root, beforeCommit.observation)).changed, true, 'an offline commit must differ from the persisted observation');

    const untracked = createPiGoalWorkspaceEvidence({ exec: run });
    await fs.writeFile(path.join(root, 'new-source.ts'), 'export const value = 1;\n');
    await untracked.prime(root);
    await fs.writeFile(path.join(root, 'new-source.ts'), 'export const value = 2;\n');
    assert.equal((await untracked.reconcile(root)).changed, true, 'content changes in an existing untracked file must be detected');

    const created = createPiGoalWorkspaceEvidence({ exec: run });
    await created.prime(root);
    await fs.writeFile(path.join(root, 'another-source.ts'), 'export const another = true;\n');
    assert.equal((await created.reconcile(root)).changed, true, 'new untracked files must be detected');

    const nested = path.join(root, 'nested');
    await fs.mkdir(nested);
    const fromSubdirectory = createPiGoalWorkspaceEvidence({ exec: run });
    await fromSubdirectory.prime(nested);
    await fs.writeFile(path.join(root, 'tracked.txt'), 'changed-outside-subdirectory\n');
    assert.equal((await fromSubdirectory.reconcile(nested)).changed, true, 'a subdirectory cwd must fingerprint from the Git top-level');

    let fail = false;
    const failing = createPiGoalWorkspaceEvidence({
      exec: async (...args) => fail ? { stdout: '', stderr: 'temporary failure', code: 1, killed: false } : run(...args),
    });
    await failing.prime(root);
    fail = true;
    await assert.rejects(() => failing.reconcile(root), /workspace evidence check unavailable/, 'a later Git probe failure must fail closed');

    const nonGitRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-nongit-'));
    try {
      const nonGit = createPiGoalWorkspaceEvidence({ exec: run });
      assert.equal((await nonGit.prime(nonGitRoot)).mode, 'non-git');
      const nonGitResult = await nonGit.reconcile(nonGitRoot);
      assert.equal(nonGitResult.changed, false);
      assert.equal(nonGitResult.mode, 'non-git');
    } finally {
      await fs.rm(nonGitRoot, { recursive: true, force: true });
    }

    const disabled = createPiGoalWorkspaceEvidence({ exec: run, detection: 'off' });
    assert.equal((await disabled.prime(root)).mode, 'disabled');
    assert.deepEqual(await disabled.reconcile(root), { changed: false, mode: 'disabled', observation: null });

    process.env.DEVRULES_GOAL_BASH_DETECTION = 'off';
    try {
      const legacyDisabled = createPiGoalWorkspaceEvidence({ exec: run });
      assert.equal((await legacyDisabled.prime(root)).mode, 'disabled', 'the legacy bash-detection escape hatch remains compatible');
    } finally {
      delete process.env.DEVRULES_GOAL_BASH_DETECTION;
    }

    // Scope: 'tracked' watches tracked files only (a perf escape hatch for messy
    // repos); 'all' (default) also watches untracked files.
    const scopeRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-scope-'));
    try {
      await git(scopeRoot, 'init', '--quiet');
      await git(scopeRoot, 'config', 'user.name', 'DevRules Test');
      await git(scopeRoot, 'config', 'user.email', 'devrules-test@example.invalid');
      await fs.writeFile(path.join(scopeRoot, 'tracked.txt'), 'base\n');
      await git(scopeRoot, 'add', 'tracked.txt');
      await git(scopeRoot, 'commit', '--quiet', '-m', 'scope baseline');

      const trackedOnly = createPiGoalWorkspaceEvidence({ exec: run, scope: 'tracked' });
      assert.equal(trackedOnly.getState().scope, 'tracked');
      await trackedOnly.prime(scopeRoot);
      await fs.writeFile(path.join(scopeRoot, 'untracked-new.ts'), 'export const x = 1;\n');
      assert.equal((await trackedOnly.reconcile(scopeRoot)).changed, false, 'tracked scope ignores new untracked files');
      await fs.writeFile(path.join(scopeRoot, 'tracked.txt'), 'tracked mutation\n');
      assert.equal((await trackedOnly.reconcile(scopeRoot)).changed, true, 'tracked scope still detects tracked-file mutations');

      const allScope = createPiGoalWorkspaceEvidence({ exec: run, scope: 'all' });
      await allScope.prime(scopeRoot);
      await fs.writeFile(path.join(scopeRoot, 'another-untracked.ts'), 'export const y = 2;\n');
      assert.equal((await allScope.reconcile(scopeRoot)).changed, true, 'all scope detects new untracked files');

      process.env.DEVRULES_GOAL_WORKSPACE_SCOPE = 'tracked';
      try {
        const envScoped = createPiGoalWorkspaceEvidence({ exec: run });
        assert.equal(envScoped.getState().scope, 'tracked', 'DEVRULES_GOAL_WORKSPACE_SCOPE=tracked is honored');
      } finally {
        delete process.env.DEVRULES_GOAL_WORKSPACE_SCOPE;
      }
    } finally {
      await fs.rm(scopeRoot, { recursive: true, force: true });
    }

    process.stdout.write('Pi Goal workspace evidence selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`Pi Goal workspace evidence selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
