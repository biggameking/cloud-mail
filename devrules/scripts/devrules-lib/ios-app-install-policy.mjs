import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  IosAppInstallBlocked,
  assertPhysicalCandidateIdentity,
  assertProjectInventory,
  block,
  exactDeviceId,
  installedCount,
  parseJson,
  planIosAppInstall,
  resolvePolicy,
} from './ios-app-install-preflight.mjs';
import { listInstalledApps, readAppMetadata } from './ios-app-install-inventory.mjs';
import {
  IosPhysicalDeviceProfileBlocked,
  resolvePreferredIosPhysicalDevice,
} from './ios-physical-device-profile.mjs';

const execFileAsync = promisify(execFile);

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

export {
  IOS_APP_PROFILE_RELATIVE_PATH,
  IosAppInstallBlocked,
  planIosAppInstall,
} from './ios-app-install-preflight.mjs';

function uninstallCommand(destination, udid, bundleId) {
  return destination === 'simulator'
    ? ['xcrun', ['simctl', 'uninstall', udid, bundleId]]
    : ['xcrun', ['devicectl', 'device', 'uninstall', 'app', '--device', udid, bundleId]];
}

function installCommand(destination, udid, appPath) {
  return destination === 'simulator'
    ? ['xcrun', ['simctl', 'install', udid, appPath]]
    : ['xcrun', ['devicectl', 'device', 'install', 'app', '--device', udid, appPath]];
}

function lockStateCommand(destination, udid) {
  if (destination !== 'physical') return null;
  return ['xcrun', ['devicectl', 'device', 'info', 'lockState', '--device', udid]];
}

