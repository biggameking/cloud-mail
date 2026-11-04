import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const XBERG_VERSION = '1.0.12';
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const CHALLENGER_ADAPTER = path.resolve(MODULE_DIR, '..', 'content-inspection-challenger-adapter.py');

export function contentInspectionDependencyPaths(options = {}) {
  const configRoot = path.resolve(String(options.configRoot || options['config-root'] || path.join(os.homedir(), '.config', 'devrules')));
  const root = path.join(configRoot, 'content-inspection');
  return {
    configRoot,
    root,
    configPath: path.join(root, 'dependencies.json'),
    xbergRoot: path.join(root, 'xberg', XBERG_VERSION),
    xbergPythonPath: path.join(root, 'xberg', XBERG_VERSION, 'pythonpath'),
  };
}

async function readConfig(paths) {
  try {
    return JSON.parse(await fs.readFile(paths.configPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function validateConfig(config, paths) {
  if (config?.schemaVersion !== 1) return 'dependency config schema is unsupported';
  if (config?.xberg?.version !== XBERG_VERSION) return `dependency config must pin xberg ${XBERG_VERSION}`;
  if (!path.isAbsolute(config.xberg.python || '')) return 'configured Python path must be absolute';
  if (path.resolve(config.xberg.pythonPath || '') !== paths.xbergPythonPath) return 'configured xberg path is outside the managed version directory';
  if (config.xberg.localOnly !== true) return 'configured xberg must be local-only';
  if (config.xberg.ocrDefault !== false) return 'configured xberg must keep OCR disabled by default';
  return '';
}

async function validateManagedPaths(paths) {
  const checks = [
    [paths.configPath, 'file', 0o077],
    [paths.root, 'directory', 0o077],
    [paths.xbergRoot, 'directory', 0o077],
    [paths.xbergPythonPath, 'directory', 0o077],
  ];
  for (const [target, kind, forbiddenMode] of checks) {
    let stat;
    try {
      stat = await fs.lstat(target);
    } catch (error) {
      return `managed dependency path is unavailable: ${target} (${error.code || error.message})`;
    }
    if (stat.isSymbolicLink()) return `managed dependency path must not be a symbolic link: ${target}`;
    if (kind === 'file' ? !stat.isFile() : !stat.isDirectory()) return `managed dependency path has the wrong type: ${target}`;
    if (process.platform !== 'win32' && (stat.mode & forbiddenMode) !== 0) return `managed dependency path permissions are too broad: ${target}`;
  }
  return '';
}

async function verifyXberg(python, pythonPath, run = execFileAsync) {
  try {
    const { stdout } = await run(python, ['-c', 'import xberg; print(xberg.__version__)'], {
      encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
      env: { ...process.env, PYTHONPATH: pythonPath }, windowsHide: true,
    });
    const version = stdout.trim();
    return { healthy: version === XBERG_VERSION, version, reason: version === XBERG_VERSION ? '' : `expected ${XBERG_VERSION}, found ${version || 'unknown'}` };
  } catch (error) {
    return { healthy: false, version: '', reason: error.message };
  }
}

export async function contentInspectionDependencyStatus(options = {}, dependencies = {}) {
  const paths = contentInspectionDependencyPaths(options);
  const config = await readConfig(paths);
  if (!config?.xberg?.python || !config?.xberg?.pythonPath) {
    return { schemaVersion: 1, status: 'absent', engine: 'xberg', expectedVersion: XBERG_VERSION, paths, healthy: false, reason: 'xberg is not configured' };
  }
  const configIssue = validateConfig(config, paths);
  if (configIssue) {
    return { schemaVersion: 1, status: 'invalid', engine: 'xberg', expectedVersion: XBERG_VERSION, paths, healthy: false, reason: configIssue };
  }
  const pathIssue = await validateManagedPaths(paths);
  if (pathIssue) {
    return { schemaVersion: 1, status: 'invalid', engine: 'xberg', expectedVersion: XBERG_VERSION, paths, healthy: false, reason: pathIssue };
  }
  const verification = await verifyXberg(config.xberg.python, config.xberg.pythonPath, dependencies.run || execFileAsync);
  return { schemaVersion: 1, status: verification.healthy ? 'ready' : 'invalid', engine: 'xberg', expectedVersion: XBERG_VERSION, paths, config, ...verification };
}

async function writeConfig(paths, config) {
  await fs.mkdir(paths.root, { recursive: true, mode: 0o700 });
  await fs.chmod(paths.root, 0o700);
  const temporary = `${paths.configPath}.tmp-${process.pid}`;
  await fs.writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await fs.chmod(temporary, 0o600);
  await fs.rename(temporary, paths.configPath);
}

export async function installContentInspectionDependency(options = {}, dependencies = {}) {
  const python = path.resolve(String(options.python || process.env.DEVRULES_CONTENT_PYTHON || ''));
  if (!options.python && !process.env.DEVRULES_CONTENT_PYTHON) {
    throw new Error('content dependency install requires --python <Python 3.10+ executable> or DEVRULES_CONTENT_PYTHON');
  }
  const paths = contentInspectionDependencyPaths(options);
  const current = await contentInspectionDependencyStatus(options, dependencies);
  if (current.healthy) return { ...current, apply: options.apply === true, actions: [], status: 'current' };
  const actions = [{ action: options.apply ? 'install' : 'plan-install', engine: 'xberg', version: XBERG_VERSION, target: paths.xbergPythonPath, python }];
  if (options.apply !== true) return { schemaVersion: 1, status: 'dry-run', engine: 'xberg', expectedVersion: XBERG_VERSION, apply: false, paths, actions };
  const run = dependencies.run || execFileAsync;
  const stagingRoot = `${paths.xbergRoot}.installing-${process.pid}`;
  const stagingPythonPath = path.join(stagingRoot, 'pythonpath');
  await fs.mkdir(stagingPythonPath, { recursive: true, mode: 0o700 });
  try {
    await run(python, ['-m', 'pip', 'install', '--disable-pip-version-check', '--only-binary=:all:', '--no-deps', '--target', stagingPythonPath, `xberg==${XBERG_VERSION}`], {
      encoding: 'utf8', timeout: Number(options.timeoutMs || options['timeout-ms'] || 300_000), maxBuffer: 16 * 1024 * 1024, windowsHide: true,
      env: { ...process.env, PIP_NO_INPUT: '1' },
    });
    const verification = await verifyXberg(python, stagingPythonPath, run);
    if (!verification.healthy) throw new Error(`installed xberg verification failed: ${verification.reason}`);
    await fs.mkdir(path.dirname(paths.xbergRoot), { recursive: true, mode: 0o700 });
    try {
      await fs.access(paths.xbergRoot);
      throw new Error(`refusing to overwrite existing dependency directory: ${paths.xbergRoot}`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await fs.rename(stagingRoot, paths.xbergRoot);
    const config = {
      schemaVersion: 1,
      xberg: { version: XBERG_VERSION, python, pythonPath: paths.xbergPythonPath, localOnly: true, ocrDefault: false },
    };
    await writeConfig(paths, config);
    return { schemaVersion: 1, status: 'installed', engine: 'xberg', expectedVersion: XBERG_VERSION, version: verification.version, healthy: true, apply: true, paths, config, actions };
  } catch (error) {
    await fs.rm(stagingRoot, { recursive: true, force: true });
    throw error;
  }
}

export async function extractWithXberg(filePath, options = {}, dependencies = {}) {
  const status = await contentInspectionDependencyStatus(options, dependencies);
  if (!status.healthy) throw new Error(`xberg dependency is unavailable: ${status.reason}; run content dependency install xberg --python <path> --apply`);
  const run = dependencies.run || execFileAsync;
  const { stdout } = await run(status.config.xberg.python, [CHALLENGER_ADAPTER, 'xberg', path.resolve(filePath)], {
    encoding: 'utf8', timeout: Number(options.timeoutMs || options['timeout-ms'] || 60_000), maxBuffer: Number(options.maxBufferBytes || options['max-buffer-bytes'] || 64 * 1024 * 1024), windowsHide: true,
    env: { ...process.env, PYTHONPATH: status.config.xberg.pythonPath, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
  });
  return { text: stdout, parserId: `xberg-${status.version}`, localOnly: true };
}

export const CONTENT_INSPECTION_XBERG_VERSION = XBERG_VERSION;
