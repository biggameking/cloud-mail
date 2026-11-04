#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditDsh,
  DSH_BUNDLE_PATH,
  DSH_PRESET_PATH,
  planInstallDsh,
  shouldManageDshSurface,
} from './devrules-lib/global-dsh.mjs';
import { replaceManagedDirectory } from './devrules-lib/managed-directory-install.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARKER = '.devrules-managed.json';

async function writeLocalState(home, deviceId) {
  const fixtures = new Map([
    ['credentials/provider.json', `${deviceId}-credential-reference\n`],
    ['sessions/current.jsonl', `${deviceId}-session\n`],
    ['leases/goal-owner.json', `${deviceId}-lease\n`],
    ['goal-activation.json', `${deviceId}-activation\n`],
    ['user-owned.txt', `${deviceId}-user-file\n`],
  ]);
  for (const [relativePath, content] of fixtures) {
    const target = path.join(home, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
  }
  return fixtures;
}

async function install(home) {
  const actions = [];
  await planInstallDsh(ROOT, home, actions);
  assert.equal(actions.length, 2);
  for (const action of actions) await replaceManagedDirectory(action);
}

async function marker(home, relativePath) {
  return JSON.parse(await fs.readFile(path.join(home, relativePath, MARKER), 'utf8'));
}

async function assertLocalStatePreserved(home, fixtures) {
  for (const [relativePath, content] of fixtures) {
    assert.equal(await fs.readFile(path.join(home, relativePath), 'utf8'), content);
  }
}

async function main() {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-device-convergence.'));
  const deviceA = path.join(sandbox, 'device-a', '.dsh');
  const deviceB = path.join(sandbox, 'device-b', '.dsh');
  const absentDevice = path.join(sandbox, 'device-without-dsh', '.dsh');
  try {
    assert.equal(await shouldManageDshSurface('all', absentDevice), false);
    assert.equal(await shouldManageDshSurface('dsh', absentDevice), true);

    const stateA = await writeLocalState(deviceA, 'device-a');
    const stateB = await writeLocalState(deviceB, 'device-b');
    assert.equal(await shouldManageDshSurface('all', deviceA), true);
    assert.equal(await shouldManageDshSurface('all', deviceB), true);

    await install(deviceA);
    await install(deviceB);

    const [bundleA, bundleB, presetA, presetB] = await Promise.all([
      marker(deviceA, DSH_BUNDLE_PATH),
      marker(deviceB, DSH_BUNDLE_PATH),
      marker(deviceA, DSH_PRESET_PATH),
      marker(deviceB, DSH_PRESET_PATH),
    ]);
    assert.equal(bundleA.sourceDigest, bundleB.sourceDigest);
    assert.equal(presetA.sourceDigest, presetB.sourceDigest);
    assert.deepEqual(bundleA.files, bundleB.files);
    assert.deepEqual(presetA.files, presetB.files);

    await assertLocalStatePreserved(deviceA, stateA);
    await assertLocalStatePreserved(deviceB, stateB);
    for (const relativePath of stateA.keys()) {
      assert.notEqual(
        await fs.readFile(path.join(deviceA, relativePath), 'utf8'),
        await fs.readFile(path.join(deviceB, relativePath), 'utf8'),
      );
    }
    assert.ok((await auditDsh(ROOT, deviceA)).every((check) => check.ok));
    assert.ok((await auditDsh(ROOT, deviceB)).every((check) => check.ok));
    await assert.rejects(fs.access(absentDevice), { code: 'ENOENT' });

    console.log(JSON.stringify({
      status: 'pass',
      simulatedDevices: 2,
      bundleSourceDigest: bundleA.sourceDigest,
      presetSourceDigest: presetA.sourceDigest,
      localStateKinds: [...stateA.keys()],
      absentDeviceSkipped: true,
    }, null, 2));
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
}

await main();
