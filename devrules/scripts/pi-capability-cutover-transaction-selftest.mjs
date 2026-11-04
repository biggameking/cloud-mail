#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  applyExternalCapabilityMutation,
  planExternalCapabilityMutation,
  readExternalCapabilityAuthority,
} from './devrules-lib/external-capability-adoption-store.mjs';
import {
  STUDIED_PI_PACKAGES,
  STUDIED_PI_PACKAGE_NAMES,
  comparePiCapabilitiesForRepo,
} from './devrules-lib/pi-capability-cutover.mjs';
import { executePiCapabilityCutover } from './devrules-lib/pi-capability-cutover-transaction.mjs';
import { packageEntries, packageSource, parseSource } from './devrules-lib/pi-plugin-source-contract.mjs';

const NOW = '2026-08-20T12:00:00.000Z';
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-cutover-')));

async function writeJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`);
}

function packageName(value) {
  const source = String(packageSource(value)).replace(/^npm:/, '');
  const separator = source.startsWith('@')
    ? (source.lastIndexOf('@') > source.indexOf('/') ? source.lastIndexOf('@') : -1)
    : source.lastIndexOf('@');
  return separator > 0 ? source.slice(0, separator) : source;
}

function legacyManifest(names) {
  return {
    schemaVersion: 1,
    entries: names.map((name) => ({
      source: STUDIED_PI_PACKAGES[name].source,
      scope: 'local',
      reason: `Reviewed ${name} fixture.`,
      resources: ['extensions'],
      enabled: true,
      installedAt: '2026-08-19T00:00:00.000Z',
      lastReviewedAt: '2026-08-19T00:00:00.000Z',
      reviewedBy: 'project-owner',
    })),
  };
}

async function setupRepo(label, names = STUDIED_PI_PACKAGE_NAMES) {
  const repo = path.join(root, label);
  const agentDir = path.join(root, `${label}-agent`);
  await writeJson(path.join(repo, '.pi', 'settings.json'), {
    packages: names.map((name, index) => index === 1
      ? { source: STUDIED_PI_PACKAGES[name].source, extensions: ['index.ts'] }
      : STUDIED_PI_PACKAGES[name].source),
    fixtureSetting: 'preserve-exactly',
  });
  await writeJson(path.join(agentDir, 'settings.json'), { packages: [], fixtureGlobal: true });
  await writeJson(path.join(repo, 'devrules', 'memory', 'pi-plugin-manifest.json'), legacyManifest(names));
  const migration = await planExternalCapabilityMutation(repo, { operation: 'migrate', now: NOW });
  assert.equal(migration.status, 'planned');
  await applyExternalCapabilityMutation(migration);
  for (const name of names) {
    const parsed = parseSource(STUDIED_PI_PACKAGES[name].source, repo);
    await writeJson(path.join(parsed.expectedPath, 'package.json'), { name, version: parsed.version, pi: { extensions: ['index.ts'] } });
  }
  return { repo, agentDir };
}

function fakePiRunner() {
  const operations = [];
  return {
    operations,
    async runPi(args, context) {
      const operation = args[0];
      const source = args[1];
      const selected = packageName(source);
      const settingsPath = path.join(context.repo, '.pi', 'settings.json');
      const settings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
      if (operation === 'remove') {
        settings.packages = packageEntries(settings).filter((entry) => packageName(entry) !== selected);
        await writeJson(settingsPath, settings);
        await fs.rm(parseSource(source, context.repo).expectedPath, { recursive: true, force: true });
      } else if (operation === 'install') {
        if (!packageEntries(settings).some((entry) => packageName(entry) === selected)) settings.packages.push(source);
        await writeJson(settingsPath, settings);
        await writeJson(path.join(parseSource(source, context.repo).expectedPath, 'package.json'), {
          name: selected, version: parseSource(source, context.repo).version, pi: { extensions: ['index.ts'] },
        });
      } else throw new Error(`unexpected Pi fixture operation ${operation}`);
      operations.push({ operation, source, repo: context.repo });
      return { status: 'pass', operation, receiptDigest: `sha256:${String(operations.length).padStart(64, '0')}` };
    },
  };
}

const managedAdapter = { current: true, checksDigest: `sha256:${'a'.repeat(64)}`, limitations: [] };

try {
  const fixture = await setupRepo('all-five');
  const dataRoot = path.join(root, 'private-cutovers');
  const runner = fakePiRunner();
  const smokeOrder = [];
  const dependencies = {
    agentDir: fixture.agentDir,
    dataRoot,
    managedAdapter,
    now: () => NOW,
    runPi: runner.runPi,
    reloadReadback: async ({ packageName: name }) => ({ status: 'pass', packageName: name, process: 'fresh-fixture' }),
    runSmoke: async ({ packageName: name, comparisonDigest }) => {
      smokeOrder.push(name);
      return { status: 'pass', packageName: name, comparisonDigest, evidenceRef: `test:fixture#${name}` };
    },
  };

  const firstComparison = await comparePiCapabilitiesForRepo({
    repo: fixture.repo, packageNames: [STUDIED_PI_PACKAGE_NAMES[0]],
  }, dependencies);
  const dry = await executePiCapabilityCutover({
    repo: fixture.repo, packageName: STUDIED_PI_PACKAGE_NAMES[0], apply: false,
  }, dependencies);
  assert.equal(dry.status, 'planned');
  assert.equal(dry.applied, false);
  await assert.rejects(fs.access(dataRoot), /ENOENT/);

  let beforeApplyCalls = runner.operations.length;
  await assert.rejects(executePiCapabilityCutover({
    repo: fixture.repo,
    packageName: STUDIED_PI_PACKAGE_NAMES[0],
    expectedComparisonDigest: `sha256:${'0'.repeat(64)}`,
    apply: true,
  }, dependencies), /exact current --expected-comparison-digest/);
  assert.equal(runner.operations.length, beforeApplyCalls, 'stale comparison must mutate nothing');
  assert.equal(firstComparison.receipt.packages[0].cutover.status, 'ready');

  for (const name of STUDIED_PI_PACKAGE_NAMES) {
    const comparison = await comparePiCapabilitiesForRepo({ repo: fixture.repo, packageNames: [name] }, dependencies);
    assert.equal(comparison.receipt.packages[0].cutover.status, 'ready');
    const result = await executePiCapabilityCutover({
      repo: fixture.repo,
      packageName: name,
      expectedComparisonDigest: comparison.receipt.digest,
      apply: true,
    }, dependencies);
    assert.equal(result.status, 'succeeded');
    assert.equal(result.readback.packageAbsent, true);
    assert.equal(result.readback.adoptionState, 'superseded');
    assert.deepEqual(result.warnings, []);
  }
  assert.deepEqual(smokeOrder, STUDIED_PI_PACKAGE_NAMES, 'cutover must preserve the fixed one-package order');
  const finalSettings = JSON.parse(await fs.readFile(path.join(fixture.repo, '.pi', 'settings.json'), 'utf8'));
  assert.deepEqual(finalSettings, { packages: [], fixtureSetting: 'preserve-exactly' });
  const finalAuthority = await readExternalCapabilityAuthority(fixture.repo);
  assert.ok(finalAuthority.generic.value.adoptions.every(({ lifecycle }) => lifecycle.state === 'superseded'));
  assert.ok(finalAuthority.generic.value.adoptions.every(({ lifecycle }) => lifecycle.supersededBy?.startsWith('devrules/')));
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(dataRoot)).mode & 0o777, 0o700);
    const projectDirectories = await fs.readdir(dataRoot);
    const transactionFiles = (await fs.readdir(path.join(dataRoot, projectDirectories[0])))
      .filter((name) => name.endsWith('.json'));
    assert.equal(transactionFiles.length, 5);
    for (const file of transactionFiles) {
      assert.equal((await fs.stat(path.join(dataRoot, projectDirectories[0], file))).mode & 0o777, 0o600);
      const text = await fs.readFile(path.join(dataRoot, projectDirectories[0], file), 'utf8');
      assert.doesNotMatch(text, /prompt|tool output|transcript/i);
      assert.doesNotMatch(text, new RegExp(fixture.repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
  }

  const rollbackFixture = await setupRepo('rollback', ['pi-web-access']);
  const rollbackData = path.join(root, 'private-rollback');
  const rollbackRunner = fakePiRunner();
  const rollbackDependencies = {
    agentDir: rollbackFixture.agentDir,
    dataRoot: rollbackData,
    managedAdapter,
    now: () => NOW,
    runPi: rollbackRunner.runPi,
    reloadReadback: async () => ({ status: 'pass' }),
    runSmoke: async () => { throw new Error('fixture smoke failure'); },
  };
  const rollbackBefore = await fs.readFile(path.join(rollbackFixture.repo, '.pi', 'settings.json'), 'utf8');
  const rollbackComparison = await comparePiCapabilitiesForRepo({
    repo: rollbackFixture.repo, packageNames: ['pi-web-access'],
  }, rollbackDependencies);
  await assert.rejects(executePiCapabilityCutover({
    repo: rollbackFixture.repo,
    packageName: 'pi-web-access',
    expectedComparisonDigest: rollbackComparison.receipt.digest,
    apply: true,
  }, rollbackDependencies), /pinned package was restored/);
  assert.equal(await fs.readFile(path.join(rollbackFixture.repo, '.pi', 'settings.json'), 'utf8'), rollbackBefore);
  assert.equal(await fs.access(parseSource(STUDIED_PI_PACKAGES['pi-web-access'].source, rollbackFixture.repo).expectedPath).then(() => true), true);
  assert.equal((await readExternalCapabilityAuthority(rollbackFixture.repo)).generic.value.adoptions[0].lifecycle.state, 'installed');
  assert.deepEqual(rollbackRunner.operations.map(({ operation }) => operation), ['remove', 'install']);
  const rollbackProject = (await fs.readdir(rollbackData))[0];
  const rollbackRecord = JSON.parse(await fs.readFile(path.join(
    rollbackData,
    rollbackProject,
    (await fs.readdir(path.join(rollbackData, rollbackProject))).find((name) => name.endsWith('.json')),
  ), 'utf8'));
  assert.equal(rollbackRecord.status, 'rolled-back');
  assert.equal(rollbackRecord.receipts.rollback.status, 'restored');

  const globalFixture = await setupRepo('global-block', ['pi-web-access']);
  await writeJson(path.join(globalFixture.agentDir, 'settings.json'), {
    packages: [STUDIED_PI_PACKAGES['pi-web-access'].source],
  });
  const globalBlocked = await executePiCapabilityCutover({
    repo: globalFixture.repo, packageName: 'pi-web-access', apply: false,
  }, { agentDir: globalFixture.agentDir, managedAdapter, now: () => NOW });
  assert.equal(globalBlocked.status, 'blocked');
  assert.ok(globalBlocked.blockers.includes('same-legacy-package-observed-at-user-global-scope'));

  const symlinkFixture = await setupRepo('symlink-block', ['@narumitw/pi-goal']);
  const symlinkRunner = fakePiRunner();
  const symlinkTarget = path.join(root, 'symlink-target');
  const symlinkRoot = path.join(root, 'symlink-state');
  await fs.mkdir(symlinkTarget);
  await fs.symlink(symlinkTarget, symlinkRoot, process.platform === 'win32' ? 'junction' : 'dir');
  const symlinkDependencies = {
    agentDir: symlinkFixture.agentDir,
    dataRoot: symlinkRoot,
    managedAdapter,
    now: () => NOW,
    runPi: symlinkRunner.runPi,
  };
  const symlinkComparison = await comparePiCapabilitiesForRepo({
    repo: symlinkFixture.repo, packageNames: ['@narumitw/pi-goal'],
  }, symlinkDependencies);
  await assert.rejects(executePiCapabilityCutover({
    repo: symlinkFixture.repo,
    packageName: '@narumitw/pi-goal',
    expectedComparisonDigest: symlinkComparison.receipt.digest,
    apply: true,
  }, symlinkDependencies), /symlink/);
  assert.equal(symlinkRunner.operations.length, 0);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Pi project-by-project capability cutover transaction self-test: PASS');
