// Publication, parallel checkpoint/release and adapter privacy on temporary local remotes.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { executeFinalization } from './devrules-lib/finalization/executor.mjs';
import { inspectFinalizationGitState } from './devrules-lib/finalization/git-state.mjs';
import { planFinalization } from './devrules-lib/finalization/planner.mjs';
import { createFinalizationFixtureRepo as createRepo, finalizationFixtureManifest as manifest, fixtureGit as git } from './devrules-lib/finalization-selftest-fixtures.mjs';
import { readFinalizationRecord } from './devrules-lib/finalization/store.mjs';
import { applyProjectShowcase } from './devrules-lib/project-showcase/core.mjs';
import { genericShowcaseContent } from './project-showcase-test-support.mjs';

export async function publicationScenario(root) {
  const { repo, bare } = await createRepo(root, 'publication');
  git(repo, 'tag', '-a', 'v1.1.0-rc.1', '-m', 'release candidate');
  git(repo, 'push', 'origin', 'v1.1.0-rc.1');
  await fs.writeFile(path.join(repo, 'a.txt'), 'published feature\n');
  await fs.writeFile(path.join(repo, 'package.json'), `${JSON.stringify({ name: 'publication', version: '1.1.0' }, null, 2)}\n`);
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'publish-feature',
    paths: ['a.txt', 'package.json'],
    commitMessage: 'feat(publication): add published feature',
  }], {
    taskId: 'publication-finalization',
    release: { mode: 'auto', version: '1.1.0', tagMessage: 'Release v1.1.0' },
  });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  assert.equal(plan.release.groups[0].recommendedVersion, '1.1.0');
  await assert.rejects(() => executeFinalization(repo, input, {
    apply: true,
    push: true,
    converge: true,
    expectedPlanDigest: plan.planDigest,
  }), /converge is valid only/);
  const result = await executeFinalization(repo, input, {
    apply: true,
    push: true,
    expectedPlanDigest: plan.planDigest,
  });
  assert.equal(result.status, 'complete');
  assert.equal(result.publication.branch.status, 'verified');
  assert.equal(result.publication.tag.status, 'verified');
  assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), git(repo, 'rev-parse', 'HEAD'));
  assert.equal(git(bare, 'rev-parse', 'refs/tags/v1.1.0^{}'), git(repo, 'rev-parse', 'HEAD'));
}

