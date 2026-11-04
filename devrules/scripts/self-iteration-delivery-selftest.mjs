#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  governanceDelta,
  pathClaimCovers,
  runCli,
  validateChangedPathCoverage,
  validateDeliveryManifest,
  validateDeliveryManifestFile,
  validateSourceIdentity,
} from './self-iteration-delivery.mjs';

import { baseManifest, report, withBundle } from './self-iteration-delivery-test-support.mjs';

withBundle(({ directory }) => {
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.summary.schemaVersion, 2);
  assert.equal(result.summary.decisions, 2);
  assert.equal(result.summary.requirements, 1);
});

withBundle(({ directory, manifest }) => {
  manifest.schemaVersion = 1;
  delete manifest.requirementLineage;
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(directory, 'report.md'), report(manifest));
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.summary.schemaVersion, 1);
  assert.equal(result.summary.decisions, 0);
});

withBundle(({ directory, manifest }) => {
  delete manifest.requirementLineage;
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ field }) => field === 'requirementLineage'));
});

// Schema-v3 coverage — the experience gate and the guard against a version bump
// weakening lineage — lives in `self-iteration-delivery-experience-selftest.mjs`.

withBundle(({ directory, manifest }) => {
  manifest.requirementLineage.rawTranscript = 'private transcript';
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ field }) => field === 'requirementLineage.rawTranscript'));
});

withBundle(({ directory, manifest }) => {
  manifest.requirementLineage.requirements[0].decisionIds = ['DEC-MISSING'];
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ message }) => message.includes('unknown decision id DEC-MISSING')));
});

withBundle(({ directory, manifest }) => {
  manifest.requirementLineage.requirements[0].acceptanceCriterionIds = ['AC-MISSING'];
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ message }) => message.includes('unknown acceptance criterion AC-MISSING')));
  assert.ok(result.errors.some(({ message }) => message.includes('does not map acceptance criterion AC-STRUCTURE')));
});

withBundle(({ directory, manifest }) => {
  manifest.requirementLineage.requirements[0].validationIds = ['VAL-MISSING'];
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ message }) => message.includes('unknown validation id VAL-MISSING')));
  assert.ok(result.errors.some(({ message }) => message.includes('does not map validation VAL-STRUCTURE')));
});

withBundle(({ directory, manifest }) => {
  manifest.scope.changedPaths.push('src/unexplained.mjs');
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ message }) => message.includes('does not explain declared changed path src/unexplained.mjs')));
});

withBundle(({ directory, manifest }) => {
  manifest.requirementLineage.decisions[0].stage = 'validation';
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ message }) => message.includes('intake or framing decision')));
});

withBundle(({ directory, manifest }) => {
  fs.writeFileSync(path.join(directory, 'report.md'), report(manifest).replace('- `REQ-FIXTURE`\n', ''));
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ message }) => message.includes('does not mention requirement REQ-FIXTURE')));
});

withBundle(({ directory, manifest }) => {
  manifest.source.headCommit = '1234567';
  manifest.source.acceptanceOnlyPaths = [
    'delivery/changes/fixture-cloud-delivery/**',
  ];
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  let result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, true, JSON.stringify(result.errors));

  delete manifest.source.headCommit;
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ field, message }) => (
    field === 'source.acceptanceOnlyPaths' && message.includes('requires source.headCommit')
  )));
});

withBundle(({ directory, manifest }) => {
  manifest.status = 'locally-accepted';
  manifest.localAcceptance.status = 'pass';
  manifest.localAcceptance.evidenceRefs = ['local:test'];
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ field, message }) => field === 'status' && message.includes('blocking local validation')));
});

for (const gate of ['stage-boundary', 'target-release', 'production-release', 'local-merge', 'none', undefined]) {
  withBundle(({ directory, manifest }) => {
    manifest.status = 'locally-accepted';
    manifest.localAcceptance.status = 'pass';
    manifest.localAcceptance.evidenceRefs = ['local:test'];
    Object.assign(manifest.validation.deferred[0], { blocking: gate === 'local-merge', requiredBefore: gate });
    if (gate === 'target-release') manifest.validation.deferred[0].target = 'fixture-runtime';
    const validate = () => validateDeliveryManifest(manifest, { manifestPath: path.join(directory, 'manifest.json') });
    const result = validate();
    const later = ['stage-boundary', 'target-release', 'production-release'].includes(gate);
    assert.equal(result.ok, later, JSON.stringify(result.errors));
    if (later) {
      assert.ok(result.warnings.some(({ message }) => message.includes('AC-LOCAL remains deferred')));
      manifest.acceptanceCriteria[1].validationIds.push('UNKNOWN');
      assert.equal(validate().ok, false, 'unknown proof cannot become accepted');
      manifest.acceptanceCriteria[1].validationIds.pop();
      manifest.acceptanceCriteria[1].validationIds.push('VAL-STRUCTURE');
      manifest.validation.executed[0].result = 'fail';
      assert.equal(validate().ok, false, 'failed evidence remains blocking');
      manifest.validation.executed[0].result = 'pass';
      manifest.acceptanceCriteria[1].status = 'verified';
      assert.equal(validate().ok, false, 'later evidence cannot be claimed verified');
      manifest.acceptanceCriteria[1].status = 'deferred';
      manifest.status = 'cloud-validated';
      assert.equal(validate().ok, false, 'cloud-validated still promises all criteria proven');
    }
  });
}

