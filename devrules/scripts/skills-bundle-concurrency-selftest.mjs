#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildSkillsBundleStatus, commandSkillsBundleSync } from './devrules-lib/skills-bundle-authority.mjs';

const exec = promisify(execFile);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-bundle-concurrency-'));
const repo = path.join(root, 'bundle');
const remote = path.join(root, 'remote.git');
const statePath = path.join(root, 'receipts.json');
const lockPath = path.join(root, 'bundle-sync.lock');
const policyPath = path.join(root, 'policy.json');
const skillId = 'fixture-skill';
const source = '---\nname: fixture-skill\ndescription: Isolated projection receipt concurrency fixture.\n---\n\n# Fixture\n';
const context = { output() {} };
const env = { ...process.env, HOME: root, USERPROFILE: root, DEVRULES_SKILLS_ROOT: path.join(root, 'authority'), DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '' };
const options = (name) => ({
  env, bundleRepo: repo, policyPath, statePath, fetch: true, apply: true,
  projectRoot: path.join(root, name),
  roots: [{ surface: 'codex', root: path.join(root, name, 'skills'), authority: false, priority: 20 }],
});
const projection = (name) => path.join(root, name, 'skills', skillId);
async function write(file, value) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, value); }
async function git(args) { return exec('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 30_000 }); }

try {
  await write(path.join(repo, 'skills', 'fixture', skillId, 'SKILL.md'), source);
  await write(path.join(repo, 'skills-manifest.json'), JSON.stringify({ schemaVersion: 1, bundleId: 'fixture', repository: 'fixture/skills', skills: [{ id: skillId, domain: 'fixture', path: `skills/fixture/${skillId}`, surfaces: ['codex'] }] }));
  await write(policyPath, JSON.stringify({ schemaVersion: 1, bundleId: 'fixture', repository: 'fixture/skills', accountRef: 'github:fixture', visibility: 'private', enforcement: 'required', manifestPath: 'skills-manifest.json', defaultSourceRelative: 'bundle' }));
  await git(['init', '-b', 'main']);
  await git(['config', 'user.name', 'fixture']);
  await git(['config', 'user.email', 'fixture@example.invalid']);
  await git(['add', '.']);
  await git(['commit', '-m', 'Local fixture']);
  await exec('git', ['init', '--bare', '--initial-branch=main', remote], { timeout: 30_000 });
  await git(['push', remote, 'main']);
  await git(['remote', 'add', 'origin', 'https://github.com/fixture/skills.git']);
  await git(['config', `url.file://${remote}.insteadOf`, 'https://github.com/fixture/skills.git']);
  await git(['fetch', 'origin']);
  await git(['branch', '--set-upstream-to=origin/main', 'main']);
  await write(statePath, JSON.stringify({ schemaVersion: 1, projections: {} }));

  // B finishes after A reads its plan, but before A acquires the shared lock.
  // Both are real sync commands; each owns a distinct projection root.
  const originalOpen = fs.open;
  let triggered = false;
  let completedB;
  let receiptB;
  fs.open = async (...args) => {
    if (!triggered && args[0] === lockPath && args[1] === 'wx') {
      triggered = true;
      completedB = await commandSkillsBundleSync(options('b'), context);
      receiptB = JSON.parse(await fs.readFile(statePath, 'utf8')).projections[projection('b')];
    }
    return originalOpen(...args);
  };
  let completedA;
  try { completedA = await commandSkillsBundleSync(options('a'), context); }
  finally { fs.open = originalOpen; }
  assert.equal(triggered, true);
  assert.equal(completedB.mode, 'applied');
  assert.equal(completedA.mode, 'applied');
  assert.equal(completedB.status, 'pass');
  assert.equal(completedA.status, 'pass');
  const finalState = JSON.parse(await fs.readFile(statePath, 'utf8'));
  assert.ok(receiptB);
  assert.deepEqual(finalState.projections[projection('b')], receiptB, 'A must preserve the completed B receipt from the locked state');
  assert.ok(finalState.projections[projection('a')]);
  for (const name of ['a', 'b']) {
    assert.equal(await fs.readFile(path.join(projection(name), 'SKILL.md'), 'utf8'), source);
    assert.equal((await buildSkillsBundleStatus(options(name))).status, 'pass');
  }
  const replay = await commandSkillsBundleSync(options('a'), context);
  assert.equal(replay.mode, 'current');
  assert.deepEqual(JSON.parse(await fs.readFile(statePath, 'utf8')).projections[projection('b')], receiptB);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('skills bundle concurrency selftest: PASS (two real syncs, retained receipt/bytes, verified status and idempotent replay)');
