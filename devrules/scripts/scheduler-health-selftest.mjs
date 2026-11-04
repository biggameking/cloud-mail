#!/usr/bin/env node
import assert from 'node:assert/strict';

import { aggregateSchedulerHealth } from './devrules-lib/scheduler-health.mjs';

const now = Date.parse('2026-08-16T06:00:00.000Z');
const configuration = { healthy: true, installed: true, registered: true, current: true };
assert.equal(aggregateSchedulerHealth({
  configuration,
  lastRun: { status: 'pass', observedAt: '2026-08-16T05:59:00.000Z' },
  now,
}).status, 'pass');
const failed = aggregateSchedulerHealth({
  configuration,
  lastRun: { status: 'fail', observedAt: '2026-08-16T05:59:00.000Z' },
  now,
});
assert.equal(failed.status, 'degraded');
assert.equal(failed.configuration.healthy, true);
assert.equal(failed.operation.status, 'fail');
assert.equal(aggregateSchedulerHealth({ configuration, now }).status, 'degraded');
assert.equal(aggregateSchedulerHealth({ configuration: { healthy: false }, now }).status, 'fail');

console.log('scheduler health selftest: PASS');
