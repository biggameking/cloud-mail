#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runAppleSigningArtifactCommand } from './devrules-lib/apple-signing-artifact-command.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'apple-signing-artifact-'));
const downloads = path.join(root, 'Downloads');
const secureRoot = path.join(root, 'secure');
const profilesDirectory = path.join(root, 'profiles');
const registryRoot = path.join(root, 'registry-root');
const registryDirectory = path.join(registryRoot, 'registry', 'apple-signing-records');
await fs.mkdir(downloads);
await fs.mkdir(registryDirectory, { recursive: true });
const registryRecord = JSON.parse(await fs.readFile(new URL('../templates/ops/examples/apple-signing-registry.json', import.meta.url), 'utf8'));
registryRecord.teamId = 'ABCDEFGHIJ';
const registeredCertificate = registryRecord.certificates.find((entry) => entry.certificateId === 'EXAMPLEDEV');
assert.ok(registeredCertificate);
registeredCertificate.certificateId = 'KLMNOPQRST';
registeredCertificate.serialNumber = '0123456789ABCDEF';
registeredCertificate.publicFingerprint = '0123456789ABCDEF0123456789ABCDEF01234567';
for (const lane of registryRecord.allocationLanes) {
  lane.certificateIds = lane.certificateIds.map((certificateId) => certificateId === 'EXAMPLEDEV' ? 'KLMNOPQRST' : certificateId);
}
await fs.writeFile(path.join(registryDirectory, 'apple-test-team.json'), JSON.stringify(registryRecord, null, 2));
const uuid = '11111111-2222-4333-8444-555555555555';
const decodeProfile = async () => ({ uuid, name: 'Test Development Profile' });

const source = path.join(downloads, 'Test.mobileprovision');
await fs.writeFile(source, 'profile-one');
const ready = await runAppleSigningArtifactCommand('install', {
  source,
  project: 'test-project',
  root: secureRoot,
  'profiles-dir': profilesDirectory,
}, { decodeProfile });
assert.equal(ready.status, 'ready');
assert.equal(await fs.readFile(source, 'utf8'), 'profile-one');
await assert.rejects(fs.stat(secureRoot), { code: 'ENOENT' });

const applied = await runAppleSigningArtifactCommand('install', {
  source,
  project: 'test-project',
  root: secureRoot,
  'profiles-dir': profilesDirectory,
  apply: true,
}, { decodeProfile });
assert.equal(applied.status, 'applied');
assert.equal(applied.duplicate, false);
await assert.rejects(fs.stat(source), { code: 'ENOENT' });
assert.equal(await fs.readFile(applied.archivePath, 'utf8'), 'profile-one');
assert.equal(await fs.readFile(applied.installedPath, 'utf8'), 'profile-one');
assert.equal((await fs.stat(applied.archivePath)).mode & 0o777, 0o600);
assert.equal((await fs.stat(applied.installedPath)).mode & 0o777, 0o600);
assert.equal((await fs.stat(secureRoot)).mode & 0o777, 0o700);
await assert.rejects(
  runAppleSigningArtifactCommand('install', {
    source: applied.archivePath,
    project: 'test-project',
    root: secureRoot,
    'profiles-dir': profilesDirectory,
  }, { decodeProfile }),
  /already inside the protected/,
);

const archiveOnlyUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const archiveOnlySource = path.join(downloads, 'Historical.mobileprovision');
await fs.writeFile(archiveOnlySource, 'historical-profile');
const archiveOnly = await runAppleSigningArtifactCommand('install', {
  source: archiveOnlySource,
  project: 'test-project',
  root: secureRoot,
  'profiles-dir': profilesDirectory,
  'archive-only': true,
  apply: true,
}, { decodeProfile: async () => ({ uuid: archiveOnlyUuid, name: 'Historical' }) });
assert.equal(archiveOnly.archiveOnly, true);
assert.equal(archiveOnly.installedPath, null);
assert.equal(await fs.readFile(archiveOnly.archivePath, 'utf8'), 'historical-profile');
await assert.rejects(fs.stat(path.join(profilesDirectory, `${archiveOnlyUuid}.mobileprovision`)), { code: 'ENOENT' });

