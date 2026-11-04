import {
  ACTIVE_CPU_PERCENT_THRESHOLD,
  PROCESS_STARTUP_GRACE_SECONDS,
  classifyBuildProcesses,
} from './active-build-process-classification.mjs';
import {
  countBuildProcessUnits,
  defaultRunCapture,
  inspectBuildProcessInventory,
} from './active-build-process-inventory.mjs';
import {
  countMobileHeavyProcessUnits,
  mobileHeavyProcessUnitCount,
} from './active-build-process-units.mjs';

export {
  ACTIVE_CPU_PERCENT_THRESHOLD,
  PROCESS_STARTUP_GRACE_SECONDS,
  classifyBuildProcesses,
  countBuildProcessUnits,
  countMobileHeavyProcessUnits,
  defaultRunCapture,
  inspectBuildProcessInventory,
  mobileHeavyProcessUnitCount,
};

export async function inspectBuildActivity({
  platform = process.platform,
  runCapture = defaultRunCapture,
  currentPid = process.pid,
  inventory,
  nowMs = Date.now(),
  activityCpuPercentThreshold = ACTIVE_CPU_PERCENT_THRESHOLD,
  processStartupGraceSeconds = PROCESS_STARTUP_GRACE_SECONDS,
} = {}) {
  const currentInventory = inventory || await inspectBuildProcessInventory({ platform, runCapture });
  if (!currentInventory.available) {
    return {
      available: false,
      error: currentInventory.error,
      ...classifyBuildProcesses([], currentPid, {
        nowMs, activityCpuPercentThreshold, processStartupGraceSeconds,
      }),
    };
  }
  return {
    available: true,
    error: '',
    ...classifyBuildProcesses(currentInventory.processes, currentPid, {
      nowMs, activityCpuPercentThreshold, processStartupGraceSeconds,
    }),
  };
}

export function createBoundedBuildActivityInspector({
  inspect = inspectBuildActivity,
  maxAgeMs = 1_000,
  now = () => Date.now(),
} = {}) {
  const boundedMaxAgeMs = Math.max(0, Number(maxAgeMs) || 0);
  let observedAtMs = Number.NEGATIVE_INFINITY;
  let cached = null;
  let pending = null;
  return async function inspectBoundedBuildActivity() {
    if (cached && now() - observedAtMs <= boundedMaxAgeMs) return cached;
    if (pending) return pending;
    pending = Promise.resolve()
      .then(() => inspect())
      .then((result) => {
        cached = result;
        observedAtMs = now();
        return result;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
}

export function artifactCleanupGates(activity) {
  const unavailable = !activity.available;
  return {
    derivedData: unavailable || activity.xcode.active || activity.swift.active,
    coreSimulatorCaches: unavailable || activity.xcode.active || activity.swift.active || activity.simulator.active,
    xcodeTestDevices: unavailable || activity.xcode.active || activity.swift.active || activity.simulator.active,
    evidenceBuilds: unavailable || activity.xcode.active || activity.swift.active,
    evidenceSnapshots: unavailable || activity.xcode.active || activity.swift.active,
    rustStaleDeps: unavailable || activity.rust.active,
    rustTargets: unavailable || activity.rust.active,
    swiftBuilds: unavailable || activity.swift.active || activity.xcode.active,
    gradleBuilds: unavailable || activity.gradle.active,
    webBuilds: unavailable || activity.web.active,
    frontendCaches: unavailable || activity.web.active || activity.tests.active,
  };
}

export function cleanupGateForAction(kind) {
  return {
    'derivedData.remove': 'derivedData',
    'coreSimulatorCache.remove': 'coreSimulatorCaches',
    'xcodeTestDevice.remove': 'xcodeTestDevices',
    'evidenceTask.remove': 'evidenceBuilds',
    'evidenceSnapshot.remove': 'evidenceSnapshots',
    'rustStaleDeps.prune': 'rustStaleDeps',
    'rustTarget.remove': 'rustTargets',
    'swiftBuild.remove': 'swiftBuilds',
    'gradleBuild.remove': 'gradleBuilds',
    'webBuild.remove': 'webBuilds',
    'frontendCache.remove': 'frontendCaches',
  }[kind] || null;
}
