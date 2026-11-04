import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { pathExists, readText, writeText } from './fs-actions.mjs';
import {
  canonicalizeIosSimulatorInstallation,
  validateIosSimulatorProfile,
} from './ios-simulator-profile.mjs';
import { canonicalProjectId } from './project-build-cache.mjs';

const PROFILE_RELATIVE_PATH = path.join('devrules', 'memory', 'ios-simulator-device-profile.json');
const TEMPLATE_RELATIVE_PATH = path.join('devrules', 'templates', 'quality', 'ios-simulator-device-profile.template.json');

async function pendingProfile(repoPath) {
  const templatePath = path.join(repoPath, TEMPLATE_RELATIVE_PATH);
  let profile;
  try {
    profile = JSON.parse(await fs.readFile(templatePath, 'utf8'));
  } catch {
    profile = {
      schemaVersion: 3,
      projectId: canonicalProjectId(path.basename(repoPath)),
      simulator: {
        steadyState: 'one-persistent-device-per-family',
        deviceSelectors: {
          iphone: { enabled: true, name: 'replace-with-project-iphone-name', runtime: 'replace-with-ios-runtime' },
          ipad: { enabled: false },
        },
      },
    };
  }
  profile.schemaVersion = 3;
  profile.projectId = canonicalProjectId(path.basename(repoPath));
  profile.simulator = profile.simulator || {};
  profile.simulator.steadyState = 'one-persistent-device-per-family';
  profile.simulator.deviceSelectors = {
    iphone: { enabled: true, name: 'replace-with-project-iphone-name', runtime: 'replace-with-ios-runtime' },
    ipad: { enabled: false },
  };
  delete profile.simulator.deviceSelector;
  profile.configurationStatus = 'needs-project-identities';
  return profile;
}

function migrateV2(profile) {
  const next = structuredClone(profile);
  next.schemaVersion = 3;
  next.simulator.steadyState = 'one-persistent-device-per-family';
  next.simulator.deviceSelectors = {
    iphone: { enabled: true, ...next.simulator.deviceSelector },
    ipad: { enabled: false },
  };
  delete next.simulator.deviceSelector;
  return canonicalizeIosSimulatorInstallation(next) || next;
}

function migrateV3Installation(profile) {
  const next = canonicalizeIosSimulatorInstallation(profile);
  if (!next) return null;
  next.schemaVersion = 3;
  return next;
}

async function backupProfile(repoPath, profilePath, content, apply, actions, reason) {
  const digest = crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
  const backupPath = path.join(repoPath, 'devrules', 'memory', 'migrations', `ios-simulator-device-profile.${digest}.json`);
  if (!apply) {
    actions.push({ action: 'quarantine', path: profilePath, to: backupPath, reason, mode: 'dry-run' });
    return;
  }
  await fs.mkdir(path.dirname(backupPath), { recursive: true });
  if (!(await pathExists(backupPath))) await fs.writeFile(backupPath, content, { encoding: 'utf8', mode: 0o600 });
  actions.push({ action: 'quarantine', path: profilePath, to: backupPath, reason, mode: 'applied-copy' });
}

export async function ensureIosSimulatorProfile(repoPath, stack, apply, actions) {
  if (!stack.some((item) => item === 'ios' || item === 'swift')) return { applicable: false };
  const resolvedRepo = path.resolve(repoPath);
  const profilePath = path.join(resolvedRepo, PROFILE_RELATIVE_PATH);
  if (!(await pathExists(profilePath))) {
    const draft = await pendingProfile(resolvedRepo);
    await writeText(profilePath, `${JSON.stringify(draft, null, 2)}\n`, apply, actions, 'initialize fail-closed iOS Simulator family profile; project identities still require configuration');
    return { applicable: true, profilePath, status: 'needs-configuration' };
  }
  const content = await readText(profilePath, '');
  let profile;
  try { profile = JSON.parse(content); } catch { profile = null; }
  const validation = validateIosSimulatorProfile(profile);
  if (validation.valid && profile.schemaVersion === 3) {
    actions.push({ action: 'skip', path: profilePath, reason: 'iOS Simulator family profile already current' });
    return { applicable: true, profilePath, status: 'current' };
  }
  if (profile?.schemaVersion === 3) {
    const migrated = migrateV3Installation(profile);
    if (migrated && validateIosSimulatorProfile(migrated).valid) {
      await backupProfile(resolvedRepo, profilePath, content, apply, actions, 'preserve legacy schema v3 profile before single-App installation migration');
      await writeText(profilePath, `${JSON.stringify(migrated, null, 2)}\n`, apply, actions, 'migrate iOS Simulator profile to one canonical App with known legacy aliases');
      return { applicable: true, profilePath, status: 'migrated-single-app-v3' };
    }
  }
  if (validation.valid && profile.schemaVersion === 2) {
    const migrated = migrateV2(profile);
    await backupProfile(resolvedRepo, profilePath, content, apply, actions, 'preserve schema v2 profile before device-family migration');
    await writeText(profilePath, `${JSON.stringify(migrated, null, 2)}\n`, apply, actions, 'migrate iOS Simulator profile to per-device-family schema v3');
    return { applicable: true, profilePath, status: 'migrated-v3' };
  }
  if (validation.valid && profile.schemaVersion === 1) {
    actions.push({ action: 'migration-required', path: profilePath, reason: 'schema v1 lacks managed authentication state; preserve it until project-owned authentication identities are supplied', mode: apply ? 'applied-preserve' : 'dry-run' });
    return { applicable: true, profilePath, status: 'legacy-authentication-required' };
  }
  await backupProfile(resolvedRepo, profilePath, content, apply, actions, 'preserve nonstandard profile before fail-closed reinitialization');
  const draft = await pendingProfile(resolvedRepo);
  await writeText(profilePath, `${JSON.stringify(draft, null, 2)}\n`, apply, actions, 'replace nonstandard iOS Simulator profile with a fail-closed family-aware draft');
  return { applicable: true, profilePath, status: 'needs-configuration' };
}
