const BUNDLE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+$/;
const ACCOUNT_ROLE_RE = /^[a-z][a-z0-9-]*$/;

export const IOS_SINGLE_APP_INSTALLATION_MODE = 'single-canonical-app-replace';

export const REQUIRED_DISPOSABLE_REASONS = [
  'clean-device-state',
  'destructive-device-state',
  'identity-sensitive',
  'parallel-ui-worker',
];

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isExampleValue(value) {
  return /replace[-_ ]|(^|\.)example(\.|$)/i.test(String(value || ''));
}

function addIssue(issues, path, message) {
  issues.push({ path, message });
}

function validateBundleId(issues, path, value) {
  if (!nonEmptyString(value) || !BUNDLE_ID_RE.test(value)) {
    addIssue(issues, path, 'must be an exact reverse-DNS bundle identifier');
  } else if (isExampleValue(value)) {
    addIssue(issues, path, 'must replace the template example with the project bundle identifier');
  }
}

function uniqueBundleIds(values) {
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
}

function installationPolicyFor(profile) {
  return profile?.simulator?.installationPolicy;
}

export function canonicalizeIosSimulatorInstallation(profile) {
  if (!isRecord(profile) || !isRecord(profile.simulator)) return null;
  const manualBundleId = profile.simulator.manualAcceptance?.bundleId;
  const previousAutomationBundleId = profile.simulator.automation?.appBundleId;
  if (!nonEmptyString(manualBundleId) || !nonEmptyString(previousAutomationBundleId)) return null;

  const next = structuredClone(profile);
  next.simulator.automation = {
    ...(isRecord(next.simulator.automation) ? next.simulator.automation : {}),
    appBundleId: manualBundleId,
  };
  const existingPolicy = installationPolicyFor(next);
  const legacyBundleIds = uniqueBundleIds([
    previousAutomationBundleId,
    ...(Array.isArray(existingPolicy?.legacyBundleIds) ? existingPolicy.legacyBundleIds : []),
    `${manualBundleId}.automation`,
  ]).filter((bundleId) => bundleId !== manualBundleId);
  next.simulator.installationPolicy = {
    mode: IOS_SINGLE_APP_INSTALLATION_MODE,
    canonicalBundleId: manualBundleId,
    legacyBundleIds,
    replaceExisting: true,
    preserveAppData: true,
  };

  const allowlist = Array.isArray(next.simulator.bundleAllowlist) ? next.simulator.bundleAllowlist : [];
  const normalizedAllowlist = [];
  const seen = new Set();
  for (const entry of allowlist) {
    if (!isRecord(entry) || entry.bundleId === previousAutomationBundleId && entry.role === 'automation-app') continue;
    const bundleId = entry.bundleId === manualBundleId ? manualBundleId : entry.bundleId;
    if (!nonEmptyString(bundleId) || seen.has(bundleId)) continue;
    seen.add(bundleId);
    normalizedAllowlist.push({ ...entry, bundleId, ...(bundleId === manualBundleId ? { role: 'manual-app' } : {}) });
  }
  if (!seen.has(manualBundleId)) normalizedAllowlist.unshift({ bundleId: manualBundleId, role: 'manual-app' });
  next.simulator.bundleAllowlist = normalizedAllowlist;
  return next;
}

function requireExact(issues, path, value, expected) {
  if (value !== expected) addIssue(issues, path, `must equal ${expected}`);
}

