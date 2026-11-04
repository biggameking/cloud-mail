import path from 'node:path';

import { runGit } from './git-repository.mjs';
import { syncTemplateRepo } from './repo-template-sync.mjs';
import { appliedActions, committedTemplateState, repositorySettlement as unsettledRepository } from './template-auto-update-project-sync-support.mjs';
import { settleTemplateSync } from './template-settlement.mjs';

async function dirtyRelativePaths(repo) {
  const status = await runGit(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
    allowFailure: true, trimOutput: false,
  });
  return new Set(status.ok ? status.stdout.split('\0').filter(Boolean).map((record) => record.slice(3)) : []);
}

function repositoryRelative(repo, candidate) {
  const relative = path.relative(repo, path.resolve(String(candidate || ''))).replaceAll('\\', '/');
  return relative && !relative.startsWith('../') && !path.isAbsolute(relative) ? relative : '';
}

// Template-owned bytes settle here; updater-written project-owned paths that
// remain dirty (for example three-way-merged seeds) wait for the project.
export async function settleConvergedProject(repo, actions, changed, options = {}) {
  let settlement;
  if (options.settleTemplate === false) {
    settlement = { status: 'disabled', reasons: [], remoteWriteAttempted: false };
  } else {
    try {
      const settle = options.settleTemplateRepository || (async (repoPath) => {
        const context = {
          templateRoot: options.templateRoot,
          verifiedTemplateAuthority: options.verifiedTemplateAuthority,
          homeDir: options.homeDir,
          retrospectiveDataRoot: options.retrospectiveDataRoot,
          retrospectiveConfigRoot: options.retrospectiveConfigRoot,
          projectContextProvider: options.projectContextProvider,
          retrospectiveRunner: options.retrospectiveRunner,
        };
        const plan = () => syncTemplateRepo(repoPath, false, {}, context);
        return settleTemplateSync({ repoPath, syncPlan: await plan(), revalidateSyncPlan: plan,
          publish: true, fetchTimeout: options.fetchTimeout });
      });
      settlement = await settle(repo);
    } catch (error) {
      settlement = { status: 'pending', reasons: [error.message], remoteWriteAttempted: false };
    }
  }
  const dirty = await dirtyRelativePaths(repo);
  const pendingProjectPaths = [...new Set(appliedActions(actions)
    .map((action) => repositoryRelative(repo, action.path)).filter((relative) => relative && dirty.has(relative)))].sort();
  const templateSettlement = committedTemplateState(repo);
  const templateOpen = ['pending', 'committed'].includes(settlement.status);
  const repositorySettlement = settlement.status === 'disabled'
    ? unsettledRepository(changed, templateSettlement)
    : templateOpen || pendingProjectPaths.length || templateSettlement.lagging
      ? 'pending-project-workflow'
      : ['settled', 'followed'].includes(settlement.status) ? 'template-settled' : 'not-required';
  return {
    repositorySettlement,
    templateSettlement,
    templatePublication: {
      status: settlement.status,
      commit: settlement.commit || '',
      pushed: settlement.pushed === true,
      reasons: settlement.reasons || [],
      pendingProjectPathCount: pendingProjectPaths.length,
    },
    remoteWriteAttempted: settlement.remoteWriteAttempted === true,
  };
}
