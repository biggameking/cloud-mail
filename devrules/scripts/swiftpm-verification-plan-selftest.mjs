#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve('/tmp/ExamplePackage');
const escapedRoot = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'swiftpm-verification-plan.mjs');
const plan = JSON.parse(execFileSync(process.execPath, [script,
  '--project-root', root, '--task-id', 'task-a', '--filter', 'CoreTests', '--filter', 'UITests', '--json',
], { encoding: 'utf8' }));

assert.equal(plan.projectId, 'examplepackage');
assert.equal(plan.cachePath, path.join(root, '.build'));
assert.match(plan.artifactLifecycle.claim, /--artifact-id swiftpm/);
assert.match(plan.artifactLifecycle.claim, new RegExp(`--project-root ['"]?${escapedRoot}`));
assert.match(plan.buildOnce, /swift build --build-tests/);
assert.equal(plan.testsWithoutBuilding.length, 2);
assert(plan.testsWithoutBuilding.every((item) => /swift test --skip-build/.test(item)));
const escapedCache = path.join(root, '.build').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
assert(plan.testsWithoutBuilding.every((item) => new RegExp(`--scratch-path ['"]?${escapedCache}`).test(item)));
console.log('SwiftPM verification plan selftest: PASS');
