#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'xcode-verification-plan.mjs');
const workflow = fs.readFileSync(path.join(path.dirname(script), '..', 'workflows', 'ios-xcode-verification.md'), 'utf8');
assert.match(workflow, /Compatibility And Launch-Crash Branch/);
assert.match(workflow, /awaiting-external-change/);
assert.match(workflow, /## Resource conflict diagnosis/);
assert.match(workflow, /devrules idle artifact-status/);
assert.match(workflow, /devrules idle lane-status --lane ios-heavy/);
assert.match(workflow, /devrules idle lease-status/);
assert.match(workflow, /14-day artifact-retirement floor/);
assert.match(workflow, /--retry-reason/);
assert.match(workflow, /bounded diagnosed-retry limit/);
const base = [script, '--project', 'App.xcodeproj', '--scheme', 'App', '--udid', 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'];
const taskIdentity = ['--project-id', 'app', '--task-id', 'task-1', '--attempt-key', 'feature:source-a'];
const focused = JSON.parse(execFileSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--json',
], { encoding: 'utf8' }));

assert.equal(focused.build.length, 1);
assert.match(focused.build[0], /build-for-testing/);
assert.equal(focused.test.length, 1);
assert.match(focused.test[0], /test-without-building/);
assert.match(focused.test[0], /-only-testing:AppTests\/FeatureTests/);
assert.doesNotMatch(focused.test[0], /\bxcodebuild test\b/);
assert.equal(path.dirname(path.dirname(path.dirname(focused.resultBundles.build))), path.join(path.resolve('.build'), 'devrules'));
assert.ok(focused.resultBundles.build.endsWith('.xcresult'));
assert.ok(focused.resultBundles.test.endsWith('.xcresult'));
assert.ok(focused.resultBundles.uiTest.endsWith('.xcresult'));
assert.notEqual(focused.resultBundles.build, focused.resultBundles.test);
assert.notEqual(focused.resultBundles.test, focused.resultBundles.uiTest);
assert.ok(focused.executionLane.build.includes(focused.resultBundles.build));
assert.ok(focused.executionLane.test.includes(focused.resultBundles.test));
assert.ok(focused.executionLane.uiTest.includes(focused.resultBundles.uiTest));
assert.match(focused.notes.join(' '), /each keyed build, test, and UI-test attempt writes a distinct \.xcresult/i);
assert.match(focused.derivedDataPath, /[\\/]\.build[\\/]devrules[\\/]xcode-derived-data$/);
assert.equal(focused.artifactLifecycle.mode, 'process-bound-artifact-run');
assert.equal(focused.artifactLifecycle.owner, 'nested-inside-heavy-run-after-admission');
assert.equal('claim' in focused.artifactLifecycle, false);
assert.equal('heartbeat' in focused.artifactLifecycle, false);
assert.equal('release' in focused.artifactLifecycle, false);
assert.equal(focused.executionLane.mode, 'process-bound-heavy-run');
assert.match(focused.executionLane.build, /heavy-run/);
assert.match(focused.executionLane.build, /--lane ios-heavy/);
assert.match(focused.executionLane.build, /--attempt-key feature:source-a:build/);
assert.match(focused.executionLane.build, /--retry-scope task-1/);
assert.doesNotMatch(focused.executionLane.build, /--retry-reason/);
assert.match(focused.executionLane.build, /--workload-kind xcode-build/);
assert.match(focused.executionLane.test, /--workload-kind xcode-test/);
assert.match(focused.executionLane.build, /--project-root/);
assert.match(focused.executionLane.build, /artifact-run/);
assert.match(focused.executionLane.build, /--artifact-lifecycle reusable-cache/);
assert.match(focused.executionLane.build, /--artifact-path .*xcode-derived-data/);
assert.ok(focused.executionLane.build.indexOf('heavy-run') < focused.executionLane.build.indexOf('artifact-run'));
assert.ok(focused.executionLane.build.indexOf('artifact-run') < focused.executionLane.build.indexOf('xcodebuild'));
assert.match(focused.notes.join(' '), /live artifact-run PID owns the reusable-cache lease/i);
assert.match(focused.notes.join(' '), /Do not run artifact-claim.*as separate calls/i);
assert.equal(focused.destination, 'simulator');
assert.match(focused.test[0], /platform=iOS Simulator/);
assert.equal(focused.installationPolicy.mode, 'single-canonical-app-replace');
assert.match(focused.installationPolicy.dryRun, /ios-app-install\.mjs/);
assert.match(focused.installationPolicy.dryRun, /--destination simulator/);
assert.match(focused.installationPolicy.dryRun, /--udid AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE/);
assert.match(focused.installationPolicy.dryRun, /--dry-run/);
assert.match(focused.installationPolicy.apply, /--apply/);
assert.match(focused.installationPolicy.notes.join(' '), /DEVELOPER_DIR/);
assert.match(focused.installationPolicy.notes.join(' '), /fresh readback proves the producer\/runtime state changed/i);

