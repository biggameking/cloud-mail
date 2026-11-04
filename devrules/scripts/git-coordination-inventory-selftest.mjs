#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  inspectGitCoordinationInventory,
  inspectGitRepository,
  tidyMergedLanes,
} from './devrules-lib/git-repository.mjs';

function git(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-git-coordination-'));
try {
  const remote = path.join(temporary, 'remote.git');
  const repo = path.join(temporary, 'repo');
  const linked = path.join(temporary, 'linked');
  execFileSync('git', ['init', '--bare', '-q', remote]);
  execFileSync('git', ['clone', '-q', remote, repo]);
  git(repo, ['config', 'user.name', 'DevRules Test']);
  git(repo, ['config', 'user.email', 'devrules-test@example.invalid']);
  await fs.writeFile(path.join(repo, 'tracked.txt'), 'baseline\n');
  git(repo, ['add', 'tracked.txt']);
  git(repo, ['commit', '-qm', 'baseline']);
  git(repo, ['branch', '-M', 'main']);
  git(repo, ['push', '-qu', 'origin', 'main']);

  const baseline = await inspectGitCoordinationInventory(repo);
  assert.equal(baseline.complete, true);
  assert.equal(baseline.worktrees.length, 1);
  assert.equal(baseline.worktrees[0].current, true);
  assert.equal(baseline.stashCount, 0);
  assert.equal(baseline.unpublishedBranchCount, 0);
  assert.match(baseline.inventoryDigest, /^sha256:[a-f0-9]{64}$/);

  const separatedWorktree = path.join(temporary, 'separated-worktree');
  const separatedGitDirectory = path.join(temporary, 'separated.git');
  execFileSync('git', ['init', '-q', '--separate-git-dir', separatedGitDirectory, separatedWorktree]);
  git(separatedWorktree, ['config', 'user.name', 'DevRules Test']);
  git(separatedWorktree, ['config', 'user.email', 'devrules-test@example.invalid']);
  await fs.writeFile(path.join(separatedWorktree, 'tracked.txt'), 'separated baseline\n');
  git(separatedWorktree, ['add', 'tracked.txt']);
  git(separatedWorktree, ['commit', '-qm', 'separated baseline']);
  const separated = await inspectGitCoordinationInventory(separatedWorktree);
  assert.equal(separated.complete, true, 'a separate Git directory must not be mistaken for a linked worktree path');
  assert.equal(separated.worktrees.length, 1);
  assert.equal(separated.worktrees[0].current, true);
  assert.equal(separated.worktrees[0].path, await fs.realpath(separatedWorktree));

  await fs.writeFile(path.join(repo, 'tracked.txt'), 'stashed\n');
  git(repo, ['stash', 'push', '-qm', 'retained-test-stash']);
  const withStash = await inspectGitRepository(repo, { fetch: true });
  assert.equal(withStash.ready, true, 'a visible preserved stash is advisory, not implicit deletion authority');
  assert.equal(withStash.coordinationInventory.stashCount, 1);
  assert.equal(withStash.advisories.length, 1);

  git(repo, ['switch', '-qc', 'local-only']);
  await fs.writeFile(path.join(repo, 'branch.txt'), 'local-only\n');
  git(repo, ['add', 'branch.txt']);
  git(repo, ['commit', '-qm', 'local-only']);
  git(repo, ['switch', '-q', 'main']);
  const unpublished = await inspectGitRepository(repo, { fetch: true });
  assert.equal(unpublished.state, 'blocked');
  assert.equal(unpublished.coordinationInventory.unpublishedBranchCount, 1);

  git(repo, ['branch', '-D', 'local-only']);
  git(repo, ['worktree', 'add', '-qb', 'linked-work', linked, 'main']);
  await fs.writeFile(path.join(linked, 'tracked.txt'), 'dirty-linked\n');
  const dirtyLinked = await inspectGitRepository(repo, { fetch: true });
  assert.equal(dirtyLinked.state, 'blocked');
  assert.equal(dirtyLinked.coordinationInventory.dirtyLinkedWorktreeCount, 1);
  assert.ok(dirtyLinked.actions.some((action) => action.includes('this preflight blocks handoff, not independent local work')));
  assert.ok(dirtyLinked.actions.some((action) => action.includes('repo publish-readiness')));

  const linkedGitDirectory = git(linked, ['rev-parse', '--absolute-git-dir']);
  await fs.writeFile(path.join(linkedGitDirectory, 'MERGE_HEAD'), `${git(repo, ['rev-parse', 'HEAD'])}\n`);
  const unfinished = await inspectGitCoordinationInventory(repo);
  assert.equal(unfinished.activeOperationCount, 1);
  const linkedRealPath = await fs.realpath(linked);
  assert.deepEqual(unfinished.worktrees.find((entry) => entry.path === linkedRealPath).operations, ['merge']);

  // The primary worktree must stay on the default branch; a branch belongs in a
  // linked worktree. Only the primary worktree on a branch is flagged.
  const primaryOnMain = await inspectGitRepository(repo);
  assert.equal(primaryOnMain.topology.primaryWorktree, true);
  assert.equal(primaryOnMain.topology.defaultBranch, 'main');
  assert.equal(primaryOnMain.advisories.some((advisory) => advisory.includes('primary worktree is on')), false);
  const linkedLane = await inspectGitRepository(linked);
  assert.equal(linkedLane.topology.primaryWorktree, false);
  assert.equal(linkedLane.advisories.some((advisory) => advisory.includes('primary worktree is on')), false);
  const drifted = path.join(temporary, 'drifted');
  execFileSync('git', ['clone', '-q', remote, drifted]);
  git(drifted, ['switch', '-qc', 'codex/feature']);
  const driftedPrimary = await inspectGitRepository(drifted);
  assert.equal(driftedPrimary.topology.onDefaultBranch, false);
  assert.ok(driftedPrimary.advisories.some((advisory) => advisory.includes('primary worktree is on codex/feature, not the default branch main')));
  assert.equal(driftedPrimary.reasons.some((reason) => reason.includes('primary worktree')), false, 'the topology signal is advisory, never a readiness blocker');
  // Lanes are listed with their merged state; an unmerged lane is data, not a nag.
  await fs.writeFile(path.join(drifted, 'lane.txt'), 'lane work\n');
  git(drifted, ['add', 'lane.txt']);
  git(drifted, ['commit', '-qm', 'lane work']);
  const unmerged = await inspectGitRepository(drifted);
  const lane = unmerged.topology.lanes.find((entry) => entry.branch === 'codex/feature');
  assert.equal(lane.commitsNotInDefault, 1);
  assert.equal(lane.merged, false);
  assert.equal(lane.inPrimaryWorktree, true);
  assert.equal(unmerged.reasons.some((reason) => reason.includes('lane')), false);
  assert.equal(primaryOnMain.topology.lanes.some((entry) => entry.branch === 'main'), false, 'the default branch is never a lane');

  // Commit/push closeout removes merged, clean, idle lanes and keeps the rest.
  const tidyRepo = path.join(temporary, 'tidy');
  execFileSync('git', ['clone', '-q', remote, tidyRepo]);
  git(tidyRepo, ['config', 'user.name', 'DevRules Test']);
  git(tidyRepo, ['config', 'user.email', 'devrules-test@example.invalid']);
  const lanePath = (name) => path.join(temporary, `lane-${name}`);
  const activityOptions = { env: { DEVRULES_PROJECT_ACTIVITY_DIR: path.join(temporary, 'activity') } };
  const makeIdle = async (worktree) => {
    const gitDirectory = git(worktree, ['rev-parse', '--absolute-git-dir']);
    const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    for (const name of ['index', path.join('logs', 'HEAD')]) {
      await fs.utimes(path.join(gitDirectory, name), old, old).catch(() => {});
    }
  };
  for (const name of ['done', 'fresh', 'dirty', 'open']) git(tidyRepo, ['worktree', 'add', '-qb', `lane/${name}`, lanePath(name), 'origin/main']);
  git(tidyRepo, ['branch', 'lane/unchecked', 'origin/main']);
  await fs.writeFile(path.join(lanePath('open'), 'open.txt'), 'unmerged\n');
  git(lanePath('open'), ['add', 'open.txt']);
  git(lanePath('open'), ['commit', '-qm', 'unmerged lane work']);
  await fs.writeFile(path.join(lanePath('dirty'), 'scratch.txt'), 'uncommitted\n');
  for (const name of ['done', 'dirty', 'open']) await makeIdle(lanePath(name));
  const plan = await tidyMergedLanes(tidyRepo, { activityOptions });
  assert.deepEqual(plan.pending.sort(), ['lane/done', 'lane/unchecked']);
  const keptReason = (branch) => plan.kept.find((entry) => entry.branch === branch)?.reason || '';
  assert.match(keptReason('lane/fresh'), /used within the last 24 hours/, 'a new lane without commits is still in use');
  assert.match(keptReason('lane/dirty'), /uncommitted or untracked work/);
  assert.match(keptReason('lane/open'), /1 commit\(s\) not in main/);
  assert.ok((await inspectGitRepository(tidyRepo)).advisories.some((advisory) => advisory.includes('already merged into main')));
  const applied = await tidyMergedLanes(tidyRepo, { apply: true, activityOptions });
  assert.deepEqual(applied.removed.sort(), ['lane/done', 'lane/unchecked']);
  await assert.rejects(fs.access(lanePath('done')), 'the merged idle lane folder is removed');
  for (const name of ['fresh', 'dirty', 'open']) await fs.access(lanePath(name));
  assert.equal(git(tidyRepo, ['branch', '--list', 'lane/done']), '');
  assert.equal(git(tidyRepo, ['branch', '--list', 'lane/open']).includes('lane/open'), true);
  assert.equal(await fs.readFile(path.join(lanePath('dirty'), 'scratch.txt'), 'utf8'), 'uncommitted\n');

  process.stdout.write('git coordination inventory selftest: PASS\n');
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
