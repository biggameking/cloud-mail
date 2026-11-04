import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

import {
  countMobileHeavyProcessUnits,
  defaultRunCapture,
  inspectBuildActivity,
  inspectBuildProcessInventory,
} from './active-build-processes.mjs';
import { executionLaneOccupancySnapshot, executionLaneAdmissionFence, executionLanePhaseObservations, reconcileExecutionLanePhases } from './execution-lane-queue.mjs';
import { readExecutionLaneRegistry } from './execution-lane-storage.mjs';
import { evaluateExecutionResourceCapacity, evaluatePhysicalExecutionCapacity } from './execution-resource-capacity.mjs';
import { inspectProcessSlotCapacity } from './process-slot-capacity.mjs';
import { collectMemoryPressure } from './simulator-runtime.mjs';
import { inspectWindowsResourcePressure } from './windows-resource-pressure.mjs';
import { observeExecutionResourceCapacity, readExecutionResourceProfile } from './execution-resource-profile.mjs';

function windowsResourcePaths(args, env = process.env) {
  const androidUserHome = String(env.ANDROID_USER_HOME || '').trim();
  return [...new Set([
    args.executionProjectRoot,
    args.artifactProjectRoot,
    env.GRADLE_USER_HOME,
    env.ANDROID_SDK_ROOT,
    env.ANDROID_HOME,
    env.ANDROID_AVD_HOME,
    androidUserHome ? path.win32.join(androidUserHome, 'avd') : '',
    os.tmpdir(),
  ].map((value) => String(value || '').trim()).filter(Boolean))];
}