withBundle(({ directory, manifest }) => {
  manifest.status = 'cloud-validated';
  manifest.validation.executed[0].result = 'fail';
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ field }) => field === 'acceptanceCriteria[0]'));
  assert.ok(result.errors.some(({ field }) => field === 'status'));
});

withBundle(({ directory, manifest }) => {
  manifest.acceptanceCriteria[0].validationIds = ['MISSING'];
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ message }) => message.includes('unknown validation id')));
});

withBundle(({ directory }) => {
  fs.writeFileSync(path.join(directory, 'report.md'), '# Change Delivery Report\n');
  const result = validateDeliveryManifestFile(path.join(directory, 'manifest.json'));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(({ message }) => message.includes('missing required heading')));
});

assert.equal(pathClaimCovers('src/feature.mjs', 'src/feature.mjs'), true);
assert.equal(pathClaimCovers('src/**', 'src/nested/feature.mjs'), true);
assert.equal(pathClaimCovers('src/a.mjs', 'src/b.mjs'), false);

const directErrors = validateDeliveryManifest({ schemaVersion: 1 }, { manifestPath: '/tmp/manifest.json' });
assert.equal(directErrors.ok, false);
assert.ok(directErrors.errors.length > 5);

{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-delivery-init-'));
  try {
    const payload = runCli([
      'init',
      '--root', root,
      '--change-id', 'generated-fixture',
      '--title', 'Generated fixture',
      '--source-mode', 'cloud',
      '--base-ref', 'main',
      '--base-commit', 'abcdef1',
      '--head-ref', 'feat/generated',
      '--json',
    ], root);
    assert.equal(payload.ok, true);
    const generated = JSON.parse(fs.readFileSync(payload.manifestPath, 'utf8'));
    assert.equal(generated.schemaVersion, 3);
    assert.equal(generated.requirementLineage.decisions.length, 2);
    assert.equal(generated.requirementLineage.requirements.length, 1);
    assert.equal(generated.experience.outcome, 'none');
    assert.deepEqual(generated.experience.lessons, []);
    const result = validateDeliveryManifestFile(payload.manifestPath);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.summary.experienceOutcome, 'none');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

assert.throws(
  () => runCli(['validate', '--require-exact-identity'], process.cwd()),
  /requires --base-ref/,
);

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function writeBundle(root, changedPaths, changeId = 'coverage-fixture') {
  const directory = path.join(root, 'delivery', 'changes', changeId);
  fs.mkdirSync(directory, { recursive: true });
  const manifest = baseManifest();
  manifest.changeId = changeId;
  manifest.scope.changedPaths = changedPaths;
  manifest.requirementLineage.requirements[0].changedPaths = changedPaths;
  fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(directory, 'report.md'), report(manifest));
  return path.join(directory, 'manifest.json');
}

