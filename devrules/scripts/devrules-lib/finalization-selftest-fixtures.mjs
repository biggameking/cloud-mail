import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { runFinalizationCli } from './finalization-command.mjs';

export function fixtureGit(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export async function runFinalizationFixtureCli(argv) {
  let stdout = '';
  let stderr = '';
  const result = await runFinalizationCli([...argv, '--json'], {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  });
  return { ...result, stdout, stderr, payload: stdout ? JSON.parse(stdout) : null };
}

export async function createFinalizationFixtureRepo(root, name, { remote = true } = {}) {
  const repo = path.join(root, name);
  const bare = path.join(root, `${name}.git`);
  await fs.mkdir(repo, { recursive: true });
  fixtureGit(repo, 'init', '-b', 'main');
  fixtureGit(repo, 'config', 'user.name', 'Finalization Selftest');
  fixtureGit(repo, 'config', 'user.email', 'finalization@example.invalid');
  await fs.writeFile(path.join(repo, 'a.txt'), 'alpha\n');
  await fs.writeFile(path.join(repo, 'b.txt'), 'bravo\n');
  await fs.writeFile(path.join(repo, 'unrelated.txt'), 'keep\n');
  await fs.writeFile(path.join(repo, 'package.json'), `${JSON.stringify({ name, version: '1.0.0' }, null, 2)}\n`);
  fixtureGit(repo, 'add', '.');
  fixtureGit(repo, 'commit', '-m', 'chore: initialize fixture');
  fixtureGit(repo, 'tag', '-a', 'v1.0.0', '-m', 'v1.0.0');
  if (remote) {
    // Keep the bare repository's symbolic HEAD aligned with the fixture's
    // explicit branch so clones do not depend on the host's init.defaultBranch.
    execFileSync('git', ['init', '--bare', '-b', 'main', bare], { stdio: 'ignore' });
    fixtureGit(repo, 'remote', 'add', 'origin', bare);
    fixtureGit(repo, 'push', '--set-upstream', 'origin', 'main');
    fixtureGit(repo, 'push', 'origin', 'v1.0.0');
  }
  return { repo, bare };
}

function criterion(id, fingerprint) {
  return [{
    id,
    text: `Observable acceptance for ${id}`,
    evidence: [{
      command: `selftest ${id}`,
      status: 'pass',
      summary: 'fixture behavior observed',
      observedAt: '2026-08-24T00:00:00.000Z',
      workspaceFingerprint: fingerprint,
    }],
  }];
}

export function finalizationFixtureManifest(state, features, extra = {}) {
  return {
    schemaVersion: 1,
    taskId: extra.taskId || 'finalization-selftest',
    objective: 'Verify finalization behavior',
    atomicBatch: extra.atomicBatch ?? true,
    repository: {
      expectedBranch: state.branch,
      expectedHead: state.head,
      expectedUpstream: state.upstream,
    },
    excludedPaths: extra.excludedPaths || [],
    excludedHunks: extra.excludedHunks || [],
    release: extra.release || { mode: 'none' },
    features: features.map((feature, index) => ({
      id: feature.id,
      title: feature.title || feature.id,
      objective: feature.objective || `Deliver ${feature.id}`,
      impact: feature.impact || 'feature',
      commitMessage: feature.commitMessage || `feat(finalize): deliver ${feature.id}`,
      dependencies: feature.dependencies || [],
      releaseTrain: feature.releaseTrain || 'default',
      paths: feature.paths || [],
      hunks: feature.hunks || [],
      existingCommit: feature.existingCommit || undefined,
      acceptance: criterion(`acceptance-${index + 1}`, feature.fingerprint || state.fingerprint),
    })),
  };
}
