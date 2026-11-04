#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  commandEvolutionCollect,
  commandEvolutionDecide,
  commandEvolutionReview,
  splitLegacySuggestions,
} from './devrules-lib/memory-evolution.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-evolution-review-'));
const quiet = { json: true };
const originalLog = console.log;
console.log = () => {};
try {
  const workspace = path.join(root, 'workspace');
  const dataDir = path.join(root, 'queue');
  const source = path.join(root, 'source');
  await fs.mkdir(path.join(source, 'scripts'), { recursive: true });
  await fs.mkdir(path.join(source, 'rules'), { recursive: true });
  await fs.writeFile(path.join(source, 'template.json'), JSON.stringify({ templateId: 'fixture/devrules' }));
  await fs.writeFile(path.join(source, 'scripts', 'devrules.mjs'), '');
  await fs.writeFile(path.join(source, 'rules', 'i18n.md'), '# i18n\n');
  const project = async (name, body) => {
    const repo = path.join(workspace, name);
    await fs.mkdir(path.join(repo, 'devrules', 'memory'), { recursive: true });
    execFileSync('git', ['init', '-q', repo]);
    await fs.writeFile(path.join(repo, 'devrules', 'memory', 'evolution-suggestions.md'), `# Evolution Suggestions\n\n${body}`);
  };
  await project('alpha', '## Make locale defaults explicit\n\n- Pattern: two locales narrowed the default.\n\n## Keep curated anchors\n\n- Pattern: re-init erased notes.\n');
  await project('beta', 'No suggestions yet.\n');

  assert.deepEqual(splitLegacySuggestions('## A\n\nbody a\n\n## Empty\n\n## B\nbody b').map((entry) => entry.title), ['A', 'B']);

  const context = { templateRoot: source, runtimeLocation: {} };
  const collected = await commandEvolutionCollect({ ...quiet, root: workspace, 'data-dir': dataDir, apply: true }, context);
  assert.equal(collected.reviewCandidateCount, 2, 'each project heading is one candidate; empty files add none');

  const review = await commandEvolutionReview({ ...quiet, 'data-dir': dataDir, 'source-root': source }, context);
  assert.equal(review.pending.length, 2);
  const locale = review.pending.find((entry) => entry.title === 'Make locale defaults explicit');
  assert.deepEqual(locale.projects, ['alpha']);

  // Guards: substantive reason, owner reference for covered/promoted, a real file.
  await assert.rejects(commandEvolutionDecide({ ...quiet, 'data-dir': dataDir, 'source-root': source, id: locale.id, disposition: 'covered', reason: 'short' }, context), /at least 20 characters/);
  await assert.rejects(commandEvolutionDecide({ ...quiet, 'data-dir': dataDir, 'source-root': source, id: locale.id, disposition: 'covered', reason: 'The template i18n rule already requires the full locale matrix.' }, context), /requires --rules/);
  await assert.rejects(commandEvolutionDecide({ ...quiet, 'data-dir': dataDir, 'source-root': source, id: locale.id, disposition: 'covered', reason: 'The template i18n rule already requires the full locale matrix.', rules: 'rules/missing.md' }, context), /does not exist/);
  await assert.rejects(commandEvolutionDecide({ ...quiet, 'data-dir': dataDir, 'source-root': source, id: 'unknown', disposition: 'rejected', reason: 'This candidate was never collected from a project.' }, context), /not in the collected review queue/);

  // A dry run writes nothing; an applied decision leaves the candidate out of review.
  await commandEvolutionDecide({ ...quiet, 'data-dir': dataDir, 'source-root': source, id: locale.id, disposition: 'covered', reason: 'The template i18n rule already requires the full locale matrix.', rules: 'rules/i18n.md' }, context);
  await assert.rejects(fs.access(path.join(source, 'registry', 'evolution-decisions.json')));
  await commandEvolutionDecide({ ...quiet, 'data-dir': dataDir, 'source-root': source, id: locale.id, disposition: 'covered', reason: 'The template i18n rule already requires the full locale matrix.', rules: 'rules/i18n.md', apply: true }, context);
  const ledger = JSON.parse(await fs.readFile(path.join(source, 'registry', 'evolution-decisions.json'), 'utf8'));
  assert.equal(ledger.decisions[locale.id].disposition, 'covered');
  assert.deepEqual(ledger.decisions[locale.id].rules, ['rules/i18n.md']);
  const after = await commandEvolutionReview({ ...quiet, 'data-dir': dataDir, 'source-root': source }, context);
  assert.deepEqual(after.pending.map((entry) => entry.title), ['Keep curated anchors']);
  assert.equal(after.decidedCount, 1);

  // An installed release never receives the collected projection or a ledger.
  const release = path.join(root, 'releases', 'v1.0.0');
  await fs.mkdir(path.join(release, 'scripts'), { recursive: true });
  await fs.writeFile(path.join(release, 'template.json'), JSON.stringify({ templateId: 'fixture/devrules' }));
  await fs.writeFile(path.join(release, 'scripts', 'devrules.mjs'), '');
  const fromRelease = await commandEvolutionCollect({ ...quiet, root: workspace, 'data-dir': dataDir, apply: true }, { templateRoot: release });
  assert.ok(fromRelease.actions.some((action) => action.action === 'skip' && /immutable/.test(action.reason)));
  await assert.rejects(fs.access(path.join(release, 'memory', 'evolution-suggestions.md')));
  await assert.rejects(commandEvolutionDecide({ ...quiet, 'data-dir': dataDir, 'source-root': release, id: locale.id, disposition: 'rejected', reason: 'Release paths must never receive a ledger write.' }, context), /immutable/);
} finally {
  console.log = originalLog;
  await fs.rm(root, { recursive: true, force: true });
}
console.log('evolution review selftest: PASS');
