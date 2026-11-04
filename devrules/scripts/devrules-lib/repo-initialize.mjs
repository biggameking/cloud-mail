import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { bindConfiguredEntryFiles, ensureCursorRoutingCard, ensureAgentsMdRoutingCard, validateConfiguredEntryFiles } from './project-entry-files.mjs';
import { expectedFileAfter, pathExists, readFileWithRetry } from './fs-actions.mjs';
import { ensureHooks, ensureManifest, ensureMemory, projectedAdoptionLevel, readExistingProjectFacts } from './instance-bootstrap.mjs';
import { normalizeLegacyStructures } from './legacy-normalization.mjs';
import { ensureReadmeAnchors, pruneGeneratedReadmeAnchors } from './readme-anchors.mjs';
import { ADOPTION_LEVEL_BY_PROFILE, DEFAULT_ENTRY_BIND_IF_PRESENT_FILES, DEFAULT_ENTRY_CREATE_FILES, DEFAULT_MATURITY_LEVEL, adoptionProfileForLevel, ensureConfig, loadRepoConfig, normalizeAdoptionProfile } from './repo-config.mjs';
import { collectManagedTemplateFiles } from './template-sync.mjs';
import { ensureProjectLocalIgnorePolicy } from './project-publication-governance.mjs';
import { classifySemanticModuleRoots, detectSourceRoots, detectStack } from './stack-detection.mjs';
import { isApply } from './cli-io.mjs';
import { syncTemplateRepo } from './repo-template-sync.mjs';
import { COPY_DIRS, COPY_ROOT_FILES, REQUIRED_HOOKS } from './repo-init-assets.mjs';
import { assertManagedDestinationParents, lstatOrNull } from './template-path-safety.mjs';

// Initialization-time template file copy. Baseline-tracked template sync is
// owned by devrules-lib/template-sync.mjs; this helper never overwrites an
// existing project instance file.
async function copyTemplateFile(repoPath, src, dest, apply, actions, collectedContent = null) {
  const relativePath = path.relative(path.join(repoPath, 'devrules'), dest).split(path.sep).join('/');
  await assertManagedDestinationParents(repoPath, [relativePath]);
  const content = Buffer.isBuffer(collectedContent) ? collectedContent : await readFileWithRetry(src);
  const observed = await lstatOrNull(dest);
  if (observed) {
    if (!observed.isFile()) throw new Error(`initialization destination must be a regular file: ${dest}`);
    const handle = await fs.open(dest, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    let existing;
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.dev !== observed.dev || opened.ino !== observed.ino) {
        throw new Error(`initialization destination changed before read: ${dest}`);
      }
      existing = await handle.readFile();
    } finally { await handle.close(); }
    if (Buffer.compare(existing, content) === 0) {
      actions.push({ action: 'skip', path: dest, reason: 'already current' });
      return;
    }
    actions.push({ action: 'skip', path: dest, reason: 'already exists; preserve project instance file' });
    return;
  }

  const reason = 'missing devrules template file';
  const expectedAfter = expectedFileAfter(content, 0o644);
  if (!apply) {
    actions.push({ action: 'copy', from: src, path: dest, reason, mode: 'dry-run', expectedAfter });
    return;
  }

  await fs.mkdir(path.dirname(dest), { recursive: true });
  await assertManagedDestinationParents(repoPath, [relativePath]);
  let handle;
  try {
    handle = await fs.open(dest, 'wx');
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    actions.push({ action: 'skip', path: dest, reason: 'created concurrently; preserve project instance file' });
    return;
  }
  let appliedMode;
  try {
    await handle.writeFile(content);
    appliedMode = (await handle.stat()).mode & 0o7777;
  } finally { await handle.close(); }
  actions.push({ action: 'copy', from: src, path: dest, reason, mode: 'applied', expectedAfter: expectedFileAfter(content, appliedMode) });
}

