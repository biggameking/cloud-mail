#!/usr/bin/env node
import assert from 'node:assert/strict';

import { classifyTaskArtifact } from './devrules-lib/task-artifact-retention.mjs';

const OWNER = {
  pid: 4242,
  name: 'task-runner',
  startTime: '20260729100000.000000+480',
};

const RECORD = {
  schemaVersion: 1,
  projectId: 'project',
  taskId: 'task',
  artifactId: 'artifact',
  path: '/tmp/root/artifact',
  root: '/tmp/root',
  kind: 'build',
  lifecycle: 'ephemeral',
  requiredBytes: 100,
  reserveBytes: 100,
  ownerPid: OWNER.pid,
  ownerName: OWNER.name,
  ownerStartTime: OWNER.startTime,
  orphanPolicy: 'owner-exit',
  claimedAt: '2026-07-29T02:00:00.000Z',
  lastHeartbeatAt: '2026-07-29T02:00:00.000Z',
  releasedAt: '',
  retentionUntil: '',
  retentionReason: '',
  reclaimConfirmedAt: '',
  cleanupPath: '',
  cleanupStartedAt: '',
  rootIdentity: { dev: '1', ino: '2', birthtimeMs: 3 },
  releaseIdentity: null,
  reclaimIdentity: null,
  lastKnownBytes: 0,
  lastKnownAllocatedBytes: 0,
};

assert.equal(classifyTaskArtifact(RECORD, OWNER).state, 'ACTIVE');
assert.equal(classifyTaskArtifact(RECORD, { ...OWNER, startTime: 'different' }).state, 'UNKNOWN');
assert.equal(classifyTaskArtifact({
  ...RECORD,
  releasedAt: '2026-07-29T02:00:00.000Z',
  retentionUntil: '2026-07-30T02:00:00.000Z',
  retentionReason: 'retain failed test evidence for one day',
}, null, { nowMs: Date.parse('2026-07-29T12:00:00.000Z') }).state, 'RELEASE_GRACE');

const reusable = {
  ...RECORD,
  lifecycle: 'reusable-cache',
  releasedAt: '2026-07-29T02:00:00.000Z',
};
assert.equal(classifyTaskArtifact(reusable, null, {
  nowMs: Date.parse('2026-07-30T01:59:00.000Z'),
  orphanGraceMinutes: 240,
}).state, 'RELEASE_GRACE');
assert.equal(classifyTaskArtifact(reusable, null, {
  nowMs: Date.parse('2026-07-30T02:01:00.000Z'),
  orphanGraceMinutes: 240,
}).state, 'PENDING_CONFIRMATION');
assert.equal(classifyTaskArtifact({
  ...reusable,
  reclaimConfirmedAt: '2026-07-30T02:01:00.000Z',
}, null, {
  nowMs: Date.parse('2026-07-30T06:00:00.000Z'),
  reclaimGraceMinutes: 240,
}).state, 'RECLAIM_GRACE');
assert.equal(classifyTaskArtifact({
  ...reusable,
  reclaimConfirmedAt: '2026-07-30T02:01:00.000Z',
}, null, {
  nowMs: Date.parse('2026-07-30T06:02:00.000Z'),
  reclaimGraceMinutes: 240,
}).state, 'RECLAIMABLE');

const legacyRecord = { ...RECORD };
delete legacyRecord.reclaimConfirmedAt;
delete legacyRecord.reclaimIdentity;
assert.equal(classifyTaskArtifact(legacyRecord, OWNER).state, 'ACTIVE');
assert.equal(classifyTaskArtifact({
  ...RECORD,
  releasedAt: '2026-07-29T02:00:00.000Z',
}, null, {
  nowMs: Date.parse('2026-07-29T05:59:00.000Z'),
  orphanGraceMinutes: 1,
}).state, 'RELEASE_GRACE');

process.stdout.write('task artifact retention selftest: PASS\n');
