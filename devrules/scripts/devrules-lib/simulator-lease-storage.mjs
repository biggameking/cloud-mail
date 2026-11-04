import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { withFileLock } from './safe-files.mjs';
import { LEGACY_SCHEMA_VERSION, SCHEMA_VERSION, emptyRegistry, validRegistry } from './simulator-lease-contract.mjs';

export function defaultSimulatorLeaseFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'simulator-leases.json');
}

export async function readSimulatorLeaseRegistry({ filePath = defaultSimulatorLeaseFile() } = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) return {
      available: false, filePath, registry: emptyRegistry(), migrationRequired: false,
      error: 'lease registry must be a regular file',
    };
    const registry = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const valid = registry?.schemaVersion === LEGACY_SCHEMA_VERSION
      ? validRegistry(registry, LEGACY_SCHEMA_VERSION)
      : registry?.schemaVersion === SCHEMA_VERSION && validRegistry(registry, SCHEMA_VERSION);
    if (!valid) return {
      available: false, filePath, registry: emptyRegistry(), migrationRequired: false,
      error: 'lease registry schema is invalid',
    };
    return {
      available: true,
      filePath,
      registry,
      migrationRequired: registry.schemaVersion === LEGACY_SCHEMA_VERSION,
      error: '',
    };
  } catch (error) {
    if (error?.code === 'ENOENT') return {
      available: true, filePath, registry: emptyRegistry(), migrationRequired: false, error: '',
    };
    return { available: false, filePath, registry: emptyRegistry(), migrationRequired: false, error: error.message || String(error) };
  }
}

export async function withRegistryLock(filePath, operation) {
  // Dead local holders recover after a grace period; live, foreign, or
  // unknown owners remain protected by the shared lock identity checks.
  return withFileLock(`${filePath}.lock`, operation, { waitMs: 250, staleMs: 60_000 });
}

export async function writeRegistryUnlocked(filePath, registry) {
  const temporaryDirectory = await fs.mkdtemp(path.join(path.dirname(filePath), '.simulator-lease-'));
  const tempPath = path.join(temporaryDirectory, 'registry.json');
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(registry, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await fs.rename(tempPath, filePath);
  } finally { await fs.rm(temporaryDirectory, { recursive: true, force: true }).catch(() => {}); }
}
