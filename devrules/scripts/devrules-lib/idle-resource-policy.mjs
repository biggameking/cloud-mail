import { DEFAULT_EXECUTION_RESOURCE_POLICY } from './execution-resource-capacity.mjs';

import { validateSamplingIntervalMs } from './sampling-interval.mjs';

export const DEFAULT_IDLE_RESOURCE_POLICY = Object.freeze({
  idleDays: 60,
  heavyLaneAdmissionModel: 'weighted-compatibility',
  softBootedSimulatorTarget: 3,
  processSlotReserve: 128,
  processSlotWarnPercent: 15,
  heavyLaneMemoryPerUnitBytes: DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMemoryPerUnitBytes,
  heavyLaneMemoryReserveBytes: DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMemoryReserveBytes,
  heavyLaneElasticPercent: DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneElasticPercent,
  heavyLaneMinimumCapacity: DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMinimumCapacity,
  heavyLaneHealthyBaselineCapacity: DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneHealthyBaselineCapacity,
  heavyLaneAdaptiveSampleIntervalMinutes: 10,
  heavyLaneAdaptiveHealthySamplesToIncrease: 6,
  heavyLaneAdaptivePressureSamplesToDecrease: 2,
  heavyLaneAdaptiveIncreaseCooldownMinutes: 360,
  heavyLaneAdaptiveDecreaseCooldownMinutes: 15,
  heavyLaneAdaptiveHeadroomMarginPercent: 15,
  heavyLaneActivityCpuPercentThreshold: 0.5,
  heavyLaneProcessStartupGraceSeconds: 180,
  heavyLaneReadyReservationMinutes: 3,
  executionLaneWatchdogIntervalMinutes: 1,
  executionLaneWatchdogLogRotateBytes: 20 * 1024 * 1024,
  memoryPressureFreeWarnPercent: 15,
  memoryPressureSampleCount: 5,
  memoryPressureSampleIntervalMs: 30_000,
  criticalSwapUsagePercent: 90,
  simulatorLeaseHeartbeatTtlMinutes: 60,
  simulatorLeaseOrphanGraceMinutes: 240,
  simulatorReuseGraceMinutes: 60,
  simulatorManualReservationMinutes: 60,
  simulatorAppIdleGraceMinutes: 60,
  cleanDerivedData: true,
  cleanRustTargets: true,
  cleanSwiftBuilds: true,
  cleanGradleBuilds: true,
  cleanCoreSimulatorCaches: true,
  cleanXcodeTestDevices: true,
  cleanEvidenceBuilds: true,
  cleanSupersededEvidenceSnapshots: true,
  evidenceGraceDays: 14,
  pruneRustStaleDeps: true,
  rustStalePruneDays: 60,
  cleanWebBuilds: true,
  cleanFrontendCaches: true,
  cleanManagedProcesses: true,
  cleanTaskArtifacts: true,
  cleanHostCompanionProcesses: true,
  quitSimulatorAppWhenIdle: true,
  managedProcessHeartbeatTtlMinutes: 60,
  managedProcessOrphanGraceMinutes: 120,
  taskArtifactHeartbeatTtlMinutes: 60,
  taskArtifactOrphanGraceMinutes: 240,
  taskArtifactReclaimGraceMinutes: 240,
  taskArtifactAuditFreePercentWarn: 15,
  hostCompanionOrphanGraceMinutes: 1440,
  hostCompanionDuplicateWarnAgeMinutes: 1440,
  hostCompanionDuplicateInstanceLimit: 6,
});

const BOOLEAN_KEYS = [
  'cleanDerivedData',
  'cleanRustTargets',
  'cleanSwiftBuilds',
  'cleanGradleBuilds',
  'cleanCoreSimulatorCaches',
  'cleanXcodeTestDevices',
  'cleanEvidenceBuilds',
  'cleanSupersededEvidenceSnapshots',
  'pruneRustStaleDeps',
  'cleanWebBuilds',
  'cleanFrontendCaches',
  'cleanManagedProcesses',
  'cleanTaskArtifacts',
  'cleanHostCompanionProcesses',
  'quitSimulatorAppWhenIdle',
];

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireNumber(policy, key, predicate, expectation) {
  const value = policy[key];
  if (!Number.isFinite(value) || !predicate(value)) {
    throw new Error(`idleResourceMaintenance.${key} must be ${expectation}`);
  }
}

