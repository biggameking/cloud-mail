#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';

import { inspectHeavyLaneAdmission } from './devrules-lib/execution-heavy-admission.mjs';
import { evaluateExecutionResourceCapacity } from './devrules-lib/execution-resource-capacity.mjs';
import { emptyExecutionLaneRegistry } from './devrules-lib/execution-lane-registry.mjs';

const GIB = 1024 ** 3;
const processSlots = { supported: true, available: true, startAllowed: true, reason: 'capacity-available' };

const healthy = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 1,
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 12 * GIB,
    samples: [50],
    pressure: false,
    samplingMode: 'healthy-fast-path',
  },
  processSlots,
});
assert.equal(healthy.startAllowed, true);
assert.equal(healthy.requestedUnits, 1);
assert.equal(healthy.capacityFits, true);
assert.equal(healthy.targetCapacity, 6);
assert.equal(healthy.capacity, 6);
assert.equal(healthy.softUpperCapacity, 12);
assert.equal(healthy.requestedUnits, 1);

const capacityReached = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 7,
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 4 * GIB,
    pressure: false,
    samplingMode: 'full',
  },
  processSlots,
});
assert.equal(capacityReached.startAllowed, false);
assert.equal(capacityReached.reason, 'weighted-capacity-exhausted');
assert.deepEqual(capacityReached.limitingSignals, [
  'weighted-capacity-exhausted',
  'memory-headroom-below-requested-weight',
]);

const weightedCapacityReached = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 5,
  requestedUnits: 2,
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 6 * GIB,
    pressure: false,
    samplingMode: 'full',
  },
  processSlots,
});
assert.equal(weightedCapacityReached.startAllowed, false, 'admission must reserve the full request weight');
assert.equal(weightedCapacityReached.reason, 'weighted-capacity-exhausted');
assert.equal(weightedCapacityReached.requestedUnits, 2);

const measuredHeadroom = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 5,
  requestedUnits: 2,
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 10 * GIB,
    pressure: false,
    samplingMode: 'full',
  },
  processSlots,
});
assert.equal(measuredHeadroom.memoryHeadroomUnits, 2);
assert.equal(measuredHeadroom.memoryHeadroomSufficient, true);
assert.equal(measuredHeadroom.capacity, 6);
assert.equal(measuredHeadroom.startAllowed, false, 'measured headroom is advisory and must not silently expand the device capacity budget');

const swapOnlyObservation = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 3,
  memory: {
    totalBytes: 24 * GIB,
    // macOS raw unused pages can be small while memory_pressure reports
    // reclaimable/compressed headroom that is available to a new process.
    freeBytes: 0.3 * GIB,
    availableBytes: 12 * GIB,
    availablePercent: 50,
    rawFreeBytes: 0.3 * GIB,
    samples: [50],
    pressure: false,
    swap: { usedPercent: 91, saturationConfirmed: true },
  },
  processSlots,
});
assert.equal(swapOnlyObservation.pressure, false, 'swap history must not become current memory pressure');
assert.equal(swapOnlyObservation.capacity, 6);
assert.equal(swapOnlyObservation.startAllowed, true, 'healthy effective headroom must admit another weighted build');

const learnedHealthy = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 6,
  learnedCapacity: 9,
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 12 * GIB,
    samples: [50],
    pressure: false,
    samplingMode: 'healthy-fast-path',
  },
  processSlots,
});
assert.equal(learnedHealthy.targetCapacity, 6, 'the hardware baseline remains observable');
assert.equal(learnedHealthy.capacity, 9, 'device-local evidence may raise healthy admission above the cold-start baseline');
assert.equal(learnedHealthy.learnedCapacity, 9);

const elastic = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 1,
  memory: {
    totalBytes: 12 * GIB,
    freeBytes: 11.4 * GIB,
    samples: [95],
    pressure: false,
    samplingMode: 'healthy-fast-path',
  },
  processSlots,
});
assert.equal(elastic.targetCapacity, 2);
assert.equal(elastic.softUpperCapacity, 4);
assert.equal(elastic.capacity, 2, 'device capacity follows the physical-memory budget until the bounded adaptive profile learns a higher capacity');
assert.equal(elastic.startAllowed, true);

const hardTarget = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 1,
  elasticPercent: 0,
  memory: elastic.memory,
  processSlots,
});
assert.equal(hardTarget.softUpperCapacity, hardTarget.targetCapacity, 'zero elasticity must not add a soft slot');

const pressured = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 1,
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 2 * GIB,
    samples: [10],
    pressure: true,
    samplingMode: 'full',
  },
  processSlots,
});
assert.equal(pressured.startAllowed, false);
assert.equal(pressured.reason, 'memory-pressure-confirmed');

