import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assessGitHubRepositoryRegistration,
  inspectGitRepository,
  isExactGitWorktree,
} from './git-repository.mjs';
import { refreshConfiguredEntryFiles } from './instance-bootstrap.mjs';
import { syncMaintainedSkillsBundle } from './maintained-skills-sync.mjs';
import { ensureProjectTruth } from './project-truth.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './repo-init-audit.mjs';
import { syncTemplateRepository } from './template-sync.mjs';
import {
  clearTemplateAutoUpdateProjectReceipt,
  cleanupTemplateAutoUpdateActionMetadata,
  fairTemplateAutoUpdateWorkspaceOrder,
  readTemplateAutoUpdateRoundRobin,
  recordTemplateAutoUpdateProjectReceipt,
  templateAutoUpdateActionAttestation,
  verifyTemplateAutoUpdateProjectReceipt,
  writeTemplateAutoUpdateRoundRobin,
} from './template-auto-update-project-state.mjs';
import {
  appliedActions,
  changedByActions,
  deferred,
  gitReady,
  locallyAtBaseline,
  locallyUnchanged,
  manualOnly,
  portable,
  publicFetch,
  committedTemplateState,
  repositorySettlement,
  summarize,
  updaterOwnedDirtyGitReady,
} from './template-auto-update-project-sync-support.mjs';
import { settleConvergedProject } from './template-auto-update-publication.mjs';
import {
  availability,
  devrulesInstance,
  registeredTemplateProjects,
} from './template-auto-update-project-selection.mjs';

export { changedByActions, registeredTemplateProjects };

function settlementFields(projectPath, changed) {
  const templateSettlement = committedTemplateState(projectPath);
  return { repositorySettlement: repositorySettlement(changed, templateSettlement), templateSettlement };
}

export async function syncTemplateProjectForAutoUpdate(repo, options = {}) {
  const syncRepository = options.syncTemplateRepository || syncTemplateRepository;
  const refreshEntries = options.refreshConfiguredEntryFiles || refreshConfiguredEntryFiles;
  const result = await syncRepository({
    repoPath: repo,
    templateRoot: options.templateRoot,
    directoryNames: TEMPLATE_SYNC_DIRS,
    rootFiles: TEMPLATE_SYNC_ROOT_FILES,
    apply: true,
    reconcileOwnership: options.reconcileOwnership === true,
    verifiedTemplateAuthority: options.verifiedTemplateAuthority,
  });
  const actions = [...(result.actions || [])];
  let projectTruth = {
    status: 'blocked',
    changed: false,
    historyStatus: 'not-queried',
    backfillStatus: 'not-needed',
    candidateCount: null,
  };
  if (!result.globalBlocked && !(result.blockedModules || []).includes('core-orchestration')) {
    try {
      projectTruth = await ensureProjectTruth(repo, true, actions, {
        historyBootstrap: options.historyBootstrap === true,
        homeDir: options.homeDir,
        dataRoot: options.retrospectiveDataRoot,
        configRoot: options.retrospectiveConfigRoot,
        projectContextProvider: options.projectContextProvider,
        retrospectiveRunner: options.retrospectiveRunner,
        templateRoot: options.templateRoot,
      });
      await refreshEntries(repo, true, actions);
    } catch (error) {
      error.actions = [...actions, ...(error?.actions || [])];
      throw error;
    }
  }
  return { ...result, actions, projectTruth };
}

