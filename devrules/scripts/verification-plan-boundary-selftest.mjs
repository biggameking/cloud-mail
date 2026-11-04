#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./verification-plan.mjs', import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-verification-inputs-'));
const failures = [];
function check(name, fn) {
  try { fn(); } catch (error) { failures.push(`${name}: ${error.message}`); }
}
function git(repo, args) {
  return execFileSync('git', ['-C', repo, '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { stdio: 'pipe' });
}
function run(repo, extra = []) {
  return spawnSync(process.execPath, [script, '--repo', repo, '--json', ...extra], { encoding: 'utf8', timeout: 15_000 });
}
function plan(repo, extra = []) {
  const result = run(repo, extra);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
function write(repo, file, text = 'fixture\n') {
  const target = path.join(repo, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}
try {
  check('non-repository discovery fails', () => assert.notEqual(run(root).status, 0));
  check('explicit paths still work without Git discovery', () => assert.equal(plan(root, ['--file', 'src/a.js']).tier, 'focused'));
  check('profile inventory failure remains an error', () => assert.notEqual(run(root, ['--file', 'src/a.js', '--web-profile']).status, 0));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  git(repo, ['init', '--quiet']);
  check('empty initial repository has no changes', () => assert.deepEqual(plan(repo).files, []));
  write(repo, 'src/auth/session.js');
  git(repo, ['add', '.']);
  check('initial staged file requires verification', () => {
    const result = plan(repo);
    assert.deepEqual(result.files, ['src/auth/session.js']);
    assert.equal(result.tier, 'broad');
  });
  git(repo, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'fixture']);
  check('invalid base does not report an empty delta', () => assert.notEqual(run(repo, ['--base', 'missing-ref']).status, 0));
  const names = ['src/components/登录.jsx', 'src/登录.js', 'src/line\nname.js', 'src/tab\tname.js', ' spaced/name.js'];
  for (const name of names) write(repo, name);
  check('exact untracked paths', () => {
    const result = plan(repo);
    assert.deepEqual(result.files, [...names].sort());
    assert(result.feedbackCandidates.some((value) => value.startsWith('web:')));
  });
  git(repo, ['add', '.']);
  check('exact staged paths against explicit base', () => assert.deepEqual(plan(repo, ['--base', 'HEAD']).files, [...names].sort()));
  git(repo, ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'paths']);
  check('tracked profile preserves Unicode path signals', () => {
    const result = plan(repo, ['--web-profile']);
    assert(result.files.length === 0);
    assert(result.web.boundaries.some(({ signals }) => signals.includes('src/components/登录.jsx')));
  });
  git(repo, ['mv', 'src/auth/session.js', 'src/session.js']);
  check('rename retains both verification boundaries', () => {
    for (const args of [[], ['--base', 'HEAD']]) {
      const result = plan(repo, args);
      assert.deepEqual(result.files, ['src/auth/session.js', 'src/session.js']);
      assert.equal(result.tier, 'broad');
    }
  });
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
assert.deepEqual(failures, [], failures.join('\n'));
console.log('verification plan input boundary selftest: PASS');