const retryReason = 'Fresh process and cache-owner readback found no Xcode writer; rebuild the owning Core scheme to refresh the stale module before retrying.';
const diagnosed = JSON.parse(execFileSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--retry-reason', retryReason,
  '--json',
], { encoding: 'utf8' }));
for (const command of [diagnosed.executionLane.build, diagnosed.executionLane.test, diagnosed.executionLane.uiTest]) {
  assert.match(command, /--retry-reason/);
  assert.ok(command.includes(retryReason));
}

const contextDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'xcode-verification-plan-'));
try {
  const contextPath = path.join(contextDirectory, 'verification-context.json');
  fs.writeFileSync(contextPath, JSON.stringify({
    maturity: 'core-demo',
    evidence: 'ui',
    runtime: 'ios',
    criterionRef: 'acceptance:core-ui',
  }));
  const criterionBound = JSON.parse(execFileSync(process.execPath, [
    ...base,
    '--destination', 'simulator',
    '--verification-context', contextPath,
    '--tier', 'focused',
    '--only-testing', 'AppTests/FeatureTests',
    ...taskIdentity,
    '--json',
  ], { encoding: 'utf8' }));
  for (const command of [
    criterionBound.executionLane.build,
    criterionBound.executionLane.test,
    criterionBound.executionLane.uiTest,
  ]) {
    assert.match(command, /--retry-scope acceptance:core-ui/);
    assert.doesNotMatch(command, /--retry-scope task-1/);
  }
} finally {
  fs.rmSync(contextDirectory, { recursive: true, force: true });
}

const managed = JSON.parse(execFileSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--required-bytes', '1000',
  '--reserve-bytes', '500',
  '--json',
], { encoding: 'utf8' }));
assert.match(managed.artifactLifecycle.preflight, /artifact-preflight/);
assert.match(managed.artifactLifecycle.prepare, /mkdir -p/);
assert.ok(managed.artifactLifecycle.prepare.includes(path.join(path.resolve('.build'), 'devrules', 'evidence')));
for (const command of [managed.executionLane.build, managed.executionLane.test, managed.executionLane.uiTest]) {
  assert.match(command, /--artifact-id xcode-derived-data/);
  assert.match(command, /--artifact-lifecycle reusable-cache/);
  assert.match(command, /--required-bytes 1000/);
  assert.match(command, /--reserve-bytes 500/);
  assert.ok(command.indexOf('heavy-run') < command.indexOf('artifact-run'));
}
assert.match(managed.notes.join(' '), /artifact-run finalizer/);

const isolatedCacheId = 'w405-xcode-derived-data';
const isolatedCachePath = path.join(
  path.resolve('.build', 'devrules', 'xcode-derived-data'),
  isolatedCacheId,
);
const isolated = JSON.parse(execFileSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--artifact-id', isolatedCacheId,
  '--derived-data', isolatedCachePath,
  '--json',
], { encoding: 'utf8' }));
assert.equal(isolated.cacheArtifactId, isolatedCacheId);
assert.equal(isolated.derivedDataPath, isolatedCachePath);
assert.match(isolated.executionLane.build, new RegExp(`--artifact-id ${isolatedCacheId}`));

