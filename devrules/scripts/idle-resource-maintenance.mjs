#!/usr/bin/env node
/**
 * Seed idle-resource maintenance for Simulator boot pressure / idle processes,
 * Xcode DerivedData, CoreSimulator caches, SwiftPM `.build`, and Rust `target/`.
 *
 * Prefer a device-local LaunchAgent when installed. Agents should call this
 * script when the agent is missing or reports stale findings.
 *
 * Mutation requires --apply. Default commands are dry-run / report-only.
 * Thresholds come from DEFAULTS, then `devrules/config.json` →
 * `idleResourceMaintenance`, then CLI flags.
 */
import fs from 'node:fs';
import { parseIdleResourceArgs as parseArgs, executableOnPath } from './devrules-lib/idle-resource-options.mjs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { resolveRuntimeLocation } from './devrules-lib/runtime-location.mjs';
import { deviceAgentStatus, ensureDeviceAgent, installDeviceAgent, uninstallDeviceAgent } from './devrules-lib/device-maintenance-agent.mjs';
import {
  ensureExecutionLaneWatchdog,
  executionLaneWatchdogStatus,
  uninstallExecutionLaneWatchdog,
} from './devrules-lib/execution-lane-watchdog-agent.mjs';
import {
  inspectBuildProcessInventory,
} from './devrules-lib/active-build-processes.mjs';
import { DEFAULT_IDLE_RESOURCE_POLICY, resolveIdleResourcePolicy } from './devrules-lib/idle-resource-policy.mjs';
import {
  isTaskArtifactCommand,
  runTaskArtifactCommandLine,
} from './devrules-lib/idle-resource-artifact-commands.mjs';
import { renderIdleResourceResult } from './devrules-lib/idle-resource-render.mjs';
import { usage } from './devrules-lib/idle-resource-usage.mjs';
import {
  applyHostCompanionAudit,
  inspectHostCompanionInventory,
  planHostCompanionCleanup,
} from './devrules-lib/host-companion-process-audit.mjs';
import { isManagedProcessCommand, runManagedProcessCommandLine } from './devrules-lib/idle-resource-process-commands.mjs';
import { collectMemoryPressure } from './devrules-lib/simulator-runtime.mjs';
import { inspectWindowsResourcePressure } from './devrules-lib/windows-resource-pressure.mjs';
import { recordPressureEpisode, summarizePressureEpisodes } from './devrules-lib/simulator-maintenance.mjs';
import { inspectHeavyLaneAdmission } from './devrules-lib/execution-heavy-admission.mjs';
import { runHeavyCommand } from './devrules-lib/heavy-run-command.mjs';
import { provenExitedLaneAttempts } from './devrules-lib/execution-lane-process-recovery.mjs';
import {
  readExecutionLaneRegistry,
  runExecutionLaneCommand,
} from './devrules-lib/execution-lane-registry.mjs';
import { dispatchReadyCandidates } from './devrules-lib/execution-lane-dispatcher.mjs';
import { executionLaneNeedsWatchdog } from './devrules-lib/execution-lane-queue.mjs';
import {
  defaultExecutionLaneTrustFile,
  ensureExecutionLaneTrust,
} from './devrules-lib/execution-lane-trust.mjs';
import { inspectProcessSlotCapacity } from './devrules-lib/process-slot-capacity.mjs';
import { rotateBoundedJsonlLog } from './devrules-lib/bounded-jsonl-log.mjs';
import { compactIdleResourceResult } from './devrules-lib/idle-resource-output.mjs';
import { runWindowsWatchdogReclaim } from './devrules-lib/idle-resource-windows-reclaim.mjs';
import { applyIdleResourcePlan } from './devrules-lib/idle-resource-apply.mjs';
import { createIdleResourcePlanBuilders } from './devrules-lib/idle-resource-plans.mjs';
import { SIMULATOR_LEASE_COMMANDS, runSimulatorLeaseCommandLine } from './devrules-lib/idle-resource-lease-commands.mjs';
import {
  runProjectPriorityCommand,
} from './devrules-lib/project-priority-registry.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT_PATH);
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULTS = DEFAULT_IDLE_RESOURCE_POLICY;

