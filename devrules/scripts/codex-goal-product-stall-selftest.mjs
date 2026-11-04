#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { goalPathKind, goalProductStateDigest } from './devrules-lib/goal/product-delta.mjs';
import { goalFuseConfig } from '../hooks/goal-fuse-policy.mjs';
import {
  GOAL_PRODUCT_STALL_REASON,
  GOAL_PRODUCT_STALL_TURNS,
  observeCodexGoalProductTurn,
} from '../hooks/codex-goal-product-stall.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

assert.equal(
  await fs.readFile(path.join(root, 'hooks', 'goal-product-delta.mjs'), 'utf8'),
  await fs.readFile(path.join(root, 'scripts', 'devrules-lib', 'goal', 'product-delta.mjs'), 'utf8'),
  'the Codex hook copy of the product classifier must match the Goal kernel owner',
);

assert.equal(await fs.readFile(path.join(root,'hooks/safe-files.mjs'),'utf8'),
  await fs.readFile(path.join(root,'scripts/devrules-lib/safe-files.mjs'),'utf8'),
  'global hooks must project the canonical owner-aware file-lock implementation');

for (const [file, kind] of [
  ['StoryLex/App/StoryLexStore.swift', 'product'],
  ['apps/mobile/lib/main.dart', 'product'],
  ['src/ui/ProgressView.swift', 'product'],
  ['assets/drum/idle.png', 'product'],
  ['fastlane/metadata/en-US/description.txt', 'product'],
  ['docs/execution-plan/evidence/g2/EXPORT-001.md', 'paperwork'],
  ['docs/app-store/releases/w147-final/receipt.json', 'paperwork'],
  ['evidence/ui/p4/README.md', 'paperwork'],
  ['devrules/memory/project-truth.md', 'paperwork'],
  ['.build/devrules/evidence/w10-final/verified/app.swift', 'paperwork'],
  ['sample-store-modularity-readback-receipt-w263.json', 'paperwork'],
  ['qa-002-acceptance.json', 'paperwork'],
  ['AGENTS.md', 'paperwork'],
  ['StoryLexTests/EnglishLemmatizerTests.swift', 'test'],
  ['apps/mobile/test/player_test.dart', 'test'],
]) assert.equal(goalPathKind(file), kind, file);

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-goal-product-'));
const repo = path.join(temp, 'repo');
const home = path.join(temp, 'home');
try {
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.mkdir(path.join(repo, 'docs'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 'selftest@example.invalid');
  git('config', 'user.name', 'selftest');
  await fs.writeFile(path.join(repo, 'src', 'app.js'), 'export const screen = 1;\n');
  await fs.writeFile(path.join(repo, 'docs', 'plan.md'), '# plan\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');

  const base = await goalProductStateDigest(repo);
  assert.match(base, /^[a-f0-9]{64}$/);
  assert.equal(await goalProductStateDigest(path.join(temp, 'not-a-repo')), '', 'a missing work tree is not observable');

  await fs.writeFile(path.join(repo, 'docs', 'readback-receipt-w217.json'), '{"ok":true}\n');
  await fs.writeFile(path.join(repo, 'docs', 'plan.md'), '# plan\nW217 readback recorded\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'docs: record readback receipt');
  assert.equal(await goalProductStateDigest(repo), base, 'a receipt commit does not move the product state');

  await fs.writeFile(path.join(repo, 'src', 'app.js'), 'export const screen = 2;\n');
  const dirty = await goalProductStateDigest(repo);
  assert.notEqual(dirty, base, 'an uncommitted product edit moves the product state');
  git('commit', '-q', '-am', 'feat: second screen');
  assert.notEqual(await goalProductStateDigest(repo), base);

  // Native Stop accounting is now exercised with exact event identities in
  // goal-fuse-native-selftest.mjs; this legacy suite retains kernel parity.
  const result = await observeCodexGoalProductTurn({ repo, sessionKey: 'plain', triggerKind: 'direct', homeDir: home,
    event: { turnRef: 'direct-turn', stopRef: 'direct-stop' } });
  assert.equal(result.block, false);
  assert.equal(result.mode, 'shadow', 'new accounting is measurement-first');
  assert.match(GOAL_PRODUCT_STALL_REASON, /update_goal/);
  assert.equal(GOAL_PRODUCT_STALL_TURNS, 3);

  const hash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
  const stateDirectory = (sessionKey) => path.join(home, '.local', 'share', 'devrules', 'goal-fuse-v1',
    hash(path.resolve(repo)).slice(0, 20), hash(sessionKey).slice(0, 24));
  const defaultConfig = goalFuseConfig({}, {});
  const skippedSession = 'unmetered-git-read';
  await Promise.all(Array.from({ length: 32 }, (_, index) => observeCodexGoalProductTurn({ repo,
    sessionKey: skippedSession, triggerKind: 'goal', homeDir: home, config: defaultConfig, digest: base,
    event: { type: 'probe', probeClass: 'git-read', eventRef: `read-${index}`, at: Date.now() } })));
  assert.equal(await fs.stat(stateDirectory(skippedSession)).then(() => true).catch(() => false), false,
    'concurrent unmetered git reads must not create a lock or state directory');

  const meteredSession = 'metered-git-read';
  const meteredConfig = goalFuseConfig({ goalFuse: { probeLimits: { 'git-read': 16 } } }, {});
  await observeCodexGoalProductTurn({repo,sessionKey:meteredSession,triggerKind:'goal',homeDir:home,config:meteredConfig,digest:base,event:{type:'stop',turnRef:'baseline',stopRef:'baseline'}});
  await Promise.all(Array.from({ length: 12 }, (_, index) => observeCodexGoalProductTurn({ repo,
    sessionKey: meteredSession, triggerKind: 'goal', homeDir: home, config: meteredConfig, digest: base,
    event: { type: 'post', probeClass: 'git-read', probeRef:'same-operation', probeEvidence:'completed-result',eventRef: `metered-${index}`, at: Date.now() } })));
  const meteredStatePath = path.join(stateDirectory(meteredSession), 'state.json');
  const meteredState = JSON.parse(await fs.readFile(meteredStatePath, 'utf8'));
  assert.equal(meteredState.probes.length, 12, 'budgeted concurrent probes must serialize without losing ledger updates');
  assert.equal(await fs.stat(path.join(stateDirectory(meteredSession), 'state-v2.lock')).then(() => true).catch(() => false), false,
    'successful serialized observations must release the owned lock');

  const legacyLock = path.join(stateDirectory(meteredSession), 'lock');
  await fs.writeFile(legacyLock, '', { mode: 0o600 });
  const afterLegacyOrphan = await observeCodexGoalProductTurn({ repo, sessionKey: meteredSession, triggerKind: 'goal',
    homeDir: home, config: meteredConfig, digest: base,
    event: { type: 'probe', probeClass: 'git-read', eventRef: 'post-legacy-lock', at: Date.now() } });
  assert.equal(afterLegacyOrphan.block, false, 'the versioned owner-aware lock must bypass a stale legacy empty lock without deleting it');
  assert.equal(await fs.stat(legacyLock).then((stat) => stat.size), 0, 'legacy residue is preserved for explicit ownership-aware cleanup');

  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60_000)'], { stdio: 'ignore' });
  await once(child, 'spawn');
  const deadPid = child.pid;
  const childExit = once(child, 'exit');
  child.kill();
  await childExit;
  const ownerAwareLock = path.join(stateDirectory(meteredSession), 'state-v2.lock');
  await fs.writeFile(ownerAwareLock, `${JSON.stringify({ schemaVersion: 2, hostname: os.hostname(),
    token: crypto.randomUUID(), pid: deadPid, createdAt: new Date(Date.now() - 60_000).toISOString() })}\n`,
  { mode: 0o600 });
  const afterDeadOwner = await observeCodexGoalProductTurn({ repo, sessionKey: meteredSession, triggerKind: 'goal',
    homeDir: home, config: meteredConfig, digest: base,
    event: { type: 'probe', probeClass: 'git-read', eventRef: 'after-dead-owner', at: Date.now() } });
  assert.equal(afterDeadOwner.block, false, 'a stale lock with a proven-dead same-host owner must recover');
  assert.equal(await fs.stat(ownerAwareLock).then(() => true).catch(() => false), false,
    'successful recovery must release the dead owner lock');

} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

process.stdout.write('Codex Goal product stall selftest: PASS\n');
