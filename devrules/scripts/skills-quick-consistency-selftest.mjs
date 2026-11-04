#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildSkillsQuickConsistency } from './devrules-lib/skills-quick-consistency.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-skills-quick-'));
const authorityRoot = path.join(root, '.claude', 'skills');
const skillRoot = path.join(authorityRoot, 'fixture-skill');
const devrulesRoot = path.join(authorityRoot, '.devrules');
const skillText = '# Fixture Skill\n';
const digest = `sha256:${crypto.createHash('sha256').update(skillText).digest('hex')}`;
try {
  await fs.mkdir(skillRoot, { recursive: true });
  await fs.mkdir(path.join(devrulesRoot, 'observations'), { recursive: true });
  await fs.writeFile(path.join(skillRoot, 'SKILL.md'), skillText);
  await fs.writeFile(path.join(devrulesRoot, 'manifest.json'), `${JSON.stringify({
    schemaVersion: 1,
    revision: 1,
    catalogDigest: `sha256:${'1'.repeat(64)}`,
    skills: [{ skillId: 'fixture-skill', relativePath: 'fixture-skill', skillMdDigest: digest }],
  })}\n`);
  await fs.writeFile(path.join(devrulesRoot, 'observations', 'fixture-device.json'), `${JSON.stringify({
    schemaVersion: 1,
    deviceId: 'fixture-device',
    observedAt: new Date().toISOString(),
    catalogDigest: `sha256:${'1'.repeat(64)}`,
    skillCount: 1,
  })}\n`);
  await fs.writeFile(path.join(devrulesRoot, 'observations', 'historical-device.json'), `${JSON.stringify({
    schemaVersion: 1,
    deviceId: 'historical-device',
    observedAt: new Date().toISOString(),
    catalogDigest: `sha256:${'2'.repeat(64)}`,
    skillCount: 1,
  })}\n`);
  const env = { ...process.env, DEVRULES_SKILLS_ROOT: authorityRoot };
  const current = await buildSkillsQuickConsistency({ env, deviceId: 'fixture-device' });
  assert.equal(current.status, 'pass');
  assert.equal(current.sealedEntryCount, 1);
  assert.equal(current.observations.divergent, 1);
  assert.equal(current.observations.currentDeviceCurrent, true);
  await fs.writeFile(path.join(devrulesRoot, 'observations', 'fixture-device.json'), `${JSON.stringify({
    schemaVersion: 1,
    deviceId: 'fixture-device',
    observedAt: new Date().toISOString(),
    catalogDigest: `sha256:${'3'.repeat(64)}`,
    skillCount: 1,
  })}\n`);
  const staleCurrentDevice = await buildSkillsQuickConsistency({ env, deviceId: 'fixture-device' });
  assert.equal(staleCurrentDevice.status, 'pass');
  assert.equal(staleCurrentDevice.observations.currentDeviceCurrent, false);
  assert.equal(staleCurrentDevice.observations.currentDeviceObservationAdvisory, true);
  const missingCurrentDevice = await buildSkillsQuickConsistency({ env, deviceId: 'missing-device' });
  assert.equal(missingCurrentDevice.status, 'degraded');
  assert.equal(missingCurrentDevice.observations.currentDeviceObserved, false);
  for (const invalidObservation of [
    { observedAt: 'not-a-date', catalogDigest: `sha256:${'1'.repeat(64)}` },
    { observedAt: new Date().toISOString(), catalogDigest: 'invalid-digest' },
  ]) {
    await fs.writeFile(path.join(devrulesRoot, 'observations', 'fixture-device.json'), `${JSON.stringify({
      schemaVersion: 1, deviceId: 'fixture-device', skillCount: 1, ...invalidObservation,
    })}\n`);
    const invalid = await buildSkillsQuickConsistency({ env, deviceId: 'fixture-device' });
    assert.equal(invalid.status, 'degraded', 'an invalid observation cannot qualify as a stale advisory');
    assert.equal(invalid.observations.currentDeviceObservationAdvisory, false);
  }
  await fs.writeFile(path.join(devrulesRoot, 'observations', 'fixture-device.json'), `${JSON.stringify({
    schemaVersion: 1,
    deviceId: 'fixture-device',
    observedAt: new Date().toISOString(),
    catalogDigest: `sha256:${'1'.repeat(64)}`,
    skillCount: 1,
  })}\n`);
  await fs.writeFile(path.join(skillRoot, 'SKILL.md'), '# Changed\n');
  const drifted = await buildSkillsQuickConsistency({ env, deviceId: 'fixture-device' });
  assert.equal(drifted.status, 'degraded');
  assert.deepEqual(drifted.driftedEntries, [{ skillId: 'fixture-skill', state: 'entry-drift' }]);
  const observationPath = path.join(devrulesRoot, 'observations', 'fixture-device.json');
  const staleObservation = JSON.parse(await fs.readFile(observationPath, 'utf8'));
  staleObservation.catalogDigest = `sha256:${'3'.repeat(64)}`;
  await fs.writeFile(observationPath, `${JSON.stringify(staleObservation)}\n`);
  const driftedWithStaleObservation = await buildSkillsQuickConsistency({ env, deviceId: 'fixture-device' });
  assert.equal(driftedWithStaleObservation.observations.currentDeviceObservationAdvisory, true);
  assert.equal(driftedWithStaleObservation.status, 'degraded', 'stale metadata must not mask live entry drift');
  assert.deepEqual(driftedWithStaleObservation.driftedEntries, drifted.driftedEntries);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('skills quick consistency selftest: PASS');
