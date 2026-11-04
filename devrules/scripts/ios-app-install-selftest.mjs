#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  installIosApp,
  planIosAppInstall,
} from './devrules-lib/ios-app-install-policy.mjs';

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ios-app-install-selftest-'));
try {
  const appPath = path.join(temp, 'Build', 'Products', 'Debug-iphonesimulator', 'App.app');
  await fs.mkdir(appPath, { recursive: true });
  await fs.writeFile(path.join(appPath, 'Info.plist'), 'fake plist for injected command runner\n');

  const canonicalBundleId = 'com.acme.app';
  const legacyBundleId = 'com.acme.app.automation';
  const declaredRunnerBundleId = 'com.acme.app.uitests';
  const runnerBundleId = `${declaredRunnerBundleId}.xctrunner`;
  const simUdid = '11111111-2222-4333-8444-555555555555';
  let reportedBundleId = canonicalBundleId;
  const candidateBuildNumber = '16';
  const simApps = new Map([
    [legacyBundleId, { CFBundleIdentifier: legacyBundleId, ApplicationType: 'User' }],
    [runnerBundleId, { CFBundleIdentifier: runnerBundleId, ApplicationType: 'User' }],
  ]);
  const simCalls = [];
  const fakeSimctl = async (command, args) => {
    simCalls.push([command, ...args]);
    if (command === 'plutil' && args[0] === '-extract') return { ok: true, stdout: `${reportedBundleId}\n`, stderr: '' };
    if (command === 'plutil' && args[0] === '-convert') return { ok: true, stdout: JSON.stringify(Object.fromEntries(simApps)), stderr: '' };
    if (command !== 'xcrun' || args[0] !== 'simctl') return { ok: false, stdout: '', stderr: `unexpected command: ${command} ${args.join(' ')}` };
    if (args[1] === 'listapps') return { ok: true, stdout: '{\n    "com.acme.app" = {};\n}\n', stderr: '' };
    if (args[1] === 'uninstall') {
      simApps.delete(args[3]);
      return { ok: true, stdout: '', stderr: '' };
    }
    if (args[1] === 'install') {
      simApps.set(canonicalBundleId, { CFBundleIdentifier: canonicalBundleId, ApplicationType: 'User' });
      return { ok: true, stdout: '', stderr: '' };
    }
    return { ok: false, stdout: '', stderr: `unexpected simctl command: ${args.join(' ')}` };
  };

  const dryRun = await installIosApp({
    destination: 'simulator',
    udid: simUdid,
    appPath,
    bundleId: canonicalBundleId,
    legacyBundleIds: [legacyBundleId],
    runCapture: fakeSimctl,
  });
  assert.equal(dryRun.status, 'dry-run');
  assert.deepEqual(dryRun.plan.actions.map((action) => action.action), [
    'remove-known-legacy-app',
    'install-canonical-app',
  ]);
  assert.equal(simCalls.some((call) => call.includes('uninstall')), false, 'dry-run must not remove an installed alias');
  assert.equal(simCalls.some((call) => call.includes('install')), false, 'dry-run must not install the build');

  const applied = await installIosApp({
    destination: 'simulator',
    udid: simUdid,
    appPath,
    bundleId: canonicalBundleId,
    legacyBundleIds: [legacyBundleId],
    apply: true,
    runCapture: fakeSimctl,
  });
  assert.equal(applied.status, 'pass');
  assert.deepEqual(applied.removedLegacyBundleIds, [legacyBundleId]);
  assert.equal(applied.replacedExistingCanonicalApp, false);
  assert.equal(simApps.has(legacyBundleId), false);
  assert.equal(simApps.has(canonicalBundleId), true);
  assert.equal(simApps.has(runnerBundleId), true, 'UI test runner remains an allowed secondary bundle');
  assert.equal(simCalls.filter((call) => call[1] === 'simctl' && call[2] === 'uninstall').length, 1);
  assert.equal(simCalls.filter((call) => call[1] === 'simctl' && call[2] === 'install').length, 1);
  assert.ok(
    simCalls.findIndex((call) => call[1] === 'simctl' && call[2] === 'install')
      < simCalls.findIndex((call) => call[1] === 'simctl' && call[2] === 'uninstall'),
    'the canonical App must install successfully before a known legacy alias is removed',
  );

  const replacement = await installIosApp({
    destination: 'simulator',
    udid: simUdid,
    appPath,
    bundleId: canonicalBundleId,
    apply: true,
    runCapture: fakeSimctl,
  });
  assert.equal(replacement.status, 'pass');
  assert.equal(replacement.replacedExistingCanonicalApp, true);
  assert.equal(simCalls.filter((call) => call[1] === 'simctl' && call[2] === 'uninstall').length, 1, 'canonical replacement must not uninstall the canonical App');
  assert.equal(simCalls.filter((call) => call[1] === 'simctl' && call[2] === 'install').length, 2);

  const profilePath = path.join(temp, 'ios-simulator-device-profile.json');
  await fs.writeFile(profilePath, `${JSON.stringify({
    schemaVersion: 1,
    projectId: 'acme',
    simulator: {
      steadyState: 'one-persistent-device',
      deviceSelector: { name: 'Acme iPhone', runtime: 'iOS 26.0' },
      manualAcceptance: { scheme: 'App', bundleId: canonicalBundleId, preserveAppData: true },
      automation: {
        scheme: 'AppAutomation',
        appBundleId: legacyBundleId,
        destination: 'same-device',
        mutationScope: 'app-container-only',
        parallelUiWorkers: 1,
        runnerBundleIds: [declaredRunnerBundleId],
      },
      bundleAllowlist: [
        { bundleId: canonicalBundleId, role: 'manual-app' },
        { bundleId: legacyBundleId, role: 'automation-app' },
        { bundleId: declaredRunnerBundleId, role: 'ui-test-runner' },
      ],
      disposableDeviceRequiredFor: ['clean-device-state', 'destructive-device-state', 'identity-sensitive', 'parallel-ui-worker'],
    },
  }, null, 2)}\n`);
  simApps.set('com.other.project', { CFBundleIdentifier: 'com.other.project', ApplicationType: 'User' });
  const foreign = await installIosApp({
    profilePath,
    destination: 'simulator',
    udid: simUdid,
    appPath,
    runCapture: fakeSimctl,
  });
  assert.equal(foreign.status, 'blocked');
  assert.match(foreign.reason, /outside the project allowlist/);
  assert.equal(simApps.has('com.other.project'), true, 'unknown foreign Apps remain untouched');
  simApps.delete('com.other.project');

  const generatedRunner = await installIosApp({
    profilePath,
    destination: 'simulator',
    udid: simUdid,
    appPath,
    runCapture: fakeSimctl,
  });
  assert.equal(generatedRunner.status, 'dry-run');
  assert.equal(
    generatedRunner.before.some((app) => app.bundleId === runnerBundleId),
    true,
    'Xcode generated .xctrunner bundle remains an exact derived project bundle',
  );

  const duplicate = () => planIosAppInstall({
    destination: 'simulator',
    udid: simUdid,
    appPath,
    canonicalBundleId,
    installedApps: [
      { bundleId: canonicalBundleId },
      { bundleId: canonicalBundleId },
    ],
  });
  assert.throws(duplicate, /duplicate installations/);

  const physicalUdid = '33333333-4444-4333-8444-555555555555';
  await fs.mkdir(path.join(temp, 'devrules', 'memory'), { recursive: true });
  await fs.writeFile(path.join(temp, 'devrules', 'memory', 'ios-physical-device-profile.json'), `${JSON.stringify({
    schemaVersion: 1,
    projectId: 'acme',
    platform: 'ios',
    selection: {
      mode: 'preferred-first',
      preferredDevice: {
        logicalRef: 'acme-iphone-primary',
        model: 'iPhone 13 Pro',
        productType: 'iPhone14,2',
        deviceClass: 'iphone',
      },
      whenUnavailable: 'fallback-to-available-physical-iphone-or-simulator',
      nonPreferredDevice: 'requires-explicit-user-request',
    },
  }, null, 2)}\n`);
  const physicalApps = new Map([
    [legacyBundleId, { bundleIdentifier: legacyBundleId, appType: 'User' }],
    ['com.other.user-app', { bundleIdentifier: 'com.other.user-app', appType: 'User' }],
  ]);
  const physicalCalls = [];
  let physicalInstallBuildNumber = candidateBuildNumber;
  const fakeDevicectl = async (command, args) => {
    physicalCalls.push([command, ...args]);
    if (command === 'plutil' && args[0] === '-extract') {
      return {
        ok: true,
        stdout: `${args[1] === 'CFBundleVersion' ? candidateBuildNumber : reportedBundleId}\n`,
        stderr: '',
      };
    }
    if (command !== 'xcrun' || args[0] !== 'devicectl') return { ok: false, stdout: '', stderr: `unexpected command: ${command} ${args.join(' ')}` };
    if (args[1] === 'list' && args[2] === 'devices') {
      return {
        ok: true,
        stdout: JSON.stringify({ result: { devices: [{
          identifier: 'core-device-primary',
          properties: {
            hardware: {
              udid: physicalUdid,
              reality: 'physical',
              deviceType: 'iPhone',
              marketingName: 'iPhone 13 Pro',
              productType: 'iPhone14,2',
            },
            state: { name: 'Primary phone' },
            connection: { state: 'connected', pairingState: 'paired' },
          },
        }] } }),
        stderr: '',
      };
    }
    if (args[1] === 'device' && args[2] === 'info' && args[3] === 'lockState') {
      const outputPath = args[args.indexOf('--json-output') + 1];
      await fs.writeFile(outputPath, JSON.stringify({
        result: {
          passcodeRequired: false,
          unlockedSinceBoot: true,
        },
      }));
      return {
        ok: true,
        stdout: '',
        stderr: '',
      };
    }
    if (args[1] === 'device' && args[2] === 'info' && args[3] === 'apps') {
      const outputPath = args[args.indexOf('--json-output') + 1];
      await fs.writeFile(outputPath, JSON.stringify({ result: { apps: [...physicalApps.values()] } }));
      return { ok: true, stdout: '', stderr: '' };
    }
    if (args[1] === 'device' && args[2] === 'uninstall') {
      physicalApps.delete(args.at(-1));
      return { ok: true, stdout: '', stderr: '' };
    }
    if (args[1] === 'device' && args[2] === 'install') {
      physicalApps.set(canonicalBundleId, {
        bundleIdentifier: canonicalBundleId,
        appType: 'User',
        bundleVersion: physicalInstallBuildNumber,
        version: '0.1.0',
      });
      return { ok: true, stdout: '', stderr: '' };
    }
    if (args[1] === 'device' && args[2] === 'process' && args[3] === 'launch') {
      return { ok: true, stdout: '', stderr: '' };
    }
    return { ok: false, stdout: '', stderr: `unexpected devicectl command: ${args.join(' ')}` };
  };
  const physicalWrongTargetCalls = [];
  const wrongTarget = await installIosApp({
    repoPath: temp,
    destination: 'physical',
    udid: 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE',
    appPath,
    bundleId: canonicalBundleId,
    runCapture: async (command, args) => {
      physicalWrongTargetCalls.push([command, ...args]);
      return fakeDevicectl(command, args);
    },
  });
  assert.equal(wrongTarget.status, 'blocked');
  assert.match(wrongTarget.reason, /not the project-preferred iPhone 13 Pro/);
  assert.equal(physicalWrongTargetCalls.some((call) => call.includes('lockState')), false, 'device selection must block before lock-state or inventory access');

  const simulatorFallbackCalls = [];
  const unavailableRequestedTarget = await installIosApp({
    repoPath: temp,
    destination: 'physical',
    udid: physicalUdid,
    appPath: path.join(temp, 'missing', 'App.app'),
    bundleId: canonicalBundleId,
    runCapture: async (command, args) => {
      simulatorFallbackCalls.push([command, ...args]);
      if (command === 'xcrun' && args[0] === 'devicectl' && args[1] === 'list' && args[2] === 'devices') {
        // The resolver narrows by exact product type with `--filter`; an
        // unfiltered call is the full-snapshot refresh.
        const filterIndex = args.indexOf('--filter');
        const search = filterIndex >= 0 ? args[filterIndex + 1] : null;
        const disconnectedPreferred = {
          identifier: 'core-device-primary',
          properties: {
            hardware: {
              udid: physicalUdid,
              reality: 'physical',
              deviceType: 'iPhone',
              marketingName: 'iPhone 13 Pro',
              productType: 'iPhone14,2',
            },
            state: { name: 'Primary phone' },
            connection: { state: 'disconnected', pairingState: 'paired' },
          },
        };
        return {
          ok: true,
          stdout: JSON.stringify({ result: { devices: search ? [disconnectedPreferred] : [] } }),
          stderr: '',
        };
      }
      return { ok: false, stdout: '', stderr: `unexpected command after unavailable exact target: ${command} ${args.join(' ')}` };
    },
  });
  assert.equal(unavailableRequestedTarget.status, 'blocked');
  assert.match(unavailableRequestedTarget.reason, /refusing to select a different device/);
  assert.equal(simulatorFallbackCalls.some((call) => call.includes('lockState')), false, 'an unavailable exact target must block before device interaction');
  assert.equal(simulatorFallbackCalls.some((call) => call.includes('install')), false, 'an unavailable exact target must not install to another device');

  const physical = await installIosApp({
    repoPath: temp,
    destination: 'physical',
    udid: physicalUdid,
    appPath,
    bundleId: canonicalBundleId,
    legacyBundleIds: [legacyBundleId],
    launchArguments: ['--uitesting'],
    apply: true,
    runCapture: fakeDevicectl,
  });
  assert.equal(physical.status, 'pass');
  assert.equal(physical.physicalDeviceSelection.selectionMode, 'preferred');
  assert.equal(physical.launchAfterInstall, true, 'physical installs must launch immediately by default');
  assert.equal(physical.lockStateBefore.unlockedSinceBoot, true);
  assert.equal(physical.lockStateAfterInstall.passcodeRequired, false);
  assert.equal(physical.lockStateAfterLaunch.unlockedSinceBoot, true);
  assert.equal(physical.after.filter((app) => app.bundleId === canonicalBundleId).length, 1);
  assert.equal(physical.after.some((app) => app.bundleId === legacyBundleId), false);
  assert.equal(physical.after.some((app) => app.bundleId === 'com.other.user-app'), true, 'unrelated physical-device Apps remain untouched');
  assert.deepEqual(physical.candidateIdentity, { bundleId: canonicalBundleId, buildNumber: candidateBuildNumber });
  assert.deepEqual(physical.installedCandidate, {
    bundleId: canonicalBundleId,
    buildNumber: candidateBuildNumber,
    marketingVersion: '0.1.0',
  });
  assert.ok(
    physicalCalls.some((call) => call.includes('process') && call.includes('launch') && call.includes(canonicalBundleId)),
    'a requested physical install handoff must launch the canonical App',
  );
  assert.ok(physicalCalls.some((call) => call.includes('--no-include-default-apps')));
  assert.equal(
    physicalCalls.filter((call) => call.includes('lockState')).length,
    3,
    'physical install must check lock state before install, after install, and after launch',
  );
  const physicalUninstall = physicalCalls.find((call) => call[2] === 'device' && call[3] === 'uninstall');
  assert.deepEqual(physicalUninstall.slice(-1), [legacyBundleId]);

  physicalInstallBuildNumber = '15';
  const stalePhysicalInstall = await installIosApp({
    repoPath: temp,
    destination: 'physical',
    udid: physicalUdid,
    appPath,
    bundleId: canonicalBundleId,
    apply: true,
    runCapture: fakeDevicectl,
  });
  assert.equal(stalePhysicalInstall.status, 'blocked');
  assert.match(stalePhysicalInstall.reason, /does not match candidate build/);

  const failedInstallApps = new Map([[legacyBundleId, { CFBundleIdentifier: legacyBundleId, ApplicationType: 'User' }]]);
  const failedInstallCalls = [];
  const failedInstall = await installIosApp({
    destination: 'simulator',
    udid: simUdid,
    appPath,
    bundleId: canonicalBundleId,
    legacyBundleIds: [legacyBundleId],
    apply: true,
    runCapture: async (command, args) => {
      failedInstallCalls.push([command, ...args]);
      if (command === 'plutil' && args[0] === '-extract') return { ok: true, stdout: `${canonicalBundleId}\n`, stderr: '' };
      if (command === 'plutil' && args[0] === '-convert') return { ok: true, stdout: JSON.stringify(Object.fromEntries(failedInstallApps)), stderr: '' };
      if (command === 'xcrun' && args[0] === 'simctl' && args[1] === 'listapps') return { ok: true, stdout: '{\n}\n', stderr: '' };
      if (command === 'xcrun' && args[0] === 'simctl' && args[1] === 'install') return { ok: false, stdout: '', stderr: 'injected install failure' };
      if (command === 'xcrun' && args[0] === 'simctl' && args[1] === 'uninstall') {
        failedInstallApps.delete(args[3]);
        return { ok: true, stdout: '', stderr: '' };
      }
      return { ok: false, stdout: '', stderr: `unexpected command: ${command} ${args.join(' ')}` };
    },
  });
  assert.equal(failedInstall.status, 'blocked');
  assert.match(failedInstall.reason, /canonical App install failed/);
  assert.equal(failedInstallApps.has(legacyBundleId), true, 'a failed canonical install must preserve the known working alias');
  assert.equal(failedInstallCalls.some((call) => call[1] === 'simctl' && call[2] === 'uninstall'), false);

  reportedBundleId = 'com.acme.other';
  const mismatch = await installIosApp({
    destination: 'simulator',
    udid: simUdid,
    appPath,
    bundleId: canonicalBundleId,
    runCapture: fakeSimctl,
  });
  assert.equal(mismatch.status, 'blocked');
  assert.match(mismatch.reason, /does not equal canonical/);

  reportedBundleId = canonicalBundleId;
  const locked = await installIosApp({
    repoPath: temp,
    destination: 'physical',
    udid: physicalUdid,
    appPath,
    bundleId: canonicalBundleId,
    apply: true,
    runCapture: async (command, args) => {
      if (command === 'plutil') return { ok: true, stdout: `${canonicalBundleId}\n`, stderr: '' };
      if (command === 'xcrun' && args[0] === 'devicectl' && args[1] === 'list') return fakeDevicectl(command, args);
      return { ok: false, stdout: '', stderr: 'Device is locked or developer disk image is unavailable' };
    },
  });
  assert.equal(locked.status, 'blocked');
  assert.match(locked.reason, /lock-state check failed/);

  const deviceLocked = await installIosApp({
    repoPath: temp,
    destination: 'physical',
    udid: physicalUdid,
    appPath,
    bundleId: canonicalBundleId,
    apply: true,
    runCapture: async (command, args) => {
      if (command === 'plutil') return { ok: true, stdout: `${canonicalBundleId}\n`, stderr: '' };
      if (command !== 'xcrun' || args[0] !== 'devicectl') return { ok: false, stdout: '', stderr: `unexpected command: ${command} ${args.join(' ')}` };
      if (args[1] === 'list' && args[2] === 'devices') return fakeDevicectl(command, args);
      if (args[1] === 'device' && args[2] === 'info' && args[3] === 'lockState') {
        const outputPath = args[args.indexOf('--json-output') + 1];
        await fs.writeFile(outputPath, JSON.stringify({
          result: {
            passcodeRequired: true,
            unlockedSinceBoot: false,
          },
        }));
        return { ok: true, stdout: '', stderr: '' };
      }
      return { ok: false, stdout: '', stderr: `unexpected mutation while device is locked: ${args.join(' ')}` };
    },
  });
  assert.equal(deviceLocked.status, 'blocked');
  assert.match(deviceLocked.reason, /physical device is locked/);
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

console.log('iOS App install selftest: PASS');
