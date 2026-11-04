#!/usr/bin/env node
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

import { heavyWorkloadWeight, runHeavyProcess } from './devrules-lib/heavy-process-runner.mjs';
import { mergeHeavyRunEnvironment, parseHeavyRunEnvironmentAssignment } from './devrules-lib/heavy-run-environment.mjs';
import { runHeavyCommand } from './devrules-lib/heavy-run-command.mjs';
import { renderIdleResourceResult } from './devrules-lib/idle-resource-render.mjs';

function fakeChild({ pid = 43210, code = 0, signal = null } = {}) {
  const child = new EventEmitter();
  child.pid = pid;
  child.killed = false;
  child.kill = (name) => { child.killed = true; queueMicrotask(() => child.emit('exit', null, name)); };
  queueMicrotask(() => {
    child.emit('spawn');
    queueMicrotask(() => child.emit('exit', code, signal));
  });
  return child;
}

function laneHarness({ queuedClaims = 0 } = {}) {
  const calls = [];
  let claims = 0;
  return {
    calls,
    runLane: async (input) => {
      calls.push(input);
      if (input.command === 'lane-claim') {
        claims += 1;
        if (claims <= queuedClaims) return {
          status: 'queued', state: 'queued-resource', applied: true, startAllowed: false,
          entry: { attemptKey: input.attemptKey, state: 'queued' },
        };
        return {
          status: 'pass', state: 'active', applied: true, startAllowed: true,
          entry: { attemptKey: input.attemptKey, state: 'active' },
        };
      }
      return { status: 'pass', applied: true, state: input.command === 'lane-release' ? 'terminal' : 'active' };
    },
  };
}

{
  for (const official of [false, true]) {
    const harness = laneHarness();
    const options = { lane: 'ios-heavy', projectId: 'fixture', taskId: 'deferral', attemptKey: 'one', cwd: process.cwd(),
      command: official ? [process.execPath, fileURLToPath(new URL('./devrules.mjs', import.meta.url)), 'idle', 'artifact-run', '--apply', '--project-id', 'fixture', '--task-id', 'deferral', '--', 'compiler'] : [process.execPath, '-e', 'process.exit(75)'] };
    const result = await runHeavyProcess(options, { runLane: harness.runLane, inspectAdmission: () => ({ capacity: 2, startAllowed: true }), spawnProcess: () => fakeChild({ code: 75 }) });
    assert.equal(result.status, official ? 'resource-deferred' : 'failed');
    assert.equal(Boolean(harness.calls.find(x => x.command === 'lane-release').resourceDeferralReceipt), official);
  }
}

const base = {
  filePath: '/tmp/heavy-run-fixture.json', priorityFile: '/tmp/heavy-priority-fixture.json',
  lane: 'ios-heavy', projectId: 'fixture', projectRoot: '/tmp', taskId: 'build',
  attemptKey: 'fixture:a', workloadKind: 'xcode-build', command: ['/usr/bin/true'], cwd: '/tmp',
};