export function resolveIdleResourcePolicy(config = {}, deviceOverride = null) {
  if (!plainObject(config)) throw new Error('devrules config must be a JSON object');
  const section = config.idleResourceMaintenance;
  if (section !== undefined && !plainObject(section)) {
    throw new Error('idleResourceMaintenance must be a JSON object');
  }
  if (deviceOverride !== null && deviceOverride !== undefined && !plainObject(deviceOverride)) {
    throw new Error('device-local idle-resource override must be a JSON object');
  }
  const source = section || {};
  const override = {};
  if (plainObject(deviceOverride)) {
    for (const key of Object.keys(DEFAULT_IDLE_RESOURCE_POLICY)) {
      if (Object.hasOwn(deviceOverride, key)) override[key] = deviceOverride[key];
    }
  }
  for (const key of BOOLEAN_KEYS) {
    if (Object.hasOwn(source, key) && typeof source[key] !== 'boolean') {
      throw new Error(`idleResourceMaintenance.${key} must be boolean`);
    }
  }

  const policy = { ...DEFAULT_IDLE_RESOURCE_POLICY, ...source, ...override };
  for (const key of BOOLEAN_KEYS) {
    if (typeof policy[key] !== 'boolean') throw new Error(`idleResourceMaintenance.${key} must be boolean`);
  }
  if (!Object.hasOwn(source, 'softBootedSimulatorTarget') && Number.isFinite(source.maxBootedSimulators)) {
    policy.softBootedSimulatorTarget = source.maxBootedSimulators;
  }
  if (!Object.hasOwn(source, 'memoryPressureFreeWarnPercent') && Number.isFinite(source.memoryFreeWarnPercent)) {
    policy.memoryPressureFreeWarnPercent = source.memoryFreeWarnPercent;
  }

  requireNumber(policy, 'idleDays', (value) => value >= 7, 'at least 7');
  requireNumber(policy, 'evidenceGraceDays', (value) => value >= 7, 'at least 7');
  requireNumber(policy, 'rustStalePruneDays', (value) => value >= 7, 'at least 7');
  requireNumber(policy, 'softBootedSimulatorTarget', (value) => value >= 0, 'zero or greater');
  requireNumber(policy, 'processSlotReserve', (value) => Number.isInteger(value) && value >= 1, 'an integer of at least 1');
  requireNumber(policy, 'processSlotWarnPercent', (value) => value >= 1 && value <= 50, 'between 1 and 50');
  requireNumber(policy, 'heavyLaneMemoryPerUnitBytes', (value) => value >= 1, 'a positive byte count');
  requireNumber(policy, 'heavyLaneMemoryReserveBytes', (value) => value >= 1, 'a positive byte count');
  requireNumber(policy, 'heavyLaneElasticPercent', (value) => value >= 0 && value <= 100, 'between 0 and 100');
  if (!['weighted-compatibility', 'physical-phase-pilot'].includes(policy.heavyLaneAdmissionModel)) throw new Error('heavyLaneAdmissionModel must be weighted-compatibility or physical-phase-pilot');
  requireNumber(policy, 'heavyLaneMinimumCapacity', (value) => Number.isInteger(value) && value >= 1, 'an integer of at least 1');
  requireNumber(policy, 'heavyLaneHealthyBaselineCapacity', (value) => Number.isInteger(value) && value >= 1 && value <= 8, 'an integer between 1 and 8');
  requireNumber(policy, 'heavyLaneAdaptiveSampleIntervalMinutes', (value) => Number.isInteger(value) && value >= 1, 'an integer of at least 1');
  requireNumber(policy, 'heavyLaneAdaptiveHealthySamplesToIncrease', (value) => Number.isInteger(value) && value >= 2, 'an integer of at least 2');
  requireNumber(policy, 'heavyLaneAdaptivePressureSamplesToDecrease', (value) => Number.isInteger(value) && value >= 1, 'an integer of at least 1');
  requireNumber(policy, 'heavyLaneAdaptiveIncreaseCooldownMinutes', (value) => Number.isInteger(value) && value >= 30, 'an integer of at least 30');
  requireNumber(policy, 'heavyLaneAdaptiveDecreaseCooldownMinutes', (value) => Number.isInteger(value) && value >= 1, 'an integer of at least 1');
  requireNumber(policy, 'heavyLaneAdaptiveHeadroomMarginPercent', (value) => value >= 5 && value <= 50, 'between 5 and 50');
  requireNumber(policy, 'heavyLaneActivityCpuPercentThreshold', (value) => value >= 0.1 && value <= 25, 'between 0.1 and 25');
  requireNumber(policy, 'heavyLaneProcessStartupGraceSeconds', (value) => Number.isInteger(value) && value >= 1 && value <= 3600, 'an integer between 1 and 3600');
  requireNumber(policy, 'heavyLaneReadyReservationMinutes', (value) => Number.isInteger(value) && value >= 1 && value <= 1440, 'an integer between 1 and 1440');
  requireNumber(policy, 'executionLaneWatchdogIntervalMinutes', (value) => Number.isInteger(value) && value >= 1 && value <= 1439, 'an integer between 1 and 1439');
  requireNumber(policy, 'executionLaneWatchdogLogRotateBytes', (value) => Number.isInteger(value) && value >= 1024 * 1024, 'an integer of at least 1048576');
  requireNumber(policy, 'memoryPressureFreeWarnPercent', (value) => value >= 1 && value <= 100, 'between 1 and 100');
  requireNumber(policy, 'memoryPressureSampleCount', (value) => Number.isInteger(value) && value >= 5, 'an integer of at least 5');
  validateSamplingIntervalMs(policy.memoryPressureSampleIntervalMs, {
    minimum: 30_000, label: 'idleResourceMaintenance.memoryPressureSampleIntervalMs',
  });
  requireNumber(policy, 'criticalSwapUsagePercent', (value) => value >= 50 && value <= 100, 'between 50 and 100');
  requireNumber(policy, 'simulatorLeaseHeartbeatTtlMinutes', (value) => value >= 1, 'at least 1');
  requireNumber(policy, 'simulatorLeaseOrphanGraceMinutes', (value) => value >= 60, 'at least 60');
  requireNumber(policy, 'simulatorReuseGraceMinutes', (value) => value >= 60, 'at least 60');
  requireNumber(policy, 'simulatorManualReservationMinutes', (value) => value >= 1, 'at least 1');
  requireNumber(policy, 'simulatorAppIdleGraceMinutes', (value) => value >= 60, 'at least 60');
  requireNumber(policy, 'managedProcessHeartbeatTtlMinutes', (value) => value >= 5, 'at least 5');
  requireNumber(policy, 'managedProcessOrphanGraceMinutes', (value) => value >= 30, 'at least 30');
  requireNumber(policy, 'taskArtifactHeartbeatTtlMinutes', (value) => value >= 5, 'at least 5');
  requireNumber(policy, 'taskArtifactOrphanGraceMinutes', (value) => value >= 240, 'at least 240');
  requireNumber(policy, 'taskArtifactReclaimGraceMinutes', (value) => value >= 240, 'at least 240');
  requireNumber(policy, 'taskArtifactAuditFreePercentWarn', (value) => value >= 1 && value <= 50, 'between 1 and 50');
  requireNumber(policy, 'hostCompanionOrphanGraceMinutes', (value) => value >= 60, 'at least 60');
  requireNumber(policy, 'hostCompanionDuplicateWarnAgeMinutes', (value) => value >= 60, 'at least 60');
  requireNumber(policy, 'hostCompanionDuplicateInstanceLimit', (value) => Number.isInteger(value) && value >= 2 && value <= 64, 'an integer between 2 and 64');
  return policy;
}
