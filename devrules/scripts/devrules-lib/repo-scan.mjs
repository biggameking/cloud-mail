import fs from 'node:fs/promises';
import path from 'node:path';
import { countManagedBlocks, resolveSafeProjectEntryFile } from './project-entry-files.mjs';
import { normalizeRel, pathExists, readText } from './fs-actions.mjs';
import { hasReadmeAnchor } from './readme-anchors.mjs';
import { ADOPTION_LEVEL_BY_PROFILE, DEFAULT_ENTRY_BIND_IF_PRESENT_FILES, DEFAULT_ENTRY_CREATE_FILES, asArray, loadRepoConfig, normalizeAdoptionProfile } from './repo-config.mjs';
import { readProjectInstanceManifest } from './project-instance-manifest.mjs';
import { classifySemanticModuleRoots, detectSourceRoots } from './stack-detection.mjs';

function configuredEntryFiles(config) {
  return [...new Set([
    ...DEFAULT_ENTRY_CREATE_FILES,
    ...DEFAULT_ENTRY_BIND_IF_PRESENT_FILES,
    ...(config.entryFiles.create || []),
    ...(config.entryFiles.bindIfPresent || []),
  ].map(normalizeRel))];
}

async function scanEntryFiles(repoPath, config) {
  const statuses = {};
  for (const entryRel of configuredEntryFiles(config)) {
    try {
      const { target: filePath } = await resolveSafeProjectEntryFile(repoPath, entryRel);
      const exists = await pathExists(filePath);
      const content = exists ? await readText(filePath) : '';
      statuses[entryRel] = {
        path: filePath,
        exists,
        unsafe: false,
        required: (config.entryFiles.create || []).includes(entryRel),
        ...countManagedBlocks(content),
      };
    } catch (error) {
      statuses[entryRel] = {
        path: '',
        exists: false,
        unsafe: true,
        required: (config.entryFiles.create || []).includes(entryRel),
        error: error.message,
        ...countManagedBlocks(''),
      };
    }
  }
  return statuses;
}

