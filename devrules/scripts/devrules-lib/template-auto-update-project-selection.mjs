import fs from 'node:fs/promises';
import path from 'node:path';

import { projectActiveDeviceId, resolveDeviceProfile } from '../../hooks/project-portfolio-core.mjs';
import { currentDeviceId, mergeRegistryAuthorityRecords, workspaceRecordsForDevice } from './device-registry.mjs';
import { declaresTemplateIdentity, isGitRepo } from './repo-discovery.mjs';
import { readProjectInstanceManifest } from './project-instance-manifest.mjs';
import { safeRealpath } from './workspace-runtime.mjs';

function portable(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/$/, '');
}

function disabledActivityMetrics() {
  return {
    observedProjectCount: 0,
    statusCounts: {},
    lastSurfaceCounts: {},
    lastInteractionKindCounts: {},
    promptOnlyActiveCount: 0,
    recentSubstantiveActiveCount: 0,
    recordedInteractionCount: 0,
  };
}

export async function availability(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isDirectory() ? { available: true, reason: '' } : { available: false, reason: 'not a directory' };
  } catch (error) {
    return { available: false, reason: error.code || error.message };
  }
}

function trustedBinding(workspace, options) {
  if (!workspace || workspace.active === false || workspace.status === 'retired') return false;
  const binding = workspace.templateBinding;
  if (!binding || String(binding.templateId || '') !== options.templateId) return false;
  const boundPath = binding.realpath || binding.path;
  if (!boundPath) return false;
  const bound = safeRealpath(boundPath);
  if (bound === options.templateRealpath) return true;
  const releaseParent = path.dirname(options.templateRealpath);
  return path.basename(releaseParent) === 'releases'
    && path.dirname(bound) === releaseParent
    && /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(path.basename(bound));
}

function workspaceId(workspace) {
  return String(workspace.workspaceId || portable(workspace.path || workspace.workspacePath));
}

async function resolveManualRepositories(workspace, projectRecords, logicalDeviceId, options) {
  const workspaceRealpath = await fs.realpath(workspace.path);
  const repos = [];
  const exclusions = [];
  const names = new Map();
  const projectIds = new Map();
  const missing = [];
  const foundProjectIds = [];
  for (const record of projectRecords) {
    const project = record.project;
    const declared = (project.locations || [])
      .filter((location) => location.deviceId === logicalDeviceId && location.status === 'active')
      .map((location) => location.path);
    const candidates = declared.length
      ? declared
      : [project.displayName, ...(project.aliases || [])].map((name) => path.join(workspace.path, name));
    let selected = '';
    let sharedTemplateAuthority = false;
    for (const candidate of candidates) {
      const resolved = path.resolve(candidate);
      const candidateRealpath = await fs.realpath(resolved).catch(() => '');
      if (!candidateRealpath) continue;
      const relative = path.relative(workspaceRealpath, candidateRealpath);
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        exclusions.push({ path: resolved, reason: 'manual project location escapes the configured workspace root' });
        continue;
      }
      if (candidateRealpath === options.templateRealpath
        || await declaresTemplateIdentity(candidateRealpath, options.templateId)) {
        exclusions.push({ path: resolved, reason: 'manual project resolves to the shared template authority' });
        sharedTemplateAuthority = true;
        continue;
      }
      if (!await isGitRepo(candidateRealpath)) continue;
      selected = candidateRealpath;
      break;
    }
    if (!selected) {
      missing.push({
        projectId: project.projectId,
        name: project.displayName,
        workspaceId: workspaceId(workspace),
        reason: sharedTemplateAuthority ? 'shared-template-authority' : 'registered-path-unavailable-or-not-git',
      });
      continue;
    }
    repos.push(selected);
    names.set(portable(selected), project.displayName);
    projectIds.set(portable(selected), project.projectId);
    foundProjectIds.push(project.projectId);
  }
  return { repos, exclusions, names, projectIds, missing, foundProjectIds };
}

