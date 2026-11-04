#!/usr/bin/env node
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

import {
  androidEmulatorProfileAllowsAvd,
  androidEmulatorProfileAllowsDisposable,
  summarizeAndroidEmulatorProfile,
} from './devrules-lib/android-emulator-profile.mjs';
import {
  auditAndroidEmulatorPackages,
  inspectAndroidAdbInventory,
  resolveAndroidAvdForSerial,
} from './devrules-lib/android-emulator-runtime.mjs';
import { inspectBuildActivity } from './devrules-lib/active-build-processes.mjs';
import { inspectHostBootSession } from './devrules-lib/host-boot-session.mjs';
import {
  ensureProjectAndroidEmulator,
  resolveAndroidSdkRoot,
} from './devrules-lib/android-emulator-profile-provision.mjs';
import {
  defaultAndroidEmulatorLeaseFile,
  mutateAndroidEmulatorLeaseRegistry,
  readAndroidEmulatorLeaseRegistry,
} from './devrules-lib/android-emulator-lease-registry.mjs';

const execFileAsync = promisify(execFile);
const COMMANDS = new Set([
  'validate', 'ensure', 'audit-packages', 'lease-status', 'lease-claim',
  'lease-heartbeat', 'lease-release', 'lease-release-task', 'lease-reserve-manual',
  'lease-reconcile',
]);

