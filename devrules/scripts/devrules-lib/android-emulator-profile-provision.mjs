import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { atomicWriteFile } from './safe-files.mjs';
import { canonicalProjectId } from './project-build-cache.mjs';
import { validateAndroidEmulatorProfile } from './android-emulator-profile.mjs';

const PROFILE_RELATIVE_PATH = path.join('devrules', 'memory', 'android-emulator-device-profile.json');
const TEMPLATE_RELATIVE_PATH = path.join('devrules', 'templates', 'quality', 'android-emulator-device-profile.template.json');

async function defaultRunCapture(command, args, { input = '', timeoutMs = 30_000 } = {}) {
  return new Promise((resolve) => {
    const isWindowsBatch = process.platform === 'win32' && /\.(?:bat|cmd)$/i.test(command);
    const executable = isWindowsBatch ? (process.env.ComSpec || 'cmd.exe') : command;
    const executableArgs = isWindowsBatch
      ? ['/d', '/s', '/c', `"${[command, ...args].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(' ')}"`]
      : args;
    const child = spawn(executable, executableArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: isWindowsBatch,
    });
    let stdout = '';
    let stderr = '';
    let finished = false;
    const timer = setTimeout(() => {
      if (!finished) child.kill('SIGTERM');
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      finished = true;
      clearTimeout(timer);
      resolve({ ok: false, stdout, stderr: stderr || error.message, code: error.code });
    });
    child.on('close', (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout, stderr: stderr || (signal ? `terminated by ${signal}` : ''), code });
    });
    if (input) child.stdin.write(input);
    child.stdin.end();
  });
}

