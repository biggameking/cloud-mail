// Remote tag and branch identity guards on temporary local bare repositories.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { executeFinalization, resumeFinalization } from './devrules-lib/finalization/executor.mjs';
import { inspectFinalizationGitState } from './devrules-lib/finalization/git-state.mjs';
import { planFinalization } from './devrules-lib/finalization/planner.mjs';
import { createFinalizationFixtureRepo as createRepo, finalizationFixtureManifest as manifest, fixtureGit as git } from './devrules-lib/finalization-selftest-fixtures.mjs';
import { execFileSync } from 'node:child_process';

export async function conflictingTagScenario(root) {
  const { repo, bare } = await createRepo(root, 'conflicting-tag');
  git(bare, 'config', 'user.name', 'Remote Tag Fixture');
  git(bare, 'config', 'user.email', 'remote-tag@example.invalid');
  git(bare, 'tag', '-a', 'v1.1.0', '-m', 'occupied release tag', 'refs/heads/main');
  await fs.writeFile(path.join(repo, 'a.txt'), 'conflicting tag feature\n');
  await fs.writeFile(path.join(repo, 'package.json'), `${JSON.stringify({ name: 'conflicting-tag', version: '1.1.0' }, null, 2)}\n`);
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'conflicting-tag-feature',
    paths: ['a.txt', 'package.json'],
  }], {
    taskId: 'conflicting-tag-finalization',
    release: { mode: 'auto', version: '1.1.0' },
  });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'blocked');
  assert.match(plan.blockers.join('\n'), /remote annotated tag v1\.1\.0 already exists/);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), state.head);
}

export async function lightweightTagResumeScenario(root) {
  const { repo, bare } = await createRepo(root, 'lightweight-tag-resume');
  await fs.writeFile(path.join(repo, 'a.txt'), 'lightweight tag feature\n');
  await fs.writeFile(path.join(repo, 'package.json'), `${JSON.stringify({ name: 'lightweight-tag-resume', version: '1.1.0' }, null, 2)}\n`);
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'lightweight-tag-feature',
    paths: ['a.txt', 'package.json'],
  }], {
    taskId: 'lightweight-tag-finalization',
    release: { mode: 'auto', version: '1.1.0' },
  });
  const { plan } = await planFinalization(repo, input);
  const committed = await executeFinalization(repo, input, {
    apply: true,
    expectedPlanDigest: plan.planDigest,
  });
  assert.equal(committed.status, 'committed');
  git(repo, 'tag', 'v1.1.0');
  await assert.rejects(
    () => resumeFinalization(repo, plan.transactionId, { apply: true, push: true }),
    /local annotated tag v1\.1\.0 already exists/,
  );
  assert.notEqual(git(bare, 'rev-parse', 'refs/heads/main'), git(repo, 'rev-parse', 'HEAD'));
}

export async function remoteBranchDriftScenario(root) {
  const { repo, bare } = await createRepo(root, 'remote-branch-drift');
  await fs.writeFile(path.join(repo, 'a.txt'), 'local checkpoint delta\n');
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'remote-drift-feature',
    paths: ['a.txt'],
  }], {
    taskId: 'remote-drift-finalization',
    release: { mode: 'checkpoint' },
  });
  const { plan } = await planFinalization(repo, input);
  const committed = await executeFinalization(repo, input, {
    apply: true,
    expectedPlanDigest: plan.planDigest,
  });
  assert.equal(committed.status, 'committed');
  const peer = path.join(root, 'remote-branch-drift-peer');
  execFileSync('git', ['clone', bare, peer], { stdio: 'ignore' });
  git(peer, 'config', 'user.name', 'Remote Drift Peer');
  git(peer, 'config', 'user.email', 'remote-drift@example.invalid');
  await fs.writeFile(path.join(peer, 'b.txt'), 'remote branch drift\n');
  git(peer, 'add', 'b.txt');
  git(peer, 'commit', '-m', 'feat(remote): advance during transaction');
  git(peer, 'push', 'origin', 'main');
  const remoteCommit = git(bare, 'rev-parse', 'refs/heads/main');
  await assert.rejects(
    () => resumeFinalization(repo, plan.transactionId, { apply: true, push: true }),
    /remote branch changed from planned commit/,
  );
  assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), remoteCommit);
}

export async function missingRemoteBranchScenario(root) {
  const { repo, bare } = await createRepo(root, 'missing-remote-branch');
  await fs.writeFile(path.join(repo, 'a.txt'), 'local checkpoint for deleted branch\n');
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'missing-remote-branch-feature',
    paths: ['a.txt'],
  }], {
    taskId: 'missing-remote-branch-finalization',
    release: { mode: 'checkpoint' },
  });
  const { plan } = await planFinalization(repo, input);
  await executeFinalization(repo, input, { apply: true, expectedPlanDigest: plan.planDigest });
  git(bare, 'update-ref', '-d', 'refs/heads/main');
  await assert.rejects(
    () => resumeFinalization(repo, plan.transactionId, { apply: true, push: true }),
    /remote branch main is missing/,
  );
  assert.throws(() => git(bare, 'rev-parse', '--verify', 'refs/heads/main'));
}
