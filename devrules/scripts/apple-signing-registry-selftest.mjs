#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  appleSigningMigrationPlan,
  recommendAppleSigningAllocation,
  validateAppleSigningRegistry,
} from './devrules-lib/apple-signing-registry.mjs';
import { runAppleSigningRegistryCommand } from './devrules-lib/apple-signing-registry-command.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const CANONICAL_REGISTRY_PATH = path.join(
  TEMPLATE_ROOT,
  'registry',
  'apple-signing-records',
  'apple-xuwei-qin-yqddb7p4hc.json',
);
const EXAMPLE_REGISTRY_PATH = path.join(
  TEMPLATE_ROOT,
  'templates',
  'ops',
  'examples',
  'apple-signing-registry.json',
);

function validation(record, filePath) {
  return validateAppleSigningRegistry(record, { filePath });
}

async function main() {
  const canonicalSource = await fs.readFile(CANONICAL_REGISTRY_PATH, 'utf8').catch(() => '');
  const registryPath = canonicalSource ? CANONICAL_REGISTRY_PATH : EXAMPLE_REGISTRY_PATH;
  const registry = JSON.parse(canonicalSource || await fs.readFile(EXAMPLE_REGISTRY_PATH, 'utf8'));
  const canonicalRecord = Boolean(canonicalSource);
  const schema = JSON.parse(await fs.readFile(
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'schemas', 'apple-signing-registry.schema.json'),
    'utf8',
  ));

  assert.equal(schema.properties.recordType.const, 'apple-signing-registry');
  if (canonicalRecord) {
    assert.equal(registry.teamId, 'YQDDB7P4HC');
    assert.equal(registry.projects.filter((project) => project.locationStatus === 'local-current-device').length, 21);
    assert.equal(registry.certificates.length, 9);
    assert.equal(registry.profiles.filter((profile) => profile.status === 'active').length, 33);
    assert.deepEqual(
      registry.quotaBuckets.filter((bucket) => bucket.status === 'full').map((bucket) => [bucket.bucketId, bucket.activeCount, bucket.observedLimit]),
      [['apple-distribution', 3, 3], ['ios-distribution', 3, 3]],
    );
    assert.equal(registry.devices.filter((device) => ['primary', 'secondary'].includes(device.role)).length, 2);
    assert.equal(registry.allocationLanes.filter((lane) => lane.newProjectEligible).length, 5);
    assert.equal(registry.projectAssignments.length, registry.projects.length);
    assert.equal(
      registry.profiles.find((profile) => profile.targetRef === 'test-runner' && profile.applicationIdentifier).applicationIdentifier,
      'YQDDB7P4HC.*',
    );
  }
  const reviewProject = registry.projects.find((project) => project.lifecycle === 'app-review');
  const reviewProfile = registry.profiles.find((profile) => profile.projectRef === reviewProject.projectRef && profile.environment === 'distribution');
  const reviewCertificateId = reviewProfile.certificateIds[0];
  const temporaryDeviceRef = registry.devices.find((device) => device.role === 'temporary').deviceRef;
  const fullQuota = registry.quotaBuckets.find((bucket) => bucket.status === 'full');
  const pendingProjectRef = registry.pendingRequests[0].projectRef;
  assert.equal(registry.certificates.find((certificate) => certificate.certificateId === reviewCertificateId).action, 'freeze');
  assert.equal(
    registry.devices.find((device) => device.role === 'temporary').persistentCertificateAllowed,
    false,
  );

  const canonical = validation(registry, registryPath);
  assert.equal(canonical.valid, true, JSON.stringify(canonical.errors, null, 2));
  assert.ok(canonical.warnings.some((entry) => entry.code === 'KEY_CUSTODY_UNRESOLVED'));
  if (canonicalRecord) assert.ok(canonical.warnings.some((entry) => entry.code === 'DUPLICATE_ACTIVE_PROFILE'));

  const badQuota = structuredClone(registry);
  badQuota.quotaBuckets.find((bucket) => bucket.bucketId === fullQuota.bucketId).activeCount -= 1;
  assert.ok(validation(badQuota, registryPath).errors.some((entry) => entry.code === 'QUOTA_COUNT_MISMATCH'));

  const unsafeRevocation = structuredClone(registry);
  unsafeRevocation.certificates.find((certificate) => certificate.certificateId === reviewCertificateId).action = 'revoke-ready';
  assert.ok(validation(unsafeRevocation, registryPath).errors.some((entry) => entry.code === 'REVOKE_WITH_CONSUMERS'));

  const temporaryCustody = structuredClone(registry);
  const heldCertificate = temporaryCustody.certificates.find((certificate) => certificate.certificateId === reviewCertificateId);
  heldCertificate.keyCustody = {
    mode: 'device-keychain',
    deviceRefs: [temporaryDeviceRef],
    keychainRefs: ['temporary-signing'],
  };
  assert.ok(validation(temporaryCustody, registryPath).errors.some((entry) => entry.code === 'CERTIFICATE_ON_INELIGIBLE_DEVICE'));

  const missingFingerprint = structuredClone(registry);
  const missingFingerprintCertificate = missingFingerprint.certificates.find((certificate) => certificate.certificateId === reviewCertificateId);
  missingFingerprintCertificate.keyCustody = {
    mode: 'device-keychain',
    deviceRefs: [registry.devices.find((device) => device.role === 'primary').deviceRef],
    keychainRefs: ['release-keychain'],
  };
  delete missingFingerprintCertificate.publicFingerprint;
  assert.ok(validation(missingFingerprint, registryPath).errors.some((entry) => entry.code === 'DEVICE_KEYCHAIN_FINGERPRINT_REQUIRED'));

  const unfrozenReview = structuredClone(registry);
  unfrozenReview.constraints = unfrozenReview.constraints.filter((constraint) => constraint.type !== 'review-chain-freeze');
  assert.ok(validation(unfrozenReview, registryPath).errors.some((entry) => entry.code === 'REVIEW_CHAIN_NOT_FROZEN'));

  const partialReviewFreeze = structuredClone(registry);
  partialReviewFreeze.constraints.find((constraint) => constraint.type === 'review-chain-freeze').certificateIds = [];
  assert.ok(validation(partialReviewFreeze, registryPath).errors.some((entry) => entry.code === 'REVIEW_CERTIFICATE_NOT_FROZEN'));

  const missingCreationGate = structuredClone(registry);
  missingCreationGate.constraints = missingCreationGate.constraints.filter((constraint) => constraint.type !== 'registry-before-create');
  assert.ok(validation(missingCreationGate, registryPath).errors.some((entry) => entry.code === 'REQUIRED_SIGNING_CONSTRAINT_MISSING'));

  const mismatchedBundle = structuredClone(registry);
  mismatchedBundle.profiles.find((profile) => profile.profileRef === reviewProfile.profileRef).bundleId = 'com.example.wrong';
  assert.ok(validation(mismatchedBundle, registryPath).errors.some((entry) => entry.code === 'PROFILE_BUNDLE_NOT_OWNED'));

  const duplicateCreate = structuredClone(registry);
  duplicateCreate.quotaBuckets.find((bucket) => bucket.bucketId === fullQuota.bucketId).creationAllowed = true;
  duplicateCreate.pendingRequests[0].status = 'quota-blocked';
  assert.ok(validation(duplicateCreate, registryPath).errors.some((entry) => entry.code === 'FULL_BUCKET_CREATION_ALLOWED'));
  assert.ok(validation(duplicateCreate, registryPath).errors.some((entry) => entry.code === 'REQUEST_BLOCK_MISMATCH'));

  const plan = appleSigningMigrationPlan(registry);
  assert.equal(plan.find((phase) => phase.phase === 'release-review-freeze').status, 'blocked-by-review');
  assert.equal(plan.find((phase) => phase.phase === 'fulfill-pending-requests').status, 'complete');

  const registeredAllocation = recommendAppleSigningAllocation(registry, { projectRef: pendingProjectRef });
  assert.equal(registeredAllocation.mode, 'registered-project');
  assert.equal(registeredAllocation.assignment.distributionLaneRef, 'distribution-cloud-default');
  const newProjectAllocation = recommendAppleSigningAllocation(registry, {
    projectRef: 'future-app',
    deviceRef: 'jojonaxdemacbook-air-2-local',
  });
  assert.equal(newProjectAllocation.assignment.developmentLaneRef, 'development-primary-current');
  assert.equal(newProjectAllocation.assignment.distributionLaneRef, 'distribution-cloud-default');
  assert.deepEqual(newProjectAllocation.blockedReasons, []);
  const otherMacAllocation = recommendAppleSigningAllocation(registry, {
    projectRef: 'future-other-app',
    deviceRef: 'qins-macbook-air-local',
  });
  assert.equal(otherMacAllocation.assignment.developmentLaneRef, 'development-primary-qin');
  assert.equal(otherMacAllocation.assignment.distributionLaneRef, 'distribution-cloud-default');
  assert.deepEqual(otherMacAllocation.blockedReasons, []);
  const temporaryAllocation = recommendAppleSigningAllocation(registry, {
    projectRef: 'future-temp-app',
    deviceRef: temporaryDeviceRef,
  });
  assert.equal(temporaryAllocation.assignment, null);
  assert.ok(temporaryAllocation.blockedReasons.some((reason) => reason.includes('persistent development identity')));

  const commandValidation = await runAppleSigningRegistryCommand('validate', {
    file: registryPath,
  }, { registryRoot: TEMPLATE_ROOT });
  assert.equal(commandValidation.status, 'pass-with-warnings');
  assert.equal(commandValidation.summary.errors, 0);

  const strictValidation = await runAppleSigningRegistryCommand('validate', {
    file: registryPath,
    strict: true,
  }, { registryRoot: TEMPLATE_ROOT });
  assert.equal(strictValidation.status, 'fail');

  const invalidRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apple-signing-registry-invalid-'));
  try {
    const invalidPath = path.join(invalidRoot, 'invalid.json');
    await fs.writeFile(invalidPath, JSON.stringify({ schemaVersion: 1, recordType: 'apple-signing-registry' }));
    const invalidInspection = await runAppleSigningRegistryCommand('inspect', {
      file: invalidPath,
      project: 'missing-project',
    }, { registryRoot: TEMPLATE_ROOT });
    assert.equal(invalidInspection.status, 'fail');
    assert.equal(invalidInspection.records[0].summary.projects, 0);
  } finally {
    await fs.rm(invalidRoot, { recursive: true, force: true });
  }

  const inspection = await runAppleSigningRegistryCommand('inspect', {
    file: registryPath,
    certificate: reviewCertificateId,
  }, { registryRoot: TEMPLATE_ROOT });
  assert.equal(inspection.records[0].selection.certificate.action, 'freeze');
  assert.equal(inspection.records[0].selection.profiles.length, registry.profiles.filter((profile) => profile.certificateIds.includes(reviewCertificateId)).length);

  const cli = spawnSync(process.execPath, [
    path.join(TEMPLATE_ROOT, 'scripts', 'devrules.mjs'),
    'apple',
    'signing-registry',
    'inspect',
    '--file',
    registryPath,
    '--project',
    pendingProjectRef,
    '--json',
  ], { cwd: TEMPLATE_ROOT, encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr || cli.stdout);
  const cliResult = JSON.parse(cli.stdout);
  assert.equal(cliResult.records[0].selection.project.projectRef, pendingProjectRef);
  assert.equal(cliResult.records[0].selection.assignment.distributionLaneRef, 'distribution-cloud-default');

  const allocateCli = spawnSync(process.execPath, [
    path.join(TEMPLATE_ROOT, 'scripts', 'devrules.mjs'),
    'apple',
    'signing-registry',
    'allocate',
    '--file',
    registryPath,
    '--project',
    'future-app',
    '--device',
    'jojonaxdemacbook-air-2-local',
    '--json',
  ], { cwd: TEMPLATE_ROOT, encoding: 'utf8' });
  assert.equal(allocateCli.status, 0, allocateCli.stderr || allocateCli.stdout);
  assert.equal(JSON.parse(allocateCli.stdout).records[0].recommendation.assignment.distributionLaneRef, 'distribution-cloud-default');

  const localSigning = await fs.readFile(path.join(TEMPLATE_ROOT, 'templates', 'ops', 'apple-local-signing.md'), 'utf8');
  const workflow = await fs.readFile(path.join(TEMPLATE_ROOT, 'workflows', 'apple-developer-api-automation.md'), 'utf8');
  assert.match(localSigning, /Team-scoped quota objects/);
  assert.match(localSigning, /one Apple Development identity to each approved primary Mac/);
  assert.match(localSigning, /temporary Mac[\s\S]*does not create or retain a persistent/);
  assert.match(localSigning, /project under App Review freezes/);
  assert.match(workflow, /Certificate And Profile Change Gate/);
  assert.match(workflow, /CoreDevice pairing identifier[\s\S]*`ProvisionedDevices`[\s\S]*complete UDID set must equal the signed set/);
  assert.match(workflow, /forgotten signing-keychain password is not a retry loop/);
}

main().then(
  () => console.log('apple-signing-registry selftest passed'),
  (error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  },
);
