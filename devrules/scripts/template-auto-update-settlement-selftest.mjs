#!/usr/bin/env node
// Applying template bytes is not settlement: a project that tracks devrules/ in
// Git and whose HEAD records an older template than its working copy stays
// pending until its own workflow settles it, even on a run that changed nothing.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { committedTemplateState, repositorySettlement } from './devrules-lib/template-auto-update-project-sync-support.mjs';

function repo(root, name) {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'devrules'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'fixture');
  return { dir, git };
}

function writeVersion(dir, version) {
  fs.writeFileSync(path.join(dir, 'devrules', 'template.json'), `${JSON.stringify({ version })}\n`);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'template-settlement-'));
try {
  const lagging = repo(root, 'lagging');
  writeVersion(lagging.dir, '5.59.0');
  lagging.git('add', '-A');
  lagging.git('commit', '-qm', 'track template');
  writeVersion(lagging.dir, '5.79.0');
  const laggingState = committedTemplateState(lagging.dir);
  assert.deepEqual(laggingState, { tracked: true, committedVersion: '5.59.0', worktreeVersion: '5.79.0', lagging: true });
  assert.equal(repositorySettlement(false, laggingState), 'pending-project-workflow', 'an unchanged run still reports the residue');

  const settled = repo(root, 'settled');
  writeVersion(settled.dir, '5.79.0');
  settled.git('add', '-A');
  settled.git('commit', '-qm', 'track template');
  const settledState = committedTemplateState(settled.dir);
  assert.equal(settledState.lagging, false);
  assert.equal(repositorySettlement(false, settledState), 'not-required');

  const untracked = repo(root, 'untracked');
  writeVersion(untracked.dir, '5.79.0');
  const untrackedState = committedTemplateState(untracked.dir);
  assert.deepEqual(untrackedState, { tracked: false, committedVersion: null, worktreeVersion: '5.79.0', lagging: false });
  assert.equal(repositorySettlement(false, untrackedState), 'not-required');
  assert.equal(repositorySettlement(true, untrackedState), 'pending-project-workflow');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('template auto-update settlement selftest passed');
