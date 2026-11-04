import { uniqueSorted, inferSkillCategories, inferSkillKeywords, scoreSkillForQuery, selectRecommendationCandidates } from './skills-routing-score.mjs';
export { scoreSkillForQuery, selectRecommendationCandidates } from './skills-routing-score.mjs';
import { nowIso } from './fs-actions.mjs';
import {
  collectHostSkillsInventory,
  collectSkillsInventory,
  resolveSkillsLocation,
  skillSourceScope,
} from './skills-inventory.mjs';
import { buildSkillsManifestAudit } from './skills-manifest.mjs';

export { defaultSkillRoots } from './skills-inventory.mjs';

function groupDefinitions(definitions) {
  const groups = new Map();
  for (const definition of definitions) {
    if (!groups.has(definition.skillId)) groups.set(definition.skillId, []);
    groups.get(definition.skillId).push(definition);
  }
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
}

function groupHostDefinitions(definitions) {
  const groups = new Map();
  for (const definition of definitions) {
    const qualifiedId = definition.hostNamespace
      ? `${definition.hostNamespace}:${definition.skillId}`
      : definition.skillId;
    if (!groups.has(qualifiedId)) groups.set(qualifiedId, []);
    groups.get(qualifiedId).push(definition);
  }
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
}

function selectedDefinition(definitions) {
  return [...definitions].sort((a, b) => (
    Number(b.authority) - Number(a.authority)
    || a.priority - b.priority
    || a.discoveryPath.localeCompare(b.discoveryPath)
  ))[0];
}

function groupClassification(definitions) {
  const realPaths = uniqueSorted(definitions.map((definition) => definition.realPath));
  const digests = uniqueSorted(definitions.map((definition) => definition.digest));
  if (definitions.length <= 1) return 'single';
  if (realPaths.length === 1) return 'alias';
  if (digests.length === 1) return 'identical-copy';
  return 'divergent';
}

function registrySkill(definitions) {
  const selected = selectedDefinition(definitions);
  const paths = uniqueSorted(definitions.map((definition) => definition.discoveryPath));
  const surfaces = uniqueSorted(definitions.flatMap((definition) => definition.surfaces || [definition.surface]));
  const scopes = uniqueSorted(definitions.map((definition) => definition.scope || skillSourceScope(definition)));
  const sources = [...definitions]
    .sort((left, right) => (
      left.priority - right.priority
      || left.discoveryPath.localeCompare(right.discoveryPath)
    ))
    .map((definition) => ({
      surface: definition.surface,
      scope: definition.scope || skillSourceScope(definition),
      authority: definition.authority === true,
      project: definition.project === true,
      projectRoot: definition.projectRoot || '',
      path: definition.discoveryPath,
      realPath: definition.realPath,
      sourceKind: definition.sourceKind,
      digest: definition.digest,
      skillMdDigest: definition.skillMdDigest,
    }));
  const classification = groupClassification(definitions);
  const issues = uniqueSorted(definitions.flatMap((definition) => definition.issues));
  if (classification === 'identical-copy') issues.push('identical copies across discovery roots');
  if (classification === 'divergent') issues.push('divergent definitions across discovery roots');
  const categories = inferSkillCategories(selected.name, selected.description);
  return {
    skillId: selected.skillId,
    name: selected.name,
    surface: surfaces.length > 1 ? 'mixed' : surfaces[0],
    surfaces,
    scope: scopes.length > 1 ? 'mixed' : scopes[0],
    scopes,
    path: selected.discoveryPath,
    paths,
    sources,
    description: selected.description,
    route: selected.route || null,
    routeSource: selected.routeSource || 'none',
    closureDigest: selected.digest,
    skillMdDigest: selected.skillMdDigest,
    authority: selected.authority === true,
    categories,
    keywords: inferSkillKeywords(selected.name, selected.description, categories),
    aliases: uniqueSorted([`/${selected.name}`, `$${selected.name}`, selected.name]),
    health: {
      hasSkillMd: true,
      hasDescription: Boolean(selected.description),
      duplicatePaths: paths.length,
      issues: uniqueSorted(issues),
    },
  };
}

function hostCapability(qualifiedId, definitions) {
  const selected = selectedDefinition(definitions);
  const skill = registrySkill(definitions);
  const qualifiedName = selected.hostNamespace
    ? `${selected.hostNamespace}:${selected.name}`
    : selected.name;
  return {
    ...skill,
    skillId: qualifiedId,
    qualifiedName,
    invocation: `$${qualifiedName}`,
    namespace: selected.hostNamespace,
    portable: false,
    hostProvided: true,
    readOnly: true,
  };
}