const processBlocked = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 0,
  memory: { totalBytes: 24 * GIB, freeBytes: 12 * GIB, samples: [50], pressure: false },
  processSlots: { supported: true, available: true, startAllowed: false, reason: 'user-process-slot-reserve-reached' },
});
assert.equal(processBlocked.startAllowed, false);
assert.equal(processBlocked.reason, 'user-process-slot-reserve-reached');

const unsupportedProcessSlots = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 0,
  memory: { totalBytes: 24 * GIB, freeBytes: 12 * GIB, samples: [50], pressure: false },
  processSlots: { supported: false, available: true, startAllowed: true },
});
assert.equal(unsupportedProcessSlots.startAllowed, true);

const healthyMinimumFloor = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 0,
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 9.84 * GIB,
    samples: [41],
    pressure: false,
    samplingMode: 'healthy-fast-path',
  },
  processSlots,
});
assert.equal(healthyMinimumFloor.capacity, 6);
assert.equal(healthyMinimumFloor.healthyBaselineCapacity, 2);
assert.equal(healthyMinimumFloor.startAllowed, true, 'a healthy 24 GiB host must admit the second baseline resource unit without demanding another full 6 GiB increment');

const weightedCapacity = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 5,
  requestedUnits: 1.8,
  memory: { totalBytes: 24 * GIB, availableBytes: 12 * GIB, samples: [50], pressure: false },
  processSlots,
});
assert.equal(weightedCapacity.capacityFits, false, 'fractional demand must not fit by truncating to an integer');
assert.equal(weightedCapacity.startAllowed, false);
assert.equal(weightedCapacity.reason, 'weighted-capacity-exhausted');
assert.equal(weightedCapacity.memoryHeadroomUnits, 2.67);

const lowWeightedHeadroom = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  requestedUnits: 1.8,
  memory: { totalBytes: 16 * GIB, availableBytes: 5.28 * GIB, samples: [33], pressure: false },
  processSlots,
});
assert.equal(lowWeightedHeadroom.memoryHeadroomSufficient, false, 'current effective memory is below the requested fractional weight (advisory)');
assert.equal(lowWeightedHeadroom.startAllowed, true, 'absolute headroom is advisory; the pressure breaker and the capacity budget govern admission');
assert.equal(lowWeightedHeadroom.reason, 'resource-capacity-available');

const pressuredMinimumFloor = evaluateExecutionResourceCapacity({
  lane: 'ios-heavy',
  activeCount: 0,
  memory: {
    totalBytes: 24 * GIB,
    freeBytes: 2.4 * GIB,
    samples: [10],
    pressure: true,
    samplingMode: 'full',
  },
  processSlots,
});
assert.equal(pressuredMinimumFloor.minimumFloorApplied, true);
assert.equal(pressuredMinimumFloor.startAllowed, false, 'minimum capacity must never override confirmed memory pressure');

const admissionArgs = {
  heavyLaneAdmissionModel: 'physical-phase-pilot',
  command: 'heavy-run', resourceWeight: 2,
  executionLaneFile: '/fixture/execution-lanes.json', executionLane: 'ios-heavy',
  processSlotReserve: 128, processSlotWarnPercent: 15,
  readyReservationMinutes: 10,
  heavyLaneMemoryPerUnitBytes: 3 * GIB, heavyLaneMemoryReserveBytes: 4 * GIB,
  heavyLaneElasticPercent: 100, heavyLaneMinimumCapacity: 1,
  heavyLaneHealthyBaselineCapacity: 2,
  memoryPressureFreeWarnPercent: 15,
};
const admissionDependencies = {
  readLaneRegistry: async () => ({ available: true, registry: emptyExecutionLaneRegistry(), error: '' }),
  inspectProcessSlots: async () => processSlots,
  collectMemory: async () => ({
    totalBytes: 24 * GIB, freeBytes: 12 * GIB, samples: [50], pressure: false,
    samplingMode: 'healthy-fast-path',
  }),
  inspectWindowsResources: async () => ({
    available: true, startAllowed: true, pressure: false, reason: 'resource-capacity-available', limitingSignals: [],
    memory: { totalBytes: 24 * GIB, availableBytes: 12 * GIB, availablePercent: 50 },
    samples: { mode: 'healthy-fast-path' }, volumes: [], pathVolumes: [],
  }),
};
const observedBuild = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  inspectBuild: async () => ({
    available: true, error: '',
    xcode: { processes: [{ pid: 12, ppid: 1, pgid: 12, name: 'xcodebuild' }] },
  }),
});
assert.equal(observedBuild.observedHeavyCount, 1.8);
assert.equal(observedBuild.foreignHeavyCount, 1.8);
assert.equal(observedBuild.activeCount, 1, 'an unregistered build is one observed heavy phase; legacy weight is diagnostic only');

