#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runReleaseSmoke, validateReleaseSmoke } from './devrules-lib/release-smoke.mjs';

for (const invalid of [{}, { schemaVersion: 1, tests: [] }, { schemaVersion: 1, tests: ['hooks/x.mjs'] },
  { schemaVersion: 1, tests: ['scripts/a-selftest.mjs', 'scripts/a-selftest.mjs'] },
  { schemaVersion: 1, tests: ['scripts/a-selftest.mjs'], timeoutMs: 5 }]) {
  assert.throws(() => validateReleaseSmoke(invalid), /release smoke/);
}

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-release-smoke-'));
const repo = path.join(temp, 'source');
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const write = async (relative, text) => {
  await fs.mkdir(path.dirname(path.join(repo, relative)), { recursive: true });
  await fs.writeFile(path.join(repo, relative), text);
};
const declare = (tests) => write('registry/release-smoke.json', `${JSON.stringify({ schemaVersion: 1, timeoutMs: 60000, tests })}\n`);
await fs.mkdir(repo);
git('init', '--quiet', '-b', 'main');
git('config', 'user.name', 'devrules selftest');
git('config', 'user.email', 'devrules@example.invalid');
await write('scripts/good-selftest.mjs', "console.log('good: PASS');\n");
await write('scripts/bad-selftest.mjs', "console.error('bad: FAIL'); process.exit(1);\n");
git('add', '.');
git('commit', '--quiet', '-m', 'undeclared');
assert.equal((await runReleaseSmoke(repo)).status, 'not-declared');

await declare(['scripts/good-selftest.mjs']);
git('add', '.');
git('commit', '--quiet', '-m', 'declare good');
// Uncommitted edits cannot fail or pass the committed candidate.
await write('scripts/good-selftest.mjs', 'process.exit(1);\n');
const passed = await runReleaseSmoke(repo, { concurrency: 1 });
assert.equal(passed.status, 'pass', JSON.stringify(passed));
assert.equal(passed.commit, git('rev-parse', 'HEAD'));
assert.equal(passed.summary.passed, 1);
git('checkout', '--quiet', '--', 'scripts/good-selftest.mjs');

await declare(['scripts/good-selftest.mjs', 'scripts/bad-selftest.mjs']);
git('commit', '--quiet', '-am', 'declare bad');
const failed = await runReleaseSmoke(repo, { concurrency: 1 });
assert.equal(failed.status, 'fail');
assert.deepEqual(failed.failed.map((test) => test.file), ['scripts/bad-selftest.mjs']);
assert.match(failed.failed[0].output, /bad: FAIL/);

await declare(['scripts/good-selftest.mjs', 'scripts/missing-selftest.mjs']);
git('commit', '--quiet', '-am', 'declare missing');
const missing = await runReleaseSmoke(repo, { concurrency: 1 });
assert.equal(missing.status, 'fail');
assert.match(missing.reason, /selftest files not found: scripts\/missing-selftest\.mjs/);
assert.equal(git('worktree', 'list').split('\n').length, 1, 'no candidate worktree remains');

// A change since the previous release tag must rerun the selftests it affects,
// even when they are outside the curated smoke set.
await declare(['scripts/good-selftest.mjs']);
await write('scripts/lib/value.mjs', 'export const value = 1;\n');
await write('scripts/value-selftest.mjs', "import { value } from './lib/value.mjs';\nif (value !== 1) { console.error('value: FAIL'); process.exit(1); }\nconsole.log('value: PASS');\n");
await fs.rm(path.join(repo, 'scripts', 'bad-selftest.mjs'));
git('add', '-A');
git('commit', '--quiet', '-m', 'release candidate');
git('tag', '-a', 'v0.1.0', '-m', 'v0.1.0');
const unchangedSinceTag = await runReleaseSmoke(repo, { concurrency: 1 });
assert.equal(unchangedSinceTag.status, 'pass', JSON.stringify(unchangedSinceTag));
await write('scripts/lib/value.mjs', 'export const value = 2;\n');
git('commit', '--quiet', '-am', 'change a helper outside the smoke set');
const brokenSinceTag = await runReleaseSmoke(repo, { concurrency: 1 });
assert.equal(brokenSinceTag.status, 'fail', JSON.stringify(brokenSinceTag));
assert.equal(brokenSinceTag.affectedSince, 'v0.1.0');
assert.deepEqual(brokenSinceTag.failed.map((test) => test.file), ['scripts/value-selftest.mjs']);
const smokeOnly = await runReleaseSmoke(repo, { concurrency: 1, affected: false });
assert.equal(smokeOnly.status, 'pass', 'the curated set alone misses the regression');
assert.equal(git('worktree', 'list').split('\n').length, 1, 'no candidate worktree remains');

await fs.rm(temp, { recursive: true, force: true });
console.log('release smoke selftest: PASS');