export async function buildSkillsRegistry(options = {}) {
  const [inventory, hostInventory] = await Promise.all([
    collectSkillsInventory(options),
    collectHostSkillsInventory(options),
  ]);
  const skills = groupDefinitions(inventory.definitions).map(([, definitions]) => registrySkill(definitions));
  const hostCapabilities = groupHostDefinitions(hostInventory.definitions)
    .map(([qualifiedId, definitions]) => hostCapability(qualifiedId, definitions));
  return {
    schemaVersion: 1,
    lastUpdated: nowIso(),
    totalSkills: skills.length,
    hostCapabilityCount: hostCapabilities.length,
    roots: inventory.roots.map((rootInfo) => ({
      surface: rootInfo.surface,
      surfaces: rootInfo.surfaces,
      scope: rootInfo.scope || skillSourceScope(rootInfo),
      authority: rootInfo.authority === true,
      path: rootInfo.path,
      exists: rootInfo.exists,
    })),
    hostRoots: hostInventory.roots.map((rootInfo) => ({
      surface: rootInfo.surface,
      surfaces: rootInfo.surfaces,
      scope: rootInfo.scope || skillSourceScope(rootInfo),
      path: rootInfo.path,
      exists: rootInfo.exists,
      portable: false,
      readOnly: true,
    })),
    skills,
    hostCapabilities,
  };
}

export async function buildSkillsAudit(options = {}) {
  const [inventory, governance] = await Promise.all([
    collectSkillsInventory(options),
    buildSkillsManifestAudit(options),
  ]);
  const groups = groupDefinitions(inventory.definitions).map(([skillId, definitions]) => ({
    skillId,
    classification: groupClassification(definitions),
    selectedPath: selectedDefinition(definitions).discoveryPath,
    definitions,
  }));
  const conflicts = groups.filter((group) => group.classification === 'divergent');
  const identicalCopies = groups.filter((group) => group.classification === 'identical-copy');
  const aliases = groups.filter((group) => group.classification === 'alias');
  const brokenLinks = inventory.issues.filter((issue) => issue.kind === 'broken-symlink');
  const syncConflictArtifacts = inventory.issues.filter((issue) => issue.kind === 'sync-conflict-artifact');
  return {
    schemaVersion: 1,
    generatedAt: nowIso(),
    authorityRoot: inventory.authorityRoot,
    status: conflicts.length || brokenLinks.length || syncConflictArtifacts.length || governance.status === 'fail'
      ? 'fail'
      : governance.status === 'warn' ? 'warn' : 'pass',
    summary: {
      roots: inventory.roots.length,
      existingRoots: inventory.roots.filter((rootInfo) => rootInfo.exists).length,
      definitions: inventory.definitions.length,
      globalDefinitions: inventory.definitions.filter((definition) => definition.scope === 'global').length,
      nonGlobalDefinitions: inventory.definitions.filter((definition) => definition.scope === 'non-global').length,
      hostDefinitions: inventory.definitions.filter((definition) => definition.scope === 'host').length,
      uniqueSkills: groups.length,
      aliases: aliases.length,
      identicalCopies: identicalCopies.length,
      conflicts: conflicts.length,
      brokenLinks: brokenLinks.length,
      syncConflictArtifacts: syncConflictArtifacts.length,
    },
    roots: inventory.roots.map((rootInfo) => ({
      surface: rootInfo.surface,
      surfaces: rootInfo.surfaces,
      scope: rootInfo.scope || skillSourceScope(rootInfo),
      path: rootInfo.path,
      realPath: rootInfo.realPath,
      authority: rootInfo.authority,
      exists: rootInfo.exists,
      definitionCount: rootInfo.definitions.length,
      issues: rootInfo.issues,
    })),
    conflicts,
    identicalCopies,
    aliases,
    issues: inventory.issues,
    definitions: inventory.definitions,
    governance,
  };
}

export async function commandSkillsList(options, context) {
  const registry = await buildSkillsRegistry(options);
  context.output(registry, options, (data) => {
    console.log(`Indexed ${data.totalSkills} portable skills and ${data.hostCapabilityCount} host capabilities.`);
    for (const skill of data.skills) {
      console.log(`- ${skill.name} [${skill.surface}/${skill.scope}] ${skill.categories.join(', ')}`);
    }
    for (const skill of data.hostCapabilities) {
      console.log(`- ${skill.qualifiedName} [host, read-only] ${skill.categories.join(', ')}`);
    }
  });
}

