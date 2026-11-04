#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  OUTCOME_STATUSES,
  classifyOutcome,
  createOutcome,
  outcomeExitCode,
  validOutcomeStatus,
} from './devrules-lib/outcome-status.mjs';

assert.deepEqual(OUTCOME_STATUSES, ['pass', 'degraded', 'blocked', 'fail', 'unknown']);
assert.deepEqual(
  OUTCOME_STATUSES.map((status) => [status, outcomeExitCode(status)]),
  [
    ['pass', 0],
    ['degraded', 0],
    ['blocked', 75],
    ['fail', 1],
    ['unknown', 2],
  ],
);
assert.equal(validOutcomeStatus('active'), false);
assert.throws(() => createOutcome('active'), /unsupported outcome status/);
assert.throws(() => createOutcome('pass', { evidence: [{}] }), /stable string references/);
assert.deepEqual(
  createOutcome('degraded', { reason: 'capability missing', evidence: ['receipt:a', 'receipt:a'] }),
  { status: 'degraded', reason: 'capability missing', evidence: ['receipt:a'] },
);
assert.equal(classifyOutcome().status, 'pass');
assert.equal(classifyOutcome({ degraded: true }).status, 'degraded');
assert.equal(classifyOutcome({ unknown: true, degraded: true }).status, 'unknown');
assert.equal(classifyOutcome({ blocked: true, unknown: true }).status, 'blocked');
assert.equal(classifyOutcome({ failed: true, blocked: true }).status, 'fail');

console.log('outcome status selftest: PASS');