function validateAuthenticationState(issues, authenticationState) {
  if (!isRecord(authenticationState)) {
    addIssue(issues, 'simulator.authenticationState', 'must be an object for schemaVersion 2');
    return;
  }

  const host = authenticationState.hostDeveloperAccount;
  if (!isRecord(host)) {
    addIssue(issues, 'simulator.authenticationState.hostDeveloperAccount', 'must be an object');
  } else {
    requireExact(issues, 'simulator.authenticationState.hostDeveloperAccount.purpose', host.purpose, 'xcode-signing-and-provider-administration-only');
    requireExact(issues, 'simulator.authenticationState.hostDeveloperAccount.simulatorSignIn', host.simulatorSignIn, 'prohibited');
    requireExact(issues, 'simulator.authenticationState.hostDeveloperAccount.credentialMaterial', host.credentialMaterial, 'not-in-profile');
  }

  const app = authenticationState.appTestSession;
  if (!isRecord(app)) {
    addIssue(issues, 'simulator.authenticationState.appTestSession', 'must be an object');
  } else {
    requireExact(issues, 'simulator.authenticationState.appTestSession.manualApp', app.manualApp, 'preserve-on-persistent-device');
    requireExact(issues, 'simulator.authenticationState.appTestSession.automationApp', app.automationApp, 'project-auth-bootstrap-or-bounded-ui-login');
    requireExact(issues, 'simulator.authenticationState.appTestSession.credentialMaterial', app.credentialMaterial, 'secure-reference-only');
    requireExact(issues, 'simulator.authenticationState.appTestSession.expiredSession', app.expiredSession, 'refresh-then-login');
    requireExact(issues, 'simulator.authenticationState.appTestSession.sessionPropagation', app.sessionPropagation, 'never-copy-tokens-or-keychain');
  }

  const simulatorAccount = authenticationState.simulatorAppleAccount;
  if (!isRecord(simulatorAccount)) {
    addIssue(issues, 'simulator.authenticationState.simulatorAppleAccount', 'must be an object');
  } else {
    requireExact(issues, 'simulator.authenticationState.simulatorAppleAccount.accountClass', simulatorAccount.accountClass, 'dedicated-standard-test-apple-account');
    if (!nonEmptyString(simulatorAccount.role) || !ACCOUNT_ROLE_RE.test(simulatorAccount.role) || isExampleValue(simulatorAccount.role)) {
      addIssue(issues, 'simulator.authenticationState.simulatorAppleAccount.role', 'must be a non-secret lowercase role such as qa-primary');
    }
    requireExact(issues, 'simulator.authenticationState.simulatorAppleAccount.persistence', simulatorAccount.persistence, 'exact-device');
    requireExact(issues, 'simulator.authenticationState.simulatorAppleAccount.credentialMaterial', simulatorAccount.credentialMaterial, 'not-in-profile');
    requireExact(issues, 'simulator.authenticationState.simulatorAppleAccount.sessionPropagation', simulatorAccount.sessionPropagation, 'never-export-or-clone');
    requireExact(issues, 'simulator.authenticationState.simulatorAppleAccount.userPresence', simulatorAccount.userPresence, 'first-sign-in-2fa-consent-and-recovery');
  }

  const storeKit = authenticationState.storeKitSandbox;
  if (!isRecord(storeKit)) {
    addIssue(issues, 'simulator.authenticationState.storeKitSandbox', 'must be an object');
  } else {
    if (!['when-applicable', 'required', 'not-applicable'].includes(storeKit.mode)) {
      addIssue(issues, 'simulator.authenticationState.storeKitSandbox.mode', 'must be when-applicable, required, or not-applicable');
    }
    requireExact(issues, 'simulator.authenticationState.storeKitSandbox.accountClass', storeKit.accountClass, 'sandbox-apple-account');
    requireExact(issues, 'simulator.authenticationState.storeKitSandbox.purpose', storeKit.purpose, 'storekit-and-apple-pay-sandbox-only');
    requireExact(issues, 'simulator.authenticationState.storeKitSandbox.deviceICloudSignIn', storeKit.deviceICloudSignIn, 'prohibited');
    requireExact(issues, 'simulator.authenticationState.storeKitSandbox.credentialMaterial', storeKit.credentialMaterial, 'not-in-profile');
  }
}

