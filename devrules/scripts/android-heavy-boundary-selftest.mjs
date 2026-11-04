import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { executeAndroidHeavyChild, runAndroidHeavyProcess } from './devrules-lib/android-heavy-runner.mjs';
import { parseArgs } from './android-heavy-run.mjs';
const tick = () => new Promise(resolve => setImmediate(resolve));
function childFixture() {
  const child = new EventEmitter();
  child.pid = 4242;
  child.kills = [];
  child.kill = signal => { child.kills.push(signal); return true; };
  return child;
}
for (const kind of ['sync', 'async']) {
  const child = childFixture();
  const signals = new EventEmitter();
  let settled = false;
  const result = executeAndroidHeavyChild(['synthetic-fixture'], {
    spawnProcess: () => child, signalProcess: signals,
    onSpawn: kind === 'sync'
      ? () => { throw new Error('fixture-bind-failed'); }
      : async () => { throw new Error('fixture-bind-failed'); },
  }).then(value => { settled = true; return value; });
  assert.doesNotThrow(() => child.emit('spawn'));
  await tick();
  assert.deepEqual(child.kills, ['SIGTERM']);
  assert.equal(settled, false, 'binding failure must retain ownership until close');
  assert.equal(signals.listenerCount('SIGTERM'), 1);
  child.emit('close', 0, null);
  const value = await result;
  assert.match(value.error, /fixture-bind-failed/);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
}
{
  const child = childFixture();
  let rejectBinding;
  const binding = new Promise((_resolve, reject) => { rejectBinding = reject; });
  const result = executeAndroidHeavyChild(['synthetic-fixture'], {
    spawnProcess: () => child, signalProcess: new EventEmitter(), onSpawn: () => binding,
  });
  child.emit('spawn');
  await tick();
  child.emit('close', 0, null);
  rejectBinding(new Error('fixture-late-bind-failed'));
  assert.match((await result).error, /fixture-late-bind-failed/);
  assert.deepEqual(child.kills, [], 'a closed process must not receive a delayed kill');
}
const options = { operation: 'build', projectId: 'fixture', taskId: 'task', attemptKey: 'a', runCommand: ['synthetic-fixture'] };
{
  const parsed = parseArgs(['build', '--retry-scope', 'capture', '--retry-reason', 'verified cleanup correction', '--', 'synthetic-fixture']);
  assert.equal(parsed.retryScope, 'capture');
  assert.equal(parsed.retryReason, 'verified cleanup correction');
  assert.throws(() => parseArgs(['build', '--retry-reason']), /requires a value/);
  const seen = [];
  const result = await runAndroidHeavyProcess({ ...options, retryScope: parsed.retryScope, retryReason: parsed.retryReason }, {
    signalProcess: new EventEmitter(),
    invokeLane: async ({ command, args, options: current }) => {
      seen.push(command);
      assert.equal(args[args.indexOf('--retry-scope') + 1], 'capture');
      assert.equal(args[args.indexOf('--retry-reason') + 1], 'verified cleanup correction');
      assert.equal(current.retryScope, 'capture');
      assert.equal(current.retryReason, 'verified cleanup correction');
      return { status: 'pass', applied: true, startAllowed: command === 'lane-claim' };
    },
    execute: async (_cmd, execution) => {
      await execution.onSpawn({ pid: 4242 });
      return { exitCode: 0, signal: '', error: '' };
    },
  });
  assert.equal(result.exitCode, 0);
  assert.deepEqual(seen, ['lane-claim', 'lane-bind', 'lane-release']);
}
for (const [name, limit] of [['retryScope', 256], ['retryReason', 500]]) {
  for (const value of ['', ' ', true, [], 'bad\nline', 'bad\rline', 'x'.repeat(limit + 1)]) {
    let claimed = false;
    await assert.rejects(runAndroidHeavyProcess({ ...options, [name]: value }, {
      signalProcess: new EventEmitter(), laneCommand: async () => { claimed = true; },
    }), /one-line string/);
    assert.equal(claimed, false);
  }
}
{
  const child = childFixture();
  const calls = [];
  const result = runAndroidHeavyProcess(options, {
    signalProcess: new EventEmitter(),
    laneCommand: async ({ command }) => {
      calls.push(command);
      return command === 'lane-bind' ? { status: 'fail', applied: false, reason: 'fixture-bind-failed' }
        : { status: 'pass', applied: true, startAllowed: command === 'lane-claim' };
    },
    spawnProcess: () => { queueMicrotask(() => child.emit('spawn')); return child; },
  });
  await tick();
  assert(calls.includes('lane-bind'));
  assert(!calls.includes('lane-release'));
  child.emit('close', 0, null);
  const value = await result;
  assert.equal(value.status, 'fail');
  assert.equal(value.exitCode, 1, 'failed binding must not produce CLI success');
  assert.equal(calls.at(-1), 'lane-release');
}
for (const [delay, expected] of [[17, 17], [0, 60000], [true, 60000], [2147483648, 60000]]) {
  let claims = 0;
  let observed;
  await runAndroidHeavyProcess(options, {
    signalProcess: new EventEmitter(),
    laneCommand: async () => ++claims === 1
      ? { status: 'waiting', state: 'queued-resource', applied: true, startAllowed: false, resourceCapacity: { recheckMs: delay } }
      : { status: 'blocked', applied: false, startAllowed: false },
    waitForChange: async (_file, ms) => { observed = ms; },
  });
  assert.equal(observed, expected);
}
for (const invalid of [true, [], [1], 0, -1, 1.5, Infinity, 2147483648]) {
  let claimed = false;
  await assert.rejects(runAndroidHeavyProcess({ ...options, heartbeatIntervalMs: invalid }, {
    signalProcess: new EventEmitter(), laneCommand: async () => { claimed = true; },
  }), /heartbeat/);
  assert.equal(claimed, false);
}
await assert.rejects(runAndroidHeavyProcess({ ...options, heartbeatSeconds: 2147484 }, {
  signalProcess: new EventEmitter(), laneCommand: async () => { throw new Error('must not claim'); },
}), /heartbeat/);
const real = await executeAndroidHeavyChild([process.execPath, '-e', 'process.exit(7)']);
assert.equal(real.exitCode, 7);
assert.equal(real.error, '');
console.log('android heavy boundary selftest: PASS');
