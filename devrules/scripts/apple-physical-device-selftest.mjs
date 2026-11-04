#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runApplePhysicalDeviceCommand } from './devrules-lib/apple-physical-device-command.mjs';
import {
  auditPhysicalDeviceReceipt,
  physicalDeviceConsumers,
} from './devrules-lib/apple-physical-device-receipt.mjs';

const receipt = {
  schemaVersion: 1,
  recordType: 'ios-physical-device-test-receipt',
  sessionId: 'fixture-session',
  candidate: {
    candidateId: 'ios-1.0.0-20',
    platform: 'ios',
    marketingVersion: '1.0.0',
    buildNumber: '20',
    sourceCommit: 'a'.repeat(40),
    appleBuildId: 'apple-build-20',
    ipaSha256: 'b'.repeat(64),
    distribution: 'testflight-internal',
    bundleId: 'com.example.fixture',
    teamId: 'FIXTURETEAM',
  },
  product: {
    deploymentTarget: '17.0',
    requiredDeviceClasses: ['iphone'],
  },
  device: {
    logicalRef: 'lab-iphone-primary',
    model: 'iPhone 11',
    deviceClass: 'iphone',
    osVersion: '26.0',
    connection: 'usb',
    containsPersonalData: false,
  },
  support: {
    toolchain: {
      minimumDeviceOs: '15.0',
      checkedAt: '2026-07-30T00:00:00.000Z',
      source: 'https://developer.apple.com/xcode/system-requirements',
    },
    testFlight: {
      minimumDeviceOs: '16.0',
      checkedAt: '2026-07-30T00:00:00.000Z',
      source: 'https://apps.apple.com/app/testflight/id899247664',
    },
    mirroring: {
      minimumDeviceOs: '18.0',
      checkedAt: '2026-07-30T00:00:00.000Z',
      source: 'https://support.apple.com/120421',
    },
  },
  session: {
    lane: 'testflight-mirroring',
    unattendedRequested: true,
    macSleepPolicy: 'bounded-caffeinate',
    phoneLockPolicy: 'locked-for-mirroring',
    mirroringAuth: 'authenticate-automatically',
    bootstrap: {
      testFlightInstalled: { status: 'passed', evidence: 'manual://testflight' },
      mirroringPaired: { status: 'passed', evidence: 'manual://mirroring' },
    },
    completedAt: '2026-07-30T01:00:00.000Z',
  },
  tests: [
    { id: 'SMOKE-LAUNCH', status: 'passed', evidence: 'artifact://smoke' },
  ],
  defects: [],
  outcome: 'passed',
};

let result = auditPhysicalDeviceReceipt(receipt, {
  stage: 'candidate',
  receiptRef: 'docs/testflight/device-sessions/fixture.json',
});
assert.equal(result.status, 'passed');
assert.equal(result.consumers.testFlightQa.buildNumber, 20);
assert.equal(result.consumers.appleLaunch.evidence.purpose, 'device-runtime');
assert.equal(result.consumers.fullAudit.bindings.sourceCommit, 'a'.repeat(40));

const oldPhone = structuredClone(receipt);
oldPhone.device = {
  ...oldPhone.device,
  model: 'iPhone 6 Plus',
  osVersion: '12.5.7',
};
result = auditPhysicalDeviceReceipt(oldPhone, { stage: 'compatibility' });
assert.equal(result.status, 'blocked');
assert.ok(result.errors.some((item) => item.code === 'PRODUCT_DEPLOYMENT_TARGET'));
assert.ok(result.errors.some((item) => item.code === 'TESTFLIGHT_DEVICE_OS'));
assert.ok(result.errors.some((item) => item.code === 'MIRRORING_DEVICE_OS'));

const askingEveryTime = structuredClone(receipt);
askingEveryTime.session.mirroringAuth = 'ask-every-time';
result = auditPhysicalDeviceReceipt(askingEveryTime, { stage: 'session' });
assert.equal(result.status, 'blocked');
assert.ok(result.errors.some((item) => item.code === 'MIRRORING_AUTH'));

