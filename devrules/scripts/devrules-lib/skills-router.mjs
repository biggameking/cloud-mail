import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeRel } from './fs-actions.mjs';
import {
  collectSkillsInventory,
  normalizeSkillId,
  resolveSkillsLocation,
} from './skills-inventory.mjs';
import { readSkillsManifest } from './skills-manifest.mjs';
import {
  buildSkillsProfileStatus,
  resolveNamedSkillProfiles,
} from './skills-profiles.mjs';
import {
  buildSkillsRegistry,
  recommendHostSkills,
} from './skills-registry.mjs';
import { buildSkillsDispatchIndex, commandSkillsDispatchResolve } from './skills-dispatch-command.mjs';
import { loadRepoConfig } from './repo-config.mjs';
import { routeSkillDispatch } from '../../hooks/skill-dispatch.mjs';
import { loadSkillRouteJudgmentOptions, resolveSkillRouteJudgment } from './skills-route-judgment.mjs';

function uniqueSorted(values) {
  return [...new Set((values || []).filter(Boolean))].sort((left, right) => (
    left < right ? -1 : left > right ? 1 : 0
  ));
}

async function governedRoutingState(options = {}) {
  const authorityRoot = resolveSkillsLocation(options).authorityRoot;
  const manifest = (await readSkillsManifest(authorityRoot)).manifest;
  if (!manifest) throw new Error('Skill routing requires a sealed authority manifest; do not route an ungoverned Skill.');
  const profileStatus = await buildSkillsProfileStatus(options);
  return {
    authorityRoot,
    manifest,
    profileStatus,
    manifestById: new Map(manifest.skills.map((skill) => [skill.skillId, skill])),
  };
}

async function requestedRoutingSkills(options, state) {
  const explicitProfiles = String(options.profiles || '').split(',').map((item) => item.trim()).filter(Boolean);
  let projectSkills = { profiles: [], required: [], optional: [] };
  if (options.repo) {
    const loaded = await loadRepoConfig(path.resolve(String(options.repo)));
    if (loaded.malformed) throw new Error(`Project devrules config is malformed: ${loaded.configPath}`);
    projectSkills = loaded.config.skills;
  }
  const profiles = uniqueSorted([...explicitProfiles, ...(projectSkills.profiles || [])]);
  const required = uniqueSorted(projectSkills.required || []);
  if (profiles.length) {
    return {
      source: explicitProfiles.length ? 'explicit-profiles' : 'project-config',
      optional: projectSkills.optional || [],
      profiles,
      skills: uniqueSorted([...(await resolveNamedSkillProfiles(profiles, options)), ...required]),
    };
  }
  if (required.length) return { source: 'project-config', profiles: [], skills: required, optional: projectSkills.optional || [] };
  if (['active', 'drifted'].includes(state.profileStatus.status)) {
    return {
      source: 'active-device-profile',
      optional: projectSkills.optional || [],
      profiles: state.profileStatus.activeProfiles,
      skills: state.profileStatus.activeSkills,
    };
  }
  return {
    source: 'sealed-authority',
    optional: projectSkills.optional || [],
    profiles: [],
    skills: state.manifest.skills.map((skill) => skill.skillId),
  };
}

async function hostRecommendations(query, options) {
  const registry = await buildSkillsRegistry(options);
  return recommendHostSkills(query, {
    ...options,
    registry,
    hostLimit: options.hostLimit || 4,
  });
}

// Optional request/result usage: docs/skills-route-judgment.md.
/**
 * Put the Skills that routed workflows declare as required ahead of keyword
 * matches. A required Skill outside the allowed index is reported, not added.
 */
export function mergeWorkflowRequiredSkills(selected, routes, indexSkills, unavailable = []) {
  const requiredBy = new Map();
  for (const route of routes || []) {
    for (const skillId of route.activation?.requiredSkills || []) {
      requiredBy.set(skillId, [...(requiredBy.get(skillId) || []), route.id]);
    }
  }
  if (!requiredBy.size) return { recommendations: selected, workflowRequirements: [] };
  const workflowRequirements = [];
  const added = [];
  const annotated = selected.map((item) => (requiredBy.has(item.skillId)
    ? { ...item, scope: 'workflow-required', requiredBy: requiredBy.get(item.skillId) } : item));
  for (const [skillId, workflows] of requiredBy) {
    const entry = indexSkills.find((skill) => skill.skillId === skillId);
    const missing = unavailable.find((skill) => skill.skillId === skillId);
    for (const workflow of workflows) {
      workflowRequirements.push(entry ? { workflow, skillId, status: 'recommended' }
        : { workflow, skillId, status: 'unavailable', ...(missing?.reason ? { reason: missing.reason } : {}) });
    }
    if (!entry || selected.some((item) => item.skillId === skillId)) continue;
    const { route, ...metadata } = entry;
    added.push({ ...metadata, score: null, reasons: workflows.map((id) => `required by workflow ${id}`), scope: 'workflow-required', requiredBy: workflows });
  }
  return { recommendations: [...added, ...annotated], workflowRequirements };
}

