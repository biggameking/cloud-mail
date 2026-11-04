#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  androidEmulatorProfileAllowsDisposable,
  validateAndroidEmulatorProfile,
} from './devrules-lib/android-emulator-profile.mjs';
import { discoverAndroidProjectIdentity, ensureProjectAndroidEmulator } from './devrules-lib/android-emulator-profile-provision.mjs';
import {
  planAndroidEmulatorLeaseMutation,
} from './devrules-lib/android-emulator-lease-registry.mjs';
import { auditAndroidEmulatorPackages } from './devrules-lib/android-emulator-runtime.mjs';
import { inspectAndroidAdbInventory } from './devrules-lib/android-emulator-runtime.mjs';

const root = path.resolve(import.meta.dirname, '..');
const template = JSON.parse(await fs.readFile(path.join(root, 'templates', 'quality', 'android-emulator-device-profile.template.json'), 'utf8'));

function validProfile() {
  const profile = structuredClone(template);
  profile.projectId = 'sample-app';
  profile.configurationStatus = 'managed';
  profile.emulator.selector = {
    avdName: 'sample-app-android-dev',
    deviceId: 'pixel_6',
    systemImage: 'system-images;android-35;google_apis;arm64-v8a',
    abi: 'arm64-v8a',
  };
  profile.emulator.manualAcceptance = { applicationId: 'com.acme.sample', variant: 'debug', preserveAppData: true };
  profile.emulator.automation = {
    applicationId: 'com.acme.sample.automation',
    mutationScope: 'app-data-and-project-packages-only',
    parallelUiWorkers: 1,
    testPackageIds: ['com.acme.sample.automation.test'],
  };
  profile.emulator.packageAllowlist = [
    { packageId: 'com.acme.sample', role: 'manual-app' },
    { packageId: 'com.acme.sample.automation', role: 'automation-app' },
    { packageId: 'com.acme.sample.automation.test', role: 'test-package' },
  ];
  return profile;
}

assert.equal(validateAndroidEmulatorProfile(validProfile()).valid, true);
assert.equal(validateAndroidEmulatorProfile(template).valid, false);
const sameIdentity = validProfile();
sameIdentity.emulator.automation.applicationId = sameIdentity.emulator.manualAcceptance.applicationId;
assert.match(validateAndroidEmulatorProfile(sameIdentity).issues.map((issue) => issue.message).join('\n'), /must differ/);
const missingDisposable = validProfile();
missingDisposable.emulator.disposableDeviceRequiredFor = ['clean-device-state'];
assert.match(validateAndroidEmulatorProfile(missingDisposable).issues.map((issue) => issue.message).join('\n'), /parallel-ui-worker/);
assert.equal(androidEmulatorProfileAllowsDisposable(validProfile(), {
  sourceAvdName: 'sample-app-android-dev', disposableAvdName: 'sample-app-worker-1', reason: 'parallel-ui-worker',
}).allowed, true);
assert.equal(androidEmulatorProfileAllowsDisposable(validProfile(), {
  sourceAvdName: 'sample-app-android-dev', disposableAvdName: 'sample-app-worker-1', reason: 'performance-workaround',
}).allowed, false);

const emptyRegistry = { schemaVersion: 1, updatedAt: '', leases: [] };
const now = new Date('2026-08-09T00:00:00.000Z');
const first = planAndroidEmulatorLeaseMutation(emptyRegistry, 'lease-claim', {
  projectId: 'sample-app', taskId: 'task-a', avdName: 'sample-app-android-dev', serial: 'emulator-5554', leaseKind: 'persistent',
}, now);
assert.equal(first.status, 'planned');
const secondPersistent = planAndroidEmulatorLeaseMutation(first.registry, 'lease-claim', {
  projectId: 'sample-app', taskId: 'task-b', avdName: 'sample-app-other', serial: 'emulator-5556', leaseKind: 'persistent',
}, now);
assert.equal(secondPersistent.status, 'blocked');
assert.match(secondPersistent.reason, /already owns persistent AVD/);
const borrowed = planAndroidEmulatorLeaseMutation(first.registry, 'lease-claim', {
  projectId: 'other-app', taskId: 'task-b', avdName: 'sample-app-android-dev', serial: 'emulator-5554', leaseKind: 'persistent',
}, now);
assert.equal(borrowed.status, 'blocked');
const released = planAndroidEmulatorLeaseMutation(first.registry, 'lease-release', {
  projectId: 'sample-app', taskId: 'task-a', avdName: 'sample-app-android-dev', serial: 'emulator-5554',
}, now);
assert.equal(released.status, 'planned');
assert.ok(released.lease.releasedAt);

