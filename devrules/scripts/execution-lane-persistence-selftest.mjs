#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { emptyExecutionLaneRegistry, planExecutionLaneMutation, readExecutionLaneRegistry, runExecutionLaneCommand } from './devrules-lib/execution-lane-registry.mjs';
import { validExecutionLaneRegistry } from './devrules-lib/execution-lane-storage.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lane-persistence-'));
const filePath = path.join(root, 'lanes.json');
const priorityFile = path.join(root, 'priorities.json');
const at = minute => new Date(Date.UTC(2026, 8, 20, 9, minute));
const owner = { lane: 'fixture', projectId: 'owner', taskId: 'task', attemptKey: 'owner', capacity: 1 };
try {
  let registry = emptyExecutionLaneRegistry();
  for (const [index, projectId] of ['owner', 'first', 'second'].entries()) {
    registry = planExecutionLaneMutation(registry, 'lane-claim', {
      ...owner, projectId, attemptKey: projectId, wakeSessionId: '019fe078-bfdb-7b42-9765-84e42e921a75',
      wakeCwd: root, wakeCommandPath: process.execPath,
    }, at(index)).registry;
  }
  assert.equal(validExecutionLaneRegistry(registry), true);
  const corruptions = [
    ['duplicate sequence', value => { value.entries[2].sequence = value.entries[1].sequence; }],
    ['cross-lane duplicate sequence', value => { value.entries[2].lane = 'other'; value.entries[2].sequence = value.entries[1].sequence; }],
    ['duplicate owner', value => { value.entries[2].projectId = value.entries[1].projectId; }],
    ['reused counter', value => { value.nextSequence = value.entries[2].sequence; }],
    ['counter behind entries', value => { value.nextSequence = 1; }],
  ];
  for (const [label, corrupt] of corruptions) for (const schemaVersion of [1, 2]) {
    const value = structuredClone(registry);
    corrupt(value);
    assert.equal(validExecutionLaneRegistry(value), false, `${label} must not satisfy persisted ownership invariants`);
    assert.throws(() => planExecutionLaneMutation(value, 'lane-release', { ...owner, outcome: 'passed' }, at(3)), /schema is invalid/);
    value.schemaVersion = schemaVersion;
    const bytes = `${JSON.stringify(value)}\n`;
    await fs.writeFile(filePath, bytes);
    assert.equal((await readExecutionLaneRegistry({ filePath })).available, false, `${label} cannot be migrated into valid ownership`);
    for (const command of ['lane-status', 'lane-claim', 'lane-release', 'lane-reconcile']) for (const apply of [false, true]) {
      const result = await runExecutionLaneCommand({ command, apply, filePath, priorityFile, ...owner, outcome: 'passed', now: at(3) });
      assert.equal(result.status, 'fail', `${label}: ${command}`);
      assert.equal(result.applied, false);
      assert.equal(result.startAllowed, false);
      assert.equal(result.resumeCandidates.length, 0);
      assert.equal(await fs.readFile(filePath, 'utf8'), bytes, 'rejection must preserve the original persisted bytes');
    }
  }
  // Owner identity is a tuple, not concatenated text; other lanes/tasks remain independent.
  for (const change of [{ lane: 'other' }, { taskId: 'other' }]) {
    const valid = structuredClone(registry);
    Object.assign(valid.entries[2], { projectId: valid.entries[1].projectId }, change);
    assert.equal(validExecutionLaneRegistry(valid), true);
  }
  for (const schemaVersion of [1, 2]) {
    await fs.writeFile(filePath, JSON.stringify({ ...registry, schemaVersion }));
    assert.equal((await readExecutionLaneRegistry({ filePath })).available, true);
    const released = await runExecutionLaneCommand({ command: 'lane-release', apply: true, filePath, priorityFile, ...owner, outcome: 'passed', now: at(3) });
    assert.equal(released.resumeCandidates.length, 1, 'valid persisted queues may reserve only the available slot');
    const readback = await readExecutionLaneRegistry({ filePath });
    assert.equal(readback.available, true);
    assert.equal(readback.registry.entries.filter(entry => entry.state === 'ready').length, 1);
    assert.equal(readback.registry.entries.filter(entry => entry.state === 'queued').length, 1);
  }
  console.log('execution lane persistence selftest: PASS (v1/v2 invalid ownership rejection and valid queue round trips)');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
