#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildSkillsBundleStatus, commandSkillsBundleAdopt } from './devrules-lib/skills-bundle-authority.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-bundle-adopt-authority-'));
const repo = path.join(root, 'bundle');
const home = path.join(root, 'home');
const policyPath = path.join(root, 'policy.json');
const statePath = path.join(root, 'state.json');
const skillId = 'authority-fixture';
const canonical = path.join(repo, 'skills/fixture', skillId, 'SKILL.md');
const projection = path.join(home, '.codex/skills', skillId, 'SKILL.md');
const document = (body) => `---\nname: ${skillId}\ndescription: Verify the adoption authority boundary.\n---\n\n${body}\n`;
const options = {
  env: { ...process.env, HOME: home, USERPROFILE: home, DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '' },
  policyPath, statePath, bundleRepo: repo, skill: skillId, surface: 'codex', apply: true,
};
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
async function write(file, content) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, content); }
try {
  const policy = {
    schemaVersion: 1, bundleId: 'jax-skills', repository: 'fixture/jax-skills',
    accountRef: 'github:fixture', visibility: 'private', enforcement: 'required',
    manifestPath: 'skills-manifest.json', defaultSourceRelative: '.config/devrules/skill-sources/jax-skills',
    projectionMode: 'copy', authorityPolicy: 'bundle-only',
  };
  await write(policyPath, JSON.stringify(policy));
  await write(canonical, document('Canonical source.'));
  await write(projection, document('Reviewed local improvement.'));
  await write(path.join(repo, policy.manifestPath), JSON.stringify({
    schemaVersion: 1, bundleId: policy.bundleId, repository: policy.repository,
    skills: [{ id: skillId, domain: 'fixture', path: `skills/fixture/${skillId}`, surfaces: ['codex'] }],
  }));
  git('init', '-b', 'main');
  git('config', 'user.name', 'fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('add', '.'); git('commit', '-m', 'fixture');
  git('remote', 'add', 'origin', 'https://github.com/wrong/authority.git');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('branch', '--set-upstream-to=origin/main', 'main');
  const original = await fs.readFile(canonical, 'utf8');
  async function rejectsWithoutWrites(extra = {}) {
    await assert.rejects(commandSkillsBundleAdopt({ ...options, ...extra }, { output() {} }), /verified authority|synchronized authority/);
    assert.equal(await fs.readFile(canonical, 'utf8'), original);
    assert.equal(await fs.readFile(projection, 'utf8'), document('Reviewed local improvement.'));
    await assert.rejects(fs.access(statePath), { code: 'ENOENT' });
  }
  assert.equal((await buildSkillsBundleStatus(options)).authority.remoteMatches, false);
  await rejectsWithoutWrites();
  git('remote', 'set-url', 'origin', 'https://github.com/fixture/jax-skills.git');
  git('branch', '--unset-upstream');
  await rejectsWithoutWrites();
  git('branch', '--set-upstream-to=origin/main', 'main');
  git('config', `url.file://${path.join(root, 'missing-remote.git')}.insteadOf`, 'https://github.com/fixture/jax-skills.git');
  await rejectsWithoutWrites({ fetch: true });
  // Existing local-only adoption remains supported with exact clean upstream identity.
  const applied = await commandSkillsBundleAdopt(options, { output() {} });
  assert.equal(applied.mode, 'applied');
  assert.equal(await fs.readFile(canonical, 'utf8'), document('Reviewed local improvement.'));
  const projectionRoot = path.dirname(projection).split(path.sep).join('/');
  assert.equal(JSON.parse(await fs.readFile(statePath, 'utf8')).projections[projectionRoot].baseDigest, applied.actions[1].baseDigest);
  console.log('skills bundle adopt authority selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
