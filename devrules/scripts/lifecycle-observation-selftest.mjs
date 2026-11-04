#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  finishLifecycleObservation,
  startLifecycleObservation,
  summarizeLifecycleObservations,
} from './devrules-lib/lifecycle-observations.mjs';

const execFileAsync = promisify(execFile);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-lifecycle-observation-'));
const repo = path.join(root, 'repo');
const dataRoot = path.join(root, 'private-data');
const inputPath = path.join(root, 'finish.json');
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devrules.mjs');
const overview = {
  status: 'report',
  currentBrief: {
    state: 'waiting',
    phase: { status: 'known' },
    outcome: { status: 'known' },
    responsible: { status: 'known' },
    completionBoundary: { status: 'unavailable' },
    waiting: [{ kind: 'review' }],
    nextActions: [{ kind: 'review-work-item' }],
  },
  flowSignals: [],
  dataQuality: {
    sources: [
      { id: 'project-truth', status: 'available' },
      { id: 'git', status: 'available' },
      { id: 'agent-thread', status: 'available' },
      { id: 'lifecycle-handoff', status: 'not-applicable' },
    ],
    conflicts: [],
  },
};
const recovery = {
  materialCount: 3,
  materialKinds: ['project-truth', 'git', 'verification-evidence'],
  clarificationCount: 1,
  repeatedQuestionCount: 0,
  recoveryOutcome: 'clear',
  nextActionOutcome: 'followed',
  continuationOutcome: 'resumed',
  observedFrictions: ['missing-completion-boundary'],
};

try {
  await fs.mkdir(repo);
  execFileSync('git', ['init', '-q', repo]);
  execFileSync('git', ['-C', repo, 'config', 'user.name', 'devrules selftest']);
  execFileSync('git', ['-C', repo, 'config', 'user.email', 'devrules@example.invalid']);
  await fs.writeFile(path.join(repo, 'README.md'), 'fixture\n');
  execFileSync('git', ['-C', repo, 'add', 'README.md']);
  execFileSync('git', ['-C', repo, 'commit', '-qm', 'fixture']);

  const dryRun = await startLifecycleObservation({
    repo,
    dataRoot,
    homeDir: root,
    devrulesVersion: '5.9.0',
    startedAt: '2026-08-09T00:00:00.000Z',
    overview,
    monotonicNow: (() => { let value = 100; return () => (value += 25); })(),
  });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(await fs.stat(dataRoot).then(() => true).catch(() => false), false);
  assert.deepEqual(dryRun.observation.automaticFrictions, ['missing-completion-boundary']);
  assert.doesNotMatch(JSON.stringify(dryRun.observation), new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const started = await startLifecycleObservation({
    repo,
    dataRoot,
    homeDir: root,
    apply: true,
    devrulesVersion: '5.9.0',
    startedAt: '2026-08-09T00:00:00.000Z',
    overview,
    monotonicNow: (() => { let value = 100; return () => (value += 25); })(),
  });
  assert.equal(started.status, 'recorded');
  const observationFile = path.join(dataRoot, started.observation.repoRef, `${started.observation.observationId}.json`);
  const observationStat = await fs.stat(observationFile);
  const observationDirectoryStat = await fs.stat(path.dirname(observationFile));
  assert.equal(observationStat.isFile(), true);
  assert.equal(observationDirectoryStat.isDirectory(), true);
  if (process.platform !== 'win32') {
    assert.equal(observationStat.mode & 0o777, 0o600);
    assert.equal(observationDirectoryStat.mode & 0o777, 0o700);
  }

  const finishDryRun = await finishLifecycleObservation({
    repo,
    dataRoot,
    homeDir: root,
    observationId: started.observation.observationId,
    input: recovery,
    finishedAt: '2026-08-09T00:02:00.000Z',
  });
  assert.equal(finishDryRun.status, 'dry-run');
  assert.equal(JSON.parse(await fs.readFile(observationFile, 'utf8')).recovery, null);

  const finished = await finishLifecycleObservation({
    repo,
    dataRoot,
    homeDir: root,
    observationId: started.observation.observationId,
    input: recovery,
    finishedAt: '2026-08-09T00:02:00.000Z',
    apply: true,
  });
  assert.equal(finished.observation.recovery.durationMs, 120000);
  const repeated = await finishLifecycleObservation({
    repo,
    dataRoot,
    homeDir: root,
    observationId: started.observation.observationId,
    input: recovery,
    finishedAt: '2026-08-09T00:03:00.000Z',
    apply: true,
  });
  assert.equal(repeated.status, 'current');

  const summary = await summarizeLifecycleObservations({ repo, dataRoot, homeDir: root });
  assert.equal(summary.overall.started, 1);
  assert.equal(summary.overall.completed, 1);
  assert.equal(summary.overall.materialCount.p50, 3);
  assert.equal(summary.overall.nextActionFollowRate, 100);
  assert.equal(summary.byVersion['5.9.0'].recoveryDurationMs.p90, 120000);

  await fs.writeFile(inputPath, `${JSON.stringify(recovery)}\n`);
  const { stdout } = await execFileAsync(process.execPath, [
    CLI, 'lifecycle', 'observation', 'summary', '--repo', repo, '--data-root', dataRoot, '--json',
  ], { encoding: 'utf8' });
  const cli = JSON.parse(stdout);
  assert.equal(cli.command, 'lifecycle observation summary');
  assert.equal(cli.overall.completed, 1);

  await assert.rejects(
    () => finishLifecycleObservation({
      repo,
      dataRoot,
      observationId: started.observation.observationId,
      input: { ...recovery, materialCount: 1 },
      apply: true,
    }),
    /at least as large/,
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('lifecycle observation selftest: PASS');
