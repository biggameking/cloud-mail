import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { currentDeviceId } from './device-registry.mjs';
import { resolveSkillsLocation } from './skills-inventory.mjs';

function sha256(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}
function safeRelativePath(value) {
  const normalized = String(value || '').replaceAll('\\', '/');
  return normalized
    && !path.isAbsolute(normalized)
    && !normalized.split('/').includes('..');
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function readObservations(authorityRoot) {
  const directory = path.join(authorityRoot, '.devrules', 'observations');
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return Promise.all(entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => readJson(path.join(directory, entry.name))));
}

export async function buildSkillsQuickConsistency(options = {}) {
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const manifest = await readJson(path.join(authorityRoot, '.devrules', 'manifest.json'));
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.skills)
    || !/^sha256:[a-f0-9]{64}$/.test(String(manifest.catalogDigest || ''))) {
    throw new Error('skills authority manifest is invalid');
  }
  const entryChecks = await Promise.all(manifest.skills.map(async (skill) => {
    if (!safeRelativePath(skill.relativePath)
      || !/^sha256:[a-f0-9]{64}$/.test(String(skill.skillMdDigest || ''))) {
      return { skillId: String(skill.skillId || ''), state: 'invalid-manifest-entry' };
    }
    const skillPath = path.join(authorityRoot, skill.relativePath, 'SKILL.md');
    try {
      const digest = sha256(await fs.readFile(skillPath));
      return {
        skillId: skill.skillId,
        state: digest === skill.skillMdDigest ? 'sealed' : 'entry-drift',
      };
    } catch (error) {
      return {
        skillId: skill.skillId,
        state: error.code === 'ENOENT' ? 'missing-entry' : 'unreadable-entry',
      };
    }
  }));
  const observations = await readObservations(authorityRoot);
  const deviceId = options.deviceId || currentDeviceId();
  const currentDevice = observations.find((entry) => entry.deviceId === deviceId) || null;
  const driftedEntries = entryChecks.filter(({ state }) => state !== 'sealed');
  const divergentObservations = observations.filter((entry) => entry.catalogDigest !== manifest.catalogDigest);
  const currentDeviceCurrent = currentDevice?.catalogDigest === manifest.catalogDigest;
  const currentDeviceObservationValid = Boolean(
    currentDevice
      && /^sha256:[a-f0-9]{64}$/.test(String(currentDevice.catalogDigest || ''))
      && Number.isFinite(Date.parse(String(currentDevice.observedAt || ''))),
  );
  // Device observations are historical evidence, not a live projection write.
  // Once this device is observed and every sealed entry is intact, a catalog
  // digest mismatch means that the observation predates a later authority
  // convergence. Keep it visible as an advisory signal, but do not make every
  // SessionStart block on stale peer/device observations. The full skills
  // consistency command and bundle status remain the authoritative drift gates.
  const degraded = driftedEntries.length > 0 || !currentDeviceObservationValid;
  return {
    schemaVersion: 1,
    status: degraded ? 'degraded' : 'pass',
    scope: 'sealed-skill-entry-contract',
    supportingFilesVerified: false,
    catalogDigest: manifest.catalogDigest,
    manifestRevision: manifest.revision,
    skillCount: manifest.skills.length,
    sealedEntryCount: entryChecks.length - driftedEntries.length,
    driftedEntries: driftedEntries.map(({ skillId, state }) => ({ skillId, state })),
    observations: {
      total: observations.length,
      currentDeviceObserved: Boolean(currentDevice),
      currentDeviceCurrent,
      divergent: divergentObservations.length,
      currentDeviceObservationAdvisory: Boolean(currentDeviceObservationValid && !currentDeviceCurrent),
    },
  };
}