export function validateIosSimulatorProfile(profile) {
  const issues = [];
  const warnings = [];
  if (!isRecord(profile)) return { valid: false, issues: [{ path: '$', message: 'must be a JSON object' }], warnings };
  const addWarning = (path, message) => warnings.push({ path, message });

  if (![1, 2, 3].includes(profile.schemaVersion)) addIssue(issues, 'schemaVersion', 'must equal 1, 2, or 3');
  if (!nonEmptyString(profile.projectId) || isExampleValue(profile.projectId)) addIssue(issues, 'projectId', 'must be a stable project identifier, not a template placeholder');

  const simulator = profile.simulator;
  if (!isRecord(simulator)) {
    addIssue(issues, 'simulator', 'must be an object');
    return { valid: false, issues };
  }

  const validateSelector = (selector, selectorPath) => {
    if (!isRecord(selector)) addIssue(issues, selectorPath, 'must be an object');
    else {
      if (!nonEmptyString(selector.name) || isExampleValue(selector.name)) addIssue(issues, `${selectorPath}.name`, 'must name the project device, not a template placeholder');
      if (!nonEmptyString(selector.runtime) || isExampleValue(selector.runtime)) addIssue(issues, `${selectorPath}.runtime`, 'must name the Simulator runtime, not a template placeholder');
      if (typeof selector.udid === 'string' && selector.udid !== '') {
        addIssue(issues, `${selectorPath}.udid`, 'must not pin a machine-local UDID in the shared profile; resolve the exact device per machine by name and runtime (UDIDs differ across devices)');
      }
    }
  };
  const validateLegacySelector = (selector, selectorPath) => {
    if (!isRecord(selector)) addIssue(issues, selectorPath, 'must be an object');
    else {
      if (!nonEmptyString(selector.name) || isExampleValue(selector.name)) addIssue(issues, `${selectorPath}.name`, 'must name the project device, not a template placeholder');
      if (!nonEmptyString(selector.runtime) || isExampleValue(selector.runtime)) addIssue(issues, `${selectorPath}.runtime`, 'must name the Simulator runtime, not a template placeholder');
    }
  };
  if (profile.schemaVersion === 3) {
    if (simulator.steadyState !== 'one-persistent-device-per-family') {
      addIssue(issues, 'simulator.steadyState', 'must equal one-persistent-device-per-family');
    }
    if (!isRecord(simulator.deviceSelectors)) {
      addIssue(issues, 'simulator.deviceSelectors', 'must define project device families');
    } else {
      for (const key of Object.keys(simulator.deviceSelectors)) {
        if (!['iphone', 'ipad'].includes(key)) addIssue(issues, `simulator.deviceSelectors.${key}`, 'only iphone and ipad device families are allowed');
      }
      const iphone = simulator.deviceSelectors.iphone;
      if (!isRecord(iphone) || iphone.enabled !== true) addIssue(issues, 'simulator.deviceSelectors.iphone.enabled', 'must equal true');
      else validateSelector(iphone, 'simulator.deviceSelectors.iphone');
      const ipad = simulator.deviceSelectors.ipad;
      if (ipad !== undefined) {
        if (!isRecord(ipad) || typeof ipad.enabled !== 'boolean') addIssue(issues, 'simulator.deviceSelectors.ipad.enabled', 'must be a boolean');
        else if (ipad.enabled) validateSelector(ipad, 'simulator.deviceSelectors.ipad');
      }
    }
  } else {
    if (simulator.steadyState !== 'one-persistent-device') {
      addIssue(issues, 'simulator.steadyState', 'must equal one-persistent-device');
    }
    validateLegacySelector(simulator.deviceSelector, 'simulator.deviceSelector');
    if (typeof simulator.deviceSelector?.udid === 'string' && simulator.deviceSelector.udid !== '') {
      addWarning('simulator.deviceSelector.udid', 'profile pins a machine-local UDID; UDIDs differ across machines and this value will not match synced clones. Migrate to schema v3 and resolve the UDID per machine by name and runtime.');
    }
  }

  const manual = simulator.manualAcceptance;
  if (!isRecord(manual)) addIssue(issues, 'simulator.manualAcceptance', 'must be an object');
  else {
    validateBundleId(issues, 'simulator.manualAcceptance.bundleId', manual.bundleId);
    if (!nonEmptyString(manual.scheme) || isExampleValue(manual.scheme)) addIssue(issues, 'simulator.manualAcceptance.scheme', 'must name the manual acceptance scheme, not a template placeholder');
    if (manual.preserveAppData !== true) addIssue(issues, 'simulator.manualAcceptance.preserveAppData', 'must equal true');
  }

  const automation = simulator.automation;
  if (!isRecord(automation)) addIssue(issues, 'simulator.automation', 'must be an object');
  else {
    validateBundleId(issues, 'simulator.automation.appBundleId', automation.appBundleId);
    if (!nonEmptyString(automation.scheme) || isExampleValue(automation.scheme)) addIssue(issues, 'simulator.automation.scheme', 'must name the automation scheme, not a template placeholder');
    if (automation.destination !== 'same-device') addIssue(issues, 'simulator.automation.destination', 'must equal same-device');
    if (automation.mutationScope !== 'app-container-only') addIssue(issues, 'simulator.automation.mutationScope', 'must equal app-container-only');
    if (automation.parallelUiWorkers !== 1) addIssue(issues, 'simulator.automation.parallelUiWorkers', 'must equal 1 on the persistent device');
    if (!Array.isArray(automation.runnerBundleIds)) {
      addIssue(issues, 'simulator.automation.runnerBundleIds', 'must contain every exact UI-test runner bundle identifier');
    } else {
      automation.runnerBundleIds.forEach((bundleId, index) => validateBundleId(issues, `simulator.automation.runnerBundleIds[${index}]`, bundleId));
    }
  }

  if (profile.schemaVersion === 3 && manual?.bundleId && automation?.appBundleId && manual.bundleId !== automation.appBundleId) {
    addIssue(issues, 'simulator.automation.appBundleId', 'must equal the canonical manual acceptance bundle identifier for schema v3');
  }

  if (profile.schemaVersion === 3) {
    const installationPolicy = simulator.installationPolicy;
    if (!isRecord(installationPolicy)) {
      addIssue(issues, 'simulator.installationPolicy', 'must define the single canonical App replacement policy for schema v3');
    } else {
      requireExact(issues, 'simulator.installationPolicy.mode', installationPolicy.mode, IOS_SINGLE_APP_INSTALLATION_MODE);
      validateBundleId(issues, 'simulator.installationPolicy.canonicalBundleId', installationPolicy.canonicalBundleId);
      if (manual?.bundleId && installationPolicy.canonicalBundleId !== manual.bundleId) {
        addIssue(issues, 'simulator.installationPolicy.canonicalBundleId', 'must equal simulator.manualAcceptance.bundleId');
      }
      if (automation?.appBundleId && installationPolicy.canonicalBundleId !== automation.appBundleId) {
        addIssue(issues, 'simulator.installationPolicy.canonicalBundleId', 'must equal simulator.automation.appBundleId');
      }
      if (!Array.isArray(installationPolicy.legacyBundleIds)) {
        addIssue(issues, 'simulator.installationPolicy.legacyBundleIds', 'must be an array of known old App bundle identifiers');
      } else {
        const seenLegacy = new Set();
        installationPolicy.legacyBundleIds.forEach((bundleId, index) => {
          validateBundleId(issues, `simulator.installationPolicy.legacyBundleIds[${index}]`, bundleId);
          if (seenLegacy.has(bundleId)) addIssue(issues, `simulator.installationPolicy.legacyBundleIds[${index}]`, 'must not be duplicated');
          if (bundleId === installationPolicy.canonicalBundleId) addIssue(issues, `simulator.installationPolicy.legacyBundleIds[${index}]`, 'must not equal the canonical bundle identifier');
          seenLegacy.add(bundleId);
        });
      }
      if (installationPolicy.replaceExisting !== true) addIssue(issues, 'simulator.installationPolicy.replaceExisting', 'must equal true');
      if (installationPolicy.preserveAppData !== true) addIssue(issues, 'simulator.installationPolicy.preserveAppData', 'must equal true');
    }
  }

  if (profile.schemaVersion >= 2) {
    validateAuthenticationState(issues, simulator.authenticationState);
  }

  const allowlist = simulator.bundleAllowlist;
  if (!Array.isArray(allowlist) || allowlist.length === 0) {
    addIssue(issues, 'simulator.bundleAllowlist', 'must list every project-owned app, runner, widget, and extension installed on the device');
  } else {
    const seen = new Set();
    const allowedRoles = profile.schemaVersion === 3
      ? new Set(['manual-app', 'ui-test-runner', 'extension'])
      : new Set(['manual-app', 'automation-app', 'ui-test-runner', 'extension']);
    allowlist.forEach((entry, index) => {
      const entryPath = `simulator.bundleAllowlist[${index}]`;
      if (!isRecord(entry)) {
        addIssue(issues, entryPath, 'must be an object');
        return;
      }
      validateBundleId(issues, `${entryPath}.bundleId`, entry.bundleId);
      if (!allowedRoles.has(entry.role)) {
        addIssue(issues, `${entryPath}.role`, profile.schemaVersion === 3
          ? 'must be manual-app, ui-test-runner, or extension; schema v3 has one formal App'
          : 'must be manual-app, automation-app, ui-test-runner, or extension');
      }
      if (seen.has(entry.bundleId)) addIssue(issues, `${entryPath}.bundleId`, 'must not be duplicated');
      seen.add(entry.bundleId);
    });

    const hasRole = (bundleId, role) => allowlist.some((entry) => entry?.bundleId === bundleId && entry?.role === role);
    if (profile.schemaVersion === 3 && Array.isArray(installationPolicyFor(profile)?.legacyBundleIds)) {
      for (const legacyBundleId of installationPolicyFor(profile).legacyBundleIds) {
        if (seen.has(legacyBundleId)) {
          addIssue(issues, 'simulator.bundleAllowlist', `must not include legacy formal App alias ${legacyBundleId}`);
        }
      }
    }
    if (manual?.bundleId && !hasRole(manual.bundleId, 'manual-app')) {
      addIssue(issues, 'simulator.bundleAllowlist', 'must include the manual acceptance bundle with role manual-app');
    }
    if (profile.schemaVersion !== 3 && automation?.appBundleId && !hasRole(automation.appBundleId, 'automation-app')) {
      addIssue(issues, 'simulator.bundleAllowlist', 'must include the automation bundle with role automation-app');
    }
    for (const runner of automation?.runnerBundleIds || []) {
      if (!hasRole(runner, 'ui-test-runner')) {
        addIssue(issues, 'simulator.bundleAllowlist', `must include runner ${runner} with role ui-test-runner`);
      }
    }
    for (const entry of allowlist.filter((entry) => entry?.role === 'ui-test-runner')) {
      if (!automation?.runnerBundleIds?.includes(entry.bundleId)) {
        addIssue(issues, 'simulator.automation.runnerBundleIds', `must declare allowlisted UI-test runner ${entry.bundleId}`);
      }
    }
  }

  const exceptions = simulator.disposableDeviceRequiredFor;
  if (!Array.isArray(exceptions)) addIssue(issues, 'simulator.disposableDeviceRequiredFor', 'must be an array');
  else {
    for (const reason of REQUIRED_DISPOSABLE_REASONS) {
      if (!exceptions.includes(reason)) addIssue(issues, 'simulator.disposableDeviceRequiredFor', `must include ${reason}`);
    }
  }

  return { valid: issues.length === 0, issues, warnings };
}