export async function inspectHeavyLaneAdmission(args, {
  runCapture = defaultRunCapture,
  readLaneRegistry = readExecutionLaneRegistry,
  inspectProcessSlots = inspectProcessSlotCapacity,
  collectMemory = collectMemoryPressure,
  inspectBuild = inspectBuildActivity,
  inspectWindowsResources = inspectWindowsResourcePressure,
  readResourceProfile = readExecutionResourceProfile,
  observeResourceCapacity = observeExecutionResourceCapacity,
} = {}) {
  const loaded = await readLaneRegistry({ filePath: args.executionLaneFile });
  if (!loaded.available) {
    return {
      lane: args.executionLane,
      available: false,
      startAllowed: false,
      capacity: args.heavyLaneMinimumCapacity,
      targetCapacity: args.heavyLaneMinimumCapacity,
      softUpperCapacity: args.heavyLaneMinimumCapacity,
      reason: `execution-lane-registry-unavailable: ${loaded.error}`,
      limitingSignals: ['execution-lane-registry-unavailable'],
    };
  }
  let now = new Date();
  const platform = args.platform || process.platform;
  const collectWindowsResource = () => inspectWindowsResources({
    platform,
    paths: windowsResourcePaths(args),
    sampleCount: 1,
    sampleIntervalMs: 0,
    runCapture,
  });
  const collect = async () => {
    const preservePids = [
      ...loaded.registry.entries.map((entry) => Number(entry.processIdentity?.pid || 0)),
      Number(args.waiterPid || process.pid),
    ];
    const inventory = inspectBuild === inspectBuildActivity && inspectProcessSlots === inspectProcessSlotCapacity
      ? await inspectBuildProcessInventory({ platform, runCapture, candidateFamiliesOnly: true, preservePids }) : undefined;
    return Promise.all([
    inspectProcessSlots({
      inventory, platform, runCapture,
      processSlotReserve: args.processSlotReserve,
      processSlotWarnPercent: args.processSlotWarnPercent,
    }),
    // Admission is a one-sample circuit breaker; the pressure workflow owns
    // sustained sampling and any later maintenance action.
    platform === 'win32' ? null : collectMemory({
      warningPercent: args.memoryPressureFreeWarnPercent,
      sampleCount: 1,
      sampleIntervalMs: 0,
      runCapture,
    }),
    inspectBuild({
      inventory, platform, runCapture,
      nowMs: now.getTime(),
      activityCpuPercentThreshold: args.heavyLaneActivityCpuPercentThreshold,
      processStartupGraceSeconds: args.heavyLaneProcessStartupGraceSeconds,
    }),
    platform === 'win32'
      ? (args.heavyLaneAdmissionModel === 'physical-phase-pilot'
        && inspectWindowsResources === inspectWindowsResourcePressure
        && args.executionLaneFile
        ? shareHeavyObservation(
          `${args.executionLaneFile}.windows-resource-observation.json`,
          async () => [await collectWindowsResource()],
          { maxAgeMs: 10_000, sampleCount: 1 },
        ).then((observation) => observation.samples[0])
        : collectWindowsResource())
      : null,
  ]);
  };
  const shared = args.heavyLaneAdmissionModel === 'physical-phase-pilot' && inspectBuild === inspectBuildActivity && collectMemory === collectMemoryPressure && args.executionLaneFile
    ? await shareHeavyObservation(`${args.executionLaneFile}.observation.json`, collect, { maxAgeMs: platform === 'win32' ? 1_500 : 750 })
    : { observedAt: now.toISOString(), samples: await collect() };
  const [processSlots, nativeMemory, buildActivity, windowsResources] = shared.samples;
  const observationTimestamp = shared.observedAt;
  now = new Date();
  const windowsMemoryPressure = windowsResources
    && (windowsResources.memory?.availablePercent <= args.memoryPressureFreeWarnPercent
      || windowsResources.memory?.commitPercent >= 90);
  const windowsNativeFreePercent = os.totalmem() > 0 ? os.freemem() / os.totalmem() * 100 : null;
  const memory = windowsResources && windowsResources.memory?.availableBytes === undefined ? { totalBytes: os.totalmem(), freeBytes: os.freemem(), samples: [windowsNativeFreePercent], pressure: windowsNativeFreePercent <= (args.memoryPressureFreeWarnPercent || 15), samplingMode: 'windows-native-independent' } : windowsResources ? {
    totalBytes: windowsResources.memory?.totalBytes,
    freeBytes: windowsResources.memory?.availableBytes,
    hostFreePercent: windowsResources.memory?.availablePercent,
    samples: Number.isFinite(windowsResources.memory?.availablePercent)
      ? [windowsResources.memory.availablePercent]
      : [],
    pressure: windowsMemoryPressure === true,
    criticalPressure: process.platform === 'win32'
      && Number.isFinite(windowsNativeFreePercent)
      && windowsNativeFreePercent <= 3,
    samplingMode: windowsResources.samples?.mode || 'windows-resource-pressure',
  } : nativeMemory;
  const mobileInventory = countMobileHeavyProcessUnits(buildActivity);
  const observedHeavyCount = mobileInventory.available ? mobileInventory.count : 0;
  const processInventoryAvailable = buildActivity.available !== false;
  const sampledProcessIdentities = processInventoryAvailable && Array.isArray(buildActivity.processes)
    ? buildActivity.processes.map((process) => ({
      pid: process.pid,
      pgid: process.pgid,
      name: process.name,
    }))
    : [];
  // `classifyBuildProcesses` intentionally removes its caller from the
  // capacity inventory so a heavy-run controller is not charged as a second
  // build. That same omission cannot be used to prove that the controller's
  // local waiter exited: a queued heavy-run is its own live waiter between
  // admission polls. Keep the two streams separate and add the exact waiter
  // back only to complete liveness evidence. Tests and non-wrapper callers may
  // pass that identity explicitly; the heavy-run process remains the default.
  const liveProcessIdentities = [...sampledProcessIdentities];
  const waiterPid = Number(args.waiterPid || process.pid);
  const waiterExecutable = String(args.waiterExecutable || process.execPath).trim();
  if (processInventoryAvailable
    && args.command === 'heavy-run'
    && waiterPid > 1
    && waiterExecutable
    && !liveProcessIdentities.some((entry) => Number(entry.pid || 0) === waiterPid)) {
    liveProcessIdentities.push({
      pid: waiterPid,
      pgid: Number(args.waiterProcessGroupId || 0),
      name: path.basename(waiterExecutable),
    });
  }
  const requestedUnits = args.resourceWeight || 1;
  const queuedDemand = loaded.registry.entries.some((entry) => (
    entry.lane === args.executionLane && entry.state === 'queued'
  ));
  if (args.heavyLaneAdmissionModel !== 'physical-phase-pilot') {
    return inspectCompatibilityAdmission({ args, loaded, now, platform, memory, processSlots, buildActivity, windowsResources, mobileInventory, observedHeavyCount, liveProcessIdentities, processInventoryAvailable, queuedDemand, requestedUnits, readResourceProfile, observeResourceCapacity });
  }
  const phaseObservations = executionLanePhaseObservations(loaded.registry, args.executionLane, buildActivity, observationTimestamp);
  const phaseRegistry = reconcileExecutionLanePhases(loaded.registry, args.executionLane, phaseObservations, now.toISOString());
  const occupancy = executionLaneOccupancySnapshot(
    phaseRegistry,
    args.executionLane,
    now.toISOString(),
    args.readyReservationMinutes * 60_000,
    { observedHeavyCount, processInventoryAvailable: buildActivity.available },
  );
  const activeEntries = phaseRegistry.entries.filter(e => e.lane === args.executionLane && ['active', 'ready'].includes(e.state));
  const occupiedPhases = activeEntries.filter(e => e.state === 'ready' || (!['idle', 'released'].includes(e.resourcePhase?.state) && !(e.resourcePhase?.state === 'unknown' && !e.processIdentity))).length;
  const ownedPids = new Set(activeEntries.flatMap(e => e.processIdentity ? [e.processIdentity.pid] : []));
  const ownedGroups = new Set(activeEntries.map(e => e.processIdentity?.processGroupId).filter(n => n > 1));
  const foreignPhases = mobileInventory.units.filter(u => u.activity === 'active' && !(u.pids || []).some(pid => ownedPids.has(pid)) && !ownedGroups.has(Number(u.processGroupId || u.pgid || 0))).length;
  const measuredActivePhases = occupiedPhases + foreignPhases;
  const physicalBounds = { lane: `${args.executionLane}:physical`, platform, baselineCapacity: 1, upperCapacity: Math.max(4, os.availableParallelism() * 2) };
  const physicalProfile = args.executionResourceProfileFile ? await readResourceProfile(args.executionResourceProfileFile, physicalBounds) : { lane: { learnedCapacity: 1 }, available: false };
  const physicalInput = { activePhases: measuredActivePhases, safeConcurrency: physicalProfile.lane.learnedCapacity, memory, processSlots, telemetryAvailable: processInventoryAvailable && mobileInventory.safety.unknownActivityCount === 0 && (!windowsResources || windowsResources.available === true), criticalIo: windowsResources?.criticalIo === true, criticalThermal: windowsResources?.criticalThermal === true };
  let physical = evaluatePhysicalExecutionCapacity(physicalInput);
  let physicalLearning = null;
  let learningDegraded = false;
  if (args.executionResourceProfileFile) {
    try {
      physicalLearning = await observeResourceCapacity({ filePath: args.executionResourceProfileFile, ...physicalBounds, occupiedUnits: measuredActivePhases, requestedUnits: 1, demandObserved: queuedDemand || args.command === 'heavy-run', memoryFreePercent: physical.memory.freePercent, warningPercent: 15, pressure: physical.hardBlocked, resourceSignalsHealthy: physical.available && processInventoryAvailable && !physical.softWarning, now, sampleIntervalMinutes: 1 / 12, healthySamplesToIncrease: 2, pressureSamplesToDecrease: 1, increaseCooldownMinutes: 1 / 6, decreaseCooldownMinutes: 1 / 12, headroomMarginPercent: 5 });
      physical = evaluatePhysicalExecutionCapacity({ ...physicalInput, safeConcurrency: physicalLearning.lane.learnedCapacity });
    } catch { learningDegraded = true; }
  }
  return {
    ...occupancy,
    ...physical,
    qualification: { status: 'pilot-only', defaultEnabled: false, reason: 'a passing live A/B remains required for each device before opt-in' },
    recheckMs: platform === 'win32' ? 1500 : 750,
    lane: args.executionLane,
    measuredActivePhases,
    physicalProfile: { learningDegraded, safeConcurrency: physical.safeConcurrency, learned: Boolean(physicalProfile.available), observation: physicalLearning ? { sampled: physicalLearning.sampled, adjustment: physicalLearning.adjustment } : null },
    legacyWeightDiagnostic: { occupied: occupancy.effectiveOccupiedCount, requested: requestedUnits, authority: false },
    phaseObservations,
    observedAt: observationTimestamp,
    admissionFence: executionLaneAdmissionFence(loaded.registry, args.executionLane),
    heavyProcessInventory: {
      available: mobileInventory.available,
      error: mobileInventory.error,
      units: mobileInventory.units,
      residualProcesses: mobileInventory.residualProcesses,
      safety: mobileInventory.safety,
    },
    // Queue reconciliation needs only exact process identity, never argv or
    // environment data, to park a local waiter whose host process disappeared.
    liveWaiterIdentities: liveProcessIdentities,
    liveWaiterInventoryAvailable: processInventoryAvailable,
    memoryObservation: memory,
    processSlotObservation: processSlots,
    windowsResourceObservation: windowsResources,

  };
}

