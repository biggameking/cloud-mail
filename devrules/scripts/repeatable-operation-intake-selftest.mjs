#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  compileRecorderIntake,
  normalizeRecorderIntake,
  renderRecorderDraft,
} from './devrules-lib/repeatable-operation-intake.mjs';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'scripts', 'repeatable-operation-intake.mjs');
const seed = process.env.DEVRULES_TEST_SEED || 'repeatable-operation-intake-default';
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-recorder-intake-'));

function fixture(overrides = {}) {
  return {
    schemaVersion: 1,
    sourceKind: 'skill-recorder-approved-analysis',
    approved: true,
    operationId: 'weekly-evidence-summary',
    intent: `Prepare one read-only weekly evidence summary ${seed.slice(0, 8)}.`,
    steps: [
      {
        kind: 'calculation',
        text: 'Read the selected project-local evidence and identify missing required fields.',
        evidenceRefs: ['evidence-observation-01'],
      },
      {
        kind: 'action',
        text: 'Write the reviewed summary to the selected project-local draft artifact.',
        evidenceRefs: ['evidence-action-01'],
      },
    ],
    parameters: [
      { name: 'week.id', description: 'Stable reporting week identity.', required: true },
      { name: 'report.title', description: 'Human-readable report title.', required: false },
    ],
    captureSummary: {
      containsRawFrames: false,
      containsClipboardContent: false,
      containsSecrets: false,
      containsNarration: false,
      containsWindowTitles: false,
      containsFullUrls: false,
      containsSessionIdentifiers: false,
    },
    ...overrides,
  };
}

try {
  const normalized = normalizeRecorderIntake(fixture());
  const compiled = compileRecorderIntake(fixture());
  const replay = compileRecorderIntake(fixture());
  assert.deepEqual(compiled, replay, 'same input must compile deterministically');
  assert.equal(compiled.status, 'draft-unresolved');
  assert.equal(compiled.gate.executionEligible, false);
  assert.equal(compiled.gate.promotionEligible, false);
  assert(compiled.gate.unresolved.includes('steps[1].idempotencyKey'));
  assert.equal(compiled.recipeDocument.steps[0].durableEffect, false);
  assert.equal(compiled.recipeDocument.steps[1].durableEffect, true);
  assert.equal(compiled.recipeDocument.capabilities.required[0].name, 'UNRESOLVED');
  assert.equal(compiled.recipeDocument.capabilities.required[0].setupRef, null);
  assert.equal(compiled.recipeDocument.interactionProfile.tempo.feedbackPause, 'observable-state');
  assert(compiled.gate.unresolved.includes('interactionProfile.patience.attemptBudget'));
  assert.match(compiled.source.inputFingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.match(compiled.recipeFingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.equal(normalized.parameters[0].name, 'report.title', 'parameters must normalize deterministically');
  const rendered = renderRecorderDraft(compiled);
  assert.match(rendered, /not executable or promotable/);
  assert.match(rendered, /```yaml/);
  assert.doesNotMatch(rendered, /https?:\/\//);

  assert.throws(() => normalizeRecorderIntake(fixture({ approved: false })), /approved analysis is required/);
  assert.throws(() => normalizeRecorderIntake(fixture({ unknown: true })), /unsupported field/);
  assert.throws(() => normalizeRecorderIntake(fixture({
    captureSummary: { ...fixture().captureSummary, containsClipboardContent: true },
  })), /privacy gate rejected/);
  assert.throws(() => normalizeRecorderIntake(fixture({
    steps: [{ kind: 'replay', text: 'Click coordinates.', evidenceRefs: [] }],
  })), /calculation\|action/);
  assert.throws(() => normalizeRecorderIntake(fixture({
    steps: [{ kind: 'calculation', text: 'Read https:\/\/private.example\/item', evidenceRefs: [] }],
  })), /must not contain full URLs/);
  assert.throws(() => normalizeRecorderIntake(fixture({
    intent: 'Use /Users/example/private/project for this repeated operation.',
  })), /absolute-posix-path/);
  assert.throws(() => normalizeRecorderIntake(fixture({
    steps: [{ kind: 'action', text: 'Use Bearer abcdefghijklmnopqrstuvwxyz.', evidenceRefs: [] }],
  })), /authorization-value/);
  assert.throws(() => normalizeRecorderIntake(fixture({
    parameters: [
      { name: 'item.id', description: 'First.', required: true },
      { name: 'item.id', description: 'Duplicate.', required: false },
    ],
  })), /duplicate parameter/);

  const input = path.join(tempRoot, 'intake.json');
  const output = path.join(tempRoot, 'draft.md');
  await fs.writeFile(input, `${JSON.stringify(fixture(), null, 2)}\n`, 'utf8');
  const dryRun = JSON.parse((await run(process.execPath, [
    cli,
    '--repo', tempRoot,
    '--input', 'intake.json',
    '--out', 'draft.md',
    '--json',
  ])).stdout);
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.access(output), /ENOENT/, 'dry-run must not create output');

  const applied = JSON.parse((await run(process.execPath, [
    cli,
    '--repo', tempRoot,
    '--input', 'intake.json',
    '--out', 'draft.md',
    '--apply',
    '--json',
  ])).stdout);
  assert.equal(applied.status, 'written');
  assert.equal(await fs.readFile(output, 'utf8'), rendered);
  const current = JSON.parse((await run(process.execPath, [
    cli,
    '--repo', tempRoot,
    '--input', 'intake.json',
    '--out', 'draft.md',
    '--apply',
    '--json',
  ])).stdout);
  assert.equal(current.status, 'current', 'idempotent reapply must not rewrite');

  await fs.writeFile(input, `${JSON.stringify(fixture({ intent: 'Prepare a different reviewed weekly summary.' }), null, 2)}\n`, 'utf8');
  await assert.rejects(
    run(process.execPath, [cli, '--repo', tempRoot, '--input', 'intake.json', '--out', 'draft.md', '--apply', '--json']),
    /output exists with different content/,
  );
  await assert.rejects(
    run(process.execPath, [cli, '--repo', tempRoot, '--input', 'intake.json', '--out', '../escape.md', '--json']),
    /must stay inside the repository/,
  );

  const schema = JSON.parse(await fs.readFile(path.join(
    root,
    'templates',
    'devrules',
    'repeatable-operation-intake.schema.json',
  ), 'utf8'));
  assert.equal(schema.properties.approved.const, true);
  assert.equal(schema.properties.captureSummary.properties.containsSecrets.const, false);
  assert.equal(schema.additionalProperties, false);
  console.log(`repeatable operation intake selftest: PASS (seed=${seed})`);
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
