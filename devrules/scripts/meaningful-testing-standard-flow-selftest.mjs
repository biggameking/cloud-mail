#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';
import { runSelftests } from './devrules-lib/selftest-runner.mjs';
import { validateDeliveryManifestFile } from './self-iteration-delivery.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(
  root,
  'delivery',
  'changes',
  '2026-09-04-meaningful-testing-compatibility',
  'manifest.json',
);

const testingCommand = cliCommandMetadata('testing');
assert.equal(testingCommand?.mode, 'direct-testing');
assert.equal(testingCommand?.exportName, 'runTestingCli');
assert.equal(testingCommand?.mutability, 'read-only');
assert.equal(testingCommand?.outputSchema, 'devrules-test-evidence-audit-v1');

const selection = await runSelftests({
  root,
  list: true,
  changedFiles: [
    'rules/meaningful-testing.md',
    'scripts/devrules-lib/testing-command.mjs',
    'scripts/devrules-lib/cli-command-registry.mjs',
  ],
});
assert.equal(selection.status, 'pass');
assert.equal(selection.catalog.status, 'pass');
assert.equal(selection.affected?.reason, 'dependency-closure');
const selected = new Set(selection.tests.map((test) => test.file));
for (const expected of [
  'scripts/meaningful-testing-standard-flow-selftest.mjs',
  'scripts/testing-command-selftest.mjs',
  'scripts/cli-command-registry-selftest.mjs',
]) {
  assert.equal(selected.has(expected), true, `${expected} must be selected by the standard affected-test runner`);
}

const packet = validateDeliveryManifestFile(manifestPath);
assert.equal(packet.ok, true, JSON.stringify(packet.errors));
assert.equal(packet.summary.schemaVersion, 2);
assert.equal(packet.summary.changeId, '2026-09-04-meaningful-testing-compatibility');
assert.equal(packet.summary.status, 'locally-accepted');
assert.equal(packet.summary.blockingDeferred, 0);

console.log('meaningful testing standard flow selftest: PASS');