{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-delivery-coverage-'));
  try {
    git(root, ['init', '-q']);
    git(root, ['config', 'user.email', 'delivery-selftest@example.invalid']);
    git(root, ['config', 'user.name', 'Delivery Selftest']);
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'feature.mjs'), 'export const value = 1;\n');
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'base']);
    const base = git(root, ['rev-parse', 'HEAD']);

    fs.writeFileSync(path.join(root, 'src', 'feature.mjs'), 'export const value = 2;\n');
    const manifestPath = writeBundle(root, ['src/feature.mjs']);
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'feature with packet']);
    let results = [validateDeliveryManifestFile(manifestPath)];
    let coverage = validateChangedPathCoverage(root, base, results);
    assert.equal(coverage.ok, true, JSON.stringify(coverage));

    const secondManifestPath = writeBundle(root, ['src/feature.mjs'], 'coverage-fixture-second');
    const combinedResults = [...results, validateDeliveryManifestFile(secondManifestPath)];
    coverage = validateChangedPathCoverage(root, base, combinedResults);
    assert.equal(coverage.ok, false);
    assert.match(coverage.error, /requires exactly one manifest/);
    results = [validateDeliveryManifestFile(manifestPath)];

    fs.writeFileSync(path.join(root, 'unclaimed.txt'), 'unclaimed\n');
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'unclaimed']);
    coverage = validateChangedPathCoverage(root, base, results);
    assert.equal(coverage.ok, false);
    assert.deepEqual(coverage.missing, ['unclaimed.txt']);

    fs.mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(root, '.github', 'workflows', 'forbidden.yml'), 'name: forbidden\n');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.scope.changedPaths.push('unclaimed.txt', '.github/workflows/forbidden.yml');
    manifest.requirementLineage.requirements[0].changedPaths.push('unclaimed.txt', '.github/workflows/forbidden.yml');
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    fs.writeFileSync(path.join(path.dirname(manifestPath), 'report.md'), report(manifest));
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'prohibited hosted automation']);
    results = [validateDeliveryManifestFile(manifestPath)];
    coverage = validateChangedPathCoverage(root, base, results);
    assert.equal(coverage.ok, false);
    assert.deepEqual(coverage.missing, []);
    assert.deepEqual(coverage.prohibited, ['.github/workflows/forbidden.yml']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-delivery-identity-'));
  try {
    git(root, ['init', '-q']);
    git(root, ['config', 'user.email', 'delivery-identity@example.invalid']);
    git(root, ['config', 'user.name', 'Delivery Identity Selftest']);
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'feature.mjs'), 'export const value = 1;\n');
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'base']);
    const base = git(root, ['rev-parse', 'HEAD']);

    fs.writeFileSync(path.join(root, 'src', 'feature.mjs'), 'export const value = 2;\n');
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'tested implementation']);
    const testedHead = git(root, ['rev-parse', 'HEAD']);

    const manifestPath = writeBundle(root, ['src/feature.mjs'], 'identity-fixture');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.source.baseRef = 'main';
    manifest.source.baseCommit = base;
    manifest.source.headCommit = testedHead;
    manifest.source.acceptanceOnlyPaths = ['delivery/changes/identity-fixture/**'];
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    fs.writeFileSync(path.join(path.dirname(manifestPath), 'report.md'), report(manifest));
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'acceptance packet']);

    const result = validateDeliveryManifestFile(manifestPath);
    let identity = validateSourceIdentity(root, base, result, {
      headRef: 'HEAD',
      requireExactIdentity: true,
    });
    assert.equal(identity.ok, true, JSON.stringify(identity.errors));
    assert.deepEqual(identity.changedAfterTest.sort(), [
      'delivery/changes/identity-fixture/manifest.json',
      'delivery/changes/identity-fixture/report.md',
    ]);

    const payload = runCli([
      'validate',
      '--root', root,
      '--manifest', manifestPath,
      '--base-ref', base,
      '--head-ref', 'HEAD',
      '--require-exact-identity',
      '--json',
    ], root);
    assert.equal(payload.ok, true, JSON.stringify(payload.identity?.errors));

    manifest.source.baseCommit = testedHead;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    identity = validateSourceIdentity(root, base, result, {
      headRef: 'HEAD',
      requireExactIdentity: true,
    });
    assert.equal(identity.ok, false);
    assert.ok(identity.errors.some(({ field, message }) => (
      field === 'source.baseCommit' && message.includes('does not match --base-ref')
    )));

    manifest.source.baseCommit = base;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    identity = validateSourceIdentity(root, base, result, {
      headRef: base,
      requireExactIdentity: true,
    });
    assert.equal(identity.ok, false);
    assert.ok(identity.errors.some(({ field, message }) => (
      field === 'source.headRef' && message.includes('does not match HEAD')
    )));

    fs.writeFileSync(path.join(root, 'src', 'late.mjs'), 'export const late = true;\n');
    git(root, ['add', '.']);
    git(root, ['commit', '-qm', 'untested executable change']);
    identity = validateSourceIdentity(root, base, result, {
      headRef: 'HEAD',
      requireExactIdentity: true,
    });
    assert.equal(identity.ok, false);
    assert.deepEqual(identity.nonAcceptanceChanges, ['src/late.mjs']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// Advisory governance counters: net rule/workflow growth and a new document
// that declares a gate without compiled enforcement are reported, never gated.
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-delivery-governance-'));
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-delivery-no-governance-'));
  try {
    const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    git('init', '-q');
    git('config', 'user.email', 'fixture@example.invalid');
    git('config', 'user.name', 'fixture');
    for (const dir of ['rules', 'workflows', 'hooks']) fs.mkdirSync(path.join(root, dir));
    fs.writeFileSync(path.join(root, 'hooks', 'gate-registry.json'), '{"schemaVersion":1,"rules":[]}\n');
    fs.writeFileSync(path.join(root, 'rules', 'existing.md'), '---\nenforcement: advisory\n---\n# Existing\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    fs.writeFileSync(path.join(root, 'workflows', 'new-gate.md'), '---\nenforcement: gate\n---\n# New gate\n');
    git('add', '-A');
    git('commit', '-qm', 'add a text-only gate');
    const governance = governanceDelta(root, base);
    assert.equal(governance.advisory, true);
    assert.equal(governance.netAdd, 1);
    assert.deepEqual(governance.added, ['workflows/new-gate.md']);
    assert.deepEqual(governance.changedDocsWithoutCompiledEnforcement.map(({ path: docPath }) => docPath), ['workflows/new-gate.md']);
    assert.equal(governanceDelta(plain, base), null, 'repositories without rules/workflows get no governance counters');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(plain, { recursive: true, force: true });
  }
}

process.stdout.write('Self-iteration delivery selftest: PASS\n');