const currentHeavyRunAdmission = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  inspectBuild: async () => ({ available: true, error: '', processes: [] }),
});
assert.deepEqual(
  currentHeavyRunAdmission.liveWaiterIdentities.find((entry) => entry.pid === process.pid),
  { pid: process.pid, pgid: 0, name: path.basename(process.execPath) },
  'the heavy-run controller must remain visible to waiter liveness without being charged as heavy capacity',
);
assert.equal(currentHeavyRunAdmission.liveWaiterInventoryAvailable, true);

const defaultCaptureAdmission = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  collectMemory: async ({ runCapture }) => {
    assert.equal(typeof runCapture, 'function', 'direct admission callers must receive a real capture adapter');
    return {
      totalBytes: 24 * GIB, freeBytes: 12 * GIB, samples: [50], pressure: false,
      samplingMode: 'healthy-fast-path',
    };
  },
  inspectBuild: async () => ({ available: true, error: '', processes: [] }),
});
assert.equal(defaultCaptureAdmission.startAllowed, true);

const localWaiterAdmission = await inspectHeavyLaneAdmission({ heavyLaneAdmissionModel: 'physical-phase-pilot',
  ...admissionArgs,
  waiterPid: 7001,
  waiterProcessGroupId: 0,
  waiterExecutable: '/opt/node/bin/node',
}, {
  ...admissionDependencies,
  inspectBuild: async () => ({ available: true, error: '', processes: [] }),
});
assert.equal(localWaiterAdmission.liveWaiterIdentities.some((process) => (
  process.pid === 7001 && process.name === 'node'
)), true, 'a local heavy-run waiter must remain visible even though the inventory excludes its caller');

const immediateLearnedAdmission = await inspectHeavyLaneAdmission({ heavyLaneAdmissionModel: 'physical-phase-pilot',
  ...admissionArgs,
  executionResourceProfileFile: '/fixture/execution-resource-profile.json',
}, {
  ...admissionDependencies,
  readResourceProfile: async () => ({
    available: true, error: '', lane: { learnedCapacity: 6 },
  }),
  observeResourceCapacity: async () => ({
    sampled: true,
    adjustment: { direction: 'up', from: 6, to: 7, reason: 'sustained-saturated-headroom' },
    lane: { learnedCapacity: 7, healthySaturationSamples: 0, pressureSamples: 0 },
  }),
  inspectBuild: async () => ({
    available: true, error: '',
    xcode: { processes: [
      { pid: 51, ppid: 1, pgid: 51, name: 'xcodebuild' },
      { pid: 52, ppid: 1, pgid: 52, name: 'xcodebuild' },
      { pid: 53, ppid: 1, pgid: 53, name: 'xcodebuild' },
    ] },
  }),
});
assert.equal(immediateLearnedAdmission.physicalProfile.safeConcurrency, 7);
assert.equal(immediateLearnedAdmission.capacity, 10, 'seven learned phases allow a controlled three-phase burst envelope');
assert.equal(immediateLearnedAdmission.startAllowed, true, 'static launch weight cannot become a running capacity limit');

const weightedAdmissionBlocked = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  collectMemory: async () => ({
    totalBytes: 24 * GIB, freeBytes: 6 * GIB, samples: [25], pressure: false,
    samplingMode: 'full',
  }),
  inspectBuild: async () => ({
    available: true, error: '',
    xcode: { processes: [
      { pid: 61, ppid: 1, pgid: 61, name: 'xcodebuild' },
      { pid: 62, ppid: 1, pgid: 62, name: 'xcodebuild' },
      { pid: 63, ppid: 1, pgid: 63, name: 'xcodebuild' },
    ] },
  }),
});
assert.equal(weightedAdmissionBlocked.activeCount, 3);
assert.equal(weightedAdmissionBlocked.requestedUnits, 1);
assert.equal(weightedAdmissionBlocked.startAllowed, false, 'the cold-start exploration envelope remains bounded');
assert.equal(weightedAdmissionBlocked.reason, 'soft-concurrency-wait');

const profileWriteDegraded = await inspectHeavyLaneAdmission({ heavyLaneAdmissionModel: 'physical-phase-pilot',
  ...admissionArgs,
  executionResourceProfileFile: '/fixture/locked-profile.json',
}, {
  ...admissionDependencies,
  readResourceProfile: async () => ({ available: false, error: '', lane: { learnedCapacity: 6 } }),
  observeResourceCapacity: async () => { throw new Error('fixture profile lock unavailable'); },
  inspectBuild: async () => ({ available: true, error: '', processes: [] }),
});
assert.equal(profileWriteDegraded.startAllowed, true, 'adaptive profile I/O failure must not block safe baseline admission');
assert.equal(profileWriteDegraded.capacity, 9);
assert.equal(profileWriteDegraded.physicalProfile.learningDegraded, true);

