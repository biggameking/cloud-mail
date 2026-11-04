#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  ANDROID_HEAVY_OPERATIONS,
  runAndroidHeavyProcess,
} from './devrules-lib/android-heavy-runner.mjs';

function requireValue(values, token) {
  const value = values.shift();
  if (value === undefined || value === '' || value.startsWith('--')) throw new Error(`${token} requires a value`);
  return value;
}

function parseArgs(argv) {
  const options = {
    projectRoot: process.cwd(),
    json: false,
    heartbeatSeconds: 300,
  };
  const values = [...argv];
  if (values[0] && !values[0].startsWith('-')) options.operation = values.shift();
  while (values.length) {
    const token = values.shift();
    if (token === '--') {
      options.runCommand = values.splice(0);
      break;
    }
    if (token === '--project-root') options.projectRoot = path.resolve(requireValue(values, token));
    else if (token === '--workload') options.operation = requireValue(values, token);
    else if (token === '--project-id') options.projectId = requireValue(values, token);
    else if (token === '--task-id') options.taskId = requireValue(values, token);
    else if (token === '--attempt-key') options.attemptKey = requireValue(values, token);
    else if (token === '--retry-scope') options.retryScope = requireValue(values, token);
    else if (token === '--retry-reason') options.retryReason = requireValue(values, token);
    else if (token === '--profile') options.profilePath = path.resolve(requireValue(values, token));
    else if (token === '--serial') options.serial = requireValue(values, token);
    else if (token === '--lease-file') options.leaseFile = path.resolve(requireValue(values, token));
    else if (token === '--adb') options.adbPath = path.resolve(requireValue(values, token));
    else if (token === '--lane-script') options.laneScript = path.resolve(requireValue(values, token));
    else if (token === '--heartbeat-seconds') options.heartbeatSeconds = Number(requireValue(values, token));
    else if (token === '--heartbeat-ms') options.heartbeatIntervalMs = Number(requireValue(values, token));
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else if (token === '--apply') options.apply = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (options.help) return options;
  if (!options.operation) throw new Error('operation is required (boot, build, install, or ui-test)');
  if (!ANDROID_HEAVY_OPERATIONS.includes(options.operation)) {
    throw new Error(`operation must be one of: ${ANDROID_HEAVY_OPERATIONS.join(', ')}`);
  }
  if (!Array.isArray(options.runCommand) || !options.runCommand[0]) throw new Error('an executable is required after --');
  return options;
}

function usage() {
  return `Usage:
  node android-heavy-run.mjs <boot|build|install|ui-test> --project-root <dir> --project-id <id> --task-id <id> --attempt-key <key> [--retry-scope <stable-operation>] [--retry-reason <one-line-diagnosis>] [--profile <profile.json> --serial <serial>] [--heartbeat-seconds <n>] [--json] -- <command> [args...]
  node android-heavy-run.mjs --workload <boot|build|install|ui-test> ...

  install and ui-test require both --profile and --serial.`;
}

async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  const result = await runAndroidHeavyProcess(options);
  if (options.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  else {
    process.stdout.write(`Android heavy ${options.operation}: ${String(result.status || 'fail').toUpperCase()}\n`);
    if (result.reason) process.stdout.write(`Reason: ${result.reason}\n`);
    if (result.started) process.stdout.write(`Exit code: ${result.exitCode}\n`);
  }
  return Number.isInteger(result.exitCode) ? result.exitCode : (result.status === 'pass' ? 0 : 1);
}

if (process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1])) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    process.stderr.write(`android-heavy-run: ${error.message || String(error)}\n`);
    process.exitCode = 1;
  });
}

export { main, parseArgs, usage };
