#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  resolvePreferredIosPhysicalDevice,
  validateIosPhysicalDeviceProfile,
} from './devrules-lib/ios-physical-device-profile.mjs';

const profile = {
  schemaVersion: 1,
  projectId: 'fixture-project',
  platform: 'ios',
  selection: {
    mode: 'preferred-first',
    preferredDevice: {
      logicalRef: 'fixture-iphone-primary',
      model: 'iPhone 13 Pro',
      productType: 'iPhone14,2',
      deviceClass: 'iphone',
    },
    whenUnavailable: 'fallback-to-available-physical-iphone-or-simulator',
    nonPreferredDevice: 'requires-explicit-user-request',
  },
};

assert.equal(validateIosPhysicalDeviceProfile(profile).valid, true);
const unsafeProfile = structuredClone(profile);
unsafeProfile.selection.preferredDevice.udid = 'runtime-only';
assert.equal(validateIosPhysicalDeviceProfile(unsafeProfile).valid, false);
const templateProfile = structuredClone(profile);
templateProfile.selection.preferredDevice.model = 'replace-with-project-iphone-model';
assert.equal(validateIosPhysicalDeviceProfile(templateProfile).valid, false);

const primaryIdentifier = '11111111-2222-4333-8444-555555555555';
const otherIdentifier = 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE';
const devices = [
  {
    identifier: primaryIdentifier,
    properties: {
      hardware: {
        udid: primaryIdentifier,
        reality: 'physical',
        deviceType: 'iPhone',
        marketingName: 'iPhone 13 Pro',
        productType: 'iPhone14,2',
      },
      state: { name: 'Primary phone' },
      connection: { state: 'connected', pairingState: 'paired' },
    },
  },
  {
    identifier: otherIdentifier,
    properties: {
      hardware: {
        udid: otherIdentifier,
        reality: 'physical',
        deviceType: 'iPhone',
        marketingName: 'iPhone 15 Pro',
        productType: 'iPhone16,1',
      },
      state: { name: 'Other phone' },
      connection: { state: 'connected', pairingState: 'paired' },
    },
  },
];

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ios-physical-profile-selftest-'));
try {
  const profilePath = path.join(temp, 'ios-physical-device-profile.json');
  await fs.writeFile(profilePath, `${JSON.stringify(profile, null, 2)}\n`, 'utf8');
  const unsafeProfilePath = path.join(temp, 'unsafe-ios-physical-device-profile.json');
  const unsafePredicateProfile = structuredClone(profile);
  unsafePredicateProfile.selection.preferredDevice.productType = "iPhone14,2' OR TRUE == TRUE";
  await fs.writeFile(unsafeProfilePath, `${JSON.stringify(unsafePredicateProfile, null, 2)}\n`, 'utf8');
  let unsafePredicateCalls = 0;
  await assert.rejects(
    resolvePreferredIosPhysicalDevice({
      profilePath: unsafeProfilePath,
      runCapture: async () => {
        unsafePredicateCalls += 1;
        return { ok: true, stdout: JSON.stringify({ result: { devices: [] } }), stderr: '' };
      },
      required: true,
    }),
    /not a supported exact identifier/,
  );
  assert.equal(unsafePredicateCalls, 0, 'invalid product types must not be interpolated into a devicectl filter');

  const calls = [];
  const runCapture = async (command, args) => {
    calls.push([command, ...args]);
    const filtered = args.includes('--filter');
    const listed = filtered
      ? devices.filter((device) => device.properties.hardware.productType === profile.selection.preferredDevice.productType)
      : devices;
    return { ok: true, stdout: JSON.stringify({ result: { devices: listed } }), stderr: '' };
  };

  const automatic = await resolvePreferredIosPhysicalDevice({ profilePath, runCapture, required: true });
  assert.equal(automatic.status, 'passed');
  assert.equal(automatic.selectionMode, 'preferred');
  assert.equal(automatic.identifier, primaryIdentifier);
  assert.equal(automatic.model, 'iPhone 13 Pro');
  assert.deepEqual(calls[0].slice(calls[0].indexOf('--filter')), [
    '--filter',
    "hardwareProperties.productType == 'iPhone14,2' OR properties.hardware.productType == 'iPhone14,2'",
    '--json-output', '-',
  ]);

  const requested = await resolvePreferredIosPhysicalDevice({
    profilePath,
    requestedIdentifier: primaryIdentifier,
    runCapture,
    required: true,
  });
  assert.equal(requested.selectionMode, 'preferred');

  const refreshedPreferredCalls = [];
  const refreshedPreferredRunCapture = async (command, args) => {
    refreshedPreferredCalls.push([command, ...args]);
    if (args.includes('details')) {
      return { ok: true, stdout: JSON.stringify({ result: devices[0] }), stderr: '' };
    }
    if (args.includes('--filter')) {
      const disconnectedPreferred = structuredClone(devices[0]);
      disconnectedPreferred.properties.connection.state = 'disconnected';
      return { ok: true, stdout: JSON.stringify({ result: { devices: [disconnectedPreferred] } }), stderr: '' };
    }
    return { ok: true, stdout: JSON.stringify({ result: { devices } }), stderr: '' };
  };
  const refreshedPreferred = await resolvePreferredIosPhysicalDevice({
    profilePath,
    requestedIdentifier: primaryIdentifier,
    runCapture: refreshedPreferredRunCapture,
    required: true,
  });
  assert.equal(refreshedPreferred.status, 'passed');
  assert.equal(refreshedPreferred.selectionMode, 'preferred');
  assert.equal(refreshedPreferred.identifier, primaryIdentifier);
  assert.equal(refreshedPreferredCalls.length, 2);
  assert.deepEqual(refreshedPreferredCalls[1], [
    'xcrun', 'devicectl', 'device', 'info', 'details', '--device', primaryIdentifier, '--json-output', '-',
  ]);

  calls.length = 0;
  await assert.rejects(
    resolvePreferredIosPhysicalDevice({
      profilePath,
      requestedIdentifier: otherIdentifier,
      runCapture,
      required: true,
    }),
    /not the project-preferred iPhone 13 Pro/,
  );
  assert.equal(
    calls.some((call) => call.includes('list') && call.includes('devices') && !call.includes('--filter')),
    false,
    'a blocked non-preferred target must not trigger an unfiltered device-list probe',
  );

  const explicit = await resolvePreferredIosPhysicalDevice({
    profilePath,
    requestedIdentifier: otherIdentifier,
    allowNonPreferredDevice: true,
    runCapture,
    required: true,
  });
  assert.equal(explicit.selectionMode, 'explicit-nonpreferred');
  assert.equal(explicit.model, 'iPhone 15 Pro');

  const fallbackRunCapture = async (command, args) => {
    const disconnectedPreferred = structuredClone(devices[0]);
    disconnectedPreferred.properties.connection.state = 'disconnected';
    const listed = args.includes('--filter')
      ? [disconnectedPreferred]
      : [disconnectedPreferred, devices[1]];
    return { ok: true, stdout: JSON.stringify({ result: { devices: listed } }), stderr: '' };
  };
  await assert.rejects(
    resolvePreferredIosPhysicalDevice({
      profilePath,
      requestedIdentifier: primaryIdentifier,
      runCapture: fallbackRunCapture,
      required: true,
    }),
    /requested project-preferred iPhone 13 Pro is unavailable; refusing to select a different device/,
  );

  await assert.rejects(
    resolvePreferredIosPhysicalDevice({
      profilePath,
      requestedIdentifier: otherIdentifier,
      runCapture: fallbackRunCapture,
      required: true,
    }),
    /not the project-preferred iPhone 13 Pro/,
    'an unavailable preferred phone must not silently authorize a requested non-preferred phone',
  );

  const fallback = await resolvePreferredIosPhysicalDevice({
    profilePath,
    runCapture: fallbackRunCapture,
    required: true,
  });
  assert.equal(fallback.status, 'degraded');
  assert.equal(fallback.selectionMode, 'fallback');
  assert.equal(fallback.identifier, otherIdentifier);
  assert.match(fallback.fallbackReason, /unavailable/);

  const simulatorFallbackRunCapture = async (command, args) => {
    const disconnectedPreferred = structuredClone(devices[0]);
    disconnectedPreferred.properties.connection.state = 'disconnected';
    const listed = args.includes('--filter') ? [disconnectedPreferred] : [];
    return { ok: true, stdout: JSON.stringify({ result: { devices: listed } }), stderr: '' };
  };
  const simulatorFallback = await resolvePreferredIosPhysicalDevice({
    profilePath,
    runCapture: simulatorFallbackRunCapture,
    required: true,
  });
  assert.equal(simulatorFallback.status, 'degraded');
  assert.equal(simulatorFallback.selectionMode, 'fallback-simulator');
  assert.equal(simulatorFallback.fallbackDestination, 'simulator');
  assert.match(simulatorFallback.fallbackReason, /Simulator verification lane/);

  const unavailableFallbackRunCapture = async (command, args) => {
    if (args.includes('--filter')) {
      return { ok: true, stdout: JSON.stringify({ result: { devices: [] } }), stderr: '' };
    }
    const unavailableDevice = structuredClone(devices[1]);
    unavailableDevice.properties.connection.state = 'unavailable';
    return {
      ok: true,
      stdout: JSON.stringify({ result: { devices: [unavailableDevice] } }),
      stderr: '',
    };
  };
  const unavailableFallback = await resolvePreferredIosPhysicalDevice({
    profilePath,
    runCapture: unavailableFallbackRunCapture,
    required: true,
  });
  assert.equal(unavailableFallback.status, 'degraded');
  assert.equal(unavailableFallback.selectionMode, 'fallback-simulator');
  assert.equal(unavailableFallback.fallbackDestination, 'simulator');

  const legacyConnected = {
    hardwareProperties: {
      udid: primaryIdentifier,
      reality: 'physical',
      deviceType: 'iPhone',
      marketingName: 'iPhone 13 Pro',
      productType: 'iPhone14,2',
    },
    deviceProperties: { name: 'Primary phone' },
    connectionProperties: { tunnelState: 'connected', pairingState: 'paired' },
  };
  const legacyConnectedRunCapture = async () => ({
    ok: true,
    stdout: JSON.stringify({ result: { devices: [legacyConnected] } }),
    stderr: '',
  });
  const legacyConnectedResult = await resolvePreferredIosPhysicalDevice({
    profilePath,
    runCapture: legacyConnectedRunCapture,
    required: true,
  });
  assert.equal(legacyConnectedResult.selectionMode, 'preferred');
  assert.equal(legacyConnectedResult.connectionState, 'connected');
  assert.equal(legacyConnectedResult.pairingState, 'paired');

  const legacyDisconnected = structuredClone(legacyConnected);
  legacyDisconnected.connectionProperties.tunnelState = 'disconnected';
  const legacyDisconnectedRunCapture = async (command, args) => {
    if (args.includes('details')) {
      return { ok: true, stdout: JSON.stringify({ result: legacyDisconnected }), stderr: '' };
    }
    return {
      ok: true,
      stdout: JSON.stringify({ result: { devices: [legacyDisconnected] } }),
      stderr: '',
    };
  };
  const legacyDisconnectedResult = await resolvePreferredIosPhysicalDevice({
    profilePath,
    runCapture: legacyDisconnectedRunCapture,
    required: true,
  });
  assert.equal(legacyDisconnectedResult.selectionMode, 'fallback-simulator');
  assert.equal(legacyDisconnectedResult.fallbackDestination, 'simulator');

  const duplicateRunCapture = async (command, args) => ({
    ok: true,
    stdout: JSON.stringify({ result: { devices: args.includes('--filter')
      ? [devices[0], { ...devices[0], identifier: '99999999-2222-4333-8444-555555555555' }]
      : devices } }),
    stderr: '',
  });
  await assert.rejects(
    resolvePreferredIosPhysicalDevice({ profilePath, runCapture: duplicateRunCapture, required: true }),
    /multiple project-preferred iPhone 13 Pro devices/,
  );
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

console.log('iOS physical-device profile self-test: PASS');
