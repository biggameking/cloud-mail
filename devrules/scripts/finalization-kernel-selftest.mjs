#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseFinalizationArgs } from './devrules-lib/finalization-command.mjs';
import { executeFinalization, resumeFinalization } from './devrules-lib/finalization/executor.mjs';
import { inspectFinalizationGitState } from './devrules-lib/finalization/git-state.mjs';
import { planFinalization } from './devrules-lib/finalization/planner.mjs';
import { readFinalizationRecord, withFinalizationLock } from './devrules-lib/finalization/store.mjs';
import {
  createFinalizationFixtureRepo as createRepo,
  finalizationFixtureManifest as manifest,
  fixtureGit as git,
  runFinalizationFixtureCli as cli,
} from './devrules-lib/finalization-selftest-fixtures.mjs';

import {
  publicationScenario,
  showcaseReleaseGateScenario,
  parallelDevrulesCheckpointScenario,
  finalParallelDevrulesReleaseScenario,
  devrulesAdapterPrivacyScenario,
} from './finalization-publication-tests.mjs';
import {
  conflictingTagScenario,
  lightweightTagResumeScenario,
  remoteBranchDriftScenario,
  missingRemoteBranchScenario,
} from './finalization-remote-guard-tests.mjs';

async function twoFeatureCommitScenario(root) {
  const { repo } = await createRepo(root, 'two-feature');
  await fs.writeFile(path.join(repo, 'a.txt'), 'alpha feature\n');
  await fs.writeFile(path.join(repo, 'b.txt'), 'bravo feature\n');
  await fs.writeFile(path.join(repo, 'unrelated.txt'), 'user draft\n');
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [
    { id: 'feature-alpha', paths: ['a.txt'], commitMessage: 'feat(alpha): finish alpha' },
    { id: 'feature-bravo', paths: ['b.txt'], dependencies: ['feature-alpha'], commitMessage: 'feat(bravo): finish bravo' },
  ], { excludedPaths: ['unrelated.txt'] });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  assert.deepEqual(plan.featureOrder, ['feature-alpha', 'feature-bravo']);
  assert.equal(plan.release.groups.length, 1);
  const manifestPath = path.join(root, 'two-feature-manifest.json');
  await fs.writeFile(manifestPath, `${JSON.stringify(input, null, 2)}\n`);
  const cliPlan = await cli(['plan', '--repo', repo, '--input', manifestPath]);
  assert.equal(cliPlan.exitCode, 0, cliPlan.stderr);
  assert.equal(cliPlan.payload.planDigest, plan.planDigest);
  const cliAudit = await cli(['audit', '--repo', repo, '--input', manifestPath]);
  assert.equal(cliAudit.exitCode, 0, cliAudit.stderr);
  assert.equal(cliAudit.payload.command, 'finalize audit');
  const cliDryRun = await cli([
    'apply', '--repo', repo, '--input', manifestPath, '--expected-plan-digest', plan.planDigest,
  ]);
  assert.equal(cliDryRun.exitCode, 0, cliDryRun.stderr);
  assert.equal(cliDryRun.payload.applied, false);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), state.head, 'read-only finalization commands must not commit');
  const result = await executeFinalization(repo, input, { apply: true, expectedPlanDigest: plan.planDigest });
  assert.equal(result.status, 'complete');
  assert.equal(result.publication.branch.status, 'not-applicable');
  assert.equal(result.publication.tag.status, 'not-applicable');
  assert.equal(result.publication.adapter.status, 'not-applicable');
  assert.match(git(repo, 'log', '-1', '--format=%s'), /^feat\(bravo\):/);
  assert.match(git(repo, 'log', '-2', '--format=%s'), /feat\(alpha\): finish alpha/);
  assert.equal(git(repo, 'status', '--short'), 'M unrelated.txt');
  assert.deepEqual(git(repo, 'show', '--format=', '--name-only', 'HEAD').split('\n').filter(Boolean), ['b.txt']);
  const cliStatus = await cli(['status', '--repo', repo, '--transaction', plan.transactionId]);
  assert.equal(cliStatus.exitCode, 0, cliStatus.stderr);
  assert.equal(cliStatus.payload.status, 'complete');
  const resumedComplete = await resumeFinalization(repo, plan.transactionId, { apply: true });
  assert.equal(resumedComplete.transactionId, result.transactionId);
  assert.equal(resumedComplete.currentHead, result.currentHead);
}

