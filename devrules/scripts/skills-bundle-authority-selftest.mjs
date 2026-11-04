#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  buildSkillsBundleStatus,
  commandSkillsBundleAdopt,
  commandSkillsBundleBootstrap,
  commandSkillsBundleRegister,
  commandSkillsBundleSync,
} from './devrules-lib/skills-bundle-authority.mjs';

const execFileAsync = promisify(execFile);

async function runGit(repo, args) {
  await execFileAsync('git', ['-C', repo, ...args], { encoding: 'utf8' });
}

async function gitOutput(repo, args) {
  return (await execFileAsync('git', ['-C', repo, ...args], { encoding: 'utf8' })).stdout.trim();
}

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

function skillDocument(id, description, body) {
  return `---\nname: ${id}\ndescription: ${description}\n---\n\n# ${id}\n\n${body}\n`;
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-skills-bundle-'));
const repo = path.join(root, 'jax-skills');
const remoteRepo = path.join(root, 'jax-skills.remote.git');
const publisher = path.join(root, 'publisher');
const home = path.join(root, 'home');
const policyPath = path.join(root, 'policy.json');
const statePath = path.join(root, 'projection-state.json');
const skillId = 'short-story-writing';
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  DEVRULES_DEVICE_ID: 'bundle-selftest',
  DEVRULES_SKILLS_BUNDLE_REPO: repo,
  DEVRULES_SKILLS_BUNDLE_POLICY: policyPath,
  DEVRULES_SKILLS_BUNDLE_STATE: statePath,
  DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '',
};

