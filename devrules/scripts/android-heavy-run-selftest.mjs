#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  ANDROID_HEAVY_QUEUED_EXIT,
  runAndroidHeavyProcess,
} from './devrules-lib/android-heavy-runner.mjs';

const root = path.resolve(import.meta.dirname, '..');

function options(extra = {}) {
  return {
    operation: 'build',
    projectRoot: root,
    projectId: 'fixture-android',
    taskId: 'task-1',
    attemptKey: 'attempt-1',
    runCommand: ['gradlew.bat', 'assembleDebug', '--secret-do-not-report'],
    heartbeatIntervalMs: 5,
    ...extra,
  };
}

function laneRecorder({ queued = false } = {}) {
  const calls = [];
  return {
    calls,
    run: async ({ command }) => {
      calls.push(command);
      if (command === 'lane-claim' && queued) return {
        command,
        status: 'waiting',
        applied: true,
        startAllowed: false,
        state: 'queued-resource',
        reason: 'resource is queued',
      };
      return { command, status: 'pass', applied: true, startAllowed: command !== 'lane-release', state: command === 'lane-release' ? 'terminal' : 'active' };
    },
  };
}

function validProfile() {
  return {
    schemaVersion: 1,
    projectId: 'fixture-android',
    configurationStatus: 'managed',
    emulator: {
      steadyState: 'one-persistent-project-avd',
      selector: {
        avdName: 'fixture-avd',
        deviceId: 'pixel_6',
        systemImage: 'system-images;android-35;google_apis;arm64-v8a',
        abi: 'arm64-v8a',
      },
      targeting: {
        serialResolution: 'adb-serial-to-avd-name-readback',
        adbScope: 'exact-serial-only',
        connectedTestScope: 'one-proven-device-only',
      },
      manualAcceptance: { applicationId: 'com.fixture.manual', variant: 'debug', preserveAppData: true },
      automation: {
        applicationId: 'com.fixture.automation',
        mutationScope: 'app-data-and-project-packages-only',
        parallelUiWorkers: 1,
        testPackageIds: ['com.fixture.automation.test'],
      },
      authenticationState: {
        appTestSession: {
          manualApp: 'preserve-on-persistent-avd',
          automationApp: 'project-auth-bootstrap-or-bounded-ui-login',
          credentialMaterial: 'secure-reference-only',
          sessionPropagation: 'never-copy-tokens-or-account-storage',
        },
        googleAccount: {
          mode: 'not-applicable',
          role: 'dedicated-test-account',
          persistence: 'exact-avd',
          credentialMaterial: 'not-in-profile',
          sessionPropagation: 'never-export-or-clone',
          userPresence: 'first-sign-in-consent-2fa-and-recovery',
        },
      },
      packageAllowlist: [
        { packageId: 'com.fixture.manual', role: 'manual-app' },
        { packageId: 'com.fixture.automation', role: 'automation-app' },
        { packageId: 'com.fixture.automation.test', role: 'test-package' },
      ],
      disposableDeviceRequiredFor: ['clean-device-state', 'destructive-device-state', 'identity-sensitive', 'parallel-ui-worker'],
    },
  };
}

async function testQueuedNoStart() {
  const lane = laneRecorder({ queued: true });
  let executed = false;
  const result = await runAndroidHeavyProcess(options({ waitForResources: false }), {
    laneCommand: lane.run,
    execute: async () => { executed = true; return { exitCode: 0, signal: '', error: '' }; },
  });
  assert.equal(result.status, 'queued');
  assert.equal(result.exitCode, ANDROID_HEAVY_QUEUED_EXIT);
  assert.equal(result.started, false);
  assert.equal(executed, false);
  assert.deepEqual(lane.calls, ['lane-claim']);
}

async function testDeviceWorkRequiresExactProfileAndSerial() {
  for (const operation of ['install', 'ui-test']) {
    let laneClaimed = false;
    let executed = false;
    await assert.rejects(
      runAndroidHeavyProcess(options({ operation }), {
        laneCommand: async () => { laneClaimed = true; return {}; },
        execute: async () => { executed = true; return { exitCode: 0 }; },
      }),
      new RegExp(`${operation} requires --profile and --serial`),
    );
    assert.equal(laneClaimed, false);
    assert.equal(executed, false);
  }
}

