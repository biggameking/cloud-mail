#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  migrateSimulatorLeaseRegistry,
  planSimulatorLeaseMutation,
  reconcileSimulatorLeaseRegistry,
  runSimulatorLeaseCommand,
  SIMULATOR_LEASE_STATES,
} from './devrules-lib/simulator-lease-registry.mjs';

const NOW = new Date('2026-01-01T02:00:00.000Z');
const ORPHAN_NOW = new Date('2026-01-01T06:00:00.000Z');
const UDID = 'UDID-A';

function lease(overrides = {}) {
  return {
    projectId: 'project-a',
    taskId: 'task-a',
    udid: UDID,
    deviceFamily: 'iphone',
    leaseKind: 'persistent',
    sourceUdid: '',
    disposableReason: '',
    deviceTypeIdentifier: '',
    runtimeIdentifier: '',
    claimedAt: '2026-01-01T00:00:00.000Z',
    lastHeartbeatAt: '2026-01-01T00:30:00.000Z',
    manualReservedUntil: '',
    releasedAt: '',
    hostBootId: 'boot-old',
    sessionEpoch: 'boot-old',
    ownerPid: null,
    ownerStartedAt: '',
    state: SIMULATOR_LEASE_STATES.ACTIVE,
    reclaimAfterManualReservation: false,
    recoveryEvidence: { kind: 'fixture', observedAt: '2026-01-01T00:30:00.000Z' },
    ...overrides,
  };
}

function registry(overrides = {}) {
  return { schemaVersion: 2, updatedAt: '2026-01-01T00:30:00.000Z', leases: [lease()], ...overrides };
}

function simInventory(state = 'Shutdown', available = true) {
  return { available: true, devices: [{ udid: UDID, name: 'Fixture iPhone', deviceFamily: 'iphone', state, isAvailable: available }] };
}

function ownerInventory(owners = [], available = true) {
  return { available, owners };
}

const migrated = migrateSimulatorLeaseRegistry({
  schemaVersion: 1,
  updatedAt: '',
  leases: [{
    projectId: 'legacy-project', taskId: 'legacy-task', udid: 'LEGACY-UDID', deviceFamily: 'iphone',
    claimedAt: '2026-01-01T00:00:00.000Z', lastHeartbeatAt: '2026-01-01T00:00:00.000Z', releasedAt: '',
  }],
}, { now: NOW });
assert.equal(migrated.schemaVersion, 2);
assert.equal(migrated.leases[0].hostBootId, '', 'migration must not guess the current boot session');
assert.equal(migrated.leases[0].state, SIMULATOR_LEASE_STATES.ACTIVE);
assert.equal(migrated.leases[0].recoveryEvidence.kind, 'schema-v1-migration');

const active = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-old',
  sessionEpoch: 'boot-old',
  simulatorInventory: simInventory('Booted'),
  ownerInventory: ownerInventory([{ udids: [UDID], projectId: 'PROJECT-A', taskId: 'task-a' }]),
}, NOW);
assert.equal(active.states[0].leaseState, SIMULATOR_LEASE_STATES.ACTIVE);
assert.equal(active.plans.length, 0);
assert.deepEqual(active.states[0].ownerSummary, {
  exactOwnerCount: 1,
  unresolvedOwnerCount: 0,
  sameProjectOwnerCount: 1,
  otherProjectOwnerCount: 0,
  sameTaskOwnerCount: 1,
  otherTaskOwnerCount: 0,
  unknownAttributionOwnerCount: 0,
}, 'lease reconciliation must preserve same-project ownership across project-id casing');

const stale = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-old',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([]),
  heartbeatTtlMinutes: 60,
}, NOW);
assert.equal(stale.states[0].leaseState, SIMULATOR_LEASE_STATES.UNKNOWN, 'stale heartbeat must not be treated as proof of release');
assert.equal(stale.plans.length, 0, 'stale heartbeat alone must not create a recovery mutation');
assert.match(stale.states[0].reason, /complete current evidence/i);

