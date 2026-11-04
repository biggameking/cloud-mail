#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSourceCheckpoint } from './devrules-lib/source-safety-checkpoint.mjs';
import { reconcileSource } from './devrules-lib/source-safety-reconcile.mjs';
import { inspectSourceState } from './devrules-lib/source-safety-state.mjs';
import { runGit } from './devrules-lib/git-repository.mjs';

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

async function commitAll(repo, message) {
  await runGit(repo, ['add', '-A']);
  await runGit(repo, ['commit', '-m', message]);
}

async function createScenario(root, name) {
  const remote = path.join(root, `${name}.git`);
  const seed = path.join(root, `${name}-seed`);
  const source = path.join(root, `${name}-source`);
  const updater = path.join(root, `${name}-updater`);
  await fs.mkdir(seed, { recursive: true });
  await runGit(root, ['init', '--bare', '--initial-branch=main', remote]);
  await runGit(seed, ['init', '--initial-branch=main']);
  await runGit(seed, ['config', 'user.name', 'devrules source selftest']);
  await runGit(seed, ['config', 'user.email', 'source-selftest@example.invalid']);
  await runGit(seed, ['config', 'core.autocrlf', 'false']);
  await runGit(seed, ['config', 'core.eol', 'lf']);
  await write(path.join(seed, '.gitignore'), '.devrules-source-journal/\n');
  await write(path.join(seed, '.gitattributes'), '* text eol=lf\n');
  await write(path.join(seed, 'README.md'), '# base\n');
  await commitAll(seed, 'chore: initialize source');
  await runGit(seed, ['remote', 'add', 'origin', remote]);
  await runGit(seed, ['push', '-u', 'origin', 'main']);
  await runGit(root, ['clone', remote, source]);
  await runGit(root, ['clone', remote, updater]);
  for (const repo of [source, updater]) {
    await runGit(repo, ['config', 'user.name', 'devrules source selftest']);
    await runGit(repo, ['config', 'user.email', 'source-selftest@example.invalid']);
    await runGit(repo, ['config', 'core.autocrlf', 'false']);
    await runGit(repo, ['config', 'core.eol', 'lf']);
  }
  return { remote, source, updater };
}

async function advanceRemote(repo, relativePath, content, message) {
  await write(path.join(repo, relativePath), content);
  await commitAll(repo, message);
  await runGit(repo, ['push', 'origin', 'main']);
}