// One short-lived observation per existing device registry. Competing waiters
// share it under one lock; no resident daemon, model polling or per-project sampler.
export async function shareHeavyObservation(filePath, collect, { maxAgeMs = 750, sampleCount = 4, nowMs = () => Date.now() } = {}) {
  const read = async () => {
    try {
      const stat = await fs.lstat(filePath);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) return null;
      const value = JSON.parse(await fs.readFile(filePath, 'utf8'));
      const age = nowMs() - Date.parse(value.observedAt);
      return value.schemaVersion === 1 && age >= 0 && age < maxAgeMs && Array.isArray(value.samples) && value.samples.length === sampleCount ? value : null;
    } catch { return null; }
  };
  const cached = await read();
  if (cached) return cached;
  try {
    return await withFileLock(`${filePath}.lock`, async () => {
      const fresh = await read();
      if (fresh) return fresh;
      const samples = await collect();
      const value = { schemaVersion: 1, observedAt: new Date(nowMs()).toISOString(), samples };
      await atomicWriteFile(filePath, `${JSON.stringify(value)}\n`, { mode: 0o600 });
      return value;
    }, { waitMs: 5_000, retryDelayMs: 25 });
  } catch {
    // A cache failure degrades sharing, never safety evidence or task liveness.
    return { schemaVersion: 1, observedAt: new Date(nowMs()).toISOString(), samples: await collect(), sharingDegraded: true };
  }
}