async function routedWorkflows(query, options) {
  let routing;
  try {
    // Loaded lazily: a partial or sandboxed install without workflow routing
    // simply has no workflow obligations to add.
    routing = await import('./routing-command.mjs');
  } catch {
    return [];
  }
  const args = routing.parseRoutingArgs(['--repo', path.resolve(String(options.repo || '.')), '--prompt', query]);
  try {
    return routing.compactRoutingResult(routing.executeRoutingQuery(args).result).routes || [];
  } catch {
    // A repository without devrules routing has no workflow obligations to add.
    return [];
  }
}

export async function buildSkillRoute(query, options = {}) {
  const judgmentOptions = await loadSkillRouteJudgmentOptions(options, query);
  // In the optional lane, finish unrelated async inventory work before the
  // governed snapshot. No async scan may stale a consumed judgment afterward.
  const earlyHostCapabilities = judgmentOptions ? await hostRecommendations(query, options) : null;
  const state = await governedRoutingState(options);
  const selection = await requestedRoutingSkills(options, state);
  const index = await buildSkillsDispatchIndex(options);
  let receipt;
  // Re-route after removing a drifted candidate, and verify any replacement.
  // Each pass resolves or removes an entry, so no unchanged retry is possible.
  while (true) {
    receipt = routeSkillDispatch(index, query, options);
    const pending = (receipt?.selected || []).filter(({ verification }) => verification === 'sealed-metadata-closure-on-resolve');
    if (!pending.length) break;
    for (const selected of pending) {
      try {
        await commandSkillsDispatchResolve({ ...options, skill: selected.skillId }, { output() {} });
        index.skills.find(({ skillId }) => skillId === selected.skillId).verification = 'sealed-closure';
      } catch (error) {
        if (!/changed since the sealed manifest/.test(error.message)) throw error;
        index.unavailable.push({ skillId: selected.skillId, activation: 'cold', profiles: [], reason: 'sealed-content-drift' });
        index.skills = index.skills.filter(({ skillId }) => skillId !== selected.skillId);
        index.activationPolicies.explicitOnly -= 1;
        index.dormantSkillCount -= 1;
      }
    }
  }
  const judged = resolveSkillRouteJudgment(index, query, receipt, judgmentOptions && {
    ...judgmentOptions, projectRoot: path.resolve(String(options.repo || '.')),
    // Required/optional declarations are not an exclusion list. Only an
    // explicit --profiles query narrows discovery; all declarations are bound.
    selectionContext: selection,
    allowedSkills: selection.source === 'explicit-profiles' ? selection.skills : null,
  });
  if (judged.judgment?.reason === 'sensitive-material') throw new Error('sensitive-material');
  receipt = judged.receipt;
  const required = mergeWorkflowRequiredSkills(receipt?.selected || [], await routedWorkflows(query, options), index.skills, index.unavailable);
  const recommendations = required.recommendations.map((recommendation) => {
    const governed = state.manifestById.get(recommendation.skillId);
    return {
      skillId: recommendation.skillId,
      name: recommendation.name,
      surface: 'governed-dispatch',
      scope: recommendation.scope || 'authority',
      ...(recommendation.requiredBy ? { requiredBy: recommendation.requiredBy } : {}),
      path: recommendation.instructionPath,
      score: recommendation.score,
      reasons: recommendation.reasons,
      description: recommendation.description,
      trust: recommendation.trust,
      provenance: governed?.provenance || null,
      invocation: `$${recommendation.name}`,
      activation: recommendation.activation,
      activationPolicy: recommendation.activationPolicy || 'auto',
      verification: recommendation.verification || 'sealed-closure',
      hintsSource: recommendation.hintsSource || 'none',
      resolveCommand: `devrules skills dispatch resolve --skill ${recommendation.skillId} --json`,
    };
  });
  const hostCapabilities = earlyHostCapabilities ?? await hostRecommendations(query, options);
  return {
    schemaVersion: 1,
    status: index.unavailable.length || index.blocked.length ? 'degraded' : 'ready',
    governanceMode: index.governanceMode,
    routingEngine: 'skills-dispatch-v1',
    query,
    source: selection.source,
    profiles: selection.profiles,
    allowedSkillCount: index.skills.length,
    activationPolicies: index.activationPolicies,
    blocked: index.blocked,
    unavailable: index.unavailable,
    routeStatus: receipt?.status || 'no-match',
    routeReceipt: receipt || null,
    count: recommendations.length,
    recommendations,
    workflowRequirements: required.workflowRequirements,
    hostCapabilityCount: hostCapabilities.length,
    hostCapabilities,
    ...(judged.judgment ? { judgment: judged.judgment } : {}),
  };
}