async function testFinalizersForSuccessAndFailure() {
  for (const [exitCode, expectedStatus] of [[0, 'pass'], [7, 'fail']]) {
    const lane = laneRecorder();
    const result = await runAndroidHeavyProcess(options(), {
      laneCommand: lane.run,
      execute: async (_command, executionOptions) => {
        await executionOptions.onSpawn({ pid: 4242 });
        return { exitCode, signal: '', error: '' };
      },
    });
    assert.equal(result.status, expectedStatus);
    assert.equal(result.exitCode, exitCode);
    assert.deepEqual(lane.calls, ['lane-claim', 'lane-bind', 'lane-release']);
    assert.equal(result.laneRelease.status, 'pass');
  }
}

async function testProfileMismatchDoesNotStart() {
  const lane = laneRecorder();
  let executed = false;
  let leaseCommands = [];
  const result = await runAndroidHeavyProcess(options({ profile: validProfile(), serial: 'emulator-5554' }), {
    laneCommand: lane.run,
    resolveAvdForSerial: async () => ({ status: 'pass', serial: 'emulator-5554', avdName: 'foreign-avd' }),
    mutateAndroidEmulatorLeaseRegistry: async ({ command }) => { leaseCommands.push(command); return { status: 'pass', applied: true, command }; },
    execute: async () => { executed = true; return { exitCode: 0, signal: '', error: '' }; },
  });
  assert.equal(result.status, 'blocked');
  assert.equal(result.started, false);
  assert.equal(executed, false);
  assert.deepEqual(leaseCommands, []);
  assert.deepEqual(lane.calls, ['lane-claim', 'lane-release']);
}

async function testHeartbeatsAndLeaseFinalizer() {
  const lane = laneRecorder();
  const leaseCommands = [];
  const result = await runAndroidHeavyProcess(options({ profile: validProfile(), serial: 'emulator-5554' }), {
    laneCommand: lane.run,
    resolveAvdForSerial: async () => ({ status: 'pass', serial: 'emulator-5554', avdName: 'fixture-avd' }),
    inspectHostBootSession: async () => ({ available: true, bootId: 'fixture-boot' }),
    mutateAndroidEmulatorLeaseRegistry: async ({ command }) => {
      leaseCommands.push(command);
      return { status: 'pass', applied: true, command, lease: { projectId: 'fixture-android', taskId: 'task-1', avdName: 'fixture-avd', serial: 'emulator-5554' } };
    },
    execute: async (_command, executionOptions) => {
      await executionOptions.onSpawn({ pid: 4243 });
      await new Promise((resolve) => setTimeout(resolve, 18));
      return { exitCode: 0, signal: '', error: '' };
    },
  });
  assert.equal(result.status, 'pass');
  assert.ok(result.heartbeatCount >= 1);
  assert.ok(lane.calls.includes('lane-heartbeat'));
  assert.ok(lane.calls.includes('lane-bind'));
  assert.ok(leaseCommands.includes('lease-heartbeat'));
  assert.deepEqual(leaseCommands.at(-1), 'lease-release');
}

async function main() {
  await testQueuedNoStart();
  await testDeviceWorkRequiresExactProfileAndSerial();
  await testFinalizersForSuccessAndFailure();
  await testProfileMismatchDoesNotStart();
  await testHeartbeatsAndLeaseFinalizer();
  process.stdout.write('Android heavy runner selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`Android heavy runner selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});

let claims = 0, waits = 0, resumed = false;
const resumedResult = await runAndroidHeavyProcess(options(), {
  laneCommand: async ({ command }) => {
    if (command === 'lane-claim' && ++claims === 1) return { command, status: 'queued', state: 'queued-resource', applied: true, startAllowed: false };
    return { command, status: 'pass', applied: true, startAllowed: command === 'lane-claim', state: command === 'lane-release' ? 'terminal' : 'active' };
  },
  waitForChange: async () => { waits++; },
  execute: async () => { resumed = true; return { exitCode: 0, signal: '', error: '' }; },
});
assert.equal(resumedResult.exitCode, 0);
assert.equal(resumed, true); assert.equal(waits, 1); assert.equal(claims, 2);
console.log('PASS Android queued attempt stays alive and resumes without another task or Node CLI');
