#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { inspectArtifactTree, validateArtifactCleanupAction, gitTrackingStatus, projectArtifactSpecs } from './devrules-lib/idle-artifact-safety.mjs';
import { collectProjectArtifactKind, collectRustTargets, collectGradleBuilds } from './devrules-lib/idle-resource-project-artifacts.mjs';
import { buildArtifactActions } from './devrules-lib/idle-resource-artifact-actions.mjs';

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-artifact-boundary-'));
const nowMs = Date.parse('2026-09-21T00:00:00Z');
const old = new Date(nowMs - 80 * 86400000);
const git = (root, args) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
async function fixture(name, directory = 'target', marker = 'Cargo.toml', registered = true) {
  const project = path.join(temp, name), target = path.join(project, directory), leaf = path.join(target, 'output.bin');
  await fs.mkdir(target, { recursive: true });
  await fs.writeFile(path.join(project, marker), 'fixture');
  await fs.writeFile(leaf, 'preserve output');
  await fs.utimes(leaf, old, old); await fs.utimes(target, old, old);
  if (registered) git(project, ['init', '--quiet']);
  return { project, target, leaf, directory };
}
async function actionFor(fixture, kind = 'rustTarget.remove') {
  return { kind, path: fixture.target, project: fixture.project, observedIdentity: (await inspectArtifactTree(fixture.target)).identity };
}
async function testLegacyArtifactRevalidation(root) {
  const project = path.join(root, 'artifact-project');
  const target = path.join(project, 'target');
  const leaf = path.join(target, 'debug', 'artifact.bin');
  await fs.mkdir(path.dirname(leaf), { recursive: true });
  await fs.writeFile(path.join(project, 'Cargo.toml'), '[package]\nname = "fixture"\n', 'utf8');
  await fs.writeFile(leaf, 'artifact', 'utf8');
  const old = new Date('2020-01-01T00:00:00.000Z');
  await fs.utimes(leaf, old, old);
  await fs.utimes(path.dirname(leaf), old, old);
  await fs.utimes(target, old, old);
  execFileSync('git', ['-C', project, 'init', '--quiet'], { stdio: 'ignore' });
  const observed = await inspectArtifactTree(target);
  assert.equal(observed.available, true);
  const action = {
    kind: 'rustTarget.remove',
    path: target,
    project,
    observedIdentity: observed.identity,
  };
  const safe = await validateArtifactCleanupAction(action, {
    idleDays: 60,
    nowMs: Date.parse('2026-07-20T00:00:00.000Z'),
  });
  assert.equal(safe.safe, true);

  const recent = new Date('2026-07-19T00:00:00.000Z');
  await fs.utimes(leaf, recent, recent);
  const changed = await validateArtifactCleanupAction(action, {
    idleDays: 60,
    nowMs: Date.parse('2026-07-20T00:00:00.000Z'),
  });
  assert.equal(changed.safe, false, 'deep tree activity after planning must block deletion');
  assert.match(changed.reason, /changed after planning/);

  const webProject = path.join(root, 'web-project');
  const webTarget = path.join(webProject, 'dist');
  const webLeaf = path.join(webTarget, 'bundle.js');
  await fs.mkdir(webTarget, { recursive: true });
  await fs.writeFile(path.join(webProject, 'package.json'), '{"private":true}\n', 'utf8');
  execFileSync('git', ['-C', webProject, 'init', '--quiet'], { stdio: 'ignore' });
  await fs.writeFile(webLeaf, 'bundle', 'utf8');
  await fs.utimes(webLeaf, old, old);
  await fs.utimes(webTarget, old, old);
  const webObserved = await inspectArtifactTree(webTarget);
  const webAction = {
    kind: 'webBuild.remove',
    path: webTarget,
    project: webProject,
    gitTracked: false,
    gitCheckAvailable: true,
    observedIdentity: webObserved.identity,
  };
  const webSafe = await validateArtifactCleanupAction(webAction, {
    idleDays: 60,
    nowMs: Date.parse('2026-07-20T00:00:00.000Z'),
  });
  assert.equal(webSafe.safe, true);
  const trackedWeb = await validateArtifactCleanupAction({ ...webAction, gitTracked: true }, {
    idleDays: 60,
    nowMs: Date.parse('2026-07-20T00:00:00.000Z'),
  });
  assert.equal(trackedWeb.safe, false);
  assert.match(trackedWeb.reason, /tracked by Git/);
}

