import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { planAppleVerification } from './apple-verification-stage.mjs';

const execFileAsync = promisify(execFile);
const IDENTIFIER_RE = /^[A-F0-9-]{8,}$/i;
const LOGICAL_REF_RE = /^[a-z0-9][a-z0-9-]*$/;

export const IOS_PHYSICAL_DEVICE_PROFILE_RELATIVE_PATH = path.join(
  'devrules',
  'memory',
  'ios-physical-device-profile.json',
);

export class IosPhysicalDeviceProfileBlocked extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'IosPhysicalDeviceProfileBlocked';
    this.details = details;
  }
}

function block(message, details = {}) {
  throw new IosPhysicalDeviceProfileBlocked(message, details);
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function configuredString(value) {
  return nonEmptyString(value) && !value.trim().toLowerCase().startsWith('replace-with-');
}

function addIssue(issues, pathName, message) {
  issues.push({ path: pathName, message });
}

function validateNoRuntimeIdentifiers(value, pathName, issues) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => validateNoRuntimeIdentifiers(item, `${pathName}[${index}]`, issues));
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (/^(udid|serial|serialNumber)$/i.test(key)) {
      addIssue(issues, `${pathName}.${key}`, 'must not store a machine-local runtime identifier');
    }
    validateNoRuntimeIdentifiers(child, `${pathName}.${key}`, issues);
  }
}

export function validateIosPhysicalDeviceProfile(profile) {
  const issues = [];
  if (!isRecord(profile)) {
    return { valid: false, issues: [{ path: '', message: 'must be an object' }] };
  }
  if (profile.schemaVersion !== 1) addIssue(issues, 'schemaVersion', 'must equal 1');
  if (!configuredString(profile.projectId)) addIssue(issues, 'projectId', 'must be a configured project identifier');
  if (profile.platform !== 'ios') addIssue(issues, 'platform', 'must equal ios');

  const selection = profile.selection;
  if (!isRecord(selection)) {
    addIssue(issues, 'selection', 'must define the physical-device selection policy');
  } else {
    const preferredOnly = selection.mode === 'preferred-only' && selection.whenUnavailable === 'block';
    const preferredFirst = selection.mode === 'preferred-first'
      && [
        'fallback-to-available-physical-iphone',
        'fallback-to-available-physical-iphone-or-simulator',
      ].includes(selection.whenUnavailable);
    if (!preferredOnly && !preferredFirst) {
      addIssue(issues, 'selection', 'must use preferred-only/block or preferred-first/fallback-to-available-physical-iphone[-or-simulator]');
    }
    if (selection.nonPreferredDevice !== 'requires-explicit-user-request') {
      addIssue(issues, 'selection.nonPreferredDevice', 'must require an explicit user request');
    }
    const preferred = selection.preferredDevice;
    if (!isRecord(preferred)) {
      addIssue(issues, 'selection.preferredDevice', 'must define one preferred physical device');
    } else {
      if (!configuredString(preferred.logicalRef) || !LOGICAL_REF_RE.test(preferred.logicalRef)) {
        addIssue(issues, 'selection.preferredDevice.logicalRef', 'must be a configured stable lowercase logical reference');
      }
      if (!configuredString(preferred.model)) addIssue(issues, 'selection.preferredDevice.model', 'must be a configured model');
      if (!configuredString(preferred.productType)) addIssue(issues, 'selection.preferredDevice.productType', 'must be a configured product type');
      if (preferred.deviceClass !== 'iphone') addIssue(issues, 'selection.preferredDevice.deviceClass', 'must equal iphone');
    }
  }
  validateNoRuntimeIdentifiers(profile, 'profile', issues);
  return { valid: issues.length === 0, issues };
}