async function readOptional(filePath) {
  try { return await fs.readFile(filePath, 'utf8'); } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

function unique(values) {
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
}

async function candidateGradleFiles(repoPath) {
  const roots = [
    repoPath,
    path.join(repoPath, 'android'),
    path.join(repoPath, 'androidApp'),
    path.join(repoPath, 'src-tauri', 'gen', 'android'),
  ];
  const workspaceAppsRoot = path.join(repoPath, 'apps');
  for (const entry of await fs.readdir(workspaceAppsRoot, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const appRoot = path.join(workspaceAppsRoot, entry.name);
    roots.push(appRoot, path.join(appRoot, 'android'));
  }
  const files = [];
  for (const root of unique(roots)) {
    for (const relative of ['build.gradle', 'build.gradle.kts', 'app/build.gradle', 'app/build.gradle.kts']) {
      const candidate = path.join(root, relative);
      if ((await fs.stat(candidate).catch(() => null))?.isFile()) files.push(candidate);
    }
    for (const entry of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || ['.git', '.gradle', 'build', 'node_modules', 'devrules'].includes(entry.name)) continue;
      for (const name of ['build.gradle', 'build.gradle.kts']) {
        const candidate = path.join(root, entry.name, name);
        if ((await fs.stat(candidate).catch(() => null))?.isFile()) files.push(candidate);
      }
    }
  }
  return unique(files);
}

function gradleValues(text, key) {
  const pattern = new RegExp(`\\b${key}\\s*(?:=\\s*)?["']([A-Za-z][A-Za-z0-9_.]+)["']`, 'g');
  return [...String(text).matchAll(pattern)].map((match) => match[1]);
}

export async function discoverAndroidProjectIdentity(repoPath) {
  const resolvedRepo = path.resolve(repoPath);
  const files = await candidateGradleFiles(resolvedRepo);
  const texts = await Promise.all(files.map(async (filePath) => ({ filePath, content: await readOptional(filePath) })));
  const applicationIds = unique(texts.flatMap(({ content }) => gradleValues(content, 'applicationId')));
  const namespaces = unique(texts.flatMap(({ content }) => gradleValues(content, 'namespace')));
  const candidates = applicationIds.length ? applicationIds : namespaces;
  const primary = candidates.length === 1 ? candidates[0] : '';
  const projectName = path.basename(resolvedRepo);
  const issues = [];
  if (!primary) issues.push(`expected one Android applicationId; found ${candidates.join(', ') || 'none'}`);
  return {
    valid: issues.length === 0,
    issues,
    projectId: canonicalProjectId(projectName),
    displayName: projectName,
    manualApplicationId: primary,
    automationApplicationId: primary ? `${primary}.automation` : '',
    testPackageId: primary ? `${primary}.automation.test` : '',
    variant: 'debug',
    evidenceFiles: files.map((filePath) => path.relative(resolvedRepo, filePath)),
  };
}

export function resolveAndroidSdkRoot({
  env = process.env,
  homeDir = os.homedir(),
  platform = process.platform,
} = {}) {
  const candidates = unique([
    env.ANDROID_SDK_ROOT,
    env.ANDROID_HOME,
    platform === 'darwin' ? path.join(homeDir, 'Library', 'Android', 'sdk') : '',
    platform === 'win32' && env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Android', 'Sdk') : '',
    platform === 'linux' ? path.join(homeDir, 'Android', 'Sdk') : '',
  ]);
  return candidates[0] || '';
}

export function resolveAndroidAvdHome({
  env = process.env,
  homeDir = os.homedir(),
  platform = process.platform,
} = {}) {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  if (typeof env.ANDROID_AVD_HOME === 'string' && env.ANDROID_AVD_HOME.trim()) {
    return pathApi.resolve(env.ANDROID_AVD_HOME.trim());
  }
  if (typeof env.ANDROID_USER_HOME === 'string' && env.ANDROID_USER_HOME.trim()) {
    return pathApi.join(pathApi.resolve(env.ANDROID_USER_HOME.trim()), 'avd');
  }
  return pathApi.join(pathApi.resolve(homeDir), '.android', 'avd');
}

async function toolPath(sdkRoot, candidates) {
  const resolved = [];
  for (const relative of candidates) {
    const candidate = path.join(sdkRoot, relative);
    resolved.push(candidate);
    if ((await fs.stat(candidate).catch(() => null))?.isFile()) return candidate;
  }
  return resolved[0] || '';
}

function parseAvdNames(text) {
  return unique(String(text).split(/\r?\n/).filter((line) => /^[A-Za-z0-9_.-]+$/.test(line.trim())));
}

function parseSystemImages(text) {
  return unique([...String(text).matchAll(/system-images;android-(\d+);([A-Za-z0-9_.-]+);([A-Za-z0-9_.-]+)/g)].map((match) => match[0]));
}

function systemImageScore(image, arch = process.arch) {
  const [, api = '0', channel = '', abi = ''] = image.match(/^system-images;android-(\d+);([^;]+);([^;]+)$/) || [];
  const architectureBonus = arch === 'arm64' ? (abi === 'arm64-v8a' ? 1000 : 0) : (abi === 'x86_64' ? 1000 : 0);
  const channelBonus = channel === 'google_apis' ? 300 : channel.includes('playstore') ? 200 : 100;
  return Number(api) * 10 + architectureBonus + channelBonus;
}

function selectSystemImage(images, arch) {
  return [...images].sort((left, right) => systemImageScore(right, arch) - systemImageScore(left, arch))[0] || '';
}

function parseDeviceIds(text) {
  const compact = unique(String(text).split(/\r?\n/).map((line) => line.trim()).filter((line) => /^[A-Za-z0-9_.-]+$/.test(line)));
  if (compact.length) return compact;
  return unique([...String(text).matchAll(/^id:\s+\d+\s+or\s+"([^"]+)"/gm)].map((match) => match[1]));
}

function selectDeviceId(ids) {
  return ids.find((id) => /^pixel(?:_|$)/i.test(id)) || ids.find((id) => /pixel/i.test(id)) || ids[0] || '';
}

function profileAvdName(projectId) {
  return `${projectId.replace(/[^a-z0-9_.-]+/gi, '-').slice(0, 64)}-android-dev`;
}

function buildProfile(template, identity, { avdName, deviceId, systemImage }) {
  const profile = structuredClone(template);
  const abi = systemImage.split(';')[3];
  profile.schemaVersion = 1;
  profile.projectId = identity.projectId;
  profile.configurationStatus = 'managed';
  profile.provisioning = { strategy: 'deterministic-project-avd', createdShutdown: true };
  profile.emulator.selector = { avdName, deviceId, systemImage, abi };
  profile.emulator.manualAcceptance = { applicationId: identity.manualApplicationId, variant: identity.variant, preserveAppData: true };
  profile.emulator.automation = {
    applicationId: identity.automationApplicationId,
    mutationScope: 'app-data-and-project-packages-only',
    parallelUiWorkers: 1,
    testPackageIds: [identity.testPackageId],
  };
  profile.emulator.packageAllowlist = [
    { packageId: identity.manualApplicationId, role: 'manual-app' },
    { packageId: identity.automationApplicationId, role: 'automation-app' },
    { packageId: identity.testPackageId, role: 'test-package' },
  ];
  return profile;
}

async function readTemplate(repoPath) {
  const local = path.join(repoPath, TEMPLATE_RELATIVE_PATH);
  const fallback = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates', 'quality', 'android-emulator-device-profile.template.json');
  const content = await readOptional(local) || await readOptional(fallback);
  if (!content) throw new Error('Android Emulator profile template is unavailable');
  return JSON.parse(content);
}

async function backupExistingProfile(profilePath, content) {
  if (!content) return '';
  const digest = crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
  const backupPath = path.join(path.dirname(profilePath), 'migrations', `android-emulator-device-profile.${digest}.json`);
  if (!(await fs.stat(backupPath).catch(() => null))) await atomicWriteFile(backupPath, content, { mode: 0o600 });
  return backupPath;
}

function configImagePackage(configText) {
  const value = String(configText).match(/^image\.sysdir\.1\s*=\s*(.+)$/m)?.[1]?.trim().replace(/[\\/]+$/, '') || '';
  if (!value) return '';
  const normalized = value.replace(/\\/g, '/').split('/').filter(Boolean);
  const start = normalized.lastIndexOf('system-images');
  return start >= 0 ? normalized.slice(start).join(';') : '';
}

export async function ensureProjectAndroidEmulator({
  repoPath,
  apply = false,
  runCapture = defaultRunCapture,
  env = process.env,
  homeDir = os.homedir(),
  arch = process.arch,
  platform = process.platform,
  preferredAvdName = '',
} = {}) {
  if (!repoPath) throw new Error('repoPath is required');
  const resolvedRepo = path.resolve(repoPath);
  const identity = await discoverAndroidProjectIdentity(resolvedRepo);
  if (!identity.valid) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: identity.issues.join('; ') };
  const sdkRoot = resolveAndroidSdkRoot({ env, homeDir, platform });
  if (!sdkRoot) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: 'Android SDK root is not configured or discoverable' };
  const avdHome = resolveAndroidAvdHome({ env, homeDir, platform });
  const binarySuffix = platform === 'win32' ? '.bat' : '';
  const emulatorPath = await toolPath(sdkRoot, [path.join('emulator', `emulator${platform === 'win32' ? '.exe' : ''}`)]);
  const sdkmanagerPath = await toolPath(sdkRoot, [path.join('cmdline-tools', 'latest', 'bin', `sdkmanager${binarySuffix}`), path.join('tools', 'bin', `sdkmanager${binarySuffix}`)]);
  const avdmanagerPath = await toolPath(sdkRoot, [path.join('cmdline-tools', 'latest', 'bin', `avdmanager${binarySuffix}`), path.join('tools', 'bin', `avdmanager${binarySuffix}`)]);
  const [avdResult, imageResult, deviceResult] = await Promise.all([
    runCapture(emulatorPath, ['-list-avds']),
    runCapture(sdkmanagerPath, ['--list_installed']),
    runCapture(avdmanagerPath, ['list', 'device', '-c']),
  ]);
  if (!avdResult.ok) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: `Android Emulator discovery failed: ${avdResult.stderr || avdResult.stdout}` };
  if (!imageResult.ok) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: `installed Android system-image discovery failed: ${imageResult.stderr || imageResult.stdout}` };
  if (!deviceResult.ok) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: `Android device-definition discovery failed: ${deviceResult.stderr || deviceResult.stdout}` };

  const profilePath = path.join(resolvedRepo, PROFILE_RELATIVE_PATH);
  const existingContent = await readOptional(profilePath);
  let existingProfile = null;
  try { existingProfile = existingContent ? JSON.parse(existingContent) : null; } catch {}
  const existingValid = existingProfile
    && String(existingProfile.projectId || '').toLowerCase() === identity.projectId.toLowerCase()
    && validateAndroidEmulatorProfile(existingProfile).valid;
  const avdNames = parseAvdNames(avdResult.stdout);
  const systemImages = parseSystemImages(imageResult.stdout);
  const deviceIds = parseDeviceIds(deviceResult.stdout);
  const requestedAvdName = String(preferredAvdName || '').trim();
  if (requestedAvdName && !/^[A-Za-z0-9_.-]+$/.test(requestedAvdName)) {
    return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: 'preferred AVD name contains unsupported characters' };
  }
  const avdName = existingValid ? existingProfile.emulator.selector.avdName : (requestedAvdName || profileAvdName(identity.projectId));
  const systemImage = existingValid ? existingProfile.emulator.selector.systemImage : selectSystemImage(systemImages, arch);
  const deviceId = existingValid ? existingProfile.emulator.selector.deviceId : selectDeviceId(deviceIds);
  if (!systemImages.includes(systemImage)) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: `required Android system image is not installed: ${systemImage || 'none available'}` };
  if (!deviceIds.includes(deviceId)) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, reason: `required Android device definition is unavailable: ${deviceId || 'none available'}` };
  const exists = avdNames.includes(avdName);
  const configPath = path.join(avdHome, `${avdName}.avd`, 'config.ini');
  const avdPaths = [path.dirname(configPath), path.join(avdHome, `${avdName}.ini`)];
  const remainingAvdPaths = async () => {
    const present = await Promise.all(avdPaths.map(async (candidate) => {
      try { await fs.lstat(candidate); return candidate; } catch (error) {
        if (error?.code === 'ENOENT') return '';
        throw error;
      }
    }));
    return present.filter(Boolean);
  };
  if (!exists && (await remainingAvdPaths()).length) {
    return { status: 'blocked', applied: false, repo: resolvedRepo, profilePath, reason: `unlisted AVD paths already exist for ${avdName}; preserve them` };
  }
  const existingConfig = exists ? await readOptional(configPath) : '';
  if (exists && (!existingConfig || configImagePackage(existingConfig) !== systemImage)) {
    return { status: 'blocked', applied: false, repo: resolvedRepo, identity, profilePath, reason: `existing AVD ${avdName} does not prove the profiled system image ${systemImage}` };
  }
  const profile = existingValid ? existingProfile : buildProfile(await readTemplate(resolvedRepo), identity, { avdName, deviceId, systemImage });
  const validation = validateAndroidEmulatorProfile(profile);
  if (!validation.valid) return { status: 'blocked', applied: false, repo: resolvedRepo, identity, profilePath, reason: 'generated Android Emulator profile is invalid', issues: validation.issues };
  const desiredContent = `${JSON.stringify(profile, null, 2)}\n`;
  const actions = [
    { action: exists ? 'reuse-avd' : 'create-avd', avdName, deviceId, systemImage },
    ...(desiredContent === existingContent ? [] : [{ action: existingContent ? 'update-profile' : 'create-profile', path: profilePath }]),
  ];
  if (!apply) return { status: 'dry-run', applied: false, repo: resolvedRepo, profilePath, identity, profile, avd: { avdName, deviceId, systemImage, avdHome, configPath, exists }, actions };

  let created = false;
  let creationAttempted = false;
  let creationLock = '';
  try {
    await fs.mkdir(avdHome, { recursive: true });
    const lockPath = path.join(await fs.realpath(avdHome), `.${avdName}.devrules-create.lock`);
    try { await fs.mkdir(lockPath); } catch (lockError) {
      if (lockError?.code === 'EEXIST') return { status: 'blocked', applied: false, repo: resolvedRepo, profilePath, identity, reason: `AVD provisioning is already owned for ${avdName}` };
      throw lockError;
    }
    creationLock = lockPath;
    const lockedInventory = await runCapture(emulatorPath, ['-list-avds']);
    if (!lockedInventory.ok || parseAvdNames(lockedInventory.stdout).includes(avdName) !== exists) throw new Error('AVD inventory changed before provisioning; preserve it');
    if ((await readOptional(profilePath)) !== existingContent) throw new Error('AVD profile changed before provisioning; preserve it');
    if (exists && (await readOptional(configPath)) !== existingConfig) throw new Error('AVD configuration changed before provisioning; preserve it');
    if (!exists) {
      if ((await remainingAvdPaths()).length) throw new Error('AVD paths appeared before creation; preserve them');
      creationAttempted = true;
      const result = await runCapture(avdmanagerPath, ['create', 'avd', '-n', avdName, '-k', systemImage, '-d', deviceId], { input: 'no\n', timeoutMs: 60_000 });
      if (!result.ok) throw new Error(`avdmanager create failed: ${result.stderr || result.stdout}`);
      created = true;
    }
    const readback = await runCapture(emulatorPath, ['-list-avds']);
    if (!readback.ok || parseAvdNames(readback.stdout).filter((name) => name === avdName).length !== 1) throw new Error('AVD creation readback did not resolve one exact project AVD');
    const config = await readOptional(configPath);
    if (!config || configImagePackage(config) !== systemImage) throw new Error('AVD config readback does not match the selected system image');
    const backupPath = existingContent && existingContent !== desiredContent ? await backupExistingProfile(profilePath, existingContent) : '';
    if (existingContent !== desiredContent) await atomicWriteFile(profilePath, desiredContent, { mode: 0o600 });
    return { status: 'pass', applied: created || existingContent !== desiredContent, repo: resolvedRepo, profilePath, backupPath, identity, profile, avd: { avdName, deviceId, systemImage, avdHome, configPath, exists: true }, actions };
  } catch (error) {
    const rollback = { attempted: creationAttempted, verified: false, residualPaths: null, reason: '' };
    if (creationAttempted) {
      let deletion;
      let readback;
      try {
        deletion = await runCapture(avdmanagerPath, ['delete', 'avd', '-n', avdName]);
        readback = await runCapture(emulatorPath, ['-list-avds']);
      } catch (cleanupError) {
        rollback.reason = cleanupError.message || String(cleanupError);
      }
      try {
        rollback.residualPaths = await remainingAvdPaths();
        rollback.verified = deletion?.ok === true && readback?.ok === true
          && !parseAvdNames(readback.stdout).includes(avdName) && rollback.residualPaths.length === 0;
        if (!rollback.verified && !rollback.reason) rollback.reason = 'AVD rollback was not confirmed by deletion, inventory and path readback';
      } catch (cleanupError) {
        rollback.reason = `${rollback.reason ? `${rollback.reason}; ` : ''}AVD residual paths unknown: ${cleanupError.message || String(cleanupError)}`;
      }
    }
    return { status: 'fail', applied: false, repo: resolvedRepo, profilePath, identity, reason: error.message || String(error), rollback, rolledBackCreatedAvd: rollback.verified ? avdName : '' };
  } finally {
    if (creationLock) await fs.rmdir(creationLock);
  }
}
