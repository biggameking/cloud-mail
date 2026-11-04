#!/usr/bin/env node
import assert from 'node:assert/strict';

import { devrulesAdapterCommandTimeoutMs } from './devrules-lib/finalization/executor.mjs';

assert.equal(
  devrulesAdapterCommandTimeoutMs(['template', 'release-audit', '--source-root', '/tmp/example']),
  10 * 60_000,
);
assert.ok(
  devrulesAdapterCommandTimeoutMs(['template', 'release-audit', '--source-root', '/tmp/example', '--pre-publication']) > 10 * 60_000,
  'pre-publication must allow the affected full suite to finish without cancelling healthy checks at the ordinary readback deadline',
);
assert.ok(
  devrulesAdapterCommandTimeoutMs(['template', 'auto-update', 'run', '--apply']) > 60 * 60_000,
  'project convergence must outlive its own 60-minute round budget',
);

console.log('finalization adapter timeout selftest: PASS');
