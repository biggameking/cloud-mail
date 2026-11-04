import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

import { canonicalJson } from './apple-app-store-launch-format.mjs';
import {
  SOURCE_INSENSITIVE_BOUNDARIES,
  sourceInsensitivePathspecs,
} from './apple-app-store-launch-repository.mjs';
import { runGit } from './git-repository.mjs';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, checksum]);
}

function fixturePng(width, height, alpha = false) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  const channels = alpha ? 4 : 3;
  const row = Buffer.alloc(1 + width * channels);
  row[0] = 0;
  for (let offset = 1; offset < row.length; offset += channels) {
    row[offset] = 255;
    row[offset + 1] = 128;
    row[offset + 2] = 0;
    if (alpha) row[offset + 3] = 255;
  }
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

async function commitAll(repo, message) {
  await runGit(repo, ['add', '-A']);
  await runGit(repo, ['commit', '-m', message]);
}

export async function setupFixture(root) {
  await fs.mkdir(root, { recursive: true });
  await runGit(root, ['init', '--initial-branch=main']);
  await runGit(root, ['config', 'user.name', 'devrules selftest']);
  await runGit(root, ['config', 'user.email', 'devrules@example.invalid']);
  await write(path.join(root, '.gitignore'), '._*\n.DS_Store\nThumbs.db\n*.xcresult/\n');
  await write(path.join(root, 'project.yml'), `name: PixelFixture
settings:
  MARKETING_VERSION: 1.0.0
  CURRENT_PROJECT_VERSION: 1
  TARGETED_DEVICE_FAMILY: 1,2
  REVENUECAT_ENABLED: NO
targets:
  PixelFixture:
    type: application
    platform: iOS
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: com.example.pixel-fixture
        DEVELOPMENT_TEAM: TEAMFIXTURE
      configs:
        Debug:
          PRODUCT_BUNDLE_IDENTIFIER: com.example.pixel-fixture.debug
          DEVELOPMENT_TEAM: DEBUGTEAM
  IdentityLess:
    type: application
    platform: iOS
  InheritedFamily:
    type: application
    platform: iOS
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: com.example.inherited
        DEVELOPMENT_TEAM: INHERITTEAM
        TARGETED_DEVICE_FAMILY: $(inherited)
  OtherTarget:
    type: application
    platform: iOS
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: com.example.other
        DEVELOPMENT_TEAM: OTHERTEAM
`);
  await write(path.join(root, 'PixelFixture/PrivacyInfo.xcprivacy'), '<plist/>');
  await write(path.join(root, 'PixelFixture/PixelFixture.entitlements'), '<plist/>');
  await write(path.join(root, 'PixelFixture/Localizable.xcstrings'), canonicalJson({
    sourceLanguage: 'en',
    strings: { Hello: { localizations: { 'en-US': {}, 'zh-Hans': {} } } },
  }));
  await write(path.join(root, 'docs/account-data.md'), '# Account data\n');
  await write(path.join(root, 'README.md'), '# Pixel Fixture\n');
  await write(path.join(root, 'docs/design.md'), '# Design source\n');
  await write(path.join(root, 'docs/privacy.md'), '# Privacy source\n');
  await write(path.join(root, 'docs/regional-compliance.md'), '# Regional compliance\n');
  await write(path.join(root, 'docs/iap-products.json'), '{}\n');
  await write(
    path.join(root, 'devrules/memory/developer-services-inventory.json'),
    canonicalJson({
      schemaVersion: 1,
      recordType: 'developer-services-project',
      serviceBindings: [{
        bindingId: 'apple-app-store',
        provider: 'apple',
        status: 'active',
        target: {
          kind: 'apple-app',
          identifiers: [
            { kind: 'team-id', value: 'TEAMFIXTURE' },
            { kind: 'bundle-id', value: 'com.example.pixel-fixture' },
            { kind: 'app-store-connect-app-id', value: '1234567890' },
          ],
        },
      }],
    }),
  );
  await write(path.join(root, 'docs/app-store/opaque.png'), fixturePng(1320, 2868, false));
  await write(path.join(root, 'docs/app-store/alpha.png'), fixturePng(1320, 2868, true));
  await write(
    path.join(root, 'PixelFixture.xcodeproj/xcshareddata/xcschemes/PixelFixture.xcscheme'),
    '<Scheme/>\n',
  );
  await commitAll(root, 'fixture');
  return (await runGit(root, ['rev-parse', 'HEAD'])).stdout;
}