export async function registeredTemplateProjects(options) {
  const templateRoot = path.resolve(options.templateRoot);
  const templateRealpath = options.templateRealpath || safeRealpath(templateRoot);
  const deviceId = options.deviceId || currentDeviceId();
  const registryRoot = path.resolve(options.registryRoot || templateRoot);
  const registry = await mergeRegistryAuthorityRecords(path.join(registryRoot, 'registry'), null);
  const logicalDevice = resolveDeviceProfile(registry.portfolio, deviceId);
  const manualProjectRecords = logicalDevice
    ? registry.portfolio.projects.filter((record) => (
      (projectActiveDeviceId(record.project) === logicalDevice.recordId
        || (options.includeAllDeviceProjects === true && (record.project.locations || []).some(
          (location) => location.deviceId === logicalDevice.recordId && location.status === 'active')))
      && ['maintained', 'paused'].includes(record.project.maintenanceStatus)
    ))
    : [];
  if (!logicalDevice) {
    return {
      deviceId,
      templateId: options.templateId,
      templateRealpath,
      workspaceCount: 0,
      projectCount: 0,
      automaticProjectCount: 0,
      automaticInitializationCount: 0,
      manualOnlyProjectCount: 0,
      projectSelection: {
        scope: 'manual-global-portfolio',
        sourceStatus: 'device-unregistered',
        reason: `runtime device ${deviceId} is not bound to a logical device profile`,
        activeWindowDays: null,
        detectedRootCount: 0,
        registeredProjectCount: 0,
        missingRegisteredProjectCount: 0,
        missingRegisteredProjects: [],
        excludedRegisteredProjectCount: 0,
        excludedRegisteredProjects: [],
        refreshMode: 'manual-authority',
        exactPathMatching: true,
        activityMetrics: disabledActivityMetrics(),
        hookHealth: { status: 'disabled', healthySurfaceCount: 0, expectedSurfaceCount: 0 },
      },
      discoveryExcludedCount: 0,
      workspaces: [],
    };
  }
  const byPath = new Map();
  const add = (workspace, runtimeConfigured = false) => {
    const rawPath = workspace?.path || workspace?.workspacePath;
    if (!rawPath) return;
    const normalized = { ...workspace, path: path.resolve(rawPath), deviceId: workspace.deviceId || deviceId };
    if (normalized.deviceId !== deviceId || (!runtimeConfigured && !trustedBinding(normalized, { templateId: options.templateId, templateRealpath }))) return;
    byPath.set(portable(normalized.path), normalized);
  };
  for (const [index, root] of (options.runtimeWorkspaceRoots || []).entries()) {
    if (root) add({ deviceId, workspaceId: `runtime-root-${index}`, path: root }, true);
  }
  for (const device of registry.devices.devices || []) {
    if (device.deviceId === deviceId) for (const workspace of workspaceRecordsForDevice(device)) add(workspace);
  }
  for (const workspace of registry.projects.workspaces || []) {
    if ((workspace.deviceId || registry.projects.deviceId) === deviceId) add(workspace);
  }
  const names = new Map((registry.projects.projects || [])
    .filter((project) => (project.deviceId || registry.projects.deviceId) === deviceId && project.path)
    .map((project) => [portable(path.resolve(project.path)), project.name]));
  const projectIds = new Map();
  const workspaces = [];
  const seenRepositories = new Set();
  const foundManualProjectIds = new Set();
  const unresolvedManualProjects = new Map();
  for (const workspace of [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path))) {
    let state = await availability(workspace.path);
    let discovered = [];
    let discoveryExclusions = [];
    if (state.available) {
      try {
        const discovery = await resolveManualRepositories(
          workspace,
          manualProjectRecords,
          logicalDevice.recordId,
          { ...options, templateRealpath },
        );
        if (!Array.isArray(discovery) && !Array.isArray(discovery?.repos)) {
          throw new Error('repository discovery returned an invalid result');
        }
        discovered = Array.isArray(discovery) ? discovery : discovery.repos;
        discoveryExclusions = Array.isArray(discovery) ? [] : discovery.exclusions || [];
        for (const [repoPath, projectName] of discovery.names || []) names.set(portable(repoPath), projectName);
        for (const [repoPath, projectId] of discovery.projectIds || []) projectIds.set(portable(repoPath), projectId);
        for (const projectId of discovery.foundProjectIds || []) foundManualProjectIds.add(projectId);
        for (const missing of discovery.missing || []) {
          const existing = unresolvedManualProjects.get(missing.projectId);
          if (!existing || missing.reason === 'shared-template-authority') {
            unresolvedManualProjects.set(missing.projectId, missing);
          }
        }
      } catch (error) {
        state = { available: false, reason: `repository discovery failed: ${error?.code || error?.message || 'unknown error'}` };
      }
    }
    const repos = [];
    if (state.available) for (const repo of discovered) {
      const canonical = await fs.realpath(repo).catch(() => path.resolve(repo));
      const key = process.platform === 'darwin' ? portable(canonical).toLowerCase() : portable(canonical);
      if (seenRepositories.has(key)) {
        discoveryExclusions.push({ path: repo, reason: 'duplicate canonical project worktree' });
        continue;
      }
      seenRepositories.add(key);
      repos.push(canonical);
    }
    workspaces.push({
      workspaceId: workspaceId(workspace),
      path: workspace.path,
      enrolled: true,
      ...state,
      discoveryExcludedCount: discoveryExclusions.length,
      discoveryExclusions,
      projects: await Promise.all(repos.map(async (repo) => {
        const instance = await devrulesInstance(repo);
        const projectName = String(names.get(portable(repo)) || path.basename(repo));
        const projectId = projectIds.get(portable(repo));
        const manualRecord = manualProjectRecords.find((record) => record.project.projectId === projectId);
        const active = manualRecord?.project.maintenanceStatus === 'maintained';
        return {
          name: projectName,
          projectId: manualRecord?.project.projectId || '',
          path: repo,
          workspaceId: workspaceId(workspace),
          enrolled: true,
          automatic: active,
          automaticInitialization: active && !instance.complete,
          devrulesInstanceStatus: instance.complete ? 'complete' : instance.incomplete ? 'incomplete' : 'missing',
          activity: {
            status: 'disabled',
            lastInteractionAt: '',
            lastSurface: '',
            lastInteractionKind: '',
            interactionCount: null,
            lastSubstantiveInteractionAt: '',
            recentSubstantiveInteraction: false,
            ageDays: null,
            windowDays: null,
          },
        };
      })),
    });
  }
  const projectCount = workspaces.reduce((total, workspace) => total + workspace.projects.length, 0);
  const discoveryExcludedCount = workspaces.reduce((total, workspace) => total + workspace.discoveryExcludedCount, 0);
  const automaticProjectCount = workspaces.reduce((total, workspace) =>
    total + workspace.projects.filter((project) => project.automatic).length, 0);
  const automaticInitializationCount = workspaces.reduce((total, workspace) =>
    total + workspace.projects.filter((project) => project.automaticInitialization).length, 0);
  const manualOnlyProjectCount = workspaces.reduce((total, workspace) =>
    total + workspace.projects.filter((project) => !project.automatic && !project.automaticInitialization).length, 0);
  const unresolved = [...unresolvedManualProjects.values()]
    .filter((project) => !foundManualProjectIds.has(project.projectId))
    .map(({ projectId, name, reason }) => ({ projectId, name, reason }))
    .sort((left, right) => left.projectId.localeCompare(right.projectId));
  const excludedRegisteredProjects = unresolved.filter((project) => project.reason === 'shared-template-authority');
  const missingRegisteredProjects = unresolved.filter((project) => project.reason !== 'shared-template-authority');
  return { deviceId, templateId: options.templateId, templateRealpath, workspaceCount: workspaces.length,
    projectCount, automaticProjectCount, automaticInitializationCount, manualOnlyProjectCount,
    projectSelection: {
      scope: 'manual-global-portfolio',
      sourceStatus: 'manual-project-records',
      reason: `projects manually assigned to ${logicalDevice.deviceProfile.displayName}`,
      activeWindowDays: null,
      detectedRootCount: automaticProjectCount,
      registeredProjectCount: manualProjectRecords.length,
      missingRegisteredProjectCount: missingRegisteredProjects.length,
      missingRegisteredProjects,
      excludedRegisteredProjectCount: excludedRegisteredProjects.length,
      excludedRegisteredProjects,
      refreshMode: 'manual-authority',
      exactPathMatching: true,
      activityMetrics: disabledActivityMetrics(),
      hookHealth: { status: 'disabled', healthySurfaceCount: 0, expectedSurfaceCount: 0 },
    },
    discoveryExcludedCount, workspaces };
}