const validate = (action, options = {}) => validateArtifactCleanupAction(action, { idleDays: 60, nowMs, ...options });
try {
  await testLegacyArtifactRevalidation(temp);
  const rust = await fixture('rust'); const action = await actionFor(rust);
  assert.equal((await validate(action)).safe, true);
  for (const idleDays of [undefined, NaN, Infinity, -1, 0, '60', 'invalid']) {
    assert.equal((await validate(action, { idleDays })).safe, false);
    await assert.rejects(collectProjectArtifactKind([rust.project], idleDays, action.kind, { nowMs }), /positive finite/);
  }
  for (const clock of [NaN, Infinity, '1789948800000', 9e20]) assert.equal((await validate(action, { nowMs: clock })).safe, false);
  assert.equal((await validate(action, { idleDays: 60.5 })).safe, true);
  for (const invalid of [null, {}, { ...action, path: 'target' }, { ...action, project: '' }]) assert.equal((await validate(invalid)).safe, false);
  const alias = path.join(temp, 'alias'); await fs.symlink(rust.project, alias);
  const aliasAction = { ...action, project: alias, path: path.join(alias, 'target') };
  assert.equal((await validate(aliasAction)).safe, false);
  assert.deepEqual(await collectRustTargets([alias], 60), []);
  // A legitimate platform ancestor alias (for example macOS /var) need not be rejected.
  const physicalProject = await fs.realpath(rust.project);
  assert.equal((await validate({ ...action, project: physicalProject, path: path.join(physicalProject, 'target') })).safe, true);
  const escaped = await fixture('escaped');
  await fs.rm(escaped.target, { recursive: true }); await fs.symlink(rust.target, escaped.target);
  assert.equal((await validate(await actionFor(escaped))).safe, false);
  const markerLink = await fixture('marker-link');
  await fs.rm(path.join(markerLink.project, 'Cargo.toml')); await fs.symlink(path.join(rust.project, 'Cargo.toml'), path.join(markerLink.project, 'Cargo.toml'));
  assert.equal((await validate(await actionFor(markerLink))).safe, false);
  const found = await collectRustTargets([rust.project, rust.project, temp], 60);
  assert.equal(found.filter(item => item.path === rust.target).length, 1, 'overlapping and repeated roots yield one candidate');
  assert.equal(found.some(item => item.path === escaped.target || item.project === markerLink.project), false);
  assert.equal(found[0].gitTracked, false); assert.equal(found[0].gitCheckAvailable, true);

  for (const kind of ['rustTarget.remove', 'swiftBuild.remove', 'gradleBuild.remove', 'webBuild.remove', 'frontendCache.remove']) {
    const spec = projectArtifactSpecs(kind)[0];
    assert.equal(spec.requiresGitCheck, true);
    const f = await fixture(kind, spec.directory, spec.markers[0]); const a = await actionFor(f, kind);
    assert.equal((await validate(a)).safe, true);
    git(f.project, ['add', `${f.directory}/output.bin`]);
    assert.equal((await validate(a)).safe, false, `${kind} must preserve staged-only tracked descendants`);
    assert.deepEqual(await collectProjectArtifactKind([f.project], 60, kind), []);
    assert.equal((await fs.readFile(f.leaf, 'utf8')), 'preserve output');
    const nonRepo = await fixture(`non-repo-${kind}`, spec.directory, spec.markers[0], false);
    assert.equal((await validate(await actionFor(nonRepo, kind))).safe, false);
  }
  const ignored = await fixture('ignored'); await fs.writeFile(path.join(ignored.project, '.gitignore'), 'target/\n');
  assert.equal((await validate(await actionFor(ignored))).safe, true);
  // A real linked worktree and an untracked generated directory remain supported.
  git(ignored.project, ['add', 'Cargo.toml', '.gitignore']);
  git(ignored.project, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'fixture']);
  const worktree = path.join(temp, 'linked'); git(ignored.project, ['worktree', 'add', '--quiet', '--detach', worktree]);
  await fs.mkdir(path.join(worktree, 'target')); await fs.writeFile(path.join(worktree, 'target', 'output.bin'), 'generated');
  await fs.utimes(path.join(worktree, 'target', 'output.bin'), old, old); await fs.utimes(path.join(worktree, 'target'), old, old);
  assert.equal((await validate(await actionFor({ project: worktree, target: path.join(worktree, 'target') }))).safe, true);

  for (const result of [{ code: 1, stdout: Buffer.alloc(0) }, { code: 0, error: new Error('timeout'), stdout: Buffer.alloc(0) },
    { code: 0, error: new Error('maxBuffer'), stdout: Buffer.from('partial') }]) {
    assert.equal((await gitTrackingStatus(rust.project, 'target', { runCapture: async () => result })).available, false);
  }
  const captureOptions = [];
  const sampled = await gitTrackingStatus(rust.project, 'target', { runCapture: async (_root, args, options) => {
    captureOptions.push({ args, options });
    return { code: 0, stdout: args.includes('rev-parse') ? Buffer.from(`${physicalProject}\n`) : Buffer.from('target/ \0') };
  } });
  assert.equal(sampled.tracked, true, 'even whitespace filenames are tracked evidence');
  assert.equal(captureOptions.length, 2);
  assert.ok(captureOptions.every(({ args, options }) => options.timeout === 15000 && options.maxBuffer === 65536
    && args.includes('--literal-pathspecs') && args.includes('core.fsmonitor=false')));
  assert.equal(Object.hasOwn(captureOptions[0].options.env, 'GIT_INDEX_FILE'), false);
  assert.equal(Object.hasOwn(captureOptions[0].options.env, 'GIT_DIR'), false);
  let queries = 0;
  assert.equal((await gitTrackingStatus(rust.project, '../target', { runCapture: async () => { queries += 1; } })).available, false);
  assert.equal(queries, 0);
  const outsideRoot = await gitTrackingStatus(rust.project, 'target', { runCapture: async () => ({ code: 0, stdout: Buffer.from(`${ignored.project}\n`) }) });
  assert.equal(outsideRoot.available, false, 'Git evidence from an unrelated physical working tree cannot authorize cleanup');

  const hybrid = await fixture('hybrid', 'build', 'build.gradle'); await fs.writeFile(path.join(hybrid.project, 'package.json'), '{}');
  const gradle = await collectGradleBuilds([hybrid.project], 60);
  const web = await collectProjectArtifactKind([hybrid.project], 60, 'webBuild.remove');
  const actions = buildArtifactActions({ gradleBuilds: gradle, webBuilds: web, idleDays: 60, formatBytes: String });
  assert.equal(actions.length, 1, 'one build directory matching two language families is not double-counted');
  assert.equal(actions[0].bytes, (await inspectArtifactTree(hybrid.target)).bytes);
  assert.deepEqual(buildArtifactActions({ gradleBuilds: gradle, webBuilds: web.map(item => ({ ...item, observedIdentity: { ...item.observedIdentity, ino: -1 } })),
    idleDays: 60, formatBytes: String }), [], 'conflicting observations cannot pick an arbitrary snapshot');
  const recent = new Date(nowMs - 86400000); await fs.utimes(rust.leaf, recent, recent);
  assert.equal((await validate(action)).safe, false, 'deep tree changes after planning remain protected');
  assert.deepEqual(await collectRustTargets([rust.project], 60), []);
} finally { await fs.rm(temp, { recursive: true, force: true }); }
console.log('idle artifact boundary selftest: PASS (temporary fixtures only, no real cleanup)');
