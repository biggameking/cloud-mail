#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildSessionSnapshot,
  projectRegistrationAcceptable,
  readIdleSchedulerPolicy,
} from './devrules-lib/session-snapshot-command.mjs';

const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-session-policy-'));
try {
  const templateRoot = path.join(fixture, 'template');
  const homeDir = path.join(fixture, 'device');
  const overrideDir = path.join(homeDir, '.config', 'devrules');
  await fs.mkdir(templateRoot, { recursive: true });
  await fs.mkdir(overrideDir, { recursive: true });
  const configPath = path.join(templateRoot, 'config.json');
  const overridePath = path.join(overrideDir, 'idle-resource-override.json');
  await fs.writeFile(configPath, JSON.stringify({ idleResourceMaintenance: { softBootedSimulatorTarget: 3 } }));
  assert.equal((await readIdleSchedulerPolicy(templateRoot, homeDir)).softBootedSimulatorTarget, 3);
  await fs.writeFile(overridePath, JSON.stringify({ softBootedSimulatorTarget: 1 }));
  const before = await fs.readFile(overridePath, 'utf8');
  assert.equal((await readIdleSchedulerPolicy(templateRoot, homeDir)).softBootedSimulatorTarget, 1);
  assert.equal(await fs.readFile(overridePath, 'utf8'), before, 'snapshot must not rewrite device policy');
  await fs.writeFile(overridePath, '{broken');
  await assert.rejects(readIdleSchedulerPolicy(templateRoot, homeDir), SyntaxError);
  await fs.writeFile(overridePath, JSON.stringify({ softBootedSimulatorTarget: -1 }));
  await assert.rejects(readIdleSchedulerPolicy(templateRoot, homeDir), /softBootedSimulatorTarget/);
  await fs.rm(overridePath);
  await fs.writeFile(configPath, '{broken');
  await assert.rejects(readIdleSchedulerPolicy(templateRoot, homeDir), SyntaxError);
  await fs.rm(configPath);
  await assert.rejects(readIdleSchedulerPolicy(templateRoot, homeDir), { code: 'ENOENT' });
} finally {
  await fs.rm(fixture, { recursive: true, force: true });
}

const result = await buildSessionSnapshot();
assert.equal(result.schemaVersion, 1);
assert.match(result.observedAt, /^\d{4}-\d{2}-\d{2}T/);
assert(['pass', 'degraded'].includes(result.outcome.status));
assert.equal(result.continuity.status, 'not-scoped');
assert.deepEqual(
  result.checks.map(({ id }) => id),
  ['skills-consistency', 'device-baseline', 'speech-preferences', 'idle-scheduler'],
);
for (const check of result.checks) {
  assert(Number.isInteger(check.durationMs) && check.durationMs >= 0);
  assert.equal(typeof check.status, 'string');
}
const idleScheduler = result.checks.find(({ id }) => id === 'idle-scheduler');
assert.equal(typeof idleScheduler.maintenanceConfigurationHealthy, 'boolean');
assert.equal(typeof idleScheduler.maintenanceExecutionFresh, 'boolean');
assert.equal(typeof idleScheduler.maintenanceFreshnessSource, 'string');
assert.equal(typeof idleScheduler.maintenanceLastSuccessAt, 'string');

const scoped = await buildSessionSnapshot({
  repo: process.cwd(),
  inspectProjectRegistration: () => ({
    status: 'registered',
    runtimeDeviceId: 'fixture-device',
    projectRecord: { project: { projectId: 'fixture-project', displayName: 'Fixture Project' } },
    matchBasis: 'exact-path',
    locationClaimNeeded: false,
    advisory: '',
  }),
});
const registration = scoped.checks.find(({ id }) => id === 'project-registration');
assert.equal(registration.status, 'registered');
assert.equal(registration.projectId, 'fixture-project');
assert.equal(registration.projectName, 'Fixture Project');
assert.equal(registration.matchBasis, 'exact-path');

const knownOtherDevice = {
  id: 'project-registration',
  available: true,
  status: 'device-mismatch',
  activeDeviceId: 'mbp-m1',
  currentDeviceId: 'mac-m3',
  currentDeviceName: 'Mac M3',
};
assert.equal(projectRegistrationAcceptable(knownOtherDevice), true, 'a known current device remains eligible for ordinary development');
const incompleteMismatch = { ...knownOtherDevice, currentDeviceId: '' };
assert.equal(projectRegistrationAcceptable(incompleteMismatch), false);

console.log('session snapshot selftest: PASS');
