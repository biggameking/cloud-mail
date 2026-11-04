const PACKAGE_ID_RE = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;

export const ANDROID_DISPOSABLE_REASONS = [
  'clean-device-state',
  'destructive-device-state',
  'identity-sensitive',
  'parallel-ui-worker',
];

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isExample(value) {
  return /replace[-_ ]|(^|\.)example(\.|$)|android-00/i.test(String(value || ''));
}

function addIssue(issues, path, message) {
  issues.push({ path, message });
}

function exact(issues, path, actual, expected) {
  if (actual !== expected) addIssue(issues, path, `must equal ${expected}`);
}

function validatePackageId(issues, path, value) {
  if (!nonEmpty(value) || !PACKAGE_ID_RE.test(value)) {
    addIssue(issues, path, 'must be an exact Android package/application identifier');
  } else if (isExample(value)) {
    addIssue(issues, path, 'must replace the template example with a project identifier');
  }
}

function abiFromSystemImage(value) {
  const parts = String(value || '').split(';');
  return parts.length === 4 && parts[0] === 'system-images' ? parts[3] : '';
}

export function validateAndroidEmulatorProfile(profile) {
  const issues = [];
  if (!isRecord(profile)) return { valid: false, issues: [{ path: '$', message: 'must be a JSON object' }] };
  if (profile.schemaVersion !== 1) addIssue(issues, 'schemaVersion', 'must equal 1');
  if (!nonEmpty(profile.projectId) || isExample(profile.projectId)) addIssue(issues, 'projectId', 'must be a stable project identifier');
  if (!['managed', 'project-owned'].includes(profile.configurationStatus)) {
    addIssue(issues, 'configurationStatus', 'must be managed or project-owned');
  }

  const emulator = profile.emulator;
  if (!isRecord(emulator)) return { valid: false, issues: [...issues, { path: 'emulator', message: 'must be an object' }] };
  exact(issues, 'emulator.steadyState', emulator.steadyState, 'one-persistent-project-avd');

  const selector = emulator.selector;
  if (!isRecord(selector)) addIssue(issues, 'emulator.selector', 'must be an object');
  else {
    for (const key of ['avdName', 'deviceId', 'systemImage', 'abi']) {
      if (!nonEmpty(selector[key]) || isExample(selector[key])) addIssue(issues, `emulator.selector.${key}`, 'must be an exact non-template value');
    }
    if (nonEmpty(selector.systemImage) && !/^system-images;android-\d+;[A-Za-z0-9_.-]+;[A-Za-z0-9_.-]+$/.test(selector.systemImage)) {
      addIssue(issues, 'emulator.selector.systemImage', 'must be an installed system-images package identifier');
    }
    if (selector.abi && abiFromSystemImage(selector.systemImage) && selector.abi !== abiFromSystemImage(selector.systemImage)) {
      addIssue(issues, 'emulator.selector.abi', 'must match the ABI segment of systemImage');
    }
  }

  const targeting = emulator.targeting;
  if (!isRecord(targeting)) addIssue(issues, 'emulator.targeting', 'must be an object');
  else {
    exact(issues, 'emulator.targeting.serialResolution', targeting.serialResolution, 'adb-serial-to-avd-name-readback');
    exact(issues, 'emulator.targeting.adbScope', targeting.adbScope, 'exact-serial-only');
    exact(issues, 'emulator.targeting.connectedTestScope', targeting.connectedTestScope, 'one-proven-device-only');
  }

  const manual = emulator.manualAcceptance;
  if (!isRecord(manual)) addIssue(issues, 'emulator.manualAcceptance', 'must be an object');
  else {
    validatePackageId(issues, 'emulator.manualAcceptance.applicationId', manual.applicationId);
    if (!nonEmpty(manual.variant) || isExample(manual.variant)) addIssue(issues, 'emulator.manualAcceptance.variant', 'must name the exact development variant');
    if (manual.preserveAppData !== true) addIssue(issues, 'emulator.manualAcceptance.preserveAppData', 'must equal true');
  }

  const automation = emulator.automation;
  if (!isRecord(automation)) addIssue(issues, 'emulator.automation', 'must be an object');
  else {
    validatePackageId(issues, 'emulator.automation.applicationId', automation.applicationId);
    exact(issues, 'emulator.automation.mutationScope', automation.mutationScope, 'app-data-and-project-packages-only');
    if (automation.parallelUiWorkers !== 1) addIssue(issues, 'emulator.automation.parallelUiWorkers', 'must equal 1 on the persistent AVD');
    if (!Array.isArray(automation.testPackageIds) || automation.testPackageIds.length === 0) {
      addIssue(issues, 'emulator.automation.testPackageIds', 'must contain every exact test/instrumentation package');
    } else automation.testPackageIds.forEach((value, index) => validatePackageId(issues, `emulator.automation.testPackageIds[${index}]`, value));
  }
  if (manual?.applicationId && automation?.applicationId && manual.applicationId === automation.applicationId) {
    addIssue(issues, 'emulator.automation.applicationId', 'must differ from the state-preserving manual application ID');
  }

  const auth = emulator.authenticationState;
  if (!isRecord(auth)) addIssue(issues, 'emulator.authenticationState', 'must be an object');
  else {
    const app = auth.appTestSession;
    if (!isRecord(app)) addIssue(issues, 'emulator.authenticationState.appTestSession', 'must be an object');
    else {
      exact(issues, 'emulator.authenticationState.appTestSession.manualApp', app.manualApp, 'preserve-on-persistent-avd');
      exact(issues, 'emulator.authenticationState.appTestSession.automationApp', app.automationApp, 'project-auth-bootstrap-or-bounded-ui-login');
      exact(issues, 'emulator.authenticationState.appTestSession.credentialMaterial', app.credentialMaterial, 'secure-reference-only');
      exact(issues, 'emulator.authenticationState.appTestSession.sessionPropagation', app.sessionPropagation, 'never-copy-tokens-or-account-storage');
    }
    const account = auth.googleAccount;
    if (!isRecord(account)) addIssue(issues, 'emulator.authenticationState.googleAccount', 'must be an object');
    else {
      if (!['when-applicable', 'required', 'not-applicable'].includes(account.mode)) addIssue(issues, 'emulator.authenticationState.googleAccount.mode', 'must be when-applicable, required, or not-applicable');
      exact(issues, 'emulator.authenticationState.googleAccount.role', account.role, 'dedicated-test-account');
      exact(issues, 'emulator.authenticationState.googleAccount.persistence', account.persistence, 'exact-avd');
      exact(issues, 'emulator.authenticationState.googleAccount.credentialMaterial', account.credentialMaterial, 'not-in-profile');
      exact(issues, 'emulator.authenticationState.googleAccount.sessionPropagation', account.sessionPropagation, 'never-export-or-clone');
      exact(issues, 'emulator.authenticationState.googleAccount.userPresence', account.userPresence, 'first-sign-in-consent-2fa-and-recovery');
    }
  }

  const allowlist = emulator.packageAllowlist;
  if (!Array.isArray(allowlist) || allowlist.length === 0) addIssue(issues, 'emulator.packageAllowlist', 'must list every project-owned third-party package');
  else {
    const roles = new Set(['manual-app', 'automation-app', 'test-package', 'companion']);
    const seen = new Set();
    allowlist.forEach((entry, index) => {
      const base = `emulator.packageAllowlist[${index}]`;
      if (!isRecord(entry)) return addIssue(issues, base, 'must be an object');
      validatePackageId(issues, `${base}.packageId`, entry.packageId);
      if (!roles.has(entry.role)) addIssue(issues, `${base}.role`, 'must be manual-app, automation-app, test-package, or companion');
      if (seen.has(entry.packageId)) addIssue(issues, `${base}.packageId`, 'must not be duplicated');
      seen.add(entry.packageId);
    });
    const has = (packageId, role) => allowlist.some((entry) => entry?.packageId === packageId && entry?.role === role);
    if (manual?.applicationId && !has(manual.applicationId, 'manual-app')) addIssue(issues, 'emulator.packageAllowlist', 'must include the manual application with role manual-app');
    if (automation?.applicationId && !has(automation.applicationId, 'automation-app')) addIssue(issues, 'emulator.packageAllowlist', 'must include the automation application with role automation-app');
    for (const packageId of automation?.testPackageIds || []) {
      if (!has(packageId, 'test-package')) addIssue(issues, 'emulator.packageAllowlist', `must include ${packageId} with role test-package`);
    }
  }

  const disposable = emulator.disposableDeviceRequiredFor;
  if (!Array.isArray(disposable)) addIssue(issues, 'emulator.disposableDeviceRequiredFor', 'must be an array');
  else for (const reason of ANDROID_DISPOSABLE_REASONS) {
    if (!disposable.includes(reason)) addIssue(issues, 'emulator.disposableDeviceRequiredFor', `must include ${reason}`);
  }
  return { valid: issues.length === 0, issues };
}