async function hunkScenario(root) {
  const { repo } = await createRepo(root, 'hunks');
  const original = Array.from({ length: 24 }, (_, index) => `line-${index + 1}`);
  await fs.writeFile(path.join(repo, 'shared.txt'), `${original.join('\n')}\n`);
  git(repo, 'add', 'shared.txt');
  git(repo, 'commit', '-m', 'chore: add shared fixture');
  git(repo, 'push');
  const changed = [...original];
  changed[1] = 'line-2 alpha';
  changed[21] = 'line-22 bravo';
  await fs.writeFile(path.join(repo, 'shared.txt'), `${changed.join('\n')}\n`);
  const state = await inspectFinalizationGitState(repo);
  const file = state.files.find(({ path: filePath }) => filePath === 'shared.txt');
  assert.equal(file.hunks.length, 2);
  const input = manifest(state, [
    { id: 'hunk-alpha', hunks: [file.hunks[0].id], commitMessage: 'feat(shared): finish first hunk' },
    { id: 'hunk-bravo', hunks: [file.hunks[1].id], dependencies: ['hunk-alpha'], commitMessage: 'feat(shared): finish second hunk' },
  ], { taskId: 'hunk-finalization' });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  const result = await executeFinalization(repo, input, { apply: true, expectedPlanDigest: plan.planDigest });
  assert.equal(result.status, 'complete');
  assert.equal(git(repo, 'status', '--short'), '');
  assert.match(git(repo, 'show', 'HEAD~1', '--format=', '--'), /line-2 alpha/);
  assert.doesNotMatch(git(repo, 'show', 'HEAD~1', '--format=', '--'), /line-22 bravo/);
}

async function lineShiftingHunkScenario(root) {
  const { repo } = await createRepo(root, 'line-shifting-hunks');
  const original = Array.from({ length: 30 }, (_, index) => `line-${index + 1}`);
  await fs.writeFile(path.join(repo, 'shared.txt'), `${original.join('\n')}\n`);
  git(repo, 'add', 'shared.txt');
  git(repo, 'commit', '-m', 'chore: add line-shift fixture');
  git(repo, 'push');
  const changed = [...original];
  changed.splice(2, 0, 'inserted-alpha-1', 'inserted-alpha-2');
  changed[23] = 'line-22 bravo';
  await fs.writeFile(path.join(repo, 'shared.txt'), `${changed.join('\n')}\n`);
  const state = await inspectFinalizationGitState(repo);
  const file = state.files.find(({ path: filePath }) => filePath === 'shared.txt');
  assert.equal(file.hunks.length, 2);
  const input = manifest(state, [
    { id: 'shift-alpha', hunks: [file.hunks[0].id], commitMessage: 'feat(shared): insert earlier lines' },
    { id: 'shift-bravo', hunks: [file.hunks[1].id], dependencies: ['shift-alpha'], commitMessage: 'feat(shared): update later line' },
  ], { taskId: 'line-shifting-hunk-finalization' });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  const result = await executeFinalization(repo, input, { apply: true, expectedPlanDigest: plan.planDigest });
  assert.equal(result.status, 'complete');
  assert.equal(git(repo, 'status', '--short'), '');
}

async function resumeScenario(root) {
  const { repo } = await createRepo(root, 'resume');
  await fs.writeFile(path.join(repo, 'a.txt'), 'alpha resume\n');
  await fs.writeFile(path.join(repo, 'b.txt'), 'bravo resume\n');
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [
    { id: 'resume-alpha', paths: ['a.txt'], commitMessage: 'feat(resume): first step' },
    { id: 'resume-bravo', paths: ['b.txt'], dependencies: ['resume-alpha'], commitMessage: 'feat(resume): second step' },
  ], { taskId: 'resume-finalization' });
  const { plan } = await planFinalization(repo, input);
  let injected = false;
  await assert.rejects(() => executeFinalization(repo, input, {
    apply: true,
    expectedPlanDigest: plan.planDigest,
  }, {
    afterFeatureCommit: ({ featureId }) => {
      if (featureId === 'resume-alpha' && !injected) {
        injected = true;
        throw new Error('injected interruption');
      }
    },
  }), /injected interruption/);
  const interrupted = await readFinalizationRecord(repo, plan.transactionId);
  assert.equal(interrupted.status, 'interrupted');
  assert.equal(interrupted.features['resume-alpha'].status, 'committed');
  await fs.writeFile(path.join(repo, 'unrelated.txt'), 'unplanned transaction drift\n');
  await assert.rejects(
    () => resumeFinalization(repo, plan.transactionId, { apply: true }),
    /transaction has unplanned delta/,
  );
  await fs.writeFile(path.join(repo, 'unrelated.txt'), 'keep\n');
  const resumed = await resumeFinalization(repo, plan.transactionId, { apply: true });
  assert.equal(resumed.status, 'complete');
  assert.equal(git(repo, 'log', '--format=%s').split('\n').filter((line) => line === 'feat(resume): first step').length, 1);
}

