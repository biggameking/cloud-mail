#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  ANDROID_EMULATOR_LEASE_STATES,
  migrateAndroidEmulatorLeaseRegistry,
  mutateAndroidEmulatorLeaseRegistry,
  planAndroidEmulatorLeaseMutation,
  readAndroidEmulatorLeaseRegistry,
  reconcileAndroidEmulatorLeaseRegistry,
} from './devrules-lib/android-emulator-lease-registry.mjs';

const NOW = new Date('2026-08-11T00:00:00.000Z');
const OLD = new Date('2026-08-10T22:00:00.000Z');

function legacyLease(overrides = {}) {
  return {
    projectId: 'project-a',
    taskId: 'task-a',
    avdName: 'project-a-dev',
    serial: 'emulator-5554',
    leaseKind: 'persistent',
    sourceAvdName: '',
    disposableReason: '',
    claimedAt: '2026-08-10T20:00:00.000Z',
    lastHeartbeatAt: '2026-08-10T23:59:00.000Z',
    manualReservedUntil: '',
    releasedAt: '',
    ...overrides,
  };
}

function v2Lease(overrides = {}) {
  return {
    ...legacyLease(),
    hostBootId: 'boot-old',
    sessionEpoch: 'boot-old',
    ownerPid: 41,
    ownerStartedAt: '2026-08-10T20:00:01.000Z',
    state: ANDROID_EMULATOR_LEASE_STATES.ACTIVE,
    reclaimAfterManualReservation: false,
    recoveryEvidence: {
      kind: 'claim',
      observedAt: '2026-08-10T20:00:00.000Z',
      hostBootId: 'boot-old',
      serial: 'emulator-5554',
      avdName: 'project-a-dev',
      ownerPid: 41,
      adbInventoryAvailable: true,
      processInventoryAvailable: true,
      exactSerialObserved: true,
      exactAvdObserved: true,
      exactProcessCount: 1,
    },
    ...overrides,
  };
}

const legacyRegistry = { schemaVersion: 1, updatedAt: '', leases: [legacyLease()] };
const migrated = migrateAndroidEmulatorLeaseRegistry(legacyRegistry, { now: NOW });
assert.equal(migrated.schemaVersion, 2, 'migration emits schema v2');
assert.equal(migrated.leases[0].hostBootId, '', 'v1 migration never guesses the current boot');
assert.equal(migrated.leases[0].state, ANDROID_EMULATOR_LEASE_STATES.ACTIVE);
assert.equal(migrated.leases[0].recoveryEvidence.kind, 'schema-v1-migration');

const claimed = planAndroidEmulatorLeaseMutation(legacyRegistry, 'lease-claim', {
  projectId: 'project-a',
  taskId: 'task-a',
  avdName: 'project-a-dev',
  serial: 'emulator-5554',
  hostBootId: 'boot-current',
  sessionEpoch: 'boot-current',
  ownerPid: 42,
  ownerStartedAt: '2026-08-11T00:00:01.000Z',
}, NOW);
assert.equal(claimed.status, 'planned');
assert.equal(claimed.registry.schemaVersion, 2, 'first planned mutation upgrades v1 in memory');
assert.equal(claimed.lease.hostBootId, 'boot-current');
assert.equal(claimed.lease.ownerPid, 42);

const activeResult = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({ hostBootId: 'boot-current', sessionEpoch: 'boot-current' })],
}, {
  hostBootId: 'boot-current',
  adbInventory: [{ serial: 'emulator-5554', avdName: 'project-a-dev', state: 'device' }],
  processInventory: { available: true, processes: [{ pid: 41, startedAt: '2026-08-10T20:00:01.000Z', serial: 'emulator-5554', projectId: 'project-a', taskId: 'task-a' }] },
}, NOW);
assert.equal(activeResult.states[0].state, ANDROID_EMULATOR_LEASE_STATES.ACTIVE);
assert.equal(activeResult.plans.length, 0);

