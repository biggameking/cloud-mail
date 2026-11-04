import fs from 'node:fs/promises';
import { resolveRuntimeLocation, runRuntimeLocationCommand } from './runtime-location.mjs';
import { inspectRuntimeTemplateRelease } from './template-auto-update-release.mjs';
import { env, refreshSurfaces } from './template-auto-update-refresh.mjs';

export function activationRefreshDisposition(error) {
  return error?.observationTimeout === true ? 'reobserve' : 'rollback';
}

export function release(releaseValue) {
  if (!releaseValue) return null;
  const source = releaseValue.source;
  return { templateId: source.templateId, version: source.version, revision: source.revision, commit: source.commit,
    tagName: source.tagName, tagObject: source.tagObject };
}

function sameRelease(left, right) {
  return Boolean(left && right)
    && ['templateId','version','revision','commit','tagName','tagObject'].every((key) => left[key] === right[key]);
}

export function surface(id, status, expectedRelease, observedRelease, reasonCode = '') {
  return { id, status, reasonCode, expectedRelease: expectedRelease || null, observedRelease: observedRelease || null };
}

export function surfaceFromRefresh(id, result, expectedRelease) {
  if (result?.status === 'pass') return surface(id, 'pass', expectedRelease, expectedRelease, 'refresh-passed');
  if (result?.status === 'skipped') return surface(id, 'not-applicable', expectedRelease, null, 'surface-not-enabled');
  if (['blocked','deferred'].includes(result?.status)) {
    return surface(id, 'deferred', expectedRelease, null, `refresh-${result.status}`);
  }
  return surface(id, 'fail', expectedRelease, null, `refresh-${String(result?.status || 'unknown')}`);
}

export function projectSurface(projects, expectedRelease) {
  if (!projects) return surface('projects', 'fail', expectedRelease, null, 'project-result-missing');
  if (projects.deferredCount || projects.deferredWorkspaceCount || projects.partialAppliedCount || projects.uncheckedCount) {
    return surface('projects', 'deferred', expectedRelease, null, 'project-convergence-deferred');
  }
  return surface('projects', 'pass', expectedRelease, expectedRelease,
    projects.discoveredCount ? 'project-convergence-passed' : 'no-enrolled-projects');
}

export function activationSentinel(surfaces) {
  const statuses = surfaces.map((entry) => entry.status);
  const status = statuses.includes('fail') ? 'fail'
    : statuses.includes('deferred') ? 'deferred'
      : statuses.includes('pass') ? 'pass' : 'not-applicable';
  return { schemaVersion: 1, status, surfaces };
}

export function failedActivationSentinel(expectedRelease, runtimeSurface, error) {
  const failedId = String(error?.activationSurface || 'runtime');
  const completed = error?.completedSurfaces || {};
  const surfaces = [
    runtimeSurface || surface('runtime', failedId === 'runtime' ? 'fail' : 'deferred',
      expectedRelease, null, failedId === 'runtime' ? 'runtime-readback-failed' : 'runtime-readback-not-observed'),
  ];
  for (const [id, key] of [
    ['global-assets', 'globalAssets'],
    ['maintained-skills', 'maintainedSkills'],
    ['maintenance-agent', 'maintenanceAgent'],
    ['auto-update-agent', 'autoUpdateAgent'],
    ['retrospective-agent', 'retrospectiveAgent'],
  ]) {
    if (completed[key]) surfaces.push(surfaceFromRefresh(id, completed[key], expectedRelease));
    else if (id === failedId) surfaces.push(surface(id, 'fail', expectedRelease, null, 'surface-refresh-failed'));
    else surfaces.push(surface(id, 'deferred', expectedRelease, null, 'not-observed-after-failure'));
  }
  surfaces.push(failedId === 'projects'
    ? surface('projects', 'fail', expectedRelease, null, 'project-convergence-failed')
    : surface('projects', 'deferred', expectedRelease, null, 'not-observed-after-failure'));
  return activationSentinel(surfaces);
}

export async function verifyActivatedRuntime(installed, expectedRelease, runtime, options) {
  const readback = options.readActivatedRuntime
    ? await options.readActivatedRuntime({ installed, expectedRelease, runtime })
    : await resolveRuntimeLocation({
      env: env(options),
      configPath: options.runtimeConfigPath || runtime.configPath,
      platform: options.platform,
      homeDir: options.homeDir,
      cwd: options.cwd,
      fallbackTemplateRoot: installed.path,
    });
  const [configuredRoot, installedRoot] = await Promise.all([
    fs.realpath(readback.templateRoot),
    fs.realpath(installed.path),
  ]);
  if (configuredRoot !== installedRoot) {
    throw Object.assign(new Error('runtime activation readback does not point to the installed release'), {
      activationSurface: 'runtime',
    });
  }
  const observed = options.inspectActivatedRelease
    ? await options.inspectActivatedRelease({ templateRoot: configuredRoot, installed, expectedRelease })
    : await inspectRuntimeTemplateRelease(configuredRoot);
  const observedRelease = release(observed);
  if (!sameRelease(expectedRelease, observedRelease)) {
    throw Object.assign(new Error('runtime activation readback release identity does not match the verified candidate'), {
      activationSurface: 'runtime',
    });
  }
  return surface('runtime', 'pass', expectedRelease, observedRelease, 'fresh-runtime-readback');
}

export async function switchRuntime(runtime, templateRoot, options) {
  if (options.switchRuntime) return options.switchRuntime({ runtime, templateRoot });
  return runRuntimeLocationCommand('configure', {
    configPath: runtime.configPath,
    sourceRoot: runtime.sourceRoot,
    templateRoot,
    workspaceRoots: runtime.workspaceRoots,
    apply: true,
  }, { env: env(options), platform: options.platform, homeDir: options.homeDir, cwd: options.cwd, fallbackTemplateRoot: templateRoot });
}

export async function rollback(runtime, previousRoot, options) {
  const result = { attempted: true, runtime: false, deviceSurfaces: false, errors: [] };
  try {
    await switchRuntime(runtime, previousRoot, options);
    result.runtime = true;
  } catch (error) {
    result.errors.push(`runtime rollback failed: ${error.message}`);
    return result;
  }
  try {
    const surfaces = await refreshSurfaces(previousRoot, runtime, { ...options, skipMaintainedSkills: true });
    const incomplete = Object.entries(surfaces).filter(([, value]) => !['pass', 'skipped'].includes(value?.status));
    if (incomplete.length) {
      result.errors.push(`surface rollback incomplete: ${incomplete.map(([key, value]) => `${key}=${value?.status || 'unknown'}`).join(', ')}`);
    } else result.deviceSurfaces = true;
  } catch (error) {
    result.errors.push(`surface rollback failed: ${error.message}`);
  }
  return result;
}
