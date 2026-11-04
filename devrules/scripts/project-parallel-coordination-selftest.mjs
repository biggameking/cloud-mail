#!/usr/bin/env node
import assert from 'node:assert/strict';

import { planProjectParallelCoordination } from './devrules-lib/project-parallel-coordination.mjs';

const base = {
  schemaVersion: 1,
  recordType: 'project-parallel-coordination-request',
  projectId: 'project-devrules',
  activeDeviceId: 'device-primary',
  lanes: [{
    laneId: 'primary-docs', deviceId: 'device-primary', role: 'active',
    checkoutRoot: '/tmp/primary', baseRevision: 'a'.repeat(40),
    writePaths: ['docs/'], online: true, publicationOwner: true,
  }, {
    laneId: 'replica-code', deviceId: 'device-replica', role: 'replica',
    checkoutRoot: '/tmp/replica', baseRevision: 'a'.repeat(40),
    writePaths: ['scripts/'], online: true, publicationOwner: false,
  }, {
    laneId: 'offline-tests', deviceId: 'device-offline', role: 'replica',
    checkoutRoot: '/tmp/offline', baseRevision: 'a'.repeat(40),
    writePaths: ['scripts/'], online: false, publicationOwner: false,
  }],
};
const ready = planProjectParallelCoordination(base);
assert.equal(ready.status, 'ready');
assert.deepEqual(ready.acceptanceLanes, ['primary-docs', 'replica-code']);
assert.deepEqual(ready.offlineAdvisoryLanes, ['offline-tests']);
assert.equal(ready.guarantees.offlineDeviceBlocksCurrentWork, false);
assert.equal(ready.guarantees.allDeviceAttestationRequired, false);
assert.doesNotMatch(JSON.stringify(ready), /\/tmp\/primary|\/tmp\/replica/);

const overlapping = structuredClone(base);
overlapping.lanes[1].writePaths = ['docs/release/'];
assert.equal(planProjectParallelCoordination(overlapping).status, 'blocked-write-overlap');
const reused = structuredClone(base);
reused.lanes[1].checkoutRoot = reused.lanes[0].checkoutRoot;
assert.equal(planProjectParallelCoordination(reused).status, 'blocked-checkout-reuse');
const drifted = structuredClone(base);
drifted.lanes[1].baseRevision = 'b'.repeat(40);
assert.equal(planProjectParallelCoordination(drifted).status, 'blocked-base-drift');
const wrongOwner = structuredClone(base);
wrongOwner.lanes[0].publicationOwner = false;
wrongOwner.lanes[1].publicationOwner = true;
assert.throws(() => planProjectParallelCoordination(wrongOwner), /publication owner must be the active/);
const wrongRole = structuredClone(base);
wrongRole.lanes[1].role = 'active';
assert.throws(() => planProjectParallelCoordination(wrongRole), /role must match the activeDeviceId/);

process.stdout.write('project parallel coordination selftest: PASS\n');
