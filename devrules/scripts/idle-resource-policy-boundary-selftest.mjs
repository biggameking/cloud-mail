#!/usr/bin/env node
import assert from 'node:assert/strict';
import { DEFAULT_IDLE_RESOURCE_POLICY, resolveIdleResourcePolicy } from './devrules-lib/idle-resource-policy.mjs';
import { parseIdleResourceArgs } from './devrules-lib/idle-resource-options.mjs';
import { MAX_SAMPLING_INTERVAL_MS, validateSamplingIntervalMs } from './devrules-lib/sampling-interval.mjs';
import { collectMemoryPressure } from './devrules-lib/simulator-runtime.mjs';
import { inspectWindowsResourcePressure } from './devrules-lib/windows-resource-pressure.mjs';

const max = MAX_SAMPLING_INTERVAL_MS;
for (const value of [2 ** 31, Infinity, NaN, -1, '30000']) {
  assert.throws(() => validateSamplingIntervalMs(value), /sampleIntervalMs/);
  assert.throws(() => resolveIdleResourcePolicy({ idleResourceMaintenance: { memoryPressureSampleIntervalMs: value } }), /memoryPressureSampleIntervalMs/);
  assert.throws(() => resolveIdleResourcePolicy({}, { memoryPressureSampleIntervalMs: value }), /memoryPressureSampleIntervalMs/);
  let captures = 0;
  let waits = 0;
  for (const collect of [collectMemoryPressure, inspectWindowsResourcePressure]) {
    await assert.rejects(collect({ platform: 'darwin', sampleIntervalMs: value,
      runCapture: async () => { captures += 1; return { ok: false }; },
      wait: async () => { waits += 1; },
    }), /sampleIntervalMs/);
  }
  assert.equal(captures, 0, 'reject an invalid clock before observing resources');
  assert.equal(waits, 0, 'reject an invalid clock before scheduling a wait');
}
for (const apply of [false, true]) {
  for (const value of ['2147483648', 'Infinity', '-1']) {
    assert.throws(() => parseIdleResourceArgs(['pressure', ...(apply ? ['--apply'] : []),
      '--pressure-sample-interval-ms', value]), /pressure-sample-interval-ms/);
  }
  assert.equal(parseIdleResourceArgs(['pressure', ...(apply ? ['--apply'] : []),
    '--pressure-sample-interval-ms', String(max)]).memoryPressureSampleIntervalMs, max);
}
assert.equal(parseIdleResourceArgs(['pressure', '--pressure-sample-interval-ms', '0']).memoryPressureSampleIntervalMs, 0);
assert.throws(() => parseIdleResourceArgs(['pressure', '--apply', '--pressure-sample-interval-ms', '0']), />= 30000/);
assert.equal(parseIdleResourceArgs([]).memoryPressureSampleIntervalMs, 30_000);
assert.equal(resolveIdleResourcePolicy({}).memoryPressureSampleIntervalMs, 30_000);
assert.equal(resolveIdleResourcePolicy({}, { memoryPressureSampleIntervalMs: max }).memoryPressureSampleIntervalMs, max);

for (const interval of [0, 30_000, max]) {
  const waits = [];
  const report = await collectMemoryPressure({ platform: 'darwin', sampleCount: 5, sampleIntervalMs: interval,
    runCapture: async command => ({ ok: true, stdout: command.includes('memory_pressure')
      ? 'System-wide memory free percentage: 5%' : 'total = 1024.00M used = 0.00M free = 1024.00M' }),
    wait: async delay => { waits.push(delay); },
  });
  assert.equal(report.collectedSamples, 5);
  assert.equal(report.sustained, true);
  assert.deepEqual(waits, interval === 0 ? [] : [interval, interval, interval, interval]);
  const windowsWaits = [];
  await inspectWindowsResourcePressure({ platform: 'win32', sampleCount: 2, sampleIntervalMs: interval,
    runCapture: async () => ({ ok: false }), wait: async delay => { windowsWaits.push(delay); } });
  assert.deepEqual(windowsWaits, interval === 0 ? [] : [interval]);
}

const booleans = Object.keys(DEFAULT_IDLE_RESOURCE_POLICY).filter(key => typeof DEFAULT_IDLE_RESOURCE_POLICY[key] === 'boolean');
for (const key of booleans) {
  for (const invalid of ['false', 'true', 0, 1, null, {}, []]) {
    assert.throws(() => resolveIdleResourcePolicy({}, { [key]: invalid }), /must be boolean/);
  }
  for (const value of [false, true]) assert.equal(resolveIdleResourcePolicy({}, { [key]: value })[key], value);
  assert.throws(() => resolveIdleResourcePolicy({ idleResourceMaintenance: { [key]: 'false' } }, { [key]: true }), /must be boolean/);
}
const filtered = resolveIdleResourcePolicy({}, { unknownKey: 'ignored', cleanDerivedData: false });
assert.equal(Object.hasOwn(filtered, 'unknownKey'), false);
assert.equal(filtered.cleanDerivedData, false);
console.log('idle resource policy boundary selftest: PASS');