function parseArgs(argv) {
  const options = { command: 'validate', apply: false, json: false, minutes: 60 };
  if (COMMANDS.has(argv[0])) {
    options.command = argv[0];
    argv = argv.slice(1);
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--profile') options.profile = path.resolve(argv[++index]);
    else if (token === '--repo') options.repo = path.resolve(argv[++index]);
    else if (token === '--task-id') options.taskId = argv[++index];
    else if (token === '--serial') options.serial = argv[++index];
    else if (token === '--source-avd') options.sourceAvdName = argv[++index];
    else if (token === '--disposable-avd') options.disposableAvdName = argv[++index];
    else if (token === '--disposable-reason') options.disposableReason = argv[++index];
    else if (token === '--minutes') options.minutes = Number(argv[++index]);
    else if (token === '--lease-file') options.leaseFile = path.resolve(argv[++index]);
    else if (token === '--adb') options.adb = path.resolve(argv[++index]);
    else if (token === '--avd-name') options.avdName = argv[++index];
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function usage() {
  return `Usage:
  node android-emulator-profile.mjs --profile <profile.json> [--json]
  node android-emulator-profile.mjs ensure --repo <repository> [--avd-name <existing-project-avd>] [--dry-run|--apply] [--json]
  node android-emulator-profile.mjs audit-packages --profile <profile.json> --serial <serial> [--json]
  node android-emulator-profile.mjs lease-status [--lease-file <path>] [--json]
  node android-emulator-profile.mjs lease-reconcile [--lease-file <path>] [--apply] [--json]
  node android-emulator-profile.mjs lease-claim --profile <profile.json> --task-id <id> --serial <serial> [--source-avd <name> --disposable-avd <name> --disposable-reason <reason>] [--apply] [--json]
  node android-emulator-profile.mjs lease-heartbeat|lease-release|lease-reserve-manual --profile <profile.json> --task-id <id> --serial <serial> [--minutes <n>] [--apply] [--json]
  node android-emulator-profile.mjs lease-release-task --profile <profile.json> --task-id <id> [--apply] [--json]`;
}

async function readProfile(profilePath) {
  if (!profilePath) throw new Error('--profile is required');
  return JSON.parse(await fs.readFile(profilePath, 'utf8'));
}

function adbCommand(options) {
  if (options.adb) return options.adb;
  const sdkRoot = resolveAndroidSdkRoot();
  if (sdkRoot) return path.join(sdkRoot, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
  return 'adb';
}

async function runAdb(options, args) {
  try {
    const { stdout, stderr } = await execFileAsync(adbCommand(options), args, { timeout: 30_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return { ok: false, stdout: String(error.stdout || ''), stderr: String(error.stderr || error.message || error) };
  }
}

async function exactAvdForSerial(options) {
  if (!options.serial) throw new Error('--serial is required');
  const result = await resolveAndroidAvdForSerial({ serial: options.serial, runCapture: (args) => runAdb(options, args) });
  if (result.status !== 'pass') throw new Error(result.reason);
  return result.avdName;
}

async function auditPackages(options, profile) {
  return auditAndroidEmulatorPackages({ profile, serial: options.serial, runCapture: (args) => runAdb(options, args) });
}

function printHuman(result) {
  console.log(`Android Emulator: ${String(result.status || (result.valid ? 'valid' : 'invalid')).toUpperCase()}`);
  if (result.projectId) console.log(`Project: ${result.projectId}`);
  if (result.avdName) console.log(`AVD: ${result.avdName}`);
  if (result.serial) console.log(`Serial: ${result.serial}`);
  if (result.reason) console.log(`Reason: ${result.reason}`);
  for (const issue of result.issues || []) console.log(`Issue: ${issue.path}: ${issue.message}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) return console.log(usage());
  if (options.command === 'ensure') {
    if (!options.repo) throw new Error('--repo is required for ensure');
    const result = await ensureProjectAndroidEmulator({ repoPath: options.repo, apply: options.apply, preferredAvdName: options.avdName });
    if (options.json) console.log(JSON.stringify(result, null, 2)); else printHuman({ ...result, avdName: result.avd?.avdName });
    if (!['pass', 'dry-run'].includes(result.status)) process.exitCode = 1;
    return;
  }
  const leaseFile = options.leaseFile || defaultAndroidEmulatorLeaseFile(os.homedir());
  if (options.command === 'lease-status') {
    const loaded = await readAndroidEmulatorLeaseRegistry({ filePath: leaseFile });
    const result = { status: loaded.available ? 'pass' : 'blocked', filePath: leaseFile, reason: loaded.error, registry: loaded.registry };
    if (options.json) console.log(JSON.stringify(result, null, 2)); else printHuman(result);
    if (!loaded.available) process.exitCode = 1;
    return;
  }
  if (options.command === 'lease-reconcile') {
    const [bootSession, adbInventory, processInventory] = await Promise.all([
      inspectHostBootSession(),
      inspectAndroidAdbInventory({ runCapture: (args) => runAdb(options, args) }),
      inspectBuildActivity(),
    ]);
    const result = await mutateAndroidEmulatorLeaseRegistry({
      command: 'lease-reconcile',
      filePath: leaseFile,
      apply: options.apply,
      input: {
        hostBootId: bootSession.bootId,
        sessionEpoch: bootSession.bootId,
        adbInventory,
        processInventory: { available: processInventory.available, processes: processInventory.processes },
      },
    });
    const output = { ...result, evidence: { bootSession, adbInventory, processInventoryAvailable: processInventory.available } };
    if (options.json) console.log(JSON.stringify(output, null, 2)); else printHuman(output);
    if (!['pass', 'planned'].includes(result.status)) process.exitCode = 1;
    return;
  }
  const profile = await readProfile(options.profile);
  const summary = summarizeAndroidEmulatorProfile(profile);
  if (options.command === 'validate') {
    const result = { profile: options.profile, ...summary };
    if (options.json) console.log(JSON.stringify(result, null, 2)); else printHuman(result);
    if (!summary.valid) process.exitCode = 1;
    return;
  }
  if (!summary.valid) throw new Error(`Android Emulator profile is invalid: ${summary.issues.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`);
  if (options.command === 'audit-packages') {
    const result = await auditPackages(options, profile);
    if (options.json) console.log(JSON.stringify(result, null, 2)); else printHuman(result);
    if (result.status !== 'pass') process.exitCode = 1;
    return;
  }
  if (!options.taskId) throw new Error('--task-id is required');
  let avdName = profile.emulator.selector.avdName;
  let leaseKind = 'persistent';
  if (options.command === 'lease-claim') {
    const currentAvd = await exactAvdForSerial(options);
    if (options.disposableAvdName || options.sourceAvdName || options.disposableReason) {
      const policy = androidEmulatorProfileAllowsDisposable(profile, {
        sourceAvdName: options.sourceAvdName,
        disposableAvdName: options.disposableAvdName || currentAvd,
        reason: options.disposableReason,
      });
      if (!policy.allowed || currentAvd !== (options.disposableAvdName || currentAvd)) throw new Error(policy.allowed ? 'current serial does not map to the requested disposable AVD' : policy.reason);
      avdName = currentAvd;
      leaseKind = 'disposable';
    } else {
      const policy = androidEmulatorProfileAllowsAvd(profile, currentAvd);
      if (!policy.allowed) throw new Error(policy.reason);
      avdName = currentAvd;
    }
  } else if (['lease-heartbeat', 'lease-release', 'lease-reserve-manual'].includes(options.command)) {
    const currentAvd = await exactAvdForSerial(options);
    const policy = androidEmulatorProfileAllowsAvd(profile, currentAvd);
    if (!policy.allowed || currentAvd !== avdName) throw new Error(policy.allowed ? 'current serial does not map to the profiled persistent AVD' : policy.reason);
  }
  const bootSession = await inspectHostBootSession();
  const result = await mutateAndroidEmulatorLeaseRegistry({
    command: options.command,
    filePath: leaseFile,
    apply: options.apply,
    input: {
      projectId: profile.projectId,
      taskId: options.taskId,
      avdName: options.command === 'lease-release-task' ? '' : avdName,
      serial: options.command === 'lease-release-task' ? '' : options.serial,
      leaseKind,
      sourceAvdName: options.sourceAvdName,
      disposableReason: options.disposableReason,
      minutes: options.minutes,
      hostBootId: bootSession.bootId,
      sessionEpoch: bootSession.bootId,
    },
  });
  if (options.json) console.log(JSON.stringify(result, null, 2)); else printHuman({ ...result, avdName, serial: options.serial });
  if (!['pass', 'planned'].includes(result.status)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`Android Emulator profile check failed: ${error.message}`);
  process.exitCode = 1;
});