export function summarizeAndroidEmulatorProfile(profile) {
  const validation = validateAndroidEmulatorProfile(profile);
  return {
    valid: validation.valid,
    projectId: profile?.projectId || null,
    avdName: profile?.emulator?.selector?.avdName || null,
    deviceId: profile?.emulator?.selector?.deviceId || null,
    systemImage: profile?.emulator?.selector?.systemImage || null,
    abi: profile?.emulator?.selector?.abi || null,
    manualApplicationId: profile?.emulator?.manualAcceptance?.applicationId || null,
    automationApplicationId: profile?.emulator?.automation?.applicationId || null,
    packageAllowlistCount: Array.isArray(profile?.emulator?.packageAllowlist) ? profile.emulator.packageAllowlist.length : 0,
    issues: validation.issues,
  };
}

export function androidEmulatorProfileAllowsAvd(profile, avdName) {
  const validation = validateAndroidEmulatorProfile(profile);
  if (!validation.valid) return { allowed: false, reason: 'Android Emulator profile is invalid', issues: validation.issues };
  const allowed = profile.emulator.selector.avdName === avdName;
  return { allowed, reason: allowed ? 'AVD matches the project profile' : 'AVD does not match the project profile', issues: [] };
}

export function androidEmulatorProfileAllowsDisposable(profile, { sourceAvdName, disposableAvdName, reason } = {}) {
  const validation = validateAndroidEmulatorProfile(profile);
  if (!validation.valid) return { allowed: false, reason: 'Android Emulator profile is invalid', issues: validation.issues };
  if (sourceAvdName !== profile.emulator.selector.avdName) return { allowed: false, reason: 'persistent source AVD does not match the project profile', issues: [] };
  if (!disposableAvdName || disposableAvdName === sourceAvdName) return { allowed: false, reason: 'disposable AVD must have a distinct exact name', issues: [] };
  if (!profile.emulator.disposableDeviceRequiredFor.includes(reason)) return { allowed: false, reason: `disposable reason ${reason || 'missing'} is not authorized`, issues: [] };
  return { allowed: true, reason: `disposable AVD is authorized for ${reason}`, issues: [] };
}

export function isSha256(value) {
  return SHA256_RE.test(String(value || ''));
}
