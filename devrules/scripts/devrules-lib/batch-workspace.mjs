import { DEFAULT_SCAN_CONCURRENCY } from './batch-readiness.mjs';
export { DEFAULT_SCAN_CONCURRENCY, commandBatchReadiness, commandBatchApplyReady } from './batch-readiness.mjs';
import path from 'node:path';
import { summarizeActions, syncTemplateRepo } from './repo-template-sync.mjs';
import {
  addWorkspaceRoot,
  resolveWorkspaceConfigRoot,
  safeRealpath,
  workspaceRootStatus,
  workspaceUsesTemplate,
} from './workspace-runtime.mjs';
import {
  currentDeviceId,
  mergeRegistryAuthorityRecords,
  workspaceRecordsForDevice,
} from './device-registry.mjs';
import {
  mapWithConcurrency,
  normalizeRel,
  readText,
} from './fs-actions.mjs';
import { refreshConfiguredEntryFiles } from './instance-bootstrap.mjs';
import {
  inspectGitHubRepositoryRegistration,
} from './git-repository.mjs';
import {
  normalizeConfig,
} from './repo-config.mjs';
import { findGitRepos } from './repo-discovery.mjs';
import { assertAdoptedTemplateSyncTarget } from './template-sync.mjs';
import {
  scanRepo,
} from './repo-init-audit.mjs';
import { isApply, output } from './cli-io.mjs';

export { summarizeActions, syncTemplateRepo } from './repo-template-sync.mjs';

function summarizeSyncResults(results) {
  const actionTotals = {};
  const reposWithConflicts = [];
  const reposWithCopies = [];
  const reposWithWrites = [];

  for (const result of results || []) {
    const summary = result.actionSummary || {};
    for (const [key, value] of Object.entries(summary)) {
      actionTotals[key] = (actionTotals[key] || 0) + value;
    }
    if (summary.conflict) reposWithConflicts.push({ name: result.name, conflicts: summary.conflict });
    if (summary.copy) reposWithCopies.push({ name: result.name, copies: summary.copy });
    if (summary.write) reposWithWrites.push({ name: result.name, writes: summary.write });
  }

  return { actionTotals, reposWithConflicts, reposWithCopies, reposWithWrites };
}

export function formatActionTotals(actionTotals) {
  const entries = Object.entries(actionTotals || {}).sort((a, b) => a[0].localeCompare(b[0]));
  return entries.length ? entries.map(([key, value]) => `${key}=${value}`).join(', ') : 'none';
}

function formatNameCountList(items, countKey, limit = 20) {
  if (!items?.length) return 'none';
  const rendered = items.slice(0, limit).map((item) => `${item.name}(${item[countKey]})`);
  const remaining = items.length - rendered.length;
  return remaining > 0 ? `${rendered.join(', ')} ... +${remaining} more` : rendered.join(', ');
}

function printSyncTemplateSummary(data) {
  const outcome = data.apply
    ? data.partialCount > 0 ? 'Applied with deferred modules' : 'Applied'
    : 'Dry-run';
  console.log(`${outcome} template sync under ${data.root}`);
  if (data.adoptCurrentBaseline) console.log('Adopting current project files as template sync baseline where needed.');
  if (data.reconcileOwnership) console.log('Reconciling untrusted legacy ownership: shared follows the template; seed and local remain project-owned.');
  console.log(`Processed adopted repositories: ${data.processedCount}`);
  console.log(`Skipped repositories: ${data.skippedCount}`);
  console.log(`Blocked repositories: ${data.blockedCount || 0}`);
  console.log(`Partially applied repositories: ${data.partialCount || 0}`);
  console.log(`Actions: ${formatActionTotals(data.actionTotals)}`);
  console.log(`Repos with copies: ${formatNameCountList(data.reposWithCopies, 'copies')}`);
  console.log(`Repos with conflicts: ${formatNameCountList(data.reposWithConflicts, 'conflicts')}`);
  if (data.skippedCount) {
    console.log('\nSkipped:');
    for (const result of data.results.filter((item) => item.skipped).slice(0, 30)) {
      console.log(`- ${result.name}: ${result.reasons.join('; ')}`);
    }
    const remaining = data.results.filter((item) => item.skipped).length - 30;
    if (remaining > 0) console.log(`... ${remaining} more skipped repositories`);
  }
}

export function syncTemplateEligibility(status) {
  const reasons = [];
  if (status.configMalformed) reasons.push('malformed config');
  if (!status.hasDevRulesInstance) reasons.push('no devrules instance');
  return { eligible: reasons.length === 0, reasons };
}

export async function commandRepoRefreshEntries(options) {
  if (!options.repo) throw new Error('repo refresh-entries requires --repo <dir>');
  const repo = path.resolve(String(options.repo));
  const apply = isApply(options);
  if (apply) {
    const registration = await inspectGitHubRepositoryRegistration(repo);
    if (!registration.registered) {
      throw new Error(`devrules entry refresh requires an existing registered GitHub repository: ${registration.reasons.join('; ')}`);
    }
  }
  const result = await refreshConfiguredEntryFiles(repo, apply);
  output({ ...result, actionSummary: summarizeActions(result.actions) }, options, (data) => {
    console.log(`${data.apply ? 'Applied' : 'Dry-run'} entry refresh for ${data.repo}`);
    console.log(`Actions: ${formatActionTotals(data.actionSummary)}`);
  });
}

