#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  classifyTopologyViolations,
  detectLineEndingDebt,
  inspectAuthorityConvergence,
  inspectTopologyRuleEvidence,
  readDeferredEscalations,
  readLineEndingDeclaration,
  severityAtLeast,
  worstSeverity,
} from './devrules-lib/authority-convergence.mjs';

function run(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function cleanInventory(overrides = {}) {
  return {
    schemaVersion: 1,
    complete: true,
    worktrees: [{ path: '/repo', current: true, branch: 'main', head: 'a'.repeat(40), detached: false, dirty: false, dirtyCount: 0, operations: [] }],
    stashes: [],
    branches: [{ branch: 'main', sha: 'a'.repeat(40), upstream: 'origin/main', ahead: 0, behind: 0, remoteReachable: true, checkedOutWorktree: '/repo', current: true }],
    errors: [],
    dirtyLinkedWorktreeCount: 0,
    activeOperationCount: 0,
    unpublishedBranchCount: 0,
    stashCount: 0,
    inventoryDigest: 'sha256:test',
    ...overrides,
  };
}

const ids = (findings) => findings.map((entry) => entry.id);
const sameIds = (findings, expected) => assert.deepEqual([...ids(findings)].sort(), [...expected].sort());

// Severity ordering is the contract the --fail-on flag depends on.
assert.equal(severityAtLeast('blocked', 'violation'), true);
assert.equal(severityAtLeast('violation', 'violation'), true);
assert.equal(severityAtLeast('advisory', 'violation'), false);
assert.equal(severityAtLeast('none', 'advisory'), false);
assert.equal(worstSeverity([{ severity: 'advisory' }, { severity: 'violation' }, { severity: 'blocked' }]), 'blocked');
assert.equal(worstSeverity([]), 'none');

// A clean primary-worktree inventory has nothing to report. This is the
// negative control: if it ever fails, the guard is noisy and will be ignored.
assert.deepEqual(classifyTopologyViolations(cleanInventory()), []);

// An unreadable inventory must never be reported as clean.
const unavailable = classifyTopologyViolations(null);
assert.deepEqual(ids(unavailable), ['topology/inventory-unavailable']);
assert.equal(unavailable[0].severity, 'blocked');

const incomplete = classifyTopologyViolations(cleanInventory({ complete: false, errors: ['linked-worktree-git-directory-unavailable'] }));
assert.equal(ids(incomplete).includes('topology/inventory-incomplete'), true);
assert.equal(worstSeverity(incomplete), 'blocked');

// The month-long blind spot: a worktree whose administrative directory is gone.
const orphan = classifyTopologyViolations(cleanInventory({
  worktrees: [
    { path: '/repo', current: true, branch: 'main', dirty: false, dirtyCount: 0, operations: [] },
    { path: '/gone/devrules', current: false, branch: 'main', prunable: true, dirty: false, dirtyCount: 0, operations: [] },
  ],
}));
assert.equal(ids(orphan).includes('topology/unusable-worktree'), true);
assert.equal(orphan.find((entry) => entry.id === 'topology/unusable-worktree').severity, 'blocked');

// An ordinary second worktree is a violation unless it is a declared lane.
const extraWorktree = classifyTopologyViolations(cleanInventory({
  worktrees: [
    { path: '/repo', current: true, branch: 'main', dirty: false, dirtyCount: 0, operations: [] },
    { path: '/lane', current: false, branch: 'feat/lane', dirty: true, dirtyCount: 3, operations: ['rebase-merge'] },
  ],
}));
assert.equal(ids(extraWorktree).includes('topology/unregistered-linked-worktree'), true);
assert.equal(ids(extraWorktree).includes('topology/dirty-linked-worktree'), true);
assert.equal(ids(extraWorktree).includes('topology/unfinished-operation'), true);
assert.deepEqual(
  classifyTopologyViolations(cleanInventory({
    worktrees: [
      { path: '/repo', current: true, branch: 'main', dirty: false, dirtyCount: 0, operations: [] },
      { path: '/lane', current: false, branch: 'feat/lane', dirty: false, dirtyCount: 0, operations: [] },
    ],
  }), { approvedWorktrees: ['/lane'] }).filter((entry) => entry.id === 'topology/unregistered-linked-worktree'),
  [],
  'a declared lane must not be reported again',
);

// Detached primary worktree and unpublished branches.
const detached = classifyTopologyViolations(cleanInventory({
  worktrees: [{ path: '/repo', current: true, branch: '', head: 'b'.repeat(40), detached: true, dirty: false, dirtyCount: 0, operations: [] }],
}));
assert.equal(ids(detached).includes('topology/detached-head'), true);

const unpublished = classifyTopologyViolations(cleanInventory({
  branches: [
    { branch: 'main', current: true, ahead: 0, behind: 0, upstream: 'origin/main', remoteReachable: true },
    { branch: 'wip/thing', current: false, ahead: 2, behind: 0, upstream: '', remoteReachable: false },
  ],
}));
assert.equal(ids(unpublished).includes('topology/unpublished-branch'), true);
assert.deepEqual(
  classifyTopologyViolations(cleanInventory({
    branches: [
      { branch: 'main', current: true, ahead: 0, behind: 0, upstream: 'origin/main', remoteReachable: true },
      { branch: 'wip/thing', current: false, ahead: 2, behind: 0, upstream: '', remoteReachable: false },
    ],
  }), { approvedBranches: ['wip/thing'] }).filter((entry) => entry.id === 'topology/unpublished-branch'),
  [],
  'a declared branch lane must not be reported again',
);

const stashed = classifyTopologyViolations(cleanInventory({ stashCount: 2 }));
assert.equal(ids(stashed).includes('topology/detached-stash'), true);
assert.equal(worstSeverity(stashed), 'advisory', 'stashes alone must not hold publication');

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-authority-convergence-'));
try {
  // A repository whose committed text blobs contain CRLF bytes, with the
  // declaration added afterwards — the real sequence that produced this debt.
  const repo = path.join(root, 'authority');
  await fs.mkdir(path.join(repo, 'library'), { recursive: true });
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', repo]);
  run(repo, ['config', 'user.name', 'authority convergence selftest']);
  run(repo, ['config', 'user.email', 'authority-convergence@example.invalid']);
  run(repo, ['config', 'core.autocrlf', 'false']);
  await fs.writeFile(path.join(repo, 'doc.md'), 'first\r\nsecond\r\n');
  await fs.writeFile(path.join(repo, 'library', 'skill.md'), 'alpha\r\nbeta\r\n');
  await fs.writeFile(path.join(repo, 'notes.txt'), 'plain\n');
  run(repo, ['add', '.']);
  run(repo, ['commit', '--quiet', '-m', 'seed without declaration']);
  await fs.writeFile(path.join(repo, '.gitattributes'), '* text=auto\n*.md text eol=lf\nlibrary/** -text\n');
  run(repo, ['add', '.gitattributes']);
  run(repo, ['commit', '--quiet', '-m', 'declare line endings']);

  const declaration = await readLineEndingDeclaration(repo);
  assert.equal(declaration.present, true);
  assert.equal(declaration.hasTextAuto, true);
  assert.deepEqual(declaration.lfExtensions, ['.md']);

  const debt = await detectLineEndingDebt(repo);
  assert.deepEqual(debt.files, ['doc.md'], 'only the file Git resolves to LF counts as debt');
  sameIds(debt.findings, ['line-endings/crlf-in-committed-blob', 'line-endings/contradictory-declaration']);
  assert.equal(debt.excludedByAttributeCount, 1);
  assert.deepEqual(debt.excludedExtensions, ['.md'], 'a -text tree under a declared LF extension is contradictory');
  assert.match(
    debt.findings.find((entry) => entry.id === 'line-endings/crlf-in-committed-blob').reason,
    /cannot rewrite existing blobs/,
  );

  // The recorded repair must actually clear the finding.
  run(repo, ['add', '--renormalize', '.']);
  run(repo, ['commit', '--quiet', '-m', 'renormalize']);
  const repaired = await detectLineEndingDebt(repo);
  assert.deepEqual(repaired.files, [], 'renormalization must clear the debt');
  sameIds(repaired.findings, ['line-endings/contradictory-declaration']);
  const repairedBlob = run(repo, ['show', `HEAD:doc.md`]);
  assert.equal(repairedBlob.includes('\r'), false, 'the committed blob must be LF after renormalization');
  const libraryBlob = run(repo, ['show', 'HEAD:library/skill.md']);
  assert.equal(libraryBlob.includes('\r'), true, 'a -text tree keeps its intended bytes');

  // A repository without a declaration is a violation, not a silent pass.
  const undeclared = path.join(root, 'undeclared');
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', undeclared]);
  run(undeclared, ['config', 'user.name', 'authority convergence selftest']);
  run(undeclared, ['config', 'user.email', 'authority-convergence@example.invalid']);
  await fs.writeFile(path.join(undeclared, 'doc.md'), 'only\n');
  run(undeclared, ['add', '.']);
  run(undeclared, ['commit', '--quiet', '-m', 'seed']);
  const missing = await detectLineEndingDebt(undeclared);
  sameIds(missing.findings, ['line-endings/declaration-missing']);
  assert.equal(missing.findings[0].severity, 'violation');

  // The end-to-end verdict combines topology, line endings, and the rule evidence.
  const report = await inspectAuthorityConvergence(repo);
  assert.equal(report.kind, 'devrules-authority-convergence');
  assert.equal(report.inventory.complete, true);
  assert.equal(report.deferredAuthority.available, false);
  assert.equal(report.publicationReadiness, 'open', 'the renormalized fixture is clean');
  const rule = await inspectTopologyRuleEvidence(repo);
  assert.equal(rule.present, false, 'a fixture without the rule file reports absence, not a guess');

  // Deferred escalations are read-only and line up with the ledger's verdict.
  const ledgerPath = path.join(root, 'device-commit-ledger.json');
  await fs.writeFile(ledgerPath, `${JSON.stringify({
    schemaVersion: 1,
    kind: 'devrules-device-commit-ledger',
    deviceId: 'device-a',
    updatedAt: '2026-09-01T00:00:00.000Z',
    repositories: {
      abc: {
        repositoryKey: 'abc', id: 'devrules-source', label: 'mutable devrules source',
        status: 'deferred-dirty-diverged', deferredSince: '2026-09-01T00:00:00.000Z',
      },
      def: {
        repositoryKey: 'def', id: 'jax-skills', label: 'maintained jax-skills authority',
        status: 'current', deferredSince: '',
      },
    },
  }, null, 2)}\n`);
  const escalations = await readDeferredEscalations(ledgerPath, { now: () => new Date('2026-09-16T00:00:00.000Z') });
  assert.equal(escalations.available, true);
  assert.equal(escalations.escalations.length, 2);
  assert.equal(escalations.escalations[0].level, 'blocking');
  assert.equal(escalations.escalations[1].level, 'none');

  const gated = await inspectAuthorityConvergence(repo, {
    ledgerPath, now: () => new Date('2026-09-16T00:00:00.000Z'),
  });
  assert.equal(gated.deferredAuthority.publicationGate, 'hold');
  assert.equal(gated.publicationReadiness, 'hold');

  // A deferred episode with no verified start remains visible and holds publication.
  await fs.writeFile(ledgerPath, `${JSON.stringify({
    schemaVersion: 1, kind: 'devrules-device-commit-ledger', deviceId: 'device-a',
    updatedAt: '2026-09-01T00:00:00.000Z',
    repositories: { abc: { repositoryKey: 'abc', id: 'devrules-source', label: 'mutable devrules source', status: 'deferred-dirty-diverged' } },
  }, null, 2)}\n`);
  const unclassified = await readDeferredEscalations(ledgerPath, { now: () => new Date('2026-09-16T00:00:00.000Z') });
  assert.equal(unclassified.escalations[0].level, 'unclassified');
  const unclassifiedReport = await inspectAuthorityConvergence(repo, {
    ledgerPath, now: () => new Date('2026-09-16T00:00:00.000Z'),
  });
  assert.equal(unclassifiedReport.deferredAuthority.publicationGate, 'hold');
  assert.equal(unclassifiedReport.publicationReadiness, 'hold');

  const absent = await readDeferredEscalations(path.join(root, 'no-ledger.json'));
  assert.equal(absent.available, false);
  assert.deepEqual(absent.escalations, []);

  process.stdout.write('authority-convergence selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
