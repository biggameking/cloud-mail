#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { defaultResidentPolicy, residentPaths } from './devrules-lib/resident/contract.mjs';
import { applyOwnedRepoScope } from './devrules-lib/resident/supervisor.mjs';
import { missionAdmission, missionSignalHash } from './devrules-lib/resident/mission-runner.mjs';
import {
  discoverGithubInventory,
  ownedLocalRepoScope,
  refreshLocalRepos,
  loadUnderstanding,
  saveUnderstanding,
  scanUnderstanding,
  understandingSummary,
} from './devrules-lib/resident/understanding.mjs';

const execFileAsync = promisify(execFile);
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-understanding-selftest-')));
const paths = residentPaths({ homeDir: path.join(root, 'home'), dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
const workspaceRoot = path.join(root, 'workspace');
await fs.mkdir(workspaceRoot, { recursive: true });

async function git(repo, args) {
  return execFileAsync('git', ['-C', repo, ...args], { encoding: 'utf8' });
}
async function initRepo(name, { branch = '' } = {}) {
  const repo = path.join(workspaceRoot, name);
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-q', '--initial-branch=main']);
  await execFileAsync('git', ['-C', repo, 'config', 'user.email', 'selftest@example.com']);
  await execFileAsync('git', ['-C', repo, 'config', 'user.name', 'selftest']);
  await fs.writeFile(path.join(repo, 'README.md'), `# ${name}\n`);
  await git(repo, ['add', '.']);
  await git(repo, ['commit', '-q', '-m', 'init']);
  await git(repo, ['remote', 'add', 'origin', `https://github.com/owner/${name}.git`]);
  if (branch) await git(repo, ['checkout', '-q', '-b', branch]);
  return repo;
}

// alpha carries three in-flight signals (WIP branch, dirty file, a plan doc)
const alpha = await initRepo('alpha', { branch: 'feature/wip' });
await fs.writeFile(path.join(alpha, 'dirty.txt'), 'x\n');
await fs.mkdir(path.join(alpha, 'docs'), { recursive: true });
await fs.writeFile(path.join(alpha, 'docs', 'implementation-ledger.md'), '# ledger\n');
// beta is clean
await initRepo('beta');

const ghCalls = [];
const ghFixture = async (command, args) => {
  ghCalls.push([command, ...args]);
  if (args[0] === 'repo' && args[1] === 'list') {
    return {
      ok: true,
      stdout: JSON.stringify([
        { nameWithOwner: 'owner/alpha', description: 'alpha product', isPrivate: true, isFork: false, primaryLanguage: { name: 'TypeScript' }, pushedAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { nameWithOwner: 'owner/beta', description: 'beta product', isPrivate: true, isFork: false, primaryLanguage: { name: 'Python' }, pushedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
        { nameWithOwner: 'owner/public-lib', description: '', isPrivate: false, isFork: false, primaryLanguage: null, pushedAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' },
        { nameWithOwner: 'owner/uncloned-active', description: 'active elsewhere', isPrivate: true, isFork: false, primaryLanguage: { name: 'Rust' }, pushedAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      ]),
    };
  }
  if (args[0] === 'repo' && args[1] === 'view') {
    const name = args[2];
    return { ok: true, stdout: JSON.stringify({ nameWithOwner: name, description: 'newly cloned', isPrivate: true, primaryLanguage: { name: 'Go' }, pushedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }) };
  }
  if (args[0] === 'issue' && args[1] === 'list') {
    if (args[2] === '--repo' && args[3] === 'owner/alpha') {
      return { ok: true, stdout: JSON.stringify([{ number: 1 }, { number: 2 }, { number: 3 }]) };
    }
    return { ok: true, stdout: '[]' };
  }
  if (args[0] === 'pr' && args[1] === 'list') {
    if (args[2] === '--repo' && args[3] === 'owner/alpha') {
      return { ok: true, stdout: JSON.stringify([{ number: 7, title: 'wip: feature', isDraft: true, headRefName: 'feature/wip', updatedAt: new Date().toISOString() }]) };
    }
    return { ok: true, stdout: '[]' };
  }
  throw new Error(`unexpected gh call: ${args.join(' ')}`);
};
const realGit = (command, args) => execFileAsync(command, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
  .then((result) => ({ ok: true, stdout: String(result.stdout || '') }), (error) => ({ ok: false, stdout: String(error?.stdout || ''), stderr: String(error?.stderr || error?.message || error) }));
const run = async (command, args) => (command === 'gh' ? ghFixture(command, args) : realGit(command, args));

// -- GitHub inventory ---------------------------------------------------------
const inventory = await discoverGithubInventory({ run });
assert.equal(inventory.available, true);
assert.equal(inventory.repos.length, 4);
assert.equal(inventory.repos[0].private, true);

// -- full scan combines GitHub with local signals -----------------------------
const understanding = await scanUnderstanding({ workspaceRoots: [workspaceRoot], now: new Date(), run });
assert.equal(understanding.github.available, true);
assert.equal(understanding.github.total, 4);
assert.equal(understanding.github.privateCount, 3);
assert.equal(understanding.localRepos.length, 2);
assert.equal(understanding.missions.length, 1, JSON.stringify(understanding.missions));
const mission = understanding.missions[0];
assert.equal(mission.repo, 'alpha');
assert.ok(mission.evidence.some((item) => item.startsWith('dirty:')));
assert.ok(mission.evidence.some((item) => item.startsWith('branches:feature/wip')));
assert.ok(mission.evidence.some((item) => item.startsWith('prs:7')));
assert.ok(mission.evidence.some((item) => item.startsWith('plans:docs/implementation-ledger.md')));
assert.ok(mission.evidence.some((item) => item === 'issues:3'), 'GitHub-side open issues reach the mission evidence');
assert.equal(understanding.localRepos.find((repo) => repo.name === 'alpha').openIssues, 3);
assert.ok(ghCalls.some((call) => call[0] === 'gh' && call[1] === 'repo'));
// Active-but-uncloned repositories are listed; cloned ones are not.
assert.deepEqual(understanding.activeUncloned.map((entry) => entry.repo), ['owner/uncloned-active']);
assert.equal(understandingSummary(understanding).activeUnclonedCount, 1);

// -- same-file intent revision must escape an obsolete no-op hold -------------
{
  const policy = defaultResidentPolicy();
  policy.missions.enabled = true;
  policy.repos.assisted = ['alpha'];
  const beforeHash = missionSignalHash(mission);
  const now = new Date();
  const state = { missions: { alpha: { lastOutcome: 'no-progress', signalHash: beforeHash,
    holdUntil: new Date(now.getTime() + 86400000).toISOString() } } };
  assert.equal(missionAdmission({ mission, policy, state, signalHash: beforeHash, now }).reason, 'no-op-backoff');
  const plan = path.join(alpha, 'docs', 'implementation-ledger.md');
  await fs.appendFile(plan, '\nA newly authorized, unfinished product outcome.\n');
  await fs.utimes(plan, now, new Date(now.getTime() + 1000));
  const rescanned = await refreshLocalRepos({ paths, understanding, workspaceRoots: [workspaceRoot], run, rescan: ['alpha'] });
  const revised = rescanned.understanding.missions.find((item) => item.repo === 'alpha');
  assert.notEqual(missionSignalHash(revised), beforeHash, 'same filename is not the same intent cue');
  const args = { mission: revised, policy, state, signalHash: missionSignalHash(revised), now };
  assert.equal(missionAdmission(args).eligible, true);
  assert.equal(missionAdmission({ ...args, liveRepos: new Set(['alpha']) }).reason, 'live-session');
  assert.equal(missionAdmission({ ...args, state: { missions: { alpha: { day: now.toISOString().slice(0, 10), runs: 1000 } } } }).eligible, true, 'successful work is not stopped by a default count gate');
  assert.equal(missionAdmission({ ...args, policy: { ...policy, missions: { ...policy.missions, maxPerDay: 2 } }, state: { missions: { alpha: { day: now.toISOString().slice(0, 10), runs: 2 } } } }).reason, 'daily-budget-exhausted', 'explicit future owner limits remain optional');
}

// -- storage and summary ------------------------------------------------------
await saveUnderstanding(paths, understanding);
const loaded = await loadUnderstanding(paths);
assert.equal(loaded.missions.length, 1);
const summary = understandingSummary(loaded);
assert.equal(summary.missionCount, 1);
assert.equal(summary.github.total, 4);
assert.equal(summary.missions[0].repo, 'alpha');

// -- graceful degradation when gh is unavailable -------------------------------
const unavailable = await scanUnderstanding({
  workspaceRoots: [workspaceRoot],
  run: async (command, args) => (command === 'gh'
    ? { ok: false, stdout: '', stderr: 'gh: not logged in' }
    : realGit(command, args)),
});
assert.equal(unavailable.github.available, false);
assert.equal(unavailable.github.reason, 'gh-unavailable-or-unauthenticated');
assert.equal(unavailable.missions.length, 1, 'local mission discovery still works without gh');

// -- corrupt storage degrades to null ------------------------------------------
await fs.writeFile(paths.understandingPath, '{not-json\n');
assert.equal(await loadUnderstanding(paths), null);

// -- scope: only the operator's own private clones are in scope -----------------
{
  const scope = ownedLocalRepoScope({
    githubRepos: [
      { nameWithOwner: 'owner/alpha', private: true },
      { nameWithOwner: 'owner/public-lib', private: false },
      { nameWithOwner: 'someone/other', private: true },
    ],
    localRepos: [
      { name: 'alpha', repoName: 'owner/alpha' },
      { name: 'public-lib', repoName: 'owner/public-lib' },
      { name: 'other', repoName: 'someone/other' },
      { name: 'local-only', repoName: '' },
    ],
  }, { owner: 'owner' });
  assert.deepEqual(scope.repos, ['alpha', 'local-only']);
  assert.deepEqual(scope.localOnly, ['local-only']);
  assert.deepEqual(scope.skipped.map((item) => item.reason).sort(), ['not-owned', 'public-repository']);

  const base = defaultResidentPolicy();
  const policy = { ...base, repos: { ...base.repos, assisted: [], readOnly: ['alpha'] } };
  const scopedUnderstanding = {
    githubRepos: [{ nameWithOwner: 'owner/alpha', private: true }],
    localRepos: [{ name: 'alpha', repoName: 'owner/alpha' }],
  };
  const applied = await applyOwnedRepoScope({ paths, policy, understanding: scopedUnderstanding, workspaceRoots: [workspaceRoot], apply: true });
  assert.equal(applied.status, 'applied');
  assert.deepEqual(applied.added, ['alpha']);
  assert.deepEqual(applied.scope, ['alpha']);
  assert.equal(applied.policy.repos.readOnly.includes('alpha'), false, 'an assisted private clone leaves the read-only default');
  const again = await applyOwnedRepoScope({ paths, policy: applied.policy, understanding: scopedUnderstanding, workspaceRoots: [workspaceRoot], apply: true });
  assert.equal(again.status, 'unchanged', 're-running the scope sweep is idempotent');
  assert.deepEqual(again.added, []);
}

// -- a repository entering scope is rescanned for current signals --------------
{
  const epsilon = path.join(workspaceRoot, 'epsilon');
  await fs.mkdir(epsilon, { recursive: true });
  await git(epsilon, ['init', '-q', '--initial-branch=main']);
  await execFileAsync('git', ['-C', epsilon, 'config', 'user.email', 'selftest@example.com']);
  await execFileAsync('git', ['-C', epsilon, 'config', 'user.name', 'selftest']);
  await fs.writeFile(path.join(epsilon, 'README.md'), '# epsilon\n');
  await git(epsilon, ['add', '.']);
  await git(epsilon, ['commit', '-q', '-m', 'init']);
  await git(epsilon, ['remote', 'add', 'origin', 'https://github.com/owner/epsilon.git']);
  await fs.writeFile(path.join(epsilon, 'work.txt'), 'wip\n');
  await fs.mkdir(path.join(epsilon, 'docs'), { recursive: true });
  await fs.writeFile(path.join(epsilon, 'docs', 'delivery-plan.md'), '# plan\n');

  const staleUnderstanding = {
    ...understanding,
    githubRepos: [...understanding.githubRepos, { nameWithOwner: 'owner/epsilon', private: true }],
    localRepos: [
      ...understanding.localRepos.filter((repo) => repo.name !== 'epsilon'),
      { name: 'epsilon', path: epsilon, branch: 'main', repoName: 'owner/epsilon', wipBranches: [], dirtyFiles: 0, openPullRequests: [], documents: [] },
    ],
    missions: [],
  };
  await saveUnderstanding(paths, staleUnderstanding);
  const base = defaultResidentPolicy();
  const policy = { ...base, repos: { ...base.repos, assisted: [], readOnly: ['epsilon'] } };
  const scoped = await applyOwnedRepoScope({ paths, policy, understanding: staleUnderstanding, workspaceRoots: [workspaceRoot], apply: true });
  assert.ok(scoped.added.includes('epsilon'));
  const record = await loadUnderstanding(paths);
  const entry = record.localRepos.find((repo) => repo.name === 'epsilon');
  assert.ok(entry.dirtyFiles > 0, 'a newly scoped repository is rescanned for current signals');
  assert.ok(record.missions.some((mission) => mission.repo === 'epsilon'), 'its mission is created on entry');
  await fs.rm(epsilon, { recursive: true, force: true });
}

// -- dynamic refresh: a new clone enters scope on the next tick ---------------
{
  const gamma = path.join(workspaceRoot, 'gamma');
  await fs.mkdir(gamma, { recursive: true });
  await git(gamma, ['init', '-q', '--initial-branch=main']);
  await execFileAsync('git', ['-C', gamma, 'config', 'user.email', 'selftest@example.com']);
  await execFileAsync('git', ['-C', gamma, 'config', 'user.name', 'selftest']);
  await fs.writeFile(path.join(gamma, 'README.md'), '# gamma\n');
  await git(gamma, ['add', '.']);
  await git(gamma, ['commit', '-q', '-m', 'init']);
  await git(gamma, ['remote', 'add', 'origin', 'https://github.com/owner/gamma.git']);
  await fs.mkdir(path.join(gamma, 'docs'), { recursive: true });
  await fs.writeFile(path.join(gamma, 'docs', 'delivery-plan.md'), '# plan\n');

  // The corrupt-storage case above left no record; persist the pre-gamma scan.
  const before = { ...understanding };
  await saveUnderstanding(paths, before);
  const refreshed = await refreshLocalRepos({ paths, understanding: before, workspaceRoots: [workspaceRoot], run, apply: true });
  assert.equal(refreshed.changed, true);
  assert.deepEqual(refreshed.added, ['gamma']);
  assert.ok(refreshed.understanding.localRepos.some((repo) => repo.name === 'gamma'));
  assert.ok(refreshed.understanding.githubRepos.some((repo) => repo.nameWithOwner === 'owner/gamma'), 'an unseen origin is resolved through one gh repo view call');
  assert.ok(refreshed.understanding.missions.some((mission) => mission.repo === 'gamma'), 'a fresh clone with a plan document becomes a mission');

  const scoped = await applyOwnedRepoScope({ paths, understanding: refreshed.understanding, apply: true, refresh: false });
  assert.ok(scoped.added.includes('gamma'));
  assert.ok(scoped.scope.includes('gamma'));

  const idempotent = await refreshLocalRepos({ paths, understanding: refreshed.understanding, workspaceRoots: [workspaceRoot], run, apply: true });
  assert.equal(idempotent.changed, false, 'an unchanged workspace does not rewrite the record');

  await fs.rm(gamma, { recursive: true, force: true });
  const removed = await refreshLocalRepos({ paths, understanding: refreshed.understanding, workspaceRoots: [workspaceRoot], run, apply: true });
  assert.deepEqual(removed.removed, ['gamma']);
  assert.equal(removed.understanding.localRepos.some((repo) => repo.name === 'gamma'), false);
  assert.equal(removed.understanding.missions.some((mission) => mission.repo === 'gamma'), false);
}

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-understanding-selftest: pass');
