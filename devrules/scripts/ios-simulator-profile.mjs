#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { summarizeIosSimulatorProfile } from './devrules-lib/ios-simulator-profile.mjs';
import { ensureProjectIosSimulator } from './devrules-lib/ios-simulator-profile-provision.mjs';

function parseArgs(argv) {
  const options = { command: 'validate', json: false, apply: false };
  if (argv[0] === 'ensure') {
    options.command = 'ensure';
    argv = argv.slice(1);
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--profile') options.profile = path.resolve(argv[++index]);
    else if (token === '--repo') options.repo = path.resolve(argv[++index]);
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function printHuman(summary, profilePath) {
  console.log(`iOS Simulator profile: ${summary.valid ? 'VALID' : 'INVALID'}`);
  console.log(`Profile: ${profilePath}`);
  if (summary.projectId) console.log(`Project: ${summary.projectId}`);
  if (summary.device) console.log(`Persistent device: ${summary.device.name} (${summary.device.runtime})`);
  if (summary.manualBundleId) console.log(`Canonical product app: ${summary.manualBundleId}`);
  if (summary.automationBundleId) console.log(`Automation app identity: ${summary.automationBundleId} (${summary.automationDestination || 'same canonical app'})`);
  if (summary.installationMode) console.log(`Installation policy: ${summary.installationMode}`);
  if (summary.legacyBundleIds.length) console.log(`Known legacy aliases: ${summary.legacyBundleIds.join(', ')}`);
  console.log(`Authentication policy: ${summary.authenticationPolicy}`);
  if (summary.simulatorAppleAccountRole) console.log(`Simulator Apple Account role: ${summary.simulatorAppleAccountRole}`);
  if (summary.storeKitSandboxMode) console.log(`StoreKit sandbox: ${summary.storeKitSandboxMode}`);
  if (summary.authenticationMigrationRequired) {
    console.log('Migration: schema v2 is required before authentication-sensitive automation or account migration');
  }
  for (const issue of summary.issues) console.log(`Issue: ${issue.path}: ${issue.message}`);
  for (const warning of summary.warnings || []) console.log(`Warning: ${warning.path}: ${warning.message}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage:\n  node ios-simulator-profile.mjs --profile <ios-simulator-device-profile.json> [--json]\n  node ios-simulator-profile.mjs ensure --repo <repository> [--dry-run|--apply] [--json]');
    return;
  }
  if (options.command === 'ensure') {
    if (!options.repo) throw new Error('--repo is required for ensure');
    const result = await ensureProjectIosSimulator({ repoPath: options.repo, apply: options.apply });
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`iOS Simulator ensure: ${result.status.toUpperCase()}`);
      if (result.device) console.log(`Device: ${result.device.name} (${result.device.udid || 'planned'})`);
      if (result.profilePath) console.log(`Profile: ${result.profilePath}`);
      if (result.reason) console.log(`Reason: ${result.reason}`);
    }
    if (!['pass', 'dry-run'].includes(result.status)) process.exitCode = 1;
    return;
  }
  if (!options.profile) throw new Error('--profile is required');
  const profile = JSON.parse(await fs.readFile(options.profile, 'utf8'));
  const summary = summarizeIosSimulatorProfile(profile);
  if (options.json) console.log(JSON.stringify({ profile: options.profile, ...summary }, null, 2));
  else printHuman(summary, options.profile);
  if (!summary.valid) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`iOS Simulator profile check failed: ${error.message}`);
  process.exitCode = 1;
});
