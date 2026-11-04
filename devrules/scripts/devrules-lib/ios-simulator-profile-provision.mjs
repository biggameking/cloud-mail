import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { atomicWriteFile } from './safe-files.mjs';
import { resolveProjectBuildCacheIdentity } from './project-build-cache.mjs';
import { validateIosSimulatorProfile } from './ios-simulator-profile.mjs';

const execFileAsync = promisify(execFile);
const PROFILE_RELATIVE_PATH = path.join('devrules', 'memory', 'ios-simulator-device-profile.json');
const TEMPLATE_RELATIVE_PATH = path.join('devrules', 'templates', 'quality', 'ios-simulator-device-profile.template.json');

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

async function readOptional(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

async function existingFiles(repoPath) {
  const candidates = [
    path.join(repoPath, 'project.yml'),
    path.join(repoPath, 'ios', 'project.yml'),
    path.join(repoPath, 'iosApp', 'project.yml'),
  ];
  for (const parent of [repoPath, path.join(repoPath, 'ios'), path.join(repoPath, 'iosApp')]) {
    const entries = await fs.readdir(parent, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.endsWith('.xcodeproj')) continue;
      candidates.push(path.join(parent, entry.name, 'project.pbxproj'));
      const schemes = path.join(parent, entry.name, 'xcshareddata', 'xcschemes');
      for (const scheme of await fs.readdir(schemes, { withFileTypes: true }).catch(() => [])) {
        if (scheme.isFile() && !scheme.name.startsWith('._') && scheme.name.endsWith('.xcscheme')) candidates.push(path.join(schemes, scheme.name));
      }
    }
  }
  const unique = [];
  for (const candidate of [...new Set(candidates)]) {
    const stat = await fs.stat(candidate).catch(() => null);
    if (stat?.isFile()) unique.push(candidate);
  }
  return unique;
}

function unique(values) {
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
}

function yamlSchemes(text) {
  const result = [];
  let inside = false;
  for (const line of String(text).split(/\r?\n/)) {
    if (/^schemes:\s*$/.test(line)) {
      inside = true;
      continue;
    }
    if (inside && /^\S/.test(line)) break;
    const match = inside ? line.match(/^  ([A-Za-z0-9_.-][A-Za-z0-9_. -]*):\s*$/) : null;
    if (match) result.push(match[1].trim());
  }
  return result;
}