const automaticallyRecovered = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-old',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([]),
  taskInventory: { available: true, entries: [] },
  heartbeatTtlMinutes: 60,
  orphanGraceMinutes: 240,
}, ORPHAN_NOW);
assert.equal(automaticallyRecovered.states[0].leaseState, SIMULATOR_LEASE_STATES.REUSE_GRACE, 'a long-inactive shutdown lease may release its resource slot without a terminal task marker');
assert.equal(automaticallyRecovered.plans.length, 1);
assert.equal(automaticallyRecovered.plans[0].kind, 'simulator.lease-inactivity-recovery');
assert.equal(automaticallyRecovered.states[0].lease.releasedAt, ORPHAN_NOW.toISOString());
assert.equal(automaticallyRecovered.states[0].recoveryEvidence.taskLiveness, 'unobserved');

const parkedAutomaticallyRecovered = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-old',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([]),
  taskInventory: { available: true, entries: [{ projectId: 'project-a', taskId: 'task-a', state: 'parked' }] },
  heartbeatTtlMinutes: 60,
  orphanGraceMinutes: 240,
}, ORPHAN_NOW);
assert.equal(parkedAutomaticallyRecovered.plans.length, 1, 'a parked/unreachable task must not keep a shutdown lease forever');
assert.equal(parkedAutomaticallyRecovered.states[0].taskLiveness.state, 'parked');

const activeTaskProtected = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-old',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([]),
  taskInventory: {
    available: true,
    entries: [{
      projectId: 'project-a', taskId: 'task-a', state: 'queued',
      requestedAt: '2026-01-01T05:55:00.000Z', lastHeartbeatAt: '2026-01-01T05:55:00.000Z',
    }],
  },
  heartbeatTtlMinutes: 60,
  orphanGraceMinutes: 240,
}, ORPHAN_NOW);
assert.equal(activeTaskProtected.plans.length, 0, 'a queued/active execution-lane task remains protected even when its Simulator is shutdown');
assert.equal(activeTaskProtected.states[0].taskLiveness.protects, true);

const staleActiveTaskAutomaticallyRecovered = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-old',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([]),
  taskInventory: {
    available: true,
    entries: [{
      projectId: 'project-a', taskId: 'task-a', state: 'active',
      activatedAt: '2026-01-01T00:45:00.000Z', lastHeartbeatAt: '2026-01-01T00:45:00.000Z',
    }],
  },
  heartbeatTtlMinutes: 60,
  orphanGraceMinutes: 240,
}, ORPHAN_NOW);
assert.equal(staleActiveTaskAutomaticallyRecovered.plans.length, 1, 'a stale active execution-lane record must not reserve a shutdown Simulator forever');
assert.equal(staleActiveTaskAutomaticallyRecovered.states[0].taskLiveness.state, 'active-stale');

const unavailableTaskEvidence = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-old',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([]),
  taskInventory: { available: false, entries: [] },
  heartbeatTtlMinutes: 60,
  orphanGraceMinutes: 240,
}, ORPHAN_NOW);
assert.equal(unavailableTaskEvidence.plans.length, 0, 'an unavailable execution-lane inventory must keep automatic recovery fail-closed');

const longStaleBooted = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-old',
  simulatorInventory: simInventory('Booted'),
  ownerInventory: ownerInventory([]),
  taskInventory: { available: true, entries: [] },
  heartbeatTtlMinutes: 60,
  orphanGraceMinutes: 240,
}, ORPHAN_NOW);
assert.equal(longStaleBooted.plans.length, 0, 'a booted Simulator remains protected even after the orphan grace');

const rebootInterrupted = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-new',
  sessionEpoch: 'boot-new',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([]),
}, NOW);
assert.equal(rebootInterrupted.states[0].leaseState, SIMULATOR_LEASE_STATES.INTERRUPTED);
assert.equal(rebootInterrupted.plans.length, 1);
assert.equal(rebootInterrupted.registry.leases[0].releasedAt, NOW.toISOString());
assert.equal(rebootInterrupted.plans[0].kind, 'simulator.lease-interrupt');

const missingInventory = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-new',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([], false),
}, NOW);
assert.equal(missingInventory.states[0].leaseState, SIMULATOR_LEASE_STATES.UNKNOWN);
assert.equal(missingInventory.plans.length, 0, 'missing process evidence must block reboot recovery');

const bootedWithoutController = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-new',
  simulatorInventory: simInventory('Booted'),
  ownerInventory: ownerInventory([]),
}, NOW);
assert.equal(bootedWithoutController.states[0].leaseState, SIMULATOR_LEASE_STATES.UNKNOWN);
assert.equal(bootedWithoutController.plans.length, 0, 'a booted device cannot be recovered just because no controller was found');

