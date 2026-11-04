import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const SCHEMA_VERSION = 1;

export function defaultExecutionLaneTrustFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'execution-lane-trust.json');
}

function emptyTrustRegistry() {
  return { schemaVersion: SCHEMA_VERSION, updatedAt: '', codexRealpaths: [] };
}

function validRegistry(registry) {
  return registry?.schemaVersion === SCHEMA_VERSION
    && typeof registry.updatedAt === 'string'
    && Array.isArray(registry.codexRealpaths)
    && registry.codexRealpaths.every((entry) => typeof entry === 'string' && path.isAbsolute(entry));
}

async function canonicalExecutable(commandPath) {
  if (!commandPath || !path.isAbsolute(commandPath)) return { ok: false, realpath: '', reason: 'Codex command path must be absolute' };
  try {
    const [stat, realpath] = await Promise.all([fs.stat(commandPath), fs.realpath(commandPath)]);
    if (!stat.isFile()) return { ok: false, realpath: '', reason: 'Codex command is not a regular file' };
    await fs.access(commandPath, fs.constants.X_OK);
    return { ok: true, realpath, reason: '' };
  } catch (error) {
    return { ok: false, realpath: '', reason: error.message || String(error) };
  }
}

export async function readExecutionLaneTrust({ filePath = defaultExecutionLaneTrustFile() } = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { available: false, initialized: false, filePath, registry: emptyTrustRegistry(), error: 'execution lane trust registry must be a regular file' };
    }
    const registry = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (!validRegistry(registry)) {
      return { available: false, initialized: false, filePath, registry: emptyTrustRegistry(), error: 'execution lane trust registry schema is invalid' };
    }
    const permissionsSecure = process.platform === 'win32' || (stat.mode & 0o077) === 0;
    return { available: true, initialized: true, permissionsSecure, filePath, registry, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { available: true, initialized: false, permissionsSecure: true, filePath, registry: emptyTrustRegistry(), error: '' };
    }
    return { available: false, initialized: false, filePath, registry: emptyTrustRegistry(), error: error.message || String(error) };
  }
}

export async function ensureExecutionLaneTrust({
  filePath = defaultExecutionLaneTrustFile(),
  commandPaths = [],
  apply = false,
  now = new Date(),
  requireSingleRealpath = false,
} = {}) {
  const canonical = [];
  for (const commandPath of commandPaths.filter(Boolean)) {
    const checked = await canonicalExecutable(commandPath);
    if (!checked.ok) {
      return { status: 'blocked', applied: false, filePath, initialized: false, trustedRealpaths: [], reason: checked.reason };
    }
    canonical.push(checked.realpath);
  }
  const unique = [...new Set(canonical)];
  if (requireSingleRealpath && unique.length > 1) {
    return {
      status: 'blocked', applied: false, filePath, initialized: false, trustedRealpaths: [],
      reason: 'legacy wake targets resolve to multiple Codex executables; explicit trust initialization is required',
    };
  }
  if (unique.length === 0) {
    const current = await readExecutionLaneTrust({ filePath });
    return {
      status: current.initialized ? 'pass' : 'missing', applied: false, filePath,
      initialized: current.initialized, trustedRealpaths: current.registry.codexRealpaths,
      reason: current.error || (current.initialized ? '' : 'no trusted Codex executable is initialized'),
    };
  }
  if (!apply) {
    const current = await readExecutionLaneTrust({ filePath });
    const merged = [...new Set([...current.registry.codexRealpaths, ...unique])];
    return {
      status: 'dry-run', applied: false, filePath, initialized: current.initialized,
      trustedRealpaths: merged, wouldChange: JSON.stringify(merged) !== JSON.stringify(current.registry.codexRealpaths),
      reason: '',
    };
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.chmod(path.dirname(filePath), 0o700).catch(() => {});
  return withFileLock(`${filePath}.lock`, async () => {
    const current = await readExecutionLaneTrust({ filePath });
    if (!current.available) {
      return { status: 'blocked', applied: false, filePath, initialized: false, trustedRealpaths: [], reason: current.error };
    }
    const merged = [...new Set([...current.registry.codexRealpaths, ...unique])];
    const changed = !current.initialized || JSON.stringify(merged) !== JSON.stringify(current.registry.codexRealpaths);
    if (!changed) {
      const mode = (await fs.stat(filePath)).mode & 0o777;
      const repairPermissions = process.platform !== 'win32' && mode !== 0o600;
      if (repairPermissions) await fs.chmod(filePath, 0o600);
      return { status: 'pass', applied: repairPermissions, filePath, initialized: true, trustedRealpaths: merged, reason: '' };
    }
    const registry = { schemaVersion: SCHEMA_VERSION, updatedAt: now.toISOString(), codexRealpaths: merged };
    await atomicWriteFile(filePath, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
    return { status: 'pass', applied: true, filePath, initialized: true, trustedRealpaths: merged, reason: '' };
  });
}

export async function executionLaneTrustedCommand({
  filePath = defaultExecutionLaneTrustFile(),
  commandPath,
} = {}) {
  const [current, checked] = await Promise.all([
    readExecutionLaneTrust({ filePath }),
    canonicalExecutable(commandPath),
  ]);
  if (!current.available || !current.initialized || current.permissionsSecure === false) {
    const reason = current.error
      || (current.permissionsSecure === false
        ? 'execution lane trust registry permissions are not private'
        : 'no trusted Codex executable is initialized');
    return { ok: false, realpath: checked.realpath, reason };
  }
  if (!checked.ok) return { ok: false, realpath: '', reason: checked.reason };
  if (!current.registry.codexRealpaths.includes(checked.realpath)) {
    return { ok: false, realpath: checked.realpath, reason: 'wake command is not a trusted Codex executable' };
  }
  return { ok: true, realpath: checked.realpath, reason: '' };
}
