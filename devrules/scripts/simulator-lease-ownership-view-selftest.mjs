#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  SIMULATOR_LEASE_RELATIONS,
  summarizeSimulatorLeaseOwnership,
} from './devrules-lib/simulator-lease-ownership.mjs';
import { runSimulatorLeaseCommand, SIMULATOR_LEASE_RELATIONS as REGISTRY_LEASE_RELATIONS } from './devrules-lib/simulator-lease-registry.mjs';
import { renderSimulatorLeaseResult } from './devrules-lib/simulator-lease-render.mjs';

function lease(overrides = {}) {
  return {
    projectId: 'fixturerealm',
    taskId: 'task-current',
    udid: 'UDID-CURRENT',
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
    hostBootId: 'boot-1',
    sessionEpoch: 'boot-1',
    ownerPid: null,
    ownerStartedAt: '',
    state: 'ACTIVE',
    reclaimAfterManualReservation: false,
    recoveryEvidence: { kind: 'fixture', observedAt: '2026-01-01T00:30:00.000Z' },
    ...overrides,
  };
}

const leases = [
  lease(),
  lease({ taskId: 'task-parallel', udid: 'UDID-PARALLEL' }),
  lease({ projectId: 'other-project', taskId: 'task-foreign', udid: 'UDID-FOREIGN' }),
];

assert.deepEqual(REGISTRY_LEASE_RELATIONS, SIMULATOR_LEASE_RELATIONS, 'registry refactor must preserve the relation-constant export');

const current = summarizeSimulatorLeaseOwnership(leases, {
  projectId: 'FixtureRealm', taskId: 'task-current', udid: 'udid-current',
});
assert.equal(current.exactActive.relation, SIMULATOR_LEASE_RELATIONS.SAME_TASK_EXACT_UDID);
assert.equal(current.exactResourceConflict, false, 'the current task must be able to identify its own exact lease');
assert.equal(current.sameProjectOtherResourceActive, true);
assert.equal(current.projectWideTaskMutex, false);
assert.equal(current.currentTaskActiveLeaseCount, 1);
assert.equal(current.sameProjectActiveLeaseCount, 2);
assert.equal(current.otherProjectActiveLeaseCount, 1);
const currentRendered = renderSimulatorLeaseResult({ command: 'lease-status', status: 'report', filePath: 'fixture', leases, ownership: current });
assert.match(currentRendered, /Requester: FixtureRealm\/task-current\/UDID-CURRENT/);
assert.match(currentRendered, /same-task-exact-udid .*no exact-resource conflict/);
assert.match(currentRendered, /project-wide-task-mutex=no/);

const parallel = summarizeSimulatorLeaseOwnership(leases, {
  projectId: 'fixturerealm', taskId: 'task-new', udid: 'UDID-NEW',
});
assert.equal(parallel.records[0].relation, SIMULATOR_LEASE_RELATIONS.SAME_PROJECT_OTHER_UDID);
assert.equal(parallel.exactActive, null);
assert.equal(parallel.exactResourceConflict, false, 'same-project work on another UDID is not an exact conflict');
const parallelRendered = renderSimulatorLeaseResult({ command: 'lease-status', status: 'report', filePath: 'fixture', leases, ownership: parallel });
assert.match(parallelRendered, /not a project-wide mutex; check declared project-family capacity/);

const exactConflict = summarizeSimulatorLeaseOwnership(leases, {
  projectId: 'another-project', taskId: 'task-new', udid: 'UDID-FOREIGN',
});
assert.equal(exactConflict.exactActive.relation, SIMULATOR_LEASE_RELATIONS.OTHER_PROJECT_EXACT_UDID);
assert.equal(exactConflict.exactResourceConflict, true, 'a foreign owner of the requested exact UDID is a resource conflict');

