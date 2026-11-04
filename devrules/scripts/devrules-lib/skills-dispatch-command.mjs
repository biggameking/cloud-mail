import path from 'node:path';
import { normalizeRel } from './fs-actions.mjs';
import { collectSkillsInventory, normalizeSkillId } from './skills-inventory.mjs';
import { readSkillsManifest } from './skills-manifest.mjs';
import { buildSkillsProfileStatus } from './skills-profiles.mjs';
import { hasBuiltinRouteHints, routeSkillDispatch } from '../../hooks/skill-dispatch.mjs';
import { buildSkillsDispatchIndex, safeInstructionPath, observedSkillMdDigest, validatedRouteHints } from './skills-dispatch-index.mjs';

export { buildSkillsDispatchIndex } from './skills-dispatch-index.mjs';
export { commandSkillsRouteMigrate, removeLegacyRouteFrontmatter, splitRouteAlternations } from './skills-route-migration.mjs';

export async function commandSkillsDispatchIndex(options, context) {
  const result = await buildSkillsDispatchIndex(options);
  context.output(result, options, (data) => {
    console.log(`Skill dispatch index: ${data.activeSkillCount} hot + ${data.coldSkillCount} cold auto + ${data.dormantSkillCount} explicit-only skill(s); ${data.catalogDigest}`);
  });
  return result;
}

export async function commandSkillsDispatchRoute(options, context) {
  const query = String(options.query || '').trim();
  if (!query) throw new Error('skills dispatch route requires --query <task>');
  const index = await buildSkillsDispatchIndex(options);
  const receipt = routeSkillDispatch(index, query, options);
  const result = receipt || {
    schemaVersion: 1,
    status: 'no-match',
    catalogDigest: index.catalogDigest,
    profileDigest: index.profileDigest,
    activeProfiles: index.activeProfiles,
    selected: [],
  };
  context.output(result, options, (data) => {
    console.log(`Skill dispatch route: ${data.status}`);
    for (const skill of data.selected) console.log(`- ${skill.skillId}: ${skill.instructionPath}`);
  });
  return result;
}

export async function commandSkillsDispatchResolve(options, context) {
  const skillId = normalizeSkillId(options.skill);
  if (!options.skill) throw new Error('skills dispatch resolve requires --skill <id>');
  const profile = await buildSkillsProfileStatus(options);
  const { manifest } = await readSkillsManifest(profile.authorityRoot);
  if (!manifest) throw new Error('Skill dispatch resolve requires a sealed authority manifest.');
  const governed = manifest.skills.find((skill) => skill.skillId === skillId);
  if (!governed) throw new Error(`Skill is not present in the sealed authority: ${skillId}`);
  if (governed.trust.status === 'blocked') throw new Error(`Skill is blocked by governance: ${skillId}`);
  const instructionPath = safeInstructionPath(profile.authorityRoot, governed.relativePath);
  const skillRoot = path.dirname(instructionPath);
  const inventory = await collectSkillsInventory({
    ...options,
    maxDepth: 0,
    roots: [{ surface: 'pi-dispatch-resolve', root: skillRoot, authority: true, priority: 0, surfaces: ['pi-dispatch-resolve'], skillId }],
  });
  if (inventory.issues.length || inventory.definitions.length !== 1) {
    throw new Error(`Skill closure cannot be resolved safely: ${skillId}`);
  }
  const current = inventory.definitions[0];
  const currentSkillMdDigest = await observedSkillMdDigest(current);
  if (current.digest !== governed.digest
    || (governed.skillMdDigest && currentSkillMdDigest !== governed.skillMdDigest)) {
    throw new Error(`Skill content changed since the sealed manifest: ${skillId}`);
  }
  if (!current.description || current.name !== governed.name || current.name !== skillId) {
    throw new Error(`Skill identity or description is invalid: ${skillId}`);
  }
  if (current.issues?.length) throw new Error(`Skill definition is invalid: ${skillId} (${current.issues.join('; ')})`);
  const routeCheck = validatedRouteHints(skillId, 'hot', current);
  const profiles = (profile.profiles || [])
    .filter((candidate) => (candidate.skills || []).includes(skillId))
    .map((candidate) => candidate.name);
  const result = {
    schemaVersion: 1,
    status: 'ready',
    skillId,
    name: current.name,
    description: current.description,
    route: routeCheck?.route || null,
    hintsSource: routeCheck ? current.routeSource || 'frontmatter' : hasBuiltinRouteHints(skillId) ? 'builtin' : 'none',
    instructionPath: normalizeRel(current.skillMdPath),
    closureDigest: governed.digest,
    skillMdDigest: currentSkillMdDigest,
    sealedSkillMdDigest: governed.skillMdDigest || null,
    metadataVerification: governed.skillMdDigest ? 'sealed-skill-md' : 'sealed-closure',
    sealedCatalogDigest: manifest.catalogDigest,
    trust: governed.trust,
    activation: profile.activeSkills.includes(skillId) ? 'hot' : 'cold',
    activationPolicy: profiles.length || routeCheck || hasBuiltinRouteHints(skillId) ? 'auto' : 'explicit-only',
    profiles,
  };
  context.output(result, options, (data) => {
    console.log(`Skill dispatch resolve: ${data.skillId} (${data.activation}) -> ${data.instructionPath}`);
  });
  return result;
}