const observedAndroid = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  inspectBuild: async () => ({
    available: true, error: '',
    processes: [
      { pid: 21, ppid: 1, rootPid: 21, name: 'qemu-system-x86_64.exe', lanes: ['android', 'emulator'], avdName: 'sample-app' },
      { pid: 22, ppid: 21, rootPid: 21, name: 'emulator.exe', lanes: ['android', 'emulator'], avdName: 'sample-app' },
      { pid: 23, ppid: 1, rootPid: 23, name: 'java.exe', lanes: ['gradle'] },
    ],
  }),
});
assert.equal(observedAndroid.observedHeavyCount, 2.2, 'one steady AVD plus one active Gradle build must consume fractional units');
assert.equal(observedAndroid.heavyProcessInventory.units.length, 2);

const simulatorTransition = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  inspectBuild: async () => ({
    available: true, error: '',
    processes: [
      { pid: 41, ppid: 1, rootPid: 41, name: 'CoreSimulatorService', lanes: ['simulator'] },
      { pid: 42, ppid: 41, rootPid: 41, name: 'Simulator', lanes: ['simulator'] },
    ],
  }),
});
assert.equal(simulatorTransition.observedHeavyCount, 0.3, 'after a build exits, the shared steady Simulator runtime retains only a fractional resident unit');

const unknownController = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  inspectBuild: async () => ({
    available: true, error: '',
    processes: [{
      pid: 31, ppid: 1, rootPid: 31, name: 'custom-driver.exe', lanes: ['android', 'controller'],
      unknownController: true, occupancyEvidence: true,
    }],
  }),
});
assert.equal(unknownController.startAllowed, true);
assert.equal(unknownController.reason, 'degraded-serial-progress');

const knownDeviceController = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  inspectBuild: async () => ({
    available: true, error: '',
    processes: [{
      pid: 32, ppid: 1, rootPid: 32, name: 'devicectl',
      lanes: ['controller'], serial: '629F9421-3AEE-4F26-8043-735D44DF3395',
      controllerKind: 'devicectl', occupancyEvidence: true,
    }],
  }),
});
assert.equal(knownDeviceController.startAllowed, true, 'known Apple device control must not be treated as an unknown-owner blocker');
assert.equal(knownDeviceController.heavyProcessInventory.safety.safeToStartAnother, true);

let windowsAdmissionProbe = null;
const diskBlocked = await inspectHeavyLaneAdmission({ heavyLaneAdmissionModel: 'physical-phase-pilot', ...admissionArgs, platform: 'win32', executionProjectRoot: 'I:\\Projects\\App' }, {
  ...admissionDependencies,
  inspectBuild: async () => ({ available: true, error: '', processes: [] }),
  inspectWindowsResources: async (options) => {
    windowsAdmissionProbe = options;
    return {
    available: true, startAllowed: false, pressure: true, reason: 'sustained-windows-resource-pressure',
    limitingSignals: ['sustained-windows-resource-pressure', 'volume-active-time:I:'],
    memory: { totalBytes: 24 * GIB, availableBytes: 12 * GIB, availablePercent: 50 },
    samples: { mode: 'sustained' }, volumes: [{ volume: 'I:', activeTimePercent: 98 }],
    pathVolumes: options.paths.map((resourcePath) => ({ path: resourcePath, volume: resourcePath.slice(0, 2) })),
    };
  },
});
assert.equal(windowsAdmissionProbe.sampleCount, 1, 'admission uses one current Windows safety snapshot');
assert.equal(windowsAdmissionProbe.sampleIntervalMs, 0, 'sustained Windows sampling remains owned by maintenance');
assert.equal(diskBlocked.startAllowed, true, 'high disk utilization alone is a soft signal, not a proven critical stall');

const unavailableInventory = await inspectHeavyLaneAdmission(admissionArgs, {
  ...admissionDependencies,
  inspectBuild: async () => ({ available: false, error: 'fixture denied', xcode: { processes: [] } }),
});
assert.equal(unavailableInventory.startAllowed, true);
assert.equal(unavailableInventory.available, true);
assert.equal(unavailableInventory.reason, 'degraded-serial-progress');
assert.equal(unavailableInventory.liveWaiterInventoryAvailable, false);
assert.deepEqual(unavailableInventory.liveWaiterIdentities, []);

process.stdout.write('execution resource capacity selftest: PASS\n');
