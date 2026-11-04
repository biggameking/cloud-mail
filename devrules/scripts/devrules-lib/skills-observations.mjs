import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { currentDeviceId } from './device-registry.mjs';
import {
  normalizeRel,
  nowIso,
  writeText,
} from './fs-actions.mjs';
import {
  collectSkillsInventory,
  defaultSkillRoots,
  resolveSkillsLocation,
} from './skills-inventory.mjs';
import { compileRouteHints, hasBuiltinRouteHints } from '../../hooks/skill-dispatch.mjs';

const OBSERVATIONS_DIRECTORY = path.join('.devrules', 'observations');

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

function catalogSkillValue(skill) {
  return {
    skillId: skill.skillId,
    name: skill.name,
    relativePath: skill.relativePath,
    digest: skill.digest,
    skillMdDigest: skill.skillMdDigest,
    fileCount: skill.fileCount,
    sourceKind: skill.sourceKind,
  };
}

export function catalogDigestForSkills(skills) {
  const normalized = skills
    .map(catalogSkillValue)
    .sort((left, right) => (
      compareText(left.skillId, right.skillId)
      || compareText(left.relativePath, right.relativePath)
    ));
  return sha256(`${stableJson({ schemaVersion: 1, skills: normalized })}\n`);
}

function observationFile(authorityRoot, deviceId) {
  return path.join(authorityRoot, OBSERVATIONS_DIRECTORY, `${deviceId}.json`);
}

function validDeviceId(value) {
  return /^[a-z0-9_-]+$/.test(String(value || ''));
}

export function requiredDeviceIds(options) {
  const raw = options.requiredDevices ?? options['required-devices'] ?? [];
  const values = Array.isArray(raw) ? raw : String(raw || '').split(',');
  const devices = [...new Set(values.map((value) => String(value).trim()).filter(Boolean))];
  for (const device of devices) {
    if (!validDeviceId(device)) throw new Error('--required-devices must be a comma-separated list of valid device ids');
  }
  return devices;
}

export async function recordSkillsObservation(snapshot, options = {}) {
  if (snapshot.issues.length) throw new Error('Cannot record an observation while authority scan issues exist');
  const deviceId = options.deviceId || currentDeviceId();
  if (!validDeviceId(deviceId)) throw new Error('deviceId must contain only lowercase letters, numbers, underscore, or hyphen');
  const target = observationFile(snapshot.authorityRoot, deviceId);
  const payload = {
    schemaVersion: 1,
    deviceId,
    observedAt: nowIso(),
    catalogDigest: snapshot.catalogDigest,
    skillCount: snapshot.skillCount,
  };
  const actions = [];
  await writeText(
    target,
    `${JSON.stringify(payload, null, 2)}\n`,
    options.apply === true,
    actions,
    'record this device skill-catalog observation',
  );
  return {
    observation: { ...payload, path: normalizeRel(target) },
    actions,
  };
}

export async function buildAuthoritySnapshot(options = {}) {
  const roots = (options.roots || defaultSkillRoots(options)).filter((rootInfo) => rootInfo.authority);
  const inventory = await collectSkillsInventory({ ...options, roots });
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const definitionIssues = [];
  for (const definition of inventory.definitions) {
    for (const message of definition.issues || []) {
      definitionIssues.push({
        kind: 'invalid-skill-definition',
        skillId: definition.skillId,
        path: definition.skillMdPath,
        message,
      });
    }
    if (definition.route) {
      const compiled = compileRouteHints(definition.route);
      if (!compiled.ok) {
        definitionIssues.push({
          kind: 'invalid-route-pattern',
          skillId: definition.skillId,
          path: definition.skillMdPath,
          message: compiled.reason,
        });
      }
    }
  }
  const skills = inventory.definitions.map((definition) => ({
    skillId: definition.skillId,
    name: definition.name,
    relativePath: normalizeRel(path.relative(authorityRoot, definition.discoveryPath)),
    digest: definition.digest,
    skillMdDigest: definition.skillMdDigest,
    fileCount: definition.fileCount,
    sourceKind: definition.sourceKind,
  })).sort((a, b) => compareText(a.skillId, b.skillId) || compareText(a.relativePath, b.relativePath));
  const routeHints = { sidecar: 0, frontmatter: 0, builtin: 0, none: 0, builtinOnlySkills: [] };
  for (const definition of inventory.definitions) {
    const source = definition.route ? definition.routeSource || 'frontmatter' : hasBuiltinRouteHints(definition.skillId) ? 'builtin' : 'none';
    routeHints[source] += 1;
    if (source === 'builtin') routeHints.builtinOnlySkills.push(definition.skillId);
  }
  routeHints.builtinOnlySkills.sort(compareText);
  return {
    schemaVersion: 1,
    authorityRoot: normalizeRel(authorityRoot),
    catalogDigest: catalogDigestForSkills(skills),
    skillCount: skills.length,
    skills,
    routeHints,
    issues: [...inventory.issues, ...definitionIssues],
  };
}

function parseObservation(value, filePath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('root must be an object');
  if (value.schemaVersion !== 1) throw new Error('schemaVersion must be 1');
  if (!validDeviceId(value.deviceId)) throw new Error('deviceId must contain only lowercase letters, numbers, underscore, or hyphen');
  if (typeof value.observedAt !== 'string' || !Number.isFinite(Date.parse(value.observedAt))) {
    throw new Error('observedAt must be an ISO timestamp');
  }
  if (!/^sha256:[a-f0-9]{64}$/.test(String(value.catalogDigest || ''))) {
    throw new Error('catalogDigest must be a SHA-256 digest');
  }
  if (!Number.isInteger(value.skillCount) || value.skillCount < 0) throw new Error('skillCount must be a non-negative integer');
  return {
    schemaVersion: 1,
    deviceId: value.deviceId,
    observedAt: value.observedAt,
    catalogDigest: value.catalogDigest,
    skillCount: value.skillCount,
    path: normalizeRel(filePath),
  };
}

export async function readObservations(authorityRoot) {
  const directory = path.join(authorityRoot, OBSERVATIONS_DIRECTORY);
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return { observations: [], issues: [] };
    return {
      observations: [],
      issues: [{ kind: 'observations-unreadable', path: normalizeRel(directory), message: error.message }],
    };
  }
  const observations = [];
  const issues = [];
  for (const entry of entries.sort((a, b) => compareText(a.name, b.name))) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const filePath = path.join(directory, entry.name);
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      const observation = parseObservation(parsed, filePath);
      if (`${observation.deviceId}.json` !== entry.name) {
        throw new Error('filename must match deviceId');
      }
      observations.push(observation);
    } catch (error) {
      issues.push({ kind: 'invalid-observation', path: normalizeRel(filePath), message: error.message });
    }
  }
  return { observations, issues };
}

