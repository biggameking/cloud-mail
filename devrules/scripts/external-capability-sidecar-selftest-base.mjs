import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildExternalSidecarRealization,
  buildExternalSidecarRecord,
  emptyExternalSidecarDeviceOverlay,
  inferExternalSidecarDistribution,
  normalizeExternalSidecarDistribution,
  privacySafeDevicePath,
  sealExternalSidecarCatalog,
  sealExternalSidecarDeviceOverlay,
  validateExternalSidecarCatalog,
  validateExternalSidecarDeviceOverlay,
  zeroExternalSidecarAuthority,
} from './devrules-lib/external-capability-sidecar-contract.mjs';
import {
  parseExternalSidecarArgs,
  runExternalSidecarCli,
} from './devrules-lib/external-capability-sidecar-command.mjs';

const NOW = '2026-08-31T00:00:00.000Z';
const CHECKED = '2026-08-31T00:05:00.000Z';
const SOURCE = `git:https://github.com/example/tool.git#${'a'.repeat(40)}`;

function catalog(sidecars = []) {
  return sealExternalSidecarCatalog({
    schemaVersion: 1,
    recordType: 'devrules-external-sidecar-catalog',
    defaultDistribution: 'universal',
    updatedAt: NOW,
    sidecars,
  });
}

