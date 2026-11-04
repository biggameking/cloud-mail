// Selftest for scripts/devrules-lib/release-retention.mjs and its CLI.
// Run: node scripts/release-retention-selftest.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  applyRetentionPlan,
  compareSemver,
  computeRetentionPlan,
  parseSemverDir,
  validatePlanGuards,
  retentionInstallRoot,
} from './devrules-lib/release-retention.mjs';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-retention-'));
const NOW = new Date('2026-09-24T00:00:00Z');

function makeInstall(releases, quarantineEntries = []) {
  const dir = fs.mkdtempSync(path.join(tmpRoot, 'install-'));
  const relDir = path.join(dir, 'releases');
  fs.mkdirSync(relDir, { recursive: true });
  for (const name of releases) {
    if (name === null) continue;
    const target = path.join(relDir, name);
    if (name.endsWith('.txt')) {
      fs.writeFileSync(target, 'loose file');
    } else {
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(path.join(target, 'payload.bin'), Buffer.alloc(1024, 1));
    }
  }
  const qDir = path.join(dir, 'quarantine');
  fs.mkdirSync(qDir, { recursive: true });
  for (const { name, ageDays } of quarantineEntries) {
    const full = path.join(qDir, name);
    fs.writeFileSync(full, Buffer.alloc(512, 2));
    const mtime = new Date(NOW.getTime() - ageDays * 24 * 60 * 60 * 1000);
    fs.utimesSync(full, mtime, mtime);
  }
  return dir;
}

function writeRuntimeConfig(dir, activeName) {
  const cfgPath = path.join(dir, 'runtime.json');
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({ schemaVersion: 1, templateRoot: `${dir}/releases/${activeName}` }),
  );
  return cfgPath;
}

// --- semver parsing and ordering ---
assert.deepEqual(parseSemverDir('v5.76.3'), { major: 5, minor: 76, patch: 3 });
assert.equal(parseSemverDir('v5.76'), null);
assert.equal(parseSemverDir('v5.76.3-beta'), null);
assert.equal(parseSemverDir('current'), null);
assert.equal(parseSemverDir('v05.1.1'), null); // strict: no leading zeros accepted by \d+ but parse is fine
assert.ok(compareSemver(parseSemverDir('v5.76.3'), parseSemverDir('v4.99.9')) > 0);
assert.ok(compareSemver(parseSemverDir('v4.30.0'), parseSemverDir('v4.30.0')) === 0);

// --- plan: keeps active + newest N, deletes the rest, skips unknowns ---
const installA = makeInstall(
  ['v1.0.0', 'v2.0.0', 'v3.0.0', 'v4.0.0', 'v5.0.0', 'v5.1.0', 'v5.2.0', 'notes.txt'],
  [
    { name: 'fresh.json', ageDays: 2 },
    { name: 'stale.json', ageDays: 90 },
  ],
);
const cfgA = writeRuntimeConfig(installA, 'v3.0.0'); // active is OLD on purpose
const planA = computeRetentionPlan({
  installsDir: installA,
  runtimeConfigPath: cfgA,
  keepNewest: 2,
  quarantineDays: 30,
  now: NOW,
});

assert.equal(planA.ok, true);
assert.equal(planA.releases.activeRelease, 'v3.0.0');
const keptNames = planA.releases.keep.map((k) => k.name).sort();
assert.deepEqual(keptNames, ['v3.0.0', 'v5.1.0', 'v5.2.0']); // active + newest 2
const delNames = planA.releases.delete.map((d) => d.name).sort();
assert.deepEqual(delNames, ['v1.0.0', 'v2.0.0', 'v4.0.0', 'v5.0.0']);
assert.deepEqual(planA.releases.skipped.map((s) => s.name), ['notes.txt']);
assert.ok(planA.releases.totalDeleteBytes >= 4 * 1024);
assert.deepEqual(planA.quarantine.delete.map((d) => d.name), ['stale.json']);
assert.deepEqual(planA.quarantine.keep.map((k) => k.name), ['fresh.json']);

// guards pass on the honest plan
const guardsA = validatePlanGuards(planA);
assert.equal(guardsA.ok, true, JSON.stringify(guardsA.violations));

// --- apply deletes exactly the candidate set ---
const appliedA = applyRetentionPlan(planA);
assert.equal(appliedA.ok, true, appliedA.reason);
assert.deepEqual(appliedA.deletedReleases.sort(), delNames);
assert.deepEqual(appliedA.deletedQuarantine, ['stale.json']);
const remaining = fs.readdirSync(path.join(installA, 'releases')).sort();
assert.deepEqual(remaining, ['notes.txt', 'v3.0.0', 'v5.1.0', 'v5.2.0']);
assert.ok(fs.existsSync(path.join(installA, 'quarantine', 'fresh.json')));
assert.ok(!fs.existsSync(path.join(installA, 'quarantine', 'stale.json')));

// --- guard: active release can never enter the delete set ---
const forgedActiveDelete = {
  ...planA,
  releases: {
    ...planA.releases,
    delete: [
      { name: 'v3.0.0', path: path.join(installA, 'releases', 'v3.0.0'), sizeBytes: 1, reason: 'forged' },
    ],
  },
  quarantine: { ...planA.quarantine, delete: [] },
};
const forgedGuards = validatePlanGuards(forgedActiveDelete);
assert.equal(forgedGuards.ok, false);
assert.ok(forgedGuards.violations.some((v) => v.reason === 'active-release-in-delete-set'));
const forgedApply = applyRetentionPlan(forgedActiveDelete);
assert.equal(forgedApply.ok, false);
assert.equal(forgedApply.reason, 'guard-violations-abort');
assert.ok(fs.existsSync(path.join(installA, 'releases', 'v3.0.0')), 'active release survived forged plan');

