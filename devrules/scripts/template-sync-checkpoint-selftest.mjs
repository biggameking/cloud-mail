#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runGit } from './devrules-lib/git-repository.mjs';
import { batchGitPathspecs, checkpointTemplateSync } from './devrules-lib/template-sync-checkpoint.mjs';

const longPathspecs = Array.from({ length: 1200 }, (_, index) =>
  `devrules/scripts/generated-checkpoint-path-${String(index).padStart(4, '0')}-${'x'.repeat(48)}.mjs`);
const pathspecBatches = batchGitPathspecs(longPathspecs);
assert(pathspecBatches.length > 1, 'large Windows checkpoint pathsets must be split into bounded Git invocations');
assert.deepEqual(pathspecBatches.flat(), longPathspecs);
assert(pathspecBatches.every((batch) => batch.reduce((sum, item) => sum + Buffer.byteLength(item, 'utf8') + 1, 0) <= 16000));

async function commitAll(repo, message) {
  await runGit(repo, ['add', '-A']);
  await runGit(repo, ['commit', '-m', message]);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-template-checkpoint-'));
const repo = path.join(root, 'product');
const remote = path.join(root, 'product.git');

try {
  await fs.mkdir(path.join(repo, 'devrules', 'rules'), { recursive: true });
  await runGit(repo, ['init', '--initial-branch=main']);
  await runGit(repo, ['config', 'user.name', 'devrules selftest']);
  await runGit(repo, ['config', 'user.email', 'devrules@example.invalid']);
  await fs.writeFile(path.join(repo, 'app.txt'), 'initial\n', 'utf8');
  await fs.writeFile(path.join(repo, 'AGENTS.md'), 'old entry\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', 'rules', 'shared.md'), 'old rule\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', 'rules', 'seed.md'), 'seed rule\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', 'rules', 'local.md'), 'local rule\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', 'rules', 'project.md'), 'project rule\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', '.template-sync.json'), JSON.stringify({
    schemaVersion: 4,
    files: {
      'rules/shared.md': { ownership: 'template' },
      'rules/seed.md': { ownership: 'project', sourceOwnership: 'seed' },
      'rules/local.md': { ownership: 'project', sourceOwnership: 'local' },
      'rules/project.md': { ownership: 'project', sourceOwnership: 'shared' },
    },
    removedFiles: {},
  }, null, 2), 'utf8');
  await commitAll(repo, 'initial');
  await runGit(root, ['init', '--bare', remote]);
  await runGit(remote, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  await runGit(repo, ['remote', 'add', 'origin', remote]);
  await runGit(repo, ['push', '-u', 'origin', 'main']);
  await runGit(repo, ['remote', 'set-head', 'origin', '-a']);

  await fs.writeFile(path.join(repo, 'app.txt'), 'product work\n', 'utf8');
  await fs.writeFile(path.join(repo, 'AGENTS.md'), 'current entry\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', 'rules', 'shared.md'), 'current rule\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', 'rules', 'seed.md'), 'project seed edit\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', 'rules', 'local.md'), 'project edit\n', 'utf8');
  await fs.writeFile(path.join(repo, 'devrules', 'rules', 'project.md'), 'adopted project edit\n', 'utf8');
  const state = JSON.parse(await fs.readFile(path.join(repo, 'devrules', '.template-sync.json'), 'utf8'));
  state.updatedAt = '2026-07-28T00:00:00.000Z';
  await fs.writeFile(path.join(repo, 'devrules', '.template-sync.json'), `${JSON.stringify(state, null, 2)}\n`, 'utf8');

  const syncPlan = {
    blocked: false,
    globalBlocked: false,
    partial: false,
    source: { version: '4.31.0', revision: 108, commit: 'a'.repeat(40) },
    actions: [
      { action: 'skip', path: path.join(repo, 'devrules', 'rules', 'shared.md'), reason: 'already current' },
      { action: 'skip', path: path.join(repo, 'AGENTS.md'), reason: 'managed block already current' },
    ],
  };
  const dryRun = await checkpointTemplateSync({ repoPath: repo, syncPlan });
  assert.equal(dryRun.status, 'ready');
  assert.deepEqual(dryRun.templateChanges, [
    'AGENTS.md',
    'devrules/.template-sync.json',
    'devrules/rules/shared.md',
  ]);
  assert.deepEqual(dryRun.ownershipChanges, {
    templateShared: [
      'AGENTS.md',
      'devrules/.template-sync.json',
      'devrules/rules/shared.md',
    ],
    projectSeed: ['devrules/rules/seed.md'],
    projectLocal: ['devrules/rules/local.md'],
    projectOwned: ['devrules/rules/project.md'],
    unmanaged: ['app.txt'],
  });
  assert.deepEqual(dryRun.preservedProductChanges, [
    'app.txt',
    'devrules/rules/local.md',
    'devrules/rules/project.md',
    'devrules/rules/seed.md',
  ]);

  const applied = await checkpointTemplateSync({ repoPath: repo, syncPlan, apply: true });
  assert.equal(applied.status, 'committed');
  assert.equal(applied.applied, true);
  assert.deepEqual(applied.preservedProductChanges, [
    'app.txt',
    'devrules/rules/local.md',
    'devrules/rules/project.md',
    'devrules/rules/seed.md',
  ]);
  const committedPaths = (await runGit(repo, ['show', '--pretty=', '--name-only', 'HEAD'])).stdout.split('\n').filter(Boolean).sort();
  assert.deepEqual(committedPaths, dryRun.templateChanges);

  // Git may detect an apparent rename only after an independently owned
  // template deletion/addition is staged. Both paths still belong to the plan.
  const nextState = JSON.parse(await fs.readFile(path.join(repo, 'devrules', '.template-sync.json'), 'utf8'));
  nextState.removedFiles['rules/shared.md'] = nextState.files['rules/shared.md'];
  delete nextState.files['rules/shared.md'];
  nextState.files['rules/shared-new.md'] = { ownership: 'template' };
  await fs.rename(path.join(repo, 'devrules', 'rules', 'shared.md'), path.join(repo, 'devrules', 'rules', 'shared-new.md'));
  await fs.writeFile(path.join(repo, 'devrules', '.template-sync.json'), `${JSON.stringify(nextState, null, 2)}\n`, 'utf8');
  const movedPlan = await checkpointTemplateSync({ repoPath: repo, syncPlan });
  assert.equal(movedPlan.ready, true);
  const movedCheckpoint = await checkpointTemplateSync({ repoPath: repo, syncPlan, apply: true });
  assert.equal(movedCheckpoint.status, 'committed');
  const movedPaths = (await runGit(repo, ['show', '--pretty=', '--no-renames', '--name-only', 'HEAD'])).stdout.split('\n').filter(Boolean).sort();
  assert.deepEqual(movedPaths, movedPlan.templateChanges);
  assert.equal(await fs.readFile(path.join(repo, 'app.txt'), 'utf8'), 'product work\n');

  await runGit(repo, ['add', 'app.txt']);
  const staged = await checkpointTemplateSync({ repoPath: repo, syncPlan });
  assert.equal(staged.blocked, true);
  assert.match(staged.reasons.join('\n'), /already contains staged changes/);

  process.stdout.write('template sync checkpoint selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