export async function parallelDevrulesCheckpointScenario(root) {
  const { repo, bare } = await createRepo(root, 'parallel-devrules-checkpoint');
  await fs.mkdir(path.join(repo, 'workflows'), { recursive: true });
  await fs.writeFile(path.join(repo, 'workflows', 'devrules-finalization.md'), '# Fixture finalization workflow\n');
  await fs.writeFile(path.join(repo, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'example/devrules',
    version: '1.0.0',
    revision: 1,
    sourceRepository: 'https://example.invalid/devrules',
  }, null, 2)}\n`);
  git(repo, 'add', 'template.json', 'workflows/devrules-finalization.md');
  git(repo, 'commit', '-m', 'chore(finalize): configure devrules fixture');
  git(repo, 'push');
  await fs.writeFile(path.join(repo, 'a.txt'), 'parallel task feature\n');
  await fs.writeFile(path.join(repo, 'unrelated.txt'), 'parallel owner draft\n');
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'parallel-task-feature',
    paths: ['a.txt'],
    commitMessage: 'feat(parallel): finish owned task',
  }], {
    taskId: 'parallel-devrules-finalization',
    excludedPaths: ['unrelated.txt'],
    release: { mode: 'auto' },
  });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  assert.equal(plan.release.adapter, 'devrules-shared-template');
  assert.equal(plan.release.requestedMode, 'auto');
  assert.equal(plan.release.mode, 'checkpoint');
  assert.equal(plan.release.deferred, true);
  assert.equal(plan.release.decision, 'release-deferred-parallel-delta');
  assert.match(plan.release.deferredReason, /1 excluded delta unit/);
  assert.equal(plan.release.groups[0].recommendedVersion, '1.1.0');
  const result = await executeFinalization(repo, input, {
    apply: true,
    push: true,
    expectedPlanDigest: plan.planDigest,
  });
  assert.equal(result.status, 'complete');
  assert.equal(result.release.deferred, true);
  assert.equal(result.publication.branch.status, 'verified');
  assert.equal(result.publication.tag.status, 'not-applicable');
  assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), git(repo, 'rev-parse', 'HEAD'));
  assert.equal(git(repo, 'status', '--short'), 'M unrelated.txt');
  assert.throws(() => git(bare, 'rev-parse', '--verify', 'refs/tags/v1.1.0'));
}

export async function finalParallelDevrulesReleaseScenario(root) {
  const { repo, bare } = await createRepo(root, 'final-parallel-devrules-release');
  await fs.mkdir(path.join(repo, 'workflows'), { recursive: true });
  await fs.writeFile(path.join(repo, 'workflows', 'devrules-finalization.md'), '# Fixture finalization workflow\n');
  await fs.writeFile(path.join(repo, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'example/devrules',
    version: '1.0.0',
    revision: 1,
    sourceRepository: 'https://example.invalid/devrules',
  }, null, 2)}\n`);
  git(repo, 'add', 'template.json', 'workflows/devrules-finalization.md');
  git(repo, 'commit', '-m', 'chore(finalize): configure final release fixture');
  git(repo, 'push');
  await fs.writeFile(path.join(repo, 'prior-feature.txt'), 'previous parallel task\n');
  git(repo, 'add', 'prior-feature.txt');
  git(repo, 'commit', '-m', 'feat(previous): land earlier parallel task');
  git(repo, 'push');
  await fs.writeFile(path.join(repo, 'a.txt'), 'last parallel task fix\n');
  await fs.writeFile(path.join(repo, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'example/devrules',
    version: '1.1.0',
    revision: 2,
    sourceRepository: 'https://example.invalid/devrules',
  }, null, 2)}\n`);
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'last-parallel-task',
    paths: ['a.txt', 'template.json'],
    impact: 'fix',
    commitMessage: 'fix(parallel): finish final task and release metadata',
  }], {
    taskId: 'final-parallel-devrules-release',
    release: { mode: 'auto', version: '1.1.0', tagMessage: 'Release v1.1.0' },
  });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  assert.equal(plan.release.mode, 'auto');
  assert.equal(plan.release.deferred, false);
  assert.equal(plan.release.groups[0].taskLevel, 'patch');
  assert.equal(plan.release.groups[0].accumulatedLevel, 'minor');
  assert.equal(plan.release.groups[0].level, 'minor');
  assert.equal(plan.release.groups[0].recommendedVersion, '1.1.0');
  assert.match(
    plan.release.accumulated.recommendation.evidence.map(({ subject }) => subject).join('\n'),
    /feat\(previous\): land earlier parallel task/,
  );
  const result = await executeFinalization(repo, input, {
    apply: true,
    push: true,
    converge: true,
    expectedPlanDigest: plan.planDigest,
  }, {
    runDevrulesPreflight: async (repo) => ({
      status: 'pass',
      phase: 'pre-publication',
      releaseVerified: false,
      source: { commit: git(repo, 'rev-parse', 'HEAD') },
    }),
    runDevrulesAdapter: async () => ({ status: 'verified', receipts: [] }),
  });
  assert.equal(result.status, 'complete');
  assert.equal(result.publication.tag.status, 'verified');
  assert.equal(git(bare, 'rev-parse', 'refs/tags/v1.1.0^{}'), git(repo, 'rev-parse', 'HEAD'));
}

export async function devrulesAdapterPrivacyScenario(root) {
  const { repo, bare } = await createRepo(root, 'devrules-adapter-privacy');
  await fs.writeFile(path.join(repo, 'a.txt'), 'devrules adapter privacy feature\n');
  await fs.writeFile(path.join(repo, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'example/devrules',
    version: '1.1.0',
    revision: 2,
    sourceRepository: 'https://example.invalid/devrules',
  }, null, 2)}\n`);
  await fs.mkdir(path.join(repo, 'workflows'), { recursive: true });
  await fs.writeFile(path.join(repo, 'workflows', 'devrules-finalization.md'), '# Fixture finalization workflow\n');
  const state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'adapter-privacy-feature',
    paths: ['a.txt', 'template.json', 'workflows/devrules-finalization.md'],
    commitMessage: 'fix(finalize): redact adapter receipts',
    impact: 'fix',
  }], {
    taskId: 'adapter-privacy-finalization',
    release: { mode: 'auto', version: '1.1.0', tagMessage: 'Release v1.1.0' },
  });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  assert.equal(plan.release.adapter, 'devrules-shared-template');
  const result = await executeFinalization(repo, input, {
    apply: true,
    push: true,
    converge: true,
    expectedPlanDigest: plan.planDigest,
  }, {
    runDevrulesPreflight: async (repo) => ({
      status: 'pass',
      phase: 'pre-publication',
      releaseVerified: false,
      source: { commit: git(repo, 'rev-parse', 'HEAD') },
    }),
    runDevrulesAdapter: async () => ({
      status: 'verified',
      receipts: [{
        templateRoot: repo,
        runtimeTemplateRoot: path.join(repo, 'releases', 'v1.1.0'),
        nested: [{ sourcePath: path.join(repo, 'template.json') }],
      }],
    }),
  });
  assert.equal(result.status, 'complete');
  const serialized = JSON.stringify(result.publication.adapter);
  assert.doesNotMatch(serialized, new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(serialized, process.platform === 'win32' ? /<HOME>/ : /<ABSOLUTE_PATH>/);
  const stored = await readFinalizationRecord(repo, plan.transactionId);
  assert.equal(stored.status, 'complete');
  assert.equal(git(bare, 'rev-parse', 'refs/tags/v1.1.0^{}'), git(repo, 'rev-parse', 'HEAD'));
}

