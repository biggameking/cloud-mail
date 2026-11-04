import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveRuntimeLocation } from './runtime-location.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { deviceUpdateTask } from './device-update-task.mjs';
import { observeAndRecordDeviceCommits, resolveDeviceCommitRepositories } from './device-commit-intake.mjs';
import { convergeInstalledTemplateProjects } from './template-auto-update-installed-projects.mjs';
import { appendTemplateAutoUpdateHistory, defaultTemplateAutoUpdateHistoryPath, readTemplateAutoUpdateHistory } from './template-auto-update-history.mjs';
import { recoverAbandonedTemplateAutoUpdateLock } from './template-auto-update-lock.mjs';
import { inspectRuntimeTemplateRelease, installPreparedTemplateRelease, prepareTemplateReleaseUpdate, removePreparedTemplateRelease, resolveTemplateAutoUpdateReleasesDirectory } from './template-auto-update-release.mjs';
import { rollbackTemplateProjects } from './template-rollback-projects.mjs';
import { readTemplateReleasePin, rollbackTemplateRelease } from './template-release-controls.mjs';
import { registeredTemplateProjects, syncRegisteredTemplateProjects } from './template-auto-update-projects.mjs';
import { syncMaintainedSkillsBundle } from './maintained-skills-sync.mjs';
import { env, refreshSurfaces } from './template-auto-update-refresh.mjs';
import { activationRefreshDisposition, release, surface, surfaceFromRefresh, projectSurface, activationSentinel, failedActivationSentinel, verifyActivatedRuntime, switchRuntime, rollback } from './template-auto-update-activation.mjs';
export { refreshInstalledMaintenanceAgent, refreshInstalledAutoUpdateAgent, refreshConfiguredRetrospectiveAgent } from './template-auto-update-refresh.mjs';
export { activationRefreshDisposition } from './template-auto-update-activation.mjs';

const STATUS_KIND = 'devrules-template-auto-update-status';

export function defaultTemplateAutoUpdateStatusPath(options = {}) {
  return path.resolve(env(options).DEVRULES_TEMPLATE_AUTO_UPDATE_STATUS
    || path.join(options.homeDir || os.homedir(), '.config', 'devrules', 'template-auto-update-status.json'));
}

export function defaultTemplateAutoUpdateLockPath(options = {}) {
  return path.resolve(env(options).DEVRULES_TEMPLATE_AUTO_UPDATE_LOCK
    || path.join(options.homeDir || os.homedir(), '.config', 'devrules', 'template-auto-update.lock'));
}

export { defaultTemplateAutoUpdateHistoryPath, readTemplateAutoUpdateHistory };

function now(options) { return (options.now || (() => new Date()))().toISOString(); }

function envelope(status, options, additions = {}) {
  return { schemaVersion: 1, kind: STATUS_KIND, status, checkedAt: now(options), ...additions };
}

async function persist(filePath, value) { await atomicWriteFile(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o644 }); }

/**
 * Surface a long-lived deferred authority state in the device update receipt.
 * The observation lane already recognized the state on every run; what was
 * missing was any statement about how long it had persisted and whether remote
 * publication from this authority was still defensible. This reports that; it
 * deliberately does not change whether runtime convergence proceeds, because
 * that remains independent of the mutable source clone.
 */
function deviceAuthority(deviceCommits) {
  const summary = deviceCommits?.summary || {};
  return {
    status: deviceCommits?.status || 'unknown',
    publicationGate: summary.publicationGate || 'open',
    highestDeferredLevel: summary.highestDeferredLevel || 'none',
    escalatedDeferredCount: summary.escalatedDeferredCount || 0,
    unclassifiedDeferredCount: summary.unclassifiedDeferredCount || 0,
    oldestDeferredAgeHours: summary.oldestDeferredAgeHours ?? null,
    oldestDeferredSince: summary.oldestDeferredSince || '',
    escalations: (deviceCommits?.escalations || []).filter((entry) => entry.applicable && entry.level !== 'none'),
  };
}

