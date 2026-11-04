#!/usr/bin/env node
import path from 'node:path';

import {
  installIosApp,
} from './devrules-lib/ios-app-install-policy.mjs';

function parseArgs(argv) {
  const options = { apply: false, json: false, legacyBundleIds: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = argv[index + 1];
    if (token === '--repo') options.repoPath = path.resolve(next), index += 1;
    else if (token === '--profile') options.profilePath = path.resolve(next), index += 1;
    else if (token === '--destination') options.destination = next, index += 1;
    else if (token === '--udid') options.udid = next, index += 1;
    else if (token === '--app') options.appPath = path.resolve(next), index += 1;
    else if (token === '--bundle-id') options.bundleId = next, index += 1;
    else if (token === '--launch-after-install') options.launchAfterInstall = true;
    else if (token === '--allow-nonpreferred-device') options.allowNonPreferredDevice = true;
    else if (token === '--launch-arguments') {
      try {
        options.launchArguments = JSON.parse(next);
      } catch {
        throw new Error('--launch-arguments must be a JSON array of strings');
      }
      index += 1;
    }
    else if (token === '--legacy-bundle-id') options.legacyBundleIds.push(next), index += 1;
    else if (token === '--legacy-bundle-ids') options.legacyBundleIds.push(...String(next).split(',')), index += 1;
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function render(result) {
  const lines = [
    `Apple app install: ${result.status}`,
    `Destination: ${result.destination || 'unknown'} (${result.udid || 'unknown'})`,
  ];
  if (result.canonicalBundleId) lines.push(`Canonical App: ${result.canonicalBundleId}`);
  if (result.appPath) lines.push(`Build: ${result.appPath}`);
  if (result.fallbackDestination) lines.push(`Fallback destination: ${result.fallbackDestination}`);
  if (result.removedLegacyBundleIds?.length) lines.push(`Removed known legacy aliases: ${result.removedLegacyBundleIds.join(', ')}`);
  if (result.replacedExistingCanonicalApp) lines.push('Existing canonical App replaced in place; app data was preserved.');
  if (result.launchedAfterInstall) lines.push('Canonical App launched in the foreground after install.');
  if (result.plan?.actions) for (const action of result.plan.actions) lines.push(`- ${action.action}: ${action.bundleId}`);
  if (result.reason) lines.push(`Reason: ${result.reason}`);
  return lines.join('\n');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node ios-app-install.mjs --destination simulator|physical --udid <UDID> --app <path/to/App.app> [--repo <dir>|--profile <path>] [--bundle-id <id>] [--legacy-bundle-id <id> ...] [--launch-after-install] [--launch-arguments <JSON-array>] [--allow-nonpreferred-device] [--dry-run|--apply] [--json]');
    return;
  }
  const result = await installIosApp(options);
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else console.log(render(result));
  if (!['pass', 'dry-run', 'degraded'].includes(result.status)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`iOS App install failed: ${error.message || error}`);
  process.exitCode = 1;
});
