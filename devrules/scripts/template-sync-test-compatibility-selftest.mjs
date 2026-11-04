#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { applyTemplateSyncPlan } from './devrules-lib/template-sync-transaction.mjs';

function hash(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

async function write(root, relativePath, content) {
  const destination = path.join(root, ...relativePath.split('/'));
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, content);
}

function initializeGitRepository(repo) {
  execFileSync('git', ['init', '-q', repo]);
  execFileSync('git', ['-C', repo, 'config', 'user.name', 'template compatibility selftest']);
  execFileSync('git', ['-C', repo, 'config', 'user.email', 'template-compatibility@example.invalid']);
}

function sourceFixture() {
  return {
    templateId: 'selftest/template-test-compatibility',
    version: '1.0.0',
    toolVersion: '1.0.0',
    versionMatchesTool: true,
    changelogVersion: '1.0.0',
    versionMatchesChangelog: true,
    revision: 1,
    manifestHash: 'fixture',
    commit: '',
    remote: '',
    configuredRemote: '',
    effectivePushRemote: '',
    remoteTopologyValid: true,
    objectOverlayClean: true,
    declaredRemote: '',
    upstream: '',
    upstreamIsOrigin: true,
    upstreamCommit: '',
    detached: false,
    fixedReleaseAuthority: false,
    tagName: '',
    tagObject: '',
    tagCommit: '',
    managedIntegrityValid: true,
    managedCommit: '',
    managedCommitMatches: true,
    gitRepository: false,
  };
}