function deviceAuthorityReason(deviceAuthority_, fallback) {
  if (deviceAuthority_.status === 'pass') return '';
  const detail = deviceAuthority_.escalations.length
    ? deviceAuthority_.escalations.map((entry) => `${entry.id} ${entry.level} (since ${entry.deferredSince || 'unrecorded'})`).join('; ')
    : 'no aged deferred episode is recorded';
  const gate = deviceAuthority_.publicationGate === 'hold'
    ? 'remote publication from this authority is not defensible until convergence is restored'
    : 'remote publication remains open';
  return `${fallback}; escalation: ${detail}; ${gate}`;
}

export async function readTemplateAutoUpdateStatus(options = {}) {
  const statusPath = options.statusPath || defaultTemplateAutoUpdateStatusPath(options);
  try {
    const parsed = JSON.parse(await fs.readFile(statusPath, 'utf8'));
    if (parsed?.schemaVersion !== 1 || parsed?.kind !== STATUS_KIND) return envelope('invalid', options, { statusPath, reason: 'invalid status schema or kind' });
    return { ...parsed, statusPath };
  } catch (error) {
    return error?.code === 'ENOENT' ? envelope('never-run', options, { statusPath }) : envelope('invalid', options, { statusPath, reason: error.message });
  }
}

function plannedProjects(registration) {
  const workspaces = registration.workspaces.map((workspace) => {
    const unavailable = workspace.available === false;
    return {
      workspaceId: workspace.workspaceId,
      path: workspace.path,
      enrolled: true,
      available: workspace.available,
      reason: workspace.reason,
      discoveryExcludedCount: workspace.discoveryExcludedCount || 0,
      discoveryExclusions: workspace.discoveryExclusions || [],
      discoveredCount: workspace.projects.length,
      appliedCount: 0,
      currentCount: 0,
      uncheckedCount: unavailable ? 0 : workspace.projects
        .filter((project) => project.automatic !== false || project.automaticInitialization === true).length,
      deferredCount: unavailable ? workspace.projects.length : 0,
      manualOnlyCount: unavailable ? 0 : workspace.projects
        .filter((project) => project.automatic === false && project.automaticInitialization !== true).length,
      partialAppliedCount: 0,
      projects: workspace.projects.map((project) => unavailable
        ? { ...project, status: 'deferred', applied: false, current: false, unchecked: false,
          deferred: true, reason: workspace.reason || 'workspace is unavailable during dry-run planning' }
        : project.automatic === false && project.automaticInitialization !== true
          ? { ...project, status: 'manual-only', applied: false, current: false, unchecked: false,
            deferred: false, manualOnly: true, reason: registration.projectSelection?.scope === 'manual-global-portfolio'
              ? 'project is paused in the manual global portfolio'
              : 'explicit observation did not select this project' }
          : { ...project, status: 'unchecked', applied: false, current: false, unchecked: true,
            deferred: false, reason: project.automaticInitialization
              ? 'new or incomplete workspace GitHub repository is an automatic initialization candidate; Git eligibility is checked only in apply mode'
              : 'active-project template convergence is selected; project Git state is checked only in apply mode' }),
    };
  });
  return {
    deviceId: registration.deviceId,
    enrolledWorkspaceCount: registration.workspaceCount,
    deferredWorkspaceCount: workspaces.filter((workspace) => workspace.available === false).length,
    discoveredCount: registration.projectCount,
    discoveryExcludedCount: registration.discoveryExcludedCount || 0,
    enrolledProjectCount: registration.projectCount,
    automaticProjectCount: registration.automaticProjectCount || 0,
    automaticInitializationCount: registration.automaticInitializationCount || 0,
    manualOnlyProjectCount: registration.manualOnlyProjectCount || 0,
    projectSelection: registration.projectSelection,
    appliedCount: 0,
    currentCount: 0,
    uncheckedCount: workspaces.reduce((total, workspace) => total + workspace.uncheckedCount, 0),
    deferredCount: workspaces.reduce((total, workspace) => total + workspace.deferredCount, 0),
    partialAppliedCount: 0,
    workspaces,
  };
}

async function convergeProjects(registration, options, convergenceOptions) {
  return syncRegisteredTemplateProjects(registration, convergenceOptions);
}

