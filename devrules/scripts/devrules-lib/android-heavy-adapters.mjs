import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { defaultAndroidEmulatorLeaseFile, mutateAndroidEmulatorLeaseRegistry } from './android-emulator-lease-registry.mjs';
import { resolveAndroidAvdForSerial } from './android-emulator-runtime.mjs';
import { summarizeAndroidEmulatorProfile } from './android-emulator-profile.mjs';
import { inspectHostBootSession } from './host-boot-session.mjs';
import { defaultExecutionLaneFile, runExecutionLaneCommand } from './execution-lane-registry.mjs';
import { inspectHeavyLaneAdmission } from './execution-heavy-admission.mjs';
import { defaultExecutionResourceProfileFile } from './execution-resource-profile.mjs';
import { resolveIdleResourcePolicy } from './idle-resource-policy.mjs';
import { ANDROID_HEAVY_LANE, nonEmpty, safeString, genericError, boundedError, laneResultSafe, leaseResultSafe } from './android-heavy-contract.mjs';
import { runCaptured } from './android-heavy-process.mjs';

function laneArgs(command, options) {
  const args = [
    command,
    '--lane', ANDROID_HEAVY_LANE,
    '--project-id', options.projectId,
    '--task-id', options.taskId,
    '--attempt-key', options.attemptKey,
    '--project-root', options.projectRoot,
    '--workload-kind', options.workloadKind,
    '--resource-weight', String(options.resourceWeight),
    '--no-wake',
    '--apply',
    '--json',
  ];
  if (nonEmpty(options.retryScope)) args.splice(args.length - 2, 0, '--retry-scope', options.retryScope);
  if (nonEmpty(options.retryReason)) args.splice(args.length - 2, 0, '--retry-reason', options.retryReason);
  if (command === 'lane-bind') {
    args.splice(args.length - 2, 0,
      '--pid', String(options.pid),
      '--process-group-id', String(options.processGroupId || 0),
      '--executable', options.executable);
  }
  if (command === 'lane-release') args.splice(args.length - 2, 0, '--outcome', options.outcome);
  return args;
}

function leaseInput(options, avdName, bootSession) {
  return {
    projectId: options.projectId,
    taskId: options.taskId,
    avdName,
    serial: options.serial,
    leaseKind: 'persistent',
    ownerPid: process.pid,
    ownerStartedAt: safeString(options.ownerStartedAt),
    hostBootId: safeString(bootSession?.bootId),
    sessionEpoch: safeString(bootSession?.bootId),
  };
}

async function readProfileFile(profilePath, profileValue, dependencies) {
  if (profileValue !== undefined) return profileValue;
  if (dependencies.profile !== undefined) return dependencies.profile;
  if (!nonEmpty(profilePath)) throw new Error('--profile is required when --serial is provided');
  const reader = dependencies.readProfile || ((target) => fs.readFile(target, 'utf8').then((text) => JSON.parse(text)));
  return reader(profilePath);
}

async function resolveExactAvd(options, dependencies) {
  const custom = dependencies.resolveAvdForSerial || dependencies.resolveSerialToAvd;
  if (custom) {
    const value = await custom({ serial: options.serial, options });
    if (typeof value === 'string') return { status: 'pass', avdName: value, serial: options.serial };
    if (value?.status === 'pass' && nonEmpty(value.avdName)) return value;
    throw new Error(boundedError(value?.reason, 'serial-to-AVD readback failed'));
  }
  const runCapture = dependencies.runAdbCapture || (async (args) => {
    const adb = options.adbPath || process.env.ADB || 'adb';
    const result = await runCaptured(adb, args, { cwd: options.projectRoot, timeoutMs: options.adbTimeoutMs || 30_000 });
    return { ok: result.ok, stdout: result.stdout, stderr: result.stderr };
  });
  return resolveAndroidAvdForSerial({ serial: options.serial, runCapture });
}

export async function prepareAndroidLease(options, dependencies) {
  const profile = await readProfileFile(options.profilePath, options.profile, dependencies);
  const summary = summarizeAndroidEmulatorProfile(profile);
  if (!summary.valid) {
    throw new Error(`Android Emulator profile is invalid: ${summary.issues.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`);
  }
  if (summary.projectId !== options.projectId) {
    throw new Error('Android Emulator profile projectId does not match --project-id');
  }
  const resolved = await resolveExactAvd(options, dependencies);
  if (resolved?.status !== 'pass' || resolved.avdName !== summary.avdName) {
    throw new Error('exact serial-to-AVD readback does not match the Android Emulator profile');
  }
  const bootSession = await (dependencies.inspectHostBootSession || inspectHostBootSession)({
    runCapture: dependencies.hostRunCapture,
  });
  const input = leaseInput(options, summary.avdName, bootSession);
  const mutate = dependencies.mutateAndroidEmulatorLeaseRegistry || mutateAndroidEmulatorLeaseRegistry;
  const filePath = options.leaseFile || defaultAndroidEmulatorLeaseFile(options.homeDir || os.homedir());
  const claim = await mutate({ command: 'lease-claim', filePath, apply: true, input });
  const safeClaim = leaseResultSafe(claim, 'lease-claim');
  if (!safeClaim.ok) throw new Error(safeClaim.error);
  if (safeClaim.value.status !== 'pass' || safeClaim.value.applied !== true) {
    throw new Error(boundedError(safeClaim.value.reason || safeClaim.value.error, 'Android Emulator lease claim was not applied'));
  }
  return {
    profile,
    profileSummary: {
      projectId: summary.projectId,
      avdName: summary.avdName,
      serial: options.serial,
    },
    avdName: summary.avdName,
    bootSession,
    input,
    filePath,
    claim: safeClaim.value,
    mutate,
  };
}