// A repository carrying a project showcase publishes it with the release: an
// automatic release is blocked until the page is reviewed and rebuilt for the
// planned version, then publishes normally.
export async function showcaseReleaseGateScenario(root) {
  const { repo, bare } = await createRepo(root, 'showcase-gate');
  const writeContent = (version) => fs.writeFile(path.join(repo, 'docs', 'showcase', 'content.json'), `${JSON.stringify(genericShowcaseContent({ version, evidence: 'a.txt' }), null, 2)}\n`);
  await fs.mkdir(path.join(repo, 'docs', 'showcase'), { recursive: true });
  await writeContent('1.0.0');
  const first = await applyProjectShowcase(repo, { identifiers: [] });
  assert.equal(first.status, 'pass', first.issues.join('\n'));
  git(repo, 'add', 'docs');
  git(repo, 'commit', '-m', 'docs(showcase): add page for v1.0.0');
  git(repo, 'push');

  await fs.writeFile(path.join(repo, 'a.txt'), 'released feature\n');
  await fs.writeFile(path.join(repo, 'package.json'), `${JSON.stringify({ name: 'showcase-gate', version: '1.1.0' }, null, 2)}\n`);
  let state = await inspectFinalizationGitState(repo);
  const release = { mode: 'auto', version: '1.1.0', tagMessage: 'Release v1.1.0' };
  const blocked = await planFinalization(repo, manifest(state, [{ id: 'feature', paths: ['a.txt', 'package.json'], commitMessage: 'feat(showcase-gate): release feature' }], { taskId: 'showcase-gate-blocked', release }));
  assert.notEqual(blocked.plan.status, 'ready');
  assert.match(blocked.plan.blockers.join('\n'), /project showcase: narrative was last reviewed for v1\.0\.0, but package\.json is v1\.1\.0/);

  await writeContent('1.1.0');
  const rebuilt = await applyProjectShowcase(repo, { identifiers: [] });
  assert.equal(rebuilt.status, 'pass', rebuilt.issues.join('\n'));
  state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{
    id: 'feature',
    paths: ['a.txt', 'package.json', 'docs/showcase/content.json', 'docs/showcase/index.html'],
    commitMessage: 'feat(showcase-gate): release feature with reviewed showcase',
  }], { taskId: 'showcase-gate-ready', release });
  const { plan } = await planFinalization(repo, input);
  assert.equal(plan.status, 'ready', plan.blockers.join('\n'));
  const result = await executeFinalization(repo, input, { apply: true, push: true, expectedPlanDigest: plan.planDigest });
  assert.equal(result.status, 'complete');
  assert.equal(git(bare, 'rev-parse', 'refs/tags/v1.1.0^{}'), git(repo, 'rev-parse', 'HEAD'));
}