async function deviceCommitReport(runtime, options) {
  const resolved = await resolveDeviceCommitRepositories(runtime, runtime.templateRoot, options);
  return observeAndRecordDeviceCommits({
    ...options,
    repositories: resolved.repositories,
    issues: resolved.issues,
  });
}

function projectRegistrationOptions(templateRoot, templateRealpath, templateId, runtime, options) {
  return {
    templateRoot, templateRealpath, templateId, deviceId: options.deviceId,
    registryRoot: options.registryRoot || runtime.sourceRoot || templateRoot,
    runtimeWorkspaceRoots: runtime.workspaceRoots,
    homeDir: options.homeDir, env: env(options), platform: options.platform,
  };
}

function projectConvergenceOptions(templateRoot, verifiedTemplateAuthority, options) {
  return {
    templateRoot, templateVersion: verifiedTemplateAuthority.version,
    verifiedTemplateAuthority, fetchTimeout: options.projectFetchTimeout,
    reconcileOwnership: options.reconcileOwnership,
    inspectRepository: options.inspectRepository, isExactWorktree: options.isExactWorktree,
    auditRepository: options.auditRepository, initializeRepository: options.initializeRepository,
    syncRepository: options.syncRepository, captureRepositoryState: options.captureRepositoryState,
    settleTemplate: options.settleTemplate, settleTemplateRepository: options.settleTemplateRepository,
    projectStatePath: options.projectStatePath, homeDir: options.homeDir, platform: options.platform,
    skillsBundlePolicyPath: options.skillsBundlePolicyPath, skillsBundleRepo: options.skillsBundleRepo,
    skillsBundleStatePath: options.skillsBundleStatePath, syncMaintainedSkillsBundle: options.syncMaintainedSkillsBundle,
    probeFilesystemMode: options.probeFilesystemMode, env: env(options), now: options.now,
    readProjectStatus: options.readProjectStatus, projectRoundBudgetMs: options.projectRoundBudgetMs,
    clockMs: options.clockMs, projectQueueId: options.projectQueueId,
    historyBootstrap: options.historyBootstrap === true, retrospectiveDataRoot: options.retrospectiveDataRoot,
    retrospectiveConfigRoot: options.retrospectiveConfigRoot, projectContextProvider: options.projectContextProvider,
    retrospectiveRunner: options.retrospectiveRunner,
  };
}

async function runtimeLocation(options) {
  if (options.runtimeLocation) return options.runtimeLocation;
  return resolveRuntimeLocation({ env: env(options), configPath: options.runtimeConfigPath, platform: options.platform,
    homeDir: options.homeDir, cwd: options.cwd, fallbackTemplateRoot: options.fallbackTemplateRoot });
}

