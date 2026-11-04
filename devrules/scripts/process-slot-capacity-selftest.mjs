#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  createProcessSlotInspector,
  evaluateProcessSlotCapacity,
  inspectProcessSlotCapacity,
} from './devrules-lib/process-slot-capacity.mjs';

const healthy = evaluateProcessSlotCapacity({
  totalProcessCount: 600,
  userProcessCount: 350,
  globalLimit: 2000,
  userLimit: 1333,
  processSlotReserve: 128,
  processSlotWarnPercent: 15,
});
assert.equal(healthy.startAllowed, true);
assert.equal(healthy.userReserve, 200);

const lowHeadroom = evaluateProcessSlotCapacity({
  totalProcessCount: 1500,
  userProcessCount: 1200,
  globalLimit: 2000,
  userLimit: 1333,
  processSlotReserve: 128,
  processSlotWarnPercent: 15,
});
assert.equal(lowHeadroom.startAllowed, false);
assert.equal(lowHeadroom.reason, 'user-process-slot-reserve-reached');

const calls = [];
const inspector = createProcessSlotInspector({
  platform: 'darwin',
  uid: 501,
  processSlotReserve: 128,
  processSlotWarnPercent: 15,
  runCapture: async (command) => {
    calls.push(command);
    if (command === '/usr/sbin/sysctl') return { ok: true, stdout: '2000\n1333\n', stderr: '' };
    if (command === '/bin/launchctl') return { ok: true, stdout: 'maxproc 1200 2000\n', stderr: '' };
    return { ok: true, stdout: '0 1\n501 11\n501 12\n', stderr: '' };
  },
});
const first = await inspector();
const second = await inspector();
assert.equal(first.userLimit, 1200);
assert.equal(first.userProcessCount, 2);
assert.equal(second.startAllowed, true);
assert.equal(calls.filter((command) => command === '/usr/sbin/sysctl').length, 1, 'stable limits should be cached');
assert.equal(calls.filter((command) => command === '/bin/ps').length, 2, 'live process inventory must be refreshed');

const unavailable = await inspectProcessSlotCapacity({
  platform: 'darwin',
  uid: 501,
  limits: {
    globalLimit: 2000,
    configuredUserLimit: 1333,
    userLimit: 1333,
    launchctlSoftUserLimit: 1333,
  },
  runCapture: async () => ({ ok: false, stdout: '', stderr: '', code: 'EAGAIN' }),
});
assert.equal(unavailable.available, false);
assert.equal(unavailable.startAllowed, false);
assert.equal(unavailable.reason, 'process-inventory-unavailable');
assert.equal(unavailable.errorCode, 'EAGAIN');

const unsupported = await inspectProcessSlotCapacity({ platform: 'linux' });
assert.equal(unsupported.supported, false);
assert.equal(unsupported.startAllowed, true);

console.log('process slot capacity selftest: PASS');