const REQUIRED_PROJECT_MANIFEST_FIELDS = [
  'devrulesVersion',
  'adoptionProfile',
  'selectedProfileLevel',
  'observedAdoptionLevel',
  'maturityLevel',
  'installedModules',
  'enabledModules',
  'dormantModules',
];

function projectManifestContract(manifest) {
  const reasons = [];
  for (const field of REQUIRED_PROJECT_MANIFEST_FIELDS) {
    if (manifest?.[field] === undefined || manifest?.[field] === null) reasons.push(`manifest field ${field} is missing`);
  }
  if (manifest?.system !== 'devrules') reasons.push('manifest system is not devrules');
  if (manifest?.schemaVersion !== 1) reasons.push('manifest schemaVersion is not 1');
  if (!['minimal', 'standard', 'full'].includes(manifest?.adoptionProfile)) {
    reasons.push('manifest adoptionProfile is invalid');
  }
  for (const field of ['selectedProfileLevel', 'observedAdoptionLevel', 'maturityLevel']) {
    if (!Number.isInteger(manifest?.[field])) reasons.push(`manifest field ${field} is not an integer`);
  }
  const installed = Array.isArray(manifest?.installedModules) ? new Set(manifest.installedModules) : new Set();
  const enabled = Array.isArray(manifest?.enabledModules) ? new Set(manifest.enabledModules) : new Set();
  const dormant = Array.isArray(manifest?.dormantModules) ? new Set(manifest.dormantModules) : new Set();
  const missingEnabled = [...enabled].filter((moduleId) => !installed.has(moduleId));
  if (missingEnabled.length) reasons.push(`manifest enabled modules are not installed: ${missingEnabled.join(', ')}`);
  const expectedDormant = [...installed].filter((moduleId) => !enabled.has(moduleId));
  if (expectedDormant.length !== dormant.size || expectedDormant.some((moduleId) => !dormant.has(moduleId))) {
    reasons.push('manifest dormantModules does not match installedModules minus enabledModules');
  }
  return { complete: reasons.length === 0, reason: reasons.join('; ') };
}


export async function devrulesInstance(repoPath) {
  const root = path.join(repoPath, 'devrules');
  const exists = await fs.lstat(root).then(() => true).catch((error) => {
    if (error?.code === 'ENOENT') return false;
    throw error;
  });
  if (!exists) return { exists: false, complete: false, incomplete: false };
  const hasAlways = await fs.stat(path.join(root, 'always-readme.md'))
    .then((stat) => stat.isFile()).catch(() => false);
  const hasManifest = await fs.stat(path.join(root, 'manifest.json'))
    .then((stat) => stat.isFile()).catch(() => false);
  if (!hasAlways || !hasManifest) {
    return {
      exists: true,
      complete: false,
      incomplete: true,
      reason: 'required devrules entry files are missing',
    };
  }
  let manifest;
  try {
    manifest = await readProjectInstanceManifest(path.join(root, 'manifest.json'));
  } catch {
    return {
      exists: true,
      complete: false,
      incomplete: true,
      reason: 'project manifest is invalid or unreadable',
    };
  }
  const contract = projectManifestContract(manifest);
  return {
    exists: true,
    complete: contract.complete,
    incomplete: !contract.complete,
    ...(contract.reason ? { reason: contract.reason } : {}),
  };
}
