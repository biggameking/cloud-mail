#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { planSimulatorLeaseMutation, readSimulatorLeaseRegistry, reconcileSimulatorLeaseRegistry, runSimulatorLeaseCommand } from './devrules-lib/simulator-lease-registry.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'simulator-lease-boundary-'));
const now = new Date('2026-01-01T02:00:00Z');
const identity = { projectId: 'project-a', taskId: 'task-a', udid: 'UDID-A', deviceFamily: 'iphone', hostBootId: 'boot-old' };
const empty = { schemaVersion: 2, updatedAt: '', leases: [] };
const claimed = planSimulatorLeaseMutation(empty, 'lease-claim', identity, now).registry;
const failures = [];
async function check(name, test) {
  try { await test(); console.log(`PASS ${name}`); }
  catch (error) { failures.push(name); console.error(`FAIL ${name}: ${error.message}`); }
}
try {
  await check('invalid disposable metadata preserves readable registry', async () => {
    const filePath = path.join(root, 'metadata.json');
    const original = JSON.stringify(claimed);
    const disposable = { ...identity, udid: 'CHILD', sourceUdid: identity.udid, disposableReason: 'clean', deviceTypeIdentifier: 'type', runtimeIdentifier: 'runtime' };
    for (const field of ['sourceUdid', 'disposableReason', 'deviceTypeIdentifier', 'runtimeIdentifier']) {
      for (const invalid of [23, {}, true, ' ']) {
        await fs.writeFile(filePath, original);
        const result = await runSimulatorLeaseCommand({ command: 'lease-claim', apply: true, filePath, now, ...disposable, [field]: invalid });
        assert.equal(result.status, 'fail', `${field}: ${JSON.stringify(invalid)}`);
        assert.equal(result.applied, false);
        assert.equal(await fs.readFile(filePath, 'utf8'), original);
        assert.equal((await readSimulatorLeaseRegistry({ filePath })).available, true);
      }
    }
  });
  await check('stored disposable identity uses case-insensitive UDID', async () => {
    const filePath = path.join(root, 'self-lineage.json');
    const registry = structuredClone(claimed);
    Object.assign(registry.leases[0], { leaseKind: 'disposable', sourceUdid: 'udid-a', disposableReason: 'clean', deviceTypeIdentifier: 'type', runtimeIdentifier: 'runtime' });
    await fs.writeFile(filePath, JSON.stringify(registry));
    assert.equal((await readSimulatorLeaseRegistry({ filePath })).available, false);
  });
  await check('ambiguous exact inventory blocks reboot release', () => {
    const before = structuredClone(claimed);
    const result = reconcileSimulatorLeaseRegistry(claimed, {
      hostBootId: 'boot-new', ownerInventory: { available: true, owners: [] },
      simulatorInventory: { available: true, devices: [{ udid: 'UDID-A', state: 'Shutdown' }, { udid: 'udid-a', state: 'Shutdown' }] },
    }, now);
    assert.equal(result.states[0].leaseState, 'UNKNOWN');
    assert.equal(result.plans.length, 0);
    assert.equal(result.states[0].canReuse, false);
    assert.deepEqual(claimed, before);
  });
  await check('temporary collision cannot overwrite or publish an outside symlink', async () => {
    const filePath = path.join(root, 'collision.json');
    const outside = path.join(root, 'outside.txt');
    const collision = `${filePath}.${process.pid}.tmp`;
    await fs.writeFile(outside, 'unrelated bytes');
    await fs.symlink(outside, collision);
    const result = await runSimulatorLeaseCommand({ command: 'lease-claim', apply: true, filePath, now, ...identity });
    assert.equal(await fs.readFile(outside, 'utf8'), 'unrelated bytes');
    assert.equal((await fs.lstat(collision)).isSymbolicLink(), true);
    assert.equal(result.status, 'pass');
    assert.equal((await fs.lstat(filePath)).isSymbolicLink(), false);
    assert.equal((await readSimulatorLeaseRegistry({ filePath })).available, true);
    if (process.platform !== 'win32') assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
  });
  await check('replacement failure preserves previous registry and cleans owned scratch', async () => {
    const filePath = path.join(root, 'rename.json');
    const original = JSON.stringify(claimed);
    await fs.writeFile(filePath, original);
    const beforeNames = (await fs.readdir(root)).sort();
    const rename = fs.rename;
    try {
      fs.rename = async (source, destination) => {
        if (destination === filePath) throw Object.assign(new Error('fixture replacement denied'), { code: 'EPERM' });
        return rename(source, destination);
      };
      const result = await runSimulatorLeaseCommand({ command: 'lease-heartbeat', apply: true, filePath, now, ...identity });
      assert.equal(result.status, 'fail');
      assert.match(result.error, /fixture replacement denied/);
    } finally { fs.rename = rename; }
    assert.equal(await fs.readFile(filePath, 'utf8'), original);
    assert.deepEqual((await fs.readdir(root)).sort(), beforeNames);
  });
  assert.deepEqual(failures, [], 'simulator lease boundary regressions');
} finally { await fs.rm(root, { recursive: true, force: true }); }