async function assertPhysicalDeviceUnlocked({ destination, udid, runCapture, stage }) {
  const commandSpec = lockStateCommand(destination, udid);
  if (!commandSpec) return null;
  const [command, args] = commandSpec;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-device-lock-state-'));
  const outputPath = path.join(tempDir, 'lock-state.json');
  try {
    const result = await runCapture(command, [...args, '--json-output', outputPath]);
    if (!result?.ok) {
      block(`physical device lock-state check failed before ${stage}; unlock the device and retry`, {
        stage,
        command,
        args,
        code: result?.code,
      });
    }
    let content;
    try {
      content = await fs.readFile(outputPath, 'utf8');
    } catch (error) {
      block(`physical device lock-state JSON could not be read before ${stage}; refusing to continue`, {
        stage,
        command,
        args,
        errorCode: error?.code,
      });
    }
    let payload;
    try {
      payload = JSON.parse(content);
    } catch {
      block(`physical device lock-state JSON was invalid before ${stage}; refusing to continue`, {
        stage,
        command,
        args,
      });
    }
    const lockState = payload?.result;
    if (typeof lockState?.passcodeRequired !== 'boolean' || typeof lockState?.unlockedSinceBoot !== 'boolean') {
      block(`physical device lock-state JSON returned no usable state before ${stage}; refusing to continue`, {
        stage,
        command,
        args,
      });
    }
    if (lockState.passcodeRequired || !lockState.unlockedSinceBoot) {
      block(`physical device is locked before ${stage}; unlock it and retry`, {
        stage,
        lockState: {
          passcodeRequired: lockState.passcodeRequired,
          unlockedSinceBoot: lockState.unlockedSinceBoot,
        },
      });
    }
    return {
      passcodeRequired: lockState.passcodeRequired,
      unlockedSinceBoot: lockState.unlockedSinceBoot,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

function launchCommand(destination, udid, bundleId, launchArguments = []) {
  return destination === 'simulator'
    ? ['xcrun', ['simctl', 'launch', udid, bundleId, ...launchArguments]]
    : ['xcrun', [
      'devicectl',
      'device',
      'process',
      'launch',
      '--device',
      udid,
      '--terminate-existing',
      '--activate',
      bundleId,
      ...launchArguments,
    ]];
}

async function installCanonicalApp({ destination, udid, appPath, runCapture }) {
  const [command, args] = installCommand(destination, udid, appPath);
  await checkedRun(runCapture, command, args, `${destination} canonical App install`);
  return { command, args };
}

async function removeLegacyApp({ destination, udid, bundleId, runCapture }) {
  const [command, args] = uninstallCommand(destination, udid, bundleId);
  await checkedRun(runCapture, command, args, `${destination} known legacy App removal (${bundleId})`);
  return { command, args };
}

async function launchCanonicalApp({ destination, udid, bundleId, launchArguments, runCapture }) {
  const [command, args] = launchCommand(destination, udid, bundleId, launchArguments);
  await checkedRun(runCapture, command, args, `${destination} canonical App launch`);
  return { command, args };
}

function resultFromBlocked(error, base) {
  return {
    ...base,
    status: 'blocked',
    applied: false,
    reason: error.message || String(error),
    ...(error.details || {}),
  };
}

export async function installIosApp({
  repoPath,
  profilePath,
  bundleId,
  legacyBundleIds = [],
  destination,
  udid,
  appPath,
  launchAfterInstall,
  launchArguments = [],
  allowNonPreferredDevice = false,
  apply = false,
  runCapture = defaultRunCapture,
} = {}) {
  const shouldLaunchAfterInstall = launchAfterInstall === undefined
    ? destination === 'physical'
    : launchAfterInstall === true;
  const base = {
    command: 'apple app install',
    destination,
    udid,
    appPath: appPath ? path.resolve(appPath) : appPath,
    launchAfterInstall: shouldLaunchAfterInstall,
    applied: false,
  };
  let state = base;
  try {
    if (!['simulator', 'physical'].includes(destination)) block('--destination must be simulator or physical');
    if (!exactDeviceId(udid)) block('--udid must be an exact destination device identifier; booted is not allowed');
    if (!Array.isArray(launchArguments) || launchArguments.some((argument) => typeof argument !== 'string')) {
      block('--launch-arguments must be an array of strings');
    }
    const physicalDeviceSelection = destination === 'physical'
      ? await resolvePreferredIosPhysicalDevice({
        repoPath,
        requestedIdentifier: udid,
        allowNonPreferredDevice,
        required: true,
        runCapture,
      })
      : null;
    const targetUdid = physicalDeviceSelection?.identifier || udid;
    if (physicalDeviceSelection?.fallbackDestination === 'simulator') {
      return {
        ...base,
        status: 'degraded',
        fallbackDestination: 'simulator',
        physicalDeviceSelection,
        reason: physicalDeviceSelection.fallbackReason,
      };
    }
    const metadata = await readAppMetadata(
      appPath,
      runCapture,
      checkedRun,
      block,
      { includeBuildIdentity: destination === 'physical' },
    );
    const policy = await resolvePolicy({ repoPath, profilePath, bundleId, legacyBundleIds });
    if (metadata.bundleId !== policy.canonicalBundleId) {
      block(`built App Bundle ID ${metadata.bundleId} does not equal canonical profile Bundle ID ${policy.canonicalBundleId}`, {
        appBundleId: metadata.bundleId,
        canonicalBundleId: policy.canonicalBundleId,
      });
    }

    const lockStateBefore = await assertPhysicalDeviceUnlocked({
      destination,
      udid: targetUdid,
      runCapture,
      stage: 'installation',
    });
    const before = await listInstalledApps({ destination, udid: targetUdid, runCapture, checkedRun, parseJson, block });
    assertProjectInventory(before, policy, destination);
    const preview = planIosAppInstall({
      destination,
      udid: targetUdid,
      appPath: metadata.appPath,
      canonicalBundleId: policy.canonicalBundleId,
      legacyBundleIds: policy.legacyBundleIds,
      installedApps: before,
      launchAfterInstall: shouldLaunchAfterInstall,
    });
    const common = {
      ...base,
      udid: targetUdid,
      profilePath: policy.profilePath,
      mode: policy.mode,
      canonicalBundleId: policy.canonicalBundleId,
      legacyBundleIds: policy.legacyBundleIds,
      preserveAppData: policy.preserveAppData,
      launchAfterInstall: shouldLaunchAfterInstall,
      launchArguments: [...launchArguments],
      candidateIdentity: {
        bundleId: metadata.bundleId,
        ...(metadata.buildNumber ? { buildNumber: metadata.buildNumber } : {}),
      },
      before,
      ...(lockStateBefore ? { lockStateBefore } : {}),
      ...(physicalDeviceSelection ? { physicalDeviceSelection } : {}),
      plan: preview,
    };
    state = common;
    if (!apply) return { ...common, status: 'dry-run' };

    const liveBefore = await listInstalledApps({ destination, udid: targetUdid, runCapture, checkedRun, parseJson, block });
    assertProjectInventory(liveBefore, policy, destination);
    const livePlan = planIosAppInstall({
      destination,
      udid: targetUdid,
      appPath: metadata.appPath,
      canonicalBundleId: policy.canonicalBundleId,
      legacyBundleIds: policy.legacyBundleIds,
      installedApps: liveBefore,
      launchAfterInstall: shouldLaunchAfterInstall,
    });
    const removedLegacyBundleIds = [];
    const commands = [];
    state = { ...common, liveBefore, removedLegacyBundleIds, commands };

    commands.push(await installCanonicalApp({ destination, udid: targetUdid, appPath: metadata.appPath, runCapture }));
    const lockStateAfterInstall = await assertPhysicalDeviceUnlocked({
      destination,
      udid: targetUdid,
      runCapture,
      stage: 'canonical App install',
    });
    const afterCanonicalInstall = await listInstalledApps({ destination, udid: targetUdid, runCapture, checkedRun, parseJson, block });
    state = {
      ...state,
      afterCanonicalInstall,
      ...(lockStateAfterInstall ? { lockStateAfterInstall } : {}),
      commands: [...commands],
    };
    const canonicalCountAfterInstall = installedCount(afterCanonicalInstall, policy.canonicalBundleId);
    if (canonicalCountAfterInstall !== 1) {
      block(`canonical App install did not produce exactly one installed App: ${policy.canonicalBundleId} (count ${canonicalCountAfterInstall})`, {
        canonicalCount: canonicalCountAfterInstall,
      });
    }
    const installedCandidateAfterInstall = destination === 'physical'
      ? assertPhysicalCandidateIdentity({
        installedApps: afterCanonicalInstall,
        canonicalBundleId: policy.canonicalBundleId,
        candidateBuildNumber: metadata.buildNumber,
        stage: 'canonical install',
      })
      : null;
    state = { ...state, afterCanonicalInstall, installedCandidateAfterInstall };

    for (const action of livePlan.actions.filter((item) => item.action === 'remove-known-legacy-app')) {
      commands.push(await removeLegacyApp({ destination, udid: targetUdid, bundleId: action.bundleId, runCapture }));
      removedLegacyBundleIds.push(action.bundleId);
      state = {
        ...state,
        afterCanonicalInstall,
        removedLegacyBundleIds: [...removedLegacyBundleIds],
        commands: [...commands],
      };
    }

    const afterLegacyRemoval = await listInstalledApps({ destination, udid: targetUdid, runCapture, checkedRun, parseJson, block });
    state = { ...state, afterLegacyRemoval };
    const residualLegacy = policy.legacyBundleIds.filter((legacyBundleId) => installedCount(afterLegacyRemoval, legacyBundleId) > 0);
    if (residualLegacy.length) {
      block(`known legacy App aliases remain installed after removal: ${residualLegacy.join(', ')}`, { residualLegacy });
    }
    if (installedCount(afterLegacyRemoval, policy.canonicalBundleId) > 1) {
      block(`canonical App remains duplicated after legacy removal: ${policy.canonicalBundleId}`);
    }

    const after = await listInstalledApps({ destination, udid: targetUdid, runCapture, checkedRun, parseJson, block });
    state = { ...state, after };
    const canonicalCount = installedCount(after, policy.canonicalBundleId);
    const residualAliases = policy.legacyBundleIds.filter((legacyBundleId) => installedCount(after, legacyBundleId) > 0);
    if (canonicalCount !== 1 || residualAliases.length) {
      block(`post-install inventory did not converge to one canonical App (canonical count ${canonicalCount}; residual aliases ${residualAliases.join(', ') || 'none'})`, {
        canonicalCount,
        residualAliases,
      });
    }
    const installedCandidate = destination === 'physical'
      ? assertPhysicalCandidateIdentity({
        installedApps: after,
        canonicalBundleId: policy.canonicalBundleId,
        candidateBuildNumber: metadata.buildNumber,
        stage: 'final inventory',
      })
      : null;
    let lockStateAfterLaunch = null;
    if (shouldLaunchAfterInstall) {
      commands.push(await launchCanonicalApp({
        destination,
        udid: targetUdid,
        bundleId: policy.canonicalBundleId,
        launchArguments,
        runCapture,
      }));
      lockStateAfterLaunch = await assertPhysicalDeviceUnlocked({
        destination,
        udid: targetUdid,
        runCapture,
        stage: 'canonical App launch',
      });
      state = {
        ...state,
        ...(lockStateAfterLaunch ? { lockStateAfterLaunch } : {}),
        commands: [...commands],
        launchedAfterInstall: true,
      };
    }
    return {
      ...common,
      status: 'pass',
      applied: true,
      liveBefore,
      afterCanonicalInstall,
      afterLegacyRemoval,
      after,
      ...(lockStateBefore ? { lockStateBefore } : {}),
      ...(lockStateAfterInstall ? { lockStateAfterInstall } : {}),
      ...(lockStateAfterLaunch ? { lockStateAfterLaunch } : {}),
      installedCandidateAfterInstall,
      installedCandidate,
      launchedAfterInstall: shouldLaunchAfterInstall,
      commands,
      removedLegacyBundleIds,
      replacedExistingCanonicalApp: livePlan.replacesExistingCanonicalApp,
    };
  } catch (error) {
    if (error instanceof IosAppInstallBlocked || error instanceof IosPhysicalDeviceProfileBlocked) {
      return resultFromBlocked(error, state);
    }
    throw error;
  }
}