export async function syncRegisteredTemplateProjects(registration, options) {
  const inspect = options.inspectRepository || inspectGitRepository;
  const capture = options.captureRepositoryState || inspectGitRepository;
  const exact = options.isExactWorktree || isExactGitWorktree;
  const clock = options.clockMs || Date.now;
  const roundStartedAt = clock();
  const requestedRoundBudget = Number(options.projectRoundBudgetMs || 60 * 60_000);
  const roundBudgetMs = Number.isFinite(requestedRoundBudget) && requestedRoundBudget > 0 ? requestedRoundBudget : 60 * 60_000;
  const remainingBudget = () => Math.max(0, roundBudgetMs - (clock() - roundStartedAt));
  const boundedFetchTimeout = () => Math.max(1, Math.min(Number(options.fetchTimeout || 5 * 60_000), remainingBudget()));
  const projectStateOptions = {
    projectStatePath: options.projectStatePath,
    homeDir: options.homeDir,
    env: options.env,
    platform: options.platform,
    probeFilesystemMode: options.probeFilesystemMode,
    now: options.now,
    readProjectStatus: options.readProjectStatus,
  };
  const queueId = String(options.projectQueueId
    || `${registration.deviceId || 'default'}:${registration.templateId || 'template'}`);
  const savedSchedule = await readTemplateAutoUpdateRoundRobin(queueId, projectStateOptions);
  if (!savedSchedule.valid) {
    throw new Error(`device project receipt ledger is invalid; project writes are blocked until explicit repair: ${savedSchedule.reason}`);
  }
  const roundRobin = {
    queueId,
    lastWorkspaceId: savedSchedule.cursor.lastWorkspaceId || '',
    workspaces: [...(savedSchedule.cursor.workspaces || [])],
  };
  const workspaceCursor = new Map(roundRobin.workspaces.map((entry) => [entry.workspaceId, entry.lastProjectPath]));
  let scheduleAttempted = false;
  const sync = options.syncRepository
    || ((repo, execution = {}) => syncTemplateProjectForAutoUpdate(repo, { ...options, ...execution }));
  // A caller may inject a focused adoption gate. Production convergence relies
  // on the stricter transactional planner instead of treating ordinary
  // template drift from a repository-wide audit as a reason to skip syncing.
  const audit = options.auditRepository || null;
  const initialize = options.initializeRepository || (async (repo, execution = {}) => {
    const repoInitAudit = await import('./repo-init-audit.mjs');
    return repoInitAudit.initializeRepo(repo, { apply: true, profile: 'minimal', 'sync-template': true }, {
      templateRoot: options.templateRoot,
      version: options.templateVersion,
      verifiedTemplateAuthority: execution.verifiedTemplateAuthority || options.verifiedTemplateAuthority,
      historyBootstrap: options.historyBootstrap === true,
      homeDir: options.homeDir,
      retrospectiveDataRoot: options.retrospectiveDataRoot,
      retrospectiveConfigRoot: options.retrospectiveConfigRoot,
      projectContextProvider: options.projectContextProvider,
      retrospectiveRunner: options.retrospectiveRunner,
    });
  });
  // This device maintains each selected project, so it settles template-owned
  // bytes; project-owned paths stay with the project's own workflow.
  const settleProject = (repo, actions, changed) => (remainingBudget() <= 0
    ? { ...settlementFields(repo, changed), remoteWriteAttempted: false,
      templatePublication: { status: 'pending', reasons: ['round budget exhausted before template settlement'] } }
    : settleConvergedProject(repo, actions, changed, { ...options, fetchTimeout: boundedFetchTimeout() }));
  const workspaces = [];
  let appliedCount = 0, currentCount = 0, deferredCount = 0, manualOnlyCount = 0;
  const maintainedSkillsResults = [];
  const syncProjectMaintainedSkills = async (repo) => {
    if (!options.templateRoot) {
      return { status: 'skipped', mode: 'skipped', actions: [], reason: 'project Skill sync has no active template root' };
    }
    const result = await syncMaintainedSkillsBundle(options.templateRoot, {
      env: options.env,
      homeDir: options.homeDir,
      skillsBundlePolicyPath: options.skillsBundlePolicyPath,
      skillsBundleRepo: options.skillsBundleRepo,
      skillsBundleStatePath: options.skillsBundleStatePath,
      projectRoot: repo,
      apply: true,
      // The device-level activation pass has already fetched and verified the
      // bundle authority for this convergence transaction. Reuse that exact
      // verified checkout for every project instead of multiplying one remote
      // dependency into N otherwise-identical fetches.
      fetchMaintainedSkills: false,
      syncMaintainedSkillsBundle: options.syncMaintainedSkillsBundle,
    });
    maintainedSkillsResults.push({ projectRoot: path.resolve(repo), ...result });
    return result;
  };
  for (const workspace of fairTemplateAutoUpdateWorkspaceOrder(registration.workspaces || [], roundRobin)) {
    const projects = [];
    for (const project of workspace.projects) {
      if (project.automatic === false && project.automaticInitialization !== true) {
        projects.push(manualOnly(project,
          'project is manually registered as paused; recurring template apply is disabled until its maintenance status returns to maintained'));
        manualOnlyCount += 1;
        continue;
      }
      if (remainingBudget() <= 0) {
        projects.push(deferred(project, 'project convergence round budget exhausted; retry on the next scheduled run'));
        deferredCount += 1;
        continue;
      }
      roundRobin.lastWorkspaceId = workspace.workspaceId;
      workspaceCursor.set(workspace.workspaceId, portable(path.resolve(project.path)));
      scheduleAttempted = true;
      try {
      const state = await availability(project.path);
      if (!state.available) {
        projects.push(deferred(project, `offline or unavailable: ${state.reason}`)); deferredCount += 1; continue;
      }
      if (!(await exact(project.path))) {
        projects.push(deferred(project, 'registered path is not the exact Git worktree root')); deferredCount += 1; continue;
      }
      const initialInstance = await devrulesInstance(project.path);
      if (initialInstance.complete) {
        let mutationAttempted = false;
        try {
          const registrationPreflight = await inspect(project.path, {
            fetch: false,
            platform: options.platform,
          });
          const githubRegistration = assessGitHubRepositoryRegistration(registrationPreflight);
          if (!githubRegistration.registered) {
            projects.push({ ...deferred(project,
              `GitHub registration gate failed: ${githubRegistration.reasons.join('; ')}`,
              registrationPreflight), convergenceMode: 'adopted-transaction' });
            deferredCount += 1;
            continue;
          }
          if (audit) {
            const audited = await audit(project.path);
            const issues = audited.issues || [];
            if (issues.length) {
              projects.push({ ...deferred(project, `devrules audit requires review: ${issues.map((issue) => issue.message).join('; ')}`),
                convergenceMode: 'adopted-transaction' });
              deferredCount += 1;
              continue;
            }
          }
          if (remainingBudget() <= 0) {
            projects.push({ ...deferred(project, 'project convergence round budget exhausted before adopted synchronization'),
              convergenceMode: 'adopted-transaction' });
            deferredCount += 1;
            continue;
          }
          // Complete adopted instances prove their local GitHub registration
          // without borrowing one ambient credential for both the shared
          // template and a potentially different project owner. Template-sync's per-file
          // provenance, fingerprint revalidation, lock, transaction, and
          // rollback journal remain the ownership gate, so unrelated product
          // Git dirt does not force a branch change, stash, or whole-repository
          // deferral.
          await clearTemplateAutoUpdateProjectReceipt(project.path, projectStateOptions);
          mutationAttempted = true;
          const result = await sync(project.path, {
            reconcileOwnership: options.reconcileOwnership === true,
            verifiedTemplateAuthority: options.verifiedTemplateAuthority,
          });
          const actionSummary = result?.actionSummary || summarize(result?.actions);
          const mutationReported = result?.applied === true || result?.partial === true || changedByActions(actionSummary);
          await cleanupTemplateAutoUpdateActionMetadata(project.path, result?.actions, projectStateOptions)
            .catch((error) => { error.actions = result?.actions; throw error; });
          const maintainedSkills = await syncProjectMaintainedSkills(project.path);
          if (result?.blocked) {
            projects.push({ ...deferred(project, 'template baseline planner blocked this repository'),
              convergenceMode: 'adopted-transaction', partialApplied: result.partial === true && mutationReported,
              actionSummary, projectTruth: result.projectTruth || null,
              blockedModules: result.blockedModules || [], updaterOwnedDirty: false, maintainedSkills });
            deferredCount += 1;
            continue;
          }
          const changed = changedByActions(actionSummary);
          projects.push({ ...project, status: changed ? 'applied' : 'current', applied: changed, current: !changed,
            deferred: false, initialized: false, reconcileOwnership: options.reconcileOwnership === true,
            partialApplied: false, updaterOwnedDirty: false, actionSummary,
            projectTruth: result?.projectTruth || null,
            ...await settleProject(project.path, result?.actions, changed),
            convergenceMode: 'adopted-transaction', maintainedSkills });
          if (changed) appliedCount += 1; else currentCount += 1;
        } catch (error) {
          const actionSummary = summarize(error?.actions);
          const partialApplied = mutationAttempted && appliedActions(error?.actions).length > 0;
          await cleanupTemplateAutoUpdateActionMetadata(project.path, error?.actions, projectStateOptions).catch(() => {});
          projects.push({ ...deferred(project, `template convergence failed closed: ${error.message}`),
            convergenceMode: 'adopted-transaction', partialApplied, actionSummary,
            blockedModules: error?.blockedModules || [], updaterOwnedDirty: false });
          deferredCount += 1;
        }
        continue;
      }
      const preflight = await inspect(project.path, { fetch: true, fetchTimeout: boundedFetchTimeout(),
        cleanupAppleDouble: true, platform: options.platform });
      let updaterOwnedDirty = false;
      let ownedPaths = [];
      let ownedFingerprints = [];
      if (preflight?.dirty === true) {
        if (!updaterOwnedDirtyGitReady(preflight)) {
          projects.push(deferred(project, (preflight.reasons || []).join('; ') || 'dirty Git preflight is not remotely equal', preflight)); deferredCount += 1; continue;
        }
        const receipt = await verifyTemplateAutoUpdateProjectReceipt(project.path, preflight, projectStateOptions);
        if (!receipt.eligible) {
          projects.push(deferred(project, receipt.reason, preflight)); deferredCount += 1; continue;
        }
        updaterOwnedDirty = true;
        ownedPaths = receipt.ownedPaths || [];
        ownedFingerprints = receipt.ownedFingerprints || [];
      } else if (!gitReady(preflight)) {
        projects.push(deferred(project, (preflight.reasons || []).join('; ') || 'Git preflight is not ready', preflight)); deferredCount += 1; continue;
      } else {
        // A clean, remotely equal worktree means the developer committed or
        // otherwise resolved any earlier updater-owned changes. Its old
        // device-local receipt must not authorize a future unrelated edit.
        await clearTemplateAutoUpdateProjectReceipt(project.path, projectStateOptions);
      }
      let mutationAttempted = false;
      let mutationBaseline = preflight;
      try {
        const devrules = await fs.stat(path.join(project.path, 'devrules')).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
        const currentInstance = await devrulesInstance(project.path);
        const incompleteDevrules = Boolean(devrules) && !currentInstance.complete;
        if (incompleteDevrules && !updaterOwnedDirty) {
          projects.push(deferred(project,
            `existing devrules instance is incomplete and requires explicit repair${currentInstance.reason ? `: ${currentInstance.reason}` : ''}`,
            preflight)); deferredCount += 1; continue;
        }
        let result, initialized = false, maintainedSkills = null;
        if (!devrules || incompleteDevrules) {
          if (remainingBudget() <= 0) {
            projects.push(deferred(project, 'project convergence round budget exhausted before initialization recheck', preflight)); deferredCount += 1; continue;
          }
          const recheck = await inspect(project.path, { fetch: true, fetchTimeout: boundedFetchTimeout(),
            cleanupAppleDouble: true, platform: options.platform });
          const receipt = updaterOwnedDirty
            ? await verifyTemplateAutoUpdateProjectReceipt(project.path, recheck, projectStateOptions)
            : null;
          if (updaterOwnedDirty
            ? !updaterOwnedDirtyGitReady(recheck) || !receipt.eligible
            : !locallyUnchanged(recheck, preflight)) {
            projects.push(deferred(project, 'Git state changed after preflight; initialization was not attempted', recheck)); deferredCount += 1; continue;
          }
          if (receipt?.eligible) {
            ownedPaths = receipt.ownedPaths || ownedPaths;
            ownedFingerprints = receipt.ownedFingerprints || ownedFingerprints;
          }
          mutationAttempted = true;
          mutationBaseline = recheck;
          result = await initialize(project.path, {
            reconcileOwnership: options.reconcileOwnership === true,
            verifiedTemplateAuthority: options.verifiedTemplateAuthority,
          }); initialized = true;
        } else {
          if (audit) {
            const audited = await audit(project.path);
            const issues = audited.issues || [];
            if (issues.length) {
              projects.push(deferred(project, `devrules audit requires review: ${issues.map((issue) => issue.message).join('; ')}`, preflight)); deferredCount += 1; continue;
            }
          }
          if (remainingBudget() <= 0) {
            projects.push(deferred(project, 'project convergence round budget exhausted before synchronization recheck', preflight)); deferredCount += 1; continue;
          }
          const recheck = await inspect(project.path, { fetch: true, fetchTimeout: boundedFetchTimeout(),
            cleanupAppleDouble: true, platform: options.platform });
          const receipt = updaterOwnedDirty
            ? await verifyTemplateAutoUpdateProjectReceipt(project.path, recheck, projectStateOptions)
            : null;
          if (updaterOwnedDirty
            ? !updaterOwnedDirtyGitReady(recheck) || !receipt.eligible
            : !locallyUnchanged(recheck, preflight)) {
            projects.push(deferred(project, 'Git state changed after preflight; synchronization was not attempted', recheck)); deferredCount += 1; continue;
          }
          if (receipt?.eligible) {
            ownedPaths = receipt.ownedPaths || ownedPaths;
            ownedFingerprints = receipt.ownedFingerprints || ownedFingerprints;
          }
          mutationAttempted = true;
          mutationBaseline = recheck;
          result = await sync(project.path, {
            reconcileOwnership: options.reconcileOwnership === true,
            verifiedTemplateAuthority: options.verifiedTemplateAuthority,
          });
        }
        const actionSummary = result?.actionSummary || summarize(result?.actions);
        const mutationReported = initialized || result?.applied === true || result?.partial === true
          || changedByActions(actionSummary);
        await cleanupTemplateAutoUpdateActionMetadata(project.path, result?.actions, projectStateOptions)
          .catch((error) => { error.actions = result?.actions; throw error; });
        const expected = templateAutoUpdateActionAttestation(project.path, result?.actions, ownedFingerprints);
        let receiptResult = { accepted: true, recorded: false, reason: '' };
        if (!result?.blocked || mutationReported) {
          const postMutation = await capture(project.path, { fetch: false, fetchTimeout: boundedFetchTimeout(),
            cleanupAppleDouble: true, platform: options.platform });
          if (!locallyAtBaseline(postMutation, mutationBaseline)) {
            receiptResult = { accepted: false, recorded: false,
              reason: 'post-mutation Git baseline changed; updater receipt was not issued' };
          } else {
            receiptResult = await recordTemplateAutoUpdateProjectReceipt(project.path, postMutation, {
              ...projectStateOptions,
              allowedPaths: [...ownedPaths, ...expected.actionPaths],
              actionPaths: expected.actionPaths,
              expectedFingerprints: expected.fingerprints,
            });
          }
        }
        if (!receiptResult.accepted) {
          projects.push({ ...deferred(project, receiptResult.reason, preflight), partialApplied: mutationReported,
            updaterOwnedDirty, actionSummary, projectTruth: result?.projectTruth || null,
            blockedModules: result?.blockedModules || [], maintainedSkills });
          deferredCount += 1; continue;
        }
        maintainedSkills = await syncProjectMaintainedSkills(project.path);
        if (result?.blocked) {
          projects.push({ ...deferred(project, 'template baseline planner blocked this repository', preflight),
            partialApplied: result.partial === true && result.applied === true, actionSummary,
            projectTruth: result.projectTruth || null,
            blockedModules: result.blockedModules || [], updaterOwnedDirty, maintainedSkills });
          deferredCount += 1; continue;
        }
        const changed = initialized || changedByActions(actionSummary);
        projects.push({ ...project, status: changed ? 'applied' : 'current', applied: changed, current: !changed,
          deferred: false, initialized, reconcileOwnership: options.reconcileOwnership === true,
          partialApplied: false, updaterOwnedDirty, actionSummary,
          projectTruth: result?.projectTruth || null,
          ...await settleProject(project.path, result?.actions, changed),
          preflight: { state: preflight.state, fetch: publicFetch(preflight.fetch), branch: preflight.branch, upstream: preflight.upstream }, maintainedSkills });
        if (changed) appliedCount += 1; else currentCount += 1;
      } catch (error) {
        let receiptRecorded = false;
        let receiptReason = '';
        if (mutationAttempted) {
          try {
            await cleanupTemplateAutoUpdateActionMetadata(project.path, error?.actions, projectStateOptions);
            const expected = templateAutoUpdateActionAttestation(project.path, error?.actions, ownedFingerprints);
            const postMutation = await capture(project.path, { fetch: false, fetchTimeout: boundedFetchTimeout(),
              cleanupAppleDouble: true, platform: options.platform });
            if (!locallyAtBaseline(postMutation, mutationBaseline)) {
              receiptReason = 'post-mutation Git baseline changed; partial receipt was not issued';
            } else {
              const recorded = await recordTemplateAutoUpdateProjectReceipt(project.path, postMutation, {
                ...projectStateOptions,
                allowedPaths: [...ownedPaths, ...expected.actionPaths],
                actionPaths: expected.actionPaths,
                expectedFingerprints: expected.fingerprints,
              });
              receiptRecorded = recorded.accepted === true && recorded.recorded === true;
              receiptReason = recorded.reason || '';
            }
          } catch {
            receiptReason = 'post-mutation state could not be captured; partial receipt was not issued';
          }
        }
        const reason = [`template convergence failed closed: ${error.message}`, receiptReason].filter(Boolean).join('; ');
        projects.push({ ...deferred(project, reason, preflight), partialApplied: receiptRecorded,
          updaterOwnedDirty, receiptRecorded });
        deferredCount += 1;
      }
      } catch (error) {
        const code = error?.code ? ` (${error.code})` : '';
        projects.push(deferred(project, `project preflight failed closed${code}; details omitted`));
        deferredCount += 1;
      }
    }
    workspaces.push({
      workspaceId: workspace.workspaceId,
      path: workspace.path,
      enrolled: true,
      available: workspace.available,
      reason: workspace.reason,
      discoveryExcludedCount: workspace.discoveryExcludedCount || 0,
      discoveryExclusions: workspace.discoveryExclusions || [],
      discoveredCount: projects.length,
      appliedCount: projects.filter((project) => project.applied).length,
      currentCount: projects.filter((project) => project.current).length,
      deferredCount: projects.filter((project) => project.deferred).length,
      manualOnlyCount: projects.filter((project) => project.manualOnly).length,
      partialAppliedCount: projects.filter((project) => project.partialApplied).length,
      projects,
    });
  }
  const discoveredCount = registration.projectCount || 0;
  if (scheduleAttempted) {
    roundRobin.workspaces = [...workspaceCursor.entries()]
      .map(([workspaceIdValue, lastProjectPath]) => ({ workspaceId: workspaceIdValue, lastProjectPath }))
      .sort((left, right) => left.workspaceId.localeCompare(right.workspaceId));
    await writeTemplateAutoUpdateRoundRobin(roundRobin, projectStateOptions);
  }
  if (discoveredCount !== appliedCount + currentCount + deferredCount + manualOnlyCount) throw new Error('project convergence accounting invariant failed');
  const maintainedSkillsStatus = maintainedSkillsResults.some((result) => result.status === 'blocked')
    ? 'blocked'
    : maintainedSkillsResults.some((result) => result.status === 'pass') ? 'pass' : 'skipped';
  return { deviceId: registration.deviceId, enrolledWorkspaceCount: workspaces.length,
    deferredWorkspaceCount: workspaces.filter((workspace) => workspace.available === false).length, discoveredCount,
    discoveryExcludedCount: workspaces.reduce((total, workspace) => total + workspace.discoveryExcludedCount, 0),
    enrolledProjectCount: discoveredCount, automaticProjectCount: registration.automaticProjectCount || 0,
    automaticInitializationCount: registration.automaticInitializationCount || 0,
    manualOnlyProjectCount: manualOnlyCount, appliedCount, currentCount, deferredCount,
    projectSelection: registration.projectSelection || {
      scope: 'manual-global-portfolio',
      sourceStatus: 'caller-provided',
      exactPathMatching: true,
    },
    partialAppliedCount: workspaces.reduce((total, workspace) => total + workspace.partialAppliedCount, 0),
    repositoryPublication: {
      attempted: workspaces.some((workspace) => (workspace.projects || []).some((project) => project.remoteWriteAttempted)),
      responsibility: 'template-owned paths settle on the maintaining device; project-owned paths use the project workflow',
      templateSettledCount: workspaces.reduce((total, workspace) => total + (workspace.projects || []).filter((project) => (
        project.templatePublication?.status === 'settled')).length, 0),
      pendingCount: workspaces.reduce((total, workspace) => total + (workspace.projects || []).filter((project) => (
        project.repositorySettlement === 'pending-project-workflow' || project.partialApplied)).length, 0),
      settlementOverdueCount: workspaces.reduce((total, workspace) => total + (workspace.projects || []).filter((project) => (
        project.templateSettlement?.lagging)).length, 0),
    },
    maintainedSkills: {
      status: maintainedSkillsStatus,
      projectCount: maintainedSkillsResults.length,
      blockedCount: maintainedSkillsResults.filter((result) => result.status === 'blocked').length,
      results: maintainedSkillsResults,
    },
    workspaces };
}