export async function initializeRepo(repoPath, options, context) {
  const apply = isApply(options);
  const { config, configPath, malformed } = await loadRepoConfig(repoPath);
  await validateConfiguredEntryFiles(repoPath, config, {
    create: DEFAULT_ENTRY_CREATE_FILES,
    bindIfPresent: DEFAULT_ENTRY_BIND_IF_PRESENT_FILES,
  });
  const explicitProfile = options.profile === undefined ? '' : String(options.profile).trim().toLowerCase();
  if (explicitProfile && !Object.hasOwn(ADOPTION_LEVEL_BY_PROFILE, explicitProfile)) {
    throw new Error(`invalid adoption profile ${JSON.stringify(options.profile)}; expected minimal, standard, or full`);
  }
  const legacyMaturity = options.maturity === undefined ? null : Number(options.maturity);
  if (legacyMaturity !== null && ![1, 2, 3].includes(legacyMaturity)) {
    throw new Error(`invalid legacy maturity ${JSON.stringify(options.maturity)}; expected 1, 2, or 3`);
  }
  if (explicitProfile && legacyMaturity !== null && ADOPTION_LEVEL_BY_PROFILE[explicitProfile] !== legacyMaturity) {
    throw new Error(`conflicting adoption selectors: --profile ${explicitProfile} does not match --maturity ${legacyMaturity}`);
  }
  const requestedProfile = explicitProfile
    || (legacyMaturity === null
      ? normalizeAdoptionProfile(config.initialization.defaultAdoptionProfile)
      : adoptionProfileForLevel(legacyMaturity));
  const requestedMaturityLevel = ADOPTION_LEVEL_BY_PROFILE[requestedProfile] || DEFAULT_MATURITY_LEVEL;
  const syncTemplate = options['sync-template'] === true || config.initialization.syncTemplateByDefault === true;
  const existingInstance = await pathExists(path.join(repoPath, 'devrules'));
  const pruneGeneratedAnchors = options['prune-generated-anchors'] === true || config.initialization.pruneGeneratedAnchorsByDefault === true;
  const existingFacts = await readExistingProjectFacts(repoPath, config);
  const existingProfileLevel = existingFacts.adoptionProfile
    ? ADOPTION_LEVEL_BY_PROFILE[existingFacts.adoptionProfile]
    : existingFacts.maturityLevel;
  const preserveExistingProfile = syncTemplate && existingProfileLevel > requestedMaturityLevel;
  const adoptionProfile = preserveExistingProfile ? existingFacts.adoptionProfile : requestedProfile;
  const selectedProfileLevel = ADOPTION_LEVEL_BY_PROFILE[adoptionProfile] || requestedMaturityLevel;
  const actions = [];
  try {
  if (malformed) actions.push({ action: 'warn', path: configPath, reason: 'project devrules config is malformed; using defaults' });
  if (preserveExistingProfile) {
    actions.push({
      action: 'preserve',
      path: path.join(repoPath, 'devrules', 'manifest.json'),
      reason: `preserve existing adoption profile ${existingFacts.adoptionProfile}; requested profile ${requestedProfile} is smaller during template sync`,
    });
  }
  const detectedSourceRoots = await detectSourceRoots(repoPath, config);
  const sourceRoots = detectedSourceRoots.length ? detectedSourceRoots : existingFacts.sourceRoots;
  const classifiedAnchors = adoptionProfile === 'full'
    ? await classifySemanticModuleRoots(repoPath, sourceRoots, config)
    : {
        semanticModules: existingFacts.semanticModules,
        anchorCandidates: existingFacts.anchorCandidates,
      };
  const semanticModules = classifiedAnchors.semanticModules;
  const anchorCandidates = classifiedAnchors.anchorCandidates;
  const stack = await detectStack(repoPath);
  const copyDirs = syncTemplate && !existingInstance ? [...COPY_DIRS, 'hooks'] : COPY_DIRS;
  let projectTruth = null;

  if (syncTemplate && existingInstance) {
    const safeSync = await syncTemplateRepo(repoPath, apply, options, context);
    projectTruth = safeSync.projectTruth || projectTruth;
    actions.push(...safeSync.actions);
    if (safeSync.blocked) {
      actions.push({
        action: 'blocked',
        path: path.join(repoPath, 'devrules'),
        reason: 'safe template preflight blocked initialization repair; no repository files were written',
      });
      return {
        repo: repoPath,
        apply,
        blocked: true,
        adoptionProfile,
        selectedProfileLevel,
        maturityLevel: existingFacts.maturityLevel,
        configPath,
        configMalformed: malformed,
        entryFiles: {},
        sourceRoots,
        semanticModules,
        anchorCandidates,
        stack,
        legacyImports: [],
        actions,
      };
    }
  }
  if (syncTemplate && !existingInstance && apply) {
    const initialSync = await syncTemplateRepo(repoPath, true, options, context);
    projectTruth = initialSync.projectTruth || projectTruth;
    actions.push(...initialSync.actions);
    if (initialSync.blocked) {
      actions.push({
        action: 'blocked',
        path: path.join(repoPath, 'devrules'),
        reason: 'template authority blocked initialization before any repository files were written',
      });
      return {
        repo: repoPath,
        apply,
        blocked: true,
        adoptionProfile,
        selectedProfileLevel,
        maturityLevel: existingFacts.maturityLevel,
        configPath,
        configMalformed: malformed,
        entryFiles: {},
        sourceRoots,
        semanticModules,
        anchorCandidates,
        stack,
        legacyImports: [],
        actions,
      };
    }
  }

  if (!(syncTemplate && !existingInstance && apply)) {
    const initialTemplateFiles = await collectManagedTemplateFiles(context.templateRoot, copyDirs, COPY_ROOT_FILES);
    for (const file of initialTemplateFiles) {
      await copyTemplateFile(
        repoPath,
        file.sourcePath,
        path.join(repoPath, 'devrules', file.relPath),
        apply,
        actions,
        file.content,
      );
    }
  }

  await ensureProjectLocalIgnorePolicy(repoPath, apply, actions, config);
  const legacyImports = await normalizeLegacyStructures(repoPath, apply, actions);

  const memory = await ensureMemory(
    repoPath,
    sourceRoots,
    semanticModules,
    anchorCandidates,
    stack,
    apply,
    actions,
    {
      historyBootstrap: context.historyBootstrap === true,
      homeDir: context.homeDir,
      dataRoot: context.retrospectiveDataRoot,
      configRoot: context.retrospectiveConfigRoot,
      projectContextProvider: context.projectContextProvider,
      retrospectiveRunner: context.retrospectiveRunner,
      templateRoot: context.templateRoot,
    },
  );
  projectTruth = projectTruth?.status && projectTruth.status !== 'current'
    ? projectTruth
    : memory.projectTruth;
  await ensureConfig(repoPath, config, sourceRoots, semanticModules, anchorCandidates, apply, actions);
  if (!syncTemplate) {
    for (const hookAsset of REQUIRED_HOOKS.filter((asset) => asset.endsWith('.mjs') || asset.endsWith('.ts'))) {
      await copyTemplateFile(
        repoPath,
        path.join(context.templateRoot, 'hooks', hookAsset),
        path.join(repoPath, 'devrules', 'hooks', hookAsset),
        apply,
        actions,
      );
    }
  }
  await ensureHooks(repoPath, stack, config, apply, actions, syncTemplate, context.templateRoot);
  const entryFileResults = await bindConfiguredEntryFiles(repoPath, config, apply, actions, {
    create: DEFAULT_ENTRY_CREATE_FILES,
    bindIfPresent: DEFAULT_ENTRY_BIND_IF_PRESENT_FILES,
  });
  await ensureCursorRoutingCard(repoPath, apply, actions);
  await ensureAgentsMdRoutingCard(repoPath, apply, actions);

  if (adoptionProfile === 'full') {
    await ensureReadmeAnchors(repoPath, sourceRoots, semanticModules, apply, actions);
    if (pruneGeneratedAnchors) {
      await pruneGeneratedReadmeAnchors(repoPath, [...sourceRoots, ...semanticModules], apply, actions);
    }
  }

  const observedAdoptionLevel = await projectedAdoptionLevel(
    repoPath,
    entryFileResults,
    [...sourceRoots, ...semanticModules],
    adoptionProfile,
    apply,
  );
  await ensureManifest(repoPath, config, configPath || path.join(repoPath, 'devrules', 'config.json'), entryFileResults, sourceRoots, semanticModules, anchorCandidates, stack, adoptionProfile, observedAdoptionLevel, legacyImports, syncTemplate, apply, actions, context.version);
  return {
    repo: repoPath,
    apply,
    adoptionProfile,
    selectedProfileLevel,
    observedAdoptionLevel,
    maturityLevel: observedAdoptionLevel,
    configPath,
    configMalformed: malformed,
    entryFiles: entryFileResults,
    sourceRoots,
    semanticModules,
    anchorCandidates,
    stack,
    legacyImports,
    projectTruth,
    actions,
  };
  } catch (error) {
    error.actions = [...actions, ...(error.actions || [])];
    throw error;
  }
}
