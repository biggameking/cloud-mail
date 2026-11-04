import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { normalizeRel } from './fs-actions.mjs';

export const DEFAULT_SKILL_PROFILE_SURFACES = ['agents', 'codex', 'cursor', 'gemini', 'antigravity', 'grok'];
const PROFILES_RELATIVE_PATH = path.join('.devrules', 'profiles.json');

export function compareProfileText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function uniqueProfileValues(values) {
  return [...new Set((values || []).filter(Boolean))].sort(compareProfileText);
}

export function requireProfileName(value) {
  const name = String(value || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error('profile name must be lowercase kebab-case');
  return name;
}

export function skillsProfilePath(authorityRoot) {
  return path.join(authorityRoot, PROFILES_RELATIVE_PATH);
}

export function skillsProfileStatePath(options = {}) {
  if (options.statePath) return path.resolve(options.statePath);
  if (process.env.DEVRULES_SKILLS_PROFILE_STATE) return path.resolve(process.env.DEVRULES_SKILLS_PROFILE_STATE);
  return path.join(os.homedir(), '.config', 'devrules', 'skills-profile-state.json');
}

export async function readProfileJsonOptional(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Cannot read JSON ${filePath}: ${error.message}`);
  }
}

export function validateSkillsProfiles(value, filePath) {
  if (!value || typeof value !== 'object' || value.schemaVersion !== 1 || !Array.isArray(value.profiles)) {
    throw new Error(`Invalid skills profiles file: ${filePath}`);
  }
  const names = new Set();
  const profiles = value.profiles.map((profile) => {
    const name = requireProfileName(profile.name);
    if (names.has(name)) throw new Error(`Duplicate skills profile: ${name}`);
    names.add(name);
    if (!Array.isArray(profile.skills)) throw new Error(`Profile ${name} skills must be an array`);
    return {
      name,
      description: String(profile.description || ''),
      extends: uniqueProfileValues(profile.extends || []),
      skills: uniqueProfileValues(profile.skills),
    };
  }).sort((a, b) => compareProfileText(a.name, b.name));
  return { schemaVersion: 1, profiles, path: normalizeRel(filePath) };
}

export async function readSkillsProfiles(authorityRoot) {
  const filePath = skillsProfilePath(authorityRoot);
  const value = await readProfileJsonOptional(filePath);
  if (!value) return null;
  return validateSkillsProfiles(value, filePath);
}

export function resolveProfileSkills(profiles, requestedNames) {
  const byName = new Map(profiles.map((profile) => [profile.name, profile]));
  const selected = new Set();
  const visiting = new Set();
  const resolved = new Set();
  function visit(name) {
    if (resolved.has(name)) return;
    if (visiting.has(name)) throw new Error(`Skills profile inheritance cycle at ${name}`);
    const profile = byName.get(name);
    if (!profile) throw new Error(`Unknown skills profile: ${name}`);
    visiting.add(name);
    for (const parent of profile.extends) visit(parent);
    for (const skill of profile.skills) selected.add(skill);
    visiting.delete(name);
    resolved.add(name);
  }
  for (const name of requestedNames) visit(name);
  return uniqueProfileValues([...selected]);
}

export function parseProfileCsv(value) {
  return uniqueProfileValues(String(value || '').split(',').map((item) => item.trim()).filter(Boolean));
}
