#!/usr/bin/env node
import path from 'node:path';
import { readFileSync } from 'node:fs';

import {
  IosPhysicalDeviceProfileBlocked,
  resolvePreferredIosPhysicalDevice,
} from './devrules-lib/ios-physical-device-profile.mjs';

function parseArgs(argv) {
  const options = { json: false, allowNonPreferredDevice: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = argv[index + 1];
    if (token === '--repo') options.repoPath = path.resolve(next), index += 1;
    else if (token === '--profile') options.profilePath = path.resolve(next), index += 1;
    else if (token === '--udid') options.requestedIdentifier = next, index += 1;
    else if (token === '--verification-context') {
      if (!next || next.startsWith('--')) throw new Error('--verification-context requires a file');
      options.verificationContextPath = path.resolve(next);
      index += 1;
    }
    else if (token === '--allow-nonpreferred-device') options.allowNonPreferredDevice = true;
    else if (token === '--require-exact-destination') options.requireExactDestination = true;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function render(result) {
  const lines = [`iOS physical-device selection: ${result.status}`];
  if (result.model) lines.push(`Device: ${result.model} (${result.logicalRef})`);
  if (result.selectionMode) lines.push(`Selection: ${result.selectionMode}`);
  if (result.fallbackDestination) lines.push(`Fallback destination: ${result.fallbackDestination}`);
  if (result.identifier) lines.push(`Runtime identifier: ${result.identifier}`);
  if (result.fallbackReason) lines.push(`Fallback: ${result.fallbackReason}`);
  if (result.reason) lines.push(`Reason: ${result.reason}`);
  return lines.join('\n');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node ios-physical-device-profile.mjs --repo <dir> [--verification-context <json>] [--udid <UDID>] [--require-exact-destination] [--allow-nonpreferred-device] [--json]');
    return;
  }
  if (!options.repoPath && !options.profilePath) throw new Error('--repo or --profile is required');
  if (options.requireExactDestination && !options.requestedIdentifier) throw new Error('--require-exact-destination requires --udid');
  try {
    const result = await resolvePreferredIosPhysicalDevice({
      repoPath: options.repoPath,
      profilePath: options.profilePath,
      requestedIdentifier: options.requestedIdentifier,
      allowNonPreferredDevice: options.allowNonPreferredDevice,
      required: true,
      verificationContext: options.verificationContextPath
        ? JSON.parse(readFileSync(options.verificationContextPath, 'utf8')) : undefined,
    });
    const output = result || { status: 'not-configured' };
    if (options.requireExactDestination && output.identifier !== options.requestedIdentifier) {
      throw new IosPhysicalDeviceProfileBlocked('resolved destination differs from the generated plan; replan before any physical command', {
        selectionMode: output.selectionMode,
        fallbackDestination: output.fallbackDestination || null,
      });
    }
    if (options.json) console.log(JSON.stringify(output, null, 2));
    else console.log(render(output));
    if (!['passed', 'degraded', 'not-configured', 'not-required'].includes(output.status)) process.exitCode = 1;
  } catch (error) {
    if (error instanceof IosPhysicalDeviceProfileBlocked) {
      const output = { status: 'blocked', reason: error.message, ...(error.details || {}) };
      if (options.json) console.log(JSON.stringify(output, null, 2));
      else console.log(render(output));
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

main().catch((error) => {
  console.error(`iOS physical-device selection failed: ${error.message || error}`);
  process.exitCode = 1;
});
