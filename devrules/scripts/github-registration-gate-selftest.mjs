#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  assessGitHubRepositoryRegistration,
  inspectGitHubRepositoryRegistration,
  inspectGitRepository,
} from './devrules-lib/git-repository.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

async function run(args, options = {}) {
  try {
    const result = await execFileAsync(process.execPath, [CLI, ...args], {
      cwd: SCRIPT_DIR,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { ok: true, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    if (options.allowFailure) {
      return { ok: false, stdout: String(error.stdout || ''), stderr: String(error.stderr || '') };
    }
    throw error;
  }
}

async function git(repo, ...args) {
  return execFileAsync('git', ['-C', repo, ...args], { maxBuffer: 8 * 1024 * 1024 });
}

async function snapshot(repo) {
  const paths = ['devrules/always-readme.md', 'devrules/manifest.json'];
  return Object.fromEntries(await Promise.all(paths.map(async (relPath) => [
    relPath,
    await fs.readFile(path.join(repo, relPath), 'utf8'),
  ])));
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-github-registration-gate-'));
const repo = path.join(root, 'local-only-adopted');
try {
  await fs.mkdir(path.join(repo, 'devrules'), { recursive: true });
  await git(repo, 'init', '-b', 'main');
  await git(repo, 'config', 'user.name', 'devrules selftest');
  await git(repo, 'config', 'user.email', 'devrules-selftest@example.invalid');
  await fs.writeFile(path.join(repo, 'devrules', 'always-readme.md'), '# local-only adopted fixture\n');
  await fs.writeFile(path.join(repo, 'devrules', 'manifest.json'), '{"schemaVersion":1,"projectId":"local-only"}\n');
  await git(repo, 'add', '-A');
  await git(repo, 'commit', '-m', 'initialize local-only adopted fixture');
  const before = await snapshot(repo);

  const audit = JSON.parse((await run(['audit', '--repo', repo, '--json'])).stdout);
  assert.equal(audit.githubRegistration.registered, false);
  assert.match(
    audit.issues.map((issue) => issue.message).join('; '),
    /adoption requires an existing registered GitHub repository/i,
  );

  const sync = await run(['repo', 'sync-template', '--repo', repo, '--apply', '--json'], { allowFailure: true });
  assert.equal(sync.ok, false);
  assert.match(sync.stderr, /requires an existing registered GitHub repository/);
  const refresh = await run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json'], { allowFailure: true });
  assert.equal(refresh.ok, false);
  assert.match(refresh.stderr, /requires an existing registered GitHub repository/);

  const batch = JSON.parse((await run(['batch', 'sync-template', '--root', root, '--apply', '--json'])).stdout);
  assert.equal(batch.processedCount, 0);
  assert.equal(batch.skippedCount, 1);
  assert.match(batch.results[0].reasons.join('; '), /GitHub registration gate failed/);
  assert.deepEqual(await snapshot(repo), before, 'registration failures must write zero managed bytes');
  await assert.rejects(fs.access(path.join(repo, 'AGENTS.md')));
  assert.equal((await git(repo, 'status', '--porcelain=v1')).stdout, '');

  await git(repo, 'remote', 'add', 'origin', 'https://github.com/devrules-selftest/adopted.git');
  await git(repo, 'switch', '-c', 'release/local-work');
  const registered = await inspectGitHubRepositoryRegistration(repo);
  assert.equal(registered.registered, true, 'repository registration must not require a work branch upstream');
  assert.equal(registered.github.nameWithOwner, 'devrules-selftest/adopted');
  assert.equal(registered.git.upstream, '');
  assert.equal(registered.git.branch, 'release/local-work');
  const refreshed = await run(['repo', 'refresh-entries', '--repo', repo, '--apply', '--json']);
  assert.equal(refreshed.ok, true, 'the local entry writer must accept a registered work branch');
  assert.equal((await git(repo, 'branch', '--show-current')).stdout.trim(), 'release/local-work');
  assert.equal((await inspectGitRepository(repo)).ready, false, 'remote publication remains blocked without an upstream');
  assert.equal(assessGitHubRepositoryRegistration(registered.git, { requireRemoteVerification: true }).writeEligible,
    false, 'a configured URL does not prove remote verification');

  await git(repo, 'remote', 'set-url', '--add', 'origin', 'https://github.com/devrules-selftest/other.git');
  assert.equal((await inspectGitHubRepositoryRegistration(repo)).registered, false,
    'multiple origin fetch URLs must still block local template writes');
  await git(repo, 'remote', 'remove', 'origin');
  await git(repo, 'remote', 'add', 'origin', 'https://example.invalid/adopted.git');
  assert.equal((await inspectGitHubRepositoryRegistration(repo)).registered, false,
    'a foreign origin must not satisfy the GitHub registration boundary');
  process.stdout.write('GitHub registration gate selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
