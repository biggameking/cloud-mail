#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const baseline = process.argv[process.argv.indexOf('--baseline-root') + 1];
const old = process.argv.includes('--baseline-root');
const module = await import(pathToFileURL(path.resolve(old ? baseline : '.', 'hooks', old ? 'goal-product-delta.mjs' : 'goal-fuse-progress.mjs')));
const digest = module.goalFuseProductDigest || module.goalProductStateDigest;
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-fuse-product-'));
try {
  const git = (...args) => execFileSync('git', ['-C', temp, ...args], { stdio: 'pipe' });
  git('init', '-q'); git('config', 'user.name', 'fixture'); git('config', 'user.email', 'fixture@example.invalid');
  await fs.mkdir(path.join(temp, 'src')); await fs.mkdir(path.join(temp, 'docs')); await fs.mkdir(path.join(temp, 'assets'));
  await fs.writeFile(path.join(temp, 'src', 'app.js'), 'export const value = 1;');
  await fs.writeFile(path.join(temp, 'assets', 'screen.png'), 'synthetic media');
  git('add', '.'); git('commit', '-qm', 'fixture');
  const initial = await digest(temp);
  await fs.writeFile(path.join(temp, 'docs', 'proof.md'), 'evidence 1');
  assert.equal(await digest(temp), initial, 'document evidence is not product progress');
  await fs.writeFile(path.join(temp, 'assets', 'screen.png'), 'synthetic media variant');
  assert.equal(await digest(temp), initial, 'media must not reset the default Goal progress budget');
  const configured = { include: ['src/**'], exclude: ['src/generated/**'] };
  const selected = await digest(temp, configured);
  await fs.writeFile(path.join(temp, 'src', 'app.js'), 'export const value = 2;');
  const changed = await digest(temp, configured);
  assert.notEqual(changed, selected, 'real product bytes advance progress');
  git('add', 'src/app.js'); assert.equal(await digest(temp, configured), changed, 'staging identical bytes is not progress');
  git('commit', '-qm', 'product'); assert.equal(await digest(temp, configured), changed, 'committing identical bytes is not progress');
  await fs.unlink(path.join(temp, 'src', 'app.js')); assert.notEqual(await digest(temp, configured), changed, 'product deletion changes the effective tree');
  if (!old) {
    for (const file of ['docs/a.js', 'docs/evidence/x.json', 'a.md', 'devrules/hooks/a.mjs', '.build/a.js', 'clip.mov']) assert.equal(module.isGoalFuseProductPath(file), false, file);
    assert.equal(module.isGoalFuseProductPath('src\\app.js', configured), true);
    assert.equal(module.isGoalFuseProductPath('assets/screen.png', { include: ['assets/**'] }), true, 'explicit product media opt-in');
    assert.equal(module.isGoalFuseProductPath('src/generated/file.js', configured), false);
  }
} finally { await fs.rm(temp, { recursive: true, force: true }); }
console.log('Goal fuse product selftest: PASS');
