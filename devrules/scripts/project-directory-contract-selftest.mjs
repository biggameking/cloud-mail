#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  checkProjectExecutionCache,
  computeProjectExecutionFingerprint,
  convergeProjectDirectoryContract,
  detectProjectDirectoryProfile,
  evaluateDirectoryContractPromotion,
  guardProjectDirectoryPath,
  recordProjectExecutionCache,
  resolveProjectDirectoryContract,
} from './devrules-lib/project-directory-contract.mjs';

// Covers the hard rule and workflow contract in project-directory-contracts.md.

async function write(filePath, content = '') {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-directory-contract-'));
try {
  const repo = path.join(root, 'flutter-app');
  await write(path.join(repo, 'pubspec.yaml'), 'name: fixture\n');
  await write(path.join(repo, 'lib/main.dart'), 'void main() {}\n');
  await write(path.join(repo, 'test/widget_test.dart'), 'void main() {}\n');
  await write(path.join(repo, 'devrules/always-readme.md'), '# fixture\n');
  await write(path.join(repo, 'devrules/manifest.json'), `${JSON.stringify({ schemaVersion: 1, system: 'devrules', installedModules: [], enabledModules: [] }, null, 2)}\n`);
  await write(path.join(repo, 'scratch-test.js'), 'temporary root test\n');

  const detection = await detectProjectDirectoryProfile(repo);
  assert.equal(detection.selected, 'flutter');

  const emptyFlutter = path.join(root, 'empty-flutter');
  await write(path.join(emptyFlutter, 'pubspec.yaml'), 'name: empty_fixture\n');
  const emptyFlutterContract = await resolveProjectDirectoryContract(emptyFlutter);
  assert.deepEqual(emptyFlutterContract.roots.source.active, ['lib']);
  assert.deepEqual(emptyFlutterContract.roots.tests.active, ['test']);

  const contract = await resolveProjectDirectoryContract(repo);
  assert.deepEqual(contract.roots.source.active, ['lib']);
  assert.deepEqual(contract.roots.tests.active, ['test']);

  const allowed = await guardProjectDirectoryPath(repo, 'test/new_test.dart', 'tests', { contract });
  assert.equal(allowed.allowed, true);
  const approvedRootConfig = await guardProjectDirectoryPath(repo, 'pubspec.yaml', 'config', { contract });
  assert.equal(approvedRootConfig.allowed, true);
  assert.equal(approvedRootConfig.rule, 'approved-root-file');
  const rootDenied = await guardProjectDirectoryPath(repo, 'new_test.dart', 'tests', { contract });
  assert.equal(rootDenied.allowed, false);
  assert.equal(rootDenied.rule, 'root-pollution');
  assert.equal(rootDenied.suggestedPath, 'test/new_test.dart');
  const traversal = await guardProjectDirectoryPath(repo, '../outside.txt', 'temp', { contract });
  assert.equal(traversal.allowed, false);
  assert.equal(traversal.rule, 'repository-boundary');
  const absolute = await guardProjectDirectoryPath(repo, path.join(root, 'outside.txt'), 'temp', { contract });
  assert.equal(absolute.allowed, false);
  assert.equal(absolute.rule, 'relative-path-required');
  const windowsAbsolute = await guardProjectDirectoryPath(repo, 'C:\\outside\\result.log', 'logs', { contract });
  assert.equal(windowsAbsolute.allowed, false);
  assert.equal(windowsAbsolute.rule, 'relative-path-required');

  const outside = path.join(root, 'outside');
  await fs.mkdir(outside);
  try {
    await fs.symlink(outside, path.join(repo, 'escape'));
    const symlink = await guardProjectDirectoryPath(repo, 'escape/result.log', 'logs', { contract });
    assert.equal(symlink.allowed, false);
    assert.equal(symlink.rule, 'symlink-escape');
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes(error?.code)) throw error;
  }

  const firstActions = [];
  const first = await convergeProjectDirectoryContract(repo, true, firstActions);
  assert.equal(first.status, 'applied');
  assert.ok(first.violations.some((item) => item.path === 'scratch-test.js'));
  assert.equal(await fs.readFile(path.join(repo, 'scratch-test.js'), 'utf8'), 'temporary root test\n');
  assert.equal(await fs.readFile(path.join(repo, 'devrules/runtime/.gitignore'), 'utf8'), '*\n!.gitignore\n');
  const stateBefore = await fs.readFile(path.join(repo, 'devrules/project-directory-contract.json'), 'utf8');
  const manifest = JSON.parse(await fs.readFile(path.join(repo, 'devrules/manifest.json'), 'utf8'));
  assert.deepEqual(manifest.enabledModules, [], 'capability catalog modules do not enter the template-sync module scope');
  assert.equal(manifest.directoryContractProjection.profile, 'flutter');

  const secondActions = [];
  const second = await convergeProjectDirectoryContract(repo, true, secondActions);
  assert.equal(second.status, 'current');
  assert.equal(secondActions.some((item) => item.action === 'write'), false);
  assert.equal(await fs.readFile(path.join(repo, 'devrules/project-directory-contract.json'), 'utf8'), stateBefore);

  const fp1 = await computeProjectExecutionFingerprint(repo, { inputs: ['lib', 'test', 'pubspec.yaml'], selection: 'unit', toolchain: 'flutter:test' });
  const fp1Repeat = await computeProjectExecutionFingerprint(repo, { inputs: ['lib', 'test', 'pubspec.yaml'], selection: 'unit', toolchain: 'flutter:test' });
  assert.equal(fp1.fingerprint, fp1Repeat.fingerprint);
  await write(path.join(repo, 'lib/main.dart'), 'void main() { print("changed"); }\n');
  const fp2 = await computeProjectExecutionFingerprint(repo, { inputs: ['lib', 'test', 'pubspec.yaml'], selection: 'unit', toolchain: 'flutter:test' });
  assert.notEqual(fp1.fingerprint, fp2.fingerprint);

  await write(path.join(repo, 'devrules/runtime/reports/unit.json'), '{}\n');
  const cacheActions = [];
  await recordProjectExecutionCache(repo, 'flutter-unit', {
    fingerprint: fp2.fingerprint,
    success: true,
    outputs: ['devrules/runtime/reports/unit.json'],
    command: 'flutter test',
  }, true, cacheActions);
  const hit = await checkProjectExecutionCache(repo, 'flutter-unit', fp2.fingerprint, ['devrules/runtime/reports/unit.json']);
  assert.equal(hit.hit, true);
  const miss = await checkProjectExecutionCache(repo, 'flutter-unit', fp1.fingerprint, ['devrules/runtime/reports/unit.json']);
  assert.equal(miss.hit, false);
  assert.equal(miss.reason, 'fingerprint-changed');

  const observations = [
    ['repo-a', 'flutter'], ['repo-b', 'react-native'], ['repo-c', 'flutter'],
  ].map(([repoId, stack], index) => ({
    profile: 'cross-platform-mobile',
    category: 'tests',
    proposedPath: 'integration_test',
    repoId,
    stack,
    reason: `observed-${index}`,
    migration: 'move only after import and test review',
    rollback: 'restore original paths and imports',
    counterexamples: index === 0 ? ['library packages may use test only'] : [],
  }));
  const promotion = evaluateDirectoryContractPromotion(observations);
  assert.equal(promotion.catalogMutation, false);
  assert.equal(promotion.candidates[0].eligible, true);
  const insufficient = evaluateDirectoryContractPromotion(observations.slice(0, 2));
  assert.equal(insufficient.candidates[0].eligible, false);

  console.log('project directory contract selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
