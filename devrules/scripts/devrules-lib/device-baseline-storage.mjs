import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile } from './safe-files.mjs';
import { currentDeviceId, normalizeDeviceId } from './device-identity.mjs';

function pathApiFor(platform) {
  return platform === 'win32' ? path.win32 : path;
}

function isUnsafeRoot(candidate, homeDir, pathApi) {
  const resolved = pathApi.resolve(candidate);
  return resolved === pathApi.resolve(homeDir) || resolved === pathApi.parse(resolved).root;
}

export function deviceBaselinePaths(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const pathApi = pathApiFor(platform);
  const homeDir = options.homeDir || os.homedir();
  const deviceId = options.deviceId
    ? normalizeDeviceId(options.deviceId)
    : currentDeviceId({ env, hostname: options.hostname });
  let configBase;
  if (options.configRoot) {
    configBase = options.configRoot;
  } else if (platform === 'win32') {
    configBase = env.LOCALAPPDATA && String(env.LOCALAPPDATA).trim()
      ? env.LOCALAPPDATA
      : pathApi.join(homeDir, 'AppData', 'Local');
    configBase = pathApi.join(configBase, 'devrules');
  } else {
    configBase = pathApi.join(homeDir, '.config', 'devrules');
  }
  const root = pathApi.resolve(configBase, 'devices', deviceId);
  if (isUnsafeRoot(root, homeDir, pathApi)) throw new Error(`unsafe device baseline root: ${root}`);
  return {
    platform,
    deviceId,
    root,
    baselinePath: pathApi.join(root, 'baseline.json'),
    speechPreferencesPath: pathApi.join(root, 'speech-corrections.json'),
    lockPath: pathApi.join(root, '.state.lock'),
  };
}

export async function readPrivateJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    if (error instanceof SyntaxError) throw new Error(`invalid private JSON: ${filePath}`);
    throw error;
  }
}

export async function writePrivateJson(filePath, value) {
  const directory = path.dirname(filePath);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700).catch(() => {});
  await atomicWriteFile(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await fs.chmod(filePath, 0o600).catch(() => {});
}

export async function privatePathPermissions(paths) {
  if (paths.platform === 'win32') return { supported: false, root: null, baseline: null, speechPreferences: null };
  const mode = async (filePath) => fs.stat(filePath).then((stat) => stat.mode & 0o777).catch(() => null);
  return {
    supported: true,
    root: await mode(paths.root),
    baseline: await mode(paths.baselinePath),
    speechPreferences: await mode(paths.speechPreferencesPath),
  };
}