export async function commandRepoSyncTemplate(options, context) {
  if (!options.repo) throw new Error('repo sync-template requires --repo <dir>');
  const repo = path.resolve(String(options.repo));
  await assertAdoptedTemplateSyncTarget(repo);
  const apply = isApply(options);
  let githubRegistration = null;
  if (apply) {
    githubRegistration = await inspectGitHubRepositoryRegistration(repo);
    if (!githubRegistration.registered) {
      throw new Error(`template sync requires an existing registered GitHub repository: ${githubRegistration.reasons.join('; ')}`);
    }
  }
  const result = {
    ...(await syncTemplateRepo(repo, apply, options, context)),
    githubRegistration,
  };
  output(result, options, (data) => {
    const outcome = data.globalBlocked
      ? 'Blocked'
      : data.apply && data.partial
        ? 'Partially applied'
        : data.apply
          ? 'Applied'
          : data.partial
            ? 'Partial dry-run'
            : 'Dry-run';
    console.log(`${outcome} template sync for ${data.repo}`);
    console.log(`Source: ${data.source.templateId || 'unknown'} ${data.source.version || ''} revision=${data.source.revision}`);
    console.log(`Blocked: ${data.blocked ? 'yes' : 'no'}`);
    if (data.blockedModules?.length) console.log(`Deferred modules: ${data.blockedModules.join(', ')}`);
    console.log(`Actions: ${formatActionTotals(data.actionSummary)}`);
  });
  if (result.blocked) process.exitCode = 1;
}

async function runBatchSyncTemplate(options, context) {
  const apply = isApply(options);
  const root = path.resolve(String(options.root || '..'));
  const adoptCurrentBaseline = options['adopt-current-baseline'] === true || options['adopt-baseline'] === true;
  const reconcileOwnership = options['reconcile-ownership'] === true || options.reconcileOwnership === true;
  const repos = await findGitRepos(root, options.recursive === true);
  const results = await mapWithConcurrency(repos, DEFAULT_SCAN_CONCURRENCY, async (repo) => {
    const status = await scanRepo(repo);
    const eligibility = syncTemplateEligibility(status);
    if (!eligibility.eligible) {
      return {
        repo,
        name: path.basename(repo),
        group: 'skipped',
        skipped: true,
        reasons: eligibility.reasons,
      };
    }
    if (apply) {
      const githubRegistration = await inspectGitHubRepositoryRegistration(repo);
      if (!githubRegistration.registered) {
        return {
          repo,
          name: path.basename(repo),
          group: 'skipped',
          skipped: true,
          reasons: [`GitHub registration gate failed: ${githubRegistration.reasons.join('; ')}`],
          githubRegistration,
        };
      }
    }
    const result = await syncTemplateRepo(repo, apply, { ...options, adoptCurrentBaseline, reconcileOwnership }, context);
    return { name: path.basename(repo), group: 'synced', ...result };
  });
  const processedCount = results.filter((result) => result.group === 'synced').length;
  const skippedCount = results.length - processedCount;
  const blockedCount = results.filter((result) => result.blocked).length;
  const partialCount = results.filter((result) => result.partial).length;

  return {
    root,
    apply,
    adoptCurrentBaseline,
    reconcileOwnership,
    count: repos.length,
    processedCount,
    skippedCount,
    blockedCount,
    partialCount,
    results,
    ...summarizeSyncResults(results),
  };
}

export async function commandBatchSyncTemplate(options, context) {
  const data = await runBatchSyncTemplate(options, context);
  output(data, options, printSyncTemplateSummary);
  if (data.blockedCount > 0) process.exitCode = 1;
}

function workspaceUsesCurrentTemplate(workspace, templateRealpath, context) {
  return workspaceUsesTemplate(workspace, { templateId: context.templateId, templateRealpath });
}

async function registeredTemplateWorkspaceRoots(context) {
  const registryDir = path.join(context.templateRoot, 'registry');
  const registry = await mergeRegistryAuthorityRecords(registryDir, null);
  const deviceId = currentDeviceId();
  const templateRealpath = normalizeRel(context.runtimeLocation.templateRealpath || safeRealpath(context.templateRoot));
  const rootsByPath = new Map();
  const addIfBound = (workspace) => {
    if (workspace?.active === false || workspace?.status === 'retired') return;
    if (workspaceUsesCurrentTemplate(workspace, templateRealpath, context)) {
      addWorkspaceRoot(rootsByPath, workspace.path || workspace.workspacePath);
    }
  };

  for (const device of registry.devices.devices || []) {
    if (device.deviceId !== deviceId) continue;
    for (const workspace of workspaceRecordsForDevice(device)) addIfBound(workspace);
  }

  for (const workspace of registry.projects.workspaces || []) {
    if ((workspace.deviceId || registry.projects.deviceId) === deviceId) addIfBound(workspace);
  }

  return [...rootsByPath.values()].sort((a, b) => a.localeCompare(b));
}

