import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_IDLE_RESOURCE_POLICY as DEFAULTS } from './idle-resource-policy.mjs';
import { defaultSimulatorLeaseFile } from './simulator-lease-registry.mjs';
import { defaultExecutionLaneFile } from './execution-lane-registry.mjs';
import { defaultExecutionResourceProfileFile } from './execution-resource-profile.mjs';
import { defaultProjectPriorityFile } from './project-priority-registry.mjs';
import { defaultExecutionLaneTrustFile } from './execution-lane-trust.mjs';
import { defaultManagedProcessFile } from './managed-process-registry.mjs';
import { taskArtifactArgumentDefaults, parseTaskArtifactArgument } from './idle-resource-artifact-commands.mjs';
import { normalizeResourceWeight } from './resource-weight.mjs';
import { parseHeavyRunEnvironmentAssignment } from './heavy-run-environment.mjs';
import { validateSamplingIntervalMs } from './sampling-interval.mjs';
import { validateReclaimCount } from './windows-reclaim-policy.mjs';

export function executableOnPath(name) {
  for (const directory of String(process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(directory, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return path.resolve(candidate);
    } catch {}
  }
  return '';
}

export function parseIdleResourceArgs(argv, policy = DEFAULTS) {
  const args = {
    command: 'status',
    apply: false,
    json: false,
    idleDays: policy.idleDays,
    softBootedTarget: policy.softBootedSimulatorTarget,
    processSlotReserve: policy.processSlotReserve,
    processSlotWarnPercent: policy.processSlotWarnPercent,
    heavyLaneMemoryPerUnitBytes: policy.heavyLaneMemoryPerUnitBytes,
    heavyLaneMemoryReserveBytes: policy.heavyLaneMemoryReserveBytes,
    heavyLaneElasticPercent: policy.heavyLaneElasticPercent,
    heavyLaneMinimumCapacity: policy.heavyLaneMinimumCapacity,
    heavyLaneHealthyBaselineCapacity: policy.heavyLaneHealthyBaselineCapacity,
    heavyLaneAdmissionModel: policy.heavyLaneAdmissionModel,
    heavyLaneAdaptiveSampleIntervalMinutes: policy.heavyLaneAdaptiveSampleIntervalMinutes,
    heavyLaneAdaptiveHealthySamplesToIncrease: policy.heavyLaneAdaptiveHealthySamplesToIncrease,
    heavyLaneAdaptivePressureSamplesToDecrease: policy.heavyLaneAdaptivePressureSamplesToDecrease,
    heavyLaneAdaptiveIncreaseCooldownMinutes: policy.heavyLaneAdaptiveIncreaseCooldownMinutes,
    heavyLaneAdaptiveDecreaseCooldownMinutes: policy.heavyLaneAdaptiveDecreaseCooldownMinutes,
    heavyLaneAdaptiveHeadroomMarginPercent: policy.heavyLaneAdaptiveHeadroomMarginPercent,
    heavyLaneActivityCpuPercentThreshold: policy.heavyLaneActivityCpuPercentThreshold,
    heavyLaneProcessStartupGraceSeconds: policy.heavyLaneProcessStartupGraceSeconds,
    executionLaneWatchdogLogRotateBytes: policy.executionLaneWatchdogLogRotateBytes,
    memoryPressureFreeWarnPercent: policy.memoryPressureFreeWarnPercent,
    memoryPressureSampleCount: policy.memoryPressureSampleCount,
    memoryPressureSampleIntervalMs: policy.memoryPressureSampleIntervalMs,
    criticalSwapUsagePercent: policy.criticalSwapUsagePercent,
    simulatorLagObserved: false,
    leaseHeartbeatTtlMinutes: policy.simulatorLeaseHeartbeatTtlMinutes,
    simulatorLeaseOrphanGraceMinutes: policy.simulatorLeaseOrphanGraceMinutes,
    simulatorReuseGraceMinutes: policy.simulatorReuseGraceMinutes,
    manualReservationMinutes: policy.simulatorManualReservationMinutes,
    simulatorAppIdleGraceMinutes: policy.simulatorAppIdleGraceMinutes,
    leaseFile: defaultSimulatorLeaseFile(),
    executionLaneFile: defaultExecutionLaneFile(),
    executionResourceProfileFile: defaultExecutionResourceProfileFile(),
    priorityFile: defaultProjectPriorityFile(),
    executionLaneTrustFile: defaultExecutionLaneTrustFile(),
    processFile: defaultManagedProcessFile(),
    ...taskArtifactArgumentDefaults(),
    projectId: '',
    taskId: '',
    udid: '',
    ownerState: '',
    recoveryReason: '',
    sourceUdid: '', disposableReason: '',
    executionLane: '',
    attemptKey: '',
    retryScope: '',
    retryReason: '',
    laneCapacity: undefined,
    laneOutcome: '',
    priorityScore: undefined,
    projectLifecycle: '',
    priorityReason: '',
    readyReservationMinutes: policy.heavyLaneReadyReservationMinutes,
    wakeSessionId: String(process.env.CODEX_THREAD_ID || ''),
    wakeCwd: process.cwd(),
    wakeCommandPath: executableOnPath(process.platform === 'win32' ? 'codex.exe' : 'codex'),
    dispatchReady: true,
    pid: 0,
    processGroupId: 0,
    parentPid: 0,
    processName: '',
    processCwd: '',
    processKind: '',
    processOrphanPolicy: 'release-only',
    workloadKind: '',
    resourceWeight: undefined,
    heavyRunCommand: [],
    heavyRunEnvironment: {},
    runCwd: process.cwd(),
    logFile: '',
    roots: [],
    policy,
  };
  const values = [...argv];
  if (values[0] && !values[0].startsWith('-')) args.command = values.shift();
  while (values.length > 0) {
    const token = values.shift();
    if (token === '--' && args.command === 'artifact-run') { args.artifactRunCommand = values.splice(0); break; }
    if (token === '--' && args.command === 'heavy-run') { args.heavyRunCommand = values.splice(0); break; }
    if (token === '--') throw new Error('-- command separator is only supported by artifact-run and heavy-run');
    if (token === '--apply') args.apply = true;
    else if (token === '--json') args.json = true;
    else if (token === '--detail') args.detail = true;
    else if (token === '--idle-days') args.idleDays = Number(values.shift());
    else if (token === '--soft-booted-target' || token === '--max-booted') args.softBootedTarget = Number(values.shift());
    else if (token === '--process-slot-reserve') args.processSlotReserve = Number(values.shift());
    else if (token === '--process-slot-warn-percent') args.processSlotWarnPercent = Number(values.shift());
    else if (token === '--heavy-lane-memory-per-unit-bytes') args.heavyLaneMemoryPerUnitBytes = Number(values.shift());
    else if (token === '--heavy-lane-memory-reserve-bytes') args.heavyLaneMemoryReserveBytes = Number(values.shift());
    else if (token === '--heavy-lane-elastic-percent') args.heavyLaneElasticPercent = Number(values.shift());
    else if (token === '--heavy-lane-minimum-capacity') args.heavyLaneMinimumCapacity = Number(values.shift());
    else if (token === '--heavy-lane-admission-model') args.heavyLaneAdmissionModel = values.shift();
    else if (token === '--heavy-lane-healthy-baseline-capacity') args.heavyLaneHealthyBaselineCapacity = Number(values.shift());
    else if (token === '--heavy-lane-activity-cpu-percent-threshold') args.heavyLaneActivityCpuPercentThreshold = Number(values.shift());
    else if (token === '--heavy-lane-process-startup-grace-seconds') args.heavyLaneProcessStartupGraceSeconds = Number(values.shift());
    else if (token === '--emulator-limit') args.emulatorLimit = Number(values.shift());
    else if (token === '--build-limit') args.buildLimit = Number(values.shift());
    else if (token === '--reclaim-grace-samples') args.reclaimGraceSamples = Number(values.shift());
    else if (token === '--reclaim-stage-interval-ms') args.reclaimStageIntervalMs = Number(values.shift());
    else if (token === '--memory-pressure-free-warn-percent' || token === '--memory-free-warn-percent') args.memoryPressureFreeWarnPercent = Number(values.shift());
    else if (token === '--critical-swap-usage-percent') args.criticalSwapUsagePercent = Number(values.shift());
    else if (token === '--pressure-sample-count') args.memoryPressureSampleCount = Number(values.shift());
    else if (token === '--pressure-sample-interval-ms') args.memoryPressureSampleIntervalMs = Number(values.shift());
    else if (token === '--simulator-lag-observed') args.simulatorLagObserved = true;
    else if (token === '--lease-heartbeat-ttl-minutes') args.leaseHeartbeatTtlMinutes = Number(values.shift());
    else if (token === '--simulator-lease-orphan-grace-minutes') args.simulatorLeaseOrphanGraceMinutes = Number(values.shift());
    else if (token === '--simulator-reuse-grace-minutes') args.simulatorReuseGraceMinutes = Number(values.shift());
    else if (token === '--manual-reservation-minutes') args.manualReservationMinutes = Number(values.shift());
    else if (token === '--simulator-app-idle-grace-minutes') args.simulatorAppIdleGraceMinutes = Number(values.shift());
    else if (token === '--lease-file') args.leaseFile = path.resolve(values.shift());
    else if (token === '--execution-lane-file') args.executionLaneFile = path.resolve(values.shift());
    else if (token === '--execution-resource-profile-file') args.executionResourceProfileFile = path.resolve(values.shift());
    else if (token === '--priority-file') args.priorityFile = path.resolve(values.shift());
    else if (token === '--execution-lane-trust-file') args.executionLaneTrustFile = path.resolve(values.shift());
    else if (token === '--process-file') args.processFile = path.resolve(values.shift());
    else if (token === '--project-id') args.projectId = String(values.shift() || '');
    else if (token === '--task-id') args.taskId = String(values.shift() || '');
    else if (token === '--udid') args.udid = String(values.shift() || '');
    else if (token === '--owner-state') args.ownerState = String(values.shift() || '');
    else if (token === '--recovery-reason') args.recoveryReason = String(values.shift() || '');
    else if (token === '--source-udid') args.sourceUdid = String(values.shift() || '');
    else if (token === '--disposable-reason') args.disposableReason = String(values.shift() || '');
    else if (token === '--lane') args.executionLane = String(values.shift() || '');
    else if (token === '--attempt-key') args.attemptKey = String(values.shift() || '');
    else if (token === '--retry-scope') args.retryScope = String(values.shift() || '');
    else if (token === '--retry-reason') args.retryReason = String(values.shift() || '');
    else if (token === '--attempt-id') args.attemptId = String(values.shift() || '');
    else if (token === '--dependency-digest') args.dependencyDigest = String(values.shift() || '');
    else if (token === '--capacity') args.laneCapacity = Number(values.shift());
    else if (token === '--outcome') args.laneOutcome = String(values.shift() || '');
    else if (token === '--score') args.priorityScore = Number(values.shift());
    else if (token === '--lifecycle') args.projectLifecycle = String(values.shift() || '');
    else if (token === '--reason') args.priorityReason = String(values.shift() || '');
    else if (token === '--ready-reservation-minutes') args.readyReservationMinutes = Number(values.shift());
    else if (token === '--wake-session-id') args.wakeSessionId = String(values.shift() || '');
    else if (token === '--wake-cwd') args.wakeCwd = path.resolve(values.shift());
    else if (token === '--wake-command-path') args.wakeCommandPath = path.resolve(values.shift());
    else if (token === '--no-wake') { args.wakeSessionId = ''; args.wakeCwd = ''; args.wakeCommandPath = ''; }
    else if (token === '--no-dispatch-ready') args.dispatchReady = false;
    else if (token === '--pid') args.pid = Number(values.shift());
    else if (token === '--process-group-id') args.processGroupId = Number(values.shift());
    else if (token === '--parent-pid') args.parentPid = Number(values.shift());
    else if (token === '--process-name' || token === '--executable') args.processName = String(values.shift() || '');
    else if (token === '--process-cwd') args.processCwd = String(values.shift() || '');
    else if (token === '--process-kind') args.processKind = String(values.shift() || '');
    else if (token === '--process-orphan-policy') args.processOrphanPolicy = String(values.shift() || 'release-only');
    else if (token === '--workload-kind') args.workloadKind = String(values.shift() || '');
    else if (token === '--resource-weight') args.resourceWeight = Number(values.shift());
    else if (token === '--set-env') {
      const [name, value] = parseHeavyRunEnvironmentAssignment(values.shift());
      args.heavyRunEnvironment[name] = value;
    }
    else if (token === '--run-cwd') {
      const runCwd = path.resolve(values.shift());
      if (args.command === 'artifact-run') args.artifactRunCwd = runCwd;
      else args.runCwd = runCwd;
    }
    else if (token === '--log-file') args.logFile = path.resolve(values.shift());
    else if (parseTaskArtifactArgument(token, values, args)) continue;
    else if (token === '--root') args.roots.push(path.resolve(values.shift()));
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!Number.isFinite(args.idleDays) || args.idleDays < 1) throw new Error('--idle-days must be >= 1');
  if (args.apply && args.idleDays < 7) throw new Error('--idle-days must be >= 7 when --apply is used');
  if (!Number.isFinite(args.softBootedTarget) || args.softBootedTarget < 0) throw new Error('--soft-booted-target must be >= 0');
  if (!Number.isInteger(args.processSlotReserve) || args.processSlotReserve < 1) throw new Error('--process-slot-reserve must be an integer >= 1');
  if (!Number.isFinite(args.processSlotWarnPercent) || args.processSlotWarnPercent < 1 || args.processSlotWarnPercent > 50) {
    throw new Error('--process-slot-warn-percent must be between 1 and 50');
  }
  if (!Number.isFinite(args.heavyLaneMemoryPerUnitBytes) || args.heavyLaneMemoryPerUnitBytes < 1) throw new Error('--heavy-lane-memory-per-unit-bytes must be positive');
  if (!Number.isFinite(args.heavyLaneMemoryReserveBytes) || args.heavyLaneMemoryReserveBytes < 1) throw new Error('--heavy-lane-memory-reserve-bytes must be positive');
  if (!Number.isFinite(args.heavyLaneElasticPercent) || args.heavyLaneElasticPercent < 0 || args.heavyLaneElasticPercent > 100) {
    throw new Error('--heavy-lane-elastic-percent must be between 0 and 100');
  }
  if (!Number.isInteger(args.heavyLaneMinimumCapacity) || args.heavyLaneMinimumCapacity < 1) throw new Error('--heavy-lane-minimum-capacity must be an integer >= 1');
  if (!['weighted-compatibility', 'physical-phase-pilot'].includes(args.heavyLaneAdmissionModel)) throw new Error('--heavy-lane-admission-model must be weighted-compatibility or physical-phase-pilot');
  if (!Number.isInteger(args.heavyLaneHealthyBaselineCapacity) || args.heavyLaneHealthyBaselineCapacity < 1 || args.heavyLaneHealthyBaselineCapacity > 8) throw new Error('--heavy-lane-healthy-baseline-capacity must be an integer between 1 and 8');
  if (!Number.isFinite(args.heavyLaneActivityCpuPercentThreshold) || args.heavyLaneActivityCpuPercentThreshold < 0.1 || args.heavyLaneActivityCpuPercentThreshold > 25) throw new Error('--heavy-lane-activity-cpu-percent-threshold must be between 0.1 and 25');
  if (!Number.isInteger(args.heavyLaneProcessStartupGraceSeconds) || args.heavyLaneProcessStartupGraceSeconds < 1 || args.heavyLaneProcessStartupGraceSeconds > 3600) throw new Error('--heavy-lane-process-startup-grace-seconds must be an integer between 1 and 3600');
  if (!Number.isFinite(args.readyReservationMinutes) || args.readyReservationMinutes < 1 || args.readyReservationMinutes > 1440) {
    throw new Error('--ready-reservation-minutes must be between 1 and 1440');
  }
  if (args.resourceWeight !== undefined && (
    !Number.isFinite(args.resourceWeight)
    || args.resourceWeight <= 0
    || args.resourceWeight > 4
    || normalizeResourceWeight(args.resourceWeight) !== Number(args.resourceWeight.toFixed(1))
  )) {
    throw new Error('--resource-weight must be a decimal weight between 0.1 and 4.0');
  }
  if (args.retryScope && (args.retryScope.length > 256 || /[\r\n]/.test(args.retryScope))) {
    throw new Error('--retry-scope must be a one-line value of at most 256 characters');
  }
  if (args.retryReason && (args.retryReason.length > 500 || /[\r\n]/.test(args.retryReason))) {
    throw new Error('--retry-reason must be a one-line value of at most 500 characters');
  }
  if (args.command === 'heavy-run' && args.heavyRunCommand.length === 0) throw new Error('heavy-run requires an executable after --');
  if (Object.keys(args.heavyRunEnvironment).length > 0 && args.command !== 'heavy-run') {
    throw new Error('--set-env is only supported by heavy-run');
  }
  if (args.priorityScore !== undefined && (!Number.isInteger(args.priorityScore) || args.priorityScore < 4 || args.priorityScore > 10)) {
    throw new Error('--score must be an integer between 4 and 10');
  }
  if (args.projectLifecycle && !['development', 'launched'].includes(args.projectLifecycle)) {
    throw new Error('--lifecycle must be development or launched');
  }
  if (!Number.isFinite(args.memoryPressureFreeWarnPercent) || args.memoryPressureFreeWarnPercent < 1 || args.memoryPressureFreeWarnPercent > 100) {
    throw new Error('--memory-pressure-free-warn-percent must be between 1 and 100');
  }
  if (!Number.isInteger(args.memoryPressureSampleCount) || args.memoryPressureSampleCount < 3) throw new Error('--pressure-sample-count must be an integer >= 3');
  if (args.apply && args.memoryPressureSampleCount < 5) throw new Error('--pressure-sample-count must be an integer >= 5 when --apply is used');
  validateSamplingIntervalMs(args.memoryPressureSampleIntervalMs, {
    minimum: args.apply ? 30_000 : 0, label: '--pressure-sample-interval-ms',
  });
  if (!Number.isFinite(args.criticalSwapUsagePercent) || args.criticalSwapUsagePercent < 50 || args.criticalSwapUsagePercent > 100) throw new Error('--critical-swap-usage-percent must be between 50 and 100');
  if (!Number.isFinite(args.leaseHeartbeatTtlMinutes) || args.leaseHeartbeatTtlMinutes < 1) throw new Error('--lease-heartbeat-ttl-minutes must be >= 1');
  if (!Number.isFinite(args.simulatorLeaseOrphanGraceMinutes) || args.simulatorLeaseOrphanGraceMinutes < 60) throw new Error('--simulator-lease-orphan-grace-minutes must be >= 60');
  if (!Number.isFinite(args.simulatorReuseGraceMinutes) || args.simulatorReuseGraceMinutes < 1) throw new Error('--simulator-reuse-grace-minutes must be >= 1');
  if (args.apply && args.simulatorReuseGraceMinutes < 60) throw new Error('--simulator-reuse-grace-minutes must be >= 60 when --apply is used');
  if (!Number.isFinite(args.manualReservationMinutes) || args.manualReservationMinutes < 1) throw new Error('--manual-reservation-minutes must be >= 1');
  if (!Number.isFinite(args.simulatorAppIdleGraceMinutes) || args.simulatorAppIdleGraceMinutes < 1) throw new Error('--simulator-app-idle-grace-minutes must be >= 1');
  if (args.apply && args.simulatorAppIdleGraceMinutes < 60) throw new Error('--simulator-app-idle-grace-minutes must be >= 60 when --apply is used');
  for (const [key, flag] of [['emulatorLimit', '--emulator-limit'], ['buildLimit', '--build-limit'], ['reclaimGraceSamples', '--reclaim-grace-samples']]) {
    if (args[key] !== undefined) validateReclaimCount(args[key], flag);
  }
  if (args.reclaimStageIntervalMs !== undefined) validateSamplingIntervalMs(args.reclaimStageIntervalMs, { label: '--reclaim-stage-interval-ms' });
  return args;
}