async function inspectCompatibilityAdmission({ args, loaded, now, platform, memory, processSlots, buildActivity, windowsResources, mobileInventory, observedHeavyCount, liveProcessIdentities, processInventoryAvailable, queuedDemand, requestedUnits, readResourceProfile, observeResourceCapacity }) {
  const occupancy = executionLaneOccupancySnapshot(
    { ...loaded.registry, entries: loaded.registry.entries.map(e => { const copy = { ...e }; delete copy.resourcePhase; delete copy.resourceModel; return copy; }) },
    args.executionLane,
    now.toISOString(),
    args.readyReservationMinutes * 60_000,
    { observedHeavyCount, processInventoryAvailable: buildActivity.available },
  );
  const baselineEvaluation = evaluateExecutionResourceCapacity({
    lane: args.executionLane,
    activeCount: occupancy.effectiveOccupiedCount,
    requestedUnits,
    memory,
    processSlots,
    memoryPerUnitBytes: args.heavyLaneMemoryPerUnitBytes,
    memoryReserveBytes: args.heavyLaneMemoryReserveBytes,
    elasticPercent: args.heavyLaneElasticPercent,
    minimumCapacity: args.heavyLaneMinimumCapacity,
    healthyBaselineCapacity: args.heavyLaneHealthyBaselineCapacity,
    memoryPressureFreeWarnPercent: args.memoryPressureFreeWarnPercent,
  });
  const profileBounds = {
    lane: args.executionLane,
    platform,
    baselineCapacity: baselineEvaluation.targetCapacity,
    upperCapacity: baselineEvaluation.softUpperCapacity,
  };
  const resourceProfile = args.executionResourceProfileFile
    ? await readResourceProfile(args.executionResourceProfileFile, profileBounds)
    : { available: false, lane: { learnedCapacity: baselineEvaluation.targetCapacity }, error: '' };
  const evaluated = evaluateExecutionResourceCapacity({
    lane: args.executionLane,
    activeCount: occupancy.effectiveOccupiedCount,
    requestedUnits,
    memory,
    processSlots,
    memoryPerUnitBytes: args.heavyLaneMemoryPerUnitBytes,
    memoryReserveBytes: args.heavyLaneMemoryReserveBytes,
    elasticPercent: args.heavyLaneElasticPercent,
    minimumCapacity: args.heavyLaneMinimumCapacity,
    healthyBaselineCapacity: args.heavyLaneHealthyBaselineCapacity,
    learnedCapacity: resourceProfile.lane.learnedCapacity,
    memoryPressureFreeWarnPercent: args.memoryPressureFreeWarnPercent,
  });
  const windowsBlocked = windowsResources && windowsResources.startAllowed !== true;
  const inventoryBlocked = !mobileInventory.available || !mobileInventory.safety.safeToStartAnother;
  const inventoryReason = !mobileInventory.available
    ? 'heavy-process-inventory-unavailable'
    : mobileInventory.safety.blockedByUnknownController
      ? 'unknown-mobile-controller'
      : 'heavy-process-activity-unresolved';
  const admissionReason = windowsBlocked ? windowsResources.reason : inventoryReason;
  let adaptiveObservation = null;
  let adaptiveObservationError = '';
  if (args.executionResourceProfileFile) {
    try {
      adaptiveObservation = await observeResourceCapacity({
        filePath: args.executionResourceProfileFile,
        ...profileBounds,
        occupiedUnits: occupancy.effectiveOccupiedCount,
        requestedUnits: args.resourceWeight,
        demandObserved: ['heavy-run', 'lane-claim'].includes(args.command) || queuedDemand,
        memoryFreePercent: evaluated.memory.freePercent,
        warningPercent: args.memoryPressureFreeWarnPercent,
        pressure: evaluated.pressure || windowsBlocked,
        resourceSignalsHealthy: evaluated.available && !inventoryBlocked && !windowsBlocked,
        now,
        sampleIntervalMinutes: args.heavyLaneAdaptiveSampleIntervalMinutes,
        healthySamplesToIncrease: args.heavyLaneAdaptiveHealthySamplesToIncrease,
        pressureSamplesToDecrease: args.heavyLaneAdaptivePressureSamplesToDecrease,
        increaseCooldownMinutes: args.heavyLaneAdaptiveIncreaseCooldownMinutes,
        decreaseCooldownMinutes: args.heavyLaneAdaptiveDecreaseCooldownMinutes,
        headroomMarginPercent: args.heavyLaneAdaptiveHeadroomMarginPercent,
      });
    } catch (error) {
      // Learning is advisory. A private-profile I/O or lock failure must not
      // become a new global queue blocker; live gates retain the safe baseline.
      adaptiveObservationError = error.message || String(error);
    }
  }
  const effectiveEvaluated = adaptiveObservation?.adjustment
    ? evaluateExecutionResourceCapacity({
      lane: args.executionLane,
      activeCount: occupancy.effectiveOccupiedCount,
      requestedUnits,
      memory,
      processSlots,
      memoryPerUnitBytes: args.heavyLaneMemoryPerUnitBytes,
      memoryReserveBytes: args.heavyLaneMemoryReserveBytes,
      elasticPercent: args.heavyLaneElasticPercent,
      minimumCapacity: args.heavyLaneMinimumCapacity,
      healthyBaselineCapacity: args.heavyLaneHealthyBaselineCapacity,
      learnedCapacity: adaptiveObservation.lane.learnedCapacity,
      memoryPressureFreeWarnPercent: args.memoryPressureFreeWarnPercent,
    })
    : evaluated;
  return {
    ...effectiveEvaluated,
    model: 'weighted-compatibility',
    recheckMs: 60000,
    ...(!inventoryBlocked && !windowsBlocked ? {} : {
      available: !inventoryBlocked && windowsResources?.available === true && effectiveEvaluated.available,
      startAllowed: false,
      reason: admissionReason,
      limitingSignals: [...new Set([
        ...effectiveEvaluated.limitingSignals,
        ...(inventoryBlocked ? [inventoryReason] : []),
        ...(windowsBlocked ? windowsResources.limitingSignals : []),
      ])],
    }),
    ...occupancy,
    heavyProcessInventory: {
      available: mobileInventory.available,
      error: mobileInventory.error,
      units: mobileInventory.units,
      residualProcesses: mobileInventory.residualProcesses,
      safety: mobileInventory.safety,
    },
    // Queue reconciliation needs only exact process identity, never argv or
    // environment data, to park a local waiter whose host process disappeared.
    liveWaiterIdentities: liveProcessIdentities,
    liveWaiterInventoryAvailable: processInventoryAvailable,
    memoryObservation: memory,
    processSlotObservation: processSlots,
    windowsResourceObservation: windowsResources,
    adaptiveProfile: {
      filePath: args.executionResourceProfileFile || '',
      available: resourceProfile.available,
      error: resourceProfile.error,
      observationError: adaptiveObservationError,
      baselineCapacity: baselineEvaluation.targetCapacity,
      upperCapacity: baselineEvaluation.softUpperCapacity,
      learnedCapacity: resourceProfile.lane.learnedCapacity,
      effectiveLearnedCapacity: adaptiveObservation?.lane.learnedCapacity ?? resourceProfile.lane.learnedCapacity,
      observation: adaptiveObservation ? {
        sampled: adaptiveObservation.sampled,
        adjustment: adaptiveObservation.adjustment,
        healthySaturationSamples: adaptiveObservation.lane.healthySaturationSamples,
        pressureSamples: adaptiveObservation.lane.pressureSamples,
      } : null,
    },
  };
}