export async function loadIosPhysicalDeviceProfile({ repoPath, profilePath, required = false } = {}) {
  const explicitProfilePath = Boolean(profilePath);
  const resolvedProfilePath = profilePath
    ? path.resolve(profilePath)
    : repoPath
      ? path.join(path.resolve(repoPath), IOS_PHYSICAL_DEVICE_PROFILE_RELATIVE_PATH)
      : '';
  if (!resolvedProfilePath) {
    if (required) block('an iOS physical-device profile is required');
    return null;
  }

  let content;
  try {
    content = await fs.readFile(resolvedProfilePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT' && !explicitProfilePath && !required) return null;
    block(`iOS physical-device profile could not be read: ${resolvedProfilePath}: ${error.message || error}`);
  }

  let profile;
  try {
    profile = JSON.parse(content);
  } catch {
    block(`iOS physical-device profile is not valid JSON: ${resolvedProfilePath}`);
  }
  const validation = validateIosPhysicalDeviceProfile(profile);
  if (!validation.valid) {
    block(`iOS physical-device profile is invalid: ${validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`, {
      issues: validation.issues,
      profilePath: resolvedProfilePath,
    });
  }
  return { profile, profilePath: resolvedProfilePath };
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

function parseJson(text) {
  try {
    return JSON.parse(String(text || ''));
  } catch {
    block('devicectl returned invalid JSON while resolving the preferred physical device');
  }
}

function deviceRecords(payload) {
  const devices = payload?.result?.devices;
  if (!Array.isArray(devices)) block('devicectl returned no device list while resolving the preferred physical device');
  return devices;
}

function normalizeDevice(device) {
  const properties = device?.properties || {};
  const hardware = properties.hardware || device?.hardwareProperties || {};
  const state = properties.state || device?.deviceProperties || {};
  const connection = properties.connection || device?.connectionProperties || {};
  return {
    // CoreDevice's top-level identifier is not the physical UDID used by
    // devicectl install/launch. Require the hardware field so a transport
    // record can never be mistaken for the target phone.
    identifier: typeof hardware.udid === 'string' ? hardware.udid.trim() : '',
    model: typeof hardware.marketingName === 'string' ? hardware.marketingName.trim() : '',
    productType: typeof hardware.productType === 'string' ? hardware.productType.trim() : '',
    deviceClass: typeof hardware.deviceType === 'string' ? hardware.deviceType.trim().toLowerCase() : '',
    reality: typeof hardware.reality === 'string' ? hardware.reality.trim().toLowerCase() : '',
    name: typeof state.name === 'string' ? state.name.trim() : '',
    // Xcode 16.3 exposes CoreDevice's tunnel state as `tunnelState`; newer
    // devicectl JSON uses `connection.state`. Keep the legacy connected state
    // explicit so a merely paired phone is never treated as live.
    connectionState: typeof connection.state === 'string'
      ? connection.state.trim()
      : typeof connection.tunnelState === 'string'
        ? connection.tunnelState.trim()
        : '',
    pairingState: typeof connection.pairingState === 'string' ? connection.pairingState.trim() : '',
  };
}

function exactPhysicalIPhone(device) {
  return Boolean(device.identifier)
    && IDENTIFIER_RE.test(device.identifier)
    && device.reality === 'physical'
    && device.deviceClass === 'iphone';
}

async function listDevices({ productType, all = false, runCapture }) {
  const args = ['devicectl', 'list', 'devices'];
  if (!all) {
    // Product type is a stable exact model identifier, while marketing names
    // can vary by locale. Match both CoreDevice JSON generations: Xcode 16.3
    // emits hardwareProperties; newer Xcode emits properties.hardware.
    if (typeof productType !== 'string' || !/^[A-Za-z0-9]+,[0-9]+$/.test(productType)) {
      block('project-preferred iPhone product type is not a supported exact identifier');
    }
    const predicate = `hardwareProperties.productType == '${productType}' OR properties.hardware.productType == '${productType}'`;
    args.push('--filter', predicate);
  }
  args.push('--json-output', '-');
  const result = await runCapture('xcrun', args);
  if (!result?.ok) {
    block(`could not inspect physical devices while resolving the preferred iPhone: ${String(result?.stderr || result?.stdout || 'no diagnostic output').trim()}`, {
      command: 'xcrun',
      args,
      code: result?.code,
    });
  }
  return deviceRecords(parseJson(result.stdout)).map(normalizeDevice);
}

async function inspectDevice(identifier, runCapture) {
  const args = ['devicectl', 'device', 'info', 'details', '--device', identifier, '--json-output', '-'];
  const result = await runCapture('xcrun', args);
  if (!result?.ok) return null;
  const payload = parseJson(result.stdout);
  const device = normalizeDevice(payload?.result || {});
  return device.identifier === identifier ? device : null;
}

function availablePhysicalIPhone(device) {
  return exactPhysicalIPhone(device)
    && ['available', 'connected'].includes(device.connectionState)
    && device.pairingState === 'paired';
}

function preferredCandidates(devices, preferred) {
  return devices.filter((device) => exactPhysicalIPhone(device)
    && device.model === preferred.model
    && device.productType === preferred.productType);
}

function fallbackCandidates(devices) {
  return devices
    .filter((device) => availablePhysicalIPhone(device))
    .sort((left, right) => `${left.model}\0${left.name}\0${left.identifier}`.localeCompare(
      `${right.model}\0${right.name}\0${right.identifier}`,
    ));
}

function selectionResult(profileInfo, device, selectionMode, details = {}) {
  const preferred = profileInfo.profile.selection.preferredDevice;
  return {
    command: 'apple physical-device resolve',
    status: selectionMode === 'fallback' ? 'degraded' : 'passed',
    profilePath: profileInfo.profilePath,
    logicalRef: preferred.logicalRef,
    model: device.model,
    productType: device.productType,
    deviceClass: device.deviceClass,
    identifier: device.identifier,
    selectionMode,
    connectionState: device.connectionState,
    pairingState: device.pairingState,
    ...details,
  };
}

function simulatorFallbackResult(profileInfo, preferred) {
  return {
    command: 'apple physical-device resolve',
    status: 'degraded',
    profilePath: profileInfo.profilePath,
    logicalRef: preferred.logicalRef,
    model: preferred.model,
    productType: preferred.productType,
    selectionMode: 'fallback-simulator',
    fallbackDestination: 'simulator',
    preferredModel: preferred.model,
    preferredLogicalRef: preferred.logicalRef,
    fallbackReason: `project-preferred ${preferred.model} is unavailable and no connected physical iPhone is available; use the Simulator verification lane`,
  };
}

export async function resolvePreferredIosPhysicalDevice({
  repoPath,
  profilePath,
  requestedIdentifier,
  allowNonPreferredDevice = false,
  required = false,
  runCapture = defaultRunCapture,
  verificationContext,
} = {}) {
  const verification = verificationContext === undefined ? null : planAppleVerification(verificationContext);
  if (verification && !verification.preflight.inspectPhysicalDevice) {
    return {
      command: 'apple physical-device resolve',
      status: 'not-required',
      selectionMode: 'verification-does-not-require-physical',
      verification,
    };
  }
  const profileInfo = await loadIosPhysicalDeviceProfile({ repoPath, profilePath, required });
  if (!profileInfo) return null;
  const preferred = profileInfo.profile.selection.preferredDevice;
  const preferredMatches = preferredCandidates(await listDevices({ productType: preferred.productType, runCapture }), preferred);
  let preferredDevices = preferredMatches.filter((device) => availablePhysicalIPhone(device));
  if (preferredDevices.length === 0) {
    // CoreDevice's filtered listing can report a paired preferred phone as
    // disconnected while its exact-device details endpoint reports it live.
    // Revalidate only the project's matching preferred identities before
    // deciding to fall back to another phone or the Simulator.
    const detailedMatches = [];
    for (const candidate of preferredMatches) {
      if (candidate.pairingState !== 'paired') continue;
      const detailed = await inspectDevice(candidate.identifier, runCapture);
      if (detailed
        && exactPhysicalIPhone(detailed)
        && detailed.model === preferred.model
        && detailed.productType === preferred.productType
        && availablePhysicalIPhone(detailed)) {
        detailedMatches.push(detailed);
      }
    }
    if (detailedMatches.length > 0) preferredDevices = detailedMatches;
  }

  if (requestedIdentifier && !IDENTIFIER_RE.test(requestedIdentifier)) {
    block('requested physical-device identifier is not exact');
  }
  const selectedPreferred = requestedIdentifier
    ? preferredDevices.find((device) => device.identifier === requestedIdentifier)
    : null;
  if (selectedPreferred) return selectionResult(profileInfo, selectedPreferred, 'preferred');
  const requestedPreferred = requestedIdentifier
    ? preferredMatches.find((device) => device.identifier === requestedIdentifier)
    : null;
  if (requestedIdentifier && requestedPreferred && !selectedPreferred) {
    block(`requested project-preferred ${preferred.model} is unavailable; refusing to select a different device`, {
      requestedIdentifier,
      preferredModel: preferred.model,
      preferredLogicalRef: preferred.logicalRef,
    });
  }
  if (requestedIdentifier && !allowNonPreferredDevice && !requestedPreferred) {
    block(`requested physical device is not the project-preferred ${preferred.model}; an explicit non-preferred-device request is required`, {
      requestedIdentifier,
      preferredModel: preferred.model,
      preferredLogicalRef: preferred.logicalRef,
    });
  }

  if (requestedIdentifier && allowNonPreferredDevice) {
    const selected = (await listDevices({ all: true, runCapture }))
      .find((device) => device.identifier === requestedIdentifier);
    if (!selected || !availablePhysicalIPhone(selected)) {
      block('explicit physical-device override did not resolve to an available paired physical iPhone', { requestedIdentifier });
    }
    return selectionResult(profileInfo, selected, 'explicit-nonpreferred');
  }
  if (preferredDevices.length > 1) {
    block(`multiple project-preferred ${preferred.model} devices are visible; physical-device execution is ambiguous`, {
      preferredModel: preferred.model,
      preferredLogicalRef: preferred.logicalRef,
      matchingCount: preferredDevices.length,
    });
  }
  if (preferredDevices.length === 0) {
    const selection = profileInfo.profile.selection;
    // A model-filtered CoreDevice listing can transiently report a paired,
    // connected preferred phone as disconnected. Before honoring the
    // fallback policy, refresh from one full device snapshot and re-evaluate
    // the preferred identity in that same snapshot.
    const allDevices = await listDevices({ all: true, runCapture });
    const refreshedPreferredDevices = preferredCandidates(allDevices, preferred)
      .filter((device) => availablePhysicalIPhone(device));
    if (refreshedPreferredDevices.length > 1) {
      block(`multiple project-preferred ${preferred.model} devices are visible; physical-device execution is ambiguous`, {
        preferredModel: preferred.model,
        preferredLogicalRef: preferred.logicalRef,
        matchingCount: refreshedPreferredDevices.length,
      });
    }
    if (refreshedPreferredDevices.length === 1) {
      const refreshedPreferred = refreshedPreferredDevices[0];
      if (requestedIdentifier && !allowNonPreferredDevice && requestedIdentifier !== refreshedPreferred.identifier) {
        block(`requested physical device is not the project-preferred ${preferred.model}; an explicit non-preferred-device request is required`, {
          requestedIdentifier,
          preferredModel: preferred.model,
          preferredLogicalRef: preferred.logicalRef,
        });
      }
      return selectionResult(profileInfo, refreshedPreferred, 'preferred');
    }
    if (selection.mode !== 'preferred-first') {
      block(`project-preferred ${preferred.model} is unavailable; physical-device execution is blocked`, {
        preferredModel: preferred.model,
        preferredLogicalRef: preferred.logicalRef,
      });
    }
    const candidates = fallbackCandidates(allDevices);
    const selectedFallback = candidates[0];
    if (!selectedFallback) {
      if (verification?.physicalRequired) {
        return {
          command: 'apple physical-device resolve',
          status: 'deferred',
          selectionMode: 'required-physical-unavailable',
          logicalRef: preferred.logicalRef,
          reason: 'No eligible connected physical iPhone; retain hardware/distribution evidence as unverified and continue independent work.',
          verification,
        };
      }
      if (selection.whenUnavailable === 'fallback-to-available-physical-iphone-or-simulator') {
        return simulatorFallbackResult(profileInfo, preferred);
      }
      block(`project-preferred ${preferred.model} is unavailable and no connected physical iPhone is available for fallback`, {
        preferredModel: preferred.model,
        preferredLogicalRef: preferred.logicalRef,
        fallbackPolicy: selection.whenUnavailable,
      });
    }
    return selectionResult(profileInfo, selectedFallback, 'fallback', {
      preferredModel: preferred.model,
      preferredLogicalRef: preferred.logicalRef,
      fallbackReason: `project-preferred ${preferred.model} is unavailable; selected the first available connected physical iPhone`,
    });
  }
  return selectionResult(profileInfo, preferredDevices[0], 'preferred');
}