export async function scanRepo(repoPath) {
  const manifestPath = path.join(repoPath, 'devrules', 'manifest.json');
  const devrulesRoot = path.join(repoPath, 'devrules');
  const alwaysPath = path.join(repoPath, 'devrules', 'always-readme.md');
  const { config, configPath, malformed } = await loadRepoConfig(repoPath);

  const entryFileStatuses = await scanEntryFiles(repoPath, config);
  const hasAgents = entryFileStatuses['AGENTS.md']?.exists === true;
  const hasClaude = entryFileStatuses['CLAUDE.md']?.exists === true;
  const agentsBlocks = entryFileStatuses['AGENTS.md'] || countManagedBlocks('');
  const claudeBlocks = entryFileStatuses['CLAUDE.md'] || countManagedBlocks('');
  const devrulesRootStat = await fs.lstat(devrulesRoot).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  const devrulesRootValidationError = devrulesRootStat && (devrulesRootStat.isSymbolicLink() || !devrulesRootStat.isDirectory())
    ? {
        code: 'PROJECT_INSTANCE_MANIFEST_INVALID',
        message: `project manifest is invalid: ${manifestPath}: manifest parent must be a regular directory`,
        issues: ['manifest parent must be a regular directory'],
      }
    : null;
  const hasInstance = Boolean(devrulesRootStat?.isDirectory()) && await pathExists(alwaysPath);
  const manifestStat = devrulesRootValidationError
    ? null
    : await fs.lstat(manifestPath).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  const hasManifest = Boolean(manifestStat);
  let manifestValidationError = devrulesRootValidationError;
  let manifestMaturityLevel = null;
  let manifestAdoptionProfile = null;
  let manifestAdoptionProfileRaw = null;
  let manifestAdoptionProfileValid = true;
  let manifestSelectedProfileLevel = null;
  let manifestObservedAdoptionLevel = null;
  let manifestInstalledModules = [];
  let manifestEnabledModules = [];
  let manifestDormantModules = [];
  let manifestProfileFields = [];
  let manifestModuleSchema = 'missing';
  if (hasManifest) {
    try {
      const manifest = await readProjectInstanceManifest(manifestPath);
      manifestMaturityLevel = Number.isFinite(Number(manifest.maturityLevel)) ? Number(manifest.maturityLevel) : null;
      manifestAdoptionProfileRaw = typeof manifest.adoptionProfile === 'string'
        ? manifest.adoptionProfile.trim().toLowerCase()
        : null;
      manifestAdoptionProfileValid = !Object.hasOwn(manifest, 'adoptionProfile')
        || Object.hasOwn(ADOPTION_LEVEL_BY_PROFILE, manifestAdoptionProfileRaw || '');
      manifestAdoptionProfile = normalizeAdoptionProfile(manifest.adoptionProfile, manifestMaturityLevel);
      manifestSelectedProfileLevel = Number.isFinite(Number(manifest.selectedProfileLevel))
        ? Number(manifest.selectedProfileLevel)
        : null;
      manifestObservedAdoptionLevel = Number.isFinite(Number(manifest.observedAdoptionLevel))
        ? Number(manifest.observedAdoptionLevel)
        : null;
      manifestEnabledModules = asArray(manifest.enabledModules);
      manifestDormantModules = asArray(manifest.dormantModules);
      manifestProfileFields = ['selectedProfileLevel', 'observedAdoptionLevel', 'dormantModules']
        .filter((field) => Object.hasOwn(manifest, field));
      if (Array.isArray(manifest.installedModules)) {
        manifestInstalledModules = asArray(manifest.installedModules);
        manifestModuleSchema = 'installed-enabled';
      } else if (Object.hasOwn(manifest, 'installedModules')) {
        manifestInstalledModules = [];
        manifestModuleSchema = 'invalid-installed-modules';
      } else {
        manifestInstalledModules = [...new Set(['core-orchestration', ...manifestEnabledModules])];
        manifestModuleSchema = 'legacy-enabled-only';
      }
    } catch (error) {
      manifestValidationError = {
        code: error?.code || 'PROJECT_INSTANCE_MANIFEST_INVALID',
        message: error?.message || `project manifest is invalid: ${manifestPath}`,
        issues: Array.isArray(error?.issues) ? [...error.issues] : [],
      };
      manifestMaturityLevel = null;
      manifestAdoptionProfile = null;
      manifestAdoptionProfileRaw = null;
      manifestAdoptionProfileValid = false;
      manifestSelectedProfileLevel = null;
      manifestObservedAdoptionLevel = null;
      manifestInstalledModules = [];
      manifestEnabledModules = [];
      manifestDormantModules = [];
      manifestProfileFields = [];
      manifestModuleSchema = 'malformed';
    }
  }
  const sourceRoots = await detectSourceRoots(repoPath, config);
  const classifiedAnchors = await classifySemanticModuleRoots(repoPath, sourceRoots, config);
  const semanticModules = classifiedAnchors.semanticModules;
  const anchorCandidates = classifiedAnchors.anchorCandidates;
  const anchorTargets = [...sourceRoots, ...semanticModules];
  const missingAnchors = [];
  for (const anchor of anchorTargets) {
    if (!(await hasReadmeAnchor(repoPath, anchor))) missingAnchors.push(anchor);
  }

  let maturityLevel = 0;
  if (agentsBlocks.valid || claudeBlocks.valid) maturityLevel = 1;
  if (hasInstance && hasManifest && !manifestValidationError) maturityLevel = 2;
  if (maturityLevel >= 2 && anchorTargets.length > 0 && missingAnchors.length === 0) maturityLevel = 3;

  return {
    repo: repoPath,
    name: path.basename(repoPath),
    hasDevRulesInstance: hasInstance,
    hasManifest,
    hasAgents,
    hasClaude,
    entryBindings: {
      AGENTS: agentsBlocks,
      CLAUDE: hasClaude ? claudeBlocks : { startCount: 0, endCount: 0, valid: false },
      files: entryFileStatuses,
    },
    configPath,
    configMalformed: malformed,
    sourceRoots,
    semanticModules,
    anchorCandidates,
    anchorTargets,
    missingAnchors,
    missingReadmes: missingAnchors,
    maturityLevel,
    manifestMaturityLevel,
    adoptionProfile: manifestAdoptionProfile,
    manifestAdoptionProfileRaw,
    manifestAdoptionProfileValid,
    selectedProfileLevel: manifestSelectedProfileLevel,
    observedAdoptionLevel: manifestObservedAdoptionLevel,
    installedModules: manifestInstalledModules,
    enabledModules: manifestEnabledModules,
    dormantModules: manifestDormantModules,
    manifestProfileFields,
    manifestModuleSchema,
    manifestValidationError,
    devrulesRootValidationError,
  };
}
