import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runHeavyProcess, waitForRegistryChange } from './devrules-lib/heavy-process-runner.mjs';
const tick = () => new Promise(resolve => setImmediate(resolve));
const base = { filePath: '/synthetic/no-file.json', projectId: 'fixture', projectRoot: process.cwd(),
  taskId: 'task', attemptKey: 'a', command: ['synthetic-fixture'], cwd: process.cwd() };
function fixture() {
  const child = new EventEmitter(); child.pid = 4242;
  const state = { exited: false, kills: [], calls: [] };
  child.kill = signal => { state.kills.push(signal); return true; };
  const dependencies = {
    inspectAdmission: async () => ({ capacity: 3, startAllowed: true }),
    runLane: async input => {
      state.calls.push({ command: input.command, exited: state.exited, outcome: input.outcome });
      return { status: 'pass', applied: true, startAllowed: input.command === 'lane-claim', entry: { attemptKey: 'a', state: 'active' } };
    },
    spawnProcess: () => { queueMicrotask(() => child.emit('spawn')); return child; },
  };
  const exit = () => { state.exited = true; child.emit('exit', 0, null); };
  return { child, state, dependencies, exit };
}
for (const kind of ['bind-reject', 'bind-throw']) {
  const f = fixture(); const original = f.dependencies.runLane;
  f.dependencies.runLane = async input => {
    if (input.command !== 'lane-bind') return original(input);
    if (kind === 'bind-throw') throw new Error('fixture-binding-failed');
    return { status: 'fail', applied: false, reason: 'fixture-binding-failed' };
  };
  const running = runHeavyProcess(base, f.dependencies);
  await tick();
  assert.deepEqual(f.state.kills, ['SIGTERM']);
  assert(!f.state.calls.some(call => call.command === 'lane-release'));
  f.exit();
  const result = await running;
  assert.equal(result.status, 'fail');
  assert.equal(result.exitCode, 1);
  assert.equal(f.state.calls.at(-1).command, 'lane-release');
  assert.equal(f.state.calls.at(-1).exited, true);
}
{
  const abort = new AbortController(); abort.abort(); let settled = false;
  const wait = waitForRegistryChange('/synthetic/no-file.json', 30, abort.signal).then(() => { settled = true; });
  await tick(); assert.equal(settled, true); await wait;
}
{
  const f = fixture(); let rejectBinding;
  f.dependencies.runLane = async input => {
    f.state.calls.push({ command: input.command, exited: f.state.exited });
    if (input.command === 'lane-bind') return new Promise((_resolve, reject) => { rejectBinding = reject; });
    return { applied: true, startAllowed: input.command === 'lane-claim', entry: { attemptKey: 'a', state: 'active' } };
  };
  const running = runHeavyProcess(base, f.dependencies); await tick(); f.exit();
  rejectBinding(new Error('late-binding-failed')); assert.equal((await running).status, 'fail');
  assert.deepEqual(f.state.kills, []);
}
for (const kind of ['heartbeat-reject', 'heartbeat-throw', 'heartbeat-in-flight']) {
  const f = fixture(); const original = f.dependencies.runLane;
  let callback; let settleHeartbeat;
  const timers = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
  const unhandled = []; const onUnhandled = error => unhandled.push(error.message);
  f.dependencies.runLane = async input => {
    if (input.command !== 'lane-heartbeat') return original(input);
    f.state.calls.push({ command: input.command, exited: f.state.exited });
    if (kind === 'heartbeat-throw') throw new Error('fixture-heartbeat-failed');
    if (kind === 'heartbeat-reject') return { applied: false, reason: 'fixture-heartbeat-failed' };
    return new Promise(resolve => { settleHeartbeat = resolve; });
  };
  try {
    globalThis.setInterval = fn => { callback = fn; return { unref() {} }; };
    globalThis.clearInterval = () => {};
    process.on('unhandledRejection', onUnhandled);
    const running = runHeavyProcess(base, f.dependencies); await tick(); callback(); await tick();
    assert.deepEqual(unhandled, []);
    assert(!f.state.calls.some(call => call.command === 'lane-release'));
    if (kind === 'heartbeat-in-flight') {
      callback(); await tick();
      assert.equal(f.state.calls.filter(call => call.command === 'lane-heartbeat').length, 1);
      f.exit(); await tick();
      assert(!f.state.calls.some(call => call.command === 'lane-release'));
      settleHeartbeat({ applied: true });
    } else {
      assert.deepEqual(f.state.kills, ['SIGTERM']); f.exit();
    }
    const result = await running;
    assert.equal(result.status, kind === 'heartbeat-in-flight' ? 'pass' : 'fail');
    assert.equal(f.state.calls.at(-1).command, 'lane-release');
    assert.equal(f.state.calls.at(-1).exited, true);
  } finally {
    Object.assign(globalThis, timers); process.off('unhandledRejection', onUnhandled);
  }
}
for (const kind of ['release-rejected', 'release-threw']) {
  const f = fixture(); const original = f.dependencies.runLane; let releases = 0;
  f.dependencies.runLane = async input => {
    if (input.command !== 'lane-release') return original(input);
    releases += 1;
    if (kind === 'release-threw') throw new Error('fixture-release-write-unknown');
    return { applied: false, reason: 'fixture-release-rejected' };
  };
  const running = runHeavyProcess(base, f.dependencies); await tick(); f.exit();
  const result = await running;
  assert.equal(result.status, 'fail'); assert.equal(result.exitCode, 1);
  assert.equal(result.release.applied, false);
  assert.equal(releases, 1, 'a failed or uncertain release must not be retried');
}
for (const heartbeatMs of [true, [], [1], -1, 0, 1.5, Infinity, 2147483648]) {
  let inspected = false;
  await assert.rejects(runHeavyProcess({ ...base, heartbeatMs }, {
    inspectAdmission: async () => { inspected = true; },
  }), /heartbeatMs/);
  assert.equal(inspected, false);
}
{
  const f = fixture(); delete f.child.pid;
  f.dependencies.spawnProcess = () => { queueMicrotask(() => f.child.emit('error', new Error('fixture-spawn-error'))); return f.child; };
  const result = await runHeavyProcess(base, f.dependencies);
  assert.equal(result.status, 'fail'); assert.equal(result.started, false);
  assert.equal(f.state.calls.at(-1).command, 'lane-release');
  assert.deepEqual(f.state.kills, []);
}
const real = fixture(); delete real.dependencies.spawnProcess;
assert.equal((await runHeavyProcess({ ...base, command: [process.execPath, '-e', 'process.exit(7)'] }, real.dependencies)).exitCode, 7);
console.log('heavy process boundary selftest: PASS');