assert.deepEqual(parseHeavyRunEnvironmentAssignment('STORYLEX_CAPTURE_SCREENSHOTS=1'), ['STORYLEX_CAPTURE_SCREENSHOTS', '1']);
assert.deepEqual(parseHeavyRunEnvironmentAssignment('FLAG=value=with-equals'), ['FLAG', 'value=with-equals']);
assert.throws(() => parseHeavyRunEnvironmentAssignment('not-an-assignment'), /NAME=VALUE/);
assert.throws(() => parseHeavyRunEnvironmentAssignment('BAD-NAME=1'), /invalid environment name/);
assert.throws(() => parseHeavyRunEnvironmentAssignment('FLAG=bad\nvalue'), /forbidden control character/);
assert.deepEqual(mergeHeavyRunEnvironment({ CHILD_FLAG: 'on' }, { BASE_FLAG: 'kept' }), {
  environment: { BASE_FLAG: 'kept', CHILD_FLAG: 'on' },
  names: ['CHILD_FLAG'],
});
const heavyCommandObservation = {};
const heavyCommandResult = await runHeavyCommand({
  executionLaneFile: '/tmp/heavy-command-lane.json', priorityFile: '/tmp/heavy-command-priority.json',
  executionLane: 'ios-heavy', projectId: 'project', artifactProjectRoot: '/tmp/project',
  runCwd: '/tmp/project', taskId: 'task', attemptKey: 'attempt', workloadKind: 'xcode-ui-test',
  heavyRunEnvironment: { STORYLEX_CAPTURE_SCREENSHOTS: '1' }, heavyRunCommand: ['/usr/bin/true'],
}, {
  inspectHeavyLaneAdmission: (args) => {
    heavyCommandObservation.admissionArgs = args;
    return { capacity: 1 };
  },
  runHeavyProcess: async (options, dependencies) => {
    heavyCommandObservation.options = options;
    heavyCommandObservation.dependencies = dependencies;
    return { command: 'heavy-run', status: 'pass' };
  },
});
assert.equal(heavyCommandResult.childEnvironment.names[0], 'STORYLEX_CAPTURE_SCREENSHOTS');
assert.equal(heavyCommandObservation.options.env.STORYLEX_CAPTURE_SCREENSHOTS, '1');
assert.equal(heavyCommandObservation.options.resourceWeight, 2.4);
assert.equal((await heavyCommandObservation.dependencies.inspectAdmission()).capacity, 1);
assert.equal(heavyCommandObservation.admissionArgs.executionProjectRoot, '/tmp/project');

assert.equal(heavyWorkloadWeight('xcode-build'), 1.8);
assert.equal(heavyWorkloadWeight('xcode-archive'), 2.7);
assert.equal(heavyWorkloadWeight('xcode-build', 3), 3);

{
  const rendered = renderIdleResourceResult({
    command: 'heavy-run', status: 'pass', started: true, exitCode: 0,
    resourceWeight: 1.8, release: { status: 'pass', outcome: 'passed' },
  }, { formatBytes: (value) => String(value) });
  assert.match(rendered, /Heavy run: PASS/);
  assert.match(rendered, /Exit code: 0/);
  assert.match(rendered, /Lane release: passed/);
}

{
  const rendered = renderIdleResourceResult({
    command: 'heavy-run', status: 'blocked', started: false, exitCode: 75,
    resourceWeight: 2.4,
    claim: {
      status: 'blocked',
      reason: 'no matching ios-heavy attempt is owned by fixture-project/ST-02',
      resourceCapacity: {
        reason: 'resource-evidence-unavailable',
        limitingSignals: ['process-inventory-unavailable'],
      },
    },
  }, { formatBytes: (value) => String(value) });
  assert.match(rendered, /Claim reason: no matching ios-heavy attempt is owned by fixture-project\/ST-02/);
  assert.match(rendered, /Device admission: resource-evidence-unavailable/);
  assert.match(rendered, /Limiting signals: process-inventory-unavailable/);
}

{
  const lane = laneHarness();
  const result = await runHeavyProcess(base, {
    runLane: lane.runLane,
    inspectAdmission: async () => ({ capacity: 3, startAllowed: true, liveWaiterInventoryAvailable: false }),
    spawnProcess: () => fakeChild(),
  });
  assert.equal(result.status, 'pass');
  assert.deepEqual(lane.calls.map((entry) => entry.command), ['lane-claim', 'lane-bind', 'lane-release']);
  assert.equal(lane.calls[1].pid, 43210);
  assert.equal(lane.calls[1].controllerPid, process.pid);
  assert.equal(lane.calls[1].controllerExecutable, process.execPath);
  assert.equal(lane.calls[0].waiterPid, process.pid);
  assert.equal(lane.calls[0].waiterExecutable, process.execPath);
  assert.equal(lane.calls[0].liveWaiterInventoryAvailable, false);
  assert.equal(lane.calls[2].outcome, 'passed');
}

{
  const lane = laneHarness();
  const retryReason = 'owner diagnosed a transient device-state failure';
  await runHeavyProcess({
    ...base,
    attemptKey: 'fixture:diagnosed-retry',
    retryScope: 'capture-build',
    retryReason,
  }, {
    runLane: lane.runLane,
    inspectAdmission: async () => ({ capacity: 3, startAllowed: true }),
    spawnProcess: () => fakeChild(),
  });
  assert.equal(lane.calls[0].retryScope, 'capture-build');
  assert.equal(lane.calls[0].retryReason, retryReason);
  assert.equal(lane.calls.at(-1).retryReason, retryReason);
}

