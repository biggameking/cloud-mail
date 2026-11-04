#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  collectAgedEvidenceTasks,
  collectRustStaleDepBuckets,
  collectSupersededEvidenceSnapshots,
  discoverRustTargetDirs,
} from './devrules-lib/idle-evidence-retention.mjs';
import { collectXCTestDevices } from './devrules-lib/idle-resource-system-artifacts.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'idle-evidence-retention-selftest-'));
try {
  const old = new Date('2020-01-01T00:00:00.000Z');
  const testDevicesRoot = path.join(root, 'Library', 'Developer', 'XCTestDevices');
  const agedDevice = path.join(testDevicesRoot, '11111111-1111-1111-1111-111111111111');
  const freshDevice = path.join(testDevicesRoot, '22222222-2222-2222-2222-222222222222');
  for (const device of [agedDevice, freshDevice]) {
    await fs.mkdir(path.join(device, 'data'), { recursive: true });
    await fs.writeFile(path.join(device, 'data', 'device.plist'), '{}', 'utf8');
  }
  for (const target of [agedDevice, path.join(agedDevice, 'data'), path.join(agedDevice, 'data', 'device.plist')]) {
    await fs.utimes(target, old, old);
  }
  const deviceFindings = await collectXCTestDevices(testDevicesRoot, 60);
  assert.deepEqual(deviceFindings.map((item) => item.path), [agedDevice]);

  const evidenceRepo = path.join(root, 'evidence-repo');
  const profileDir = path.join(evidenceRepo, 'devrules', 'memory');
  const evidenceRoot = path.join(evidenceRepo, '.build', 'devrules', 'evidence');
  await fs.mkdir(profileDir, { recursive: true });
  await fs.writeFile(path.join(profileDir, 'build-cache-profile.json'), JSON.stringify({
    schemaVersion: 1,
    projectId: 'fixture',
    ownership: 'project',
    evidence: { root: '.build/devrules/evidence', retain: ['current', 'last-failure'] },
  }), 'utf8');
  for (const name of ['current-task', 'aged-task', 'older-task']) {
    await fs.mkdir(path.join(evidenceRoot, name), { recursive: true });
    await fs.writeFile(path.join(evidenceRoot, name, 'result.bin'), name, 'utf8');
  }
  for (const name of ['aged-task', 'older-task']) {
    for (const target of [path.join(evidenceRoot, name), path.join(evidenceRoot, name, 'result.bin')]) {
      await fs.utimes(target, old, old);
    }
  }
  const taskFindings = await collectAgedEvidenceTasks([root], 14);
  assert.deepEqual(taskFindings.map((item) => item.path).sort(), [
    path.join(evidenceRoot, 'aged-task'),
    path.join(evidenceRoot, 'older-task'),
  ]);

  const snapshotTask = path.join(evidenceRoot, 'task-a');
  for (const name of ['suite-v1', 'suite-v2', 'suite-v3', 'notes']) {
    await fs.mkdir(path.join(snapshotTask, name), { recursive: true });
    await fs.writeFile(path.join(snapshotTask, name, 'capture.bin'), 'x', 'utf8');
  }
  for (const name of ['suite-v1', 'suite-v2']) {
    for (const target of [path.join(snapshotTask, name), path.join(snapshotTask, name, 'capture.bin')]) {
      await fs.utimes(target, old, old);
    }
  }
  const snapshotFindings = await collectSupersededEvidenceSnapshots([root], 14);
  assert.deepEqual(snapshotFindings.map((item) => item.path).sort(), [
    path.join(snapshotTask, 'suite-v1'),
    path.join(snapshotTask, 'suite-v2'),
  ]);
  assert(snapshotFindings.every((item) => item.suite === 'suite' && item.keptVersion === 3));

  const cargoProject = path.join(root, 'cargo-project');
  const targetDir = path.join(cargoProject, 'target');
  const depsDir = path.join(targetDir, 'deps');
  const fingerprintsDir = path.join(targetDir, '.fingerprint');
  await fs.mkdir(path.join(depsDir, 'stale-dep', 'out'), { recursive: true });
  await fs.mkdir(fingerprintsDir, { recursive: true });
  await fs.writeFile(path.join(cargoProject, 'Cargo.toml'), '[package]\nname = "fixture"\n', 'utf8');
  await fs.writeFile(path.join(depsDir, 'stale-dep', 'out', 'lib.rlib'), 'old-rlib', 'utf8');
  await fs.writeFile(path.join(depsDir, 'fresh.rlib'), 'fresh-rlib', 'utf8');
  await fs.writeFile(path.join(fingerprintsDir, 'stale-hash'), 'old-fingerprint', 'utf8');
  for (const target of [
    path.join(depsDir, 'stale-dep'),
    path.join(depsDir, 'stale-dep', 'out'),
    path.join(depsDir, 'stale-dep', 'out', 'lib.rlib'),
    path.join(fingerprintsDir, 'stale-hash'),
  ]) await fs.utimes(target, old, old);
  assert.deepEqual(await discoverRustTargetDirs([cargoProject]), [targetDir]);
  const buckets = await collectRustStaleDepBuckets([targetDir], 60);
  assert.equal(buckets.length, 2);
  assert.equal(buckets.find((item) => item.path === depsDir)?.staleEntries, 1);
  assert.equal(buckets.find((item) => item.path === fingerprintsDir)?.staleEntries, 1);

  process.stdout.write('idle evidence retention selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
