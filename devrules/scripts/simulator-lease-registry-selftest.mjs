#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readSimulatorLeaseRegistry, runSimulatorLeaseCommand } from './devrules-lib/simulator-lease-registry.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'simulator-lease-registry-'));
const filePath = path.join(root, 'leases.json');
const identity = { projectId: 'project-a', taskId: 'task-a', udid: 'UDID-A', deviceFamily: 'iphone' };
try {
  const dryRun = await runSimulatorLeaseCommand({ command: 'lease-claim', filePath, ...identity });
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.access(filePath), 'dry-run must not create device state');

  const claimed = await runSimulatorLeaseCommand({ command: 'lease-claim', apply: true, filePath, ...identity, now: new Date('2026-01-01T00:00:00Z') });
  assert.equal(claimed.status, 'pass');
  assert.equal(claimed.lease.claimedAt, '2026-01-01T00:00:00.000Z');
  if (process.platform !== 'win32') assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);

  const stale = { schemaVersion: 2, hostname: os.hostname(),
    token: '00000000-0000-4000-8000-000000000001', pid: 2_147_483_647,
    createdAt: '2020-01-01T00:00:00.000Z' };
  await fs.writeFile(`${filePath}.lock`, JSON.stringify(stale));
  const recovered = await runSimulatorLeaseCommand({ command: 'lease-heartbeat', apply: true, filePath, ...identity });
  assert.equal(recovered.status, 'pass', 'dead local lock holder recovers without dropping lease data');
  for (const unknown of [{ ...stale, hostname: 'other-device' }, { ...stale, hostname: undefined }, { ...stale, pid: process.pid }]) {
    await fs.writeFile(`${filePath}.lock`, JSON.stringify(unknown));
    const protectedLock = await runSimulatorLeaseCommand({ command: 'lease-heartbeat', apply: true, filePath, ...identity });
    assert.equal(protectedLock.status, 'fail', 'foreign, legacy and live owners remain protected');
    assert.deepEqual(JSON.parse(await fs.readFile(`${filePath}.lock`, 'utf8')), JSON.parse(JSON.stringify(unknown)));
  }
  await fs.rm(`${filePath}.lock`);

  const caseVariantRefresh = await runSimulatorLeaseCommand({
    command: 'lease-claim', apply: true, filePath,
    projectId: 'PROJECT-A', taskId: identity.taskId, udid: 'udid-a', deviceFamily: 'iphone',
    now: new Date('2026-01-01T00:01:00Z'),
  });
  assert.equal(caseVariantRefresh.status, 'pass', 'the same exact task/device lease must be idempotent across UDID/project casing');
  assert.equal(caseVariantRefresh.leases.filter((lease) => lease.udid.toUpperCase() === 'UDID-A').length, 1);
  assert.equal(caseVariantRefresh.lease.udid, identity.udid, 'a refresh must preserve the canonical stored UDID');

  const conflict = await runSimulatorLeaseCommand({
    command: 'lease-claim', apply: true, filePath, projectId: 'project-b', taskId: 'task-b', udid: identity.udid,
    deviceFamily: 'iphone',
  });
  assert.equal(conflict.status, 'fail');
  assert.equal(conflict.errorCode, 'exact-udid-conflict');
  assert.deepEqual(conflict.conflict, {
    scope: 'exact-udid',
    udid: identity.udid,
    owner: { projectId: 'project-a', taskId: 'task-a', leaseKind: 'persistent' },
  }, 'an exact-device conflict must identify only the contested resource and owner');

  const projectConflict = await runSimulatorLeaseCommand({
    command: 'lease-claim', apply: true, filePath,
    projectId: identity.projectId, taskId: 'task-a-2', udid: 'UDID-A2',
    deviceFamily: 'iphone',
  });
  assert.equal(projectConflict.status, 'fail');
  assert.match(projectConflict.error, /one active Simulator per project, device family, and lease kind/i);
  assert.equal(projectConflict.errorCode, 'project-family-capacity');
  assert.equal(projectConflict.conflict.scope, 'project-family-capacity');
  assert.equal(projectConflict.conflict.owner.taskId, 'task-a');
  assert.match(projectConflict.error, /not a project-wide task mutex/i);

  const disposableIdentity = {
    projectId: identity.projectId,
    taskId: identity.taskId,
    udid: 'UDID-DISPOSABLE',
    deviceFamily: 'iphone',
    sourceUdid: identity.udid,
    disposableReason: 'clean-device-state',
    deviceTypeIdentifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-17',
    runtimeIdentifier: 'com.apple.CoreSimulator.SimRuntime.iOS-26-5',
  };
  const disposableClaim = await runSimulatorLeaseCommand({
    command: 'lease-claim', apply: true, filePath, ...disposableIdentity,
  });
  assert.equal(disposableClaim.status, 'pass', 'one disposable lineage slot may coexist with the persistent family slot');
  assert.equal(disposableClaim.lease.leaseKind, 'disposable');
  assert.equal(disposableClaim.lease.sourceUdid, identity.udid);
  assert.equal(disposableClaim.lease.disposableReason, 'clean-device-state');
  const secondDisposable = await runSimulatorLeaseCommand({
    command: 'lease-claim', apply: true, filePath,
    ...disposableIdentity, taskId: 'task-a-2', udid: 'UDID-DISPOSABLE-2',
  });
  assert.equal(secondDisposable.status, 'fail');
  assert.match(secondDisposable.error, /one active Simulator per project, device family, and lease kind/i);
  const selfLineage = await runSimulatorLeaseCommand({
    command: 'lease-claim', filePath,
    ...disposableIdentity, udid: identity.udid,
  });
  assert.equal(selfLineage.status, 'fail', 'a disposable target cannot be its own persistent source');

  const malformedFile = path.join(root, 'malformed-disposable-leases.json');
  await fs.writeFile(malformedFile, `${JSON.stringify({
    schemaVersion: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    leases: [{
      ...disposableClaim.lease,
      sourceUdid: '',
    }],
  }, null, 2)}\n`);
  const malformedStatus = await runSimulatorLeaseCommand({ command: 'lease-status', filePath: malformedFile });
  assert.equal(malformedStatus.status, 'fail', 'stored disposable lineage must remain complete when read back');
  assert.match(malformedStatus.error, /schema is invalid/i);

  const ipadIdentity = { projectId: identity.projectId, taskId: identity.taskId, udid: 'UDID-IPAD', deviceFamily: 'ipad' };
  const ipadClaim = await runSimulatorLeaseCommand({ command: 'lease-claim', apply: true, filePath, ...ipadIdentity });
  assert.equal(ipadClaim.status, 'pass', 'a project may hold one iPhone and one iPad lease');

  const heartbeat = await runSimulatorLeaseCommand({ command: 'lease-heartbeat', apply: true, filePath, ...identity, now: new Date('2026-01-01T00:05:00Z') });
  assert.equal(heartbeat.lease.claimedAt, claimed.lease.claimedAt);
  assert.equal(heartbeat.lease.lastHeartbeatAt, '2026-01-01T00:05:00.000Z');

  const manual = await runSimulatorLeaseCommand({
    command: 'lease-reserve-manual', apply: true, filePath, ...identity, manualReservationMinutes: 30, now: new Date('2026-01-01T00:10:00Z'),
  });
  assert.equal(manual.lease.manualReservedUntil, '2026-01-01T00:40:00.000Z');
  assert.equal(manual.lease.reclaimAfterManualReservation, true);

  const resumed = await runSimulatorLeaseCommand({ command: 'lease-heartbeat', apply: true, filePath, ...identity, now: new Date('2026-01-01T00:15:00Z') });
  assert.equal(resumed.lease.manualReservedUntil, '', 'resumed automation cancels the manual handoff');
  assert.equal(resumed.lease.reclaimAfterManualReservation, false);

  const released = await runSimulatorLeaseCommand({ command: 'lease-release', apply: true, filePath, ...identity, now: new Date('2026-01-01T00:20:00Z') });
  assert.equal(released.lease.releasedAt, '2026-01-01T00:20:00.000Z');
  const secondIdentity = { projectId: identity.projectId, taskId: identity.taskId, udid: 'UDID-A2', deviceFamily: 'iphone' };
  const secondClaim = await runSimulatorLeaseCommand({ command: 'lease-claim', apply: true, filePath, ...secondIdentity, now: new Date('2026-01-01T00:21:00Z') });
  assert.equal(secondClaim.status, 'pass', 'a project may claim a replacement UDID after releasing its previous lease');
  const otherIdentity = { projectId: 'project-b', taskId: 'task-b', udid: 'UDID-B', deviceFamily: 'iphone' };
  await runSimulatorLeaseCommand({ command: 'lease-claim', apply: true, filePath, ...otherIdentity, now: new Date('2026-01-01T00:22:00Z') });
  const stoppedTask = await runSimulatorLeaseCommand({
    command: 'lease-release-task', apply: true, filePath,
    projectId: identity.projectId, taskId: identity.taskId,
    now: new Date('2026-01-01T00:23:00Z'),
  });
  assert.equal(stoppedTask.status, 'pass');
  assert.equal(stoppedTask.releasedLeases.length, 3, 'conversation stop releases persistent and disposable task leases');
  assert.deepEqual(stoppedTask.releasedLeases.map((lease) => lease.deviceFamily).sort(), ['ipad', 'iphone', 'iphone']);
  const status = await runSimulatorLeaseCommand({ command: 'lease-status', filePath });
  assert.equal(status.leases.length, 5);
  assert(status.leases.filter((lease) => lease.projectId === identity.projectId && lease.taskId === identity.taskId).every((lease) => lease.releasedAt));
  assert.equal(status.leases.find((lease) => lease.udid === otherIdentity.udid).releasedAt, '');

  await fs.writeFile(`${filePath}.lock`, 'held', { encoding: 'utf8', mode: 0o600 });
  const locked = await runSimulatorLeaseCommand({
    command: 'lease-claim', apply: true, filePath, projectId: 'project-b', taskId: 'task-b', udid: 'UDID-B',
    deviceFamily: 'iphone',
  });
  assert.equal(locked.status, 'fail');
  assert.match(locked.error, /holds lock/);
  await fs.rm(`${filePath}.lock`);

  const legacyFile = path.join(root, 'legacy-leases.json');
  await fs.writeFile(legacyFile, `${JSON.stringify({ schemaVersion: 1, updatedAt: '', leases: [{
    projectId: 'legacy-project', taskId: 'legacy-task', udid: 'LEGACY-IPAD',
    claimedAt: '2026-01-01T00:00:00.000Z', lastHeartbeatAt: '2026-01-01T00:00:00.000Z', releasedAt: '',
  }] }, null, 2)}\n`, 'utf8');
  const migrated = await runSimulatorLeaseCommand({
    command: 'lease-migrate-families', apply: true, filePath: legacyFile,
    deviceFamiliesByUdid: { 'LEGACY-IPAD': 'ipad' },
  });
  assert.equal(migrated.status, 'pass');
  assert.equal(migrated.leases[0].deviceFamily, 'ipad');

  await fs.writeFile(filePath, '{broken', 'utf8');
  assert.equal((await readSimulatorLeaseRegistry({ filePath })).available, false, 'malformed registry must fail closed');
  process.stdout.write('simulator lease registry selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