export function summarizeIosSimulatorProfile(profile) {
  const result = validateIosSimulatorProfile(profile);
  return {
    valid: result.valid,
    projectId: profile?.projectId || null,
    device: profile?.schemaVersion === 3 ? null : (profile?.simulator?.deviceSelector || null),
    devicesByFamily: profile?.schemaVersion === 3 ? (profile?.simulator?.deviceSelectors || null) : null,
    manualBundleId: profile?.simulator?.manualAcceptance?.bundleId || null,
    automationBundleId: profile?.simulator?.automation?.appBundleId || null,
    automationDestination: profile?.simulator?.automation?.destination || null,
    installationMode: profile?.simulator?.installationPolicy?.mode || null,
    canonicalBundleId: profile?.simulator?.installationPolicy?.canonicalBundleId
      || profile?.simulator?.manualAcceptance?.bundleId || null,
    legacyBundleIds: Array.isArray(profile?.simulator?.installationPolicy?.legacyBundleIds)
      ? profile.simulator.installationPolicy.legacyBundleIds
      : [],
    authenticationPolicy: profile?.schemaVersion >= 2 ? 'managed' : 'legacy-unmanaged',
    authenticationMigrationRequired: profile?.schemaVersion === 1,
    simulatorAppleAccountRole: profile?.simulator?.authenticationState?.simulatorAppleAccount?.role || null,
    storeKitSandboxMode: profile?.simulator?.authenticationState?.storeKitSandbox?.mode || null,
    bundleAllowlistCount: Array.isArray(profile?.simulator?.bundleAllowlist) ? profile.simulator.bundleAllowlist.length : 0,
    issues: result.issues,
    warnings: result.warnings || [],
  };
}