const exactEmulatorRuntime = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({ hostBootId: 'boot-current', sessionEpoch: 'boot-current', ownerPid: null, ownerStartedAt: '' })],
}, {
  hostBootId: 'boot-current',
  adbInventory: [{ serial: 'emulator-5554', avdName: 'project-a-dev', state: 'device' }],
  processInventory: { available: true, processes: [{ pid: 51, avdName: 'project-a-dev', lanes: ['emulator'] }] },
}, NOW);
assert.equal(exactEmulatorRuntime.states[0].state, ANDROID_EMULATOR_LEASE_STATES.ACTIVE, 'exact AVD emulator runtime is trusted without guessing controller ownership');

const manualResult = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({
    hostBootId: 'boot-current',
    sessionEpoch: 'boot-current',
    manualReservedUntil: '2026-08-11T00:30:00.000Z',
    reclaimAfterManualReservation: true,
    state: ANDROID_EMULATOR_LEASE_STATES.MANUAL_RESERVED,
  })],
}, {
  hostBootId: 'boot-current',
  adbInventory: { available: true, devices: [] },
  processInventory: { available: true, processes: [] },
}, NOW);
assert.equal(manualResult.states[0].state, ANDROID_EMULATOR_LEASE_STATES.MANUAL_RESERVED);

const manualGraceResult = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({
    hostBootId: 'boot-current',
    sessionEpoch: 'boot-current',
    manualReservedUntil: '2026-08-10T23:45:00.000Z',
    reclaimAfterManualReservation: true,
    state: ANDROID_EMULATOR_LEASE_STATES.MANUAL_RESERVED,
  })],
}, {
  hostBootId: 'boot-current',
  adbInventory: { available: true, devices: [] },
  processInventory: { available: true, processes: [] },
}, NOW);
assert.equal(manualGraceResult.states[0].state, ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE);
assert.equal(manualGraceResult.states[0].canReuse, false);

const manualInactiveResult = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({
    hostBootId: 'boot-current',
    sessionEpoch: 'boot-current',
    manualReservedUntil: '2026-08-10T20:00:00.000Z',
    reclaimAfterManualReservation: true,
    state: ANDROID_EMULATOR_LEASE_STATES.MANUAL_RESERVED,
  })],
}, {
  hostBootId: 'boot-current',
  adbInventory: { available: true, devices: [] },
  processInventory: { available: true, processes: [] },
}, NOW);
assert.equal(manualInactiveResult.states[0].state, ANDROID_EMULATOR_LEASE_STATES.PROVEN_INACTIVE);
assert.equal(manualInactiveResult.states[0].canReuse, true);

const graceResult = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({
    hostBootId: 'boot-current',
    sessionEpoch: 'boot-current',
    releasedAt: '2026-08-10T23:45:00.000Z',
    lastHeartbeatAt: '2026-08-10T23:45:00.000Z',
    state: ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE,
  })],
}, {
  hostBootId: 'boot-current',
  adbInventory: { available: true, devices: [] },
  processInventory: { available: true, processes: [] },
}, NOW);
assert.equal(graceResult.states[0].state, ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE);
assert.equal(graceResult.states[0].canReuse, false);

const inactiveResult = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({
    hostBootId: 'boot-current',
    sessionEpoch: 'boot-current',
    releasedAt: '2026-08-10T20:00:00.000Z',
    lastHeartbeatAt: '2026-08-10T20:00:00.000Z',
    state: ANDROID_EMULATOR_LEASE_STATES.REUSE_GRACE,
  })],
}, {
  hostBootId: 'boot-current',
  adbInventory: { available: true, devices: [] },
  processInventory: { available: true, processes: [] },
}, NOW);
assert.equal(inactiveResult.states[0].state, ANDROID_EMULATOR_LEASE_STATES.PROVEN_INACTIVE);
assert.equal(inactiveResult.states[0].canReuse, true);

