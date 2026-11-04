#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ensureMemory } from './devrules-lib/instance-bootstrap.mjs';
import {
  auditProjectTruth,
  runProjectTruthCommand,
} from './devrules-lib/project-truth.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-truth-command-'));
try {
  await ensureMemory(repo, ['src'], [], [], ['javascript'], true, []);
  const truthPath = path.join(repo, 'devrules', 'memory', 'project-truth.md');
  await fs.appendFile(truthPath, '\n## Project-Owned Notes\n\nKEEP THIS NOTE.\n', 'utf8');
  const inputPath = path.join(repo, 'truth-input.json');
  const entry = {
    id: 'PT-101',
    title: 'Preserve migration cause',
    kind: 'external-fact',
    claim: 'The old database account is unavailable and local data still requires explicit handling.',
    authority: 'product-owner',
    verification: 'owner-declared',
    scope: 'database migration',
    state: 'active',
    freshness: 'verify-before-use',
    source: '2026-07-30 owner statement',
    sourceRef: 'owner-record:database-migration',
    observedAt: '2026-07-30T00:00:00.000Z',
    freshnessMaxAgeHours: 876000,
    lastConfirmed: '2026-07-30',
    consequence: 'Do not assume the old provider can be queried or discard local-only records.',
    relations: [],
  };
  await fs.writeFile(inputPath, JSON.stringify({ entries: [entry] }), 'utf8');

  const before = await fs.readFile(truthPath, 'utf8');
  const dryRun = await runProjectTruthCommand('reconcile', {
    repo,
    input: inputPath,
    'dry-run': true,
  });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(await fs.readFile(truthPath, 'utf8'), before, 'dry-run must not write');

  const applied = await runProjectTruthCommand('reconcile', {
    repo,
    input: inputPath,
    apply: true,
  });
  assert.equal(applied.status, 'applied');
  const after = await fs.readFile(truthPath, 'utf8');
  assert.match(after, /PT-101 — Preserve migration cause/);
  assert.match(after, /## Maintenance Notes/);
  assert.match(after, /KEEP THIS NOTE/, 'reconcile must preserve content outside the managed ledger');

  const second = await runProjectTruthCommand('reconcile', {
    repo,
    input: inputPath,
    apply: true,
  });
  assert(second.actions.some(({ action }) => action === 'skip'), 'reconcile must be idempotent');

  const shown = await runProjectTruthCommand('show', {
    repo,
    kind: 'external-fact',
    state: 'active',
  });
  assert.deepEqual(shown.entries.map(({ id }) => id), ['PT-101']);
  assert.equal(shown.entries[0].useStatus, 'verification-required');
  assert.equal((await auditProjectTruth(repo)).issues.length, 0);

  const cli = spawnSync(process.execPath, [
    path.join(root, 'scripts', 'devrules.mjs'),
    'truth',
    'audit',
    '--repo',
    repo,
    '--json',
  ], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).status, 'pass');

  const sharedTemplateAudit = await runProjectTruthCommand('audit', { repo: root });
  assert.equal(sharedTemplateAudit.status, 'pass');
  assert.equal(sharedTemplateAudit.path, path.join(root, 'memory', 'project-truth.md'));

  const invalidPath = path.join(repo, 'invalid-input.json');
  await fs.writeFile(invalidPath, JSON.stringify({
    entries: [{ ...entry, id: 'PT-102', source: '/Users/example/private/task' }],
  }), 'utf8');
  await assert.rejects(
    runProjectTruthCommand('reconcile', { repo, input: invalidPath, apply: true }),
    /private or secret material/,
  );
  assert.equal(await fs.readFile(truthPath, 'utf8'), after, 'invalid input must not change truth');

  const duplicatePath = path.join(repo, 'duplicate-input.json');
  await fs.writeFile(duplicatePath, JSON.stringify({
    entries: [
      entry,
      { ...entry, title: 'Ambiguous duplicate', lastConfirmed: '2026-02-30' },
    ],
  }), 'utf8');
  await assert.rejects(
    runProjectTruthCommand('reconcile', { repo, input: duplicatePath, apply: true }),
    /real YYYY-MM-DD date|duplicate id/,
  );
  assert.equal(await fs.readFile(truthPath, 'utf8'), after, 'ambiguous input must not change truth');
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

console.log('project truth command selftest: PASS');
