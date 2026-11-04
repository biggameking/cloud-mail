#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { recordProjectInteraction } from '../hooks/project-activity-core.mjs';
import {
  automaticProjectPriorityScore,
  emptyProjectPriorityRegistry,
  readProjectPriorityRegistry,
  resolveProjectPriority,
  runProjectPriorityCommand,
} from './devrules-lib/project-priority-registry.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'project-priority-selftest-'));
const repo = path.join(root, 'repo');
const activityDir = path.join(root, 'activity');
const filePath = path.join(root, 'config', 'project-priorities.json');
const now = new Date('2026-08-09T00:00:00.000Z');

try {
  await fs.mkdir(path.join(repo, '.git'), { recursive: true });
  assert.equal(automaticProjectPriorityScore({ status: 'missing' }), 4);

  const activityOptions = { env: { DEVRULES_PROJECT_ACTIVITY_DIR: activityDir }, now };
  recordProjectInteraction(repo, 'cursor', { ...activityOptions, interactionKind: 'prompt' });
  recordProjectInteraction(repo, 'claude', { ...activityOptions, interactionKind: 'prompt' });
  recordProjectInteraction(repo, 'codex', { ...activityOptions, interactionKind: 'prompt' });
  recordProjectInteraction(repo, 'codex', { ...activityOptions, interactionKind: 'test' });

  const priorActivityDir = process.env.DEVRULES_PROJECT_ACTIVITY_DIR;
  process.env.DEVRULES_PROJECT_ACTIVITY_DIR = activityDir;
  try {
    const automatic = resolveProjectPriority({
      registry: emptyProjectPriorityRegistry(), projectId: 'sample', projectRoot: repo, now,
    });
    assert.equal(automatic.score, 8, 'current substantive cross-tool activity must reach the automatic ceiling');
    assert.equal(automatic.band, 'standard');

    const dryRun = await runProjectPriorityCommand({
      command: 'priority-set', filePath, projectId: 'sample', projectRoot: repo,
      manualScore: 10, lifecycle: 'development', reason: 'critical', now,
    });
    assert.equal(dryRun.status, 'dry-run');
    await assert.rejects(fs.access(filePath), 'dry-run must not create device state');

    const applied = await runProjectPriorityCommand({
      command: 'priority-set', apply: true, filePath, projectId: 'sample', projectRoot: repo,
      manualScore: 10, lifecycle: 'development', reason: 'critical', now,
    });
    assert.equal(applied.applied, true);
    assert.equal((await fs.stat(filePath)).isFile(), true);
    assert.equal((await fs.stat(path.dirname(filePath))).isDirectory(), true);
    if (process.platform !== 'win32') {
      assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
      assert.equal((await fs.stat(path.dirname(filePath))).mode & 0o777, 0o700);
    }
    const unchanged = await runProjectPriorityCommand({
      command: 'priority-set', apply: true, filePath, projectId: 'sample', projectRoot: repo,
      manualScore: 10, lifecycle: 'development', reason: 'critical', now: new Date(now.getTime() + 500),
    });
    assert.equal(unchanged.status, 'unchanged', 'reapplying identical device priority must not rewrite state');
    assert.equal(unchanged.applied, false);
    const loaded = await readProjectPriorityRegistry({ filePath });
    const critical = resolveProjectPriority({ registry: loaded.registry, projectId: 'sample', projectRoot: repo, now });
    assert.equal(critical.score, 10);
    assert.equal(critical.band, 'critical');

    await runProjectPriorityCommand({
      command: 'priority-set', apply: true, filePath, projectId: 'sample', projectRoot: repo,
      lifecycle: 'launched', now: new Date(now.getTime() + 1_000),
    });
    const launchedLoaded = await readProjectPriorityRegistry({ filePath });
    assert.equal(launchedLoaded.registry.entries[0].lifecycle, 'launched');
    assert.equal(launchedLoaded.registry.entries[0].manualScore, 10, 'lifecycle updates must preserve an existing forced score');
  } finally {
    if (priorActivityDir === undefined) delete process.env.DEVRULES_PROJECT_ACTIVITY_DIR;
    else process.env.DEVRULES_PROJECT_ACTIVITY_DIR = priorActivityDir;
  }
  process.stdout.write('project priority registry selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