export async function commandSkillsRecommend(options, context) {
  const query = String(options.query || '').trim();
  if (!query) throw new Error('skills recommend requires --query <task>');
  const registry = await buildSkillsRegistry(options);
  const [recommendations, hostCapabilities] = await Promise.all([
    recommendSkills(query, { ...options, registry }),
    recommendHostSkills(query, { ...options, registry }),
  ]);
  context.output({
    query,
    count: recommendations.length,
    recommendations,
    hostCapabilityCount: hostCapabilities.length,
    hostCapabilities,
  }, options, (data) => {
    console.log(`Skill recommendations for: ${data.query}`);
    for (const item of data.recommendations) {
      console.log(`- ${item.name} [${item.surface}/${item.scope}] (${item.score}): ${item.reasons.join(', ')}`);
    }
    for (const item of data.hostCapabilities) {
      console.log(`- ${item.invocation} [host, read-only] (${item.score}): ${item.reasons.join(', ')}`);
    }
  });
}

export async function recommendSkills(query, options = {}) {
  const registry = options.registry || await buildSkillsRegistry(options);
  const allowed = options.allowedSkills ? new Set(options.allowedSkills) : null;
  const scored = registry.skills
    .filter((skill) => !allowed || allowed.has(skill.skillId))
    .map((skill) => ({ skill, ...scoreSkillForQuery(skill, query) }))
    .filter((entry) => entry.score > 0);
  const recommendations = selectRecommendationCandidates(scored)
    .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name))
    .slice(0, Number(options.limit || 8))
    .map((entry) => ({
      skillId: entry.skill.skillId,
      name: entry.skill.name,
      surface: entry.skill.surface,
      scope: entry.skill.scope,
      path: entry.skill.path,
      score: entry.score,
      categories: entry.skill.categories,
      reasons: entry.reasons,
      description: entry.skill.description,
    }));
  return recommendations;
}

export async function recommendHostSkills(query, options = {}) {
  const registry = options.registry || await buildSkillsRegistry(options);
  return registry.hostCapabilities
    .map((skill) => ({ skill, ...scoreSkillForQuery(skill, query) }))
    .filter((entry) => (
      entry.score > 0
      && entry.reasons.some((reason) => !reason.startsWith('category:'))
    ))
    .sort((a, b) => b.score - a.score || a.skill.qualifiedName.localeCompare(b.skill.qualifiedName))
    .slice(0, Number(options.hostLimit || options.limit || 8))
    .map((entry) => ({
      skillId: entry.skill.skillId,
      name: entry.skill.name,
      qualifiedName: entry.skill.qualifiedName,
      invocation: entry.skill.invocation,
      surface: entry.skill.surface,
      scope: entry.skill.scope,
      path: entry.skill.path,
      score: entry.score,
      categories: entry.skill.categories,
      reasons: entry.reasons,
      description: entry.skill.description,
      portable: false,
      authority: 'host',
      readOnly: true,
    }));
}

export async function commandSkillsAudit(options, context) {
  const audit = await buildSkillsAudit(options);
  context.output(audit, options, (data) => {
    console.log(`Skills audit: ${data.status}`);
    console.log(`Authority: ${data.authorityRoot}`);
    console.log(`Definitions: ${data.summary.definitions}; conflicts: ${data.summary.conflicts}; broken links: ${data.summary.brokenLinks}`);
    console.log(`Governance: ${data.governance.status}; revision: ${data.governance.manifest?.revision || 'unsealed'}`);
  });
  return audit;
}

export async function commandSkillsLocation(options, context) {
  const location = resolveSkillsLocation(options);
  const audit = await buildSkillsAudit(options);
  const result = {
    schemaVersion: 1,
    source: location.source,
    authorityRoot: audit.authorityRoot,
    exists: audit.roots.some((rootInfo) => rootInfo.authority && rootInfo.exists),
    realPath: audit.roots.find((rootInfo) => rootInfo.authority)?.realPath || '',
  };
  context.output(result, options, (data) => {
    console.log(`Skills authority: ${data.authorityRoot}`);
    console.log(`Source: ${data.source}; exists: ${data.exists}`);
  });
  return result;
}
