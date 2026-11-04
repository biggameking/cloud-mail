#!/usr/bin/env node
import assert from 'node:assert/strict';

// Covers rules/decision-threshold-governance.md (enforcement: hard):
// an observation timeout must not be upgraded into immediate rollback authority,
// matching the "Retry / sample budget" and "Poll / wait / yield window" rows.
import { activationRefreshDisposition } from './devrules-lib/template-auto-update-core.mjs';

assert.equal(
  activationRefreshDisposition(new Error('deterministic refresh failure')),
  'rollback',
  'a deterministic activation failure keeps the verified rollback path',
);

const observationTimeout = new Error('refresh observation deadline');
observationTimeout.observationTimeout = true;
assert.equal(
  activationRefreshDisposition(observationTimeout),
  'reobserve',
  'an observation timeout must not be upgraded into immediate rollback authority',
);

process.stdout.write('template-auto-update threshold selftest: PASS\n');
