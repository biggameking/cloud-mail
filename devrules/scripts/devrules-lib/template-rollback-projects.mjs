// Recovery uses the current synchronization engine with an exact old release,
// rather than loading an old engine that has no downgrade support.
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isExactGitWorktree } from './git-repository.mjs';
import { registeredTemplateProjects } from './template-auto-update-project-selection.mjs';
import { syncTemplateRepository } from './template-sync.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './repo-init-audit.mjs';
import { backupRollbackFiles } from './template-rollback-report.mjs';

export async function rollbackTemplateProjects(runtime, target, options = {}) {
  const resolve = options.resolveRegisteredProjects || registeredTemplateProjects;
  const registration = await resolve({ templateRoot: runtime.templateRoot,
    templateRealpath: await fs.realpath(runtime.templateRoot), templateId: target.source.templateId,
    registryRoot: options.registryRoot || runtime.sourceRoot, runtimeWorkspaceRoots: runtime.workspaceRoots,
    deviceId: options.deviceId, homeDir: options.homeDir, env: options.env,
    includeAllDeviceProjects: true });
  const projects = [];
  for (const workspace of registration.workspaces) {
    for (const project of workspace.projects) {
      const item = { projectId: project.projectId, name: project.name, path: project.path };
      try {
        if (workspace.available === false) throw new Error(workspace.reason || 'workspace is unavailable');
        if (!await (options.isExactWorktree || isExactGitWorktree)(project.path)) throw new Error('project is not an exact Git worktree root');
        const manifest = JSON.parse(await fs.readFile(path.join(project.path, 'devrules', 'manifest.json'), 'utf8'));
        if (manifest.system !== 'devrules') throw new Error('project has no adopted devrules runtime');
        let refreshEntries;
        let entryBackup;
        if (options.apply === true) {
          refreshEntries = options.refreshEntries || (await import(pathToFileURL(
            path.join(target.root, 'scripts', 'devrules-lib', 'instance-bootstrap.mjs')).href)).refreshConfiguredEntryFiles;
          if (typeof refreshEntries !== 'function') throw new Error('target release has no project entry refresh contract');
          if (!options.rollbackBackupDirectory) throw new Error('project entry recovery requires an incident backup directory');
          const plannedActions = [];
          await refreshEntries(project.path, false, plannedActions);
          entryBackup = await backupRollbackFiles(plannedActions.map((action) => action.path),
            path.join(options.rollbackBackupDirectory, 'project-entry-backups',
              crypto.createHash('sha256').update(project.path).digest('hex')));
        }
        const result = await (options.syncRepository || syncTemplateRepository)({ repoPath: project.path,
          templateRoot: target.root, directoryNames: TEMPLATE_SYNC_DIRS, rootFiles: TEMPLATE_SYNC_ROOT_FILES,
          rollbackRelease: target.source, rollbackFromRoot: options.rollbackFromRoot || runtime.templateRoot, apply: options.apply === true });
        if (result.blocked) {
          projects.push({ ...item, status: 'deferred', partialApplied: result.applied === true,
            blockedModules: result.blockedModules, transitionErrors: result.transitionErrors,
            reason: 'runtime synchronization requires resolution', transactionId: result.transactionId || result.planId });
          continue;
        }
        if (options.apply === true) {
          const actions = [];
          await refreshEntries(project.path, true, actions);
          const state = JSON.parse(await fs.readFile(path.join(project.path, 'devrules', '.template-sync.json'), 'utf8'));
          if (['templateId', 'version', 'revision', 'commit'].some((key) => state.source?.[key] !== target.source[key])) {
            throw new Error('project release readback differs from the rollback target');
          }
        }
        projects.push({ ...item, status: options.apply === true ? 'pass' : 'planned',
          ...(entryBackup ? { entryBackup } : {}),
          transactionId: result.transactionId || result.planId, source: target.publicSource || {
            version: target.source.version, revision: target.source.revision, commit: target.source.commit },
          preservation: 'User additions and seed/local files stay in place; replaced shared files remain in the Git-private sync transaction backup.' });
      } catch (error) {
        projects.push({ ...item, status: 'deferred', reason: error.message });
      }
    }
  }
  for (const workspace of registration.workspaces.filter((item) => item.available === false && !item.projects.length)) {
    projects.push({ workspaceId: workspace.workspaceId, status: 'deferred', reason: workspace.reason || 'registered workspace unavailable' });
  }
  const selection = registration.projectSelection;
  for (const missing of selection?.missingRegisteredProjects || []) {
    projects.push({ ...missing, status: 'deferred', reason: missing.reason || 'registered project unavailable' });
  }
  if (selection?.sourceStatus === 'device-unregistered') projects.push({ status: 'deferred', reason: selection.reason });
  const deferredCount = projects.filter((project) => project.status === 'deferred').length;
  return { status: deferredCount ? 'deferred' : options.apply === true ? 'pass' : 'planned',
    deviceId: registration.deviceId, projectSelection: selection, discoveredCount: projects.length,
    appliedCount: projects.filter((project) => project.status === 'pass').length, deferredCount, projects };
}