const staleUnknown = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({
    hostBootId: 'boot-current',
    sessionEpoch: 'boot-current',
    lastHeartbeatAt: '2026-08-10T20:00:00.000Z',
  })],
}, { hostBootId: 'boot-current' }, NOW);
assert.equal(staleUnknown.states[0].state, ANDROID_EMULATOR_LEASE_STATES.UNKNOWN);
assert.equal(staleUnknown.plans.length, 0, 'stale heartbeat without evidence never authorizes takeover');

const interrupted = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({ lastHeartbeatAt: '2026-08-10T23:59:00.000Z' })],
}, {
  hostBootId: 'boot-new',
  sessionEpoch: 'boot-new',
  adbInventory: { available: true, devices: [] },
  processInventory: { available: true, processes: [] },
}, NOW);
assert.equal(interrupted.states[0].state, ANDROID_EMULATOR_LEASE_STATES.INTERRUPTED);
assert.equal(interrupted.plans.length, 1, 'a reboot plus complete absence evidence produces one release plan');
assert.equal(interrupted.registry.leases[0].releasedAt, NOW.toISOString());
assert.equal(interrupted.registry.leases[0].state, ANDROID_EMULATOR_LEASE_STATES.INTERRUPTED);

const rebootEvidenceMissing = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease()],
}, { hostBootId: 'boot-new', adbInventory: { available: true, devices: [] } }, NOW);
assert.equal(rebootEvidenceMissing.states[0].state, ANDROID_EMULATOR_LEASE_STATES.UNKNOWN);
assert.equal(rebootEvidenceMissing.plans.length, 0, 'missing process inventory blocks interruption recovery');

const foreignController = reconcileAndroidEmulatorLeaseRegistry({
  schemaVersion: 2,
  updatedAt: '',
  leases: [v2Lease({ hostBootId: 'boot-current', sessionEpoch: 'boot-current' })],
}, {
  hostBootId: 'boot-current',
  adbInventory: [{ serial: 'emulator-5554', avdName: 'project-a-dev', state: 'device' }],
  processInventory: { available: true, processes: [{ pid: 99, serial: 'emulator-5554', projectId: 'project-b' }] },
}, NOW);
assert.equal(foreignController.states[0].state, ANDROID_EMULATOR_LEASE_STATES.UNKNOWN);
assert.equal(foreignController.plans.length, 0);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-android-lease-reconcile-'));
try {
  const filePath = path.join(root, 'leases.json');
  await fs.writeFile(filePath, `${JSON.stringify(legacyRegistry, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  const applied = await mutateAndroidEmulatorLeaseRegistry({
    command: 'lease-claim',
    filePath,
    apply: true,
    now: NOW,
    input: {
      projectId: 'project-a',
      taskId: 'task-a',
      avdName: 'project-a-dev',
      serial: 'emulator-5554',
      hostBootId: 'boot-current',
      ownerPid: 42,
      ownerStartedAt: '2026-08-11T00:00:01.000Z',
    },
  });
  assert.equal(applied.status, 'pass');
  const loaded = await readAndroidEmulatorLeaseRegistry({ filePath });
  assert.equal(loaded.registry.schemaVersion, 2, 'applied v1 mutation persists v2');
  if (process.platform !== 'win32') assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);

  const reconcileApplied = await mutateAndroidEmulatorLeaseRegistry({
    command: 'lease-reconcile',
    filePath,
    apply: true,
    now: NOW,
    input: {
      hostBootId: 'boot-new',
      adbInventory: { available: true, devices: [] },
      processInventory: { available: true, processes: [] },
    },
  });
  assert.equal(reconcileApplied.status, 'pass');
  assert.equal(reconcileApplied.registry.leases[0].state, ANDROID_EMULATOR_LEASE_STATES.INTERRUPTED);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

process.stdout.write('Android Emulator lease reconcile self-test: PASS\n');