async function exists(filePath) {
  return fs.lstat(filePath).then(() => true).catch(() => false);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-source-safety-'));
try {
  const clean = await createScenario(root, 'clean');
  const equal = await inspectSourceState(clean.source, { fetch: true });
  assert.equal(equal.relation, 'equal');
  assert.equal(equal.plan.operation, 'none');

  await advanceRemote(clean.updater, 'REMOTE.md', 'remote\n', 'feat: remote advance');
  const behindPlan = await reconcileSource(clean.source, { apply: false, homeDir: path.join(root, 'home') });
  assert.equal(behindPlan.status, 'planned');
  assert.equal(behindPlan.operation, 'fast-forward');
  assert.equal(await exists(path.join(clean.source, 'REMOTE.md')), false, 'dry-run must not change source files');
  const behindApplied = await reconcileSource(clean.source, { apply: true, homeDir: path.join(root, 'home') });
  assert.equal(behindApplied.status, 'applied');
  assert.equal(await fs.readFile(path.join(clean.source, 'REMOTE.md'), 'utf8'), 'remote\n');
  assert.equal(behindApplied.after.relation, 'equal');

  const dirty = await createScenario(root, 'dirty');
  await write(path.join(dirty.source, 'LOCAL.md'), 'local draft\n');
  await advanceRemote(dirty.updater, 'REMOTE.md', 'remote advance\n', 'feat: remote non-overlap');
  const dirtyApplied = await reconcileSource(dirty.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(dirtyApplied.status, 'applied');
  assert.equal(dirtyApplied.checkpoint.status, 'preserved');
  assert.equal(await fs.readFile(path.join(dirty.source, 'LOCAL.md'), 'utf8'), 'local draft\n');
  assert.equal(await fs.readFile(path.join(dirty.source, 'REMOTE.md'), 'utf8'), 'remote advance\n');
  assert.equal(await exists(path.join(dirtyApplied.checkpoint.localPath, 'manifest.json')), true);
  assert.equal(await exists(path.join(dirtyApplied.checkpoint.sharedPath, 'manifest.json')), true);

  const idempotent = await createScenario(root, 'idempotent');
  await write(path.join(idempotent.source, 'LOCAL.md'), 'same local draft\n');
  const idempotentCheckpointRoot = path.join(root, 'idempotent-checkpoints');
  const idempotentJournalRoot = path.join(root, 'idempotent-journal');
  const invalidDeviceCheckpoint = await createSourceCheckpoint(idempotent.source, {
    apply: true,
    checkpointRoot: idempotentCheckpointRoot,
    journalRoot: idempotentJournalRoot,
    deviceId: '../../escape',
  });
  assert.equal(invalidDeviceCheckpoint.status, 'blocked');
  assert.match(invalidDeviceCheckpoint.blockers.join('\n'), /normalized lowercase device id/);
  const firstCheckpoint = await createSourceCheckpoint(idempotent.source, {
    apply: true,
    checkpointRoot: idempotentCheckpointRoot,
    journalRoot: idempotentJournalRoot,
    deviceId: 'device-a',
  });
  const repeatedCheckpoint = await createSourceCheckpoint(idempotent.source, {
    apply: true,
    checkpointRoot: idempotentCheckpointRoot,
    journalRoot: idempotentJournalRoot,
    deviceId: 'device-a',
  });
  assert.equal(firstCheckpoint.status, 'preserved');
  assert.equal(firstCheckpoint.reused, false);
  assert.equal(repeatedCheckpoint.status, 'preserved');
  assert.equal(repeatedCheckpoint.reused, true);
  assert.equal(repeatedCheckpoint.applied, false);
  assert.equal(repeatedCheckpoint.checkpointId, firstCheckpoint.checkpointId);
  assert.deepEqual(
    await fs.readdir(path.join(idempotentCheckpointRoot, 'device-a')),
    [firstCheckpoint.checkpointId],
    'an unchanged source fingerprint must not create another device-local payload',
  );
  assert.deepEqual(
    await fs.readdir(path.join(idempotentJournalRoot, 'device-a')),
    [firstCheckpoint.checkpointId],
    'an unchanged source fingerprint must not create another shared payload',
  );
  await fs.rm(firstCheckpoint.sharedPath, { recursive: true });
  const repairedSharedMirror = await createSourceCheckpoint(idempotent.source, {
    apply: true,
    checkpointRoot: idempotentCheckpointRoot,
    journalRoot: idempotentJournalRoot,
    deviceId: 'device-a',
  });
  assert.equal(repairedSharedMirror.status, 'preserved');
  assert.equal(repairedSharedMirror.reused, true);
  assert.deepEqual(repairedSharedMirror.repairedCopies, ['shared']);
  assert.equal(await exists(path.join(firstCheckpoint.sharedPath, 'manifest.json')), true);
  await fs.rm(firstCheckpoint.localPath, { recursive: true });
  const repairedLocalCopy = await createSourceCheckpoint(idempotent.source, {
    apply: true,
    checkpointRoot: idempotentCheckpointRoot,
    journalRoot: idempotentJournalRoot,
    deviceId: 'device-a',
  });
  assert.equal(repairedLocalCopy.status, 'preserved');
  assert.equal(repairedLocalCopy.reused, true);
  assert.deepEqual(repairedLocalCopy.repairedCopies, ['local']);
  assert.equal(await exists(path.join(firstCheckpoint.localPath, 'manifest.json')), true);
  const sharedPayload = path.join(firstCheckpoint.sharedPath, 'files', 'LOCAL.md');
  await write(sharedPayload, 'tampered shared payload\n');
  const rejectedTamper = await createSourceCheckpoint(idempotent.source, {
    apply: true,
    checkpointRoot: idempotentCheckpointRoot,
    journalRoot: idempotentJournalRoot,
    deviceId: 'device-a',
  });
  assert.equal(rejectedTamper.status, 'blocked');
  assert.match(rejectedTamper.blockers.join('\n'), /payload hash mismatch/);
  assert.equal(
    await fs.readFile(sharedPayload, 'utf8'),
    'tampered shared payload\n',
    'an invalid existing mirror must never be silently overwritten',
  );

  const overlap = await createScenario(root, 'overlap');
  await write(path.join(overlap.source, 'README.md'), '# local draft\n');
  await advanceRemote(overlap.updater, 'README.md', '# remote\n', 'fix: remote overlap');
  const overlapHead = (await runGit(overlap.source, ['rev-parse', 'HEAD'])).stdout;
  const overlapResult = await reconcileSource(overlap.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(overlapResult.status, 'blocked');
  assert.equal(overlapResult.checkpoint.status, 'preserved');
  assert.equal((await runGit(overlap.source, ['rev-parse', 'HEAD'])).stdout, overlapHead);
  assert.equal(await fs.readFile(path.join(overlap.source, 'README.md'), 'utf8'), '# local draft\n');
  assert.equal((await runGit(overlap.source, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFailure: true })).ok, false);

  const materialized = await createScenario(root, 'materialized');
  await advanceRemote(materialized.updater, 'README.md', '# remote already synchronized\n', 'fix: remote materialized');
  await write(path.join(materialized.source, 'README.md'), '# remote already synchronized\n');
  const materializedResult = await reconcileSource(materialized.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(materializedResult.status, 'applied');
  assert.equal(materializedResult.after.relation, 'equal');
  assert.equal(materializedResult.after.dirty, false);
  assert.match(materializedResult.actions.join('\n'), /already contained/);

  const syncReplica = await createScenario(root, 'sync-replica');
  await advanceRemote(syncReplica.updater, 'README.md', '# remote synchronized\n', 'fix: remote synchronized copy');
  await advanceRemote(syncReplica.updater, 'REMOTE.md', 'remote synchronized\n', 'fix: remote synchronized addition');
  await write(path.join(syncReplica.source, 'REMOTE.md'), 'remote synchronized\n');
  await write(path.join(syncReplica.source, 'README-冲突-device_Win11.md'), '# remote synchronized\n');
  const replicaState = await inspectSourceState(syncReplica.source, { fetch: true });
  assert.deepEqual(replicaState.syncConflictReplicas, [{
    path: 'README-冲突-device_Win11.md',
    canonicalPath: 'README.md',
    matchesCanonical: false,
    matchesUpstream: true,
    canonicalExists: true,
    upstreamExists: true,
  }]);
  const replicaResult = await reconcileSource(syncReplica.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(replicaResult.status, 'blocked');
  assert.match(replicaResult.blockers.join('\n'), /Detected synchronized conflict replicas/);
  assert.match(replicaResult.blockers.join('\n'), /matches upstream/);
  assert.equal(await fs.readFile(path.join(syncReplica.source, 'README-冲突-device_Win11.md'), 'utf8'), '# remote synchronized\n');

  const nsConflictReplica = await createScenario(root, 'nsconflict-replica');
  await write(
    path.join(nsConflictReplica.source, 'README-NSConflict-哎呀不错哦-mac26.5.2.md'),
    '# base\n',
  );
  const nsConflictState = await inspectSourceState(nsConflictReplica.source, { fetch: true });
  assert.deepEqual(nsConflictState.syncConflictReplicas, [{
    path: 'README-NSConflict-哎呀不错哦-mac26.5.2.md',
    canonicalPath: 'README.md',
    matchesCanonical: true,
    matchesUpstream: true,
    canonicalExists: true,
    upstreamExists: true,
  }]);
  assert.equal(nsConflictState.plan.operation, 'checkpoint-then-block');

  const outOfBandSync = await createScenario(root, 'out-of-band-sync');
  await write(
    path.join(outOfBandSync.source, 'README.sync-conflict-20260825-010203-device.md'),
    '# base\n',
  );
  await write(path.join(outOfBandSync.source, 'docs', 'provider-state.nssyncsc'), '');
  const outOfBandState = await inspectSourceState(outOfBandSync.source, { fetch: true });
  assert.deepEqual(outOfBandState.syncConflictReplicas, [{
    path: 'README.sync-conflict-20260825-010203-device.md',
    canonicalPath: 'README.md',
    matchesCanonical: true,
    matchesUpstream: true,
    canonicalExists: true,
    upstreamExists: true,
  }]);
  assert.deepEqual(outOfBandState.externalSyncArtifacts, [{
    path: 'docs/provider-state.nssyncsc',
    kind: 'provider-sidecar',
  }]);
  assert.equal(outOfBandState.plan.operation, 'checkpoint-then-block');
  const outOfBandResult = await reconcileSource(outOfBandSync.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(outOfBandResult.status, 'blocked');
  assert.equal(outOfBandResult.checkpoint.status, 'preserved');
  assert.match(outOfBandResult.blockers.join('\n'), /Detected synchronized conflict replicas/);
  assert.equal(
    await fs.readFile(path.join(outOfBandSync.source, 'docs', 'provider-state.nssyncsc'), 'utf8'),
    '',
    'provider artifacts remain preserved until an explicit reviewed quarantine',
  );

  const ahead = await createScenario(root, 'ahead');
  await write(path.join(ahead.source, 'LOCAL.md'), 'committed locally\n');
  await commitAll(ahead.source, 'feat: local advance');
  const aheadHead = (await runGit(ahead.source, ['rev-parse', 'HEAD'])).stdout;
  const aheadResult = await reconcileSource(ahead.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(aheadResult.status, 'preserved');
  assert.equal(aheadResult.operation, 'checkpoint-only');
  assert.equal((await runGit(ahead.source, ['rev-parse', 'HEAD'])).stdout, aheadHead);
  assert.equal(await exists(path.join(aheadResult.checkpoint.localPath, 'history.bundle')), true);

  const diverged = await createScenario(root, 'diverged');
  await write(path.join(diverged.source, 'LOCAL.md'), 'local\n');
  await commitAll(diverged.source, 'feat: local side');
  await advanceRemote(diverged.updater, 'REMOTE.md', 'remote\n', 'feat: remote side');
  const merged = await reconcileSource(diverged.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(merged.status, 'applied');
  assert.match(merged.mergeCommit, /^[0-9a-f]{40,64}$/);
  assert.equal((await runGit(diverged.source, ['rev-list', '--parents', '-n', '1', 'HEAD'])).stdout.split(' ').length, 3);
  assert.equal(await fs.readFile(path.join(diverged.source, 'LOCAL.md'), 'utf8'), 'local\n');
  assert.equal(await fs.readFile(path.join(diverged.source, 'REMOTE.md'), 'utf8'), 'remote\n');

  const conflict = await createScenario(root, 'conflict');
  await write(path.join(conflict.source, 'README.md'), '# local\n');
  await commitAll(conflict.source, 'feat: local conflict');
  await advanceRemote(conflict.updater, 'README.md', '# remote\n', 'feat: remote conflict');
  const conflictHead = (await runGit(conflict.source, ['rev-parse', 'HEAD'])).stdout;
  const conflicted = await reconcileSource(conflict.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(conflicted.status, 'conflict');
  assert.equal((await runGit(conflict.source, ['rev-parse', 'HEAD'])).stdout, conflictHead);
  assert.equal((await runGit(conflict.source, ['status', '--porcelain'])).stdout, '');
  assert.equal((await runGit(conflict.source, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFailure: true })).ok, false);

  const secret = await createScenario(root, 'secret');
  await write(path.join(secret.source, 'api-token.txt'), 'do not checkpoint\n');
  const rejected = await createSourceCheckpoint(secret.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(rejected.status, 'blocked');
  assert.match(rejected.blockers.join('\n'), /secret-like untracked paths/);
  assert.equal(await fs.readFile(path.join(secret.source, 'api-token.txt'), 'utf8'), 'do not checkpoint\n');

  const materializedCredential = await createScenario(root, 'materialized-secret-like');
  const materializedCredentialPath = 'scripts/intelligence-kernel-outcome-credential-selftest.mjs';
  const materializedCredentialContent = '// upstream materialized selftest fixture\n';
  await advanceRemote(materializedCredential.updater, materializedCredentialPath, materializedCredentialContent, 'test: materialize upstream selftest');
  await write(path.join(materializedCredential.source, materializedCredentialPath), materializedCredentialContent);
  const materializedCredentialState = await inspectSourceState(materializedCredential.source, { fetch: true });
  assert.deepEqual(materializedCredentialState.upstreamMaterializedUntracked, [materializedCredentialPath]);
  assert.deepEqual(materializedCredentialState.unsafeUntracked, [], 'an exact regular file already present in fetched upstream is safe to preserve');
  const materializedCredentialCheckpoint = await createSourceCheckpoint(materializedCredential.source, {
    fetch: true,
    apply: true,
    homeDir: path.join(root, 'home'),
    deviceId: 'device-a',
  });
  assert.equal(materializedCredentialCheckpoint.status, 'preserved');
  assert.equal(await exists(path.join(materializedCredentialCheckpoint.sharedPath, 'files', materializedCredentialPath)), true);

  const mirrorFailure = await createScenario(root, 'mirror-failure');
  await write(path.join(mirrorFailure.source, 'LOCAL.md'), 'preserve locally\n');
  const invalidJournalRoot = path.join(root, 'journal-is-a-file');
  await write(invalidJournalRoot, 'not a directory\n');
  const locallyPreserved = await createSourceCheckpoint(mirrorFailure.source, {
    apply: true,
    homeDir: path.join(root, 'home'),
    journalRoot: invalidJournalRoot,
    deviceId: 'device-a',
  });
  assert.equal(locallyPreserved.status, 'blocked');
  assert.equal(locallyPreserved.applied, true);
  assert.equal(locallyPreserved.preservation, 'local-only');
  assert.equal(await exists(path.join(locallyPreserved.localPath, 'manifest.json')), true);
  assert.match(locallyPreserved.blockers.join('\n'), /device-local checkpoint is preserved/);

  console.log('source safety selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
