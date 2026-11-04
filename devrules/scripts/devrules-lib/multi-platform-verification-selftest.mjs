#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { multiPlatformVerification } from './multi-platform-verification.mjs';

const negativeRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-multi-platform-helper-negative-'));
try {
  const plan = multiPlatformVerification(negativeRepo, ['docs/readme.md'], {
    changedFiles: ['docs/readme.md'],
    trackedFiles: [],
  });
  assert.equal(plan.enabled, false);
  assert.deepEqual(plan.applicableLayers, []);
  assert(plan.layers.every((layer) => layer.status === 'not-applicable'));
} finally {
  fs.rmSync(negativeRepo, { recursive: true, force: true });
}

const platformHostRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-multi-platform-helper-host-'));
try {
  const hostFiles = [
    'src-tauri/Entitlements.plist',
    'src-tauri/Info.plist',
    'src-tauri/src/commands/settings.rs',
    'src-tauri/vendor/framework/mobile/android/src/main/AndroidManifest.xml',
    'tests/fixtures/sample-ios/App.swift',
    'src-tauri/icons/android/mipmap-hdpi/ic_launcher.png',
    'src-tauri/icons/ios/AppIcon-20x20@2x.png',
  ];
  const plan = multiPlatformVerification(platformHostRepo, hostFiles, {
    changedFiles: hostFiles,
    trackedFiles: hostFiles,
  });
  assert.equal(plan.layers.find(({ id }) => id === 'commerce-entitlement').applicable, false);
  assert.equal(plan.layers.find(({ id }) => id === 'sync-remote-command').applicable, false);
  assert.equal(plan.layers.find(({ id }) => id === 'android').applicable, false);
  assert.equal(plan.layers.find(({ id }) => id === 'ios').applicable, false);
} finally {
  fs.rmSync(platformHostRepo, { recursive: true, force: true });
}

const declaredRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-multi-platform-helper-declared-'));
try {
  const contractPath = 'docs/architecture/multi-platform-product-contract.json';
  fs.mkdirSync(path.join(declaredRepo, 'docs', 'architecture'), { recursive: true });
  fs.writeFileSync(path.join(declaredRepo, contractPath), JSON.stringify({
    schemaVersion: 1,
    topology: 'companion-complementary',
    platforms: ['desktop', 'ios'],
    capabilities: {
      sharedContracts: true,
      dataSync: false,
      remoteCommand: false,
      commerceEntitlement: false,
      uiAdaptation: true,
    },
  }));
  const plan = multiPlatformVerification(declaredRepo, [contractPath], {
    changedFiles: [contractPath],
    trackedFiles: [contractPath],
  });
  assert.deepEqual(plan.targets, ['desktop', 'ios']);
  assert.equal(plan.layers.find(({ id }) => id === 'commerce-entitlement').applicable, false);
  assert.equal(plan.layers.find(({ id }) => id === 'sync-remote-command').applicable, false);
  assert.equal(plan.layers.find(({ id }) => id === 'ui-adaptation').applicable, true);
} finally {
  fs.rmSync(declaredRepo, { recursive: true, force: true });
}

const positiveRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-multi-platform-helper-positive-'));
try {
  fs.mkdirSync(path.join(positiveRepo, 'devrules'), { recursive: true });
  fs.writeFileSync(path.join(positiveRepo, 'devrules', 'config.json'), JSON.stringify({
    product: {
      platforms: ['desktop', 'android', 'ios'],
      sharedContracts: ['profile'],
      syncRemoteCommand: true,
      commerceEntitlement: true,
      uiAdaptation: true,
    },
  }));
  const files = [
    'devrules/config.json',
    'shared/domain/profile.ts',
    'desktop/main.ts',
    'android/Main.kt',
    'ios/Main.swift',
    'src/commands/remote.ts',
    'src/entitlements/store.ts',
    'src/ui/adaptive/Layout.tsx',
  ];
  const plan = multiPlatformVerification(positiveRepo, files, {
    changedFiles: files,
    trackedFiles: files,
  });
  assert.equal(plan.enabled, true);
  assert.equal(plan.evidenceStatus, 'not-run');
  assert.deepEqual(plan.targets, ['desktop', 'android', 'ios']);
  for (const id of [
    'shared-domain-contracts',
    'desktop',
    'android',
    'ios',
    'sync-remote-command',
    'commerce-entitlement',
    'ui-adaptation',
  ]) {
    const layer = plan.layers.find((candidate) => candidate.id === id);
    assert(layer, `missing layer ${id}`);
    assert.equal(layer.applicable, true);
    assert.equal(layer.status, 'not-run');
  }
} finally {
  fs.rmSync(positiveRepo, { recursive: true, force: true });
}

console.log('multi-platform verification helper selftest: PASS');