{
  const lane = laneHarness({ queuedClaims: 1 });
  let waits = 0;
  const result = await runHeavyProcess({ ...base, attemptKey: 'fixture:queued' }, {
    runLane: lane.runLane,
    inspectAdmission: async () => ({ capacity: 1, startAllowed: waits > 0 }),
    waitForChange: async () => { waits += 1; },
    spawnProcess: () => fakeChild(),
  });
  assert.equal(result.status, 'pass');
  assert.equal(waits, 1, 'the wrapper must wait for an event and revalidate instead of exiting the Agent task');
  assert.deepEqual(lane.calls.map((entry) => entry.command), ['lane-claim', 'lane-claim', 'lane-bind', 'lane-release']);
}

{
  const lane = laneHarness({ queuedClaims: Number.POSITIVE_INFINITY });
  const result = await runHeavyProcess({ ...base, attemptKey: 'fixture:queued-cancelled' }, {
    runLane: lane.runLane,
    inspectAdmission: async () => ({ capacity: 1, startAllowed: false }),
    waitForChange: async () => { process.emit('SIGINT'); },
    spawnProcess: () => { throw new Error('a cancelled queued attempt must not spawn'); },
  });
  assert.equal(result.status, 'cancelled');
  assert.equal(result.started, false);
  assert.deepEqual(lane.calls.map((entry) => entry.command), ['lane-claim', 'lane-release']);
  assert.equal(lane.calls.at(-1).outcome, 'cancelled', 'interrupting a queued wrapper must clear its exact lane entry');
}

{
  const lane = laneHarness();
  const result = await runHeavyProcess({ ...base, attemptKey: 'fixture:failed', workloadKind: 'xcode-archive' }, {
    runLane: lane.runLane,
    inspectAdmission: async () => ({ capacity: 3, startAllowed: true }),
    spawnProcess: () => fakeChild({ code: 7 }),
  });
  assert.equal(result.status, 'failed');
  assert.equal(result.exitCode, 7);
  assert.equal(result.resourceWeight, 2.7);
  assert.equal(lane.calls.at(-1).outcome, 'failed');
}

{
  const lane = laneHarness();
  const result = await runHeavyProcess({ ...base, attemptKey: 'fixture:spawn-error' }, {
    runLane: lane.runLane,
    inspectAdmission: async () => ({ capacity: 3, startAllowed: true }),
    spawnProcess: () => { throw new Error('synthetic spawn error'); },
  });
  assert.equal(result.status, 'fail');
  assert.equal(lane.calls.at(-1).command, 'lane-release');
  assert.equal(lane.calls.at(-1).outcome, 'failed');
}

{
  const lane = laneHarness();
  const result = await runHeavyProcess({ ...base, attemptKey: 'fixture:small-host' }, {
    runLane: lane.runLane,
    inspectAdmission: async () => ({ capacity: 2, startAllowed: true }),
    spawnProcess: () => fakeChild(),
  });
  assert.equal(result.status, 'pass');
  assert.equal(result.hints?.length, 1, 'small-memory hosts must surface one quiet tuning hint');
  assert.match(result.hints[0], /parallelism inside one admitted build/);
  assert.match(result.hints[0], /-jobs/);
}

{
  const lane = laneHarness();
  const result = await runHeavyProcess({ ...base, attemptKey: 'fixture:large-host' }, {
    runLane: lane.runLane,
    inspectAdmission: async () => ({ capacity: 3, startAllowed: true }),
    spawnProcess: () => fakeChild(),
  });
  assert.equal(result.status, 'pass');
  assert.equal(result.hints, undefined, 'hosts above the quiet-tuning ceiling must stay hint-free');
}

{
  const rendered = renderIdleResourceResult({
    command: 'heavy-run', status: 'pass', started: true, exitCode: 0,
    resourceWeight: 1.8, hints: ['fixture tuning hint'],
    release: { status: 'pass', outcome: 'passed' },
  }, { formatBytes: (value) => String(value) });
  assert.match(rendered, /Hint: fixture tuning hint/);
}

process.stdout.write('heavy process runner selftest: PASS\n');
