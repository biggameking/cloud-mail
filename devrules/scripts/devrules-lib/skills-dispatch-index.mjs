import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeRel } from './fs-actions.mjs';
import { collectSkillsInventory, parseSkillFrontmatter, ROUTE_HINTS_FILE } from './skills-inventory.mjs';
import { readSkillsManifest } from './skills-manifest.mjs';
import { buildSkillsProfileStatus } from './skills-profiles.mjs';
import { compileRouteHints, hasBuiltinRouteHints } from '../../hooks/skill-dispatch.mjs';

export function validatedRouteHints(skillId, activation, current) {
  if (!current.route) return null;
  const compiled = compileRouteHints(current.route);
  if (!compiled.ok) {
    const detail = `invalid route pattern in ${skillId}: ${compiled.reason}`;
    if (activation === 'hot') throw new Error(detail);
    return { invalid: detail };
  }
  return { route: current.route };
}

function profileDigest(activeProfiles, activeSkills, profiles) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify({ activeProfiles, activeSkills, profiles })).digest('hex')}`;
}

function activeClosureDigest(entries) {
  const value = entries.map(({ skillId, digest, skillMdDigest }) => ({ skillId, digest, skillMdDigest }));
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')}`;
}

export function safeInstructionPath(authorityRoot, relativePath) {
  const resolvedRoot = path.resolve(authorityRoot);
  const skillRoot = path.resolve(resolvedRoot, relativePath);
  if (skillRoot === resolvedRoot || !skillRoot.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`Skill manifest path escapes the authority root: ${relativePath}`);
  }
  return path.join(skillRoot, 'SKILL.md');
}

export async function observedSkillMdDigest(definition) {
  if (definition.skillMdDigest) return definition.skillMdDigest;
  const content = await fs.readFile(definition.skillMdPath);
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}