// --- guard: path escaping the root is refused ---
const escapePlan = {
  ...planA,
  releases: {
    ...planA.releases,
    delete: [{ name: 'v9.9.9', path: path.join(installA, 'quarantine'), sizeBytes: 1, reason: 'forged' }],
  },
  quarantine: { ...planA.quarantine, delete: [] },
};
const escapeApply = applyRetentionPlan(escapePlan);
assert.equal(escapeApply.ok, false);
assert.ok(fs.existsSync(path.join(installA, 'quarantine')), 'quarantine dir survived forged path');

// --- no runtime config: plan remains readable, but apply is blocked ---
const installB = makeInstall(['v1.0.0', 'v2.0.0', 'v3.0.0']);
const planB = computeRetentionPlan({
  installsDir: installB,
  runtimeConfigPath: path.join(installB, 'does-not-exist.json'),
  keepNewest: 1,
  quarantineDays: 30,
  now: NOW,
});
assert.equal(planB.ok, true);
assert.equal(planB.releases.activeRelease, null);
assert.deepEqual(planB.releases.keep.map((k) => k.name), ['v3.0.0']);
assert.deepEqual(planB.releases.delete.map((d) => d.name).sort(), ['v1.0.0', 'v2.0.0']);

// --- unreadable releases dir fails closed ---
const planC = computeRetentionPlan({
  installsDir: path.join(tmpRoot, 'missing-install'),
  runtimeConfigPath: path.join(tmpRoot, 'nope.json'),
  keepNewest: 2,
  quarantineDays: 30,
  now: NOW,
});
assert.equal(planC.ok, false);

// --- CLI dry-run prints plan and deletes nothing ---
const cliOut = execFileSync(
  process.execPath,
  [
    'scripts/release-retention.mjs',
    '--installs-dir',
    installB,
    '--runtime-config',
    path.join(installB, 'nope.json'),
    '--keep-newest',
    '1',
  ],
  { cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8' },
);
assert.match(cliOut, /dry-run/);
assert.match(cliOut, /v1\.0\.0/);
assert.ok(fs.existsSync(path.join(installB, 'releases', 'v1.0.0')), 'dry-run deleted nothing');

// --- CLI --json produces parseable plan ---
const cliJson = execFileSync(
  process.execPath,
  [
    'scripts/release-retention.mjs',
    '--installs-dir',
    installB,
    '--runtime-config',
    path.join(installB, 'nope.json'),
    '--keep-newest',
    '1',
    '--json',
  ],
  { cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8' },
);
const parsed = JSON.parse(cliJson);
assert.equal(parsed.plan.ok, true);
assert.equal(parsed.applied, null);

assert.equal(applyRetentionPlan(planB).ok, false);
assert.ok(fs.existsSync(path.join(installB, 'releases', 'v1.0.0')));

// --- changing runtime authority after planning blocks all deletions ---
const cfgB = writeRuntimeConfig(installB, 'v3.0.0');
const plannedB = computeRetentionPlan({ installsDir: installB, runtimeConfigPath: cfgB, keepNewest: 1, now: NOW });
writeRuntimeConfig(installB, 'v1.0.0');
assert.equal(applyRetentionPlan(plannedB).ok, false);
assert.ok(fs.existsSync(path.join(installB, 'releases', 'v1.0.0')));

// --- a release path outside this install is never accepted as active authority ---
fs.writeFileSync(cfgB, JSON.stringify({ templateRoot: path.join(installA, 'releases', 'v3.0.0') }));
const foreignPlan = computeRetentionPlan({ installsDir: installB, runtimeConfigPath: cfgB, keepNewest: 1 });
assert.equal(foreignPlan.releases.activeRelease, null);
assert.equal(applyRetentionPlan(foreignPlan).ok, false);

// --- with stable authority, an exact plan can be applied ---
writeRuntimeConfig(installB, 'v3.0.0');
const acceptedB = computeRetentionPlan({ installsDir: installB, runtimeConfigPath: cfgB, keepNewest: 1 });
assert.equal(applyRetentionPlan(acceptedB).ok, true);
assert.deepEqual(fs.readdirSync(path.join(installB, 'releases')), ['v3.0.0']);

const releaseOnlyInstall = makeInstall(['v1.0.0', 'v2.0.0'], [{ name: 'recovery.json', ageDays: 100 }]);
const releaseOnlyConfig = writeRuntimeConfig(releaseOnlyInstall, 'v2.0.0');
assert.equal(retentionInstallRoot(releaseOnlyConfig, '/unused-fallback'), releaseOnlyInstall);
const releaseOnly = computeRetentionPlan({ installsDir: releaseOnlyInstall, runtimeConfigPath: releaseOnlyConfig,
  keepNewest: 1, pruneQuarantine: false, now: NOW });
assert.equal(applyRetentionPlan(releaseOnly).ok, true);
assert(fs.existsSync(path.join(releaseOnlyInstall, 'quarantine/recovery.json')), 'scheduled release retirement must preserve recovery quarantine');
assert(fs.existsSync(path.join(releaseOnlyInstall, 'releases/v2.0.0')), 'the active release survives');
assert(!fs.existsSync(path.join(releaseOnlyInstall, 'releases/v1.0.0')));
assert.equal(applyRetentionPlan(computeRetentionPlan({ installsDir: releaseOnlyInstall, runtimeConfigPath: releaseOnlyConfig,
  keepNewest: 1, pruneQuarantine: false })).freedBytes, 0, 'repeated retirement must be idempotent');
fs.rmSync(tmpRoot, { recursive: true, force: true });
console.log('release-retention-selftest: all assertions passed');
