import fs from 'node:fs/promises';
import path from 'node:path';

import {
  IOS_SINGLE_APP_INSTALLATION_MODE,
  validateIosSimulatorProfile,
} from './ios-simulator-profile.mjs';

const BUNDLE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+$/;
export const IOS_APP_PROFILE_RELATIVE_PATH = path.join('devrules', 'memory', 'ios-simulator-device-profile.json');

export class IosAppInstallBlocked extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'IosAppInstallBlocked';
    this.details = details;
  }
}

export function block(message, details = {}) {
  throw new IosAppInstallBlocked(message, details);
}

export function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function validBundleId(value) {
  return nonEmptyString(value) && BUNDLE_ID_RE.test(value.trim());
}

export function exactDeviceId(value) {
  return nonEmptyString(value)
    && value.trim().toLowerCase() !== 'booted'
    && /^[A-F0-9-]{8,}$/i.test(value.trim());
}

export function unique(values) {
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
}

function installedBundleIdsForAllowlist(entries) {
  return unique(entries.flatMap((entry) => {
    const bundleId = String(entry?.bundleId || '').trim();
    if (!bundleId) return [];
    if (entry?.role !== 'ui-test-runner' || bundleId.endsWith('.xctrunner')) return [bundleId];
    // Xcode installs a UI-test target through a generated Runner app whose
    // bundle identifier deterministically appends `.xctrunner` to the target
    // bundle identifier declared by the project/profile.
    return [bundleId, `${bundleId}.xctrunner`];
  }));
}

function commandText(command, args) {
  return [command, ...args].map((value) => String(value)).join(' ');
}