export function iosSimulatorProfileAllowsFamily(profile, deviceFamily, device = null) {
  const validation = validateIosSimulatorProfile(profile);
  if (!validation.valid) return { allowed: false, reason: 'iOS Simulator profile is invalid or still needs configuration', issues: validation.issues };
  if (!['iphone', 'ipad'].includes(deviceFamily)) return { allowed: false, reason: 'device family is unknown', issues: [] };
  if (profile.schemaVersion === 3) {
    const selector = profile.simulator.deviceSelectors?.[deviceFamily];
    const enabled = selector?.enabled === true;
    if (!enabled) return { allowed: false, reason: `${deviceFamily} family is disabled in the project profile`, issues: [] };
    if (device && (selector.name !== device.name
      || normalizedRuntimeIdentity(selector.runtime) !== normalizedRuntimeIdentity(device.runtime))) {
      return { allowed: false, reason: `${deviceFamily} Simulator does not match the exact project profile selector`, issues: [] };
    }
    return { allowed: true, reason: `${deviceFamily} family is enabled`, issues: [] };
  }
  const legacyFamily = /^ipad(?:\s|$)/i.test(profile.simulator.deviceSelector?.name || '') ? 'ipad' : 'iphone';
  const selectorMatches = !device || (profile.simulator.deviceSelector.name === device.name
    && normalizedRuntimeIdentity(profile.simulator.deviceSelector.runtime) === normalizedRuntimeIdentity(device.runtime));
  return {
    allowed: legacyFamily === deviceFamily && selectorMatches,
    reason: legacyFamily === deviceFamily && selectorMatches
      ? `legacy profile maps its single persistent slot to ${legacyFamily}`
      : `legacy profile exposes only its ${legacyFamily} persistent slot`,
    issues: [],
  };
}