async function workspaceSyncTemplateRoots(options, context) {
  const rootsByPath = new Map();
  const templateConfig = normalizeConfig(JSON.parse(await readText(path.join(context.templateRoot, 'config.json'), '{}')));
  const currentOnly = options['current-only'] === true;
  const configuredDefaultRoot = resolveWorkspaceConfigRoot(templateConfig.workspace.defaultRoot || '..', context.templateRoot);
  const defaultRoot = options.root || context.runtimeWorkspaceRoots[0] || configuredDefaultRoot;

  addWorkspaceRoot(rootsByPath, defaultRoot);

  if (!currentOnly) {
    for (const root of context.runtimeWorkspaceRoots) addWorkspaceRoot(rootsByPath, root);
    if (!context.runtimeWorkspaceRoots.length) {
      for (const extraRoot of templateConfig.workspace.additionalRoots || []) {
        addWorkspaceRoot(rootsByPath, resolveWorkspaceConfigRoot(extraRoot, context.templateRoot));
      }
    }

    for (const root of await registeredTemplateWorkspaceRoots(context)) addWorkspaceRoot(rootsByPath, root);
  }

  return [...rootsByPath.values()].sort((a, b) => a.localeCompare(b));
}

export async function commandWorkspaceSyncTemplate(options, context) {
  const roots = await workspaceSyncTemplateRoots(options, context);
  const results = [];
  const missingRoots = [];
  let processedCount = 0;
  let skippedCount = 0;
  let blockedCount = 0;
  const actionTotals = {};
  const reposWithConflicts = [];
  const reposWithCopies = [];
  const reposWithWrites = [];

  for (const root of roots) {
    const rootStatus = await workspaceRootStatus(root);
    if (!rootStatus.available) {
      missingRoots.push(rootStatus);
      results.push({ root, missing: true, skipped: true, reason: rootStatus.reason });
      continue;
    }
    const result = await runBatchSyncTemplate({ ...options, root }, context);
    results.push(result);
    processedCount += result.processedCount;
    skippedCount += result.skippedCount;
    blockedCount += result.blockedCount || 0;
    for (const [key, value] of Object.entries(result.actionTotals || {})) actionTotals[key] = (actionTotals[key] || 0) + value;
    for (const item of result.reposWithConflicts || []) reposWithConflicts.push({ ...item, root });
    for (const item of result.reposWithCopies || []) reposWithCopies.push({ ...item, root });
    for (const item of result.reposWithWrites || []) reposWithWrites.push({ ...item, root });
  }

  const result = {
    status: blockedCount > 0 ? 'blocked' : missingRoots.length ? 'partial' : 'pass',
    roots,
    apply: isApply(options),
    adoptCurrentBaseline: options['adopt-current-baseline'] === true || options['adopt-baseline'] === true,
    workspaceCount: roots.length,
    availableWorkspaceCount: roots.length - missingRoots.length,
    missingWorkspaceCount: missingRoots.length,
    missingRoots,
    processedCount,
    skippedCount,
    blockedCount,
    actionTotals,
    reposWithConflicts,
    reposWithCopies,
    reposWithWrites,
    results,
  };
  output(result, options, (data) => {
    const outcome = data.status === 'blocked'
      ? 'Blocked'
      : data.status === 'partial'
        ? 'Partial'
        : data.apply ? 'Applied' : 'Dry-run';
    console.log(`${outcome} registered workspace template sync`);
    console.log(`Workspaces: ${data.workspaceCount} (${data.missingWorkspaceCount} unavailable)`);
    for (const root of data.roots) console.log(`- ${root}`);
    for (const item of data.missingRoots) console.log(`- unavailable ${item.root}: ${item.reason}`);
    console.log(`Processed adopted repositories: ${data.processedCount}`);
    console.log(`Skipped repositories: ${data.skippedCount}`);
    console.log(`Blocked repositories: ${data.blockedCount}`);
    console.log(`Actions: ${formatActionTotals(data.actionTotals)}`);
    console.log(`Repos with copies: ${formatNameCountList(data.reposWithCopies, 'copies')}`);
    console.log(`Repos with conflicts: ${formatNameCountList(data.reposWithConflicts, 'conflicts')}`);
  });
  if (missingRoots.length || blockedCount > 0) process.exitCode = 1;
}

export async function workspaceOptions(options, context) {
  if (options.root) return { ...options, root: path.resolve(String(options.root)) };
  const templateConfig = normalizeConfig(JSON.parse(await readText(path.join(context.templateRoot, 'config.json'))));
  const configuredRoot = resolveWorkspaceConfigRoot(templateConfig.workspace.defaultRoot || '..', context.templateRoot);
  return {
    ...options,
    root: path.resolve(context.runtimeWorkspaceRoots[0] || configuredRoot),
    recursive: options.recursive === true || templateConfig.workspace.recursive === true,
  };
}
