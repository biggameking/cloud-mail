#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ensureMemory } from './devrules-lib/instance-bootstrap.mjs';
import { commandMemoryCompact } from './devrules-lib/memory-evolution.mjs';
import { auditProjectTruth } from './devrules-lib/project-truth.mjs';

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-truth-compact-'));
try {
  await ensureMemory(repo, [], [], [], [], true, []);
  const memoryDir = path.join(repo, 'devrules', 'memory');
  const logPath = path.join(memoryDir, 'interaction-log.md');
  const log = `# Interaction Log

- Requirement: preserve the local data because the old database account is unavailable.
- Decision: migrate to the new database.
- Lesson: provider access must be verified before migration planning.
`;
  await fs.writeFile(logPath, log, 'utf8');

  const dryRun = await commandMemoryCompact({ repo, 'dry-run': true, json: true });
  assert.equal(dryRun.truthCandidates, 1);
  assert.equal(dryRun.truthReconciliation, null);
  assert.equal(await fs.readFile(logPath, 'utf8'), log, 'dry-run must preserve the interaction log');

  const inputPath = path.join(repo, 'truth-input.json');
  await fs.writeFile(inputPath, JSON.stringify({
    entries: [{
      id: 'PT-201',
      title: 'Old database access is unavailable',
      kind: 'external-fact',
      claim: 'The old database account is unavailable and local data still requires handling.',
      authority: 'product-owner',
      verification: 'owner-declared',
      scope: 'database migration',
      state: 'active',
      freshness: 'verify-before-use',
      source: '2026-07-30 reviewed interaction',
      sourceRef: 'reviewed-interaction:database-migration',
      observedAt: '2026-07-30T00:00:00.000Z',
      freshnessMaxAgeHours: 876000,
      lastConfirmed: '2026-07-30',
      consequence: 'Migration planning must preserve local-only records and must not depend on querying the old provider.',
      relations: [],
    }],
  }), 'utf8');
  const applied = await commandMemoryCompact({
    repo,
    'truth-input': inputPath,
    apply: true,
    json: true,
  });
  assert.equal(applied.truthReconciliation.status, 'applied');
  assert.equal((await auditProjectTruth(repo)).issues.length, 0);
  assert.equal(await fs.readFile(logPath, 'utf8'), log, 'unreviewed and unresolved notes must remain recoverable');
  assert.doesNotMatch(await fs.readFile(path.join(memoryDir, 'decisions.md'), 'utf8'), /migrate to the new database/);
  assert.doesNotMatch(await fs.readFile(path.join(memoryDir, 'lessons.md'), 'utf8'), /provider access must be verified/);
  await fs.writeFile(path.join(memoryDir, 'decisions.md'), '# Decisions\n- migrate to the new database.\n');
  await fs.writeFile(path.join(memoryDir, 'lessons.md'), '# Lessons\n- provider access must be verified before migration planning.\n');
  const reviewed = await commandMemoryCompact({ repo, apply: true, json: true });
  assert.equal(reviewed.distilledNotes, 2);
  assert.match(await fs.readFile(logPath, 'utf8'), /Requirement: preserve the local data/);
  assert.doesNotMatch(await fs.readFile(logPath, 'utf8'), /Decision:|Lesson:/);
  const archiveNames = await fs.readdir(path.join(memoryDir, 'archive'));
  assert.equal(archiveNames.length, 1);
  assert.equal(await fs.readFile(path.join(memoryDir, 'archive', archiveNames[0]), 'utf8'), log);
  const retry = await commandMemoryCompact({ repo, apply: true, json: true });
  assert.equal(retry.distilledNotes, 0);
  assert.deepEqual(await fs.readdir(path.join(memoryDir, 'archive')), archiveNames, 'a retry must not create another version');
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

console.log('project truth compaction selftest: PASS');