function loadPolicy() {
  const configPath = path.join(TEMPLATE_ROOT, 'config.json');
  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (error) {
    throw new Error(`cannot load a valid idle-resource policy from ${configPath}: ${error.message}`);
  }
  const overridePath = path.join(home(), '.config', 'devrules', 'idle-resource-override.json');
  let deviceOverride = null;
  if (fs.existsSync(overridePath)) {
    try {
      deviceOverride = JSON.parse(fs.readFileSync(overridePath, 'utf8'));
    } catch (error) {
      throw new Error(`cannot load the device-local idle-resource override from ${overridePath}: ${error.message}`);
    }
  }
  return resolveIdleResourcePolicy(config, deviceOverride);
}

function deviceAgentOptions(policy, apply = false) {
  return {
    apply,
    scriptPath: SCRIPT_PATH,
    nodePath: process.execPath,
    policy,
    intervalMinutes: policy.executionLaneWatchdogIntervalMinutes,
    trustedCommandPath: executableOnPath(process.platform === 'win32' ? 'codex.exe' : 'codex'),
    trustFile: defaultExecutionLaneTrustFile(),
  };
}

function combinedAgentResult(command, maintenance, laneWatchdog, apply = false) {
  const healthy = maintenance.healthy === true && laneWatchdog.healthy === true;
  const failure = [maintenance.status, laneWatchdog.status].some((status) => status === 'fail');
  const partialSuccess = maintenance.healthy === true || laneWatchdog.healthy === true;
  return {
    ...maintenance,
    command,
    status: healthy
      ? 'pass'
      : (failure
        ? (apply && partialSuccess ? 'partial' : 'fail')
        : (command === 'agent-status' ? 'missing' : (apply ? 'partial' : 'dry-run'))),
    healthy,
    laneWatchdog,
  };
}

async function memorySnapshot(warningPercent, {
  sampleCount = DEFAULTS.memoryPressureSampleCount,
  sampleIntervalMs = DEFAULTS.memoryPressureSampleIntervalMs,
  criticalSwapUsagePercent = DEFAULTS.criticalSwapUsagePercent,
  explicitLagObserved = false,
} = {}) {
  return collectMemoryPressure({
    warningPercent,
    sampleCount,
    sampleIntervalMs,
    criticalSwapUsagePercent,
    explicitLagObserved,
    runCapture,
    inspectWindows: process.platform === 'win32'
      ? ({ platform, sampleCount: n, sampleIntervalMs: intervalMs, explicitLagObserved: lag }) => (
        inspectWindowsResourcePressure({
          platform,
          sampleCount: n,
          sampleIntervalMs: intervalMs,
          explicitLagObserved: lag,
          runCapture,
        })
      )
      : null,
  });
}

async function readJson(target, fallback = null) {
  try {
    return JSON.parse(await fsp.readFile(target, 'utf8'));
  } catch {
    return fallback;
  }
}

function home(...parts) {
  return path.join(os.homedir(), ...parts);
}

function defaultPressureEpisodeFile() {
  return path.join(home(), '.config', 'devrules', 'pressure-episodes.json');
}

async function runCapture(command, args, env = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      env: { ...process.env, ...env },
      maxBuffer: 8 * 1024 * 1024,
      timeout: 30_000,
      killSignal: 'SIGTERM',
      windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error.stdout || ''),
      stderr: String(error.stderr || error.message || error),
      code: error.code,
    };
  }
}

function formatBytes(bytes) {
  if (!bytes) return '0B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)}${units[idx]}`;
}

async function resolveRoots(args) {
  if (args.roots.length > 0) return args.roots;
  const runtime = await resolveRuntimeLocation({ fallbackTemplateRoot: TEMPLATE_ROOT });
  const roots = Array.isArray(runtime.workspaceRoots) ? runtime.workspaceRoots.filter(Boolean) : [];
  if (roots.length > 0) return roots.map((item) => path.resolve(item));
  return [path.resolve(TEMPLATE_ROOT, '..')];
}

const { buildPressurePlan, buildPlan } = createIdleResourcePlanBuilders({
  loadPolicy, resolveRoots, deviceAgentOptions, memorySnapshot, runCapture, home, formatBytes,
});

