import fs from 'node:fs/promises';
import path from 'node:path';
import { auditHookRegistries } from './hooks.mjs';
import { auditModelSupportMetadata } from './model-support.mjs';
import { auditGovernanceMetadata } from './governance-metadata.mjs';
import { auditRoutingCatalog } from './routing-catalog.mjs';
import { auditGitHubActionsPolicy } from './github-actions-policy.mjs';
import { inspectCursorRule, renderCursorRoutingCard } from './cursor-routing-card.mjs';
import { normalizeRel, pathExists, readText } from './fs-actions.mjs';
import { projectProfileHasEmptyCommands } from './instance-bootstrap.mjs';
import { hasReadmeAnchor, readmeAnchorHasPlaceholders } from './readme-anchors.mjs';
import { ADOPTION_LEVEL_BY_PROFILE, DEFAULT_ENTRY_CREATE_FILES, loadRepoConfig, normalizeConfig } from './repo-config.mjs';
import { templateAuthorityIssues } from './template-authority.mjs';
import { collectManagedTemplateFiles, readTemplateSource } from './template-sync.mjs';
import { readInstalledTemplateModules } from './template-sync-policy.mjs';
import { auditProjectHostGovernance } from './project-host-governance.mjs';
import { isGodotProject } from './stack-detection.mjs';
import { readProjectBuildCacheProfile } from './project-build-cache.mjs';
import { DESIGN_ROOT_FILES, INSTALLABLE_MODULES, REQUIRED_CONFIG, REQUIRED_DEBUG, REQUIRED_HOOKS, REQUIRED_MEMORY, REQUIRED_PROFILES, REQUIRED_ROOT_FILES, REQUIRED_RULES, REQUIRED_SCRIPTS, REQUIRED_WORK_SYSTEM_ASSETS, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './repo-init-assets.mjs';
import { scanRepo } from './repo-scan.mjs';

const CURSOR_DEVRULES_RULE = '.cursor/rules/devrules.mdc';

export async function isSharedTemplateRoot(rootPath) {
  return (await pathExists(path.join(rootPath, 'always-readme.md')))
    && (await pathExists(path.join(rootPath, 'rules', 'workflow-management.md')))
    && (await pathExists(path.join(rootPath, 'scripts', 'devrules.mjs')))
    && !(await pathExists(path.join(rootPath, 'devrules', 'always-readme.md')));
}

async function auditHooksRegistry(rootPath, issues, recommendations, options = {}) {
  const result = await auditHookRegistries(rootPath, options);
  issues.push(...result.issues);
  recommendations.push(...result.recommendations);
  return result;
}

async function auditTemplateRoot(rootPath) {
  const issues = [];
  const recommendations = [];
  for (const file of ['template.json', 'CHANGELOG.md', 'config.json', 'always-readme.md', 'scripts/devrules.mjs', 'hooks/README.md', 'hooks/hooks.json']) {
    if (!(await pathExists(path.join(rootPath, file)))) {
      issues.push({ severity: 'error', message: `Missing template file: ${file}` });
    }
  }
  for (const rule of REQUIRED_RULES) {
    if (!(await pathExists(path.join(rootPath, 'rules', rule)))) {
      issues.push({ severity: 'error', message: `Missing core template rule: rules/${rule}` });
    }
  }
  for (const asset of REQUIRED_WORK_SYSTEM_ASSETS) {
    if (!(await pathExists(path.join(rootPath, asset)))) {
      issues.push({ severity: 'error', message: `Missing core work-system asset: ${asset}` });
    }
  }
  for (const profile of REQUIRED_PROFILES) {
    if (!(await pathExists(path.join(rootPath, 'profiles', profile)))) {
      issues.push({ severity: 'error', message: `Missing language profile: profiles/${profile}` });
    }
  }
  for (const script of REQUIRED_SCRIPTS) {
    if (!(await pathExists(path.join(rootPath, 'scripts', script)))) {
      issues.push({ severity: 'error', message: `Missing code-health script: scripts/${script}` });
    }
  }
  for (const hook of REQUIRED_HOOKS) {
    if (!(await pathExists(path.join(rootPath, 'hooks', hook)))) {
      issues.push({ severity: 'error', message: `Missing template hook asset: hooks/${hook}` });
    }
  }
  for (const routingFile of ['README.md', 'root.json']) {
    if (!(await pathExists(path.join(rootPath, 'routing', routingFile)))) {
      issues.push({ severity: 'error', message: `Missing routing catalog asset: routing/${routingFile}` });
    }
  }

  await auditHooksRegistry(rootPath, issues, recommendations, {
    requiredHookIds: ['session-start', 'template-auto-update', 'before-edit-route', 'product-architecture-gate', 'ios-account-data-model-gate', 'code-health-change', 'failure-root-cause', 'game-development'],
  });
  const routingAudit = await auditRoutingCatalog(rootPath);
  for (const message of routingAudit.issues) {
    issues.push({ severity: 'error', message: `Routing catalog: ${message}` });
  }
  const governanceAudit = await auditGovernanceMetadata(rootPath, { templateMode: true });
  issues.push(...governanceAudit.issues);
  recommendations.push(...governanceAudit.recommendations);
  let templateConfig = normalizeConfig({});
  try {
    templateConfig = normalizeConfig(JSON.parse(await readText(path.join(rootPath, 'config.json'))));
  } catch {
    // Missing or malformed config is reported through the normal template/config checks.
  }
  issues.push(...await auditGitHubActionsPolicy(rootPath, {
    githubActionsPolicy: templateConfig.automation.githubActionsPolicy,
  }));
  const modelSupportAudit = await auditModelSupportMetadata(rootPath, { templateMode: true });
  issues.push(...modelSupportAudit.issues);

  const managedFiles = await collectManagedTemplateFiles(rootPath, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES);
  const source = await readTemplateSource(rootPath, managedFiles, { contentView: 'working-tree' });
  for (const problem of templateAuthorityIssues(source, { mode: 'local' })) {
    issues.push({ severity: 'error', message: problem.message });
  }

  return {
    repo: rootPath,
    name: path.basename(rootPath),
    templateMode: true,
    maturityLevel: 'template',
    auditScope: 'local-content',
    releaseStateChecked: false,
    releaseAuditCommand: 'devrules template release-audit',
    templateSource: source,
    issues,
    recommendations,
  };
}

export async function auditRepo(repoPath, existingStatus = null) {
  if (await isSharedTemplateRoot(repoPath)) {
    return auditTemplateRoot(repoPath);
  }

  const status = existingStatus || await scanRepo(repoPath);
  const { config } = await loadRepoConfig(repoPath);
  const issues = [];
  const recommendations = [];
  const installedModules = new Set(status.installedModules || []);
  const enabledModules = new Set(status.enabledModules || []);
  const dormantModules = new Set(status.dormantModules || []);
  const moduleInstalled = (moduleId) => installedModules.has(moduleId);

  if (status.devrulesRootValidationError || status.manifestValidationError) {
    const validationError = status.devrulesRootValidationError || status.manifestValidationError;
    issues.push({ severity: 'error', message: validationError.message });
    return { ...status, issues, recommendations };
  }

  try {
    await readInstalledTemplateModules(repoPath, fs);
  } catch (error) {
    issues.push({ severity: 'error', message: `Template module scope is invalid: ${error.message}` });
  }

  if (status.manifestModuleSchema === 'invalid-installed-modules') {
    issues.push({ severity: 'error', message: 'Manifest installedModules must be an array when present.' });
  }

  if (status.manifestModuleSchema === 'legacy-enabled-only') {
    recommendations.push({ level: 3, message: 'Manifest uses the legacy enabled-only module list; an explicit devrules initialization or upgrade can record installed, enabled, and dormant modules separately.' });
  }

  for (const moduleId of enabledModules) {
    if (!moduleInstalled(moduleId)) {
      issues.push({ severity: 'error', message: `Manifest enables module ${moduleId} without declaring it installed.` });
    }
  }
  for (const moduleId of installedModules) {
    if (!INSTALLABLE_MODULES.includes(moduleId)) {
      issues.push({ severity: 'error', message: `Manifest declares unknown installed module ${moduleId}; template synchronization fails closed until the module contract is documented.` });
    }
  }

  const profileFields = new Set(status.manifestProfileFields || []);
  if (profileFields.size > 0 && profileFields.size < 3) {
    issues.push({ severity: 'error', message: 'Manifest profile metadata is incomplete; selectedProfileLevel, observedAdoptionLevel, and dormantModules must be recorded together.' });
  } else if (profileFields.size === 3) {
    if (!status.manifestAdoptionProfileValid || !status.manifestAdoptionProfileRaw) {
      issues.push({ severity: 'error', message: `Manifest adoptionProfile is invalid: ${status.manifestAdoptionProfileRaw || '<non-string>'}.` });
    }
    const expectedSelectedLevel = ADOPTION_LEVEL_BY_PROFILE[status.adoptionProfile];
    if (status.selectedProfileLevel !== expectedSelectedLevel) {
      issues.push({ severity: 'error', message: `Manifest selectedProfileLevel ${status.selectedProfileLevel ?? '<invalid>'} does not match adoptionProfile ${status.adoptionProfile} (${expectedSelectedLevel}).` });
    }
    if (!Number.isFinite(status.observedAdoptionLevel) || status.observedAdoptionLevel < 0 || status.observedAdoptionLevel > 3) {
      issues.push({ severity: 'error', message: `Manifest observedAdoptionLevel must be a number from 0 through 3; found ${status.observedAdoptionLevel ?? '<invalid>'}.` });
    } else {
      if (status.manifestMaturityLevel !== status.observedAdoptionLevel) {
        issues.push({ severity: 'error', message: `Manifest maturityLevel ${status.manifestMaturityLevel ?? '<invalid>'} must match observedAdoptionLevel ${status.observedAdoptionLevel}.` });
      }
      if (status.maturityLevel !== status.observedAdoptionLevel) {
        recommendations.push({ level: 3, message: `Observed adoption has drifted from manifest level ${status.observedAdoptionLevel} to current level ${status.maturityLevel}; refresh the manifest during an explicit initialization or upgrade.` });
      }
    }
    const expectedDormant = new Set([...installedModules].filter((moduleId) => !enabledModules.has(moduleId)));
    const dormantMismatch = expectedDormant.size !== dormantModules.size
      || [...expectedDormant].some((moduleId) => !dormantModules.has(moduleId));
    if (dormantMismatch) {
      issues.push({ severity: 'error', message: 'Manifest dormantModules must equal installedModules minus enabledModules.' });
    }
  } else if (status.manifestModuleSchema === 'installed-enabled') {
    recommendations.push({ level: 3, message: 'Manifest does not yet record the v3 selected, observed, and dormant profile fields; an explicit initialization or upgrade can add them.' });
  }

  issues.push(...await auditGitHubActionsPolicy(repoPath, {
    githubActionsPolicy: config.automation.githubActionsPolicy,
  }));
  issues.push(...await auditProjectHostGovernance(repoPath, config));

  const agentsEntry = status.entryBindings.files?.['AGENTS.md'];
  const claudeEntry = status.entryBindings.files?.['CLAUDE.md'];
  for (const [entryRel, entryStatus] of Object.entries(status.entryBindings.files || {})) {
    if (entryStatus.unsafe) {
      issues.push({ severity: 'error', message: `Configured project entry ${entryRel} is unsafe: ${entryStatus.error}` });
    }
  }

  if (!agentsEntry?.exists) {
    issues.push({ severity: 'warn', message: 'AGENTS.md is missing; Codex entry binding is absent.' });
  } else if (!status.entryBindings.AGENTS.valid) {
    issues.push({ severity: 'warn', message: 'AGENTS.md does not contain exactly one valid devrules managed block.' });
  }

  if (claudeEntry?.exists) {
    if (!status.entryBindings.CLAUDE.valid) {
      issues.push({ severity: 'warn', message: 'CLAUDE.md exists but does not contain exactly one valid devrules managed block.' });
    }
  }

  for (const [entryRel, entryStatus] of Object.entries(status.entryBindings.files || {})) {
    if (entryRel === 'AGENTS.md' || entryRel === 'CLAUDE.md') continue;
    if (entryStatus.exists && !entryStatus.valid) {
      issues.push({ severity: 'warn', message: `${entryRel} exists but does not contain exactly one valid devrules managed block.` });
    }
  }

  const requiredEntries = new Set((config.entryFiles.create || DEFAULT_ENTRY_CREATE_FILES).map(normalizeRel));
  const cursorEntry = status.entryBindings.files?.[CURSOR_DEVRULES_RULE];
  const cursorEntryPath = cursorEntry?.path || '';
  if (requiredEntries.has(CURSOR_DEVRULES_RULE) && !cursorEntry?.exists && !cursorEntry?.unsafe) {
    issues.push({ severity: 'error', message: `${CURSOR_DEVRULES_RULE} is required but missing; run repo refresh-entries --apply.` });
  } else if (cursorEntry?.exists && !cursorEntry.unsafe) {
    const cursorContent = await readText(cursorEntryPath);
    const rendered = await renderCursorRoutingCard(repoPath);
    const inspection = inspectCursorRule(cursorContent, rendered.status === 'skip' ? null : rendered.next);
    if (!inspection.alwaysApply) {
      issues.push({ severity: 'error', message: `${CURSOR_DEVRULES_RULE} must contain frontmatter with alwaysApply: true.` });
    }
    if (inspection.startCount !== 1 || inspection.endCount !== 1) {
      issues.push({ severity: 'error', message: `${CURSOR_DEVRULES_RULE} must contain exactly one generated routing-card block.` });
    } else if (inspection.current === false) {
      issues.push({ severity: 'warn', message: `${CURSOR_DEVRULES_RULE} routing card is stale; run repo refresh-entries --apply.` });
    }
  }

  for (const file of REQUIRED_ROOT_FILES) {
    if (!(await pathExists(path.join(repoPath, 'devrules', file)))) {
      issues.push({ severity: 'error', message: `Missing core file: devrules/${file}` });
    }
  }

  for (const file of moduleInstalled('configuration') ? REQUIRED_CONFIG : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', file)))) {
      issues.push({ severity: 'error', message: `Manifest declares configuration installed but file is missing: devrules/${file}` });
    }
  }

  for (const file of moduleInstalled('design-system') ? DESIGN_ROOT_FILES : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', file)))) {
      issues.push({ severity: 'error', message: `Manifest declares design-system installed but file is missing: devrules/${file}` });
    }
  }

  if (status.configMalformed) {
    issues.push({ severity: 'error', message: `devrules config is malformed: ${status.configPath}` });
  }

  for (const rule of moduleInstalled('core-rules') ? REQUIRED_RULES : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', 'rules', rule)))) {
      issues.push({ severity: 'error', message: `Missing core rule: devrules/rules/${rule}` });
    }
  }

  for (const asset of moduleInstalled('work-system-assets') ? REQUIRED_WORK_SYSTEM_ASSETS : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', asset)))) {
      issues.push({ severity: 'error', message: `Missing core work-system asset: devrules/${asset}` });
    }
  }

  for (const profile of moduleInstalled('profiles') ? REQUIRED_PROFILES : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', 'profiles', profile)))) {
      issues.push({ severity: 'error', message: `Missing language profile: devrules/profiles/${profile}` });
    }
  }

  for (const script of moduleInstalled('scripts') ? REQUIRED_SCRIPTS : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', 'scripts', script)))) {
      issues.push({ severity: 'error', message: `Missing code-health script: devrules/scripts/${script}` });
    }
  }

  for (const file of moduleInstalled('memory') ? REQUIRED_MEMORY : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', 'memory', file)))) {
      issues.push({ severity: 'error', message: `Missing memory file: devrules/memory/${file}` });
    }
  }
  for (const file of moduleInstalled('memory') ? REQUIRED_DEBUG : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', 'debug', file)))) {
      issues.push({ severity: 'error', message: `Missing Debug experience asset: devrules/debug/${file}` });
    }
  }
  if (moduleInstalled('memory') && await pathExists(path.join(repoPath, 'devrules', 'memory', 'build-cache-profile.json'))) {
    try {
      await readProjectBuildCacheProfile(repoPath);
    } catch (error) {
      issues.push({ severity: 'error', message: `Invalid project build cache profile: ${error.message}` });
    }
  }

  for (const file of moduleInstalled('hooks') ? REQUIRED_HOOKS : []) {
    if (!(await pathExists(path.join(repoPath, 'devrules', 'hooks', file)))) {
      issues.push({ severity: 'error', message: `Missing hook file: devrules/hooks/${file}` });
    }
  }

  const devrulesRoot = path.join(repoPath, 'devrules');
  const hookAudit = moduleInstalled('hooks')
    ? await auditHooksRegistry(devrulesRoot, issues, recommendations)
    : { hookEntries: [], localHookEntries: [] };
  if (await pathExists(path.join(devrulesRoot, 'routing', 'root.json'))) {
    const routingAudit = await auditRoutingCatalog(devrulesRoot);
    for (const message of routingAudit.issues) {
      issues.push({ severity: 'error', message: `Routing catalog: ${message}` });
    }
  }
  if (enabledModules.has('hooks') && await isGodotProject(repoPath)) {
    const hasGameHook = hookAudit.hookEntries.some((hook) => hook?.id === 'game-development');
    if (!hasGameHook) {
      recommendations.push({
        level: 4,
        message: 'Godot project detected without the game-development seed hook; sync the shared template or add an equivalent project-local game workflow route.',
      });
    }
  }

  const governanceAudit = await auditGovernanceMetadata(devrulesRoot);
  recommendations.push(...governanceAudit.recommendations);

  const modelSupportAudit = await auditModelSupportMetadata(devrulesRoot);
  recommendations.push(...modelSupportAudit.recommendations);

  if (!(await pathExists(path.join(repoPath, 'devrules', 'manifest.json')))) {
    issues.push({ severity: 'error', message: 'Missing devrules/manifest.json.' });
  }

  for (const missing of status.missingAnchors) {
    if (status.adoptionProfile === 'full') {
      issues.push({ severity: 'warn', message: `Full adoption profile expects devrules README anchor: ${missing}` });
    }
  }

  for (const anchor of enabledModules.has('context-fractal') ? status.anchorTargets : []) {
    if (await hasReadmeAnchor(repoPath, anchor) && (await readmeAnchorHasPlaceholders(repoPath, anchor))) {
      const message = `README anchor still contains generated placeholders: ${anchor}`;
      if (config.audit.allowPlaceholderAnchors === false) {
        issues.push({ severity: 'warn', message });
      } else {
        recommendations.push({ level: 3, message });
      }
    }
  }

  if (enabledModules.has('memory') && await pathExists(path.join(repoPath, 'devrules', 'memory', 'project-profile.md')) && (await projectProfileHasEmptyCommands(repoPath))) {
    const message = 'Project profile command table still has empty command cells.';
    if (config.audit.requireCommands === true) {
      issues.push({ severity: 'warn', message });
    } else {
      recommendations.push({ level: 4, message });
    }
  }

  return { ...status, issues, recommendations };
}
