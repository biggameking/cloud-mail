#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { collectGithubDeliverySnapshot, githubReadJson, verifyGithubPullRequest } from './devrules-lib/delivery/github-readback.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pr-readback-'));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (file, value) => fs.writeFile(path.join(root, file), value);
try {
  const endpoint = 'repos/fixture/repo/pulls/7';
  let attempts = 0;
  const disconnected = () => Object.assign(new Error('transport disconnected'), { code: 1, stderr: 'Get request: EOF' });
  assert.deepEqual(await githubReadJson(endpoint, { run: async (_cmd, args) => {
    assert.ok(args.includes('GET'));
    if (++attempts < 3) throw disconnected();
    return { stdout: '{"ok":true}' };
  } }), { ok: true });
  assert.equal(attempts, 3);
  attempts = 0;
  await assert.rejects(githubReadJson(endpoint, { run: async () => { attempts += 1; throw disconnected(); } }), /no remote delivery proof/);
  assert.equal(attempts, 3);
  attempts = 0;
  await assert.rejects(githubReadJson(endpoint, { run: async () => {
    attempts += 1; throw Object.assign(new Error('denied'), { code: 1, stderr: 'HTTP 401' });
  } }), /no remote delivery proof/);
  assert.equal(attempts, 1, 'authorization errors must never be retried');
  attempts = 0;
  await assert.rejects(githubReadJson(endpoint, { run: async () => { attempts += 1; return { stdout: '{' }; } }), /invalid JSON/);
  assert.equal(attempts, 1);
  git('init', '-b', 'main');
  git('config', 'user.name', 'Delivery Fixture');
  git('config', 'user.email', 'fixture@example.test');
  await write('old.txt', 'rename me\n');
  await write('removed.txt', 'remove me\n');
  await write('changed.txt', 'before\n');
  await write('mode-only.sh', '#!/bin/sh\nexit 0\n');
  await fs.chmod(path.join(root, 'mode-only.sh'), 0o644);
  git('add', '.'); git('-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture base');
  const base = git('rev-parse', 'HEAD');
  git('switch', '-c', 'fixture');
  await fs.rename(path.join(root, 'old.txt'), path.join(root, 'new.txt'));
  await fs.unlink(path.join(root, 'removed.txt'));
  await write('changed.txt', 'after\n');
  await fs.chmod(path.join(root, 'mode-only.sh'), 0o755);
  await fs.mkdir(path.join(root, 'nested'));
  await write('nested/空 格.txt', 'unicode path\n');
  for (let index = 0; index < 101; index += 1) await write(`added-${index}.txt`, `file ${index}\n`);
  git('add', '.'); git('-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture head');
  const head = git('rev-parse', 'HEAD');
  const snapshot = collectGithubDeliverySnapshot(root, base, head);
  const files = snapshot.paths.filter(file => file !== 'old.txt').map(filename => ({ filename,
    sha: (snapshot.after.get(filename) || snapshot.before.get(filename)).sha,
    status: filename === 'new.txt' ? 'renamed' : !snapshot.after.has(filename) ? 'removed' : snapshot.before.has(filename) ? 'modified' : 'added',
    ...(filename === 'new.txt' ? { previous_filename: 'old.txt' } : {}),
    ...(filename === 'mode-only.sh' ? { sha: null, additions: 0, deletions: 0, changes: 0 } : {}),
  }));
  const options = { repository: 'fixture/repo', number: 7, baseRef: 'main', headRef: 'fixture' };
  const pr = { number: 7, html_url: 'https://github.com/fixture/repo/pull/7', state: 'open', merged: false, draft: true,
    changed_files: files.length, base: { ref: 'main', sha: base, repo: { full_name: options.repository } },
    head: { ref: 'fixture', sha: head, repo: { full_name: options.repository } } };
  const rootTree = git('rev-parse', `${head}^{tree}`);
  function adapter(mutate = () => {}) {
    let prReads = 0;
    const calls = [];
    return { calls, request: async endpoint => {
      calls.push(endpoint);
      let response;
      if (endpoint.endsWith('/pulls/7')) { response = structuredClone(pr); prReads += 1; }
      else if (endpoint.includes('/files?')) {
        const page = Number(new URLSearchParams(endpoint.split('?')[1]).get('page'));
        response = structuredClone(files.slice((page - 1) * 100, page * 100));
      } else if (endpoint.includes('/git/commits/')) response = { sha: head, tree: { sha: rootTree } };
      else if (endpoint.includes('/git/trees/')) {
        const sha = endpoint.split('/').at(-1);
        response = { sha, truncated: false, tree: git('ls-tree', '-z', sha).split('\0').filter(Boolean).map(line => {
          const separator = line.indexOf('\t');
          const [mode, type, object] = line.slice(0, separator).split(' ');
          return { path: line.slice(separator + 1), mode, type, sha: object };
        }) };
      } else throw new Error('unexpected endpoint');
      mutate(response, endpoint, prReads);
      return response;
    } };
  }
  const good = adapter();
  const receipt = await verifyGithubPullRequest(snapshot, { ...options, request: good.request });
  assert.equal(receipt.ok, true);
  assert.ok(good.calls.some(x => x.endsWith('page=2')), 'must read every file page');
  assert.equal(receipt.verified.length, snapshot.paths.length);
  assert.equal(receipt.verified.find(x => x.path === 'old.txt').deleted, true);
  assert.equal(receipt.verified.find(x => x.path === 'mode-only.sh').mode, '100755');
  assert.equal(good.calls.filter(x => x.endsWith('/pulls/7')).length, 2);
  const reject = async (mutate, pattern) => assert.rejects(
    verifyGithubPullRequest(snapshot, { ...options, request: adapter(mutate).request }), pattern);
  await assert.rejects(verifyGithubPullRequest(snapshot, { ...options, request: async () => { throw new Error('404'); } }), /404/);
  await assert.rejects(verifyGithubPullRequest(snapshot, { ...options, number: 'compare/fixture' }), /positive numeric/);
  await reject((x, e) => { if (e.endsWith('/pulls/7')) x.number = 8; }, /number mismatch/);
  await reject((x, e) => { if (e.endsWith('/pulls/7')) x.html_url = 'https://github.com/fixture/repo/compare/fixture'; }, /URL mismatch/);
  await reject((x, e) => { if (e.endsWith('/pulls/7')) x.head.repo.full_name = 'fixture/other'; }, /repository mismatch/);
  await reject((x, e) => { if (e.endsWith('/pulls/7')) x.head.ref = 'other'; }, /branch mismatch/);
  await reject((x, e) => { if (e.endsWith('/pulls/7')) x.state = 'closed'; }, /open, unmerged/);
  await reject((x, e) => { if (e.endsWith('page=2')) x.pop(); }, /pagination/);
  await reject((x, e) => { if (e.includes('/files?')) x[0].sha = base; }, /blob mismatch/);
  const changeModeFile = (mutate) => (response, endpoint) => {
    if (endpoint.includes('/files?')) {
      const file = response.find(item => item.filename === 'mode-only.sh');
      if (file) mutate(file);
    }
  };
  await reject(changeModeFile(file => { delete file.sha; }), /blob mismatch: mode-only/);
  await reject(changeModeFile(file => { file.sha = base; }), /blob mismatch: mode-only/);
  await reject(changeModeFile(file => { file.changes = 1; }), /blob mismatch: mode-only/);
  await reject(changeModeFile(file => { file.patch = 'unexpected content diff'; }), /blob mismatch: mode-only/);
  await reject(changeModeFile(file => { file.status = 'added'; }), /blob mismatch: mode-only/);
  const nullPatch = adapter(changeModeFile(file => { file.patch = null; }));
  assert.equal((await verifyGithubPullRequest(snapshot, { ...options, request: nullPatch.request })).ok, true);
  await reject((x, e) => { if (e.includes('/files?')) {
    const file = x.find(item => item.filename === 'changed.txt');
    if (file) Object.assign(file, { sha: null, additions: 0, deletions: 0, changes: 0, patch: null });
  } }, /blob mismatch: changed/);
  const unchangedMode = { ...snapshot, before: new Map(snapshot.before) };
  unchangedMode.before.set('mode-only.sh', snapshot.after.get('mode-only.sh'));
  await assert.rejects(verifyGithubPullRequest(unchangedMode, { ...options, request: adapter().request }), /blob mismatch: mode-only/);
  await reject((x, e) => { if (e.endsWith(`/git/trees/${rootTree}`)) x.tree.find(f => f.path === 'mode-only.sh').sha = base; }, /content, mode/);
  await reject((x, e) => { if (e.endsWith(`/git/trees/${rootTree}`)) x.tree.find(f => f.path === 'mode-only.sh').mode = '100644'; }, /content, mode/);
  await reject((x, e) => { if (e.includes('/files?')) { const rename = x.find(f => f.status === 'renamed'); if (rename) delete rename.previous_filename; } }, /rename source/);
  await reject((x, e) => { if (e.endsWith('page=2')) { const removed = x.find(f => f.status === 'removed'); if (removed) removed.filename = 'wrong.txt'; } }, /removed-file identity/);
  await reject((x, e) => { if (e.includes('/git/trees/')) x.truncated = true; }, /truncated/);
  await reject((x, e) => { if (e.endsWith(`/git/trees/${rootTree}`)) x.tree.find(f => f.path === 'changed.txt').sha = base; }, /content, mode/);
  await reject((x, e) => { if (e.endsWith(`/git/trees/${rootTree}`)) x.tree.find(f => f.path === 'changed.txt').mode = '100755'; }, /content, mode/);
  await reject((x, e, count) => { if (e.endsWith('/pulls/7') && count === 2) x.head.sha = base; }, /SHA mismatch/);
  await reject((x, e, count) => { if (e.endsWith('/pulls/7') && count === 2) x.draft = false; }, /changed during/);
  await reject((x, e) => { if (e.endsWith('/pulls/7')) x.changed_files = 3001; }, /3000-file/);
  await write('uncommitted.txt', 'not delivered\n');
  assert.throws(() => collectGithubDeliverySnapshot(root, base, head), /clean committed/);
  assert.throws(() => collectGithubDeliverySnapshot(root, base, base), /HEAD changed/);
  console.log('delivery GitHub readback selftest: PASS (local Git + simulated GitHub; not live remote proof)');
} finally { await fs.rm(root, { recursive: true, force: true }); }
