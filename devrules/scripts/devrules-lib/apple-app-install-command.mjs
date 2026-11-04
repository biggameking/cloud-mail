import { installIosApp } from './ios-app-install-policy.mjs';

function legacyBundleIds(options = {}) {
  const values = [
    options['legacy-bundle-ids'],
    options.legacyBundleIds,
  ].filter((value) => value !== undefined && value !== true);
  return values.flatMap((value) => String(value).split(',')).map((value) => value.trim()).filter(Boolean);
}

function launchArguments(options = {}) {
  const raw = options['launch-arguments'] ?? options.launchArguments;
  if (raw === undefined || raw === '') return [];
  if (raw === true) throw new Error('--launch-arguments requires a JSON array of strings');
  if (Array.isArray(raw)) return raw;
  let parsed;
  try {
    parsed = JSON.parse(String(raw));
  } catch {
    throw new Error('--launch-arguments must be a JSON array of strings');
  }
  if (!Array.isArray(parsed) || parsed.some((argument) => typeof argument !== 'string')) {
    throw new Error('--launch-arguments must be a JSON array of strings');
  }
  return parsed;
}

export async function runAppleAppInstallCommand(action, options = {}) {
  if (action !== 'install') throw new Error(`Unknown apple app action: ${action}`);
  return installIosApp({
    repoPath: options.repo,
    profilePath: options.profile,
    bundleId: options['bundle-id'] || options.bundleId,
    legacyBundleIds: legacyBundleIds(options),
    destination: options.destination,
    udid: options.udid,
    appPath: options.app,
    launchAfterInstall: options['launch-after-install'] === true ? true : undefined,
    launchArguments: launchArguments(options),
    allowNonPreferredDevice: options['allow-nonpreferred-device'] === true,
    apply: options.apply === true && options['dry-run'] !== true,
  });
}

export function appleAppInstallCommandFailed(result) {
  return !['pass', 'dry-run', 'degraded'].includes(result.status);
}

export function renderAppleAppInstallResult(result) {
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
  if (result.plan?.actions) {
    for (const action of result.plan.actions) lines.push(`- ${action.action}: ${action.bundleId}`);
  }
  if (result.reason) lines.push(`Reason: ${result.reason}`);
  return lines.join('\n');
}