async function transactionHeadDriftScenario(root) {
  const { repo } = await createRepo(root, 'transaction-head-drift');
  await fs.writeFile(path.join(repo, 'a.txt'), 'first transaction feature\n');
  await fs.writeFile(path.join(repo, 'b.txt'), 'second transaction feature\n');
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [
    { id: 'head-first', paths: ['a.txt'], commitMessage: 'feat(head): first transaction feature' },
    { id: 'head-second', paths: ['b.txt'], commitMessage: 'feat(head): second transaction feature' },
  ], { taskId: 'transaction-head-drift-finalization' });
  const { plan } = await planFinalization(repo, input);
  await assert.rejects(() => executeFinalization(repo, input, {
    apply: true,
    expectedPlanDigest: plan.planDigest,
  }, {
    afterFeatureCommit: () => { throw new Error('stop after first transaction commit'); },
  }), /stop after first transaction commit/);
  await fs.writeFile(path.join(repo, 'extra.txt'), 'unrelated committed history\n');
  git(repo, 'add', 'extra.txt');
  git(repo, 'commit', '-m', 'chore: unrelated history');
  await assert.rejects(
    () => resumeFinalization(repo, plan.transactionId, { apply: true }),
    /transaction HEAD changed/,
  );
}

async function failedCommitRecoveryScenario(root) {
  const { repo } = await createRepo(root, 'failed-commit');
  await fs.writeFile(path.join(repo, 'a.txt'), 'commit hook recovery\n');
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'hook-recovery',
    paths: ['a.txt'],
    commitMessage: 'fix(finalize): recover failed commit staging',
    impact: 'fix',
  }], { taskId: 'hook-recovery-finalization' });
  const { plan } = await planFinalization(repo, input);
  const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
  await fs.writeFile(hook, '#!/bin/sh\nexit 1\n');
  await fs.chmod(hook, 0o755);
  await assert.rejects(() => executeFinalization(repo, input, {
    apply: true,
    expectedPlanDigest: plan.planDigest,
  }), /git commit/);
  assert.equal(git(repo, 'diff', '--cached', '--name-only'), '', 'failed commit must not strand staged feature bytes');
  await fs.rm(hook);
  const resumed = await resumeFinalization(repo, plan.transactionId, { apply: true });
  assert.equal(resumed.status, 'complete');
  assert.equal(git(repo, 'status', '--short'), '');
}

async function aheadCommitAccountingScenario(root) {
  const { repo, bare } = await createRepo(root, 'ahead-accounting');
  await fs.writeFile(path.join(repo, 'a.txt'), 'already committed feature\n');
  git(repo, 'add', 'a.txt');
  git(repo, 'commit', '-m', 'feat(existing): complete earlier feature');
  const existingCommit = git(repo, 'rev-parse', 'HEAD');
  await fs.writeFile(path.join(repo, 'b.txt'), 'new feature delta\n');
  const state = await inspectFinalizationGitState(repo);
  assert.equal(state.relation, 'ahead');
  const unclaimed = manifest(state, [{
    id: 'new-feature',
    paths: ['b.txt'],
  }], { taskId: 'unclaimed-ahead-finalization' });
  assert.match(
    (await planFinalization(repo, unclaimed)).plan.blockers.join('\n'),
    /local-ahead commits are not assigned/,
  );
  const claimed = manifest(state, [
    {
      id: 'existing-feature',
      existingCommit,
      impact: 'internal',
      commitMessage: 'chore(existing): retain completed feature',
    },
    {
      id: 'new-feature',
      paths: ['b.txt'],
      dependencies: ['existing-feature'],
      commitMessage: 'feat(new): finish current delta',
    },
  ], {
    taskId: 'claimed-ahead-finalization',
    release: { mode: 'checkpoint' },
  });
  const { plan } = await planFinalization(repo, claimed);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  assert.deepEqual(plan.repository.aheadCommits, [existingCommit]);
  const result = await executeFinalization(repo, claimed, {
    apply: true,
    push: true,
    expectedPlanDigest: plan.planDigest,
  });
  assert.equal(result.status, 'complete');
  assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), git(repo, 'rev-parse', 'HEAD'));
}

