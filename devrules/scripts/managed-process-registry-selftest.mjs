#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  applyManagedProcessTermination,
  classifyManagedProcess,
  createManagedProcessInventoryReader,
  planManagedProcessCleanup,
  planManagedProcessMutation,
  readManagedProcessRegistry,
  runManagedProcessCommand,
} from './devrules-lib/managed-process-registry.mjs';

let sharedInventoryInspections = 0;
const readSharedInventory = createManagedProcessInventoryReader(async () => {
  sharedInventoryInspections += 1;
  return { available: true, error: '', processes: [] };
});
assert.strictEqual(await readSharedInventory(), await readSharedInventory());
assert.equal(sharedInventoryInspections, 1, 'one maintenance pass should share one managed-process inventory');

const now = new Date('2026-07-24T00:00:00.000Z');
const baseProcess = {
  projectId: 'project-a',
  taskId: 'task-a',
  pid: 4101,
  processGroupId: 4101,
  parentPid: 1,
  name: 'dev-server',
  startTime: '2026-07-22T00:00:21.000Z',
  cwd: '/tmp/project-a',
  commandKind: 'dev-server',
  orphanPolicy: 'release-only',
  claimedAt: '2026-07-23T00:00:00.000Z',
  lastHeartbeatAt: '2026-07-23T00:00:00.000Z',
  releasedAt: '2026-07-23T00:00:00.000Z',
};