async function perform(options, writeStatus) {
  const apply = options.apply === true;
  const runtime = await runtimeLocation(options);
  const base = { apply, authorization: options.invocation === 'agent' ? 'device-opt-in' : apply ? 'manual-apply' : 'dry-run',
    deviceUpdateTask: deviceUpdateTask(options.schedule || ''),
    policy: {
      allowMajor: options.allowMajor === true,
      reconcileOwnership: options.reconcileOwnership === true,
      projectApply: 'maintaining-device',
      projectScope: 'manual-global-portfolio',
      repositoryPublication: 'template-owned-settlement',
      deviceCommitIntegration: 'observe-and-record-only',
    },
    runtime: {
      configPath: runtime.configPath,
      source: runtime.source,
      sourceRoot: runtime.sourceRoot,
      templateRoot: runtime.templateRoot,
      workspaceRoots: runtime.workspaceRoots,
    } };
  if (apply && runtime.source !== 'config') {
    const result = envelope('blocked', options, { ...base,
      reason: 'runtime activation requires device-local runtime.json; environment/fallback roots cannot be switched atomically' });
    if (writeStatus) await persist(options.statusPath, result);
    return result;
  }
  let prepared, installed, releases, deviceCommits, switched = false;
  try {
    deviceCommits = await deviceCommitReport(runtime, options);
    const pin = await readTemplateReleasePin(options);
    prepared = await prepareTemplateReleaseUpdate({ templateRoot: runtime.templateRoot,
      sourceRoot: runtime.sourceRoot, apply,
      releasesDirectory: options.releasesDirectory, temporaryDirectory: options.temporaryDirectory,
      downloadTimeout: options.downloadTimeout, includePrerelease: options.includePrerelease, allowMajor: options.allowMajor,
      pinnedVersion: pin?.version || '' });
    const resolveRegisteredProjects = options.resolveRegisteredProjects || registeredTemplateProjects;
    const registration = await resolveRegisteredProjects(projectRegistrationOptions(runtime.templateRoot, runtime.templateRealpath,
      prepared.current.source.templateId, runtime, options));
    const projects = plannedProjects(registration);
    releases = { current: release(prepared.current), candidate: release(prepared.candidate), rejected: prepared.rejected,
      blockedMajor: prepared.blockedMajor || [], withdrawn: prepared.withdrawn || [], abovePin: prepared.abovePin || [],
      pin: pin || null, currentWithdrawn: prepared.currentWithdrawn || null };
    if (!prepared.candidate) {
      const maintainedSkills = apply
        ? await syncMaintainedSkillsBundle(runtime.templateRoot, { ...options, apply: true })
        : { status: 'skipped', mode: 'skipped', actions: [], reason: 'dry-run does not apply maintained Skill projections' };
      const convergence = apply ? await convergeProjects(registration, options,
        projectConvergenceOptions(runtime.templateRoot, prepared.current.source, options)) : projects;
      const sentinel = apply ? activationSentinel([
        surface('runtime', 'pass', releases.current, releases.current, 'verified-current-release'),
        surface('global-assets', 'not-applicable', releases.current, null, 'no-release-change'),
        surfaceFromRefresh('maintained-skills', maintainedSkills, releases.current),
        surface('maintenance-agent', 'not-applicable', releases.current, null, 'no-release-change'),
        surface('auto-update-agent', 'not-applicable', releases.current, null, 'no-release-change'),
        surface('retrospective-agent', 'not-applicable', releases.current, null, 'no-release-change'),
        projectSurface(convergence, releases.current),
      ]) : null;
      const resultStatus = prepared.blockedMajor?.length ? 'blocked-major'
        : prepared.rejected?.length || sentinel?.status === 'fail' ? 'failed'
          : prepared.currentWithdrawn || deviceCommits.status !== 'pass' || sentinel?.status === 'deferred'
            || maintainedSkills.status === 'blocked' || convergence.maintainedSkills?.status === 'blocked'
            || convergence.deferredCount || convergence.deferredWorkspaceCount ? 'deferred' : 'up-to-date';
      const authority = deviceAuthority(deviceCommits);
      const result = envelope(resultStatus, options, { ...base,
        updateApplied: false, releases, deviceCommits, deviceAuthority: authority, maintainedSkills, projects: convergence,
        ...(sentinel ? { activation: { runtimeSwitched: false, sentinel } } : {}),
        ...(prepared.blockedMajor?.length ? { reason: 'newer major release requires allow-major' }
          : prepared.rejected?.length ? { reason: 'newer release candidates failed verification; automatic convergence will retry' }
            : prepared.currentWithdrawn ? { reason: `active release v${prepared.currentWithdrawn.version} is withdrawn (${prepared.currentWithdrawn.reason}); roll back with \`devrules template auto-update rollback --to <installed version> --apply\` or wait for a fixed release` }
            : prepared.abovePin?.length ? { reason: `updates are pinned at v${pin.version}; ${prepared.abovePin.length} newer release(s) wait until \`devrules template auto-update unpin --apply\`` }
            : sentinel?.status === 'fail' ? { reason: 'one or more current-release activation surfaces failed deterministic readback' }
              : deviceCommits.status !== 'pass' ? { reason: deviceAuthorityReason(authority, 'device-local authority commit observation requires review; runtime convergence remains independent') }
              : maintainedSkills.status === 'blocked' || convergence.maintainedSkills?.status === 'blocked' ? { reason: 'maintained Skill authority or projections are blocked; no local drift was overwritten' }
                : sentinel?.status === 'deferred' ? { reason: 'current-release activation surfaces remain deferred' } : {}) });
      if (writeStatus) await persist(options.statusPath, result);
      return result;
    }
    if (!apply) return envelope('update-available', options, { ...base, updateApplied: false, releases, deviceCommits,
      plannedReleasePath: prepared.releasePath, projects });
    installed = await installPreparedTemplateRelease(prepared);
    await switchRuntime(runtime, installed.path, options); switched = true;
    let runtimeSurface, surfaces, convergence, sentinel;
    try {
      runtimeSurface = await verifyActivatedRuntime(installed, releases.candidate, runtime, options);
      surfaces = await refreshSurfaces(installed.path, runtime, options);
      const installedRealpath = await fs.realpath(installed.path);
      try {
        convergence = await convergeInstalledTemplateProjects(installed.path,
          projectRegistrationOptions(installed.path, installedRealpath, prepared.candidate.source.templateId,
            runtime, options),
          projectConvergenceOptions(installed.path, prepared.candidate.source, options), options);
      } catch (error) {
        error.activationSurface = 'projects';
        error.completedSurfaces = surfaces;
        throw error;
      }
      sentinel = activationSentinel([
        runtimeSurface,
        surfaceFromRefresh('global-assets', surfaces.globalAssets, releases.candidate),
        surfaceFromRefresh('maintained-skills', surfaces.maintainedSkills, releases.candidate),
        surfaceFromRefresh('maintenance-agent', surfaces.maintenanceAgent, releases.candidate),
        surfaceFromRefresh('auto-update-agent', surfaces.autoUpdateAgent, releases.candidate),
        surfaceFromRefresh('retrospective-agent', surfaces.retrospectiveAgent, releases.candidate),
        projectSurface(convergence, releases.candidate),
      ]);
      if (sentinel.status === 'fail') {
        throw Object.assign(new Error('one or more activation surfaces failed deterministic readback'), {
          activationSentinel: sentinel,
        });
      }
    }
    catch (error) {
      const failureSentinel = error.activationSentinel || sentinel
        || failedActivationSentinel(releases.candidate, runtimeSurface, error);
      if (activationRefreshDisposition(error) === 'reobserve') {
        throw Object.assign(new Error(`device activation refresh reached its observation deadline; preserve the new runtime and re-observe before rollback: ${error.message}`), {
          observationTimeout: true,
          preserveRuntime: true,
          activationSentinel: failureSentinel,
        });
      }
      const rollbackResult = await rollback(runtime, runtime.templateRoot, options); switched = !rollbackResult.runtime;
      throw Object.assign(new Error(`device activation failed: ${error.message}`), {
        rollback: rollbackResult,
        activationSentinel: failureSentinel,
      });
    }
    const resultStatus = sentinel.status === 'deferred' || deviceCommits.status !== 'pass' ? 'deferred' : 'pass';
    const authority = deviceAuthority(deviceCommits);
    const result = envelope(resultStatus, options, { ...base, updateApplied: true,
      releases, deviceCommits, deviceAuthority: authority, installedRelease: installed,
      activation: { runtimeSwitched: true, templateRoot: installed.path, deviceSurfaces: surfaces, sentinel },
      projects: convergence,
      ...(deviceCommits.status !== 'pass'
        ? { reason: deviceAuthorityReason(authority, 'device-local authority commit observation requires review; runtime convergence remains independent') }
        : surfaces.maintainedSkills?.status === 'blocked' || convergence.maintainedSkills?.status === 'blocked'
          ? { reason: 'maintained Skill authority or projections are blocked; no local drift was overwritten' } : {}) });
    if (writeStatus) await persist(options.statusPath, result);
    return result;
  } catch (error) {
    const result = envelope('failed', options, { ...base, updateApplied: switched, reason: error.message,
      ...(releases ? { releases } : {}),
      ...(deviceCommits ? { deviceCommits } : {}),
      ...(installed ? { installedRelease: installed } : {}),
      activation: {
        runtimeSwitched: switched,
        rollback: error.rollback || null,
        ...(error.activationSentinel ? { sentinel: error.activationSentinel } : {}),
      } });
    if (writeStatus) await persist(options.statusPath, result);
    return result;
  } finally { await removePreparedTemplateRelease(prepared).catch(() => {}); }
}