async function blockingScenarios(root) {
  const { repo } = await createRepo(root, 'blocking');
  await fs.writeFile(path.join(repo, 'a.txt'), 'blocked feature\n');
  const state = await inspectFinalizationGitState(repo);
  const overlap = manifest(state, [
    { id: 'owner-one', paths: ['a.txt'] },
    { id: 'owner-two', paths: ['a.txt'] },
  ], { taskId: 'overlap-finalization' });
  assert.equal((await planFinalization(repo, overlap)).plan.status, 'blocked');
  const stale = manifest(state, [{ id: 'stale-feature', paths: ['a.txt'], fingerprint: `sha256:${'0'.repeat(64)}` }], {
    taskId: 'stale-finalization',
  });
  assert.match((await planFinalization(repo, stale)).plan.blockers.join('\n'), /lacks passing evidence/);
  const changedExpectation = manifest(state, [{ id: 'changed-head-feature', paths: ['a.txt'] }], {
    taskId: 'changed-head-finalization',
  });
  changedExpectation.repository.expectedHead = '0'.repeat(40);
  assert.match((await planFinalization(repo, changedExpectation)).plan.blockers.join('\n'), /expected HEAD/);
  const unknownHunk = manifest(state, [{
    id: 'unknown-hunk-feature',
    hunks: [`hunk-${'a'.repeat(24)}`],
  }], { taskId: 'unknown-hunk-finalization' });
  assert.match((await planFinalization(repo, unknownHunk)).plan.blockers.join('\n'), /owned hunk is not present/);
  await assert.rejects(() => planFinalization(repo, manifest(state, [{
    id: 'mixed-commit-feature',
    paths: ['a.txt'],
    existingCommit: state.head,
  }], { taskId: 'mixed-commit-finalization' })), /existingCommit cannot be combined/);
  const localOnly = manifest(state, [{ id: 'local-only-feature', paths: ['a.txt'] }], {
    taskId: 'local-only-finalization',
  });
  const localOnlyPlan = (await planFinalization(repo, localOnly)).plan;
  await assert.rejects(() => executeFinalization(repo, localOnly, {
    apply: true,
    push: true,
    expectedPlanDigest: localOnlyPlan.planDigest,
  }), /release.mode none is local-only/);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), state.head);
  await assert.rejects(() => planFinalization(repo, manifest(state, [{ id: 'partial-feature', paths: ['a.txt'] }], {
    taskId: 'partial-finalization',
    atomicBatch: false,
  })), /partial batches require separate/);
  git(repo, 'add', 'a.txt');
  const stagedState = await inspectFinalizationGitState(repo);
  const staged = manifest(stagedState, [{ id: 'staged-feature', paths: ['a.txt'] }], { taskId: 'staged-finalization' });
  assert.match((await planFinalization(repo, staged)).plan.blockers.join('\n'), /existing staged changes/);
}