export async function buildSkillsDispatchIndex(options = {}) {
  const profile = await buildSkillsProfileStatus(options);
  if (!['active', 'drifted', 'inactive', 'unconfigured'].includes(profile.status)) {
    throw new Error(`Skill dispatch requires a valid profile state; observed ${profile.status || 'unknown'}`);
  }
  const { manifest } = await readSkillsManifest(profile.authorityRoot);
  if (!manifest) {
    throw new Error('Skill dispatch requires a sealed authority manifest; do not route an ungoverned Skill.');
  }
  const manifestById = new Map();
  for (const skill of manifest.skills) {
    if (manifestById.has(skill.skillId)) throw new Error(`Skill manifest contains duplicate id: ${skill.skillId}`);
    manifestById.set(skill.skillId, skill);
  }
  const profilesBySkill = new Map();
  for (const candidateProfile of profile.profiles || []) {
    for (const skillId of candidateProfile.skills || []) {
      const memberships = profilesBySkill.get(skillId) || [];
      memberships.push(candidateProfile.name);
      profilesBySkill.set(skillId, memberships);
    }
  }
  const profiledSkillIds = [...profilesBySkill.keys()].sort();
  const sidecarSkillIds = (await Promise.all(manifest.skills.map(async (skill) => {
    const routeHintsPath = path.join(
      path.dirname(safeInstructionPath(profile.authorityRoot, skill.relativePath)),
      ROUTE_HINTS_FILE,
    );
    return fs.stat(routeHintsPath).then((item) => (item.isFile() ? skill.skillId : ''))
      .catch((error) => (error?.code === 'ENOENT' ? '' : Promise.reject(error)));
  }))).filter(Boolean);
  const autoSkillIds = [...new Set([
    ...profiledSkillIds,
    ...sidecarSkillIds,
    ...manifest.skills.filter(({ skillId }) => hasBuiltinRouteHints(skillId)).map(({ skillId }) => skillId),
  ])].sort();
  const legacyMetadataSkillIds = manifest.skills
    .filter(({ skillMdDigest }) => !skillMdDigest)
    .map(({ skillId }) => skillId);
  const fullClosureSkillIds = [...new Set([...autoSkillIds, ...legacyMetadataSkillIds])].sort();
  const autoSkillSet = new Set(autoSkillIds);
  const selectedEntries = fullClosureSkillIds.map((skillId) => {
    const governed = manifestById.get(skillId);
    if (!governed) {
      if (profile.activeSkills.includes(skillId)) throw new Error(`Active profile skill is missing from the manifest: ${skillId}`);
      return { skillId, governed: null, skillRoot: '', profiles: profilesBySkill.get(skillId) || [] };
    }
    return {
      skillId,
      governed,
      skillRoot: path.dirname(safeInstructionPath(profile.authorityRoot, governed.relativePath)),
      profiles: profilesBySkill.get(skillId) || [],
    };
  });
  const governedEntries = selectedEntries.filter(({ governed }) => governed);
  const inventory = await collectSkillsInventory({
    ...options,
    maxDepth: 0,
    roots: governedEntries.map(({ skillId, skillRoot }, priority) => ({
      surface: 'pi-dispatch', root: skillRoot, authority: true, priority, surfaces: ['pi-dispatch'], skillId,
    })),
  });
  if (inventory.issues.length) throw new Error(`Active skill closure scan failed: ${inventory.issues[0].message}`);
  const currentById = new Map(inventory.definitions.map((definition) => [definition.skillId, definition]));
  const skills = [];
  const blocked = manifest.skills
    .filter((skill) => skill.trust.status === 'blocked')
    .map((skill) => skill.skillId)
    .sort();
  const unavailable = [];
  for (const { skillId, governed, profiles } of selectedEntries) {
    const activation = profile.activeSkills.includes(skillId) ? 'hot' : 'cold';
    const activationPolicy = autoSkillSet.has(skillId) ? 'auto' : 'explicit-only';
    if (!governed) {
      unavailable.push({ skillId, activation, profiles, reason: 'missing-manifest-entry' });
      continue;
    }
    if (governed.trust.status === 'blocked') {
      continue;
    }
    const current = currentById.get(skillId);
    const currentSkillMdDigest = current ? await observedSkillMdDigest(current) : '';
    if (!current || current.digest !== governed.digest
      || (governed.skillMdDigest && currentSkillMdDigest !== governed.skillMdDigest)) {
      if (activation === 'hot') throw new Error(`Active skill content changed since the sealed manifest: ${skillId}`);
      unavailable.push({ skillId, activation, profiles, reason: 'sealed-content-drift' });
      continue;
    }
    if (!current.description || current.name !== governed.name || current.name !== skillId) {
      if (activation === 'hot') throw new Error(`Active skill identity or description is invalid: ${skillId}`);
      unavailable.push({ skillId, activation, profiles, reason: 'invalid-identity-or-description' });
      continue;
    }
    if (current.issues?.length) {
      const detail = current.issues.join('; ');
      if (activation === 'hot') throw new Error(`Active skill definition is invalid: ${skillId} (${detail})`);
      unavailable.push({ skillId, activation, profiles, reason: 'invalid-definition', detail });
      continue;
    }
    const routeCheck = activationPolicy === 'auto' ? validatedRouteHints(skillId, activation, current) : null;
    if (routeCheck?.invalid) {
      unavailable.push({ skillId, activation, profiles, reason: 'invalid-route-pattern', detail: routeCheck.invalid });
      continue;
    }
    skills.push({
      skillId,
      name: current.name,
      description: current.description,
      route: routeCheck?.route || null,
      hintsSource: routeCheck ? current.routeSource || 'frontmatter'
        : activationPolicy === 'auto' && hasBuiltinRouteHints(skillId) ? 'builtin' : 'none',
      instructionPath: normalizeRel(current.skillMdPath),
      closureDigest: governed.digest,
      skillMdDigest: currentSkillMdDigest,
      sealedSkillMdDigest: governed.skillMdDigest || null,
      trust: governed.trust,
      activation,
      activationPolicy,
      verification: 'sealed-closure',
      profiles,
    });
  }
  const fullClosureSkillSet = new Set(fullClosureSkillIds);
  for (const governed of manifest.skills) {
    if (fullClosureSkillSet.has(governed.skillId) || governed.trust.status === 'blocked') continue;
    const instructionPath = safeInstructionPath(profile.authorityRoot, governed.relativePath);
    let content;
    try {
      content = await fs.readFile(instructionPath, 'utf8');
    } catch (error) {
      unavailable.push({ skillId: governed.skillId, activation: 'cold', profiles: [], reason: 'missing-definition' });
      continue;
    }
    const skillMdDigest = `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
    if (skillMdDigest !== governed.skillMdDigest) {
      unavailable.push({ skillId: governed.skillId, activation: 'cold', profiles: [], reason: 'sealed-skill-metadata-drift' });
      continue;
    }
    const frontmatter = parseSkillFrontmatter(content);
    const name = String(frontmatter.name || governed.name || governed.skillId).trim();
    const description = String(frontmatter.description || '').trim();
    if (name !== governed.name || name !== governed.skillId || !description) {
      unavailable.push({ skillId: governed.skillId, activation: 'cold', profiles: [], reason: 'invalid-identity-or-description' });
      continue;
    }
    skills.push({
      skillId: governed.skillId,
      name,
      description,
      route: null,
      hintsSource: 'none',
      instructionPath: normalizeRel(instructionPath),
      closureDigest: governed.digest,
      skillMdDigest: governed.skillMdDigest,
      trust: governed.trust,
      activation: 'cold',
      activationPolicy: 'explicit-only',
      verification: 'sealed-metadata-closure-on-resolve',
      profiles: [],
    });
  }
  const availableSkillIds = new Set(skills.map(({ skillId }) => skillId));
  const availableEntries = manifest.skills.filter(({ skillId }) => availableSkillIds.has(skillId));
  const coldSkillCount = skills.filter((skill) => skill.activationPolicy === 'auto' && skill.activation === 'cold').length;
  const hintsSources = { sidecar: 0, frontmatter: 0, builtin: 0, none: 0 };
  for (const skill of skills.filter((skill) => skill.activationPolicy === 'auto')) {
    const source = skill.hintsSource;
    hintsSources[source] = (hintsSources[source] || 0) + 1;
  }
  return {
    schemaVersion: 1,
    status: 'ready',
    governanceMode: 'sealed-activation-catalog',
    authorityRoot: profile.authorityRoot,
    hintsSources,
    catalogDigest: activeClosureDigest(availableEntries),
    sealedCatalogDigest: manifest.catalogDigest,
    profileDigest: profileDigest(profile.activeProfiles, profile.activeSkills, profile.profiles || []),
    activeProfiles: profile.activeProfiles,
    profiles: (profile.profiles || []).map(({ name, description, extends: inherited = [], skills: profileSkills = [] }) => ({
      name, description, extends: inherited, skills: profileSkills,
      activation: profile.activeProfiles.includes(name) ? 'hot' : 'cold',
    })),
    activeSkillCount: skills.filter((skill) => skill.activationPolicy === 'auto' && skill.activation === 'hot').length,
    coldSkillCount,
    dormantSkillCount: skills.filter((skill) => skill.activationPolicy === 'explicit-only').length,
    activationPolicies: {
      auto: skills.filter((skill) => skill.activationPolicy === 'auto').length,
      explicitOnly: skills.filter((skill) => skill.activationPolicy === 'explicit-only').length,
      hostOnly: 0,
      retired: 0,
    },
    blocked,
    unavailable,
    skills,
  };
}

