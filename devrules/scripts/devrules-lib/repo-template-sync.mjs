import { refreshConfiguredEntryFiles } from './instance-bootstrap.mjs';
import { ensureProjectLocalIgnorePolicy } from './project-publication-governance.mjs';
import { ensureProjectTruth } from './project-truth.mjs';
import { syncTemplateRepository } from './template-sync.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './repo-init-assets.mjs';

// Single-repository synchronization shared by initialization and batch commands.
// Keep this layer independent of either caller.
export function summarizeActions(actions) {
  const summary = {};
  for (const action of actions || []) {
    const key = action.action;
    summary[key] = (summary[key] || 0) + 1;
  }
  return summary;
}

export async function syncTemplateRepo(repoPath, apply, options = {}, context) {
  const syncRepository = context.syncTemplateRepository || syncTemplateRepository;
  const ensureIgnorePolicy = context.ensureProjectLocalIgnorePolicy || ensureProjectLocalIgnorePolicy;
  const refreshEntries = context.refreshConfiguredEntryFiles || refreshConfiguredEntryFiles;
  const result = await syncRepository({
    repoPath,
    templateRoot: context.templateRoot,
    directoryNames: TEMPLATE_SYNC_DIRS,
    rootFiles: TEMPLATE_SYNC_ROOT_FILES,
    apply,
    adoptCurrentBaseline: options.adoptCurrentBaseline === true || options['adopt-current-baseline'] === true || options['adopt-baseline'] === true,
    reconcileOwnership: options.reconcileOwnership === true || options['reconcile-ownership'] === true,
    verifiedTemplateAuthority: context.verifiedTemplateAuthority,
  });
  const actions = [...(result.actions || [])];
  const orchestrationBlocked = (result.blockedModules || []).includes('core-orchestration');
  let projectTruth = {
    status: 'blocked',
    changed: false,
    historyStatus: 'not-queried',
    backfillStatus: 'not-needed',
    candidateCount: null,
  };
  if (!result.globalBlocked && !result.blocked && !orchestrationBlocked) {
    await ensureIgnorePolicy(repoPath, apply, actions);
    projectTruth = await ensureProjectTruth(repoPath, apply, actions, {
      historyBootstrap: context.historyBootstrap === true,
      homeDir: context.homeDir,
      dataRoot: context.retrospectiveDataRoot,
      configRoot: context.retrospectiveConfigRoot,
      projectContextProvider: context.projectContextProvider,
      retrospectiveRunner: context.retrospectiveRunner,
      templateRoot: context.templateRoot,
    });
    await refreshEntries(repoPath, apply, actions);
  }
  return {
    ...result,
    repo: repoPath,
    apply,
    projectTruth,
    actions,
    actionSummary: summarizeActions(actions),
  };
}