export async function setupNestedProjectFixture(root) {
  await fs.mkdir(root, { recursive: true });
  await runGit(root, ['init', '--initial-branch=main']);
  await runGit(root, ['config', 'user.name', 'devrules selftest']);
  await runGit(root, ['config', 'user.email', 'devrules@example.invalid']);
  await write(path.join(root, 'ios/PixelFixture/project.yml'), `name: PixelFixture
settings:
  MARKETING_VERSION: 1.0.0
  CURRENT_PROJECT_VERSION: 1
  TARGETED_DEVICE_FAMILY: 1,2
targets:
  PixelFixture:
    type: application
    platform: iOS
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: com.example.pixel-fixture
        DEVELOPMENT_TEAM: TEAMFIXTURE
`);
  await write(path.join(root, 'ios/PixelFixture/PrivacyInfo.xcprivacy'), '<plist/>');
  await write(path.join(root, 'ios/OtherFixture/project.yml'), `name: OtherFixture
targets:
  OtherTarget:
    type: application
    platform: iOS
`);
  await commitAll(root, 'nested fixture');
  return (await runGit(root, ['rev-parse', 'HEAD'])).stdout;
}

export async function testSourceArtifactCommitBoundary({
  root,
  inspectRepositorySnapshot,
}) {
  assert(SOURCE_INSENSITIVE_BOUNDARIES.length > 0);
  for (const boundary of SOURCE_INSENSITIVE_BOUNDARIES) {
    assert(
      ['path', 'prefix'].includes(boundary.kind),
      `${boundary.value} must declare a known boundary kind`,
    );
    assert(
      boundary.value
        && !boundary.value.startsWith('/')
        && !boundary.value.split('/').includes('..'),
      `${boundary.value} must stay repository-relative`,
    );
    assert(boundary.reason, `${boundary.value} must declare a reason`);
  }
  assert.equal(
    sourceInsensitivePathspecs().length,
    SOURCE_INSENSITIVE_BOUNDARIES.length,
    'every declared source-insensitive boundary must compile to exactly one pathspec',
  );
  assert.deepEqual(
    sourceInsensitivePathspecs([
      { kind: 'prefix', value: '../escape', reason: 'fixture' },
      { kind: 'unknown', value: 'src', reason: 'fixture' },
      { kind: 'path', value: '/etc/hosts', reason: 'fixture' },
    ]),
    [],
    'escaping, absolute, or unknown boundary entries are dropped fail-closed',
  );

  const sourceSnapshotRoot = path.join(root, 'tracked-plan-source');
  const sourceHead = await setupFixture(sourceSnapshotRoot);
  const candidatePrefix = 'docs/app-store/releases/fixture';
  const auditPrefix = 'docs/audit/fixture-full-audit';
  const trackedPlanPath = `${candidatePrefix}/launch-plan.json`;
  const generatedPrefix = `${candidatePrefix}/generated`;
  const snapshotOptions = {
    planPath: trackedPlanPath,
    generatedPrefix,
    sourceArtifactPrefix: candidatePrefix,
    sourceCommit: sourceHead,
  };

  await write(path.join(sourceSnapshotRoot, trackedPlanPath), '{}\n');
  await commitAll(sourceSnapshotRoot, 'docs: add launch plan');
  const planOnlySnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    snapshotOptions,
  );
  assert.equal(planOnlySnapshot.sourceCommitMatches, true);

  const candidateEvidencePath = `${candidatePrefix}/screenshot-capture-evidence.md`;
  await write(
    path.join(sourceSnapshotRoot, candidateEvidencePath),
    '# Candidate-bound screenshot evidence\n',
  );
  const dirtyCandidateArtifactSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    snapshotOptions,
  );
  assert.equal(dirtyCandidateArtifactSnapshot.sourceCommitMatches, true);
  assert.equal(dirtyCandidateArtifactSnapshot.clean, false);
  assert.equal(dirtyCandidateArtifactSnapshot.sourceSensitiveDirtyCount, 1);
  assert.equal(dirtyCandidateArtifactSnapshot.sourceInsensitiveDirtyCount, 0);

  await commitAll(sourceSnapshotRoot, 'docs: add candidate screenshot evidence');
  const candidateArtifactSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    snapshotOptions,
  );
  assert.equal(candidateArtifactSnapshot.sourceCommitMatches, true);

  await write(
    path.join(sourceSnapshotRoot, auditPrefix, 'README.md'),
    '# Candidate audit evidence\n',
  );
  await commitAll(sourceSnapshotRoot, 'docs: record candidate audit evidence');
  const auditEvidenceSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(
    auditEvidenceSnapshot.sourceCommitMatches,
    true,
    'committed evidence under the exact declared audit directory preserves the source boundary',
  );

  await write(
    path.join(sourceSnapshotRoot, 'devrules/always-readme.md'),
    '# Updated shared engineering context\n',
  );
  await write(
    path.join(sourceSnapshotRoot, 'AGENTS.md'),
    '# Updated Agent entry adapter\n',
  );
  await write(
    path.join(sourceSnapshotRoot, '.cursor/rules/devrules.mdc'),
    '# Updated Cursor entry adapter\n',
  );
  await commitAll(sourceSnapshotRoot, 'chore: converge devrules control plane');
  const controlPlaneSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(
    controlPlaneSnapshot.sourceCommitMatches,
    true,
    'committed devrules control-plane convergence preserves the signed product source boundary',
  );

  await write(
    path.join(sourceSnapshotRoot, 'docs/testflight/state.json'),
    '{"schemaVersion":1}\n',
  );
  await write(
    path.join(sourceSnapshotRoot, 'docs/testflight/builds/0020.md'),
    '# TestFlight Build 20\n',
  );
  await commitAll(sourceSnapshotRoot, 'docs: record TestFlight control state');
  const testFlightControlSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(
    testFlightControlSnapshot.sourceCommitMatches,
    true,
    'committed canonical TestFlight control records preserve the signed product source boundary',
  );

  await write(
    path.join(sourceSnapshotRoot, '.gitignore'),
    '.DS_Store\n',
  );
  await commitAll(sourceSnapshotRoot, 'chore: update Git hygiene');
  const gitHygieneSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(
    gitHygieneSnapshot.sourceCommitMatches,
    true,
    'committed Git ignore rules preserve the signed product source boundary',
  );

  await write(
    path.join(sourceSnapshotRoot, 'Tests/ExportRegressionTests.swift'),
    'func testDecodedExportBackground() {}\n',
  );
  await commitAll(sourceSnapshotRoot, 'test: strengthen candidate verification');
  const testEvidenceSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(
    testEvidenceSnapshot.sourceCommitMatches,
    true,
    'committed repository-root test evidence preserves the signed product source boundary',
  );

  await write(
    path.join(sourceSnapshotRoot, 'Tests/UncommittedEvidenceTests.swift'),
    'func testUncommittedEvidence() {}\n',
  );
  const dirtyTestEvidenceSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(dirtyTestEvidenceSnapshot.sourceCommitMatches, true);
  assert.equal(
    dirtyTestEvidenceSnapshot.clean,
    false,
    'a source-insensitive boundary never relaxes working-tree dirtiness',
  );
  assert.equal(
    dirtyTestEvidenceSnapshot.sourceSensitiveDirtyCount,
    0,
    'declared verification-only dirtiness is classified separately from product source',
  );
  assert.equal(dirtyTestEvidenceSnapshot.sourceInsensitiveDirtyCount, 1);
  await commitAll(sourceSnapshotRoot, 'test: commit remaining evidence fixture');

  await write(
    path.join(sourceSnapshotRoot, 'scripts/audit/candidate-check.mjs'),
    'export const candidateCheck = true;\n',
  );
  await commitAll(sourceSnapshotRoot, 'test: strengthen candidate audit tooling');
  const auditToolSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(
    auditToolSnapshot.sourceCommitMatches,
    true,
    'committed repository-root audit tooling preserves the signed product source boundary',
  );

  await write(
    path.join(sourceSnapshotRoot, 'scripts/release/package.mjs'),
    'export const packageRelease = true;\n',
  );
  await commitAll(sourceSnapshotRoot, 'build: change release packaging');
  const releaseToolSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(
    releaseToolSnapshot.sourceCommitMatches,
    false,
    'release and packaging scripts remain source-sensitive',
  );

  await write(path.join(sourceSnapshotRoot, 'README.md'), '# Changed product source\n');
  await commitAll(sourceSnapshotRoot, 'docs: change product source');
  const changedSourceSnapshot = await inspectRepositorySnapshot(
    sourceSnapshotRoot,
    {
      ...snapshotOptions,
      sourceEvidencePrefixes: [auditPrefix],
    },
  );
  assert.equal(changedSourceSnapshot.sourceCommitMatches, false);
}
