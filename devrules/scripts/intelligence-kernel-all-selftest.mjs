#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tests = [
  'scripts/intelligence-kernel-outcome-intake-selftest.mjs',
  'scripts/intelligence-kernel-outcome-verification-selftest.mjs',
  'scripts/intelligence-kernel-outcome-credential-selftest.mjs',
  'scripts/intelligence-kernel-outcome-learning-selftest.mjs',
  'scripts/intelligence-kernel-contract-selftest.mjs',
  'scripts/intelligence-kernel-capability-registry-selftest.mjs',
  'scripts/intelligence-kernel-module-selftest.mjs',
  'scripts/intelligence-kernel-assessment-selftest.mjs',
  'scripts/intelligence-kernel-decision-semantics-selftest.mjs',
  'scripts/intelligence-kernel-activation-selftest.mjs',
  'scripts/intelligence-kernel-specialist-routing-selftest.mjs',
  'scripts/intelligence-kernel-growth-inventory-selftest.mjs',
  'scripts/intelligence-kernel-growth-selftest.mjs',
  'scripts/intelligence-kernel-growth-intake-selftest.mjs',
  'scripts/intelligence-kernel-growth-binding-selftest.mjs',
  'scripts/intelligence-kernel-activation-intake-selftest.mjs',
  'scripts/intelligence-kernel-cli-selftest.mjs',
  'scripts/intelligence-kernel-cli-registry-selftest.mjs',
  'scripts/intelligence-kernel-foundation-hardening-selftest.mjs',
  'scripts/intelligence-kernel-intake-selftest.mjs',
];
for (const test of tests) {
  const run = spawnSync(process.execPath, [test], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  assert.equal(run.status, 0, `${test}\nSTDOUT:\n${run.stdout}\nSTDERR:\n${run.stderr}`);
  assert.match(run.stdout, /PASS/);
}
process.stdout.write(`intelligence-kernel all selftest: PASS (${tests.length} suites)\n`);