function bundleIds(text) {
  return [...String(text).matchAll(/PRODUCT_BUNDLE_IDENTIFIER\s*[:=]\s*["']?([A-Za-z0-9][A-Za-z0-9.-]+)/g)]
    .map((match) => match[1].replace(/[;"']+$/, ''));
}

const UI_TEST_BUNDLE_SEGMENT = /(?:^|\.)(?:ui[-_]?tests?|xctrunner)(?:\.|$)/i;

function isNonManualBundleId(value) {
  return UI_TEST_BUNDLE_SEGMENT.test(value)
    || /(?:^|\.)(?:tests?|runner|widget|extension)(?:\.|$)/i.test(value);
}

// Parse XcodeGen `targets:` blocks and return bundle identifiers declared by
// `type: application` targets only. Extension, test, and UI-test targets are
// excluded by target type, not by bundle-id name patterns.
function typedProjectYmlApplicationBundleIds(text) {
  const ids = [];
  let inTargets = false;
  let targetType = '';
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.replace(/\t/g, '  ');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      inTargets = /^targets:\s*$/.test(trimmed);
      targetType = '';
      continue;
    }
    if (!inTargets) continue;
    if (indent <= 2) {
      targetType = /^[A-Za-z0-9_.-][A-Za-z0-9_. -]*:\s*$/.test(trimmed) ? 'target' : '';
      continue;
    }
    if (targetType !== 'target') continue;
    const typeMatch = trimmed.match(/^type:\s*"?([\w.+-]+)"?\s*$/);
    if (typeMatch) {
      targetType = typeMatch[1] === 'application' ? 'application' : 'other';
      continue;
    }
    if (targetType !== 'application') continue;
    const idMatch = trimmed.match(/PRODUCT_BUNDLE_IDENTIFIER\s*:\s*["']?([A-Za-z0-9][A-Za-z0-9.-]+)/);
    if (idMatch) ids.push(idMatch[1]);
  }
  return ids;
}

// Parse an XcodeGen-style pbxproj and return bundle identifiers whose owning
// PBXNativeTarget has `productType = "com.apple.product-type.application"`.
// Association path: XCBuildConfiguration (bundle id) -> XCConfigurationList
// (config ids -> native target name) -> PBXNativeTarget (productType).
function typedPbxprojApplicationBundleIds(text) {
  const targetProductTypes = new Map();
  const configTargetNames = new Map();
  const configBundleIds = new Map();
  let section = '';
  let block = null;
  let depth = 0;
  const finishBlock = () => {
    if (!block) return;
    if (block.kind === 'PBXNativeTarget') {
      if (block.productType) targetProductTypes.set(block.name, block.productType);
    } else if (block.kind === 'XCConfigurationList') {
      const targetName = (block.name.match(/PBXNativeTarget "([^"]+)"/) || [])[1];
      if (targetName) for (const configId of block.configIds) configTargetNames.set(configId, targetName);
    } else if (block.kind === 'XCBuildConfiguration') {
      for (const bundleId of block.ids) configBundleIds.set(block.id, bundleId);
    }
    block = null;
  };
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    const sectionStart = line.match(/^\/\* Begin (\S+) section \*\/$/);
    if (sectionStart) { finishBlock(); section = sectionStart[1]; continue; }
    const sectionEnd = line.match(/^\/\* End (\S+) section \*\/$/);
    if (sectionEnd) { finishBlock(); section = ''; continue; }
    if (!section) continue;
    if (!block) {
      const start = line.match(/^([A-F0-9]{24})\s*\/\*\s*(.*?)\s*\*\/\s*=\s*\{$/);
      if (start) {
        block = { id: start[1], kind: section, name: start[2], productType: '', configIds: [], ids: [] };
        depth = 1;
      }
      continue;
    }
    if (block.kind === 'PBXNativeTarget') {
      const typeMatch = line.match(/^productType\s*=\s*"([^"]+)"\s*;/);
      if (typeMatch) block.productType = typeMatch[1];
    }
    if (block.kind === 'XCConfigurationList') {
      const configMatch = line.match(/^([A-F0-9]{24})\s*\/\*.*\*\/\s*,?\s*$/);
      if (configMatch) block.configIds.push(configMatch[1]);
    }
    if (block.kind === 'XCBuildConfiguration') {
      const idMatch = line.match(/^PRODUCT_BUNDLE_IDENTIFIER\s*=\s*"?([A-Za-z0-9][A-Za-z0-9.-]+)"?\s*;/);
      if (idMatch) block.ids.push(idMatch[1]);
    }
    for (const ch of line) {
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
    }
    if (depth <= 0) finishBlock();
  }
  finishBlock();
  const ids = [];
  for (const [configId, bundleId] of configBundleIds) {
    const targetName = configTargetNames.get(configId);
    if (targetName && targetProductTypes.get(targetName) === 'com.apple.product-type.application') ids.push(bundleId);
  }
  return ids;
}

function typedApplicationBundleIds(files) {
  return files.flatMap(({ filePath, content }) => {
    if (filePath.endsWith('project.yml')) return typedProjectYmlApplicationBundleIds(content);
    if (filePath.endsWith(path.join('.xcodeproj', 'project.pbxproj'))) return typedPbxprojApplicationBundleIds(content);
    return [];
  });
}

function chooseOne(values, predicate, preferred = '') {
  const candidates = unique(values.filter(predicate));
  const exact = candidates.find((value) => value.toLowerCase() === preferred.toLowerCase());
  if (exact) return { value: exact, candidates };
  return { value: candidates.length === 1 ? candidates[0] : '', candidates };
}

export async function discoverIosProjectIdentity(repoPath) {
  const resolvedRepo = path.resolve(repoPath);
  const projectCacheIdentity = await resolveProjectBuildCacheIdentity(resolvedRepo);
  const files = await existingFiles(resolvedRepo);
  const texts = await Promise.all(files.map(async (filePath) => ({ filePath, content: await readOptional(filePath) })));
  const projectName = path.basename(resolvedRepo);
  const schemes = unique(texts.flatMap(({ filePath, content }) => {
    if (filePath.endsWith('.xcscheme')) return [path.basename(filePath, '.xcscheme')];
    if (filePath.endsWith(path.join('.xcodeproj', 'project.pbxproj'))) {
      return [path.basename(path.dirname(filePath), '.xcodeproj'), ...yamlSchemes(content)];
    }
    return yamlSchemes(content);
  }));
  const selectedScheme = chooseOne(schemes, () => true, projectName);
  const bundles = unique(texts.flatMap(({ content }) => bundleIds(content)));
  const typedApplication = unique(typedApplicationBundleIds(texts));
  const manualBundles = typedApplication.length ? typedApplication : bundles;
  const manual = chooseOne(manualBundles, (value) => !isNonManualBundleId(value), projectName);
  const uiTests = chooseOne(bundles, (value) => UI_TEST_BUNDLE_SEGMENT.test(value));
  const issues = [];
  if (!selectedScheme.value) issues.push(`expected one project scheme; found ${selectedScheme.candidates.join(', ') || 'none'}`);
  if (!manual.value) issues.push(`expected one application bundle identifier; found ${manual.candidates.join(', ') || 'none'}`);
  const displayName = selectedScheme.value || projectName;
  return {
    valid: issues.length === 0,
    issues,
    projectId: projectCacheIdentity.projectId,
    displayName,
    scheme: selectedScheme.value,
    manualBundleId: manual.value,
    automationBundleId: manual.value ? `${manual.value}.automation` : '',
    uiTestBundleId: uiTests.value,
    evidenceFiles: files.map((filePath) => path.relative(resolvedRepo, filePath)),
  };
}

function uiTestRunnerBundleId(bundleId) {
  const value = String(bundleId || '').trim();
  if (!value) return '';
  return value.endsWith('.xctrunner') ? value : `${value}.xctrunner`;
}

function refreshIdentityOwnedProfile(profile, identity) {
  const next = structuredClone(profile);
  const simulator = next.simulator;
  const runnerBundleId = uiTestRunnerBundleId(identity.uiTestBundleId);
  simulator.manualAcceptance = { ...simulator.manualAcceptance, scheme: identity.scheme, bundleId: identity.manualBundleId };
  simulator.automation = { ...simulator.automation, scheme: identity.scheme, appBundleId: identity.manualBundleId, runnerBundleIds: runnerBundleId ? [runnerBundleId] : [] };
  simulator.installationPolicy = { ...simulator.installationPolicy, canonicalBundleId: identity.manualBundleId };
  simulator.bundleAllowlist = [
    { bundleId: identity.manualBundleId, role: 'manual-app' },
    ...(Array.isArray(simulator.bundleAllowlist)
      ? simulator.bundleAllowlist.filter((entry) => !['manual-app', 'ui-test-runner'].includes(entry?.role))
      : []),
    ...(runnerBundleId ? [{ bundleId: runnerBundleId, role: 'ui-test-runner' }] : []),
  ];
  return next;
}

function parseJson(result, label) {
  if (!result.ok) throw new Error(`${label} failed: ${result.stderr || result.stdout}`);
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(`${label} returned invalid JSON`);
  }
}

function versionParts(value) {
  return String(value || '').match(/\d+/g)?.map(Number) || [];
}

function compareVersions(left, right) {
  const a = versionParts(left);
  const b = versionParts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const delta = (a[index] || 0) - (b[index] || 0);
    if (delta !== 0) return delta;
  }
  return 0;
}

function selectRuntime(runtimes) {
  return [...runtimes]
    .filter((runtime) => runtime?.isAvailable !== false && /^com\.apple\.CoreSimulator\.SimRuntime\.iOS-/i.test(runtime.identifier || ''))
    .sort((left, right) => compareVersions(right.version || right.identifier, left.version || left.identifier))[0] || null;
}

function deviceTypeScore(device) {
  const generation = Number(String(device?.name || '').match(/^iPhone\s+(\d+)/i)?.[1] || 0);
  const variantPenalty = /\b(?:Pro|Plus|Max|SE|Air|mini)\b/i.test(device?.name || '') ? 1 : 0;
  const standardBonus = /^iPhone\s+\d+$/i.test(device?.name || '') ? 2 : 0;
  return generation * 10 + standardBonus - variantPenalty;
}

function selectDeviceType(deviceTypes) {
  return [...deviceTypes]
    .filter((device) => /^iPhone(?:\s|$)/i.test(device?.name || '') && device.identifier)
    .sort((left, right) => deviceTypeScore(right) - deviceTypeScore(left))[0] || null;
}

function flattenDevices(payload) {
  return Object.entries(payload?.devices || {}).flatMap(([runtime, devices]) => (
    (devices || []).map((device) => ({ ...device, runtime }))
  ));
}

async function simulatorInventory(runCapture) {
  const [runtimeResult, typeResult, deviceResult] = await Promise.all([
    runCapture('xcrun', ['simctl', 'list', 'runtimes', '-j']),
    runCapture('xcrun', ['simctl', 'list', 'devicetypes', '-j']),
    runCapture('xcrun', ['simctl', 'list', 'devices', '-j']),
  ]);
  return {
    runtimes: parseJson(runtimeResult, 'simctl runtime discovery').runtimes || [],
    deviceTypes: parseJson(typeResult, 'simctl device-type discovery').devicetypes || [],
    devices: flattenDevices(parseJson(deviceResult, 'simctl device discovery')),
  };
}

async function readTemplate(repoPath) {
  const localTemplate = path.join(repoPath, TEMPLATE_RELATIVE_PATH);
  const fallbackTemplate = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'quality', 'ios-simulator-device-profile.template.json');
  const content = await readOptional(localTemplate) || await readOptional(fallbackTemplate);
  if (!content) throw new Error('iOS Simulator profile template is unavailable');
  return JSON.parse(content);
}

function buildProfile(template, identity, runtime, deviceType, deviceName) {
  const profile = structuredClone(template);
  profile.schemaVersion = 3;
  profile.projectId = identity.projectId;
  profile.configurationStatus = 'managed';
  profile.provisioning = {
    strategy: 'deterministic-project-simulator',
    deviceTypeIdentifier: deviceType.identifier,
  };
  profile.simulator.steadyState = 'one-persistent-device-per-family';
  profile.simulator.deviceSelectors = {
    iphone: { enabled: true, name: deviceName, runtime: runtime.identifier },
    ipad: { enabled: false },
  };
  delete profile.simulator.deviceSelector;
  profile.simulator.manualAcceptance = {
    scheme: identity.scheme,
    bundleId: identity.manualBundleId,
    preserveAppData: true,
  };
  profile.simulator.automation = {
    scheme: identity.scheme,
    appBundleId: identity.manualBundleId,
    destination: 'same-device',
    mutationScope: 'app-container-only',
    parallelUiWorkers: 1,
    runnerBundleIds: identity.uiTestBundleId ? [uiTestRunnerBundleId(identity.uiTestBundleId)] : [],
  };
  profile.simulator.installationPolicy = {
    mode: 'single-canonical-app-replace',
    canonicalBundleId: identity.manualBundleId,
    legacyBundleIds: unique([
      ...(Array.isArray(identity.legacyBundleIds) ? identity.legacyBundleIds : []),
      identity.automationBundleId,
      `${identity.manualBundleId}.automation`,
    ]).filter((bundleId) => bundleId !== identity.manualBundleId),
    replaceExisting: true,
    preserveAppData: true,
  };
  profile.simulator.bundleAllowlist = [
    { bundleId: identity.manualBundleId, role: 'manual-app' },
    ...(identity.uiTestBundleId ? [{ bundleId: uiTestRunnerBundleId(identity.uiTestBundleId), role: 'ui-test-runner' }] : []),
  ];
  return profile;
}

async function backupExistingProfile(profilePath, content) {
  if (!content) return '';
  const digest = crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
  const backupPath = path.join(path.dirname(profilePath), 'migrations', `ios-simulator-device-profile.${digest}.json`);
  const exists = await fs.stat(backupPath).then((stat) => stat.isFile()).catch(() => false);
  if (!exists) await atomicWriteFile(backupPath, content, { mode: 0o600 });
  return backupPath;
}

export async function ensureProjectIosSimulator({
  repoPath,
  apply = false,
  runCapture = defaultRunCapture,
} = {}) {
  if (!repoPath) throw new Error('repoPath is required');
  const resolvedRepo = path.resolve(repoPath);
  const identity = await discoverIosProjectIdentity(resolvedRepo);
  if (!identity.valid) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: identity.issues.join('; ') };
  const inventory = await simulatorInventory(runCapture);
  const profilePath = path.join(resolvedRepo, PROFILE_RELATIVE_PATH);
  const existingContent = await readOptional(profilePath);
  let existingProfile = null;
  try { existingProfile = existingContent ? JSON.parse(existingContent) : null; } catch {}
  const existingProfileValid = existingProfile?.schemaVersion === 3
    && String(existingProfile.projectId || '').toLowerCase() === identity.projectId.toLowerCase()
    && validateIosSimulatorProfile(existingProfile).valid;
  let runtime = selectRuntime(inventory.runtimes);
  let deviceType = selectDeviceType(inventory.deviceTypes);
  let deviceName = runtime && deviceType ? `${deviceType.name} - ${identity.displayName} Dev` : '';
  if (existingProfileValid) {
    const selector = existingProfile.simulator.deviceSelectors.iphone;
    runtime = inventory.runtimes.find((candidate) => candidate.identifier === selector.runtime && candidate.isAvailable !== false) || null;
    deviceName = selector.name;
    const exactDevice = inventory.devices.find((device) => (
      device.isAvailable !== false && device.name === deviceName && device.runtime === selector.runtime
    ));
    const configuredType = existingProfile.provisioning?.deviceTypeIdentifier;
    deviceType = inventory.deviceTypes.find((candidate) => candidate.identifier === (exactDevice?.deviceTypeIdentifier || configuredType))
      || inventory.deviceTypes
        .filter((candidate) => deviceName.startsWith(`${candidate.name} -`))
        .sort((left, right) => right.name.length - left.name.length)[0]
      || null;
  }
  if (!runtime || !deviceType) {
    return {
      status: 'blocked', applied: false, repo: resolvedRepo, identity,
      reason: existingProfileValid
        ? 'the existing project Simulator profile references an unavailable runtime or unknown device type; it was preserved'
        : 'no available iOS runtime or iPhone Simulator device type is installed',
    };
  }
  const matches = inventory.devices.filter((device) => (
    device.isAvailable !== false && device.name === deviceName && device.runtime === runtime.identifier
  ));
  if (matches.length > 1) {
    return {
      status: 'blocked', applied: false, repo: resolvedRepo, identity,
      reason: `Simulator destination is ambiguous: ${matches.length} devices match ${deviceName} on ${runtime.identifier}`,
      matchingUdids: matches.map((device) => device.udid),
    };
  }
  const profile = existingProfileValid
    ? refreshIdentityOwnedProfile(existingProfile, identity)
    : buildProfile(await readTemplate(resolvedRepo), {
      ...identity,
      legacyBundleIds: unique([
        existingProfile?.simulator?.automation?.appBundleId,
        ...(Array.isArray(existingProfile?.simulator?.installationPolicy?.legacyBundleIds)
          ? existingProfile.simulator.installationPolicy.legacyBundleIds
          : []),
      ]),
    }, runtime, deviceType, deviceName);
  const validation = validateIosSimulatorProfile(profile);
  if (!validation.valid) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: 'generated Simulator profile is invalid', issues: validation.issues };
  const desiredContent = `${JSON.stringify(profile, null, 2)}\n`;
  const existingDevice = matches[0] || null;
  const actions = [
    { action: existingDevice ? 'reuse-device' : 'create-device', name: deviceName, runtime: runtime.identifier, deviceTypeIdentifier: deviceType.identifier },
    ...(existingContent === desiredContent ? [] : [{ action: existingContent ? 'update-profile' : 'create-profile', path: profilePath }]),
  ];
  if (!apply) {
    return { status: 'dry-run', applied: false, repo: resolvedRepo, profilePath, identity, device: existingDevice, profile, actions };
  }
  let createdUdid = '';
  try {
    if (!existingDevice) {
      const created = await runCapture('xcrun', ['simctl', 'create', deviceName, deviceType.identifier, runtime.identifier]);
      if (!created.ok) throw new Error(`simctl create failed: ${created.stderr || created.stdout}`);
      createdUdid = created.stdout.trim();
      if (!/^[0-9a-f-]{36}$/i.test(createdUdid)) throw new Error('simctl create did not return an exact UDID');
    }
    const after = flattenDevices(parseJson(await runCapture('xcrun', ['simctl', 'list', 'devices', '-j']), 'simctl device readback'));
    const selected = after.filter((device) => device.name === deviceName && device.runtime === runtime.identifier && device.isAvailable !== false);
    if (selected.length !== 1 || (createdUdid && selected[0].udid !== createdUdid)) {
      throw new Error('Simulator creation readback did not resolve one exact project device');
    }
    const backupPath = existingContent && existingContent !== desiredContent
      ? await backupExistingProfile(profilePath, existingContent)
      : '';
    if (existingContent !== desiredContent) await atomicWriteFile(profilePath, desiredContent, { mode: 0o600 });
    return {
      status: 'pass', applied: Boolean(createdUdid || existingContent !== desiredContent), repo: resolvedRepo,
      profilePath, backupPath, identity, device: selected[0], profile, actions,
    };
  } catch (error) {
    if (createdUdid) await runCapture('xcrun', ['simctl', 'delete', createdUdid]);
    return {
      status: 'fail', applied: false, repo: resolvedRepo, profilePath, identity,
      reason: error.message || String(error), rolledBackCreatedUdid: createdUdid,
    };
  }
}