const xctest = structuredClone(receipt);
xctest.session = {
  lane: 'xctest',
  unattendedRequested: true,
  macSleepPolicy: 'bounded-caffeinate',
  phoneLockPolicy: 'unlocked-for-xctest',
  mirroringAuth: 'not-applicable',
  bootstrap: {
    computerTrust: { status: 'passed', evidence: 'manual://trust' },
    developerMode: { status: 'passed', evidence: 'manual://developer-mode' },
    postRebootFirstUnlock: { status: 'passed', evidence: 'manual://unlock' },
  },
  completedAt: '2026-07-30T01:00:00.000Z',
};
assert.equal(auditPhysicalDeviceReceipt(xctest, { stage: 'session' }).status, 'passed');
assert.equal(auditPhysicalDeviceReceipt(xctest, { stage: 'session' }).proofScope, 'session-readiness');
const development = structuredClone(xctest);
development.candidate = { platform: 'ios' };
development.development = {
  sourceRevision: 'a'.repeat(40), sourceSnapshotSha256: 'b'.repeat(64), appArtifactSha256: 'c'.repeat(64),
  scheme: 'Fixture', bundleId: 'com.example.fixture', marketingVersion: '0.1.0', buildNumber: '21',
};
const developmentResult = auditPhysicalDeviceReceipt(development, { stage: 'session' });
assert.equal(developmentResult.status, 'passed', JSON.stringify(developmentResult.errors));
assert.equal(developmentResult.proofScope, 'development-runtime');
assert.equal(developmentResult.consumers, null, 'development proof cannot close distributed candidate gates');
const manualDevelopment = structuredClone(development);
manualDevelopment.session.lane = 'development-manual';
manualDevelopment.session.unattendedRequested = false;
manualDevelopment.session.macSleepPolicy = 'not-required';
manualDevelopment.session.phoneLockPolicy = 'user-controlled';
const manualResult = auditPhysicalDeviceReceipt(manualDevelopment, { stage: 'session' });
assert.equal(manualResult.status, 'passed', JSON.stringify(manualResult.errors));
assert.equal(manualResult.proofScope, 'development-runtime');
const unsupportedManualInstall = structuredClone(manualDevelopment);
unsupportedManualInstall.support.toolchain.minimumDeviceOs = '99.0';
assert(auditPhysicalDeviceReceipt(unsupportedManualInstall, { stage: 'compatibility' }).errors.some(({ code }) => code === 'TOOLCHAIN_DEVICE_OS'));
assert.equal(auditPhysicalDeviceReceipt(manualDevelopment, { stage: 'candidate' }).status, 'blocked');
const fakeUnattendedManual = structuredClone(manualDevelopment);
fakeUnattendedManual.session.unattendedRequested = true;
assert.equal(auditPhysicalDeviceReceipt(fakeUnattendedManual, { stage: 'session' }).status, 'blocked');
const manualTestFlight = structuredClone(receipt);
manualTestFlight.session = {
  lane: 'testflight-manual', unattendedRequested: false, macSleepPolicy: 'not-required',
  phoneLockPolicy: 'user-controlled', mirroringAuth: 'not-applicable',
  bootstrap: { testFlightInstalled: { status: 'passed', evidence: 'manual://installed-exact-build' } },
  completedAt: receipt.session.completedAt,
};
delete manualTestFlight.support.mirroring;
delete manualTestFlight.support.toolchain;
const manualCandidate = auditPhysicalDeviceReceipt(manualTestFlight, { stage: 'candidate' });
assert.equal(manualCandidate.status, 'passed', JSON.stringify(manualCandidate.errors));
assert.equal(manualCandidate.consumers.testFlightQa.buildNumber, 20);
const missingManualBuild = structuredClone(manualTestFlight);
delete missingManualBuild.candidate.appleBuildId;
assert.equal(auditPhysicalDeviceReceipt(missingManualBuild, { stage: 'candidate' }).status, 'blocked');
assert.equal(auditPhysicalDeviceReceipt(development, { stage: 'candidate' }).status, 'blocked');
const noDevelopmentTests = structuredClone(development);
noDevelopmentTests.tests = [];
assert.equal(auditPhysicalDeviceReceipt(noDevelopmentTests, { stage: 'session' }).status, 'blocked');
const noApplicableDevelopmentTests = structuredClone(development);
noApplicableDevelopmentTests.tests[0].status = 'not-applicable';
noApplicableDevelopmentTests.tests[0].notes = 'This scenario is outside scope.';
assert(auditPhysicalDeviceReceipt(noApplicableDevelopmentTests, { stage: 'session' }).errors.some(({ code }) => code === 'DEVELOPMENT_NOT_OBSERVED'));
const failedDevelopment = structuredClone(development);
failedDevelopment.tests[0].status = 'not_observed';
assert.equal(auditPhysicalDeviceReceipt(failedDevelopment, { stage: 'session' }).status, 'blocked');
const unknownDevelopmentIdentity = structuredClone(development);
delete unknownDevelopmentIdentity.development.sourceSnapshotSha256;
assert.equal(auditPhysicalDeviceReceipt(unknownDevelopmentIdentity, { stage: 'session' }).status, 'blocked');
result = auditPhysicalDeviceReceipt(xctest, { stage: 'candidate' });
assert.equal(result.status, 'blocked');
assert.ok(result.errors.some((item) => item.code === 'CANDIDATE_LANE'));

const waiting = structuredClone(xctest);
waiting.session.bootstrap.developerMode.status = 'awaiting-user-presence';
result = auditPhysicalDeviceReceipt(waiting, { stage: 'session' });
assert.equal(result.status, 'blocked');
assert.equal(result.blockingKind, 'awaiting-user-presence');

const consumers = physicalDeviceConsumers(
  receipt,
  'docs/testflight/device-sessions/fixture.json',
);
assert.match(consumers.testFlightQa.results[0].evidence, /#tests\/SMOKE-LAUNCH$/);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-physical-device-'));
try {
  const relative = 'docs/testflight/device-sessions/fixture.json';
  await fs.mkdir(path.join(root, path.dirname(relative)), { recursive: true });
  await fs.writeFile(path.join(root, relative), `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  result = await runApplePhysicalDeviceCommand('audit', {
    repo: root,
    receipt: relative,
    stage: 'candidate',
  });
  assert.equal(result.status, 'passed');
  assert.equal(result.receiptPath, relative);
  await assert.rejects(
    runApplePhysicalDeviceCommand('audit', {
      repo: root,
      receipt: '../outside.json',
      stage: 'candidate',
    }),
    /repository-relative child/,
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Apple physical-device receipt self-test passed.');