async function fixture() {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-sidecar-'));
  await fs.mkdir(path.join(repo, 'integrations', 'external-capability-sidecars'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'integrations', 'external-capability-sidecars', 'catalog.json'),
    `${JSON.stringify(catalog(), null, 2)}\n`,
  );
  // macOS exposes os.tmpdir() through the /var -> /private/var system alias.
  // Exercise the command with the canonical checkout path so its symlink guard
  // reaches the task-owned parent components instead of rejecting the fixture.
  return fs.realpath(repo);
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('unqualified sidecar defaults to universal and supports aliases', () => {
  assert.deepEqual(normalizeExternalSidecarDistribution(), {
    mode: 'universal', synced: true, appliesTo: 'all-devices',
  });
  assert.equal(parseExternalSidecarArgs(['plan']).distribution, 'universal');
  assert.equal(inferExternalSidecarDistribution('请把这个作为外挂接入').mode, 'universal');
  assert.equal(normalizeExternalSidecarDistribution('common').mode, 'universal');
  assert.equal(normalizeExternalSidecarDistribution('通用').mode, 'universal');
});

test('explicit current-device wording selects device-local only', () => {
  assert.equal(inferExternalSidecarDistribution('只做本机外挂').mode, 'device-local');
  assert.equal(parseExternalSidecarArgs(['plan', '--distribution', 'local']).distribution, 'device-local');
  assert.throws(() => normalizeExternalSidecarDistribution({
    mode: 'device-local', synced: true, appliesTo: 'all-devices',
  }), { code: 'external-sidecar-distribution-invalid' });
});

test('shared catalog rejects device-local records and all intent has zero authority', () => {
  const shared = buildExternalSidecarRecord({
    id: 'shared-tool', distribution: 'universal', source: SOURCE, capabilities: ['media.edit'], now: NOW,
  });
  assert.deepEqual(shared.authority, { ...zeroExternalSidecarAuthority() });
  assert.doesNotThrow(() => validateExternalSidecarCatalog(catalog([shared])));
  const local = buildExternalSidecarRecord({
    id: 'local-tool', distribution: 'device-local', source: SOURCE, capabilities: [], now: NOW,
  });
  assert.throws(() => validateExternalSidecarCatalog(catalog([local])), {
    code: 'external-sidecar-catalog-device-local-forbidden',
  });
});

test('device-local sidecar cannot shadow universal id', () => {
  const shared = buildExternalSidecarRecord({
    id: 'shared-tool', distribution: 'universal', source: SOURCE, capabilities: [], now: NOW,
  });
  const local = buildExternalSidecarRecord({
    id: 'shared-tool', distribution: 'device-local', source: SOURCE, capabilities: [], now: NOW,
  });
  const sharedCatalog = catalog([shared]);
  const overlay = sealExternalSidecarDeviceOverlay({
    ...emptyExternalSidecarDeviceOverlay('device-a', sharedCatalog.digest, NOW),
    deviceLocalSidecars: [local],
  });
  assert.throws(() => validateExternalSidecarDeviceOverlay(overlay, sharedCatalog), {
    code: 'external-sidecar-overlay-shadow-forbidden',
  });
});

test('device realization binds source and separates installation, availability, health, and enablement', () => {
  const shared = buildExternalSidecarRecord({
    id: 'shared-tool', distribution: 'universal', source: SOURCE, capabilities: [], now: NOW,
  });
  const sharedCatalog = catalog([shared]);
  const notInstalled = buildExternalSidecarRealization({ sidecar: shared });
  assert.equal(notInstalled.installationState, 'not-installed');
  assert.equal(notInstalled.enabled, false);
  const installed = buildExternalSidecarRealization({
    sidecar: shared,
    installationState: 'installed',
    checkoutPath: '/private/device/path',
    availability: 'available',
    health: 'healthy',
    enabled: true,
    checkedAt: CHECKED,
  });
  const overlay = sealExternalSidecarDeviceOverlay({
    ...emptyExternalSidecarDeviceOverlay('device-a', sharedCatalog.digest, NOW),
    realizations: [installed],
  });
  assert.doesNotThrow(() => validateExternalSidecarDeviceOverlay(overlay, sharedCatalog));
  const drift = sealExternalSidecarDeviceOverlay({
    ...overlay,
    realizations: [{ ...installed, sourceRef: 'b'.repeat(40) }],
  });
  assert.throws(() => validateExternalSidecarDeviceOverlay(drift, sharedCatalog), {
    code: 'external-sidecar-overlay-drift',
  });
});

test('privacy-safe checkout reference has one digest prefix and no raw path', () => {
  const ref = privacySafeDevicePath('/private/device/path');
  assert.match(ref, /^device-path:sha256:[a-f0-9]{64}$/);
  assert.equal(ref.includes('/private/device/path'), false);
  assert.equal(ref.includes('sha256:sha256:'), false);
});

test('invalid realization combinations fail closed', () => {
  const shared = buildExternalSidecarRecord({
    id: 'shared-tool', distribution: 'universal', source: SOURCE, capabilities: [], now: NOW,
  });
  assert.throws(() => buildExternalSidecarRealization({
    sidecar: shared,
    installationState: 'not-installed',
    enabled: true,
  }), { code: 'external-sidecar-realization-invalid' });
  assert.throws(() => buildExternalSidecarRealization({
    sidecar: shared,
    installationState: 'installed',
    checkoutPath: '/private/device/path',
    availability: 'available',
    health: 'unknown',
    checkedAt: CHECKED,
  }), { code: 'external-sidecar-realization-invalid' });
});

test('universal plan updates tracked catalog only', async () => {
  const repo = await fixture();
  const dataRoot = path.join(repo, 'private-state');
  const result = await runExternalSidecarCli([
    'plan', '--repo', repo, '--id', 'shared-tool', '--source', SOURCE,
    '--data-root', dataRoot, '--apply', '--json',
  ], { stdout: () => {}, stderr: () => {} }, { now: () => NOW, homeDir: repo });
  assert.equal(result.exitCode, 0);
  assert.equal(result.result.storage, 'git-tracked-shared-catalog');
  const current = JSON.parse(await fs.readFile(
    path.join(repo, 'integrations', 'external-capability-sidecars', 'catalog.json'),
    'utf8',
  ));
  assert.equal(current.sidecars.length, 1);
  await assert.rejects(fs.access(path.join(dataRoot, 'external-capability-sidecars', 'current-device.json')));
});

test('device-local plan writes private overlay without changing shared catalog', async () => {
  const repo = await fixture();
  const dataRoot = path.join(repo, 'private-state');
  const result = await runExternalSidecarCli([
    'plan', '--repo', repo, '--id', 'local-tool', '--source', SOURCE,
    '--distribution', 'device-local', '--device-id', 'device-a',
    '--data-root', dataRoot, '--apply', '--json',
  ], { stdout: () => {}, stderr: () => {} }, { now: () => NOW, homeDir: repo });
  assert.equal(result.exitCode, 0);
  const current = JSON.parse(await fs.readFile(
    path.join(repo, 'integrations', 'external-capability-sidecars', 'catalog.json'),
    'utf8',
  ));
  assert.equal(current.sidecars.length, 0);
  const localPath = path.join(dataRoot, 'external-capability-sidecars', 'device-a.json');
  const local = JSON.parse(await fs.readFile(localPath, 'utf8'));
  assert.equal(local.deviceLocalSidecars[0].distribution.mode, 'device-local');
  if (process.platform !== 'win32') assert.equal((await fs.stat(localPath)).mode & 0o777, 0o600);
});

test('realize command derives source binding and stores only a hashed checkout reference', async () => {
  const repo = await fixture();
  const dataRoot = path.join(repo, 'private-state');
  const checkout = path.join(repo, 'checkout');
  await fs.mkdir(checkout);
  await runExternalSidecarCli([
    'plan', '--repo', repo, '--id', 'shared-tool', '--source', SOURCE, '--apply', '--json',
  ], { stdout: () => {}, stderr: () => {} }, { now: () => NOW, homeDir: repo });
  const result = await runExternalSidecarCli([
    'realize', '--repo', repo, '--id', 'shared-tool', '--device-id', 'device-a',
    '--data-root', dataRoot, '--installation-state', 'installed', '--checkout', checkout,
    '--availability', 'available', '--health', 'healthy', '--checked-at', CHECKED,
    '--enable', '--apply', '--json',
  ], { stdout: () => {}, stderr: () => {} }, { now: () => CHECKED, homeDir: repo });
  assert.equal(result.exitCode, 0);
  assert.equal(result.result.realization.sourceRef, 'a'.repeat(40));
  assert.match(result.result.realization.checkoutRef, /^device-path:sha256:[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(result.result).includes(checkout), false);
});

test('inventory explains universal intent does not imply installation or execution', async () => {
  const repo = await fixture();
  const result = await runExternalSidecarCli([
    'inventory', '--repo', repo, '--device-id', 'device-a', '--data-root', path.join(repo, 'private'), '--json',
  ], { stdout: () => {}, stderr: () => {} }, { now: () => NOW, homeDir: repo });
  assert.equal(result.exitCode, 0);
  assert.equal(result.result.interpretation.unqualifiedSidecar, 'universal');
  assert.equal(result.result.interpretation.universalIntentImpliesInstallation, false);
  assert.equal(result.result.interpretation.deviceEnablementImpliesExecutionAuthority, false);
});

let failures = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    process.stdout.write(`ok - ${name}\n`);
  } catch (error) {
    failures += 1;
    process.stderr.write(`not ok - ${name}\n${error?.stack || error}\n`);
  }
}
if (failures) process.exitCode = 1;
else process.stdout.write(`external capability sidecar selftest: ${tests.length}/${tests.length} passed\n`);
