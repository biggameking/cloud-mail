#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  readSkillsManifest,
  reconcileMaintainedSkillsManifest,
} from './devrules-lib/skills-manifest.mjs';
import { reconcileMaintainedSkillGovernance } from './devrules-lib/skills-maintained-governance.mjs';
import { reconcileDefaultSkillProfiles } from './devrules-lib/skills-profiles.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

async function writeSkill(root, skillId, description) {
  await write(
    path.join(root, skillId, 'SKILL.md'),
    `---\nname: ${skillId}\ndescription: ${description}\n---\n\n# ${skillId}\n`,
  );
}

async function runJson(args, env) {
  const { stdout } = await execFileAsync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    env,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

async function runGit(repo, args) {
  await execFileAsync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
}

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-maintained-governance-'));
try {
  const home = path.join(tempRoot, 'home');
  const authorityRoot = path.join(home, '.claude', 'skills');
  const bundleRepo = path.join(tempRoot, 'jax-skills');
  const projectRoot = path.join(tempRoot, 'project');
  const profileStatePath = path.join(tempRoot, 'profile-state.json');
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    DEVRULES_DEVICE_ID: 'maintained-governance-test',
    DEVRULES_SKILLS_ROOT: authorityRoot,
    DEVRULES_SKILLS_BUNDLE_REPO: bundleRepo,
    DEVRULES_SKILLS_BUNDLE_POLICY: path.join(TEMPLATE_ROOT, 'registry', 'skills-bundle-authority.json'),
    DEVRULES_SKILLS_PROFILE_STATE: profileStatePath,
    DEVRULES_SKILLS_PROFILE_BACKUP_ROOT: path.join(tempRoot, 'profile-backups'),
    DEVRULES_SKILLS_TRANSACTION_ROOT: path.join(tempRoot, 'profile-transactions'),
    DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '',
    DEVRULES_PROJECT_ROOT: projectRoot,
    DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT,
  };
  const options = {
    env,
    deviceId: env.DEVRULES_DEVICE_ID,
    projectRoot,
    statePath: profileStatePath,
    bundleRepo,
    policyPath: env.DEVRULES_SKILLS_BUNDLE_POLICY,
  };

  await writeSkill(authorityRoot, 'stable-local', 'Unrelated local authority Skill.');
  await writeSkill(authorityRoot, 'maintained-existing', 'Maintained Skill before an update.');
  await writeSkill(authorityRoot, 'reference-ui-reproduction', 'Existing user-selected UI reproduction Skill.');
  await runJson(['skills', 'manifest', 'seal', '--apply', '--json'], env);

  await writeSkill(authorityRoot, 'maintained-existing', 'Maintained Skill after a verified update.');
  await writeSkill(
    authorityRoot,
    'visual-style-reconstruction',
    'Reverse authorized image, UI, and game-art references into reusable Style DNA.',
  );
  const reconciled = await reconcileMaintainedSkillsManifest({
    ...options,
    apply: true,
    managedSkillIds: ['maintained-existing', 'visual-style-reconstruction'],
    provenanceLocator: 'https://github.com/biggameking/jax-skills.git',
    provenanceRef: '1111111111111111111111111111111111111111',
  });
  assert.equal(reconciled.status, 'pass');
  assert.equal(reconciled.mode, 'applied');
  let manifest = (await readSkillsManifest(authorityRoot)).manifest;
  const visual = manifest.skills.find((skill) => skill.skillId === 'visual-style-reconstruction');
  assert.equal(visual.trust.status, 'review', 'new maintained content must never gain implicit trust');
  assert.deepEqual(visual.provenance, {
    kind: 'git',
    locator: 'https://github.com/biggameking/jax-skills.git',
    ref: '1111111111111111111111111111111111111111',
  });
  assert.equal(
    manifest.skills.find((skill) => skill.skillId === 'stable-local').provenance.kind,
    'unknown',
    'unrelated provenance must remain byte-semantically untouched',
  );

  const stablePath = path.join(authorityRoot, 'stable-local', 'SKILL.md');
  const stableBody = await fs.readFile(stablePath, 'utf8');
  const manifestPath = path.join(authorityRoot, '.devrules', 'manifest.json');
  const manifestBeforeBlockedAttempt = await fs.readFile(manifestPath, 'utf8');
  await write(stablePath, `${stableBody}\nExternal sync changed this unrelated Skill.\n`);
  const blocked = await reconcileMaintainedSkillsManifest({
    ...options,
    apply: true,
    managedSkillIds: ['maintained-existing', 'visual-style-reconstruction'],
    provenanceLocator: 'https://github.com/biggameking/jax-skills.git',
    provenanceRef: '2222222222222222222222222222222222222222',
  });
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.blockedSkillId, 'stable-local');
  assert.equal(await fs.readFile(manifestPath, 'utf8'), manifestBeforeBlockedAttempt);
  await write(stablePath, stableBody);

  const profilesPath = path.join(authorityRoot, '.devrules', 'profiles.json');
  const existingProfiles = {
    schemaVersion: 1,
    profiles: [
      {
        name: 'core',
        description: 'User-preserved core profile.',
        extends: [],
        skills: ['stable-local'],
      },
      {
        name: 'ui-reproduction',
        description: 'User-preserved UI profile.',
        extends: ['core'],
        skills: ['reference-ui-reproduction'],
      },
    ],
  };
  await write(profilesPath, `${JSON.stringify(existingProfiles, null, 2)}\n`);
  const migrated = await reconcileDefaultSkillProfiles({ ...options, apply: true });
  assert.equal(migrated.mode, 'applied');
  assert.deepEqual(migrated.changedProfiles, ['ui-reproduction']);
  let migratedProfiles = JSON.parse(await fs.readFile(profilesPath, 'utf8'));
  let uiProfile = migratedProfiles.profiles.find((profile) => profile.name === 'ui-reproduction');
  assert.equal(uiProfile.description, 'User-preserved UI profile.');
  assert.deepEqual(uiProfile.skills, ['reference-ui-reproduction', 'visual-style-reconstruction']);

  const optedOutProfiles = structuredClone(migratedProfiles);
  optedOutProfiles.profiles.find((profile) => profile.name === 'ui-reproduction').skills = ['reference-ui-reproduction'];
  await write(profilesPath, `${JSON.stringify(optedOutProfiles, null, 2)}\n`);
  const afterOptOut = await reconcileDefaultSkillProfiles({ ...options, apply: true });
  assert.equal(afterOptOut.mode, 'current', 'an applied migration must not re-add a Skill the user later removes');
  migratedProfiles = JSON.parse(await fs.readFile(profilesPath, 'utf8'));
  assert.deepEqual(
    migratedProfiles.profiles.find((profile) => profile.name === 'ui-reproduction').skills,
    ['reference-ui-reproduction'],
  );

  // Explicitly opt back in so activation can prove bundle copies stay outside
  // profile-owned symlink and backup state.
  await write(profilesPath, `${JSON.stringify({
    schemaVersion: 1,
    profiles: migratedProfiles.profiles.map((profile) => (
      profile.name === 'ui-reproduction'
        ? { ...profile, skills: ['reference-ui-reproduction', 'visual-style-reconstruction'] }
        : profile
    )),
  }, null, 2)}\n`);
  await write(path.join(bundleRepo, 'skills-manifest.json'), `${JSON.stringify({
    schemaVersion: 1,
    bundleId: 'jax-skills',
    repository: 'biggameking/jax-skills',
    skills: [{
      id: 'visual-style-reconstruction',
      domain: 'ui',
      path: 'skills/ui/visual-style-reconstruction',
      surfaces: ['claude', 'codex', 'cursor'],
      note: 'Maintained visual style Skill.',
    }],
  }, null, 2)}\n`);
  await runGit(bundleRepo, ['init', '-b', 'main']);
  await runGit(bundleRepo, ['config', 'user.name', 'DevRules Test']);
  await runGit(bundleRepo, ['config', 'user.email', 'devrules-test@example.invalid']);
  await runGit(bundleRepo, ['add', 'skills-manifest.json']);
  await runGit(bundleRepo, ['commit', '-m', 'test: seed maintained bundle']);
  await runGit(bundleRepo, ['remote', 'add', 'origin', 'https://github.com/biggameking/jax-skills.git']);
  const { stdout: bundleHead } = await execFileAsync('git', ['-C', bundleRepo, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  await runGit(bundleRepo, ['update-ref', 'refs/remotes/origin/main', bundleHead.trim()]);
  await runGit(bundleRepo, ['branch', '--set-upstream-to', 'origin/main', 'main']);
  const codexVisual = path.join(home, '.codex', 'skills', 'visual-style-reconstruction');
  await write(path.join(codexVisual, 'bundle-marker.txt'), 'bundle-owned-copy\n');
  const activation = await runJson([
    'skills', 'profile', 'activate',
    '--profiles', 'core,ui-reproduction',
    '--apply',
    '--json',
  ], env);
  assert(activation.activeSkills.includes('visual-style-reconstruction'));
  assert.deepEqual(activation.bundleManagedSkills, ['visual-style-reconstruction']);
  assert.equal((await fs.lstat(codexVisual)).isDirectory(), true);
  assert.equal((await fs.lstat(codexVisual)).isSymbolicLink(), false);
  assert.equal(await fs.readFile(path.join(codexVisual, 'bundle-marker.txt'), 'utf8'), 'bundle-owned-copy\n');
  const activeState = JSON.parse(await fs.readFile(profileStatePath, 'utf8'));
  assert.equal(
    Object.values(activeState.managedTargets).some((entry) => entry.skillId === 'visual-style-reconstruction'),
    false,
  );
  const audit = await runJson(['skills', 'profile', 'audit', '--json'], env);
  assert.equal(audit.status, 'active');
  assert.equal(audit.projection.issueCount, 0);
  const externalBundleWrite = path.join(bundleRepo, 'external-sync.tmp');
  await write(externalBundleWrite, 'uncommitted external sync byte\n');
  await assert.rejects(
    runJson(['skills', 'profile', 'audit', '--json'], env),
    /clean bundle clone equal to its declared upstream repository/,
  );
  await fs.unlink(externalBundleWrite);

  const governance = await reconcileMaintainedSkillGovernance({
    authority: {
      remoteMatches: true,
      remote: 'https://github.com/biggameking/jax-skills.git',
      git: {
        head: '3333333333333333333333333333333333333333',
        upstreamSha: '3333333333333333333333333333333333333333',
        ahead: 0,
        behind: 0,
        dirty: false,
      },
    },
    skills: [{ id: 'visual-style-reconstruction' }],
  }, { ...options, projectRoot: undefined, fetch: true, apply: true });
  assert.equal(governance.status, 'pass');
  assert.equal(governance.manifest.mode, 'applied');
  assert.equal(governance.profiles.mode, 'current');
  const withoutFreshFetch = await reconcileMaintainedSkillGovernance({
    authority: {
      remoteMatches: true,
      remote: 'https://github.com/biggameking/jax-skills.git',
      git: {
        head: '3333333333333333333333333333333333333333',
        upstreamSha: '3333333333333333333333333333333333333333',
        ahead: 0,
        behind: 0,
        dirty: false,
      },
    },
    skills: [{ id: 'visual-style-reconstruction' }],
  }, { ...options, projectRoot: undefined, fetch: false, apply: true });
  assert.equal(withoutFreshFetch.status, 'blocked');
  assert.match(withoutFreshFetch.reason, /fresh remote fetch/);

  manifest = (await readSkillsManifest(authorityRoot)).manifest;
  assert.equal(manifest.catalogDigest, reconciled.catalogDigest);
  assert.equal(
    manifest.skills.find((skill) => skill.skillId === 'visual-style-reconstruction').provenance.ref,
    '3333333333333333333333333333333333333333',
  );
  process.stdout.write('skills maintained governance selftest: PASS\n');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
