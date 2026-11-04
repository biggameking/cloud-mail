#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  STUDIED_PI_PACKAGES,
  STUDIED_PI_PACKAGE_NAMES,
  buildPiCapabilityComparisonReceipt,
  comparePiCapabilitiesForRepo,
  validatePiCapabilityComparison,
} from './devrules-lib/pi-capability-cutover.mjs';
import { parseExternalCapabilityAdoptionArgs } from './devrules-lib/external-capability-adoption-command.mjs';

const projectRef = 'project-0123456789abcdef';
const adoptionRecords = STUDIED_PI_PACKAGE_NAMES.map((packageName, index) => ({
  id: `adoption-${String(index + 1).padStart(16, '0')}`,
  host: 'pi',
  kind: 'package',
  source: { identity: `npm:${packageName}`, canonical: STUDIED_PI_PACKAGES[packageName].source },
  lifecycle: { state: 'installed' },
}));

const ready = buildPiCapabilityComparisonReceipt({
  projectRef,
  projectPackages: STUDIED_PI_PACKAGE_NAMES.map((name) => STUDIED_PI_PACKAGES[name].source),
  globalPackages: [],
  adoptionRecords,
  managedAdapter: { current: true, checksDigest: `sha256:${'1'.repeat(64)}`, limitations: [] },
  observedAt: '2026-08-20T00:00:00.000Z',
});
assert.deepEqual(validatePiCapabilityComparison(ready), []);
assert.deepEqual(ready.summary, { ready: 5, blocked: 0, notInstalled: 0, duplicateOwners: 0 });
assert.deepEqual(ready.packages.map(({ packageName }) => packageName), STUDIED_PI_PACKAGE_NAMES);
assert.ok(ready.packages.every(({ capabilities }) => capabilities.every(({ status, evidenceLevel }) => (
  status === 'pass' && evidenceLevel === 'E3'
))));
assert.ok(ready.packages.every(({ surfaceOwnership }) => surfaceOwnership.conflicts.length === 0));
assert.ok(ready.packages.find(({ packageName }) => packageName === 'pi-web-access')
  .capabilities.some(({ identity }) => identity === 'web.retrieve@1'));
assert.equal(ready.packages.find(({ packageName }) => packageName === '@narumitw/pi-goal')
  .surfaceOwnership.devrules.some(({ kind, id }) => kind === 'command' && id === 'devrules-goal'), true);
assert.equal(ready.packages.find(({ packageName }) => packageName === '@quintinshaw/pi-dynamic-workflows')
  .surfaceOwnership.ambientLegacy.some(({ id }) => id === 'workflow'), true);

const globalLeakage = buildPiCapabilityComparisonReceipt({
  projectRef,
  packageNames: ['pi-web-access'],
  projectPackages: [STUDIED_PI_PACKAGES['pi-web-access'].source],
  globalPackages: [STUDIED_PI_PACKAGES['pi-web-access'].source],
  adoptionRecords,
  managedAdapter: { current: true, checksDigest: null, limitations: [] },
  observedAt: '2026-08-20T00:00:00.000Z',
});
assert.equal(globalLeakage.packages[0].cutover.status, 'blocked');
assert.ok(globalLeakage.packages[0].cutover.blockers.includes('same-legacy-package-observed-at-user-global-scope'));

const stale = buildPiCapabilityComparisonReceipt({
  projectRef,
  packageNames: ['@narumitw/pi-goal'],
  projectPackages: ['npm:@narumitw/pi-goal@0.51.0'],
  globalPackages: [],
  adoptionRecords,
  managedAdapter: { current: false, checksDigest: null, limitations: ['fixture-stale'] },
  observedAt: '2026-08-20T00:00:00.000Z',
});
assert.deepEqual([...stale.packages[0].cutover.blockers].sort(), [
  'legacy-source-differs-from-reviewed-pinned-source',
  'managed-devrules-pi-adapter-not-current',
].sort());

const absent = buildPiCapabilityComparisonReceipt({
  projectRef,
  packageNames: ['@narumitw/pi-btw'],
  projectPackages: [],
  globalPackages: [],
  adoptionRecords: [],
  managedAdapter: { current: false, checksDigest: null, limitations: [] },
  observedAt: '2026-08-20T00:00:00.000Z',
});
assert.equal(absent.packages[0].cutover.status, 'not-installed');
assert.equal(absent.packages[0].cutover.operation, 'none');

const tampered = structuredClone(ready);
tampered.packages[0].owner = 'tampered-owner';
assert.ok(validatePiCapabilityComparison(tampered).includes('comparison digest is invalid'));

const parsed = parseExternalCapabilityAdoptionArgs([
  'compare', '--repo', '.', '--package', 'pi-web-access', '--package', '@narumitw/pi-goal', '--json',
]);
assert.equal(parsed.action, 'compare');
assert.deepEqual(parsed.packageNames, ['pi-web-access', '@narumitw/pi-goal']);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-comparison-'));
try {
  const repo = path.join(root, 'repo');
  const agentDir = path.join(root, 'agent');
  await fs.mkdir(path.join(repo, 'devrules', 'memory'), { recursive: true });
  await fs.mkdir(path.join(repo, '.pi'), { recursive: true });
  await fs.mkdir(agentDir, { recursive: true });
  await fs.writeFile(path.join(repo, '.pi', 'settings.json'), '{"packages":[]}\n');
  await fs.writeFile(path.join(agentDir, 'settings.json'), '{"packages":[]}\n');
  const observed = await comparePiCapabilitiesForRepo({ repo, packageNames: ['pi-web-access'] }, {
    agentDir,
    managedAdapter: { current: true, checksDigest: `sha256:${'2'.repeat(64)}`, limitations: [] },
    now: () => '2026-08-20T00:00:00.000Z',
  });
  assert.equal(observed.status, 'pass');
  assert.equal(observed.receipt.packages[0].cutover.status, 'not-installed');
  assert.deepEqual(validatePiCapabilityComparison(observed.receipt), []);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Pi capability comparison/cutover self-test: PASS');