async function persistAppliedAttempt(result, context) {
  try {
    const appended = await appendTemplateAutoUpdateHistory(result, context);
    const completed = {
      ...result,
      attemptHistory: {
        status: 'pass',
        sequence: appended.sequence,
        entryDigest: appended.entryDigest,
      },
    };
    await persist(context.statusPath, completed);
    return completed;
  } catch {
    const failure = {
      ...result,
      status: 'failed',
      checkedAt: now(context),
      reason: 'template auto-update attempt history could not be recorded safely',
      attemptHistory: { status: 'invalid' },
    };
    await persist(context.statusPath, failure);
    return failure;
  }
}

export async function runTemplateAutoUpdate(options = {}) {
  const statusPath = path.resolve(options.statusPath || defaultTemplateAutoUpdateStatusPath(options));
  const lockPath = path.resolve(options.lockPath || defaultTemplateAutoUpdateLockPath(options));
  const historyPath = path.resolve(options.historyPath || defaultTemplateAutoUpdateHistoryPath(options));
  const context = { ...options, statusPath, lockPath, historyPath };
  if (context.apply === true && context.invocation === 'agent' && context.deviceOptIn !== true) {
    return envelope('opt-in-required', context, { apply: true, statusPath, lockPath, reason: 'scheduled updates require installed device opt-in' });
  }
  if (context.apply !== true) return perform(context, false);
  try {
    await recoverAbandonedTemplateAutoUpdateLock(lockPath);
    return await withFileLock(lockPath, async () => {
      const history = await readTemplateAutoUpdateHistory({ ...context, limit: 0 });
      if (history.status === 'invalid') {
        const blocked = envelope('blocked', context, {
          apply: true,
          authorization: context.invocation === 'agent' ? 'device-opt-in' : 'manual-apply',
          updateApplied: false,
          reason: 'template auto-update attempt history is invalid; preserve it and repair the ledger before applying another release',
          attemptHistory: { status: 'invalid' },
        });
        await persist(statusPath, blocked);
        return blocked;
      }
      await persist(statusPath, envelope('running', context, { apply: true, authorization: context.invocation === 'agent' ? 'device-opt-in' : 'manual-apply' }));
      let result;
      try {
        result = await perform(context, false);
      } catch (error) {
        result = envelope('failed', context, {
          apply: true,
          authorization: context.invocation === 'agent' ? 'device-opt-in' : 'manual-apply',
          updateApplied: false,
          reason: error.message,
        });
      }
      return persistAppliedAttempt(result, context);
    });
  } catch (error) {
    if (/another devrules operation holds lock/.test(error.message)) return envelope('locked', context, { apply: true, statusPath, lockPath, reason: error.message });
    throw error;
  }
}

