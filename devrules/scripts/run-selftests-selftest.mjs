#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { discoverSelftests, mayDegradeImplicitAdmission, runSelftests, selftestTimeoutMs } from './devrules-lib/selftest-runner.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-selftest-runner-'));
const capacityAvailable = async () => ({
  supported: true,
  available: true,
  startAllowed: true,
  pressure: false,
  reason: 'capacity-available',
});

async function write(relativePath, content) {
  const target = path.join(root, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

async function waitForPidFile(target, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const pid = Number(await fs.readFile(target, 'utf8'));
      if (Number.isInteger(pid)) return pid;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for process readiness: ${target}`);
}

async function waitForPidExit(pid, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error?.code === 'ESRCH') return true;
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
}

try {
  await write('scripts/a-pass-selftest.mjs', "console.log('pass');\n");
  await write('scripts/nested/b-fail-selftest.mjs', "console.error('expected failure'); process.exitCode = 2;\n");
  await write('scripts/x-interrupt-selftest.mjs', `
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
  stdio: 'ignore',
});
child.unref();
fs.writeFileSync(path.join(process.cwd(), 'interrupt-grandchild.pid'), String(child.pid));
console.log('INTERRUPT_GRANDCHILD_PID=' + child.pid);
setInterval(() => {}, 1000);
`);
  await write('scripts/y-leak-selftest.mjs', `
import { spawn } from 'node:child_process';
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
  stdio: 'ignore',
});
child.unref();
console.log('GRANDCHILD_PID=' + child.pid);
`);
  await write('scripts/z-timeout-selftest.mjs', "setInterval(() => {}, 1000);\n");
  await write('scripts/not-a-test.mjs', "throw new Error('must not run');\n");
  const discovered = await discoverSelftests({ root });
  assert.deepEqual(discovered.files, [
    'scripts/a-pass-selftest.mjs',
    'scripts/nested/b-fail-selftest.mjs',
    'scripts/x-interrupt-selftest.mjs',
    'scripts/y-leak-selftest.mjs',
    'scripts/z-timeout-selftest.mjs',
  ]);
  await write('scripts/domain/selftest.mjs', "console.log('standalone pass');\n");
  await write('integrations/book-to-skill/selftest.mjs', "console.log('integration pass');\n");
  await write('integrations/hermes-host/selftest.mjs', "throw new Error('aggregate already runs this suite');\n");
  await write('integrations/workbuddy-host/selftest.mjs', "throw new Error('aggregate already runs this suite');\n");
  const expanded = await discoverSelftests({ root });
  assert(expanded.files.includes('scripts/domain/selftest.mjs'));
  assert(expanded.files.includes('integrations/book-to-skill/selftest.mjs'));
  assert(!expanded.files.includes('integrations/hermes-host/selftest.mjs'), 'Hermes remains owned by its aggregate');
  assert(!expanded.files.includes('integrations/workbuddy-host/selftest.mjs'), 'WorkBuddy remains owned by its aggregate');
  assert.equal(new Set(expanded.files).size, expanded.files.length);
  assert.deepEqual((await discoverSelftests({ root, scriptsRoot: 'scripts/domain' })).files, ['scripts/domain/selftest.mjs'], 'explicit script roots stay scoped');
  const integration = await runSelftests({ root, match: 'book-to-skill' });
  assert.equal(integration.status, 'pass');
  assert.equal(integration.summary.executed, 1);
  await fs.rm(path.join(root, 'scripts/domain'), { recursive: true });
  await fs.rm(path.join(root, 'integrations'), { recursive: true });
  assert.equal(selftestTimeoutMs('scripts/a-pass-selftest.mjs'), 5 * 60 * 1000);
  assert.equal(selftestTimeoutMs('scripts/devrules-sync-selftest.mjs'), 15 * 60 * 1000);
  assert.equal(selftestTimeoutMs('scripts/devrules-sync-selftest.mjs', 20 * 60 * 1000), 20 * 60 * 1000);
  const listed = await runSelftests({ root, list: true, match: 'pass' });
  assert.equal(listed.mode, 'list');
  assert.equal(listed.summary.selected, 1);
  assert.equal(listed.tests[0].status, 'selected');
  const defaultPath = await runSelftests({ root, match: 'pass' });
  assert.equal(defaultPath.status, 'pass');
  assert.equal(defaultPath.summary.processCapacityChecks, 0);
  assert.equal(defaultPath.processCapacity.checked, false);
  assert.equal(defaultPath.processCapacity.reason, 'not-requested');
  const pythonChange = await runSelftests({ root, match: 'a-pass', changedFiles: ['scripts/worker.py'] });
  assert.equal(pythonChange.summary.executed, 1, 'unknown executable changes must execute available tests');
  assert.equal(pythonChange.selection.status, 'selected');
  for (const options of [{ match: 'missing-test' }, { match: 'missing-test', list: true }, { match: 'missing-test', changedFiles: ['scripts/worker.py'] }]) {
    const empty = await runSelftests({ root, ...options });
    assert.equal(empty.status, 'fail', 'an unmatched filter is not a passing verification');
    assert.equal(empty.selection.status, 'not-verified');
    assert.equal(empty.summary.selected, 0);
  }
  for (const changedFiles of [[], ['docs/guide.md']]) {
    const unnecessary = await runSelftests({ root, changedFiles });
    assert.equal(unnecessary.status, 'pass');
    assert.equal(unnecessary.selection.status, 'not-required');
    assert.equal(unnecessary.summary.executed, 0);
  }
  await assert.rejects(() => runSelftests({ root, concurrency: 0 }), /integer from 1 to 16/);
  await assert.rejects(() => runSelftests({ root, suite: 'quickish' }), /fast or full/);
  const passed = await runSelftests({ root, match: 'pass', inspectProcessCapacity: capacityAvailable });
  assert.equal(passed.status, 'pass');
  assert.equal(passed.summary.passed, 1);
  let capacityChecks = 0;
  const failed = await runSelftests({
    root,
    seed: 'fixture-3',
    concurrency: 1,
    failFast: true,
    inspectProcessCapacity: async () => {
      capacityChecks += 1;
      return capacityAvailable();
    },
  });
  assert.equal(failed.status, 'fail');
  assert.equal(failed.tests.at(-1).file, 'scripts/nested/b-fail-selftest.mjs');
  assert(failed.summary.executed >= 1 && failed.summary.executed < failed.summary.selected);
  assert.equal(capacityChecks, 1, 'a serial suite should perform one capacity admission check');
  assert.equal(failed.summary.processCapacityChecks, 1);
  assert.equal(failed.tests.at(-1).exitCode, 2);
  assert.match(failed.tests.at(-1).output, /expected failure/);
  assert.equal(failed.generative.seed.value, 'fixture-3');
  assert.deepEqual(failed.generative.replayArguments, ['--seed', 'fixture-3']);
  if (process.platform !== 'win32') {
    const interruptPidPath = path.join(root, 'interrupt-grandchild.pid');
    for (const interruptionSignal of ['SIGINT', 'SIGHUP']) {
      await fs.rm(interruptPidPath, { force: true });
      const interruptPromise = runSelftests({
        root,
        match: 'interrupt',
        inspectProcessCapacity: capacityAvailable,
      });
      const interruptedGrandchildPid = await waitForPidFile(interruptPidPath);
      process.kill(process.pid, interruptionSignal);
      const interrupted = await interruptPromise;
      assert.equal(interrupted.status, 'fail');
      assert.equal(interrupted.tests[0].interrupted, true);
      assert.equal(interrupted.tests[0].interruptionSignal, interruptionSignal);
      assert.equal(interrupted.tests[0].groupCleanup.cleaned, true);
      assert.equal(
        await waitForPidExit(interruptedGrandchildPid),
        true,
        `interrupted grandchild ${interruptedGrandchildPid} must be reaped`,
      );
    }

    const leaked = await runSelftests({ root, match: 'leak', inspectProcessCapacity: capacityAvailable });
    assert.equal(leaked.status, 'fail');
    assert.equal(leaked.tests[0].descendantLeakDetected, true);
    assert.equal(leaked.tests[0].groupCleanup.cleaned, true);
    assert.match(leaked.tests[0].output, /owned process group/);
    const grandchildPid = Number(leaked.tests[0].output.match(/GRANDCHILD_PID=(\d+)/)?.[1]);
    assert.ok(Number.isInteger(grandchildPid));
    assert.equal(
      await waitForPidExit(grandchildPid),
      true,
      `leaked grandchild ${grandchildPid} must be reaped`,
    );
  }
  const timedOut = await runSelftests({
    root,
    match: 'timeout',
    timeoutMs: 100,
    inspectProcessCapacity: capacityAvailable,
  });
  assert.equal(timedOut.status, 'fail');
  assert.equal(timedOut.tests[0].timedOut, true);
  const lowHeadroom = await runSelftests({
    root,
    match: 'pass',
    inspectProcessCapacity: async () => ({
      supported: true,
      available: true,
      startAllowed: false,
      pressure: true,
      reason: 'user-process-slot-reserve-reached',
    }),
  });
  assert.equal(lowHeadroom.status, 'blocked');
  assert.equal(lowHeadroom.summary.executed, 0);
  assert.equal(lowHeadroom.summary.blockedBeforeSpawn, 1);
  const unavailable = await runSelftests({
    root,
    match: 'pass',
    inspectProcessCapacity: async () => ({
      supported: true,
      available: false,
      startAllowed: false,
      pressure: true,
      reason: 'process-inventory-unavailable',
      errorCode: 'EAGAIN',
    }),
  });
  assert.equal(unavailable.status, 'blocked');
  assert.equal(unavailable.processCapacity.errorCode, 'EAGAIN');
  const spawnFailed = await runSelftests({
    root,
    match: 'pass',
    inspectProcessCapacity: capacityAvailable,
    spawnChild: () => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => false;
      queueMicrotask(() => {
        const error = new Error('simulated spawn failure');
        error.code = 'EAGAIN';
        child.emit('error', error);
      });
      return child;
    },
  });
  assert.equal(spawnFailed.status, 'fail');
  assert.equal(spawnFailed.tests[0].spawnErrorCode, 'EAGAIN');
  assert.equal(spawnFailed.tests[0].groupCleanup.cleaned, true);
  assert.match(spawnFailed.tests[0].output, /simulated spawn failure/);

  const exclusiveFixture = `
