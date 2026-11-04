import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildExternalSidecarRecord,
  sealExternalSidecarCatalog,
  validateExternalSidecarCatalog,
} from './devrules-lib/external-capability-sidecar-contract.mjs';
import {
  parseExternalSidecarArgs,
  runExternalSidecarCli,
} from './devrules-lib/external-capability-sidecar-command.mjs';

await import('./external-capability-sidecar-selftest-base.mjs');

const NOW = '2026-08-31T00:00:00.000Z';
const SOURCE = `git:https://github.com/example/tool.git#${'a'.repeat(40)}`;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

function catalog(sidecars) {
  return sealExternalSidecarCatalog({
    schemaVersion: 1,
    recordType: 'devrules-external-sidecar-catalog',
    defaultDistribution: 'universal',
    updatedAt: NOW,
    sidecars,
  });
}

async function fixture() {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-sidecar-hardening-'));
  await fs.mkdir(path.join(repo, 'integrations', 'external-capability-sidecars'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'integrations', 'external-capability-sidecars', 'catalog.json'),
    `${JSON.stringify(catalog([]), null, 2)}\n`,
  );
  // Keep the fixture canonical on macOS so this test proves that the explicit
  // private-link component is rejected, rather than passing on the /var alias.
  return fs.realpath(repo);
}

test('canonical source identity tampering fails closed', () => {
  const shared = buildExternalSidecarRecord({
    id: 'shared-tool', distribution: 'universal', source: SOURCE, capabilities: [], now: NOW,
  });
  const tampered = {
    ...shared,
    source: { ...shared.source, identity: `git:sha256:${'f'.repeat(64)}` },
  };
  assert.throws(() => validateExternalSidecarCatalog(catalog([tampered])), {
    code: 'external-sidecar-source-invalid',
  });
});

test('device id path traversal fails before filesystem use', () => {
  assert.throws(() => parseExternalSidecarArgs([
    'inventory', '--device-id', '../escape',
  ]), /stable id/);
});

test('device overlay writes reject symlinked data roots', async () => {
  if (process.platform === 'win32') return;
  const repo = await fixture();
  const target = path.join(repo, 'real-private');
  const dataRoot = path.join(repo, 'private-link');
  await fs.mkdir(target);
  await fs.symlink(target, dataRoot, 'dir');
  const result = await runExternalSidecarCli([
    'plan', '--repo', repo, '--id', 'local-tool', '--source', SOURCE,
    '--distribution', 'device-local', '--device-id', 'device-a',
    '--data-root', dataRoot, '--apply', '--json',
  ], { stdout: () => {}, stderr: () => {} }, { now: () => NOW, homeDir: repo });
  assert.equal(result.exitCode, 1);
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
else process.stdout.write(`external capability sidecar hardening selftest: ${tests.length}/${tests.length} passed\n`);