function normalizedRuntimeIdentity(value) {
  return String(value || '')
    .replace(/^.*\.SimRuntime\./, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
}

function selectorForFamily(profile, deviceFamily) {
  if (profile.schemaVersion === 3) return profile.simulator.deviceSelectors?.[deviceFamily] || null;
  const selector = profile.simulator.deviceSelector || null;
  const legacyFamily = /^ipad(?:\s|$)/i.test(selector?.name || '') ? 'ipad' : 'iphone';
  return legacyFamily === deviceFamily ? selector : null;
}

export function iosSimulatorProfileAllowsDisposableLineage(
  profile,
  { sourceDevice, disposableDevice, disposableReason } = {},
) {
  const validation = validateIosSimulatorProfile(profile);
  if (!validation.valid) {
    return { allowed: false, reason: 'iOS Simulator profile is invalid or still needs configuration', issues: validation.issues };
  }
  const sourceFamily = sourceDevice?.deviceFamily;
  if (!['iphone', 'ipad'].includes(sourceFamily) || disposableDevice?.deviceFamily !== sourceFamily) {
    return { allowed: false, reason: 'disposable Simulator family must match its persistent source', issues: [] };
  }
  if (!profile.simulator.disposableDeviceRequiredFor.includes(disposableReason)) {
    return { allowed: false, reason: `disposable reason ${disposableReason || 'missing'} is not authorized by the project profile`, issues: [] };
  }
  if (!sourceDevice?.udid || !disposableDevice?.udid || sourceDevice.udid === disposableDevice.udid) {
    return { allowed: false, reason: 'disposable Simulator must have a distinct exact UDID', issues: [] };
  }
  const selector = selectorForFamily(profile, sourceFamily);
  if (!selector || (profile.schemaVersion === 3 && selector.enabled !== true)) {
    return { allowed: false, reason: `${sourceFamily} family is disabled in the project profile`, issues: [] };
  }
  if (selector.name !== sourceDevice.name
    || normalizedRuntimeIdentity(selector.runtime) !== normalizedRuntimeIdentity(sourceDevice.runtime)
    || (selector.udid && selector.udid !== sourceDevice.udid)) {
    return { allowed: false, reason: 'persistent source Simulator does not match the exact project profile selector', issues: [] };
  }
  if (!sourceDevice.deviceTypeIdentifier
    || sourceDevice.deviceTypeIdentifier !== disposableDevice.deviceTypeIdentifier
    || normalizedRuntimeIdentity(sourceDevice.runtime) !== normalizedRuntimeIdentity(disposableDevice.runtime)) {
    return { allowed: false, reason: 'disposable Simulator must preserve the source device type and runtime lineage', issues: [] };
  }
  return {
    allowed: true,
    reason: `task-owned disposable ${sourceFamily} lineage is authorized for ${disposableReason}`,
    issues: [],
    lineage: {
      sourceUdid: sourceDevice.udid,
      deviceFamily: sourceFamily,
      deviceTypeIdentifier: sourceDevice.deviceTypeIdentifier,
      runtimeIdentifier: sourceDevice.runtime,
      disposableReason,
    },
  };
}
