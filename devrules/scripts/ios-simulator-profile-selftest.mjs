#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ensureMemory } from './devrules-lib/instance-bootstrap.mjs';
import {
  iosSimulatorProfileAllowsDisposableLineage,
  iosSimulatorProfileAllowsFamily,
  validateIosSimulatorProfile,
} from './devrules-lib/ios-simulator-profile.mjs';
import { resolveSimulatorLeaseClaimPolicy } from './devrules-lib/simulator-lease-claim-policy.mjs';
import { discoverIosProjectIdentity, ensureProjectIosSimulator } from './devrules-lib/ios-simulator-profile-provision.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts', 'ios-simulator-profile.mjs');
const valid = {
  schemaVersion: 2,
  projectId: 'project-a',
  simulator: {
    steadyState: 'one-persistent-device',
    deviceSelector: { name: 'Project A iPhone', runtime: 'iOS 20.0' },
    manualAcceptance: { scheme: 'App', bundleId: 'com.acme.app', preserveAppData: true },
    automation: {
      scheme: 'AppAutomation',
      appBundleId: 'com.acme.app.automation',
      destination: 'same-device',
      mutationScope: 'app-container-only',
      parallelUiWorkers: 1,
      runnerBundleIds: ['com.acme.app.automation-uitests.runner'],
    },
    authenticationState: {
      hostDeveloperAccount: {
        purpose: 'xcode-signing-and-provider-administration-only',
        simulatorSignIn: 'prohibited',
        credentialMaterial: 'not-in-profile',
      },
      appTestSession: {
        manualApp: 'preserve-on-persistent-device',
        automationApp: 'project-auth-bootstrap-or-bounded-ui-login',
        credentialMaterial: 'secure-reference-only',
        expiredSession: 'refresh-then-login',
        sessionPropagation: 'never-copy-tokens-or-keychain',
      },
      simulatorAppleAccount: {
        accountClass: 'dedicated-standard-test-apple-account',
        role: 'qa-primary',
        persistence: 'exact-device',
        credentialMaterial: 'not-in-profile',
        sessionPropagation: 'never-export-or-clone',
        userPresence: 'first-sign-in-2fa-consent-and-recovery',
      },
      storeKitSandbox: {
        mode: 'when-applicable',
        accountClass: 'sandbox-apple-account',
        purpose: 'storekit-and-apple-pay-sandbox-only',
        deviceICloudSignIn: 'prohibited',
        credentialMaterial: 'not-in-profile',
      },
    },
    bundleAllowlist: [
      { bundleId: 'com.acme.app', role: 'manual-app' },
      { bundleId: 'com.acme.app.automation', role: 'automation-app' },
      { bundleId: 'com.acme.app.automation-uitests.runner', role: 'ui-test-runner' },
      { bundleId: 'com.acme.app.widget', role: 'extension' },
    ],
    disposableDeviceRequiredFor: [
      'clean-device-state',
      'destructive-device-state',
      'identity-sensitive',
      'parallel-ui-worker',
    ],
  },
};

assert.equal(validateIosSimulatorProfile(valid).valid, true);

const familyProfile = structuredClone(valid);
familyProfile.schemaVersion = 3;
familyProfile.simulator.steadyState = 'one-persistent-device-per-family';
familyProfile.simulator.deviceSelectors = {
  iphone: { enabled: true, name: 'Project A iPhone', runtime: 'iOS 20.0' },
  ipad: { enabled: true, name: 'Project A iPad', runtime: 'iOS 20.0' },
};
familyProfile.simulator.automation.appBundleId = familyProfile.simulator.manualAcceptance.bundleId;
familyProfile.simulator.installationPolicy = {
  mode: 'single-canonical-app-replace',
  canonicalBundleId: familyProfile.simulator.manualAcceptance.bundleId,
  legacyBundleIds: ['com.acme.app.automation'],
  replaceExisting: true,
  preserveAppData: true,
};
familyProfile.simulator.bundleAllowlist = familyProfile.simulator.bundleAllowlist.filter((entry) => entry.role !== 'automation-app');
delete familyProfile.simulator.deviceSelector;
assert.equal(validateIosSimulatorProfile(familyProfile).valid, true, 'schema v3 allows one configured selector per supported device family');
assert.equal(iosSimulatorProfileAllowsFamily(familyProfile, 'iphone').allowed, true);
assert.equal(iosSimulatorProfileAllowsFamily(familyProfile, 'ipad').allowed, true);
assert.equal(iosSimulatorProfileAllowsFamily(familyProfile, 'iphone', { name: 'Other iPhone', runtime: 'iOS 20.0' }).allowed, false);
assert.equal(iosSimulatorProfileAllowsFamily(familyProfile, 'iphone', { name: 'Project A iPhone', runtime: 'iOS 20.0' }).allowed, true);
const iphoneOnly = structuredClone(familyProfile);
iphoneOnly.simulator.deviceSelectors.ipad = { enabled: false };
assert.equal(iosSimulatorProfileAllowsFamily(iphoneOnly, 'ipad').allowed, false);

