#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  planAndroidEmulatorLeaseMutation as plan,
  reconcileAndroidEmulatorLeaseRegistry as reconcile,
  mutateAndroidEmulatorLeaseRegistry as mutate,
  readAndroidEmulatorLeaseRegistry as read,
} from './devrules-lib/android-emulator-lease-registry.mjs';

const empty = { schemaVersion: 2, updatedAt: '', leases: [] };
const owner = { projectId: 'fixture-project', taskId: 'fixture-task', avdName: 'Fixture_AVD', serial: 'emulator-5554', hostBootId: 'boot-before' };
const now = new Date('2026-09-20T04:00:00Z');
const registry = plan(empty, 'lease-claim', owner, new Date('2026-09-20T00:00:00Z')).registry;
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-android-lease-boundary-'));
try {
  const filePath = path.join(root, 'leases.json');
  const oldBytes = JSON.stringify(empty) + '\n';
  await fs.writeFile(filePath, oldBytes, { mode: 0o600 });
  for (const field of ['sourceAvdName', 'disposableReason']) {
    for (const invalid of [123, true, {}, [], '   ']) {
      const input = { ...owner, leaseKind: 'disposable', sourceAvdName: 'Source_AVD', disposableReason: 'isolated test', [field]: invalid };
      const result = await mutate({ command: 'lease-claim', input, filePath, apply: true, now });
      assert.equal(result.status, 'blocked', field);
      assert.match(result.reason, /disposable lease requires/);
      assert.equal(result.applied, false);
      assert.equal(await fs.readFile(filePath, 'utf8'), oldBytes);
      assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
      assert.equal((await read({ filePath })).available, true);
    }
  }
  for (const bootId of [true, 7, [], {}, null]) {
    const result = await mutate({ command: 'lease-claim', input: { ...owner, hostBootId: undefined, bootId }, filePath, apply: true, now });
    assert.equal(result.status, 'blocked');
    assert.match(result.reason, /bootId must be a string/);
    assert.equal(await fs.readFile(filePath, 'utf8'), oldBytes);
  }
  const valid = await mutate({ command: 'lease-claim', input: {
    ...owner, hostBootId: undefined, bootId: 'boot-alias', leaseKind: 'disposable', sourceAvdName: 'Source_AVD', disposableReason: 'isolated test',
  }, filePath, apply: true, now });
  assert.equal(valid.applied, true);
  assert.equal((await read({ filePath })).available, true);
  assert.equal(valid.lease.hostBootId, 'boot-alias');
  assert.equal(valid.lease.sessionEpoch, 'boot-alias');

  const lease = registry.leases[0];
  const options = { hostBootId: 'boot-before', adbInventory: { available: true, devices: [] }, processInventory: { available: true, processes: [] } };
  for (const field of ['bootId', 'hostBootId', 'sessionEpoch']) {
    assert.throws(() => reconcile(registry, { ...options, [field]: true }, now), /must be a string/);
  }
  const online = { serial: owner.serial, avdName: owner.avdName, state: 'device' };
  const released = { ...lease, releasedAt: '2026-09-20T01:00:00Z', state: 'REUSE_GRACE' };
  const releasedRegistry = { ...registry, leases: [released] };
  const before = structuredClone(releasedRegistry);
  const occupied = reconcile(releasedRegistry, { ...options, adbInventory: { available: true, devices: [online] } }, now);
  assert.equal(occupied.states[0].state, 'UNKNOWN');
  assert.equal(occupied.states[0].canReuse, false);
  assert.equal(occupied.plans.length, 0);
  assert.deepEqual(releasedRegistry, before);
  const absent = reconcile(releasedRegistry, options, now);
  assert.equal(absent.states[0].state, 'PROVEN_INACTIVE');
  assert.equal(absent.states[0].canReuse, true);

  const rebootConflict = { ...options, hostBootId: 'boot-after', adbInventory: { available: true, devices: [{ ...online, avdName: 'Other_AVD' }] } };
  const conflict = reconcile(registry, rebootConflict, now);
  assert.equal(conflict.states[0].state, 'UNKNOWN');
  assert.equal(conflict.states[0].evidence.kind, 'identity-conflict');
  assert.equal(conflict.plans.length, 0);
  assert.equal(conflict.registry.leases[0].releasedAt, '');
  const reserved = reconcile({ ...registry, leases: [{ ...lease, manualReservedUntil: '2026-09-20T05:00:00Z' }] }, rebootConflict, now);
  assert.equal(reserved.states[0].state, 'MANUAL_RESERVED');
  assert.equal(reserved.plans.length, 0);
  const rebootAbsent = reconcile(registry, { ...options, hostBootId: 'boot-after' }, now);
  assert.equal(rebootAbsent.states[0].state, 'INTERRUPTED');
  assert.equal(rebootAbsent.plans.length, 1);

  const recent = { ...released, taskId: 'second-owner', releasedAt: '2026-09-20T03:55:00Z' };
  const ownRecent = { ...released, releasedAt: '2026-09-20T03:55:00Z' };
  const explicitOwner = { ...owner, sessionEpoch: owner.hostBootId, leaseKind: 'persistent' };
  const ownReclaim = plan({ ...registry, leases: [ownRecent] }, 'lease-claim', explicitOwner, now);
  assert.equal(ownReclaim.status, 'planned');
  assert.equal(ownReclaim.registry.leases.length, 2);
  assert.deepEqual(ownReclaim.registry.leases[0], ownRecent);
  assert.equal(ownReclaim.lease.recoveryEvidence.kind, 'same-owner-reclaim');
  for (const changed of [
    { hostBootId: undefined }, { sessionEpoch: undefined },
    { hostBootId: 'boot-after' }, { sessionEpoch: 'different-epoch' },
    { taskId: 'other-task' }, { projectId: 'other-project' },
    { avdName: 'Different_AVD' }, { serial: 'emulator-5556' },
    { leaseKind: 'disposable', sourceAvdName: 'Source_AVD', disposableReason: 'isolated test' },
  ]) {
    const denied = plan({ ...registry, leases: [ownRecent] }, 'lease-claim', { ...explicitOwner, ...changed }, now);
    assert.equal(denied.status, 'blocked');
    assert.deepEqual(denied.registry.leases, [ownRecent]);
  }
  for (const releasedAt of ['invalid-time', '2026-09-20T05:00:00Z']) {
    assert.equal(plan({ ...registry, leases: [{ ...ownRecent, releasedAt }] }, 'lease-claim', explicitOwner, now).status, 'blocked');
  }
  for (const leases of [[ownRecent, recent], [recent, ownRecent]]) {
    assert.equal(plan({ ...registry, leases }, 'lease-claim', explicitOwner, now).status, 'blocked');
  }
  for (const leases of [[released, recent], [recent, released]]) {
    const next = plan({ ...registry, leases }, 'lease-claim', { ...owner, taskId: 'third-owner' }, now);
    assert.equal(next.status, 'blocked', 'every matching historical release must finish its grace period');
    assert.equal(next.registry.leases.length, 2);
  }
  const afterGrace = plan({ ...registry, leases: [released, recent] }, 'lease-claim', { ...owner, taskId: 'third-owner' }, new Date('2026-09-20T05:00:00Z'));
  assert.equal(afterGrace.status, 'planned');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('Android emulator lease boundary selftest: PASS');