async function main() {
  const policy = loadPolicy();
  const args = parseArgs(process.argv.slice(2), policy);
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  let result;
  if (args.command === 'agent-status') {
    const [agent, laneWatchdog] = await Promise.all([
      deviceAgentStatus(deviceAgentOptions(policy)),
      executionLaneWatchdogStatus(deviceAgentOptions(policy)),
    ]);
    result = {
      ...combinedAgentResult('agent-status', agent, laneWatchdog),
      pressureEpisodes: summarizePressureEpisodes(await readJson(defaultPressureEpisodeFile(), [])),
    };
  } else if (args.command === 'install-agent') {
    const agent = await installDeviceAgent(deviceAgentOptions(policy, args.apply));
    const laneWatchdog = await ensureExecutionLaneWatchdog(deviceAgentOptions(policy, args.apply));
    result = combinedAgentResult('install-agent', agent, laneWatchdog, args.apply);
  } else if (args.command === 'ensure-agent') {
    const agent = await ensureDeviceAgent(deviceAgentOptions(policy, args.apply));
    const laneWatchdog = await ensureExecutionLaneWatchdog(deviceAgentOptions(policy, args.apply));
    result = combinedAgentResult('ensure-agent', agent, laneWatchdog, args.apply);
  } else if (args.command === 'uninstall-agent') {
    const agent = await uninstallDeviceAgent(deviceAgentOptions(policy, args.apply));
    const laneWatchdog = await uninstallExecutionLaneWatchdog(deviceAgentOptions(policy, args.apply));
    result = {
      ...agent,
      command: 'uninstall-agent',
      status: [agent.status, laneWatchdog.status].includes('fail') ? 'fail' : (args.apply ? 'pass' : 'dry-run'),
      laneWatchdog,
    };
  } else if (args.command === 'process-capacity') {
    const processSlots = await inspectProcessSlotCapacity({
      processSlotReserve: args.processSlotReserve,
      processSlotWarnPercent: args.processSlotWarnPercent,
    });
    result = {
      command: 'process-capacity',
      ...processSlots,
      status: processSlots.startAllowed ? 'pass' : 'blocked',
    };
  } else if (SIMULATOR_LEASE_COMMANDS.includes(args.command)) {
    result = await runSimulatorLeaseCommandLine(args, { runCapture });
  } else if (['priority-status', 'priority-set', 'priority-clear'].includes(args.command)) {
    result = await runProjectPriorityCommand({
      command: args.command,
      apply: args.apply,
      filePath: args.priorityFile,
      projectId: args.projectId,
      projectRoot: args.artifactProjectRoot,
      manualScore: args.priorityScore,
      lifecycle: args.projectLifecycle,
      reason: args.priorityReason,
    });
  } else if (args.command === 'heavy-run') {
    result = await runHeavyCommand(args, {
      inspectHeavyLaneAdmission: (inspectionArgs) => inspectHeavyLaneAdmission(inspectionArgs, { runCapture }),
    });
  } else if (['lane-status', 'lane-configure', 'lane-claim', 'lane-bind', 'lane-heartbeat', 'lane-yield', 'lane-release', 'lane-reconcile', 'lane-watchdog'].includes(args.command)) {
    let resourceCapacity;
    let registryCommand = args.command === 'lane-watchdog' ? 'lane-reconcile' : args.command;
    let reapAttempts = [];
    const executionProjectRoot = args.artifactProjectRoot
      || (args.command === 'lane-claim' ? (args.wakeCwd || process.cwd()) : '');
    let current;
    if (args.executionLane === 'ios-heavy' && ['lane-status', 'lane-claim', 'lane-yield', 'lane-release', 'lane-reconcile'].includes(registryCommand)) {
      current = await readExecutionLaneRegistry({ filePath: args.executionLaneFile });
      if (args.command === 'lane-watchdog' && current.available) {
        const inventory = await inspectBuildProcessInventory();
        reapAttempts = provenExitedLaneAttempts(current.registry.entries.filter((entry) => entry.lane === args.executionLane), inventory);
        if (reapAttempts.length > 0) registryCommand = 'lane-reap';
      }
      if (args.command === 'lane-watchdog'
        && current.available
        && !current.migration?.changed
        && !executionLaneNeedsWatchdog(current.registry.entries, args.executionLane, args.readyReservationMinutes)) {
        result = {
          command: 'lane-watchdog', status: 'idle', applied: false,
          filePath: args.executionLaneFile, lane: args.executionLane,
          reason: 'no queued attempt or expired ready reservation; device resource sampling was skipped',
          entries: current.registry.entries.filter((entry) => entry.lane === args.executionLane),
          resumeCandidates: [], expiredReservations: [],
        };
      }
      if (!result) {
        const existing = current.available
          ? current.registry.entries.find((entry) => (
            entry.lane === args.executionLane
            && entry.projectId === args.projectId
            && entry.taskId === args.taskId
          ))
          : null;
        const needsFreshAdmission = ['lane-status', 'lane-yield', 'lane-release', 'lane-reconcile', 'lane-reap'].includes(registryCommand)
          || !existing
          || ['queued', 'ready'].includes(existing.state);
        if (needsFreshAdmission) resourceCapacity = await inspectHeavyLaneAdmission({
          ...args,
          executionProjectRoot,
        }, { runCapture });
      }
    }
    if (!result) {
      const wakeConfigured = args.command === 'lane-claim'
        && args.wakeSessionId && args.wakeCwd && args.wakeCommandPath;
      let trustInitialization = null;
      if (wakeConfigured) {
        trustInitialization = await ensureExecutionLaneTrust({
          filePath: args.executionLaneTrustFile,
          commandPaths: [args.wakeCommandPath],
          apply: args.apply,
        });
        if (args.apply && trustInitialization.status === 'blocked') {
          result = {
            command: registryCommand, status: 'blocked', applied: false, startAllowed: false,
            reason: `wake trust initialization failed: ${trustInitialization.reason}`,
            trustInitialization,
          };
        }
      }
      if (!result) result = await runExecutionLaneCommand({
        command: registryCommand,
        apply: args.apply,
        filePath: args.executionLaneFile,
        priorityFile: args.priorityFile,
        lane: args.executionLane,
        projectId: args.projectId,
        projectRoot: executionProjectRoot,
        taskId: args.taskId,
        attemptKey: args.attemptKey,
        attemptId: args.attemptId,
        dependencyDigest: args.dependencyDigest,
        retryScope: args.retryScope,
        retryReason: args.retryReason,
        capacity: resourceCapacity?.capacity ?? args.laneCapacity,
        resourceAdmission: resourceCapacity,
        outcome: args.laneOutcome,
        readyReservationMinutes: args.readyReservationMinutes,
        wakeSessionId: wakeConfigured ? args.wakeSessionId : '',
        wakeCwd: wakeConfigured ? args.wakeCwd : '',
        wakeCommandPath: wakeConfigured ? args.wakeCommandPath : '',
        resourceWeight: args.resourceWeight,
        workloadKind: args.workloadKind || 'legacy-heavy',
        pid: args.pid,
        processGroupId: args.processGroupId,
        executable: args.processName,
        liveWaiterIdentities: resourceCapacity?.liveWaiterIdentities,
        liveWaiterInventoryAvailable: resourceCapacity?.liveWaiterInventoryAvailable,
        reapAttempts,
      });
      if (trustInitialization && result) result = { ...result, trustInitialization };
      if (args.command === 'lane-watchdog') result = { ...result, command: 'lane-watchdog', reconcileCommand: registryCommand };
      result = await runWindowsWatchdogReclaim({ args, result, resourceCapacity, runCapture, memorySnapshot });
    }
    if (args.apply && args.dispatchReady && result.resumeCandidates?.length > 0) {
      result.wakeDispatch = await dispatchReadyCandidates({
        filePath: args.executionLaneFile,
        priorityFile: args.priorityFile,
        candidates: result.resumeCandidates,
        trustFile: args.executionLaneTrustFile,
        initializeTrust: true,
      });
      if (result.wakeDispatch.status === 'partial' && result.status === 'pass') result.status = 'partial';
    }
  } else if (isManagedProcessCommand(args.command)) {
    result = await runManagedProcessCommandLine(args, policy);
  } else if (isTaskArtifactCommand(args.command)) {
    result = await runTaskArtifactCommandLine(args, policy);
  } else if (args.command === 'host-companion-audit') {
    const hostPlan = planHostCompanionCleanup({ inventory: await inspectHostCompanionInventory(), policy });
    result = await applyHostCompanionAudit(hostPlan, { apply: args.apply, policy });
  } else if (args.command === 'pressure') {
    const plan = await buildPressurePlan(args);
    result = await applyIdleResourcePlan(plan, args, { runCapture, memorySnapshot });
    if (args.apply && plan.memory?.pressure === true && plan.pressureEscalation) {
      result.pressureEpisode = await recordPressureEpisode({
        filePath: defaultPressureEpisodeFile(),
        memory: plan.memory,
        escalation: plan.pressureEscalation,
      });
    }
  } else if (['status', 'plan', 'apply'].includes(args.command)) {
    const plan = await buildPlan({ ...args, command: args.command === 'status' ? 'status' : args.command });
    if (args.command === 'status') {
      result = { ...plan, status: 'report' };
    } else {
      result = await applyIdleResourcePlan(plan, args, { runCapture, memorySnapshot });
    }
  } else {
    throw new Error(`Unknown command: ${args.command}`);
  }
  if (args.logFile) {
    const summary = {
      at: new Date().toISOString(), command: result.command, status: result.status,
      ...(result.deferredChecks?.length ? { deferredChecks: result.deferredChecks } : {}),
      reason: result.reason || '', capacity: result.resourceCapacity?.capacity ?? result.capacities?.['ios-heavy'] ?? null,
      learnedCapacity: result.resourceCapacity?.adaptiveProfile?.effectiveLearnedCapacity ?? null,
      capacityAdjustment: result.resourceCapacity?.adaptiveProfile?.observation?.adjustment ?? null,
      activeUnits: result.resourceCapacity?.registeredActiveCount ?? null,
      observedUnits: result.resourceCapacity?.observedHeavyCount ?? null,
      queued: (result.entries || []).filter((entry) => entry.state === 'queued').length,
      parked: (result.entries || []).filter((entry) => entry.state === 'parked').length,
      ready: (result.entries || []).filter((entry) => entry.state === 'ready').length,
      reaped: (result.reapedAttempts || []).length,
      dispatched: result.wakeDispatch?.dispatched ?? 0,
    };
    await fsp.mkdir(path.dirname(args.logFile), { recursive: true });
    await rotateBoundedJsonlLog(args.logFile, args.executionLaneWatchdogLogRotateBytes);
    await fsp.appendFile(args.logFile, `${JSON.stringify(summary)}\n`, { mode: 0o600 });
  } else {
    process.stdout.write(args.json
      ? `${JSON.stringify(compactIdleResourceResult(result, { detail: args.detail === true }), null, 2)}\n`
      : `${renderIdleResourceResult(result, { formatBytes })}\n`);
  }
  if (['fail', 'partial'].includes(result.status) || (result.command === 'artifact-coverage' && result.status === 'gap')) process.exitCode = 1;
  if (result.command === 'artifact-run' && result.executed === false && result.resourceDeferred === true) process.exitCode = 75;
  if (result.status === 'deferred' && result.deferredChecks?.length > 0) process.exitCode = 75;
  if (result.status === 'blocked' && result.command === 'process-capacity') process.exitCode = 75;
  if (result.status === 'blocked' && ['pressure', 'plan', 'apply', 'host-companion-audit', 'process-plan', 'process-cleanup'].includes(result.command)) process.exitCode = 75;
  if (result.command === 'lane-claim' && result.startAllowed !== true) process.exitCode = 75;
  if (result.command?.startsWith('lane-') && result.command !== 'lane-claim' && result.status === 'blocked') process.exitCode = 1;
  if (result.command === 'heavy-run') process.exitCode = result.exitCode;
}

main().catch((error) => {
  process.stderr.write(`idle-resource-maintenance: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
});