function inventoryFor(...processes) {
  return { available: true, error: '', processes };
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'managed-process-registry-selftest-'));
  const filePath = path.join(root, 'managed-processes.json');
  try {
    const empty = { schemaVersion: 1, updatedAt: '', processes: [] };
    const claimed = planManagedProcessMutation(empty, 'process-claim', {
      projectId: 'project-a', taskId: 'task-a', pid: 4101, processGroupId: 4101,
      parentPid: 1, name: 'dev-server', cwd: root, commandKind: 'dev-server', orphanPolicy: 'release-only',
      processStartTime: '2026-07-22T00:00:21.000Z',
    }, now);
    assert.equal(claimed.status, 'planned');
    assert.equal(claimed.process.releasedAt, '');
    assert.equal(planManagedProcessMutation(claimed.registry, 'process-release', {
      projectId: 'project-a', taskId: 'task-a', pid: 4101,
    }, now).status, 'planned');

    const released = { ...baseProcess };
    const active = {
      ...baseProcess,
      taskId: 'task-active',
      pid: 4102,
      processGroupId: 4102,
      startTime: '2026-07-22T00:00:22.000Z',
      lastHeartbeatAt: now.toISOString(),
      releasedAt: '',
    };
    const staleUnknown = {
      ...baseProcess,
      taskId: 'task-unknown',
      pid: 4103,
      processGroupId: 4103,
      startTime: '2026-07-22T00:00:23.000Z',
      releasedAt: '',
      orphanPolicy: 'release-only',
    };
    const nonLeader = {
      ...released,
      taskId: 'task-nonleader',
      pid: 4104,
      processGroupId: 5004,
      startTime: '2026-07-22T00:00:24.000Z',
    };
    assert.equal(classifyManagedProcess(released, { pid: 4101, processGroupId: 4101, name: 'dev-server', startTime: released.startTime }, { nowMs: now.getTime() }).state, 'PROVEN_ORPHAN');
    assert.equal(classifyManagedProcess(active, { pid: 4102, processGroupId: 4102, name: 'dev-server', startTime: active.startTime }, { nowMs: now.getTime() }).state, 'ACTIVE');
    assert.equal(classifyManagedProcess(staleUnknown, { pid: 4103, processGroupId: 4103, name: 'dev-server', startTime: staleUnknown.startTime }, { nowMs: now.getTime() }).state, 'UNKNOWN');
    assert.equal(classifyManagedProcess(released, { pid: 4101, processGroupId: 9999, name: 'dev-server' }, { nowMs: now.getTime() }).state, 'UNKNOWN');

    await fs.writeFile(filePath, `${JSON.stringify({ schemaVersion: 1, updatedAt: now.toISOString(), processes: [released, active, staleUnknown, nonLeader] })}\n`, { mode: 0o600 });
    const plan = await planManagedProcessCleanup({
      filePath,
      nowMs: now.getTime(),
      inventory: inventoryFor(
        { pid: 4101, processGroupId: 4101, parentPid: 1, name: 'dev-server', startTime: '2026-07-22T00:00:21.000Z' },
        { pid: 4102, processGroupId: 4102, parentPid: 1, name: 'dev-server', startTime: '2026-07-22T00:00:22.000Z' },
        { pid: 4103, processGroupId: 4103, parentPid: 1, name: 'dev-server', startTime: '2026-07-22T00:00:23.000Z' },
        { pid: 4104, processGroupId: 5004, parentPid: 1, name: 'dev-server', startTime: '2026-07-22T00:00:24.000Z' },
      ),
    });
    assert.equal(plan.available, true);
    assert.deepEqual(plan.actions.map((action) => action.pid), [4101]);
    assert.match(plan.states[4104].reason, /process-group leader/);

    let terminatedPid = 0;
    const applied = await applyManagedProcessTermination(plan.actions[0], {
      filePath,
      nowMs: now.getTime(),
      inventory: inventoryFor({ pid: 4101, processGroupId: 4101, parentPid: 1, name: 'dev-server', startTime: released.startTime }),
      terminate: (pid) => { terminatedPid = pid; },
    });
    assert.equal(applied.applied, true);
    assert.equal(terminatedPid, 4101);

    const claim = await runManagedProcessCommand({
      command: 'process-claim', apply: true, filePath: path.join(root, 'command.json'),
      projectId: 'project-b', taskId: 'task-b', pid: 4201, processGroupId: 4201, parentPid: 1,
      name: 'worker', cwd: root, commandKind: 'one-shot', now,
      processStartTime: '2026-07-22T00:00:01.000Z',
    });
    assert.equal(claim.status, 'pass');
    const status = await readManagedProcessRegistry({ filePath: path.join(root, 'command.json') });
    assert.equal(status.registry.processes.length, 1);
    const dryRelease = await runManagedProcessCommand({
      command: 'process-release', filePath: path.join(root, 'command.json'),
      projectId: 'project-b', taskId: 'task-b', pid: 4201, now,
    });
    assert.equal(dryRelease.status, 'dry-run');

    const staleLockPath = path.join(root, 'stale-lock.json');
    await fs.writeFile(staleLockPath, `${JSON.stringify({ schemaVersion: 1, updatedAt: '', processes: [] })}\n`, { mode: 0o600 });
    await fs.writeFile(`${staleLockPath}.lock`, '999999\n', { mode: 0o600 });
    const staleReclaim = await runManagedProcessCommand({
      command: 'process-claim', apply: true, filePath: staleLockPath,
      projectId: 'project-c', taskId: 'task-c', pid: 4301, processGroupId: 4301, parentPid: 1,
      name: 'worker', cwd: root, commandKind: 'one-shot', now,
      processStartTime: '2026-07-22T00:00:41.000Z',
    });
    assert.equal(staleReclaim.status, 'pass', 'stale lock with dead PID must be reclaimed');

    const agedLockPath = path.join(root, 'aged-lock.json');
    await fs.writeFile(agedLockPath, `${JSON.stringify({ schemaVersion: 1, updatedAt: '', processes: [] })}\n`, { mode: 0o600 });
    await fs.writeFile(`${agedLockPath}.lock`, 'not-a-pid\n', { mode: 0o600 });
    const oldTime = new Date(Date.now() - 10 * 60 * 1000);
    await fs.utimes(`${agedLockPath}.lock`, oldTime, oldTime);
    const agedReclaim = await runManagedProcessCommand({
      command: 'process-claim', apply: true, filePath: agedLockPath,
      projectId: 'project-d', taskId: 'task-d', pid: 4401, processGroupId: 4401, parentPid: 1,
      name: 'worker', cwd: root, commandKind: 'one-shot', now,
      processStartTime: '2026-07-22T00:00:21.000Z',
    });
    assert.equal(agedReclaim.status, 'pass', 'stale lock with unparseable content and old mtime must be reclaimed');

    process.stdout.write('managed process registry selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`managed process registry selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