const packagePass = await auditAndroidEmulatorPackages({
  profile: validProfile(), serial: 'emulator-5554',
  runCapture: async (args) => args.includes('name')
    ? { ok: true, stdout: 'sample-app-android-dev\nOK\n', stderr: '' }
    : { ok: true, stdout: 'package:com.acme.sample\npackage:com.acme.sample.automation\n', stderr: '' },
});
assert.equal(packagePass.status, 'pass');
const packageBlocked = await auditAndroidEmulatorPackages({
  profile: validProfile(), serial: 'emulator-5554',
  runCapture: async (args) => args.includes('name')
    ? { ok: true, stdout: 'sample-app-android-dev\nOK\n', stderr: '' }
    : { ok: true, stdout: 'package:com.acme.sample\npackage:com.foreign.app\n', stderr: '' },
});
assert.equal(packageBlocked.status, 'blocked');
assert.deepEqual(packageBlocked.foreignPackages, ['com.foreign.app']);

const adbInventory = await inspectAndroidAdbInventory({
  runCapture: async (args) => args[0] === 'devices'
    ? { ok: true, stdout: 'List of devices attached\nemulator-5554\tdevice\nphysical-1\toffline\n' }
    : { ok: true, stdout: 'sample-app-android-dev\nOK\n' },
});
assert.equal(adbInventory.available, true);
assert.deepEqual(adbInventory.devices, [
  { serial: 'emulator-5554', state: 'device', avdName: 'sample-app-android-dev' },
  { serial: 'physical-1', state: 'offline', avdName: '' },
]);

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-android-emulator-'));
try {
  const repo = path.join(temp, 'sample-app');
  const home = path.join(temp, 'home');
  const sdk = path.join(temp, 'sdk');
  const avdHome = path.join(temp, 'custom-avd-home');
  const nestedAndroidApp = path.join(repo, 'apps', 'sample_mobile', 'android', 'app');
  await fs.mkdir(nestedAndroidApp, { recursive: true });
  await fs.mkdir(path.join(sdk, 'emulator'), { recursive: true });
  await fs.mkdir(path.join(sdk, 'tools', 'bin'), { recursive: true });
  await fs.writeFile(path.join(sdk, 'emulator', 'emulator'), 'fixture');
  const commandSuffix = process.platform === 'win32' ? '.bat' : '';
  await fs.writeFile(path.join(sdk, 'tools', 'bin', `sdkmanager${commandSuffix}`), 'fixture');
  await fs.writeFile(path.join(sdk, 'tools', 'bin', `avdmanager${commandSuffix}`), 'fixture');
  await fs.writeFile(path.join(nestedAndroidApp, 'build.gradle.kts'), 'android { namespace = "com.acme.sample"; defaultConfig { applicationId = "com.acme.sample" } }\n');
  let created = false;
  let createCalls = 0;
  const invokedCommands = [];
  const avdName = 'sample-app-android-dev';
  const configPath = path.join(avdHome, `${avdName}.avd`, 'config.ini');
  const androidEnvironment = { ANDROID_SDK_ROOT: sdk, ANDROID_AVD_HOME: avdHome };
  const runCapture = async (command, args) => {
    invokedCommands.push(command);
    const name = path.basename(command).replace(/\.(?:bat|exe)$/i, '');
    if (name === 'emulator') return { ok: true, stdout: created ? `${avdName}\n` : '', stderr: '' };
    if (name === 'sdkmanager') return { ok: true, stdout: 'system-images;android-35;google_apis;arm64-v8a | 1 | installed\n', stderr: '' };
    if (name === 'avdmanager' && args[0] === 'list') return { ok: true, stdout: 'pixel_6\n', stderr: '' };
    if (name === 'avdmanager' && args[0] === 'create') {
      createCalls += 1;
      created = true;
      await fs.mkdir(path.dirname(configPath), { recursive: true });
      await fs.writeFile(configPath, 'image.sysdir.1=system-images/android-35/google_apis/arm64-v8a/\n');
      return { ok: true, stdout: 'Created AVD\n', stderr: '' };
    }
    if (name === 'avdmanager' && args[0] === 'delete') return { ok: true, stdout: '', stderr: '' };
    return { ok: false, stdout: '', stderr: `unexpected ${command} ${args.join(' ')}` };
  };
  const dryRun = await ensureProjectAndroidEmulator({ repoPath: repo, apply: false, runCapture, env: androidEnvironment, homeDir: home, arch: 'arm64' });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(dryRun.avd.avdName, avdName);
  assert.equal(dryRun.avd.avdHome, path.resolve(avdHome));
  assert.deepEqual(dryRun.identity.evidenceFiles, [path.join('apps', 'sample_mobile', 'android', 'app', 'build.gradle.kts')]);
  assert(invokedCommands.includes(path.join(sdk, 'tools', 'bin', `sdkmanager${commandSuffix}`)));
  assert(invokedCommands.includes(path.join(sdk, 'tools', 'bin', `avdmanager${commandSuffix}`)));
  const applied = await ensureProjectAndroidEmulator({ repoPath: repo, apply: true, runCapture, env: androidEnvironment, homeDir: home, arch: 'arm64' });
  assert.equal(applied.status, 'pass');
  assert.equal(createCalls, 1);
  assert.equal(validateAndroidEmulatorProfile(JSON.parse(await fs.readFile(applied.profilePath, 'utf8'))).valid, true);
  const reused = await ensureProjectAndroidEmulator({ repoPath: repo, apply: true, runCapture, env: androidEnvironment, homeDir: home, arch: 'arm64' });
  assert.equal(reused.status, 'pass');
  assert.equal(reused.applied, false);
  assert.equal(createCalls, 1);

  // A failed create can still leave a real AVD. Rollback needs actual readback.
  for (const deletionMode of ['success', 'failure', 'throws']) {
    const deletionWorks = deletionMode === 'success';
    const failureRepo = path.join(temp, `partial-${deletionMode}`);
    await fs.mkdir(path.join(failureRepo, 'android', 'app'), { recursive: true });
    await fs.writeFile(path.join(failureRepo, 'android', 'app', 'build.gradle'), 'android { defaultConfig { applicationId "com.acme.failure" } }');
    const failureName = `${path.basename(failureRepo)}-android-dev`;
    const failureDirectory = path.join(avdHome, `${failureName}.avd`);
    const failureIni = path.join(avdHome, `${failureName}.ini`);
    let partialExists = false;
    const failureCapture = async (command, args) => {
      const name = path.basename(command).replace(/\.(?:bat|exe)$/i, '');
      if (name === 'emulator') return { ok: true, stdout: partialExists ? `${failureName}\n` : '' };
      if (name === 'avdmanager' && args[0] === 'create') {
        partialExists = true;
        await fs.mkdir(failureDirectory, { recursive: true });
        await fs.writeFile(failureIni, 'partial creation');
        return { ok: false, stderr: 'bounded create timeout' };
      }
      if (name === 'avdmanager' && args[0] === 'delete') {
        if (deletionMode === 'throws') throw new Error('cleanup worker failed');
        if (deletionWorks) {
          partialExists = false;
          await fs.rm(failureDirectory, { recursive: true });
          await fs.rm(failureIni);
        }
        return { ok: deletionWorks, stderr: deletionWorks ? '' : 'delete failed' };
      }
      return runCapture(command, args);
    };
    const failed = await ensureProjectAndroidEmulator({ repoPath: failureRepo, apply: true, runCapture: failureCapture, env: androidEnvironment, homeDir: home, arch: 'arm64' });
    assert.equal(failed.status, 'fail');
    assert.equal(failed.rollback.attempted, true);
    assert.equal(failed.rollback.verified, deletionWorks);
    assert.equal(failed.rolledBackCreatedAvd, deletionWorks ? failureName : '');
    assert.equal(failed.rollback.residualPaths.length, deletionWorks ? 0 : 2);
    assert.equal(await fs.stat(failed.profilePath).catch(() => null), null);
    if (!deletionWorks) {
      let mutationCalls = 0;
      const preserved = await ensureProjectAndroidEmulator({ repoPath: failureRepo, apply: true, runCapture: async (command, args) => {
        if (args[0] === 'create' || args[0] === 'delete') mutationCalls += 1;
        if (path.basename(command).replace(/\.exe$/i, '') === 'emulator') return { ok: true, stdout: '' };
        return failureCapture(command, args);
      }, env: androidEnvironment, homeDir: home, arch: 'arm64' });
      assert.equal(preserved.status, 'blocked');
      assert.equal(mutationCalls, 0);
      assert.equal(await fs.readFile(failureIni, 'utf8'), 'partial creation');
    }
  }

  const concurrentRepo = path.join(temp, 'concurrent-project');
  await fs.mkdir(path.join(concurrentRepo, 'android', 'app'), { recursive: true });
  await fs.writeFile(path.join(concurrentRepo, 'android', 'app', 'build.gradle'), 'android { defaultConfig { applicationId "com.acme.concurrent" } }');
  const concurrentName = 'concurrent-project-android-dev';
  const concurrentDirectory = path.join(avdHome, `${concurrentName}.avd`);
  let releaseCreation;
  let markCreating;
  const creationGate = new Promise((resolve) => { releaseCreation = resolve; });
  const creationStarted = new Promise((resolve) => { markCreating = resolve; });
  let concurrentCreated = false;
  let concurrentCreates = 0;
  let concurrentDeletes = 0;
  const concurrentCapture = async (command, args) => {
    const name = path.basename(command).replace(/\.(?:bat|exe)$/i, '');
    if (name === 'emulator') return { ok: true, stdout: concurrentCreated ? `${concurrentName}\n` : '' };
    if (name === 'avdmanager' && args[0] === 'create') {
      concurrentCreates += 1;
      markCreating();
      await creationGate;
      await fs.mkdir(concurrentDirectory, { recursive: true });
      await fs.writeFile(path.join(concurrentDirectory, 'config.ini'), 'image.sysdir.1=system-images/android-35/google_apis/arm64-v8a/\n');
      concurrentCreated = true;
      return { ok: true, stdout: '' };
    }
    if (name === 'avdmanager' && args[0] === 'delete') concurrentDeletes += 1;
    return runCapture(command, args);
  };
  const concurrentOptions = { repoPath: concurrentRepo, apply: true, runCapture: concurrentCapture, env: androidEnvironment, homeDir: home, arch: 'arm64' };
  const firstCreation = ensureProjectAndroidEmulator(concurrentOptions);
  await creationStarted;
  const competingCreation = await ensureProjectAndroidEmulator(concurrentOptions);
  assert.equal(competingCreation.status, 'blocked');
  releaseCreation();
  assert.equal((await firstCreation).status, 'pass');
  assert.equal(concurrentCreates, 1);
  assert.equal(concurrentDeletes, 0);
  assert.equal(await fs.readFile(path.join(concurrentDirectory, 'config.ini'), 'utf8'), 'image.sysdir.1=system-images/android-35/google_apis/arm64-v8a/\n');
  assert.equal(await fs.stat(path.join(avdHome, `.${concurrentName}.devrules-create.lock`)).catch(() => null), null);

  // A visible new AVD is not accepted while its creator still owns readback.
  const visibleRepo = path.join(temp, 'visible-before-acceptance');
  await fs.mkdir(path.join(visibleRepo, 'android', 'app'), { recursive: true });
  await fs.writeFile(path.join(visibleRepo, 'android', 'app', 'build.gradle'), 'android { defaultConfig { applicationId "com.acme.visible" } }');
  const visibleName = 'visible-before-acceptance-android-dev';
  const visibleDirectory = path.join(avdHome, `${visibleName}.avd`);
  let markReadback;
  let releaseReadback;
  const readbackStarted = new Promise((resolve) => { markReadback = resolve; });
  const readbackGate = new Promise((resolve) => { releaseReadback = resolve; });
  let visibleCreated = false;
  let visibleInventoryCalls = 0;
  let visibleCreates = 0;
  let visibleDeletes = 0;
  const visibleCapture = async (command, args) => {
    const name = path.basename(command).replace(/\.(?:bat|exe)$/i, '');
    if (name === 'emulator') {
      visibleInventoryCalls += 1;
      if (visibleInventoryCalls === 3) {
        markReadback();
        await readbackGate;
        return { ok: false, stderr: 'creator readback failed' };
      }
      return { ok: true, stdout: visibleCreated ? `${visibleName}\n` : '' };
    }
    if (name === 'avdmanager' && args[0] === 'create') {
      visibleCreates += 1;
      await fs.mkdir(visibleDirectory, { recursive: true });
      await fs.writeFile(path.join(visibleDirectory, 'config.ini'), 'image.sysdir.1=system-images/android-35/google_apis/arm64-v8a/\n');
      visibleCreated = true;
      return { ok: true, stdout: '' };
    }
    if (name === 'avdmanager' && args[0] === 'delete') {
      visibleDeletes += 1;
      await fs.rm(visibleDirectory, { recursive: true });
      visibleCreated = false;
      return { ok: true, stdout: '' };
    }
    return runCapture(command, args);
  };
  const visibleOptions = { repoPath: visibleRepo, apply: true, runCapture: visibleCapture, env: androidEnvironment, homeDir: home, arch: 'arm64' };
  const visibleCreator = ensureProjectAndroidEmulator(visibleOptions);
  await readbackStarted;
  const visibleReuse = await ensureProjectAndroidEmulator(visibleOptions);
  assert.equal(visibleReuse.status, 'blocked');
  releaseReadback();
  const visibleFailure = await visibleCreator;
  assert.equal(visibleFailure.status, 'fail');
  assert.equal(visibleFailure.rollback.verified, true);
  assert.equal(visibleCreates, 1);
  assert.equal(visibleDeletes, 1);

  const tauriRepo = path.join(temp, 'tauri-mobile');
  const tauriAndroidApp = path.join(tauriRepo, 'src-tauri', 'gen', 'android', 'app');
  await fs.mkdir(tauriAndroidApp, { recursive: true });
  await fs.writeFile(path.join(tauriAndroidApp, 'build.gradle.kts'), 'android { namespace = "app.halk"; defaultConfig { applicationId = "app.halk" } }\n');
  const tauriIdentity = await discoverAndroidProjectIdentity(tauriRepo);
  assert.equal(tauriIdentity.valid, true);
  assert.equal(tauriIdentity.manualApplicationId, 'app.halk');

  const kotlinMultiplatformRepo = path.join(temp, 'kotlin-multiplatform');
  const kotlinMultiplatformApp = path.join(kotlinMultiplatformRepo, 'androidApp', 'app');
  await fs.mkdir(kotlinMultiplatformApp, { recursive: true });
  await fs.writeFile(path.join(kotlinMultiplatformApp, 'build.gradle.kts'), 'android { namespace = "com.acme.chronorealm"; defaultConfig { applicationId = "com.acme.chronorealm" } }\n');
  const kotlinMultiplatformIdentity = await discoverAndroidProjectIdentity(kotlinMultiplatformRepo);
  assert.equal(kotlinMultiplatformIdentity.valid, true, 'androidApp layout must be discovered for Kotlin Multiplatform projects');
  assert.equal(kotlinMultiplatformIdentity.manualApplicationId, 'com.acme.chronorealm');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

console.log('Android Emulator profile self-test passed.');