const mismatchedCachePath = spawnSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--artifact-id', isolatedCacheId,
  '--derived-data', path.join(path.resolve('.build', 'devrules', 'xcode-derived-data'), 'other-cache'),
], { encoding: 'utf8' });
assert.notEqual(mismatchedCachePath.status, 0);
assert.match(mismatchedCachePath.stderr, /nonstandard/);

const physical = JSON.parse(execFileSync(process.execPath, [
  ...base,
  '--destination', 'physical',
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--json',
], { encoding: 'utf8' }));
assert.equal(physical.destination, 'physical');
assert.match(physical.preflight[0], /ios-physical-device-profile\.mjs/);
assert.match(physical.preflight[0], /--udid/);
assert.match(physical.preflight[1], /devicectl device info details/);
assert.match(physical.preflight[1], /--json-output/);
assert.match(physical.build[0], /-- caffeinate -i -- xcodebuild/);
assert.match(physical.test[0], /platform=iOS,id=/);
assert.doesNotMatch(physical.test[0], /iOS Simulator/);
assert.match(physical.notes.join(' '), /do not use iPhone Mirroring/i);
assert.match(physical.notes.join(' '), /Finder sidebar row count is not device-count or mount evidence/i);
assert.match(physical.notes.join(' '), /Do not automate Finder eject/i);
assert.match(physical.notes.join(' '), /device unpairing/i);
assert.match(physical.notes.join(' '), /physical-device audit/i);
assert.equal(physical.installationPolicy.mode, 'single-canonical-app-replace');
assert.match(physical.installationPolicy.dryRun, /--destination physical/);
assert.match(physical.installationPolicy.dryRun, /ios-app-install\.mjs/);
assert.match(physical.installationPolicy.profile, /ios-physical-device-profile\.json/);

for (const destination of ['simulator', 'physical']) {
  const rendered = execFileSync(process.execPath, [
    ...base,
    '--destination', destination,
    '--tier', 'focused',
    '--only-testing', 'AppTests/FeatureTests',
    ...taskIdentity,
  ], { encoding: 'utf8' });
  assert.match(rendered, /Execution lane: process-bound-heavy-run/);
  assert.match(rendered, /Build once: .*heavy-run.*build-for-testing/);
  assert.match(rendered, /Test with build reuse: .*heavy-run.*test-without-building/);
  assert.match(rendered, /UI test with build reuse: .*--workload-kind xcode-ui-test/);
  assert.doesNotMatch(rendered, /undefined/);
}

const missingFilter = spawnSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  ...taskIdentity,
], { encoding: 'utf8' });
assert.notEqual(missingFilter.status, 0);
assert.match(missingFilter.stderr, /requires at least one --only-testing/);

const missingIdentity = spawnSync(process.execPath, [
  ...base,
  '--tier', 'broad',
], { encoding: 'utf8' });
assert.notEqual(missingIdentity.status, 0);
assert.match(missingIdentity.stderr, /require --project-id, --task-id, and --attempt-key/);

const multilineRetryReason = spawnSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--retry-reason', 'first line\nsecond line',
], { encoding: 'utf8' });
assert.notEqual(multilineRetryReason.status, 0);
assert.match(multilineRetryReason.stderr, /one-line diagnosis/);

const oversizedRetryReason = spawnSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--retry-reason', 'x'.repeat(501),
], { encoding: 'utf8' });
assert.notEqual(oversizedRetryReason.status, 0);
assert.match(oversizedRetryReason.stderr, /at most 500 characters/);

const nonstandardPath = spawnSync(process.execPath, [
  ...base,
  '--tier', 'focused',
  '--only-testing', 'AppTests/FeatureTests',
  ...taskIdentity,
  '--derived-data', '/tmp/app-derived',
], { encoding: 'utf8' });
assert.notEqual(nonstandardPath.status, 0);
assert.match(nonstandardPath.stderr, /nonstandard/);

console.log('xcode verification plan selftest: PASS');