const unresolvedOwner = reconcileSimulatorLeaseRegistry(registry(), {
  hostBootId: 'boot-new',
  simulatorInventory: simInventory('Shutdown'),
  ownerInventory: ownerInventory([{ scope: 'unknown', args: 'xcrun simctl boot' }]),
}, NOW);
assert.equal(unresolvedOwner.states[0].leaseState, SIMULATOR_LEASE_STATES.UNKNOWN);
assert.equal(unresolvedOwner.plans.length, 0, 'an unscoped owner process prevents absence proof');

const recoveryEvidence = {
  simulatorInventoryAvailable: true,
  processInventoryAvailable: true,
  exactDeviceObserved: true,
  exactDeviceBooted: false,
  exactOwnerCount: 0,
  unresolvedOwnerCount: 0,
};
const blockedRecovery = planSimulatorLeaseMutation(registry(), 'lease-recover', {
  projectId: 'project-a', taskId: 'task-a', udid: UDID,
  ownerState: 'terminal', recoveryReason: 'task was confirmed stopped',
  recoveryEvidence: { ...recoveryEvidence, exactDeviceBooted: true },
  hostBootId: 'boot-new', sessionEpoch: 'boot-new',
}, NOW);
assert.equal(blockedRecovery.status, 'blocked', 'booted exact device must reject explicit recovery');

const plannedRecovery = planSimulatorLeaseMutation(registry(), 'lease-recover', {
  projectId: 'project-a', taskId: 'task-a', udid: UDID,
  ownerState: 'terminal', recoveryReason: 'task was confirmed stopped by the owner',
  recoveryEvidence, hostBootId: 'boot-new', sessionEpoch: 'boot-new',
}, NOW);
assert.equal(plannedRecovery.status, 'planned');
assert.equal(plannedRecovery.lease.state, SIMULATOR_LEASE_STATES.REUSE_GRACE);
assert.equal(plannedRecovery.lease.recoveryEvidence.kind, 'explicit-terminal-recovery');
assert.equal(plannedRecovery.lease.recoveryEvidence.ownerTaskState, 'terminal');
assert.equal(plannedRecovery.recoveryPlan.kind, 'simulator.lease-terminal-recovery');

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'simulator-lease-reconcile-'));
const filePath = path.join(root, 'leases.json');
try {
  await fs.writeFile(filePath, `${JSON.stringify(registry(), null, 2)}\n`, 'utf8');
  const automaticApplied = await runSimulatorLeaseCommand({
    command: 'lease-reconcile', apply: true, filePath,
    hostBootId: 'boot-old', sessionEpoch: 'boot-old',
    simulatorInventory: simInventory('Shutdown'),
    ownerInventory: ownerInventory([]),
    taskInventory: { available: true, entries: [] },
    heartbeatTtlMinutes: 60, orphanGraceMinutes: 240, now: ORPHAN_NOW,
  });
  assert.equal(automaticApplied.status, 'pass');
  assert.equal(automaticApplied.recoveryPlans[0].kind, 'simulator.lease-inactivity-recovery');
  const automaticStored = JSON.parse(await fs.readFile(filePath, 'utf8'));
  assert.equal(automaticStored.leases[0].state, SIMULATOR_LEASE_STATES.REUSE_GRACE);
  assert.equal(automaticStored.leases[0].recoveryEvidence.kind, 'automatic-inactivity-release');

  await fs.writeFile(filePath, `${JSON.stringify(registry(), null, 2)}\n`, 'utf8');
  const applied = await runSimulatorLeaseCommand({
    command: 'lease-recover', apply: true, filePath,
    projectId: 'project-a', taskId: 'task-a', udid: UDID,
    ownerState: 'terminal', recoveryReason: 'fixture owner ended cleanly',
    recoveryEvidence, hostBootId: 'boot-new', sessionEpoch: 'boot-new', now: NOW,
  });
  assert.equal(applied.status, 'pass');
  const stored = JSON.parse(await fs.readFile(filePath, 'utf8'));
  assert.equal(stored.schemaVersion, 2);
  assert.equal(stored.leases[0].state, SIMULATOR_LEASE_STATES.REUSE_GRACE);
  assert.equal(stored.leases[0].recoveryEvidence.exactOwnerCount, 0);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

process.stdout.write('simulator lease reconciliation selftest: PASS\n');