const duplicateExact = summarizeSimulatorLeaseOwnership([
  lease(),
  lease({ projectId: 'other-project', taskId: 'task-foreign', udid: 'udid-current' }),
], { projectId: 'fixturerealm', taskId: 'task-current', udid: 'UDID-CURRENT' });
assert.equal(duplicateExact.exactActiveRecords.length, 2, 'diagnostics must inspect every active record for an exact UDID');
assert.equal(duplicateExact.exactActive.relation, SIMULATOR_LEASE_RELATIONS.OTHER_PROJECT_EXACT_UDID, 'a conflicting exact record must not be hidden by the current task record');
assert.equal(duplicateExact.exactConflictingRecords.length, 1);
assert.equal(duplicateExact.exactResourceConflict, true, 'any conflicting active exact record blocks that resource');
const duplicateRendered = renderSimulatorLeaseResult({ command: 'lease-status', status: 'report', filePath: 'fixture', leases: duplicateExact.records, ownership: duplicateExact });
assert.match(duplicateRendered, /Exact UDID active records: .*same-task-exact-udid=.*task-current; other-project-exact-udid=.*task-foreign/);

const unscoped = summarizeSimulatorLeaseOwnership(leases);
assert.equal(unscoped.scope, 'unscoped');
assert.equal(unscoped.records.every((record) => record.relation === SIMULATOR_LEASE_RELATIONS.UNSCOPED), true);
assert.equal(unscoped.exactResourceConflict, null, 'an unscoped report must not pretend to evaluate an exact resource');
const unscopedRendered = renderSimulatorLeaseResult({ command: 'lease-status', status: 'report', filePath: 'fixture', leases, ownership: unscoped });
assert.match(unscopedRendered, /UNSCOPED .*do not describe any lease as another task/);

const released = summarizeSimulatorLeaseOwnership([
  lease({ releasedAt: '2026-01-01T00:45:00.000Z', state: 'REUSE_GRACE' }),
], { projectId: 'fixturerealm', taskId: 'task-new', udid: 'UDID-CURRENT' });
assert.equal(released.exactActive, null, 'a released lease remains history, not an active occupancy');
assert.equal(released.exactResourceConflict, false);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'simulator-lease-ownership-view-'));
const filePath = path.join(root, 'leases.json');
try {
  await fs.writeFile(filePath, `${JSON.stringify({ schemaVersion: 2, updatedAt: '2026-01-01T00:30:00.000Z', leases }, null, 2)}\n`, 'utf8');
  const status = await runSimulatorLeaseCommand({
    command: 'lease-status', filePath,
    projectId: 'fixturerealm', taskId: 'task-current', udid: 'UDID-CURRENT',
  });
  assert.equal(status.status, 'report');
  assert.equal(status.ownership.exactActive.relation, SIMULATOR_LEASE_RELATIONS.SAME_TASK_EXACT_UDID);
  assert.equal(status.ownership.exactResourceConflict, false);
  assert.deepEqual(status.ownership.requested, {
    projectId: 'fixturerealm', taskId: 'task-current', udid: 'UDID-CURRENT',
  });

  const reconciled = await runSimulatorLeaseCommand({
    command: 'lease-reconcile', filePath,
    projectId: 'fixturerealm', taskId: 'task-current', udid: 'UDID-CURRENT',
    hostBootId: 'boot-1', sessionEpoch: 'boot-1',
    simulatorInventory: {
      available: true,
      devices: [{ udid: 'UDID-CURRENT', state: 'Booted', isAvailable: true }],
    },
    ownerInventory: { available: true, owners: [{ udids: ['UDID-CURRENT'], projectId: 'fixturerealm', taskId: 'task-current' }] },
  });
  assert.equal(reconciled.status, 'dry-run');
  assert.equal(reconciled.ownership.exactActive.relation, SIMULATOR_LEASE_RELATIONS.SAME_TASK_EXACT_UDID);
  assert.equal(reconciled.ownership.projectWideTaskMutex, false);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

process.stdout.write('simulator lease ownership view selftest: PASS\n');