const duplicate = path.join(downloads, 'Test (1).mobileprovision');
await fs.writeFile(duplicate, 'profile-one');
const duplicateResult = await runAppleSigningArtifactCommand('install', {
  source: duplicate,
  project: 'test-project',
  root: secureRoot,
  'profiles-dir': profilesDirectory,
  apply: true,
}, { decodeProfile });
assert.equal(duplicateResult.duplicate, true);
assert.match(duplicateResult.archivePath, /\/duplicates\//);
assert.equal(await fs.readFile(duplicateResult.archivePath, 'utf8'), 'profile-one');
await assert.rejects(fs.stat(duplicate), { code: 'ENOENT' });

const certificateSource = path.join(downloads, 'development.cer');
await fs.writeFile(certificateSource, 'public-certificate');
const inspectCertificate = async () => ({
  teamId: 'ABCDEFGHIJ',
  certificateId: 'KLMNOPQRST',
  serialNumber: '0123456789ABCDEF',
  fingerprint: '0123456789ABCDEF0123456789ABCDEF01234567',
});
const certificateReady = await runAppleSigningArtifactCommand('archive-certificate', {
  source: certificateSource,
  team: 'ABCDEFGHIJ',
  'certificate-id': 'KLMNOPQRST',
  root: secureRoot,
}, { inspectCertificate, registryRoot });
assert.equal(certificateReady.status, 'ready');
assert.equal(certificateReady.registryMatched, true);
assert.equal(certificateReady.registryMatchReason, 'registry-identity-match');
assert.equal(await fs.readFile(certificateSource, 'utf8'), 'public-certificate');
const certificateApplied = await runAppleSigningArtifactCommand('archive-certificate', {
  source: certificateSource,
  team: 'ABCDEFGHIJ',
  'certificate-id': 'KLMNOPQRST',
  root: secureRoot,
  apply: true,
}, { inspectCertificate, registryRoot });
assert.equal(certificateApplied.status, 'applied');
assert.equal(certificateApplied.registryMatched, true);
assert.equal(await fs.readFile(certificateApplied.archivePath, 'utf8'), 'public-certificate');
assert.equal((await fs.stat(certificateApplied.archivePath)).mode & 0o777, 0o600);
await assert.rejects(fs.stat(certificateSource), { code: 'ENOENT' });

const certificateDuplicate = path.join(downloads, 'development-copy.cer');
await fs.writeFile(certificateDuplicate, 'public-certificate');
const certificateDuplicateResult = await runAppleSigningArtifactCommand('archive-certificate', {
  source: certificateDuplicate,
  team: 'ABCDEFGHIJ',
  'certificate-id': 'KLMNOPQRST',
  root: secureRoot,
  apply: true,
}, { inspectCertificate, registryRoot });
assert.equal(certificateDuplicateResult.duplicate, true);
assert.match(certificateDuplicateResult.archivePath, /\/duplicates\//);
const mismatchedCertificate = path.join(downloads, 'mismatch.cer');
await fs.writeFile(mismatchedCertificate, 'public-certificate');
await assert.rejects(
  runAppleSigningArtifactCommand('archive-certificate', {
    source: mismatchedCertificate,
    team: 'ABCDEFGHIJ',
    'certificate-id': 'KLMNOPQRST',
    root: secureRoot,
  }, { inspectCertificate: async () => ({ ...await inspectCertificate(), teamId: 'ZZZZZZZZZZ' }) }),
  /Team ID does not match/,
);
await fs.unlink(mismatchedCertificate);

const registryMismatchSource = path.join(downloads, 'registry-mismatch.cer');
await fs.writeFile(registryMismatchSource, 'public-certificate-with-unregistered-fingerprint');
const registryMismatch = await runAppleSigningArtifactCommand('archive-certificate', {
  source: registryMismatchSource,
  team: 'ABCDEFGHIJ',
  'certificate-id': 'KLMNOPQRST',
  root: secureRoot,
  apply: true,
}, { registryRoot, inspectCertificate: async () => ({
  ...await inspectCertificate(),
  fingerprint: 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF',
}) });
assert.equal(registryMismatch.registryMatched, false);
assert.equal(registryMismatch.registryMatchReason, 'certificate-identity-mismatch');
assert.match(registryMismatch.archivePath, /certificates\/unresolved\/KLMNOPQRST\.cer/);
await assert.rejects(fs.stat(registryMismatchSource), { code: 'ENOENT' });

const unresolvedCertificate = path.join(downloads, 'unresolved.cer');
await fs.writeFile(unresolvedCertificate, 'unresolved-public-certificate');
const unresolvedCertificateResult = await runAppleSigningArtifactCommand('archive-certificate', {
  source: unresolvedCertificate,
  team: 'ABCDEFGHIJ',
  'certificate-id': 'UVWXYZ1234',
  root: secureRoot,
  unverified: true,
  apply: true,
}, { inspectCertificate: async () => ({
  teamId: 'ABCDEFGHIJ',
  certificateId: 'UVWXYZ1234',
  serialNumber: 'ABCDEF0123456789',
  fingerprint: '89ABCDEF0123456789ABCDEF0123456789ABCDEF',
}) });
assert.equal(unresolvedCertificateResult.registryMatched, false);
assert.equal(unresolvedCertificateResult.registryMatchReason, 'explicitly-unverified');
assert.match(unresolvedCertificateResult.archivePath, /certificates\/unresolved\/UVWXYZ1234\.cer/);

const missingRegistrySource = path.join(downloads, 'missing-registry.cer');
await fs.writeFile(missingRegistrySource, 'public-certificate-without-registry');
const missingRegistry = await runAppleSigningArtifactCommand('archive-certificate', {
  source: missingRegistrySource,
  team: 'ABCDEFGHIJ',
  'certificate-id': 'MISS123456',
  root: secureRoot,
  apply: true,
}, { registryRoot: path.join(root, 'missing-registry'), inspectCertificate: async () => ({
  ...await inspectCertificate(),
  certificateId: 'MISS123456',
}) });
assert.equal(missingRegistry.registryMatched, false);
assert.equal(missingRegistry.registryMatchReason, 'team-not-registered');
assert.match(missingRegistry.archivePath, /certificates\/unresolved\/MISS123456\.cer/);

const privateBundle = path.join(downloads, 'signing.p12');
await fs.writeFile(privateBundle, 'opaque-private-key-bundle');
const privateReady = await runAppleSigningArtifactCommand('quarantine-private-key', {
  source: privateBundle,
  team: 'ABCDEFGHIJ',
  root: secureRoot,
});
assert.equal(privateReady.status, 'ready');
assert.equal(privateReady.identityVerified, false);
assert.equal(Object.hasOwn(privateReady, 'sourceHash'), false);
const privateApplied = await runAppleSigningArtifactCommand('quarantine-private-key', {
  source: privateBundle,
  team: 'ABCDEFGHIJ',
  root: secureRoot,
  apply: true,
});
assert.equal(privateApplied.status, 'applied');
assert.equal(privateApplied.identityVerified, false);
assert.match(privateApplied.quarantinePath, /private-key-recovery\/unverified/);
assert.equal((await fs.stat(privateApplied.quarantinePath)).mode & 0o777, 0o600);
await assert.rejects(fs.stat(privateBundle), { code: 'ENOENT' });

const apiPrivateKey = path.join(downloads, 'AuthKey_1234567890.p8');
await fs.writeFile(apiPrivateKey, 'opaque-api-private-key');
const apiPrivateApplied = await runAppleSigningArtifactCommand('quarantine-api-key', {
  source: apiPrivateKey,
  'key-id': '1234567890',
  root: secureRoot,
  apply: true,
});
assert.equal(apiPrivateApplied.status, 'applied');
assert.equal(apiPrivateApplied.identityVerified, false);
assert.equal(apiPrivateApplied.recoveryStateAdvanced, false);
assert.equal(Object.hasOwn(apiPrivateApplied, 'sourceHash'), false);
assert.match(apiPrivateApplied.quarantinePath, /api-key-recovery\/unverified\/AuthKey_1234567890\.p8/);
assert.equal((await fs.stat(apiPrivateApplied.quarantinePath)).mode & 0o777, 0o600);
await assert.rejects(fs.stat(apiPrivateKey), { code: 'ENOENT' });

assert.equal((await runAppleSigningArtifactCommand('audit', { downloads })).status, 'pass');
await fs.writeFile(path.join(downloads, 'residue.mobileprovision'), 'leftover');
await fs.writeFile(path.join(downloads, 'residue.provisionprofile'), 'leftover');
await fs.writeFile(path.join(downloads, 'residue.cer'), 'leftover');
await fs.writeFile(path.join(downloads, 'residue.crt'), 'leftover');
await fs.writeFile(path.join(downloads, 'residue.der'), 'leftover');
await fs.writeFile(path.join(downloads, 'residue.p12'), 'leftover');
await fs.writeFile(path.join(downloads, 'residue.pfx'), 'leftover');
await fs.writeFile(path.join(downloads, 'AuthKey_TEST.p8'), 'leftover');
await fs.symlink(path.join(root, 'not-a-signing-artifact'), path.join(downloads, 'linked.p12'));
const failedAudit = await runAppleSigningArtifactCommand('audit', { downloads });
assert.equal(failedAudit.status, 'fail');
assert.deepEqual(failedAudit.files, ['AuthKey_TEST.p8', 'linked.p12', 'residue.cer', 'residue.crt', 'residue.der', 'residue.mobileprovision', 'residue.p12', 'residue.pfx', 'residue.provisionprofile']);
await fs.unlink(path.join(downloads, 'residue.provisionprofile'));
await fs.unlink(path.join(downloads, 'residue.cer'));
await fs.unlink(path.join(downloads, 'residue.crt'));
await fs.unlink(path.join(downloads, 'residue.der'));
await fs.unlink(path.join(downloads, 'residue.p12'));
await fs.unlink(path.join(downloads, 'residue.pfx'));
await fs.unlink(path.join(downloads, 'AuthKey_TEST.p8'));
await fs.unlink(path.join(downloads, 'linked.p12'));

const conflictingSource = path.join(downloads, 'conflict.mobileprovision');
await fs.writeFile(conflictingSource, 'new-profile-bytes');
await assert.rejects(
  runAppleSigningArtifactCommand('install', {
    source: conflictingSource,
    project: 'test-project',
    root: secureRoot,
    'profiles-dir': profilesDirectory,
    apply: true,
  }, { decodeProfile }),
  /different bytes/,
);
assert.equal(await fs.readFile(conflictingSource, 'utf8'), 'new-profile-bytes');
await assert.rejects(
  runAppleSigningArtifactCommand('install', {
    source: conflictingSource,
    project: '../escape',
    root: secureRoot,
    'profiles-dir': profilesDirectory,
  }, { decodeProfile }),
  /safe lowercase/,
);

await fs.rm(root, { recursive: true, force: true });
console.log('Apple signing artifact selftest passed.');
