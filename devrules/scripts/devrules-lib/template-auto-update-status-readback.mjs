import { inspectRuntimeTemplateRelease } from './template-auto-update-release.mjs';
import { resolveRuntimeLocation } from './runtime-location.mjs';

function env(options) { return options.env || process.env; }

function now(options) { return (options.now || (() => new Date()))().toISOString(); }

function release(releaseValue) {
  if (!releaseValue) return null;
  const source = releaseValue.source;
  if (!source) return null;
  return {
    templateId: source.templateId,
    version: source.version,
    revision: source.revision,
    commit: source.commit,
    tagName: source.tagName,
    tagObject: source.tagObject,
  };
}

function sameRelease(left, right) {
  return Boolean(left && right)
    && ['templateId', 'version', 'revision', 'commit', 'tagName', 'tagObject'].every((key) => left[key] === right[key]);
}

function recordedRuntimeRelease(status) {
  const runtimeSurface = status?.activation?.sentinel?.surfaces
    ?.find((surfaceValue) => surfaceValue?.id === 'runtime');
  const source = runtimeSurface?.observedRelease
    || status?.installedRelease?.source
    || (status?.updateApplied === true ? status?.releases?.candidate : status?.releases?.current);
  return source ? release({ source }) : null;
}

function runtimeReconciliation(recordedStatus, runtime, observedRelease) {
  const recordedRelease = recordedRuntimeRelease(recordedStatus);
  const recordedRoot = recordedStatus?.runtime?.templateRoot || '';
  const currentRoot = runtime?.templateRoot || '';
  const rootMatches = Boolean(recordedRoot && currentRoot && recordedRoot === currentRoot);
  const releaseMatches = sameRelease(recordedRelease, observedRelease);
  let status = 'unresolved';
  let reason = 'the persisted attempt does not contain enough runtime identity to compare';
  if (recordedRelease && observedRelease && releaseMatches && rootMatches) {
    status = 'matches-last-attempt';
    reason = 'the live runtime matches the last persisted attempt';
  } else if (recordedRelease && observedRelease && releaseMatches && !rootMatches) {
    status = 'live-runtime-confirmed-history-stale';
    reason = 'the live runtime is verified, but the persisted attempt captured an older runtime path';
  } else if (recordedRelease && observedRelease && !releaseMatches) {
    status = 'runtime-changed-since-last-attempt';
    reason = 'the live runtime differs from the last persisted attempt; inspect the live release before acting';
  } else if (observedRelease) {
    status = 'live-runtime-confirmed';
    reason = 'the live runtime is verified; the persisted attempt has no comparable release identity';
  }
  return {
    status,
    reason,
    recordedRoot: recordedRoot || null,
    currentRoot: currentRoot || null,
    recordedRelease,
    currentRelease: observedRelease,
    rootMatches,
    releaseMatches,
  };
}

export async function readLiveRuntime(options, recordedStatus) {
  const observedAt = now(options);
  try {
    const runtime = options.readRuntimeLocation
      ? await options.readRuntimeLocation(options)
      : await resolveRuntimeLocation({
        env: env(options), configPath: options.runtimeConfigPath, platform: options.platform,
        homeDir: options.homeDir, cwd: options.cwd, fallbackTemplateRoot: options.fallbackTemplateRoot,
      });
    const inspected = options.inspectRuntimeRelease
      ? await options.inspectRuntimeRelease(runtime.templateRoot, options)
      : await inspectRuntimeTemplateRelease(runtime.templateRoot);
    const observedRelease = release(inspected);
    return {
      status: 'pass',
      source: 'live-runtime-readback',
      observedAt,
      runtime: {
        configPath: runtime.configPath || null,
        sourceRoot: runtime.sourceRoot || null,
        templateRoot: runtime.templateRoot || null,
        workspaceRoots: Array.isArray(runtime.workspaceRoots) ? runtime.workspaceRoots : [],
      },
      release: observedRelease,
      reconciliation: runtimeReconciliation(recordedStatus, runtime, observedRelease),
    };
  } catch (error) {
    return {
      status: 'unavailable',
      source: 'live-runtime-readback',
      observedAt,
      reason: 'live runtime could not be read back; the persisted attempt remains historical and no action was taken',
      reasonCode: error?.code || 'runtime-readback-failed',
    };
  }
}