function planFixture(repo, planId, content, options = {}) {
  const managedPath = path.join(repo, 'devrules', 'rules', `${planId}.md`);
  const operation = {
    action: 'copy',
    path: managedPath,
    relPath: `rules/${planId}.md`,
    moduleId: 'rules',
    reason: 'selftest managed write',
    beforeHash: '',
    afterHash: hash(content),
    content,
    mode: 0o644,
    sourcePath: '',
    sourceKind: 'git-commit',
    ...options.operation,
  };
  return {
    schemaVersion: 1,
    planId,
    repo,
    templateRoot: repo,
    source: sourceFixture(),
    previousSource: null,
    blocked: false,
    globalBlocked: false,
    partial: false,
    policyMode: 'selftest',
    blockedModules: [],
    conflictModules: [],
    deferredModules: [],
    modules: ['rules'],
    transitionErrors: [],
    conflicts: [],
    actions: [operation],
    operations: [operation],
    stateChanged: false,
    statePath: path.join(repo, 'devrules', '.template-sync.json'),
    stateBefore: { exists: false, regular: false, hash: '', mode: null },
    stateContent: '',
  };
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-template-test-compatibility-'));
try {
  const compatibleRepo = path.join(root, 'compatible');
  await fs.mkdir(compatibleRepo, { recursive: true });
  initializeGitRepository(compatibleRepo);
  await write(compatibleRepo, 'tests/existing.test.mjs', "test('existing', () => {});\n");
  await write(compatibleRepo, 'tests/__snapshots__/existing.snap', 'stable\n');
  const compatiblePlan = planFixture(compatibleRepo, 'compatible-plan', Buffer.from('# managed\n'));
  const compatible = await applyTemplateSyncPlan(compatiblePlan);
  assert.equal(compatible.applied, true);
  assert.equal(compatible.testCompatibility.status, 'compatible');
  assert.equal(compatible.testCompatibility.audit.summary.classifications['legacy-unreviewed'], 1);
  assert.equal(await fs.readFile(path.join(compatibleRepo, 'tests/existing.test.mjs'), 'utf8'), "test('existing', () => {});\n");

  // A failed second replacement must preserve that file while the first write
  // rolls back. The transaction only registers successfully applied paths.
  for (const code of ['EPERM', 'EEXIST']) {
    const replacementRepo = path.join(root, `replacement-${code}`);
    await fs.mkdir(replacementRepo);
    initializeGitRepository(replacementRepo);
    const before = Buffer.from('# existing managed content\n');
    const replacementPlan = planFixture(replacementRepo, `replacement-${code}`, Buffer.from('# updated\n'), {
      operation: { beforeHash: hash(before), mode: 0o600 },
    });
    const failingOperation = replacementPlan.operations[0];
    await write(replacementRepo, 'devrules/rules/first.md', before);
    await write(replacementRepo, `devrules/rules/replacement-${code}.md`, before);
    await fs.chmod(failingOperation.path, 0o600);
    const firstOperation = { ...failingOperation, path: path.join(replacementRepo, 'devrules/rules/first.md'), relPath: 'rules/first.md' };
    replacementPlan.operations = [firstOperation, failingOperation];
    replacementPlan.actions = replacementPlan.operations;
    const originalRename = fs.rename;
    fs.rename = async (source, destination) => {
      if (destination === failingOperation.path) throw Object.assign(new Error(`replacement-${code}`), { code });
      return originalRename(source, destination);
    };
    try {
      await assert.rejects(applyTemplateSyncPlan(replacementPlan), /failed and was rolled back/);
      assert.deepEqual(await fs.readFile(failingOperation.path), before, 'failed operation keeps its original bytes');
      assert.deepEqual(await fs.readFile(firstOperation.path), before, 'earlier successful operation rolls back');
      if (process.platform !== 'win32') assert.equal((await fs.stat(failingOperation.path)).mode & 0o777, 0o600);
      assert.equal((await fs.readdir(path.dirname(failingOperation.path))).some((name) => name.endsWith('.tmp')), false);
      const journal = JSON.parse(await fs.readFile(path.join(replacementRepo, '.git/devrules-sync', replacementPlan.planId, 'journal.json'), 'utf8'));
      assert.equal(journal.status, 'rolled-back');
      assert.equal(journal.entries.length, 2);
    } finally {
      fs.rename = originalRename;
    }
  }

  const driftRepo = path.join(root, 'drift');
  await fs.mkdir(driftRepo, { recursive: true });
  initializeGitRepository(driftRepo);
  const projectTest = path.join(driftRepo, 'tests', 'existing.test.mjs');
  await write(driftRepo, 'tests/existing.test.mjs', "test('before', () => {});\n");
  const driftContent = Buffer.from('# managed drift fixture\n');
  const driftPlan = planFixture(driftRepo, 'drift-plan', driftContent);
  Object.defineProperty(driftPlan.operations[0], 'content', {
    enumerable: true,
    configurable: true,
    get() {
      writeFileSync(projectTest, "test('concurrent human edit', () => {});\n");
      return driftContent;
    },
  });
  await assert.rejects(
    applyTemplateSyncPlan(driftPlan),
    /project test assets changed during template apply/,
  );
  assert.equal(existsSync(path.join(driftRepo, 'devrules', 'rules', 'drift-plan.md')), false, 'managed write must roll back');
  assert.equal(
    await fs.readFile(projectTest, 'utf8'),
    "test('concurrent human edit', () => {});\n",
    'project test edit must remain outside rollback ownership',
  );
  const driftJournal = JSON.parse(await fs.readFile(path.join(driftRepo, '.git', 'devrules-sync', 'drift-plan', 'journal.json'), 'utf8'));
  assert.equal(driftJournal.status, 'rolled-back');
  assert.equal(driftJournal.testCompatibility.status, 'drift');
  assert.deepEqual(driftJournal.testCompatibility.drift.paths, ['tests/existing.test.mjs']);

  const futureRepo = path.join(root, 'future-schema');
  await fs.mkdir(futureRepo, { recursive: true });
  initializeGitRepository(futureRepo);
  await write(futureRepo, 'tests/future.test.mjs', "test('future', () => {});\n");
  await write(futureRepo, '.devrules/test-evidence.json', '{"schemaVersion":2,"recordType":"devrules-test-evidence","tests":[]}\n');
  await assert.rejects(
    applyTemplateSyncPlan(planFixture(futureRepo, 'future-plan', Buffer.from('# future\n'))),
    /future schemaVersion 2/,
  );
  assert.equal(existsSync(path.join(futureRepo, 'devrules', 'rules', 'future-plan.md')), false);
  assert.equal(existsSync(path.join(futureRepo, '.git', 'devrules-sync', 'future-plan')), false, 'future schema must block before transaction preparation');

  const ownershipRepo = path.join(root, 'ownership');
  await fs.mkdir(ownershipRepo, { recursive: true });
  initializeGitRepository(ownershipRepo);
  const ownershipContent = Buffer.from("test('owned by project', () => {});\n");
  const ownershipPlan = planFixture(ownershipRepo, 'ownership-plan', ownershipContent, {
    operation: {
      path: path.join(ownershipRepo, 'tests', 'new.test.mjs'),
      relPath: 'tests/new.test.mjs',
      afterHash: hash(ownershipContent),
      content: ownershipContent,
    },
  });
  await assert.rejects(
    applyTemplateSyncPlan(ownershipPlan),
    /template sync cannot own project test asset/,
  );
  assert.equal(existsSync(path.join(ownershipRepo, 'tests', 'new.test.mjs')), false);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('template sync test compatibility selftest: PASS');
