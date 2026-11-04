#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { inspectBuildProcessInventory } from './devrules-lib/active-build-process-inventory.mjs';
import { provenExitedLaneAttempts } from './devrules-lib/execution-lane-process-recovery.mjs';

if (process.platform !== 'darwin') {
  console.log('controller native macOS check: NOT-RUN (requires macOS ps semantics)');
} else {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-controller-native-'));
  let controller;
  try {
    const bin = path.join(root, 'long-controller-executable-path');
    await fs.mkdir(bin);
    const executable = path.join(bin, 'codex');
    await fs.symlink(process.execPath, executable);
    const receipt = path.join(root, 'child.json');
    const script = path.join(root, 'idle-resource-maintenance.mjs');
    await fs.writeFile(script, `import {spawn} from 'node:child_process';
import fs from 'node:fs';
const child=spawn(process.execPath,['-e','process.exit(0)'],{detached:true,stdio:'ignore'});
const pid=child.pid;child.once('close',()=>{fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify({pid}));});
setTimeout(()=>{},30000);\n`);
    controller = spawn(executable, [script, 'heavy-run', 'xcodebuild'], { detached: true, stdio: 'ignore' });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await fs.access(receipt).then(() => true).catch(() => false)) break;
      await delay(20);
    }
    const child = JSON.parse(await fs.readFile(receipt, 'utf8'));
    const entry = { lane: 'ios-heavy', projectId: 'owned-native-fixture', taskId: 'controller-proof',
      attemptKey: 'exact-controller', state: 'active', processIdentity: {
        pid: child.pid, processGroupId: child.pid, executable: process.execPath,
        controllerPid: controller.pid, controllerExecutable: executable, boundAt: new Date().toISOString(),
      } };
    const inventory = await inspectBuildProcessInventory();
    assert.equal(inventory.available, true);
    assert.equal(inventory.processes.some(({pid}) => pid === child.pid), false, 'actual child has exited');
    const observed = inventory.processes.find(({pid}) => pid === controller.pid);
    assert.ok(observed, 'actual controller is alive');
    assert.notEqual(path.basename(observed.name), path.basename(executable), 'native comm is truncated');
    assert.ok(observed.args.startsWith(executable), 'native argv identifies the exact executable');
    assert.deepEqual(provenExitedLaneAttempts([entry], inventory), [], 'live controller retains the lease');

    // Execute the pre-fix owner against this same real process observation.
    const old = execFileSync('git', ['show', '8b99e383bef07b1851421ff7de4a29bef6d901c5^:scripts/devrules-lib/execution-lane-process-recovery.mjs'], {encoding:'utf8'});
    const oldFile = path.join(root, 'old-owner.mjs');
    await fs.writeFile(oldFile, old);
    const before = await import(pathToFileURL(oldFile).href);
    assert.equal(before.provenExitedLaneAttempts([entry], inventory).length, 1, 'pre-fix owner falsely reclaims this live controller');

    const runtimeFile = path.join(os.homedir(), '.config/devrules/runtime.json');
    const runtime = JSON.parse(await fs.readFile(runtimeFile, 'utf8'));
    const released = await import(pathToFileURL(path.join(runtime.templateRoot, 'scripts/devrules-lib/execution-lane-process-recovery.mjs')).href);
    assert.deepEqual(released.provenExitedLaneAttempts([entry], inventory), [], 'normally converged runtime contains the equivalent fix');
    const closed = once(controller, 'close');
    process.kill(-controller.pid, 'SIGTERM');
    await closed;
    const after = await inspectBuildProcessInventory();
    assert.equal(after.available, true);
    assert.equal(after.processes.some(({pid}) => pid === controller.pid), false);
    assert.equal(provenExitedLaneAttempts([entry], after).length, 1, 'only actual controller exit permits recovery');
    console.log('controller native macOS check: PASS (old owner fails; current and converged owners retain; exited owner recovers)');
  } finally {
    if (controller?.exitCode === null && controller?.signalCode === null) {
      try { process.kill(-controller.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
    await fs.rm(root, {recursive:true,force:true});
  }
}