try {
  await write(path.join(repo, 'skills', 'short-story', skillId, 'SKILL.md'), skillDocument(
    skillId,
    'Write Chinese commercial short stories.',
    'Canonical bundle source.',
  ));
  await write(path.join(repo, 'skills-manifest.json'), `${JSON.stringify({
    schemaVersion: 1,
    bundleId: 'jax-skills',
    repository: 'fixture/jax-skills',
    skills: [{
      id: skillId,
      domain: 'short-story',
      path: `skills/short-story/${skillId}`,
      surfaces: ['claude', 'codex', 'cursor'],
    }],
  }, null, 2)}\n`);
  await write(policyPath, `${JSON.stringify({
    schemaVersion: 1,
    bundleId: 'jax-skills',
    repository: 'fixture/jax-skills',
    accountRef: 'github:fixture',
    visibility: 'private',
    enforcement: 'required',
    manifestPath: 'skills-manifest.json',
    defaultSourceRelative: '.config/devrules/skill-sources/jax-skills',
    projectionMode: 'copy',
    authorityPolicy: 'bundle-only',
  }, null, 2)}\n`);

  const invalidSurfaceRepo = path.join(root, 'invalid-surface-bundle');
  await write(
    path.join(invalidSurfaceRepo, 'skills', 'fixture', 'invalid-surface-skill', 'SKILL.md'),
    skillDocument('invalid-surface-skill', 'Reject unsafe projection targets.', 'Invalid fixture.'),
  );
  await write(path.join(invalidSurfaceRepo, 'skills-manifest.json'), `${JSON.stringify({
    schemaVersion: 1,
    bundleId: 'jax-skills',
    repository: 'fixture/jax-skills',
    skills: [{
      id: 'invalid-surface-skill',
      domain: 'fixture',
      path: 'skills/fixture/invalid-surface-skill',
      surfaces: ['codex-project'],
    }],
  }, null, 2)}\n`);
  const invalidSurfaceStatus = await buildSkillsBundleStatus({
    env,
    policyPath,
    bundleRepo: invalidSurfaceRepo,
    statePath: path.join(root, 'invalid-surface-state.json'),
  });
  assert.ok(
    invalidSurfaceStatus.issues.some((issue) => (
      issue.kind === 'bundle-manifest-invalid'
      && /invalid skills bundle projection surface/.test(issue.message)
    )),
    `unsafe projection surface must fail closed: ${JSON.stringify(invalidSurfaceStatus.issues)}`,
  );

  await runGit(repo, ['init', '-b', 'main']);
  await runGit(repo, ['config', 'user.name', 'bundle-selftest']);
  await runGit(repo, ['config', 'user.email', 'bundle-selftest@example.invalid']);
  await runGit(repo, ['add', '.']);
  await runGit(repo, ['commit', '-m', 'Initial bundle']);
  await runGit(repo, ['remote', 'add', 'origin', 'https://github.com/fixture/jax-skills.git']);
  await execFileAsync('git', ['init', '--bare', '--initial-branch=main', remoteRepo], { encoding: 'utf8' });
  await runGit(repo, ['push', remoteRepo, 'main']);
  await runGit(repo, ['config', `url.file://${remoteRepo}.insteadOf`, 'https://github.com/fixture/jax-skills.git']);
  await runGit(repo, ['fetch', 'origin']);
  await runGit(repo, ['branch', '--set-upstream-to=origin/main', 'main']);

  const initial = await buildSkillsBundleStatus({ env, policyPath, bundleRepo: repo, statePath });
  assert.equal(initial.status, 'warn');
  assert.equal(initial.authority.remoteMatches, true);
  assert.equal(initial.authority.sourceState, 'remote-unchecked');
  assert.deepEqual(initial.skills[0].declaredSurfaces, ['claude', 'codex', 'cursor']);
  assert.deepEqual(
    initial.skills[0].projections.map((entry) => entry.surface).sort(),
    ['claude', 'codex', 'cursor'],
  );
  assert.ok(initial.skills[0].projections.every((entry) => entry.state === 'missing'));

  const applied = await commandSkillsBundleSync(
    { env, policyPath, bundleRepo: repo, statePath, fetch: true, apply: true },
    { output() {} },
  );
  assert.equal(applied.mode, 'applied');
  assert.equal(applied.status, 'pass', 'a fetched clean authority must remain pass after final local verification');
  assert.equal(applied.fetched, true);
  assert.equal(applied.authority.remoteFreshness, 'verified');
  assert.equal(applied.authority.sourceState, 'current');
  assert.equal(applied.authority.git.fetch.attempted, true, 'final verification must retain the fetch proof used before projection writes');
  const projection = path.join(home, '.claude', 'skills', skillId, 'SKILL.md');
  assert.match(await fs.readFile(projection, 'utf8'), /Canonical bundle source/);
  assert.match(await fs.readFile(path.join(home, '.codex', 'skills', skillId, 'SKILL.md'), 'utf8'), /Canonical bundle source/);
  assert.match(await fs.readFile(path.join(home, '.cursor', 'skills', skillId, 'SKILL.md'), 'utf8'), /Canonical bundle source/);
  const afterInitialSync = await buildSkillsBundleStatus({ env, policyPath, bundleRepo: repo, statePath });
  const afterInitialSkill = afterInitialSync.skills.find((entry) => entry.id === skillId);
  assert.ok(afterInitialSkill.projections.every((entry) => entry.baseDigest === afterInitialSkill.sourceDigest));

  const registeredSkill = 'zz-maintained-skill';
  await write(path.join(home, '.claude', 'skills', registeredSkill, 'SKILL.md'), skillDocument(
    registeredSkill,
    'A newly designated maintained Skill.',
    'Registered through the authority command.',
  ));
  const registered = await commandSkillsBundleRegister(
    { env, policyPath, bundleRepo: repo, statePath, fetch: true, apply: true, skill: registeredSkill, domain: 'short-story' },
    { output() {} },
  );
  assert.equal(registered.mode, 'applied');
  assert.match(await fs.readFile(path.join(repo, 'skills', 'short-story', registeredSkill, 'SKILL.md'), 'utf8'), /Registered through the authority command/);
  await runGit(repo, ['add', '.']);
  await runGit(repo, ['commit', '-m', 'Register newly designated Skill']);
  await runGit(repo, ['push', 'origin', 'main']);

  await write(projection, skillDocument(skillId, 'Write Chinese commercial short stories.', 'Local optimization.'));
  const drifted = await buildSkillsBundleStatus({ env, policyPath, bundleRepo: repo, statePath });
  assert.equal(drifted.status, 'fail');
  assert.equal(drifted.skills[0].projections[0].state, 'local-drift');
  const blocked = await commandSkillsBundleSync(
    { env, policyPath, bundleRepo: repo, statePath, apply: true },
    { output() {} },
  );
  assert.equal(blocked.mode, 'blocked');
  assert.match(await fs.readFile(projection, 'utf8'), /Local optimization/);

  const adopted = await commandSkillsBundleAdopt(
    { env, policyPath, bundleRepo: repo, statePath, skill: skillId, surface: 'claude', apply: true },
    { output() {} },
  );
  assert.equal(adopted.mode, 'applied');
  assert.match(await fs.readFile(path.join(repo, 'skills', 'short-story', skillId, 'SKILL.md'), 'utf8'), /Local optimization/);

  await runGit(repo, ['add', '.']);
  await runGit(repo, ['commit', '-m', 'Adopt reviewed local optimization']);
  await runGit(repo, ['push', remoteRepo, 'main']);
  await runGit(repo, ['fetch', 'origin']);
  await execFileAsync('git', ['clone', '--quiet', remoteRepo, publisher], { encoding: 'utf8' });
  await runGit(publisher, ['config', 'user.name', 'bundle-publisher']);
  await runGit(publisher, ['config', 'user.email', 'bundle-publisher@example.invalid']);

  await write(
    path.join(publisher, 'skills', 'short-story', skillId, 'SKILL.md'),
    skillDocument(skillId, 'Write Chinese commercial short stories.', 'Remote optimization.'),
  );
  await runGit(publisher, ['add', '.']);
  await runGit(publisher, ['commit', '-m', 'Publish remote optimization']);
  await runGit(publisher, ['push', 'origin', 'main']);

  const remoteAhead = await buildSkillsBundleStatus({ env, policyPath, bundleRepo: repo, statePath, fetch: true });
  assert.equal(remoteAhead.status, 'fail');
  assert.equal(remoteAhead.authority.sourceState, 'remote-ahead');
  assert.ok(remoteAhead.authority.git.behind > 0);
  const remoteAheadBlocked = await commandSkillsBundleSync(
    { env, policyPath, bundleRepo: repo, statePath, fetch: true },
    { output() {} },
  );
  assert.equal(remoteAheadBlocked.mode, 'blocked');
  assert.equal(remoteAheadBlocked.actions[0].action, 'pull-remote-fast-forward');
  assert.match(await fs.readFile(projection, 'utf8'), /Local optimization/);

  // The devrules policy's upstream checks gate adoption of a fetched commit.
  const basePolicy = JSON.parse(await fs.readFile(policyPath, 'utf8'));
  const withChecks = (script) => write(policyPath, `${JSON.stringify({
    ...basePolicy, upstreamVerification: { commands: [['node', '-e', script]], timeoutMs: 30000 },
  }, null, 2)}\n`);
  await withChecks('process.exit(1)');
  const headBeforeRejection = await gitOutput(repo, ['rev-parse', 'HEAD']);
  const rejected = await commandSkillsBundleSync(
    { env, policyPath, bundleRepo: repo, statePath, fetch: true, apply: true },
    { output() {} },
  );
  assert.equal(rejected.mode, 'blocked');
  assert.equal(rejected.status, 'fail');
  assert.equal(rejected.actions.at(-1).action, 'reject-upstream-authority');
  assert.equal(rejected.upstreamVerification.status, 'fail');
  assert.equal(await gitOutput(repo, ['rev-parse', 'HEAD']), headBeforeRejection, 'a failed upstream commit is not adopted');
  assert.match(await fs.readFile(projection, 'utf8'), /Local optimization/);
  assert.equal((await gitOutput(repo, ['worktree', 'list'])).split('\n').length, 1, 'the verification worktree is removed');
  await withChecks("process.exit(require('node:fs').existsSync('skills-manifest.json') ? 0 : 3)");

  const fastForwarded = await commandSkillsBundleSync(
    { env, policyPath, bundleRepo: repo, statePath, fetch: true, apply: true },
    { output() {} },
  );
  assert.equal(fastForwarded.mode, 'applied');
  assert.equal(fastForwarded.status, 'pass', 'a verified fast-forward must not become remote-unchecked after projection sync');
  assert.equal(fastForwarded.authority.remoteFreshness, 'verified');
  assert.equal(fastForwarded.authority.sourceState, 'current');
  assert.equal(fastForwarded.upstreamVerification.status, 'pass', 'the check ran inside the upstream commit tree');
  assert.match(await fs.readFile(projection, 'utf8'), /Remote optimization/);
  await write(policyPath, `${JSON.stringify(basePolicy, null, 2)}\n`);

  await write(projection, skillDocument(skillId, 'Write Chinese commercial short stories.', 'Unreviewed projection edit.'));
  const replaced = await commandSkillsBundleSync(
    { env, policyPath, bundleRepo: repo, statePath, fetch: true, apply: true, 'replace-local-drift': true },
    { output() {} },
  );
  assert.equal(replaced.mode, 'applied');
  assert.match(await fs.readFile(projection, 'utf8'), /Remote optimization/);

  await write(
    path.join(repo, 'skills', 'short-story', skillId, 'SKILL.md'),
    skillDocument(skillId, 'Write Chinese commercial short stories.', 'Unpublished local commit.'),
  );
  await runGit(repo, ['add', '.']);
  await runGit(repo, ['commit', '-m', 'Create local divergence']);
  await write(
    path.join(publisher, 'skills', 'short-story', skillId, 'SKILL.md'),
    skillDocument(skillId, 'Write Chinese commercial short stories.', 'Second remote commit.'),
  );
  await runGit(publisher, ['add', '.']);
  await runGit(publisher, ['commit', '-m', 'Create remote divergence']);
  await runGit(publisher, ['push', 'origin', 'main']);

  const diverged = await buildSkillsBundleStatus({ env, policyPath, bundleRepo: repo, statePath, fetch: true });
  assert.equal(diverged.status, 'fail');
  assert.equal(diverged.authority.sourceState, 'diverged');
  assert.ok(diverged.authority.git.ahead > 0);
  assert.ok(diverged.authority.git.behind > 0);
  const divergenceBlocked = await commandSkillsBundleSync(
    { env, policyPath, bundleRepo: repo, statePath, fetch: true, apply: true },
    { output() {} },
  );
  assert.equal(divergenceBlocked.mode, 'blocked');
  assert.match(await fs.readFile(projection, 'utf8'), /Remote optimization/);

  const bootstrapSource = path.join(root, 'bootstrap-source');
  const bootstrapRemote = path.join(root, 'bootstrap.remote.git');
  const bootstrapHome = path.join(root, 'bootstrap-home');
  const bootstrapRepo = path.join(bootstrapHome, '.config', 'devrules', 'skill-sources', 'jax-skills');
  const bootstrapPolicyPath = path.join(root, 'bootstrap-policy.json');
  const bootstrapStatePath = path.join(root, 'bootstrap-state.json');
  const bootstrapSkillId = 'bootstrap-check-skill';
  const bootstrapFixedRemote = 'https://github.com/biggameking/jax-skills.git';
  const bootstrapBinary = Buffer.from([0x00, 0x0d, 0x0a, 0xff, 0x01]);
  const bootstrapPortableText = new Map([
    ['data/matrix.csv', 'name,value\nalpha,1\n'],
    ['logs/command.log', 'started\ncompleted\n'],
    ['MANIFEST.sha256', 'abc123  SKILL.md\n'],
    ['templates/capture.cs', 'class Capture { }\n'],
    ['templates/capture.dart', 'void main() {}\n'],
    ['templates/capture.gd', 'extends Node\n'],
    ['templates/gitignore.template', '.build/\n'],
  ]);
  await write(path.join(bootstrapSource, 'skills', 'fixture', bootstrapSkillId, 'SKILL.md'), skillDocument(
    bootstrapSkillId,
    'Verify authority bootstrap behavior.',
    'Remote canonical source; projection content must never become authority.',
  ));
  for (const [relPath, content] of bootstrapPortableText) {
    await write(path.join(bootstrapSource, 'skills', 'fixture', bootstrapSkillId, relPath), content);
  }
  await write(path.join(bootstrapSource, 'skills', 'fixture', bootstrapSkillId, 'opaque.bin'), bootstrapBinary);
  await write(path.join(bootstrapSource, 'skills-manifest.json'), `${JSON.stringify({
    schemaVersion: 1,
    bundleId: 'jax-skills',
    repository: 'biggameking/jax-skills',
    skills: [{ id: bootstrapSkillId, domain: 'fixture', path: `skills/fixture/${bootstrapSkillId}` }],
  }, null, 2)}\n`);
  await write(bootstrapPolicyPath, `${JSON.stringify({
    schemaVersion: 1,
    bundleId: 'jax-skills',
    repository: 'biggameking/jax-skills',
    accountRef: 'github:biggameking',
    visibility: 'private',
    enforcement: 'required',
    manifestPath: 'skills-manifest.json',
    defaultSourceRelative: '.config/devrules/skill-sources/jax-skills',
    projectionMode: 'copy',
    authorityPolicy: 'bundle-only',
  }, null, 2)}\n`);
  await runGit(bootstrapSource, ['init', '-b', 'main']);
  await runGit(bootstrapSource, ['config', 'user.name', 'bundle-bootstrap-selftest']);
  await runGit(bootstrapSource, ['config', 'user.email', 'bundle-bootstrap-selftest@example.invalid']);
  await runGit(bootstrapSource, ['add', '.']);
  await runGit(bootstrapSource, ['commit', '-m', 'Initial bootstrap authority']);
  await execFileAsync('git', ['init', '--bare', '--initial-branch=main', bootstrapRemote], { encoding: 'utf8' });
  await runGit(bootstrapSource, ['remote', 'add', 'origin', bootstrapFixedRemote]);
  await runGit(bootstrapSource, ['config', `url.file://${bootstrapRemote}.insteadOf`, bootstrapFixedRemote]);
  await runGit(bootstrapSource, ['push', 'origin', 'main']);
  const bootstrapEnv = {
    ...process.env,
    HOME: bootstrapHome,
    USERPROFILE: bootstrapHome,
    DEVRULES_DEVICE_ID: 'bundle-bootstrap-selftest',
    DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.file://${bootstrapRemote}.insteadOf`,
    GIT_CONFIG_VALUE_0: bootstrapFixedRemote,
  };
  await write(path.join(bootstrapHome, '.claude', 'skills', bootstrapSkillId, 'SKILL.md'), skillDocument(
    bootstrapSkillId,
    'Local projection candidate.',
    'This local projection must not be imported during bootstrap.',
  ));
  const bootstrapDryRun = await commandSkillsBundleBootstrap(
    { env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath },
    { output() {} },
  );
  assert.equal(bootstrapDryRun.mode, 'dry-run');
  await assert.rejects(fs.lstat(bootstrapRepo), { code: 'ENOENT' });

  const bootstrapApplied = await commandSkillsBundleBootstrap(
    { env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath, apply: true },
    { output() {} },
  );
  assert.equal(bootstrapApplied.mode, 'applied');
  assert.equal(bootstrapApplied.authority.repository, 'biggameking/jax-skills');
  assert.equal(bootstrapApplied.authority.manifestPath, path.join(bootstrapRepo, 'skills-manifest.json'));
  assert.match(await fs.readFile(path.join(bootstrapRepo, 'skills', 'fixture', bootstrapSkillId, 'SKILL.md'), 'utf8'), /Remote canonical source/);
  const bootstrapCurrent = await commandSkillsBundleBootstrap(
    { env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath, apply: true },
    { output() {} },
  );
  assert.equal(bootstrapCurrent.mode, 'current', 'repeated bootstrap must be idempotent');

  const projectionPath = path.join(bootstrapHome, '.claude', 'skills', bootstrapSkillId);
  const portableTextPaths = ['SKILL.md', ...bootstrapPortableText.keys()];
  const baselineBeforeText = new Map();
  for (const relPath of portableTextPaths) {
    const authorityBytes = await fs.readFile(path.join(bootstrapRepo, 'skills', 'fixture', bootstrapSkillId, relPath));
    const projectionBytes = Buffer.from(authorityBytes.toString('utf8').replace(/\r\n?/g, '\n').replaceAll('\n', '\r\n'));
    await write(path.join(projectionPath, relPath), projectionBytes);
    baselineBeforeText.set(relPath, projectionBytes);
  }
  await fs.writeFile(path.join(projectionPath, 'opaque.bin'), bootstrapBinary);
  const baselineBeforeBinary = await fs.readFile(path.join(projectionPath, 'opaque.bin'));
  const baselineSync = await commandSkillsBundleSync(
    { env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath, fetch: false, apply: true },
    { output() {} },
  );
  assert.equal(baselineSync.mode, 'current', `semantic-equivalent first projection must not be rewritten: ${JSON.stringify(baselineSync)}`);
  for (const [relPath, expected] of baselineBeforeText) {
    assert.deepEqual(await fs.readFile(path.join(projectionPath, relPath)), expected,
      `semantic-equivalent ${relPath} must not be rewritten`);
  }
  assert.deepEqual(await fs.readFile(path.join(projectionPath, 'opaque.bin')), baselineBeforeBinary);
  const baselineStatus = await buildSkillsBundleStatus({ env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath });
  const baselineSkillStatus = baselineStatus.skills.find((entry) => entry.id === bootstrapSkillId);
  assert.equal(baselineSkillStatus.projections.find((entry) => entry.surface === 'claude').state, 'current');
  const baselineState = JSON.parse(await fs.readFile(bootstrapStatePath, 'utf8'));
  const baselineRecord = Object.values(baselineState.projections).find((entry) => entry.skillId === bootstrapSkillId && entry.surface === 'claude');
  assert.equal(baselineRecord.baseDigest, baselineSkillStatus.sourceDigest, 'first semantic match must record the managed base digest');

  await fs.writeFile(path.join(projectionPath, 'opaque.bin'), Buffer.from([0x00, 0x0a, 0xff, 0x01]));
  const binaryDriftStatus = await buildSkillsBundleStatus({ env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath });
  assert.equal(binaryDriftStatus.skills.find((entry) => entry.id === bootstrapSkillId).projections.find((entry) => entry.surface === 'claude').state, 'local-drift', 'binary EOL-like bytes must remain raw-byte sensitive');
  await fs.writeFile(path.join(projectionPath, 'opaque.bin'), baselineBeforeBinary);

  await runGit(bootstrapRepo, ['config', `url.file://${bootstrapRemote}.insteadOf`, bootstrapFixedRemote]);
  const bootstrapPublisher = path.join(root, 'bootstrap-publisher');
  await execFileAsync('git', ['clone', '--quiet', bootstrapRemote, bootstrapPublisher], { encoding: 'utf8' });
  await runGit(bootstrapPublisher, ['config', 'user.name', 'bundle-bootstrap-publisher']);
  await runGit(bootstrapPublisher, ['config', 'user.email', 'bundle-bootstrap-publisher@example.invalid']);
  const updatedAuthoritySkill = skillDocument(
    bootstrapSkillId,
    'Verify authority bootstrap behavior.',
    'Remote canonical source after a real authority update.',
  ).replace(/\r\n?/g, '\n').replaceAll('\n', '\r\n');
  await write(path.join(bootstrapPublisher, 'skills', 'fixture', bootstrapSkillId, 'SKILL.md'), updatedAuthoritySkill);
  await write(path.join(bootstrapPublisher, 'skills', 'fixture', bootstrapSkillId, 'opaque.bin'), bootstrapBinary);
  await runGit(bootstrapPublisher, ['add', '.']);
  await runGit(bootstrapPublisher, ['commit', '-m', 'Update bootstrap authority']);
  await runGit(bootstrapPublisher, ['push', 'origin', 'main']);
  await runGit(bootstrapRepo, ['fetch', 'origin']);
  await runGit(bootstrapRepo, ['merge', '--ff-only', 'origin/main']);
  const staleStatus = await buildSkillsBundleStatus({ env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath });
  assert.equal(staleStatus.skills.find((entry) => entry.id === bootstrapSkillId).projections.find((entry) => entry.surface === 'claude').state, 'stale', 'authority update must classify unchanged projection as stale');
  const updatedSync = await commandSkillsBundleSync(
    { env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath, fetch: false, apply: true },
    { output() {} },
  );
  assert.equal(updatedSync.mode, 'applied');
  const updatedProjectionSkill = await fs.readFile(path.join(projectionPath, 'SKILL.md'));
  const updatedCanonicalSkill = await fs.readFile(path.join(bootstrapRepo, 'skills', 'fixture', bootstrapSkillId, 'SKILL.md'));
  assert.match(updatedProjectionSkill.toString('utf8'), /after a real authority update/);
  assert.deepEqual(updatedProjectionSkill, updatedCanonicalSkill,
    'an authority update must project the canonical checkout bytes on every platform');
  const updatedStatus = await buildSkillsBundleStatus({ env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: bootstrapRepo, statePath: bootstrapStatePath });
  const updatedSkillStatus = updatedStatus.skills.find((entry) => entry.id === bootstrapSkillId);
  assert.equal(updatedSkillStatus.projections.find((entry) => entry.surface === 'claude').state, 'current');
  const updatedState = JSON.parse(await fs.readFile(bootstrapStatePath, 'utf8'));
  const updatedRecord = Object.values(updatedState.projections).find((entry) => entry.skillId === bootstrapSkillId && entry.surface === 'claude');
  assert.ok(updatedRecord, `updated projection baseline missing: ${JSON.stringify({ updatedSync, updatedState })}`);
  assert.equal(updatedRecord.baseDigest, updatedSkillStatus.sourceDigest);

  const emptyTarget = path.join(root, 'empty-target');
  await fs.mkdir(emptyTarget, { recursive: true });
  const emptyTargetApplied = await commandSkillsBundleBootstrap(
    { env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: emptyTarget, statePath: path.join(root, 'empty-target-state.json'), apply: true },
    { output() {} },
  );
  assert.equal(emptyTargetApplied.mode, 'applied', 'an explicitly empty target is safe to bootstrap');

  const occupiedTarget = path.join(root, 'occupied-target');
  const occupiedMarker = path.join(occupiedTarget, 'do-not-overwrite.txt');
  await write(occupiedMarker, 'preserve this directory\n');
  const occupiedBootstrap = await commandSkillsBundleBootstrap(
    { env: bootstrapEnv, policyPath: bootstrapPolicyPath, bundleRepo: occupiedTarget, statePath: path.join(root, 'occupied-target-state.json'), apply: true },
    { output() {} },
  );
  assert.equal(occupiedBootstrap.mode, 'blocked', 'a non-empty target must not be replaced');
  assert.equal(await fs.readFile(occupiedMarker, 'utf8'), 'preserve this directory\n');

  const failedTarget = path.join(root, 'failed-target');
  const failedEnv = {
    ...bootstrapEnv,
    GIT_CONFIG_VALUE_0: `file://${path.join(root, 'missing-bootstrap.remote.git')}`,
  };
  const failedBootstrap = await commandSkillsBundleBootstrap(
    { env: failedEnv, policyPath: bootstrapPolicyPath, bundleRepo: failedTarget, statePath: path.join(root, 'failed-target-state.json'), apply: true },
    { output() {} },
  );
  assert.equal(failedBootstrap.mode, 'blocked');
  await assert.rejects(fs.lstat(failedTarget), { code: 'ENOENT' });
  assert.equal((await fs.readdir(root)).some((entry) => entry.includes('failed-target.bootstrap-')), false, 'failed bootstrap must leave no temporary clone');

  const autoHome = path.join(root, 'auto-home');
  const autoRepo = path.join(autoHome, '.config', 'devrules', 'skill-sources', 'jax-skills');
  const autoSync = await commandSkillsBundleSync(
    {
      env: { ...bootstrapEnv, HOME: autoHome, USERPROFILE: autoHome },
      policyPath: bootstrapPolicyPath,
      bundleRepo: autoRepo,
      statePath: path.join(root, 'auto-sync-state.json'),
      fetch: false,
      apply: true,
    },
    { output() {} },
  );
  assert.equal(autoSync.mode, 'applied', 'sync must bootstrap a missing authority before projection');
  assert.equal(autoSync.bootstrap?.mode, 'applied');
  assert.match(await fs.readFile(path.join(autoHome, '.claude', 'skills', bootstrapSkillId, 'SKILL.md'), 'utf8'), /Remote canonical source/);
  const autoSyncAgain = await commandSkillsBundleSync(
    {
      env: { ...bootstrapEnv, HOME: autoHome, USERPROFILE: autoHome },
      policyPath: bootstrapPolicyPath,
      bundleRepo: autoRepo,
      statePath: path.join(root, 'auto-sync-state.json'),
      fetch: false,
      apply: true,
    },
    { output() {} },
  );
  assert.equal(autoSyncAgain.mode, 'current', 'repeated sync must not reclone or rewrite current projections');

  console.log('skills bundle authority selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