const extraFamily = structuredClone(familyProfile);
extraFamily.simulator.deviceSelectors.vision = { enabled: true, name: 'Vision', runtime: 'visionOS 4' };
assert.match(validateIosSimulatorProfile(extraFamily).issues.map((issue) => issue.message).join('\n'), /only iphone and ipad/);

const legacy = structuredClone(valid);
legacy.schemaVersion = 1;
delete legacy.simulator.authenticationState;
assert.equal(validateIosSimulatorProfile(legacy).valid, true, 'schema v1 must remain readable for non-authentication work');

const persistentIphone = {
  udid: 'SOURCE-IPHONE',
  name: 'Project A iPhone',
  runtime: 'com.apple.CoreSimulator.SimRuntime.iOS-20-0',
  deviceFamily: 'iphone',
  deviceTypeIdentifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-17',
};
const disposableIphone = {
  ...persistentIphone,
  udid: 'DISPOSABLE-IPHONE',
  name: 'Task-owned clean device',
};
legacy.simulator.deviceSelector.udid = persistentIphone.udid;
const legacyLineage = iosSimulatorProfileAllowsDisposableLineage(legacy, {
  sourceDevice: persistentIphone,
  disposableDevice: disposableIphone,
  disposableReason: 'clean-device-state',
});
assert.equal(legacyLineage.allowed, true, 'schema v1 supports exact disposable lineage without changing its persistent profile');
assert.equal(legacyLineage.lineage.sourceUdid, persistentIphone.udid);
const v3Lineage = iosSimulatorProfileAllowsDisposableLineage(familyProfile, {
  sourceDevice: persistentIphone,
  disposableDevice: disposableIphone,
  disposableReason: 'parallel-ui-worker',
});
assert.equal(v3Lineage.allowed, true, 'schema v3 supports disposable lineage from its enabled family selector');
assert.equal(iosSimulatorProfileAllowsDisposableLineage(legacy, {
  sourceDevice: { ...persistentIphone, udid: 'WRONG-SOURCE' },
  disposableDevice: disposableIphone,
  disposableReason: 'clean-device-state',
}).allowed, false, 'an optional exact selector UDID is authoritative');
assert.equal(iosSimulatorProfileAllowsDisposableLineage(legacy, {
  sourceDevice: persistentIphone,
  disposableDevice: { ...disposableIphone, deviceTypeIdentifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-SE' },
  disposableReason: 'clean-device-state',
}).allowed, false, 'device-type drift breaks disposable lineage');
assert.equal(iosSimulatorProfileAllowsDisposableLineage(legacy, {
  sourceDevice: persistentIphone,
  disposableDevice: disposableIphone,
  disposableReason: 'marketing-capture',
}).allowed, false, 'undeclared disposable reasons fail closed');
const cliDevices = [persistentIphone, disposableIphone].map((device) => ({ ...device, isAvailable: true }));
const cliLineage = resolveSimulatorLeaseClaimPolicy({
  profile: familyProfile,
  devices: cliDevices,
  projectId: 'project-a',
  udid: disposableIphone.udid,
  sourceUdid: persistentIphone.udid,
  disposableReason: 'clean-device-state',
});
assert.equal(cliLineage.allowed, true, 'CLI policy returns verified disposable lineage to the registry owner');
assert.equal(cliLineage.lineage.sourceUdid, persistentIphone.udid);
assert.match(resolveSimulatorLeaseClaimPolicy({
  profile: familyProfile,
  devices: cliDevices,
  projectId: 'project-a',
  udid: disposableIphone.udid,
  sourceUdid: persistentIphone.udid,
}).error, /requires both/);
assert.match(resolveSimulatorLeaseClaimPolicy({
  profile: familyProfile,
  devices: cliDevices,
  projectId: 'other-project',
  udid: disposableIphone.udid,
}).error, /projectId does not match/);

const templateProfile = JSON.parse(await fs.readFile(path.join(root, 'templates', 'quality', 'ios-simulator-device-profile.template.json'), 'utf8'));
assert.equal(validateIosSimulatorProfile(templateProfile).valid, false, 'unfilled template identities must fail closed');

const noUiRunnerProfile = structuredClone(familyProfile);
noUiRunnerProfile.simulator.automation.runnerBundleIds = [];
noUiRunnerProfile.simulator.bundleAllowlist = noUiRunnerProfile.simulator.bundleAllowlist.filter((entry) => entry.role !== 'ui-test-runner');
assert.equal(validateIosSimulatorProfile(noUiRunnerProfile).valid, true, 'Flutter/Agent automation must not invent an XCTest runner');
const undeclaredUiRunner = structuredClone(familyProfile);
undeclaredUiRunner.simulator.automation.runnerBundleIds = [];
assert.equal(validateIosSimulatorProfile(undeclaredUiRunner).valid, false, 'an actual allowlisted runner still requires an exact declaration');
const omittedUiRunner = structuredClone(noUiRunnerProfile);
delete omittedUiRunner.simulator.automation.runnerBundleIds;
assert.equal(validateIosSimulatorProfile(omittedUiRunner).valid, false, 'explicit empty inventory differs from an omitted inventory');

const separateBundle = structuredClone(familyProfile);
separateBundle.simulator.automation.appBundleId = 'com.acme.app.automation';
assert.match(validateIosSimulatorProfile(separateBundle).issues.map((issue) => issue.message).join('\n'), /must equal the canonical/);

const separateDevice = structuredClone(valid);
separateDevice.simulator.automation.destination = 'separate-device';
assert.match(validateIosSimulatorProfile(separateDevice).issues.map((issue) => issue.message).join('\n'), /same-device/);

const unsafePersistentAutomation = structuredClone(valid);
unsafePersistentAutomation.simulator.automation.parallelUiWorkers = 2;
unsafePersistentAutomation.simulator.automation.mutationScope = 'device-wide';
const unsafeIssues = validateIosSimulatorProfile(unsafePersistentAutomation).issues.map((issue) => issue.message).join('\n');
assert.match(unsafeIssues, /must equal 1/);
assert.match(unsafeIssues, /app-container-only/);

const privilegedSimulatorAccount = structuredClone(valid);
privilegedSimulatorAccount.simulator.authenticationState.simulatorAppleAccount.accountClass = 'developer-program-apple-account';
assert.match(
  validateIosSimulatorProfile(privilegedSimulatorAccount).issues.map((issue) => issue.message).join('\n'),
  /dedicated-standard-test-apple-account/,
);

const copiedSystemSession = structuredClone(valid);
copiedSystemSession.simulator.authenticationState.simulatorAppleAccount.sessionPropagation = 'clone-from-golden-device';
assert.match(
  validateIosSimulatorProfile(copiedSystemSession).issues.map((issue) => issue.message).join('\n'),
  /never-export-or-clone/,
);

const secretAsRole = structuredClone(valid);
secretAsRole.simulator.authenticationState.simulatorAppleAccount.role = 'qa@example.com';
assert.match(
  validateIosSimulatorProfile(secretAsRole).issues.map((issue) => issue.message).join('\n'),
  /non-secret lowercase role/,
);

const missingRunner = structuredClone(valid);
missingRunner.simulator.bundleAllowlist = missingRunner.simulator.bundleAllowlist.filter((entry) => entry.role !== 'ui-test-runner');
assert.match(validateIosSimulatorProfile(missingRunner).issues.map((issue) => issue.message).join('\n'), /must include runner/);

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ios-simulator-profile-selftest-'));
try {
  const appleRepo = path.join(temp, 'apple-project');
  await fs.mkdir(appleRepo, { recursive: true });
  const actions = [];
  await ensureMemory(appleRepo, ['Sources'], [], [], ['swift'], true, actions);
  const projectProfile = await fs.readFile(path.join(appleRepo, 'devrules', 'memory', 'project-profile.md'), 'utf8');
  assert.match(projectProfile, /iOS Simulator profile: devrules\/memory\/ios-simulator-device-profile\.json/);
  const initializedProfile = JSON.parse(await fs.readFile(path.join(appleRepo, 'devrules', 'memory', 'ios-simulator-device-profile.json'), 'utf8'));
  assert.equal(initializedProfile.schemaVersion, 3);
  assert.equal(initializedProfile.projectId, 'apple-project');
  assert.equal(validateIosSimulatorProfile(initializedProfile).valid, false, 'initialized profile stays fail-closed until project identities are supplied');

  const migratedRepo = path.join(temp, 'migrated-project');
  await fs.mkdir(path.join(migratedRepo, 'devrules', 'memory'), { recursive: true });
  await fs.writeFile(path.join(migratedRepo, 'devrules', 'memory', 'ios-simulator-device-profile.json'), `${JSON.stringify(valid, null, 2)}\n`);
  await ensureMemory(migratedRepo, ['Sources'], [], [], ['swift'], true, []);
  const migratedProfile = JSON.parse(await fs.readFile(path.join(migratedRepo, 'devrules', 'memory', 'ios-simulator-device-profile.json'), 'utf8'));
  assert.equal(migratedProfile.schemaVersion, 3);
  assert.equal(migratedProfile.simulator.deviceSelectors.iphone.enabled, true);
  assert.equal(migratedProfile.simulator.deviceSelectors.ipad.enabled, false);
  assert.equal(migratedProfile.simulator.automation.appBundleId, migratedProfile.simulator.manualAcceptance.bundleId);
  assert.equal(migratedProfile.simulator.installationPolicy.mode, 'single-canonical-app-replace');
  assert.ok(migratedProfile.simulator.installationPolicy.legacyBundleIds.includes('com.acme.app.automation'));
  assert.equal(migratedProfile.simulator.bundleAllowlist.some((entry) => entry.role === 'automation-app'), false);

  const legacyFamilyRepo = path.join(temp, 'legacy-family-project');
  await fs.mkdir(path.join(legacyFamilyRepo, 'devrules', 'memory'), { recursive: true });
  const legacyFamilyProfile = structuredClone(valid);
  legacyFamilyProfile.schemaVersion = 3;
  legacyFamilyProfile.simulator.steadyState = 'one-persistent-device-per-family';
  legacyFamilyProfile.simulator.deviceSelectors = {
    iphone: { enabled: true, name: 'Project A iPhone', runtime: 'iOS 20.0' },
    ipad: { enabled: false },
  };
  delete legacyFamilyProfile.simulator.deviceSelector;
  await fs.writeFile(path.join(legacyFamilyRepo, 'devrules', 'memory', 'ios-simulator-device-profile.json'), `${JSON.stringify(legacyFamilyProfile, null, 2)}\n`);
  await ensureMemory(legacyFamilyRepo, ['Sources'], [], [], ['swift'], true, []);
  const migratedFamilyProfile = JSON.parse(await fs.readFile(path.join(legacyFamilyRepo, 'devrules', 'memory', 'ios-simulator-device-profile.json'), 'utf8'));
  assert.equal(validateIosSimulatorProfile(migratedFamilyProfile).valid, true);
  assert.equal(migratedFamilyProfile.simulator.automation.appBundleId, 'com.acme.app');
  assert.ok(migratedFamilyProfile.simulator.installationPolicy.legacyBundleIds.includes('com.acme.app.automation'));

  const profilePath = path.join(temp, 'profile.json');
  await fs.writeFile(profilePath, `${JSON.stringify(valid, null, 2)}\n`);
  const result = JSON.parse(execFileSync(process.execPath, [script, '--profile', profilePath, '--json'], { encoding: 'utf8' }));
  assert.equal(result.valid, true);
  assert.equal(result.automationDestination, 'same-device');
  assert.equal(result.installationMode, null, 'schema v2 remains readable without the schema v3 installation policy');
  assert.equal(result.authenticationPolicy, 'managed');
  assert.equal(result.authenticationMigrationRequired, false);
  assert.equal(result.simulatorAppleAccountRole, 'qa-primary');

  const legacyPath = path.join(temp, 'legacy-profile.json');
  await fs.writeFile(legacyPath, `${JSON.stringify(legacy, null, 2)}\n`);
  const legacyResult = JSON.parse(execFileSync(process.execPath, [script, '--profile', legacyPath, '--json'], { encoding: 'utf8' }));
  assert.equal(legacyResult.valid, true);
  assert.equal(legacyResult.authenticationPolicy, 'legacy-unmanaged');
  assert.equal(legacyResult.authenticationMigrationRequired, true);

  const provisionRepo = path.join(temp, 'smart-simulator-project');
  await fs.mkdir(path.join(provisionRepo, 'ios'), { recursive: true });
  await fs.writeFile(path.join(provisionRepo, 'ios', 'project.yml'), `name: SmartSimulator\n\nschemes:\n  SmartSimulator:\n    build:\n      targets:\n        SmartSimulator: all\n\ntargets:\n  SmartSimulator:\n    type: application\n    settings:\n      base:\n        PRODUCT_BUNDLE_IDENTIFIER: com.acme.smart\n  SmartSimulatorUITests:\n    type: bundle.ui-testing\n    settings:\n      base:\n        PRODUCT_BUNDLE_IDENTIFIER: com.acme.smart.uitests\n`);
  const discovered = await discoverIosProjectIdentity(provisionRepo);
  assert.equal(discovered.valid, true);
  assert.equal(discovered.scheme, 'SmartSimulator');
  assert.equal(discovered.manualBundleId, 'com.acme.smart');
  assert.equal(discovered.uiTestBundleId, 'com.acme.smart.uitests');

  const untypedBundleRepo = path.join(temp, 'untyped-bundle-project');
  await fs.mkdir(path.join(untypedBundleRepo, 'ios'), { recursive: true });
  await fs.writeFile(path.join(untypedBundleRepo, 'ios', 'project.yml'), `name: UntypedBundleProject\n\nschemes:\n  UntypedBundleProject:\n    build:\n      targets:\n        UntypedApp: all\n\ntargets:\n  UntypedApp:\n    settings:\n      base:\n        PRODUCT_BUNDLE_IDENTIFIER: com.acme.untyped\n  UntypedAppUITests:\n    settings:\n      base:\n        PRODUCT_BUNDLE_IDENTIFIER: com.acme.untyped.ui-tests\n`);
  const discoveredUntypedBundle = await discoverIosProjectIdentity(untypedBundleRepo);
  assert.equal(discoveredUntypedBundle.valid, true);
  assert.equal(discoveredUntypedBundle.manualBundleId, 'com.acme.untyped');
  assert.equal(discoveredUntypedBundle.uiTestBundleId, 'com.acme.untyped.ui-tests');

  const kotlinMultiplatformRepo = path.join(temp, 'kotlin-multiplatform-project');
  const kotlinMultiplatformProject = path.join(kotlinMultiplatformRepo, 'iosApp', 'KmpSample.xcodeproj');
  await fs.mkdir(path.join(kotlinMultiplatformProject, 'xcshareddata', 'xcschemes'), { recursive: true });
  await fs.writeFile(path.join(kotlinMultiplatformProject, 'project.pbxproj'), 'PRODUCT_BUNDLE_IDENTIFIER = com.acme.chronorealm;\n');
  await fs.writeFile(path.join(kotlinMultiplatformProject, 'xcshareddata', 'xcschemes', 'KmpSample.xcscheme'), '<Scheme/>\n');
  const discoveredKotlinMultiplatform = await discoverIosProjectIdentity(kotlinMultiplatformRepo);
  assert.equal(discoveredKotlinMultiplatform.valid, true, 'iosApp layout must be discovered for Kotlin Multiplatform projects');
  assert.equal(discoveredKotlinMultiplatform.scheme, 'KmpSample');
  assert.equal(discoveredKotlinMultiplatform.manualBundleId, 'com.acme.chronorealm');
  assert.equal(discoveredKotlinMultiplatform.uiTestBundleId, '', 'do not synthesize a UI-test identity when no target exists');

  const typedExtensionsRepo = path.join(temp, 'typed-extensions-project');
  const typedProjectDir = path.join(typedExtensionsRepo, 'apps', 'ios');
  await fs.mkdir(path.join(typedProjectDir, 'TypedApp.xcodeproj'), { recursive: true });
  await fs.symlink(path.join(typedProjectDir), path.join(typedExtensionsRepo, 'ios'), 'dir');
  await fs.writeFile(path.join(typedProjectDir, 'project.yml'), `name: TypedApp\n\nschemes:\n  TypedApp:\n    build:\n      targets:\n        TypedApp: all\n\ntargets:\n  TypedApp:\n    type: application\n    settings:\n      base:\n        PRODUCT_BUNDLE_IDENTIFIER: com.acme.typed\n  TypedLiveActivity:\n    type: app-extension\n    settings:\n      base:\n        PRODUCT_BUNDLE_IDENTIFIER: com.acme.typed.liveactivity\n  TypedShare:\n    type: app-extension\n    settings:\n      base:\n        PRODUCT_BUNDLE_IDENTIFIER: com.acme.typed.share\n  TypedAppUITests:\n    type: bundle.ui-testing\n    settings:\n      base:\n        PRODUCT_BUNDLE_IDENTIFIER: com.acme.typed.uitests\n`);
  await fs.writeFile(path.join(typedProjectDir, 'TypedApp.xcodeproj', 'project.pbxproj'), [
    '// !$*UTF8*$!',
    '{',
    '  objects = {',
    '',
    '/* Begin PBXNativeTarget section */',
    'AA00000000000000000000A1 /* TypedApp */ = {',
    '  isa = PBXNativeTarget;',
    '  name = TypedApp;',
    '  productType = "com.apple.product-type.application";',
    '};',
    'AA00000000000000000000A2 /* TypedLiveActivity */ = {',
    '  isa = PBXNativeTarget;',
    '  name = TypedLiveActivity;',
    '  productType = "com.apple.product-type.app-extension";',
    '};',
    'AA00000000000000000000A3 /* TypedAppUITests */ = {',
    '  isa = PBXNativeTarget;',
    '  name = TypedAppUITests;',
    '  productType = "com.apple.product-type.bundle.ui-testing";',
    '};',
    '/* End PBXNativeTarget section */',
    '',
    '/* Begin XCBuildConfiguration section */',
    'AA02000000000000000000C1 /* Debug */ = {',
    '  isa = XCBuildConfiguration;',
    '  buildSettings = {',
    '    PRODUCT_BUNDLE_IDENTIFIER = "com.acme.typed";',
    '  };',
    '  name = Debug;',
    '};',
    'AA02000000000000000000C2 /* Debug */ = {',
    '  isa = XCBuildConfiguration;',
    '  buildSettings = {',
    '    PRODUCT_BUNDLE_IDENTIFIER = "com.acme.typed.liveactivity";',
    '  };',
    '  name = Debug;',
    '};',
    'AA02000000000000000000C3 /* Debug */ = {',
    '  isa = XCBuildConfiguration;',
    '  buildSettings = {',
    '    PRODUCT_BUNDLE_IDENTIFIER = "com.acme.typed.uitests";',
    '  };',
    '  name = Debug;',
    '};',
    '/* End XCBuildConfiguration section */',
    '',
    '/* Begin XCConfigurationList section */',
    'AA03000000000000000000D1 /* Build configuration list for PBXNativeTarget "TypedApp" */ = {',
    '  isa = XCConfigurationList;',
    '  buildConfigurations = (',
    '    AA02000000000000000000C1 /* Debug */,',
    '  );',
    '  defaultConfigurationName = Debug;',
    '};',
    'AA03000000000000000000D2 /* Build configuration list for PBXNativeTarget "TypedLiveActivity" */ = {',
    '  isa = XCConfigurationList;',
    '  buildConfigurations = (',
    '    AA02000000000000000000C2 /* Debug */,',
    '  );',
    '  defaultConfigurationName = Debug;',
    '};',
    'AA03000000000000000000D3 /* Build configuration list for PBXNativeTarget "TypedAppUITests" */ = {',
    '  isa = XCConfigurationList;',
    '  buildConfigurations = (',
    '    AA02000000000000000000C3 /* Debug */,',
    '  );',
    '  defaultConfigurationName = Debug;',
    '};',
    '/* End XCConfigurationList section */',
    '  };',
    '};',
    '',
  ].join('\n'));
  const discoveredTypedExtensions = await discoverIosProjectIdentity(typedExtensionsRepo);
  assert.equal(discoveredTypedExtensions.valid, true, 'extension targets without extension bundle-id suffixes must not break identity resolution');
  assert.deepEqual(discoveredTypedExtensions.issues, []);
  assert.equal(discoveredTypedExtensions.scheme, 'TypedApp');
  assert.equal(discoveredTypedExtensions.manualBundleId, 'com.acme.typed');
  assert.equal(discoveredTypedExtensions.uiTestBundleId, 'com.acme.typed.uitests');
  const runtimeIdentifier = 'com.apple.CoreSimulator.SimRuntime.iOS-26-5';
  const typeIdentifier = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17';
  const createdUdid = '11111111-2222-4333-8444-555555555555';
  const simulatorDevices = [];
  const simulatorCalls = [];
  const fakeSimctl = async (command, args) => {
    assert.equal(command, 'xcrun');
    simulatorCalls.push(args.join(' '));
    if (args.join(' ') === 'simctl list runtimes -j') {
      return { ok: true, stdout: JSON.stringify({ runtimes: [{ identifier: runtimeIdentifier, version: '26.5', isAvailable: true }] }), stderr: '' };
    }
    if (args.join(' ') === 'simctl list devicetypes -j') {
      return { ok: true, stdout: JSON.stringify({ devicetypes: [{ name: 'iPhone 17', identifier: typeIdentifier }] }), stderr: '' };
    }
    if (args.join(' ') === 'simctl list devices -j') {
      return { ok: true, stdout: JSON.stringify({ devices: { [runtimeIdentifier]: simulatorDevices } }), stderr: '' };
    }
    if (args[0] === 'simctl' && args[1] === 'create') {
      simulatorDevices.push({
        name: args[2], udid: createdUdid, deviceTypeIdentifier: args[3], isAvailable: true, state: 'Shutdown',
      });
      return { ok: true, stdout: `${createdUdid}\n`, stderr: '' };
    }
    if (args[0] === 'simctl' && args[1] === 'delete') return { ok: true, stdout: '', stderr: '' };
    return { ok: false, stdout: '', stderr: `unexpected fake simctl command: ${args.join(' ')}` };
  };
  const provisionDryRun = await ensureProjectIosSimulator({ repoPath: provisionRepo, runCapture: fakeSimctl });
  assert.equal(provisionDryRun.status, 'dry-run');
  assert.equal(provisionDryRun.profile.simulator.deviceSelectors.iphone.name, 'iPhone 17 - SmartSimulator Dev');
  assert.equal(validateIosSimulatorProfile(provisionDryRun.profile).valid, true);
  assert.equal(simulatorCalls.some((call) => call.startsWith('simctl create ')), false, 'dry-run must not create a Simulator');
  const provisioned = await ensureProjectIosSimulator({ repoPath: provisionRepo, apply: true, runCapture: fakeSimctl });
  assert.equal(provisioned.status, 'pass');
  assert.equal(provisioned.device.udid, createdUdid);
  const provisionedProfile = JSON.parse(await fs.readFile(path.join(provisionRepo, 'devrules', 'memory', 'ios-simulator-device-profile.json'), 'utf8'));
  assert.equal(validateIosSimulatorProfile(provisionedProfile).valid, true);
  assert.equal(provisionedProfile.projectId, 'smart-simulator-project');
  assert.equal(provisionedProfile.simulator.automation.appBundleId, 'com.acme.smart');
  assert.equal(provisionedProfile.simulator.installationPolicy.canonicalBundleId, 'com.acme.smart');
  assert.ok(provisionedProfile.simulator.installationPolicy.legacyBundleIds.includes('com.acme.smart.automation'));
  assert.equal(provisionedProfile.simulator.bundleAllowlist.some((entry) => entry.role === 'automation-app'), false);
  assert.deepEqual(provisionedProfile.simulator.automation.runnerBundleIds, ['com.acme.smart.uitests.xctrunner']);
  assert.ok(provisionedProfile.simulator.bundleAllowlist.some((entry) => (
    entry.role === 'ui-test-runner' && entry.bundleId === 'com.acme.smart.uitests.xctrunner'
  )));
  const repeatedProvision = await ensureProjectIosSimulator({ repoPath: provisionRepo, apply: true, runCapture: fakeSimctl });
  assert.equal(repeatedProvision.status, 'pass');
  assert.equal(repeatedProvision.applied, false, 'an existing exact device and current profile must be reused idempotently');
  assert.equal(simulatorCalls.filter((call) => call.startsWith('simctl create ')).length, 1);

  const linkedRepo = path.join(temp, 'smart-simulator-project-task');
  await fs.mkdir(path.join(linkedRepo, 'devrules', 'memory'), { recursive: true });
  const linkedProjectPath = path.join(linkedRepo, 'project.yml');
  const linkedProject = (await fs.readFile(path.join(provisionRepo, 'ios', 'project.yml'), 'utf8'))
    .replace('com.acme.smart.uitests', 'com.acme.smart.ui-tests');
  await fs.writeFile(linkedProjectPath, linkedProject);
  execFileSync('git', ['init', '-q'], { cwd: linkedRepo });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/example/smart-simulator-project.git'], { cwd: linkedRepo });
  const linkedProfile = structuredClone(provisionedProfile);
  linkedProfile.projectId = 'smart-simulator-project';
  linkedProfile.simulator.bundleAllowlist.push({ bundleId: 'com.acme.smart.widget', role: 'extension' });
  await fs.writeFile(
    path.join(linkedRepo, 'devrules', 'memory', 'ios-simulator-device-profile.json'),
    `${JSON.stringify(linkedProfile, null, 2)}\n`,
  );
  const linkedDryRun = await ensureProjectIosSimulator({ repoPath: linkedRepo, runCapture: fakeSimctl });
  assert.equal(linkedDryRun.status, 'dry-run');
  assert.deepEqual(linkedDryRun.profile.simulator.automation.runnerBundleIds, ['com.acme.smart.ui-tests.xctrunner']);
  assert.equal(linkedDryRun.profile.simulator.authenticationState.simulatorAppleAccount.role, 'qa-primary');
  const linkedReadback = await ensureProjectIosSimulator({ repoPath: linkedRepo, apply: true, runCapture: fakeSimctl });
  assert.equal(linkedReadback.status, 'pass');
  assert.equal(linkedReadback.applied, true, 'a stale derived runner identity must be refreshed');
  assert.equal(linkedReadback.identity.projectId, 'smart-simulator-project');
  const linkedProfileAfter = JSON.parse(await fs.readFile(
    path.join(linkedRepo, 'devrules', 'memory', 'ios-simulator-device-profile.json'),
    'utf8',
  ));
  assert.equal(linkedProfileAfter.projectId, 'smart-simulator-project');
  assert.deepEqual(linkedProfileAfter.simulator.automation.runnerBundleIds, ['com.acme.smart.ui-tests.xctrunner']);
  assert.ok(linkedProfileAfter.simulator.bundleAllowlist.some((entry) => (
    entry.role === 'extension' && entry.bundleId === 'com.acme.smart.widget'
  )));
  assert.equal(linkedProfileAfter.simulator.authenticationState.simulatorAppleAccount.role, 'qa-primary');

  valid.simulator.automation.destination = 'separate-device';
  await fs.writeFile(profilePath, `${JSON.stringify(valid, null, 2)}\n`);
  const invalid = spawnSync(process.execPath, [script, '--profile', profilePath, '--json'], { encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(invalid.stdout).valid, false);

  const hooks = JSON.parse(await fs.readFile(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
  const xcodeRoute = hooks.hooks.find((hook) => hook.id === 'ios-xcode-verification');
  assert.ok(xcodeRoute.run.some((command) => command.includes('ios-simulator-profile.mjs')));
  assert.ok(xcodeRoute.run.some((command) => command.includes('ensure --repo . --apply --json')));
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

console.log('iOS Simulator profile selftest: PASS');
