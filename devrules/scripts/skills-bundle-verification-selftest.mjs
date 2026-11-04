#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { normalizeUpstreamVerification, verifyUpstreamBundle } from './devrules-lib/skills-bundle-verification.mjs';

assert.equal(normalizeUpstreamVerification(undefined), null);
assert.deepEqual(normalizeUpstreamVerification({ commands: [['node', '-v']] }), { commands: [['node', '-v']], timeoutMs: 120000 });
for (const invalid of [{}, { commands: [] }, { commands: [[]] }, { commands: ['node -v'] }, { commands: [['node', '']] },
  { commands: [['node']], timeoutMs: 10 }]) {
  assert.throws(() => normalizeUpstreamVerification(invalid), /upstreamVerification/);
}

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-bundle-verification-'));
const repo = path.join(temp, 'repo');
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
await fs.mkdir(repo);
git('init', '--quiet', '-b', 'main');
git('config', 'user.name', 'devrules selftest');
git('config', 'user.email', 'devrules@example.invalid');
await fs.writeFile(path.join(repo, 'check.mjs'), "import fs from 'node:fs';\nprocess.exit(fs.readFileSync('state.txt', 'utf8').trim() === 'good' ? 0 : 1);\n");
await fs.writeFile(path.join(repo, 'state.txt'), 'good\n');
git('add', '.');
git('commit', '--quiet', '-m', 'good');
const good = git('rev-parse', 'HEAD');
await fs.writeFile(path.join(repo, 'state.txt'), 'bad\n');
git('commit', '--quiet', '-am', 'bad');
const bad = git('rev-parse', 'HEAD');
await fs.writeFile(path.join(repo, 'state.txt'), 'local work\n');

const checks = normalizeUpstreamVerification({ commands: [['node', 'check.mjs']] });
assert.equal((await verifyUpstreamBundle(repo, good, checks)).status, 'pass', 'checks run on the commit, not the dirty worktree');
const failed = await verifyUpstreamBundle(repo, bad, checks);
assert.equal(failed.status, 'fail');
assert.equal(failed.results[0].exitCode, 1);
const missing = await verifyUpstreamBundle(repo, good, normalizeUpstreamVerification({ commands: [['devrules-missing-tool-xyz']] }));
assert.equal(missing.status, 'unavailable', 'a missing tool is reported, not treated as a failed commit');
assert.equal((await verifyUpstreamBundle(repo, good, null)).status, 'not-configured');
assert.equal(git('worktree', 'list').split('\n').length, 1, 'no verification worktree remains');
assert.equal(await fs.readFile(path.join(repo, 'state.txt'), 'utf8'), 'local work\n', 'the real worktree is untouched');

await fs.rm(temp, { recursive: true, force: true });
console.log('skills bundle verification selftest: PASS');