export async function runLaneCommand(command, options, dependencies) {
  if (dependencies.laneCommand) return dependencies.laneCommand({ command, args: laneArgs(command, { ...options, outcome: options.outcome }), options });
  const invoke = dependencies.invokeLane || dependencies.runLaneCli;
  const args = laneArgs(command, { ...options, outcome: options.outcome });
  if (invoke) return invoke({ command, args, options });
  if (!options.laneScript && !dependencies.runCaptured) {
    if (!options.resourcePolicy) {
      const config = JSON.parse(await fs.readFile(path.resolve(import.meta.dirname, '../..', 'config.json'), 'utf8'));
      let override = null;
      try { override = JSON.parse(await fs.readFile(path.join(options.homeDir || os.homedir(), '.config/devrules/idle-resource-override.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      options.resourcePolicy = resolveIdleResourcePolicy(config, override);
    }
    const filePath = options.executionLaneFile || defaultExecutionLaneFile(options.homeDir || os.homedir());
    const resourceAdmission = command === 'lane-claim' ? await inspectHeavyLaneAdmission({ ...options.resourcePolicy, command: 'heavy-run', platform: options.platform || process.platform, executionLane: ANDROID_HEAVY_LANE, executionLaneFile: filePath, executionResourceProfileFile: defaultExecutionResourceProfileFile(options.homeDir || os.homedir()), executionProjectRoot: options.projectRoot, artifactProjectRoot: options.projectRoot, resourceWeight: options.resourceWeight, readyReservationMinutes: options.resourcePolicy.heavyLaneReadyReservationMinutes, waiterPid: process.pid, waiterExecutable: process.execPath }) : undefined;
    return runExecutionLaneCommand({ command, apply: true, filePath, priorityFile: options.priorityFile, lane: ANDROID_HEAVY_LANE, projectId: options.projectId, projectRoot: options.projectRoot, taskId: options.taskId, attemptKey: options.attemptKey, retryScope: options.retryScope, retryReason: options.retryReason, resourceWeight: options.resourceWeight, workloadKind: options.workloadKind, waitMode: 'local', waiterPid: process.pid, waiterExecutable: process.execPath, resourceAdmission, liveWaiterIdentities: resourceAdmission?.liveWaiterIdentities, liveWaiterInventoryAvailable: resourceAdmission?.liveWaiterInventoryAvailable, pid: options.pid, processGroupId: options.processGroupId, executable: options.executable, controllerPid: command === 'lane-bind' ? process.pid : 0, controllerExecutable: process.execPath, outcome: options.outcome });
  }
  const scriptPath = options.laneScript || path.resolve(import.meta.dirname, '..', 'idle-resource-maintenance.mjs');
  const result = await (dependencies.runCaptured || runCaptured)(options.nodePath || process.execPath, [scriptPath, ...args], {
    cwd: options.projectRoot,
    env: options.env || process.env,
    timeoutMs: options.laneTimeoutMs || 120_000,
  });
  if (!result.ok) {
    // The lane CLI returns 75 for a queued attempt. Its JSON body is still the
    // authoritative admission result, so parse stdout before treating failure.
    if (!String(result.stdout || '').trim()) throw new Error(genericError('lane admission'));
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(genericError('lane admission'));
  }
}

export async function runLeaseCommand(lease, command, dependencies) {
  const input = { ...lease.input };
  if (dependencies.leaseCommand) return dependencies.leaseCommand({ command, filePath: lease.filePath, input, options: lease });
  const mutate = lease.mutate || dependencies.mutateAndroidEmulatorLeaseRegistry || mutateAndroidEmulatorLeaseRegistry;
  return mutate({ command, filePath: lease.filePath, apply: true, input });
}

export async function releaseLane(options, outcome, dependencies) {
  try {
    const response = laneResultSafe(await runLaneCommand('lane-release', { ...options, outcome }, dependencies));
    if (!response.ok) return { command: 'lane-release', status: 'fail', applied: false, error: response.error };
    return response.value;
  } catch (error) {
    return { command: 'lane-release', status: 'fail', applied: false, error: genericError('lane release') };
  }
}

export async function safeReleaseLease(lease, dependencies) {
  try {
    const response = leaseResultSafe(await runLeaseCommand(lease, 'lease-release', dependencies), 'lease-release');
    if (!response.ok) return { value: { command: 'lease-release', status: 'fail', applied: false, error: response.error } };
    return { value: response.value };
  } catch {
    return { value: { command: 'lease-release', status: 'fail', applied: false, error: 'Android lease release failed' } };
  }
}
