#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ensureMemory } from './devrules-lib/instance-bootstrap.mjs';
import { REQUIRED_DEBUG } from './devrules-lib/repo-init-assets.mjs';
import { runDebugCommand } from './devrules-lib/debug-experience-command.mjs';

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-debug-init-'));
const firstActions = [];
try {
  await ensureMemory(repo, ['src'], [], [], ['javascript'], true, firstActions, { historyBootstrap: false });
  for (const relative of REQUIRED_DEBUG) {
    await fs.access(path.join(repo, 'devrules', 'debug', relative));
  }
  assert.equal((await runDebugCommand('audit', { repo })).status, 'pass');

  const casePath = path.join(repo, 'case.json');
  await fs.writeFile(casePath, `${JSON.stringify({
    title: 'Web build cache mismatch',
    signature: 'web-build-cache',
    boundary: 'web-build',
    symptom: 'The current bundle uses stale generated metadata.',
    expected: 'The bundle matches current sources.',
    actual: 'A stale generated module is loaded.',
    environment: { platform: 'web', stack: ['javascript'] },
    reproduction: { steps: ['Run the build.'] },
    problemOracle: {
      kind: 'command',
      procedure: 'Run the project build for the current source revision.',
      failureSignal: 'The bundle loads stale generated metadata.',
      passSignal: 'The bundle loads metadata generated from the current sources.',
      environmentBinding: ['Same source revision and build target.'],
    },
    baseline: {
      status: 'reproduced',
      observedAt: '2026-08-13T06:00:00.000Z',
      observation: 'The current build loads stale generated metadata.',
      evidenceRefs: [],
    },
    scopeAssessment: {
      classification: 'local',
      owner: 'generated metadata build step',
      rationale: 'The stale artifact is owned by one generated-output boundary.',
      signals: ['One generated-output owner.'],
    },
  }, null, 2)}\n`, 'utf8');
  const captured = await runDebugCommand('capture', { repo, input: casePath, apply: true, now: '2026-08-13T06:00:00.000Z' });
  const canonicalPath = path.join(repo, 'devrules', 'debug', 'cases', `${captured.case.id}.json`);
  const before = await fs.readFile(canonicalPath, 'utf8');

  const secondActions = [];
  await ensureMemory(repo, ['src'], [], [], ['javascript'], true, secondActions, { historyBootstrap: false });
  assert.equal(await fs.readFile(canonicalPath, 'utf8'), before, 'initialization rerun must preserve project-owned cases');
  assert(secondActions.filter((item) => item.path?.includes(`${path.sep}debug${path.sep}`)).every((item) => item.action === 'skip'));
  assert.equal((await runDebugCommand('audit', { repo })).status, 'pass');
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

console.log('debug experience initialization selftest: PASS');