async function defaultRunCapture(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      maxBuffer: 8 * 1024 * 1024,
      timeout: 30_000,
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

async function checkedRun(runCapture, command, args, label = commandText(command, args)) {
  const result = await runCapture(command, args);
  if (!result?.ok) {
    block(`${label} failed: ${String(result?.stderr || result?.stdout || 'no diagnostic output').trim()}`, {
      command,
      args,
      code: result?.code,
    });
  }
  return result;
}

export function parseJson(text, label) {
  try {
    return JSON.parse(String(text || ''));
  } catch {
    block(`${label} returned invalid JSON`);
  }
}

async function loadProfile({ repoPath, profilePath, requestedBundleId }) {
  const resolvedRepo = repoPath ? path.resolve(repoPath) : '';
  const explicitProfilePath = Boolean(profilePath);
  const resolvedProfilePath = profilePath
    ? path.resolve(profilePath)
    : resolvedRepo ? path.join(resolvedRepo, IOS_APP_PROFILE_RELATIVE_PATH) : '';
  if (!resolvedProfilePath) return { profile: null, profilePath: null };

  let content;
  try {
    content = await fs.readFile(resolvedProfilePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT' && requestedBundleId && !explicitProfilePath) return { profile: null, profilePath: resolvedProfilePath };
    if (error?.code === 'ENOENT') block(`iOS Simulator profile is required unless --bundle-id is supplied: ${resolvedProfilePath}`);
    block(`iOS Simulator profile could not be read: ${resolvedProfilePath}: ${error.message || error}`);
  }
  const profile = parseJson(content, `iOS Simulator profile ${resolvedProfilePath}`);
  const validation = validateIosSimulatorProfile(profile);
  if (!validation.valid) {
    block(`iOS Simulator profile is invalid: ${validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`, {
      issues: validation.issues,
      profilePath: resolvedProfilePath,
    });
  }
  return { profile, profilePath: resolvedProfilePath };
}

export async function resolvePolicy(options) {
  const { profile, profilePath } = await loadProfile({
    ...options,
    requestedBundleId: options.bundleId,
  });
  const profileSimulator = profile?.simulator;
  const policy = profileSimulator?.installationPolicy;
  const profileCanonical = profile?.schemaVersion === 3
    ? policy?.canonicalBundleId
    : profileSimulator?.manualAcceptance?.bundleId;
  const canonicalBundleId = String(options.bundleId || profileCanonical || '').trim();
  if (!validBundleId(canonicalBundleId)) block('a canonical bundle identifier is required through a valid profile or --bundle-id');
  if (options.bundleId && profileCanonical && String(options.bundleId).trim() !== profileCanonical) {
    block(`--bundle-id must equal the profile canonical bundle identifier ${profileCanonical}`);
  }

  const profileLegacy = profile?.schemaVersion === 3
    ? (Array.isArray(policy?.legacyBundleIds) ? policy.legacyBundleIds : [])
    : [profileSimulator?.automation?.appBundleId];
  const explicitLegacy = Array.isArray(options.legacyBundleIds) ? options.legacyBundleIds : [];
  const legacyBundleIds = unique([...profileLegacy, ...explicitLegacy]).filter((bundleId) => bundleId !== canonicalBundleId);
  for (const legacyBundleId of legacyBundleIds) {
    if (!validBundleId(legacyBundleId)) block(`legacy bundle identifier is invalid: ${legacyBundleId}`);
  }
  return {
    profile,
    profilePath,
    canonicalBundleId,
    legacyBundleIds,
    allowedBundleIds: profile
      ? unique([
        ...installedBundleIdsForAllowlist(
          Array.isArray(profileSimulator?.bundleAllowlist)
            ? profileSimulator.bundleAllowlist
            : [],
        ),
        canonicalBundleId,
        ...legacyBundleIds,
      ])
      : [],
    mode: profile?.schemaVersion === 3 ? policy.mode : IOS_SINGLE_APP_INSTALLATION_MODE,
    preserveAppData: profile?.schemaVersion === 3 ? policy.preserveAppData === true : true,
  };
}

export function installedCount(installedApps, bundleId) {
  return installedApps.filter((app) => app.bundleId === bundleId).length;
}

export function assertPhysicalCandidateIdentity({ installedApps, canonicalBundleId, candidateBuildNumber, stage }) {
  if (!nonEmptyString(candidateBuildNumber)) {
    block('physical candidate App has no CFBundleVersion build identity');
  }
  const matches = installedApps.filter((app) => app.bundleId === canonicalBundleId);
  if (matches.length !== 1) {
    block(`physical device must expose exactly one canonical App before identity verification: ${canonicalBundleId} (count ${matches.length})`, {
      canonicalCount: matches.length,
    });
  }
  const installed = matches[0];
  if (!nonEmptyString(installed.buildNumber)) {
    block(`physical device inventory did not expose bundleVersion for canonical App ${canonicalBundleId}`, {
      stage,
      canonicalBundleId,
      candidateBuildNumber,
    });
  }
  if (installed.buildNumber !== candidateBuildNumber) {
    block(`physical device canonical App build ${installed.buildNumber} does not match candidate build ${candidateBuildNumber} after ${stage}`, {
      stage,
      canonicalBundleId,
      candidateBuildNumber,
      installedBuildNumber: installed.buildNumber,
    });
  }
  return {
    bundleId: installed.bundleId,
    buildNumber: installed.buildNumber,
    marketingVersion: installed.marketingVersion || '',
  };
}

export function assertProjectInventory(installedApps, policy, destination) {
  if (destination !== 'simulator' || !policy.allowedBundleIds.length) return;
  const allowed = new Set(policy.allowedBundleIds);
  const foreignBundleIds = unique(installedApps
    .map((app) => app.bundleId)
    .filter((bundleId) => !allowed.has(bundleId) && !policy.legacyBundleIds.includes(bundleId)));
  if (foreignBundleIds.length) {
    block(`device contains user-installed bundles outside the project allowlist: ${foreignBundleIds.join(', ')}`, {
      foreignBundleIds,
    });
  }
}

export function planIosAppInstall({
  destination,
  udid,
  appPath,
  canonicalBundleId,
  legacyBundleIds = [],
  installedApps = [],
  launchAfterInstall = destination === 'physical',
}) {
  if (!['simulator', 'physical'].includes(destination)) throw new Error('destination must be simulator or physical');
  if (!exactDeviceId(udid)) throw new Error('an exact destination device identifier is required');
  if (!validBundleId(canonicalBundleId)) throw new Error('canonicalBundleId must be a valid bundle identifier');
  const legacy = unique(legacyBundleIds).filter((bundleId) => bundleId !== canonicalBundleId);
  for (const bundleId of legacy) {
    if (!validBundleId(bundleId)) throw new Error(`invalid legacy bundle identifier: ${bundleId}`);
  }
  const duplicates = [canonicalBundleId, ...legacy]
    .filter((bundleId) => installedCount(installedApps, bundleId) > 1);
  if (duplicates.length) {
    throw new IosAppInstallBlocked(`device inventory contains duplicate installations for: ${unique(duplicates).join(', ')}`, {
      duplicateBundleIds: unique(duplicates),
    });
  }
  const actions = legacy
    .filter((bundleId) => installedCount(installedApps, bundleId) === 1)
    .map((bundleId) => ({ action: 'remove-known-legacy-app', bundleId }));
  actions.push({
    action: installedCount(installedApps, canonicalBundleId) === 1 ? 'replace-existing-canonical-app' : 'install-canonical-app',
    bundleId: canonicalBundleId,
    preserveAppData: true,
  });
  if (launchAfterInstall) {
    actions.push({ action: 'launch-canonical-app', bundleId: canonicalBundleId });
  }
  return {
    destination,
    udid,
    appPath: path.resolve(appPath),
    canonicalBundleId,
    legacyBundleIds: legacy,
    installedBundleIds: unique(installedApps.map((app) => app.bundleId)),
    matchingInstalledApps: installedApps.filter((app) => [canonicalBundleId, ...legacy].includes(app.bundleId)),
    actions,
    replacesExistingCanonicalApp: installedCount(installedApps, canonicalBundleId) === 1,
  };
}
