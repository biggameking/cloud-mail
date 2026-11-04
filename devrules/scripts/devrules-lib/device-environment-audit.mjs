import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROXY_FLAGS = [
  'HTTPEnable',
  'HTTPSEnable',
  'SOCKSEnable',
  'ProxyAutoConfigEnable',
  'ProxyAutoDiscoveryEnable',
];
const HOME_CONFIGS = ['.zshrc', '.zprofile', '.bashrc', '.bash_profile', '.gitconfig', '.npmrc'];

export function parseProxyFlags(raw) {
  const flags = {};
  for (const key of PROXY_FLAGS) {
    const match = String(raw).match(new RegExp(`^\\s*${key}\\s*:\\s*([01])\\s*$`, 'm'));
    flags[key] = match ? Number(match[1]) : null;
  }
  return flags;
}

function pathStatus(target, fsApi) {
  try {
    const stat = fsApi.lstatSync(target);
    return {
      state: stat.isSymbolicLink() ? 'symlink' : stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other',
      sizeBytes: stat.isFile() ? stat.size : null,
    };
  } catch (error) {
    return { state: error?.code === 'ENOENT' ? 'absent' : 'unavailable', sizeBytes: null };
  }
}

function homeRelativePath(homeDir, candidate, fsApi) {
  if (!path.isAbsolute(candidate)) throw new Error('--app-path must be absolute');
  const normalized = path.resolve(candidate);
  const relative = path.relative(homeDir, normalized);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('--app-path must identify one exact path below the user home');
  }
  const parts = relative.split(path.sep);
  for (let index = 1; index < parts.length; index += 1) {
    const ancestor = path.join(homeDir, ...parts.slice(0, index));
    try {
      if (fsApi.lstatSync(ancestor).isSymbolicLink()) throw new Error('--app-path cannot traverse a symbolic link');
    } catch (error) {
      if (error?.code === 'ENOENT') break;
      throw error;
    }
  }
  return { normalized, display: `$HOME/${relative}` };
}

export function collectDeviceEnvironmentAudit(options = {}) {
  const platform = options.platform || process.platform;
  if (platform !== 'darwin') {
    return { schemaVersion: 1, status: 'unsupported', platform, readOnly: true };
  }
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const fsApi = options.fsApi || fs;
  const env = options.env || process.env;
  const prefix = options.envPrefix || '';
  if (prefix && !/^[A-Z][A-Z0-9_]*$/.test(prefix)) throw new Error('--env-prefix must be an uppercase environment-variable prefix');

  let systemProxy;
  try {
    const raw = options.scutilOutput ?? (options.execFileSync || execFileSync)('/usr/sbin/scutil', ['--proxy'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
    });
    const flags = parseProxyFlags(raw);
    systemProxy = { status: Object.values(flags).every((value) => value !== null) ? 'observed' : 'partial', flags };
  } catch {
    systemProxy = { status: 'unavailable', flags: Object.fromEntries(PROXY_FLAGS.map((key) => [key, null])) };
  }

  const interfaces = options.networkInterfaces || os.networkInterfaces();
  const tunnelInterfaceNames = Object.keys(interfaces).filter((name) => /^utun\d+$/.test(name)).sort();
  const appPaths = (options.appPaths || []).map((candidate) => {
    const { normalized, display } = homeRelativePath(homeDir, candidate, fsApi);
    return { path: display, ...pathStatus(normalized, fsApi) };
  });
  const configFiles = HOME_CONFIGS.map((relative) => ({
    path: `$HOME/${relative}`,
    ...pathStatus(path.join(homeDir, relative), fsApi),
  }));
  const environmentNames = Object.keys(env).filter((name) =>
    /(?:^|_)PROXY$/i.test(name) || (prefix && name.startsWith(prefix))).sort();

  return {
    schemaVersion: 1,
    status: systemProxy.status === 'observed' ? 'observed' : 'partial',
    platform,
    readOnly: true,
    timeZone: options.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    systemProxy,
    tunnelInterfaces: { names: tunnelInterfaceNames, meaning: 'interface names only; traffic capture and egress unverified' },
    environmentNames,
    configFiles,
    appPaths,
    limitations: [
      'No configuration contents, environment values, Keychain items, or app data were read.',
      'Presence and age do not establish residue, account identity, or permission to delete.',
      'Proxy flags and tunnel interface names do not prove the selected route or provider eligibility.',
    ],
  };
}
