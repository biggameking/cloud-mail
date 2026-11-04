#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runGit } from './devrules-lib/git-repository.mjs';
import { inspectSourcePublishReadiness } from './devrules-lib/source-release-plan.mjs';

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

async function commitAll(repo, message) {
  await runGit(repo, ['add', '-A']);
  await runGit(repo, ['commit', '-m', message]);
}

async function writeReleaseMetadata(repo, version, revision, previous = '') {
  await write(path.join(repo, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'selftest/devrules',
    version,
    revision,
    sourceRepository: 'https://example.invalid/selftest/devrules',
  }, null, 2)}\n`);
  await write(path.join(repo, 'scripts', 'devrules.mjs'), `const VERSION = '${version}';\n`);
  await write(
    path.join(repo, 'CHANGELOG.md'),
    `# Changelog\n\n## [${version}] - 2026-07-31\n\n- Selftest release.\n${previous}`,
  );
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-source-release-plan-'));
const remote = path.join(root, 'remote.git');
const repo = path.join(root, 'source');
try {
  await runGit(root, ['init', '--bare', '--initial-branch=main', remote]);
  await fs.mkdir(repo, { recursive: true });
  await runGit(repo, ['init', '--initial-branch=main']);
  await runGit(repo, ['config', 'user.name', 'devrules release selftest']);
  await runGit(repo, ['config', 'user.email', 'release-selftest@example.invalid']);
  await writeReleaseMetadata(repo, '1.0.0', 1);
  await commitAll(repo, 'chore: initialize release');
  await runGit(repo, ['tag', '-a', 'v1.0.0', '-m', 'v1.0.0']);
  await runGit(repo, ['remote', 'add', 'origin', remote]);
  await runGit(repo, ['push', '-u', 'origin', 'main']);
  await runGit(repo, ['push', 'origin', 'v1.0.0']);

  await write(path.join(repo, 'FEATURE.md'), 'feature\n');
  await commitAll(repo, 'feat(source): add safe reconcile');
  const unprepared = await inspectSourcePublishReadiness(repo, { fetch: true });
  assert.equal(unprepared.continuation.nextAction, 'prepare-reviewed-release-metadata');
  assert.equal(unprepared.recommendation.level, 'minor');
  assert.equal(unprepared.recommendation.version, '1.1.0');
  assert.equal(unprepared.status, 'needs-release-preparation');

  await writeReleaseMetadata(repo, '1.1.0', 2, '\n## [1.0.0] - 2026-07-30\n\n- Initial.\n');
  await commitAll(repo, 'chore(release): v1.1.0');
  const readyForPush = await inspectSourcePublishReadiness(repo, { fetch: true });
  assert.equal(readyForPush.continuation.nextAction, 'publish-accepted-owned-delta-through-session-lane');
  assert.equal(readyForPush.status, 'ready-for-push');
  assert.equal(readyForPush.readyForPush, true);

  await runGit(repo, ['push', 'origin', 'main']);
  const readyForTag = await inspectSourcePublishReadiness(repo, { fetch: true });
  assert.equal(readyForTag.continuation.nextAction, 'verify-upstream-before-authorized-tag-creation');
  assert.equal(readyForTag.status, 'ready-for-tag');
  assert.equal(readyForTag.readyForTag, true);

  await runGit(repo, ['tag', '-a', 'v1.1.0', '-m', 'v1.1.0']);
  const tagged = await inspectSourcePublishReadiness(repo, { fetch: true });
  assert.equal(tagged.continuation.nextAction, 'verify-tag-before-authorized-publication');
  assert.equal(tagged.status, 'tagged');
  assert.equal(tagged.candidate.remote.found, false);
  await runGit(repo, ['push', 'origin', 'v1.1.0']);
  const released = await inspectSourcePublishReadiness(repo, { fetch: true });
  assert.equal(released.continuation.nextAction, 'apply-verified-runtime-and-adapt-project');
  assert.equal(released.status, 'released');
  assert.equal(released.released, true);
  assert.equal(released.candidate.remote.exact, true);

  await write(path.join(repo, 'BREAKING.md'), 'breaking\n');
  await commitAll(repo, 'feat(source)!: replace checkpoint schema');
  const breaking = await inspectSourcePublishReadiness(repo, { fetch: true });
  assert.equal(breaking.recommendation.level, 'major');
  assert.equal(breaking.recommendation.version, '2.0.0');

  // These replicas use a real local bare upstream and native Git operations.
  // A published immutable tag remains evidence, but must not override the
  // mutable checkout's repair blockers or route it straight into project apply.
  const replica = path.join(root, 'replica');
  await runGit(root, ['clone', remote, replica]);
  await runGit(replica, ['config', 'user.name', 'devrules release selftest']);
  await runGit(replica, ['config', 'user.email', 'release-selftest@example.invalid']);
  const failures = [];
  async function expectRepair(label, expectedRelation) {
    const beforeHead = (await runGit(replica, ['rev-parse', 'HEAD'])).stdout;
    const beforeTree = (await runGit(replica, ['write-tree'])).stdout;
    const beforeStatus = (await runGit(replica, ['status', '--porcelain=v1', '-z'], { trimOutput: false })).stdout;
    const observation = await inspectSourcePublishReadiness(replica, { fetch: true });
    console.log(JSON.stringify({ case: label, relation: observation.source.relation,
      status: observation.status, phase: observation.continuation.phase,
      tagExact: observation.candidate.remote.exact, blockers: observation.blockingReasons.length }));
    try {
      assert.equal(observation.source.relation, expectedRelation, label);
      assert.equal(observation.candidate.remote.exact, true, 'published tag remains independently verified');
      assert.equal(observation.status, 'blocked', label);
      assert.equal(observation.released, false, label);
      assert.equal(observation.readyForPush, false, label);
      assert.equal(observation.readyForTag, false, label);
      assert.ok(observation.blockingReasons.length > 0, label);
      assert.equal(observation.continuation.phase, 'source-repair', label);
      assert.equal(observation.continuation.blocksIndependentProjectWork, false, label);
      assert.equal(observation.continuation.authorityScope, 'routing-only', label);
    } catch (error) { failures.push({ label, message: error.message }); }
    assert.equal((await runGit(replica, ['rev-parse', 'HEAD'])).stdout, beforeHead, label);
    assert.equal((await runGit(replica, ['write-tree'])).stdout, beforeTree, label);
    assert.equal((await runGit(replica, ['status', '--porcelain=v1', '-z'], { trimOutput: false })).stdout,
      beforeStatus, 'readiness must not settle or edit the worktree');
  }

  await runGit(replica, ['switch', '-c', 'pending-merge']);
  await runGit(replica, ['commit', '--allow-empty', '-m', 'chore: fixture empty feature']);
  await runGit(replica, ['switch', 'main']);
  await runGit(replica, ['merge', '--no-ff', '--no-commit', 'pending-merge']);
  assert.equal((await runGit(replica, ['status', '--porcelain=v1'])).stdout, '');
  await expectRepair('unfinished clean merge on published tag', 'equal');
  await runGit(replica, ['merge', '--abort']);

  await runGit(replica, ['config', 'remote.origin.fetch', '+refs/heads/absent-fixture:refs/remotes/origin/absent-fixture']);
  await expectRepair('failed fetch with readable published tag', 'invalid');
  await runGit(replica, ['config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*']);

  // The original source already has the compatible/breaking test commit;
  // publishing only to the temporary bare fixture makes the replica behind.
  await runGit(repo, ['push', 'origin', 'main']);
  await expectRepair('behind upstream on published tag', 'behind');
  assert.deepEqual(failures, [], 'published tag must not override source repair blockers');

  // Repair the fixture through normal forward integration/publication, then
  // prove that a cleared blocker does not leave the continuation stuck.
  await runGit(replica, ['merge', '--ff-only', 'origin/main']);
  const repaired = await inspectSourcePublishReadiness(replica, { fetch: true });
  assert.equal(repaired.status, 'needs-release-preparation');
  assert.equal(repaired.continuation.phase, 'release-preparation');
  await writeReleaseMetadata(replica, '2.0.0', 3, '\n## [1.1.0] - 2026-07-31\n\n- Initial.\n');
  await commitAll(replica, 'chore(release): v2.0.0');
  const recoveredPush = await inspectSourcePublishReadiness(replica, { fetch: true });
  assert.equal(recoveredPush.status, 'ready-for-push');
  await runGit(replica, ['push', 'origin', 'main']);
  const recoveredTag = await inspectSourcePublishReadiness(replica, { fetch: true });
  assert.equal(recoveredTag.status, 'ready-for-tag');
  await runGit(replica, ['tag', '-a', 'v2.0.0', '-m', 'v2.0.0']);
  await runGit(replica, ['push', 'origin', 'v2.0.0']);
  const recovered = await inspectSourcePublishReadiness(replica, { fetch: true });
  assert.equal(recovered.status, 'released');
  assert.deepEqual(recovered.blockingReasons, []);
  assert.equal(recovered.continuation.phase, 'project-resumption');
  assert.equal(recovered.continuation.resumeRequiresFreshPreflight, true);
  assert.equal(recovered.continuation.sourceFingerprint, recovered.source.fingerprint);
  assert.equal(recovered.continuation.blocksIndependentProjectWork, false);
  assert.equal(recovered.continuation.authorityScope, 'routing-only');

  console.log('source release plan selftest: PASS (native Git lifecycle + 3 repair regressions + recovery)');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