export async function commandSkillsRoute(options, context) {
  const query = String(options.query || '').trim();
  if (!query) throw new Error('skills route requires --query <task>');
  const result = await buildSkillRoute(query, options);
  context.output(result, options, (data) => {
    console.log(`Skill route (${data.source}): ${data.query}`);
    if (data.judgment) console.log(`Judgment: ${data.judgment.status}; candidate-only (use --json for request data).`);
    for (const item of data.recommendations) {
      const rank = item.requiredBy ? `required by ${item.requiredBy.join(', ')}` : item.score;
      console.log(`- ${item.invocation} (${rank}, ${item.trust?.status || 'unknown'}): ${item.path}`);
    }
    for (const item of data.hostCapabilities) {
      console.log(`- ${item.invocation} (${item.score}, host read-only): ${item.path}`);
    }
    for (const item of (data.workflowRequirements || []).filter(({ status }) => status === 'unavailable')) {
      console.log(`! ${item.workflow} requires ${item.skillId}, which is unavailable (${item.reason || 'not allowed'}).`);
    }
  });
  return result;
}

export async function commandSkillsResolve(options, context) {
  const skillId = normalizeSkillId(options.skill);
  if (!options.skill) throw new Error('skills resolve requires --skill <id>');
  const state = await governedRoutingState(options);
  const governed = state.manifestById.get(skillId);
  if (!governed) throw new Error(`Skill is not present in the sealed authority: ${skillId}`);
  if (governed.trust.status === 'blocked') throw new Error(`Skill is blocked by governance: ${skillId}`);
  const authorityRoot = path.resolve(state.authorityRoot);
  const skillRoot = path.resolve(authorityRoot, governed.relativePath);
  if (skillRoot === authorityRoot || !skillRoot.startsWith(`${authorityRoot}${path.sep}`)) {
    throw new Error(`Skill manifest path escapes the authority root: ${governed.relativePath}`);
  }
  const roots = [{
    surface: 'governed-resolve',
    root: skillRoot,
    authority: true,
    priority: 0,
    surfaces: ['governed-resolve'],
    skillId,
  }];
  const inventory = await collectSkillsInventory({ ...options, maxDepth: 0, roots });
  const definitions = inventory.definitions.filter((definition) => definition.skillId === skillId);
  if (definitions.length !== 1) throw new Error(`Expected exactly one authority definition for ${skillId}; found ${definitions.length}`);
  const definition = definitions[0];
  if (definition.digest !== governed.digest || definition.skillMdDigest !== governed.skillMdDigest) {
    throw new Error(`Skill content changed since the sealed manifest: ${skillId}`);
  }
  const result = {
    schemaVersion: 1,
    skillId,
    name: definition.name,
    path: definition.discoveryPath,
    instructionPath: definition.skillMdPath,
    digest: definition.digest,
    trust: governed.trust,
    provenance: governed.provenance,
    invocation: `$${definition.name}`,
    body: options['include-body'] === true ? await fs.readFile(definition.skillMdPath, 'utf8') : null,
  };
  context.output(result, options, (data) => {
    console.log(`Skill ${data.skillId}: ${data.instructionPath}`);
    console.log(`Trust: ${data.trust.status}; provenance: ${data.provenance.kind}; invoke: ${data.invocation}`);
  });
  return result;
}

export async function auditProjectSkillRequirements(skillsConfig, options = {}) {
  const profiles = uniqueSorted(skillsConfig?.profiles || []);
  const required = uniqueSorted(skillsConfig?.required || []);
  if (!profiles.length && !required.length) return { issues: [], recommendations: [], resolvedSkills: [] };
  const issues = [];
  const recommendations = [];
  try {
    const state = await governedRoutingState(options);
    let resolved = [...required];
    if (profiles.length) resolved.push(...await resolveNamedSkillProfiles(profiles, options));
    resolved = uniqueSorted(resolved);
    for (const skillId of resolved) {
      const skill = state.manifestById.get(skillId);
      if (!skill) {
        issues.push({ severity: 'error', message: `Required governed skill is missing from the authority: ${skillId}` });
      } else if (skill.trust.status === 'blocked') {
        issues.push({ severity: 'error', message: `Required governed skill is blocked: ${skillId}` });
      } else if (skill.trust.status === 'review') {
        recommendations.push({ level: 3, message: `Required governed skill still needs trust review: ${skillId}` });
      }
    }
    return { issues, recommendations, resolvedSkills: resolved };
  } catch (error) {
    issues.push({ severity: 'error', message: `Project skill requirements cannot be resolved: ${error.message}` });
    return { issues, recommendations, resolvedSkills: [] };
  }
}
