#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runExecutionLaneCommand } from './devrules-lib/execution-lane-registry.mjs';
import { readExecutionLaneRegistry } from './devrules-lib/execution-lane-storage.mjs';
import { runHeavyProcess } from './devrules-lib/heavy-process-runner.mjs';

async function waitUntil(read, predicate, label, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'heavy-process-e2e-'));
const filePath = path.join(root, 'lanes.json');
const priorityFile = path.join(root, 'priorities.json');
const starts = new Map();
const completed = new Map();

function options(id, durationMs) {
  return {
    filePath,
    priorityFile,
    lane: 'ios-heavy',
    projectId: `fixture-${id}`,
    projectRoot: root,
    taskId: `build-${id}`,
    attemptKey: `build-${id}:attempt-a`,
    workloadKind: 'xcode-build',
    command: [process.execPath, '-e', `setTimeout(() => process.exit(0), ${durationMs})`],
    cwd: root,
    recheckMs: 2_000,
  };
}

const dependencies = {
  inspectAdmission: async () => ({
    lane: 'ios-heavy', available: true, startAllowed: true, pressure: false,
    capacity: 6, targetCapacity: 6, softUpperCapacity: 9,
  }),
  spawnProcess: (command, args, spawnOptions) => {
    const id = String(spawnOptions.env.DEVRULES_E2E_ID || '');
    starts.set(id, Date.now());
    return spawn(command, args, spawnOptions);
  },
};

function run(id, durationMs) {
  const current = options(id, durationMs);
  current.env = { ...process.env, DEVRULES_E2E_ID: id };
  return runHeavyProcess(current, dependencies).then((result) => {
    completed.set(id, result);
    return result;
  });
}

try {
  const first = run('a', 5_000);
  const second = run('b', 8_000);
  const third = run('c', 8_000);
  try {
    await waitUntil(
      () => readExecutionLaneRegistry({ filePath }),
      (loaded) => loaded.registry.entries.filter((entry) => entry.state === 'active').length === 3,
      'three active weight-two builds', 15_000,
    );
  } catch (error) {
    const snapshot = await readExecutionLaneRegistry({ filePath });
    throw new Error(`${error.message}; starts=${JSON.stringify([...starts.keys()])}; completed=${JSON.stringify([...completed.entries()])}; entries=${JSON.stringify(snapshot.registry.entries)}`);
  }

  const fourth = run('d', 100);
  const queued = await waitUntil(
    () => readExecutionLaneRegistry({ filePath }),
    (loaded) => loaded.registry.entries.some((entry) => entry.taskId === 'build-d' && entry.state === 'queued'),
    'the fourth build to wait locally', 10_000,
  );
  assert.equal(starts.has('d'), false, 'queued work must not start a child outside admission');
  assert.equal(
    queued.registry.entries.filter((entry) => entry.state === 'active')
      .reduce((total, entry) => total + entry.resourceWeight, 0),
    5.4,
    'three builds must consume their fractional 1.8-unit workload estimates',
  );

  const firstResult = await first;
  assert.equal(firstResult.status, 'pass');
  await waitUntil(() => Promise.resolve(starts), (value) => value.has('d'), 'the queued child to start after release');
  assert(starts.get('d') >= starts.get('a'), 'the fourth child must start only after an admitted owner existed');

  const results = await Promise.all([second, third, fourth]);
  assert(results.every((result) => result.status === 'pass'));
  const finished = await readExecutionLaneRegistry({ filePath });
  assert.equal(finished.registry.entries.length, 0, 'every real child exit must release its active lease');
  assert.equal(finished.registry.terminalAttempts.length, 4);

  const ghostClaim = await runExecutionLaneCommand({
    command: 'lane-claim', apply: true, filePath, priorityFile,
    lane: 'ios-heavy', projectId: 'legacy', projectRoot: root,
    taskId: 'legacy-build', attemptKey: 'legacy-build:a',
    capacity: 1, resourceAdmission: { capacity: 1, startAllowed: false, reason: 'fixture-pressure' },
    resourceWeight: 1, workloadKind: 'legacy-heavy', waitMode: 'legacy',
  });
  assert.equal(ghostClaim.state, 'queued-resource');
  const reconciled = await runExecutionLaneCommand({
    command: 'lane-reconcile', apply: true, filePath, priorityFile,
    lane: 'ios-heavy', capacity: 6,
    resourceAdmission: { capacity: 6, startAllowed: true, reason: 'fixture-healthy' },
  });
  assert.equal(reconciled.entries.find((entry) => entry.taskId === 'legacy-build').state, 'parked');
  process.stdout.write('heavy process runner e2e selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
