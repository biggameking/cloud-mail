import {
  iosSimulatorProfileAllowsDisposableLineage,
  iosSimulatorProfileAllowsFamily,
} from './ios-simulator-profile.mjs';

function denied(error, profileIssues = []) {
  return { allowed: false, error, profileIssues, deviceFamily: '', lineage: null };
}

function sameUdid(left, right) {
  return String(left || '').trim().toUpperCase() === String(right || '').trim().toUpperCase();
}

export function resolveSimulatorLeaseClaimPolicy({
  profile,
  devices = [],
  projectId = '',
  udid = '',
  sourceUdid = '',
  disposableReason = '',
} = {}) {
  const target = devices.find((device) => sameUdid(device.udid, udid) && device.isAvailable);
  if (!target) return denied(`available Simulator ${udid} was not found`);
  if (!['iphone', 'ipad'].includes(target.deviceFamily)) {
    return denied(`Simulator ${udid} has unknown device family`);
  }
  if (String(profile?.projectId || '').toLowerCase() !== String(projectId).toLowerCase()) {
    return denied('projectId does not match the project Simulator profile');
  }

  const disposableRequested = Boolean(sourceUdid || disposableReason);
  if (disposableRequested && !(sourceUdid && disposableReason)) {
    return denied('disposable lease claim requires both --source-udid and --disposable-reason');
  }
  if (disposableRequested) {
    const source = devices.find((device) => sameUdid(device.udid, sourceUdid) && device.isAvailable);
    if (!source) return denied(`persistent source Simulator ${sourceUdid} was not found`);
    const policy = iosSimulatorProfileAllowsDisposableLineage(profile, {
      sourceDevice: source,
      disposableDevice: target,
      disposableReason,
    });
    if (!policy.allowed) return denied(policy.reason, policy.issues);
    return { allowed: true, error: '', profileIssues: [], deviceFamily: target.deviceFamily, lineage: policy.lineage };
  }

  const policy = iosSimulatorProfileAllowsFamily(profile, target.deviceFamily, target);
  if (!policy.allowed) return denied(policy.reason, policy.issues);
  return { allowed: true, error: '', profileIssues: [], deviceFamily: target.deviceFamily, lineage: null };
}
