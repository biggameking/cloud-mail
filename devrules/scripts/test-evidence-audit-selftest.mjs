#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  ProjectTestCompatibilityError,
  TestEvidenceManifestError,
  assertProjectTestInventoriesCompatible,
  auditProjectTestEvidence,
  captureProjectTestInventory,
  compareProjectTestInventories,
  formatTestEvidenceAudit,
  loadTestEvidenceManifest,
} from './devrules-lib/test-evidence-audit.mjs';

async function write(root, relativePath, content) {
  const destination = path.join(root, ...relativePath.split('/'));
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, content);
}

async function withRepository(run) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-test-evidence-'));
  try {
    await run(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

await withRepository(async (repo) => {
  await write(repo, 'tests/legacy.test.mjs', "import assert from 'node:assert/strict';\nassert.equal(1 + 1, 2);\n");
  await write(repo, 'tests/cases.json', '{"case":"legacy"}\n');
  await write(repo, 'tests/__snapshots__/legacy.snap', 'snapshot-v1\n');
  await write(repo, 'tests/golden/output.txt', 'golden-v1\n');
  await write(repo, 'vitest.config.mjs', 'export default {};\n');
  await write(repo, 'package.json', '{"scripts":{"test":"node --test"}}\n');
  await write(repo, 'node_modules/pkg/tests/vendor.test.mjs', 'throw new Error("must be excluded");\n');
  await write(repo, 'dist/generated.test.mjs', 'throw new Error("must be excluded");\n');

  const inventory = await captureProjectTestInventory(repo);
  assert.equal(inventory.summary.testCount, 1);
  assert.equal(inventory.summary.snapshotCount, 1);
  assert.equal(inventory.summary.goldenCount, 1);
  assert.equal(inventory.summary.fixtureCount, 1);
  assert.equal(inventory.summary.configCount, 2);
  assert.equal(inventory.assets.some((asset) => asset.path.startsWith('node_modules/')), false);
  assert.equal(inventory.assets.some((asset) => asset.path.startsWith('dist/')), false);

  const audit = await auditProjectTestEvidence(repo, {
    inventory,
    generatedAt: '2026-09-04T00:00:00.000Z',
  });
  assert.equal(audit.status, 'review');
  assert.equal(audit.summary.classifications['legacy-unreviewed'], 1);
  assert.equal(audit.issues.some((entry) => entry.code === 'legacy-test-unreviewed'), true);
  assert.match(formatTestEvidenceAudit(audit), /TEST EVIDENCE REVIEW/);
});

await withRepository(async (repo) => {
  await write(repo, 'devrules/template.json', '{"version":"fixture"}\n');
  await write(repo, 'devrules/scripts/template-selftest.mjs', 'throw new Error("managed template test must be excluded");\n');
  await write(repo, 'src/value.test.mjs', "test('value', () => {});\n");
  const inventory = await captureProjectTestInventory(repo);
  assert.equal(inventory.summary.testCount, 1);
  assert.deepEqual(inventory.managedRoots, ['devrules']);
  assert.equal(inventory.assets.some((asset) => asset.path.startsWith('devrules/')), false);
});

await withRepository(async (repo) => {
  await write(repo, 'tests/current.test.mjs', 'current test\n');
  await write(repo, 'releases/v1/tests/history.test.mjs', 'release copy\n');
  await write(repo, '.devrules-source-journal/device/checkpoint/files/tests/saved.test.mjs', 'checkpoint copy\n');
  const generic = await captureProjectTestInventory(repo);
  assert.equal(generic.summary.testCount, 3, 'generic project tests remain visible');
  await write(repo, 'template.json', JSON.stringify({templateId:'jojonax/devrules',sourceRepository:'https://github.com/biggameking/devrules'}));
  const source = await captureProjectTestInventory(repo);
  assert.deepEqual(source.assets.map(a => a.path), ['tests/current.test.mjs']);
  await write(repo, 'template.json', JSON.stringify({templateId:'another/template',sourceRepository:'https://github.com/biggameking/devrules'}));
  assert.equal((await captureProjectTestInventory(repo)).summary.testCount, 3, 'unrecognized identity grants no exclusion');
});

await withRepository(async (repo) => {
  await write(repo, 'scripts/test-evidence-audit.mjs', "export const commandName = 'test-evidence-audit';\n");
  await write(repo, 'tests/string-fixture.test.mjs', [
    "const fixture = \"test.only('fixture', () => {})\";",
    "// test.skip('comment', () => {});",
    "test('real test', () => { void fixture; });",
    '',
  ].join('\n'));
  const inventory = await captureProjectTestInventory(repo);
  assert.deepEqual(
    inventory.assets.filter((asset) => asset.category === 'test').map((asset) => asset.path),
    ['tests/string-fixture.test.mjs'],
  );
  assert.deepEqual(inventory.assets[0].disabledMarkers, []);
});

await withRepository(async (repo) => {
  await write(repo, 'tests/qualified.test.mjs', "test('qualified', () => {});\n");
  await write(repo, 'tests/high-risk.test.mjs', "test.only('high risk', () => {});\n");
  await write(repo, '.devrules/test-evidence.json', `${JSON.stringify({
    schemaVersion: 1,
    recordType: 'devrules-test-evidence',
    tests: [
      {
        match: 'tests/qualified.test.mjs',
        risk: 'medium',
        claim: 'The public result preserves the selected value.',
        targetFailure: 'A regression returns a different selected value.',
        oracle: { source: 'published contract fixture', independence: 'The expected value is authored outside the implementation.' },
        observationBoundary: 'Observe the public return value only.',
        challenge: 'Inject an implementation result that differs from the fixture.',
        limitations: ['Does not cover rendering.'],
      },
      {
        match: 'tests/high-risk.test.mjs',
        risk: 'high',
        claim: 'A privileged write is denied without authority.',
        targetFailure: 'The write succeeds without authority.',
        oracle: 'The authorization contract requires denial.',
        observationBoundary: 'Observe the persisted state and denial receipt.',
      },
    ],
  }, null, 2)}\n`);

  const audit = await auditProjectTestEvidence(repo, {
    changedPaths: ['tests/qualified.test.mjs', 'tests/high-risk.test.mjs'],
    generatedAt: '2026-09-04T00:00:00.000Z',
  });
  const qualified = audit.tests.find((entry) => entry.path === 'tests/qualified.test.mjs');
  const highRisk = audit.tests.find((entry) => entry.path === 'tests/high-risk.test.mjs');
  assert.equal(qualified.classification, 'challenged');
  assert.equal(qualified.oracleIndependent, true);
  assert.equal(highRisk.classification, 'behavior-qualified');
  assert.equal(audit.issues.some((entry) => entry.code === 'high-risk-test-unchallenged'), true);
  assert.equal(audit.issues.some((entry) => entry.code === 'oracle-independence-unproven'), true);
  assert.equal(audit.issues.some((entry) => entry.code === 'changed-test-disabled'), true);
  assert.equal(audit.status, 'blocked');
});

await withRepository(async (repo) => {
  await write(repo, 'tests/new.test.mjs', "test('new', () => {});\n");
  const audit = await auditProjectTestEvidence(repo, { changedPaths: ['tests/new.test.mjs'] });
  assert.equal(audit.status, 'blocked');
  assert.equal(audit.issues.some((entry) => entry.code === 'changed-test-missing-evidence'), true);
});

await withRepository(async (repo) => {
  await write(repo, 'tests/versioned.test.mjs', "test('versioned', () => {});\n");
  await write(repo, '.devrules/test-evidence.json', '{"schemaVersion":2,"recordType":"devrules-test-evidence","tests":[]}\n');
  await assert.rejects(
    auditProjectTestEvidence(repo),
    (error) => error instanceof TestEvidenceManifestError && error.code === 'future-test-evidence-schema',
  );
});

await withRepository(async (repo) => {
  await write(repo, 'tests/compatibility.test.mjs', "test('compatibility', () => {});\n");
  await write(repo, 'tests/__snapshots__/compatibility.snap', 'before\n');
  const before = await captureProjectTestInventory(repo);
  const unchanged = await captureProjectTestInventory(repo);
  assert.equal(assertProjectTestInventoriesCompatible(before, unchanged).status, 'compatible');

  await write(repo, 'tests/__snapshots__/compatibility.snap', 'after\n');
  await write(repo, 'tests/new-fixture.json', '{"new":true}\n');
  const after = await captureProjectTestInventory(repo);
  const comparison = compareProjectTestInventories(before, after);
  assert.equal(comparison.status, 'drift');
  assert.equal(comparison.summary.addedCount, 1);
  assert.equal(comparison.summary.modifiedCount, 1);
  assert.throws(
    () => assertProjectTestInventoriesCompatible(before, after),
    (error) => error instanceof ProjectTestCompatibilityError && error.code === 'project-test-asset-drift',
  );
});

await withRepository(async (repo) => {
  await write(repo, 'outside.json', '{"schemaVersion":1,"recordType":"devrules-test-evidence","tests":[]}\n');
  await assert.rejects(
    loadTestEvidenceManifest(repo, { manifestPath: '../outside.json' }),
    (error) => error instanceof TestEvidenceManifestError && error.code === 'unsafe-test-evidence-manifest-path',
  );
  await fs.mkdir(path.join(repo, '.devrules'), { recursive: true });
  const outside = path.join(repo, 'outside.json');
  const link = path.join(repo, '.devrules', 'test-evidence.json');
  try {
    await fs.symlink(outside, link);
    await assert.rejects(
      loadTestEvidenceManifest(repo),
      (error) => error instanceof TestEvidenceManifestError && error.code === 'unsafe-test-evidence-manifest-file',
    );
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error?.code)) throw error;
  }
});

console.log('test evidence audit selftest: PASS');
