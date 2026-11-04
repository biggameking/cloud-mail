#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import {
  classifyDeferredEscalation,
  deferredEscalationThresholds,
} from './devrules-lib/deferred-escalation.mjs';
import {
  defaultDeviceCommitLedgerPath,
  observeAndRecordDeviceCommits,
  observeDeviceCommitRepository,
} from './devrules-lib/device-commit-intake.mjs';

const execFileAsync = promisify(execFile);

async function run(command, args, options = {}) {
  const result = await execFileAsync(command, args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    timeout: 60_000,
    windowsHide: true,
    ...options,
  });
  return result.stdout.trim();
}

async function git(repo, ...args) {
  return run('git', ['-C', repo, ...args]);
}

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-device-commit-intake-'));
  try {
    const remote = path.join(root, 'remote.git');
    const repo = path.join(root, 'authority');
    await run('git', ['init', '--bare', '--initial-branch=main', remote]);
    await run('git', ['init', '--initial-branch=main', repo]);
    await git(repo, 'config', 'user.name', 'device commit intake selftest');
    await git(repo, 'config', 'user.email', 'device-commit-intake@example.invalid');
    await write(path.join(repo, 'README.md'), '# base\n');
    await git(repo, 'add', 'README.md');
    await git(repo, 'commit', '-m', 'base');
    await git(repo, 'remote', 'add', 'origin', remote);
    await git(repo, 'push', '-u', 'origin', 'main');
    await write(path.join(repo, 'fix.md'), 'local fix\n');
    await git(repo, 'add', 'fix.md');
    await git(repo, 'commit', '-m', 'small local fix');
    const localHead = await git(repo, 'rev-parse', 'HEAD');
    await git(repo, 'checkout', '-b', 'device-only');
    await write(path.join(repo, 'branch-fix.md'), 'device-only fix\n');
    await git(repo, 'add', 'branch-fix.md');
    await git(repo, 'commit', '-m', 'device-only fix');
    const deviceOnlyHead = await git(repo, 'rev-parse', 'HEAD');
    await git(repo, 'checkout', 'main');
    const homeDir = path.join(root, 'home');
    const baseOptions = {
      homeDir,
      deviceId: 'device-a',
      repositories: [{ id: 'jax-skills', label: 'maintained jax-skills authority', path: repo }],
      now: () => new Date('2026-08-29T00:00:00.000Z'),
    };

    const observed = await observeDeviceCommitRepository(baseOptions.repositories[0]);
    assert.equal(observed.status, 'pending-review');
    assert.equal(observed.pendingCommitCount, 1);
    assert.equal(observed.localCommits[0].sha, localHead);
    assert.equal(observed.branchInventory.complete, true);
    assert.equal(observed.nonCurrentBranches.length, 1);
    assert.equal(observed.nonCurrentBranches[0].branch, 'device-only');
    assert.equal(observed.nonCurrentBranches[0].sha, deviceOnlyHead);
    assert.equal(observed.nonCurrentBranches[0].current, false);
    assert.equal(observed.nonCurrentBranches[0].remoteReachable, false);
    assert.equal(observed.nonCurrentBranches[0].comparisonMode, 'current-upstream');
    assert.ok(observed.nonCurrentBranches[0].pendingCommitCount >= 1);
    assert.equal(observed.nonCurrentBranches[0].commits[0].subject, 'device-only fix');
    assert.equal(observed.dirtySummary.total, 0);
    assert.deepEqual(observed.dirtyPaths, []);

    // A source clone left on a local-only task branch has no upstream to read
    // remote URLs through; that is a missing upstream, not an ambiguous topology.
    await git(repo, 'checkout', 'device-only');
    const noUpstream = await observeDeviceCommitRepository(baseOptions.repositories[0]);
    assert.equal(noUpstream.status, 'deferred-no-upstream');
    await git(repo, 'checkout', 'main');

    const dryRun = await observeAndRecordDeviceCommits({ ...baseOptions, apply: false });
    assert.equal(dryRun.persisted, false);
    assert.equal(dryRun.status, 'deferred');
    assert.equal(await fs.stat(defaultDeviceCommitLedgerPath(baseOptions)).then(() => true).catch(() => false), false);

    const recorded = await observeAndRecordDeviceCommits({ ...baseOptions, apply: true });
    assert.equal(recorded.persisted, true);
    assert.equal(recorded.mode, 'recorded');
    const ledgerPath = defaultDeviceCommitLedgerPath(baseOptions);
    const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
    const key = Object.keys(ledger.repositories)[0];
    assert.equal(ledger.repositories[key].commits.length, 1);
    assert.equal(ledger.repositories[key].commits[0].sha, localHead);
    assert.equal(ledger.repositories[key].nonCurrentBranches[0].branch, 'device-only');
    assert.equal(ledger.repositories[key].dirtySummary.total, 0);
    if (process.platform !== 'win32') {
      assert.equal((await fs.stat(ledgerPath)).mode & 0o777, 0o600);
    }

    const repeated = await observeAndRecordDeviceCommits({ ...baseOptions, apply: true, now: () => new Date('2026-08-29T00:01:00.000Z') });
    assert.equal(repeated.persisted, true);
    const repeatedLedger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
    assert.equal(repeatedLedger.repositories[key].commits.length, 1, 'repeated apply must not duplicate a commit');

    // A synchronized main does not settle another local lane. A deleted lane
    // upstream must remain visibly incomplete rather than silently look current.
    await git(repo, 'push', 'origin', 'main');
    const retainedLane = await observeAndRecordDeviceCommits({ ...baseOptions, apply: false });
    assert.equal(retainedLane.observations[0].pendingCommitCount, 0);
    assert.equal(retainedLane.observations[0].status, 'deferred-branches');
    assert.equal(retainedLane.status, 'deferred');
    await git(repo, 'config', 'branch.device-only.remote', 'origin');
    await git(repo, 'config', 'branch.device-only.merge', 'refs/heads/deleted-lane');
    const incompleteLane = await observeAndRecordDeviceCommits({ ...baseOptions, apply: false });
    assert.equal(incompleteLane.observations[0].branchInventory.complete, false);
    assert.equal(incompleteLane.observations[0].status, 'deferred-inventory');
    assert.equal(incompleteLane.status, 'deferred');
    await git(repo, 'branch', '-D', 'device-only');
    const linked = path.join(root, 'detached-lane');
    await git(repo, 'worktree', 'add', '--detach', linked, 'HEAD');
    await write(path.join(linked, 'unfinished.md'), 'protected other task\n');
    const dirtyLinked = await observeAndRecordDeviceCommits({ ...baseOptions, apply: false });
    assert.equal(dirtyLinked.observations[0].status, 'deferred-worktrees');
    assert.equal(dirtyLinked.status, 'deferred');
    await git(repo, 'worktree', 'remove', '--force', linked);
    await write(path.join(repo, 'stashed.md'), 'retained bytes\n');
    await git(repo, 'stash', 'push', '--include-untracked');
    const stashed = await observeAndRecordDeviceCommits({ ...baseOptions, apply: false });
    assert.equal(stashed.observations[0].status, 'deferred-stashes');
    assert.equal(stashed.status, 'deferred');
    await git(repo, 'stash', 'clear');

    // The root was once observed without its upstream under another ledger key.
    // Preserve that historical receipt, but close its obsolete deferral only for
    // this exact root, never a different clone of the same repository.
    const historical = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
    historical.repositories['obsolete-key'] = {
      ...historical.repositories[key], status: 'deferred-no-upstream',
      deferredSince: '2026-08-01T00:00:00.000Z', repositoryKey: 'obsolete-key',
    };
    historical.repositories['other-root'] = {
      ...historical.repositories['obsolete-key'], repositoryKey: 'other-root',
      path: path.join(root, 'another-clone'),
    };
    await fs.writeFile(ledgerPath, `${JSON.stringify(historical, null, 2)}\n`);
    const settled = await observeAndRecordDeviceCommits({ ...baseOptions, apply: true });
    assert.equal(settled.observations[0].status, 'current');
    const settledLedger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
    assert.equal(settledLedger.repositories['obsolete-key'].status, 'superseded');
    assert.equal(settledLedger.repositories['obsolete-key'].supersededBy, key);
    assert.equal(settledLedger.repositories['obsolete-key'].commits[0].sha, localHead);
    assert.equal(settledLedger.repositories['other-root'].status, 'deferred-no-upstream');

    await write(path.join(repo, 'uncommitted.md'), 'do not merge\n');
    const dirty = await observeAndRecordDeviceCommits({ ...baseOptions, apply: false });
    assert.equal(dirty.status, 'deferred');
    assert.equal(dirty.observations[0].status, 'deferred-dirty');
    assert.equal(dirty.observations[0].dirtySummary.total, 1);
    assert.equal(dirty.observations[0].dirtySummary.untracked, 1);
    assert.deepEqual(dirty.observations[0].dirtyPaths, [{ status: '??', path: 'uncommitted.md' }]);
    assert.equal(await fs.readFile(path.join(repo, 'uncommitted.md'), 'utf8'), 'do not merge\n');

    await fs.writeFile(ledgerPath, '{invalid ledger\n');
    const invalid = await observeAndRecordDeviceCommits({ ...baseOptions, apply: true });
    assert.equal(invalid.status, 'blocked');
    assert.equal(invalid.persisted, false);
    assert.equal(await fs.readFile(ledgerPath, 'utf8'), '{invalid ledger\n');

    const at = (hours) => new Date(Date.parse('2026-08-29T00:00:00.000Z') + hours * 3_600_000).toISOString();

    // Pure classification: a non-deferred status is never escalated, and every
    // tier boundary is inclusive at its own threshold.
    assert.equal(classifyDeferredEscalation({ status: 'current', deferredSince: at(0), now: at(1000) }).level, 'none');
    assert.equal(classifyDeferredEscalation({ status: 'deferred-dirty', deferredSince: at(0), now: at(1) }).level, 'fresh');
    assert.equal(classifyDeferredEscalation({ status: 'deferred-dirty', deferredSince: at(0), now: at(24) }).level, 'aging');
    assert.equal(classifyDeferredEscalation({ status: 'deferred-dirty', deferredSince: at(0), now: at(167) }).level, 'aging');
    assert.equal(classifyDeferredEscalation({ status: 'deferred-dirty', deferredSince: at(0), now: at(168) }).level, 'overdue');
    assert.equal(classifyDeferredEscalation({ status: 'deferred-dirty', deferredSince: at(0), now: at(336) }).level, 'blocking');
    const overdueBy = classifyDeferredEscalation({ status: 'deferred-dirty', deferredSince: at(0), now: at(200) });
    assert.equal(overdueBy.level, 'overdue');
    assert.equal(overdueBy.overdueByHours, 32);
    assert.equal(overdueBy.deadline, at(336));

    // An unusable or clock-skewed episode start is reported, never guessed.
    for (const deferredSince of ['', 'not-a-timestamp', at(600)]) {
      const unclassified = classifyDeferredEscalation({ status: 'deferred-dirty', deferredSince, now: at(0) });
      assert.equal(unclassified.level, 'unclassified');
      assert.equal(unclassified.applicable, true);
      assert.equal(unclassified.ageHours, null);
      assert.match(unclassified.message, /cannot be classified/);
    }

    // Threshold resolution: options beat the environment override, which beats
    // the compiled defaults; malformed or non-monotonic input never widens the
    // window.
    const defaults = { agingHours: 24, overdueHours: 168, blockingHours: 336 };
    assert.deepEqual(deferredEscalationThresholds({ env: {} }), defaults);
    assert.deepEqual(deferredEscalationThresholds({ env: {}, deferredEscalation: { agingHours: 2 } }), { agingHours: 2, overdueHours: 168, blockingHours: 336 });
    assert.deepEqual(
      deferredEscalationThresholds({ env: {}, deferredEscalation: { agingHours: -5, overdueHours: 'nope', blockingHours: 0 } }),
      defaults,
      'unusable overrides must fall back to the compiled defaults',
    );
    assert.deepEqual(
      deferredEscalationThresholds({ env: {}, deferredEscalation: { agingHours: 100, overdueHours: 10 } }),
      { agingHours: 100, overdueHours: 100, blockingHours: 336 },
      'tiers must stay ordered even when the override is not',
    );
    assert.deepEqual(deferredEscalationThresholds({ env: { DEVRULES_DEFERRED_ESCALATION: '{not json' } }), defaults);
    assert.deepEqual(
      deferredEscalationThresholds({ env: { DEVRULES_DEFERRED_ESCALATION: JSON.stringify({ overdueHours: 48 }) } }),
      { agingHours: 24, overdueHours: 48, blockingHours: 336 },
    );
    assert.equal(
      deferredEscalationThresholds({ env: { DEVRULES_DEFERRED_ESCALATION: JSON.stringify({ overdueHours: 48 }) }, deferredEscalation: { overdueHours: 96 } }).overdueHours,
      96,
      'explicit options must win over the environment override',
    );

    // End-to-end escalation on a real authority clone.
    const escalationRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-deferred-escalation-'));
    try {
      const escalationRemote = path.join(escalationRoot, 'remote.git');
      const escalationRepo = path.join(escalationRoot, 'authority');
      await run('git', ['init', '--bare', '--initial-branch=main', escalationRemote]);
      await run('git', ['init', '--initial-branch=main', escalationRepo]);
      await git(escalationRepo, 'config', 'user.name', 'deferred escalation selftest');
      await git(escalationRepo, 'config', 'user.email', 'deferred-escalation@example.invalid');
      await write(path.join(escalationRepo, 'README.md'), '# authority\n');
      await git(escalationRepo, 'add', 'README.md');
      await git(escalationRepo, 'commit', '-m', 'base');
      await git(escalationRepo, 'remote', 'add', 'origin', escalationRemote);
      await git(escalationRepo, 'push', '-u', 'origin', 'main');
      await write(path.join(escalationRepo, 'uncommitted.md'), 'preserve these bytes\n');

      const escalationOptions = {
        homeDir: path.join(escalationRoot, 'home'),
        deviceId: 'device-b',
        repositories: [{ id: 'devrules-source', label: 'mutable devrules source', path: escalationRepo }],
        now: () => new Date('2026-09-01T00:00:00.000Z'),
      };
      const firstDeferred = await observeAndRecordDeviceCommits({ ...escalationOptions, apply: true });
      assert.equal(firstDeferred.observations[0].status, 'deferred-dirty');
      assert.equal(firstDeferred.summary.highestDeferredLevel, 'fresh');
      assert.equal(firstDeferred.summary.publicationGate, 'open');
      assert.equal(firstDeferred.escalations.length, 1);
      assert.equal(firstDeferred.escalations[0].deferredSince, '2026-09-01T00:00:00.000Z');

      const escalationLedgerPath = defaultDeviceCommitLedgerPath(escalationOptions);
      const escalationLedger = JSON.parse(await fs.readFile(escalationLedgerPath, 'utf8'));
      const escalationKey = Object.keys(escalationLedger.repositories)[0];
      assert.equal(escalationLedger.repositories[escalationKey].deferredSince, '2026-09-01T00:00:00.000Z');

      // Advance the shared authority and diverge locally so the sub-reason
      // changes from `deferred-dirty` to `deferred-dirty-diverged`.
      const otherClone = path.join(escalationRoot, 'other');
      await run('git', ['clone', '--quiet', escalationRemote, otherClone]);
      await git(otherClone, 'config', 'user.name', 'other device');
      await git(otherClone, 'config', 'user.email', 'other-device@example.invalid');
      await write(path.join(otherClone, 'upstream.md'), 'upstream advance\n');
      await git(otherClone, 'add', 'upstream.md');
      await git(otherClone, 'commit', '-m', 'upstream advance');
      await git(otherClone, 'push', '--quiet', 'origin', 'main');
      await write(path.join(escalationRepo, 'divergence.md'), 'local divergence\n');
      await git(escalationRepo, 'add', 'divergence.md');
      await git(escalationRepo, 'commit', '-m', 'local divergence');
      await git(escalationRepo, 'fetch', '--quiet', 'origin');

      const aged = await observeAndRecordDeviceCommits({
        ...escalationOptions, apply: true, now: () => new Date('2026-09-16T00:00:00.000Z'),
      });
      assert.equal(aged.observations[0].status, 'deferred-dirty-diverged');
      assert.equal(
        aged.escalations[0].deferredSince,
        '2026-09-01T00:00:00.000Z',
        'a changed deferred sub-reason must not reset the episode clock',
      );
      assert.equal(aged.summary.highestDeferredLevel, 'blocking');
      assert.equal(aged.summary.escalatedDeferredCount, 1);
      assert.equal(aged.summary.oldestDeferredSince, '2026-09-01T00:00:00.000Z');
      assert.equal(aged.summary.publicationGate, 'hold');
      const recordedAged = JSON.parse(await fs.readFile(escalationLedgerPath, 'utf8'));
      assert.equal(recordedAged.repositories[escalationKey].deferredEscalation.level, 'blocking');

      // A dry run must reach the same verdict by reading, never writing, the ledger.
      const dryRunAged = await observeAndRecordDeviceCommits({
        ...escalationOptions, apply: false, now: () => new Date('2026-09-16T00:00:00.000Z'),
      });
      assert.equal(dryRunAged.persisted, false);
      assert.equal(dryRunAged.escalations[0].level, 'blocking');
      assert.equal(dryRunAged.summary.publicationGate, 'hold');

      // A ledger written before this field existed must be visible, not guessed:
      // An old deferred state with unknown age cannot be assumed fresh for publication.
      const legacyLedger = JSON.parse(await fs.readFile(escalationLedgerPath, 'utf8'));
      delete legacyLedger.repositories[escalationKey].deferredSince;
      await fs.writeFile(escalationLedgerPath, `${JSON.stringify(legacyLedger, null, 2)}\n`);
      const legacy = await observeAndRecordDeviceCommits({
        ...escalationOptions, apply: false, now: () => new Date('2026-09-30T00:00:00.000Z'),
      });
      assert.equal(legacy.escalations[0].level, 'unclassified');
      assert.equal(legacy.summary.unclassifiedDeferredCount, 1);
      assert.equal(legacy.summary.publicationGate, 'hold');
      const legacyRecorded = await observeAndRecordDeviceCommits({
        ...escalationOptions, apply: true, now: () => new Date('2026-09-30T00:00:00.000Z'),
      });
      assert.equal(legacyRecorded.escalations[0].level, 'unclassified');
      assert.equal(legacyRecorded.summary.publicationGate, 'hold');

      // Convergence ends the episode and clears the escalation.
      await fs.rm(path.join(escalationRepo, 'uncommitted.md'), { force: true });
      await fs.rm(path.join(escalationRepo, 'divergence.md'), { force: true });
      await git(escalationRepo, 'reset', '--hard', 'origin/main');
      const converged = await observeAndRecordDeviceCommits({
        ...escalationOptions, apply: true, now: () => new Date('2026-09-17T00:00:00.000Z'),
      });
      assert.equal(converged.observations[0].status, 'current');
      assert.equal(converged.summary.highestDeferredLevel, 'none');
      assert.equal(converged.summary.publicationGate, 'open');
      const recordedConverged = JSON.parse(await fs.readFile(escalationLedgerPath, 'utf8'));
      assert.equal(recordedConverged.repositories[escalationKey].deferredSince, '');
    } finally {
      await fs.rm(escalationRoot, { recursive: true, force: true });
    }

    process.stdout.write('device-commit-intake selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`device-commit-intake selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