async function repositoryTopologyBlockersScenario(root) {
  const { repo: noRemote } = await createRepo(root, 'missing-upstream', { remote: false });
  await fs.writeFile(path.join(noRemote, 'a.txt'), 'missing upstream delta\n');
  const missingState = await inspectFinalizationGitState(noRemote);
  const missingPlan = (await planFinalization(noRemote, manifest(missingState, [{
    id: 'missing-upstream-feature',
    paths: ['a.txt'],
  }], { taskId: 'missing-upstream-finalization' }))).plan;
  assert.match(missingPlan.blockers.join('\n'), /no upstream/);

  const { repo: detachedRepo } = await createRepo(root, 'detached-head');
  git(detachedRepo, 'switch', '--detach');
  await fs.writeFile(path.join(detachedRepo, 'a.txt'), 'detached delta\n');
  const detachedState = await inspectFinalizationGitState(detachedRepo);
  const detachedPlan = (await planFinalization(detachedRepo, manifest(detachedState, [{
    id: 'detached-feature',
    paths: ['a.txt'],
  }], { taskId: 'detached-finalization' }))).plan;
  assert.match(detachedPlan.blockers.join('\n'), /HEAD is detached/);

  const { repo: behindRepo, bare: behindBare } = await createRepo(root, 'behind-history');
  const behindPeer = path.join(root, 'behind-history-peer');
  execFileSync('git', ['clone', behindBare, behindPeer], { stdio: 'ignore' });
  git(behindPeer, 'config', 'user.name', 'Topology Peer');
  git(behindPeer, 'config', 'user.email', 'topology-peer@example.invalid');
  await fs.writeFile(path.join(behindPeer, 'a.txt'), 'remote-only history\n');
  git(behindPeer, 'add', 'a.txt');
  git(behindPeer, 'commit', '-m', 'feat(remote): advance upstream');
  git(behindPeer, 'push', 'origin', 'main');
  git(behindRepo, 'fetch', 'origin');
  await fs.writeFile(path.join(behindRepo, 'b.txt'), 'local delta on behind branch\n');
  const behindState = await inspectFinalizationGitState(behindRepo);
  assert.equal(behindState.relation, 'behind');
  const behindPlan = (await planFinalization(behindRepo, manifest(behindState, [{
    id: 'behind-feature',
    paths: ['b.txt'],
  }], { taskId: 'behind-finalization' }))).plan;
  assert.match(behindPlan.blockers.join('\n'), /repository relation is behind/);

  const { repo: divergedRepo, bare: divergedBare } = await createRepo(root, 'diverged-history');
  const divergedPeer = path.join(root, 'diverged-history-peer');
  execFileSync('git', ['clone', divergedBare, divergedPeer], { stdio: 'ignore' });
  git(divergedPeer, 'config', 'user.name', 'Topology Peer');
  git(divergedPeer, 'config', 'user.email', 'topology-peer@example.invalid');
  await fs.writeFile(path.join(divergedRepo, 'a.txt'), 'local committed history\n');
  git(divergedRepo, 'add', 'a.txt');
  git(divergedRepo, 'commit', '-m', 'feat(local): advance local history');
  const localCommit = git(divergedRepo, 'rev-parse', 'HEAD');
  await fs.writeFile(path.join(divergedPeer, 'b.txt'), 'remote committed history\n');
  git(divergedPeer, 'add', 'b.txt');
  git(divergedPeer, 'commit', '-m', 'feat(remote): diverge upstream');
  git(divergedPeer, 'push', 'origin', 'main');
  git(divergedRepo, 'fetch', 'origin');
  const divergedState = await inspectFinalizationGitState(divergedRepo);
  assert.equal(divergedState.relation, 'diverged');
  const divergedPlan = (await planFinalization(divergedRepo, manifest(divergedState, [{
    id: 'diverged-feature',
    existingCommit: localCommit,
  }], { taskId: 'diverged-finalization' }))).plan;
  assert.match(divergedPlan.blockers.join('\n'), /repository relation is diverged/);
}

async function lockScenario(root) {
  const { repo } = await createRepo(root, 'lock');
  await withFinalizationLock(repo, async () => {
    await assert.rejects(() => withFinalizationLock(repo, async () => {}), /another devrules operation holds lock/);
  });
}

assert.equal(parseFinalizationArgs(['inspect', '--repo', '.']).action, 'inspect');
assert.throws(() => parseFinalizationArgs(['apply', '--repo', '.', '--input', 'x.json', '--converge']), /requires --push/);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-finalization-kernel-'));
try {
  await twoFeatureCommitScenario(root);
  await hunkScenario(root);
  await lineShiftingHunkScenario(root);
  await resumeScenario(root);
  await publicationScenario(root);
  await showcaseReleaseGateScenario(root);
  await parallelDevrulesCheckpointScenario(root);
  await finalParallelDevrulesReleaseScenario(root);
  await devrulesAdapterPrivacyScenario(root);
  await transactionHeadDriftScenario(root);
  await conflictingTagScenario(root);
  await lightweightTagResumeScenario(root);
  await remoteBranchDriftScenario(root);
  await missingRemoteBranchScenario(root);
  await failedCommitRecoveryScenario(root);
  await aheadCommitAccountingScenario(root);
  await blockingScenarios(root);
  await repositoryTopologyBlockersScenario(root);
  await lockScenario(root);
  console.log('finalization kernel selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