import fs from 'node:fs/promises';
import path from 'node:path';
const lock = path.join(process.cwd(), 'virtual-device.lock');
const handle = await fs.open(lock, 'wx');
await new Promise((resolve) => setTimeout(resolve, 100));
await handle.close();
await fs.rm(lock);
`;
  await write('scripts/c-virtual-simulator-selftest.mjs', exclusiveFixture);
  await write('scripts/d-virtual-emulator-selftest.mjs', exclusiveFixture);
  const exclusive = await runSelftests({ root, match: 'virtual-', concurrency: 4 });
  assert.equal(exclusive.status, 'pass', 'tests sharing an exclusive resource key must remain serialized');
  assert(exclusive.tests.every((test) => test.profile.exclusiveKeys.includes('virtual-device-fixtures')));

  // The design umbrella synchronously runs many nested suites. With a two-slot
  // budget it must not compete with an ordinary fixture for the same capacity.
  await write('scripts/admission/design-selftest.mjs', exclusiveFixture);
  await write('scripts/admission/ordinary-selftest.mjs', exclusiveFixture);
  const designAdmission = await runSelftests({ root, match: 'admission/', concurrency: 2 });
  assert.equal(designAdmission.status, 'pass', 'the nested design suite must reserve both slots');
  assert.equal(designAdmission.summary.executed, 2);

  // Observe actual admissions, not wall-time guesses: a latency benchmark and
  // ordinary work must not start together under the default four-slot budget.
  for (const name of ['routing-architecture', 'ordinary']) {
    await write(`scripts/routing-admission/${name}-selftest.mjs`, "console.log('admission pass');\n");
  }
  let activeRoutingChildren = 0;
  let maximumRoutingChildren = 0;
  const routingAdmission = await runSelftests({
    root, match: 'routing-admission/', concurrency: 4, seed: 'routing-admission',
    spawnChild: (...args) => {
      activeRoutingChildren++;
      maximumRoutingChildren = Math.max(maximumRoutingChildren, activeRoutingChildren);
      const child = spawn(...args);
      child.once('close', () => { activeRoutingChildren--; });
      return child;
    },
  });
  assert.equal(routingAdmission.status, 'pass');
  assert.equal(routingAdmission.summary.executed, 2);
  assert.equal(maximumRoutingChildren, 1, 'routing latency measurements require uncontended admission');

  await write('scripts/dsh-integration-selftest.mjs', "console.log('full-capacity pass');\n");
  const fastExcluded = await runSelftests({ root, match: 'dsh', suite: 'fast', changedFiles: ['scripts/worker.py'] });
  assert.equal(fastExcluded.status, 'fail', 'suite filtering cannot hide an executable change behind zero tests');
  assert.equal(fastExcluded.selection.status, 'not-verified');
  const clampedWeight = await runSelftests({ root, match: 'dsh', concurrency: 1 });
  assert.equal(clampedWeight.status, 'pass', 'a full-capacity test must still run with lower requested concurrency');
  assert.equal(clampedWeight.summary.executed, 1);
  assert.equal(clampedWeight.tests[0].profile.weight, 4);

  for (const name of ['a', 'b', 'c', 'd']) {
    await write(`scripts/order-${name}-selftest.mjs`, `console.log(process.env.DEVRULES_TEST_SEED);\n`);
  }
  const replayOne = await runSelftests({ root, match: 'order-', seed: 'order-lane-replay', concurrency: 1 });
  const replayTwo = await runSelftests({ root, match: 'order-', seed: 'order-lane-replay', concurrency: 1 });
  assert.deepEqual(
    replayOne.tests.map(({ file }) => file),
    replayTwo.tests.map(({ file }) => file),
    'the independent randomized-order lane must replay exactly from its seed',
  );

  // --- heavy-resource lane admission -----------------------------------------
  //
  // A test that reserves more than one slot must be admitted against real device
  // capacity by default, not only when someone remembers a flag. The recorded
  // consequence of the old opt-in gate was batches of false failures under load
  // and full-suite runs that dragged down everything else in the session.
  const heavyRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-heavy-lane-'));
  try {
    await fs.mkdir(path.join(heavyRoot, 'scripts'), { recursive: true });
    await fs.writeFile(path.join(heavyRoot, 'scripts', 'design-selftest.mjs'), "console.log('heavy pass');\n", 'utf8');
    await fs.writeFile(path.join(heavyRoot, 'scripts', 'ordinary-selftest.mjs'), "console.log('ordinary pass');\n", 'utf8');

    // No flag and no injected inspector: the gate must arm itself because the
    // selection contains a lane that claims more than one slot.
    const implicit = await runSelftests({ root: heavyRoot });
    assert.equal(implicit.processCapacity.mode, 'implicit-heavy-lane');
    assert.equal(implicit.processCapacity.policy, 'permission-limited');
    assert.equal(implicit.processCapacity.checked, true, 'a heavy lane must be measured by default');
    assert.equal(implicit.summary.heavyLaneCount, 1);
    assert.equal(implicit.summary.processCapacityChecks, 1);
    if (implicit.processCapacity.degraded) {
      // This host denied process inventory while allowing the limits read.
      assert.equal(implicit.summary.capacityDegraded, true);
      assert.equal(implicit.status, 'pass', 'a known host permission denial may degrade');
      assert.equal(implicit.summary.blockedBeforeSpawn, 0);
      assert.match(implicit.processCapacity.reason, /degraded/);
    } else if (implicit.processCapacity.startAllowed !== true) {
      // Measured pressure and all other inspection failures still block.
      assert.equal(implicit.status, 'blocked');
      assert.equal(implicit.summary.blockedBeforeSpawn, 1);
    }

    const deniedInventory = { supported: true, available: false,
      reason: 'process-inventory-unavailable', errorCode: 'EPERM' };
    assert.equal(mayDegradeImplicitAdmission(deniedInventory), true);
    assert.equal(mayDegradeImplicitAdmission({ ...deniedInventory, errorCode: 'EACCES' }), true);
    for (const rejected of [
      { ...deniedInventory, errorCode: 'EAGAIN' },
      { ...deniedInventory, reason: 'process-limits-unavailable' },
      { ...deniedInventory, reason: 'process-capacity-inspection-failed' },
      { ...deniedInventory, supported: false },
      { ...deniedInventory, available: true },
    ]) assert.equal(mayDegradeImplicitAdmission(rejected), false);

    // A selection of ordinary hermetic tests is never measured, so the common
    // fast path still starts no capacity-diagnostic subprocess at all.
    const light = await runSelftests({ root: heavyRoot, match: 'ordinary' });
    assert.equal(light.processCapacity.mode, 'not-requested');
    assert.equal(light.processCapacity.checked, false);
    assert.equal(light.summary.processCapacityChecks, 0);
    assert.equal(light.summary.heavyLaneCount, 0);
    assert.equal(light.status, 'pass');

    // The explicit gate keeps its fail-closed semantics unchanged: when the
    // operator asks for admission, an unmeasurable device is a blocked device.
    const explicit = await runSelftests({
      root: heavyRoot,
      checkProcessCapacity: true,
      inspectProcessCapacity: async () => ({
        supported: true,
        available: false,
        startAllowed: false,
        pressure: true,
        reason: 'process-inventory-unavailable',
        errorCode: 'EPERM',
      }),
    });
    assert.equal(explicit.processCapacity.mode, 'explicit');
    assert.equal(explicit.processCapacity.policy, 'fail-closed');
    assert.equal(explicit.status, 'blocked', 'an explicit request still fails closed when unmeasurable');
    assert.equal(explicit.summary.capacityDegraded, false);

    // A known inventory permission denial may degrade only on the implicit
    // path; unknown inspector failures retain the blocking result.

    // And the decision is announced before execution, so a gate that is armed by
    // default is never silent. It goes to stderr, which is what makes it survive
    // --json: that flag suppresses the per-test progress stream, and its absence
    // is why a long fallback run previously looked like a hang.
    const announcement = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [
        path.join(import.meta.dirname, 'run-selftests.mjs'),
        '--root', heavyRoot, '--match', 'design', '--json',
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.once('error', reject);
      child.once('close', () => resolve({ stdout, stderr }));
    });
    assert.match(
      announcement.stderr,
      /Admission \(heavy-lane default, permission-limited\)/,
      'a defaulted admission gate must announce itself',
    );
    assert.match(announcement.stderr, /heavy-lanes=1/);
    assert.match(announcement.stderr, /Selection: /, 'the selection decision is announced too');
    const parsedAnnouncement = JSON.parse(announcement.stdout);
    assert.equal(parsedAnnouncement.processCapacity.mode, 'implicit-heavy-lane');
  } finally {
    await fs.rm(heavyRoot, { recursive: true, force: true });
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('run selftests selftest: PASS');