// Rollback to an installed immutable release holds the same lock as an update
// run, so a scheduled update cannot interleave with the switch.
export async function runTemplateReleaseRollback(options = {}) {
  const lockPath = path.resolve(options.lockPath || defaultTemplateAutoUpdateLockPath(options));
  const execute = () => rollbackTemplateRelease({
    ...options,
    resolveRuntime: () => runtimeLocation(options),
    resolveReleasesDirectory: (templateRoot) => resolveTemplateAutoUpdateReleasesDirectory(templateRoot, options.releasesDirectory),
    inspectRelease: options.inspectRelease || ((releaseRoot) => inspectRuntimeTemplateRelease(releaseRoot)),
    activate: options.activate || (async (runtime, targetRoot, recoveryOptions) => {
      const result = await rollback(runtime, targetRoot, { ...options, ...recoveryOptions });
      if (result.runtime) {
        try {
          const inspected = await inspectRuntimeTemplateRelease(targetRoot);
          result.readback = await verifyActivatedRuntime({ path: targetRoot }, release(inspected), runtime, options);
        } catch (error) { result.runtime = false; result.errors.push(error.message); }
      }
      return result;
    }),
    convergeProjects: options.convergeProjects || rollbackTemplateProjects,
  });
  if (options.apply !== true) return execute();
  await recoverAbandonedTemplateAutoUpdateLock(lockPath);
  return withFileLock(lockPath, execute);
}
