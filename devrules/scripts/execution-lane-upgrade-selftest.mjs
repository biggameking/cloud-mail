#!/usr/bin/env node
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { dispatchReadyCandidates } from './devrules-lib/execution-lane-dispatcher.mjs';
import { readExecutionLaneRegistry, runExecutionLaneCommand } from './devrules-lib/execution-lane-registry.mjs';
import { readExecutionLaneTrust } from './devrules-lib/execution-lane-trust.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'execution-lane-upgrade-'));
const filePath = path.join(root, 'execution-lanes.json');
const priorityFile = path.join(root, 'project-priorities.json');
const trustFile = path.join(root, 'execution-lane-trust.json');
const codexPath = path.join(root, 'bin', 'codex');
const ownerRoot = path.join(root, 'FixtureOwnerRoot');
const peerRoot = path.join(root, 'FixturePeerRoot');
const at = (minute) => new Date(`2026-08-10T08:${String(minute).padStart(2, '0')}:00.000Z`);

function legacyReady({ projectId, taskId, attemptKey, projectRoot, sessionId, sequence }) {
  return {
    lane: 'ios-heavy', projectId, taskId, attemptKey, projectRoot,
    state: 'ready', sequence, requestedAt: at(0).toISOString(),
    activatedAt: '', readyAt: at(1).toISOString(), lastHeartbeatAt: '',
    wakeTarget: { surface: 'codex', sessionId, cwd: projectRoot, commandPath: codexPath },
    reservationExpiresAt: at(2).toISOString(), reservationId: `legacy-${sequence}`, wakeState: 'armed',
  };
}

try {
  await Promise.all([
    fs.mkdir(path.dirname(codexPath), { recursive: true }),
    fs.mkdir(ownerRoot, { recursive: true }),
    fs.mkdir(peerRoot, { recursive: true }),
  ]);
  await fs.writeFile(codexPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  await fs.writeFile(filePath, `${JSON.stringify({
    schemaVersion: 1,
    updatedAt: at(1).toISOString(),
    nextSequence: 3,
    capacities: { 'ios-heavy': 2 },
    entries: [
      legacyReady({
        projectId: 'fixture-workload', taskId: 'orchestrated-task', attemptKey: 'migration-a',
        projectRoot: ownerRoot, sessionId: '019fa765-545d-7c71-92af-8f8ee8d9f658', sequence: 1,
      }),
      legacyReady({
        projectId: 'fixture-peer', taskId: 'peer-task', attemptKey: 'peer-v1',
        projectRoot: peerRoot, sessionId: '019fe078-bfdb-7b42-9765-84e42e921a75', sequence: 2,
      }),
    ],
    terminalAttempts: [],
  }, null, 2)}\n`);
  await fs.writeFile(priorityFile, `${JSON.stringify({
    schemaVersion: 1,
    updatedAt: at(0).toISOString(),
    entries: [{
      projectId: 'FixtureOwnerRoot', projectRoot: ownerRoot, manualScore: 10,
      lifecycle: 'development', reason: 'upgrade-fixture', updatedAt: at(0).toISOString(),
    }],
  }, null, 2)}\n`);

  const before = await readExecutionLaneRegistry({ filePath });
  assert.equal(before.migration.changed, true);
  assert.equal((await readExecutionLaneTrust({ filePath: trustFile })).initialized, false);

  const reconciled = await runExecutionLaneCommand({
    command: 'lane-reconcile', apply: true, filePath, priorityFile,
    lane: 'ios-heavy', readyReservationMinutes: 10,
    resourceAdmission: { capacity: 2, startAllowed: true, reason: 'resource-capacity-available' },
    now: at(20),
  });
  assert.equal(reconciled.applied, true);
  assert.equal(reconciled.expiredReservations.length, 2);
  assert.equal(reconciled.resumeCandidates.length, 2);
  assert.equal(reconciled.resumeCandidates[0].projectId, 'fixture-workload', 'owner priority must survive the legacy delegated workload identity');

  const spawns = [];
  const dispatched = await dispatchReadyCandidates({
    filePath, priorityFile, trustFile, initializeTrust: true,
    candidates: reconciled.resumeCandidates, now: at(21),
    spawnProcess(command, args) {
      spawns.push({ command, args });
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit('spawn'));
      return child;
    },
  });
  assert.equal(dispatched.status, 'pass');
  assert.equal(dispatched.dispatched, 2);
  assert.equal(dispatched.trustInitialization.applied, true);
  assert.equal(spawns.length, 2);

  const claimed = await runExecutionLaneCommand({
    command: 'lane-claim', apply: true, filePath, priorityFile,
    lane: 'ios-heavy', projectId: 'fixture-workload', projectRoot: ownerRoot,
    taskId: 'orchestrated-task', attemptKey: 'migration-a',
    wakeSessionId: '019fa765-545d-7c71-92af-8f8ee8d9f658', wakeCwd: ownerRoot, wakeCommandPath: codexPath,
    resourceAdmission: { capacity: 2, startAllowed: true, reason: 'resource-capacity-available' },
    now: at(22),
  });
  assert.equal(claimed.startAllowed, true);
  assert.equal(claimed.entry.state, 'active');
  assert.equal(claimed.entry.ownerProjectId, 'FixtureOwnerRoot');
  assert.equal(claimed.entry.workloadProjectId, 'fixture-workload');

  const after = await readExecutionLaneRegistry({ filePath });
  assert.equal(after.registry.schemaVersion, 2);
  assert.equal(after.migration.changed, false);
  assert.equal((await readExecutionLaneTrust({ filePath: trustFile })).initialized, true);
  assert.equal(after.registry.entries.some((entry) => entry.state === 'ready' && Date.parse(entry.reservationExpiresAt) <= at(22).getTime()), false);

  process.stdout.write('execution lane upgrade selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
