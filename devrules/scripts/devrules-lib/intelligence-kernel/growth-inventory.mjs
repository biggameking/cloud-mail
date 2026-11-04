import fs from 'node:fs/promises';
import path from 'node:path';

import {
  array,
  assertIntelligencePublicSafe,
  booleanValue,
  enumValue,
  exact,
  string,
  stringArray,
} from './contract-core.mjs';
import { intelligenceDigest } from './contract-core.mjs';

const MAX_INVENTORY_BYTES = 1024 * 1024;

function assertInventoryEntry(value, contractPath) {
  exact(value, [
    'assetId', 'path', 'kind', 'canonicalOwner', 'currentWriters', 'currentReaders',
    'stateAuthority', 'migrationDisposition', 'compatibilityMode', 'rollback',
    'cloudObserved', 'localValidationRequired', 'notes',
  ], [
    'assetId', 'path', 'kind', 'canonicalOwner', 'currentWriters', 'currentReaders',
    'stateAuthority', 'migrationDisposition', 'compatibilityMode', 'rollback',
    'cloudObserved', 'localValidationRequired', 'notes',
  ], contractPath);
  string(value.assetId, `${contractPath}.assetId`, { max: 160, pattern: /^[a-z0-9][a-z0-9._:-]{0,159}$/ });
  string(value.path, `${contractPath}.path`, { max: 1000, pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$)).+$/ });
  enumValue(value.kind, ['command', 'state', 'report', 'rule', 'workflow', 'memory', 'delivery', 'adapter'], `${contractPath}.kind`);
  string(value.canonicalOwner, `${contractPath}.canonicalOwner`, { max: 500 });
  stringArray(value.currentWriters, `${contractPath}.currentWriters`, { max: 64, unique: true, itemMax: 1000 });
  stringArray(value.currentReaders, `${contractPath}.currentReaders`, { max: 64, unique: true, itemMax: 1000 });
  enumValue(value.stateAuthority, ['canonical', 'candidate', 'derived', 'delivery-evidence', 'none'], `${contractPath}.stateAuthority`);
  enumValue(value.migrationDisposition, ['retain-owner', 'adapt-as-signal', 'delegate-to-kernel', 'replace-after-local-proof', 'retire-after-local-proof'], `${contractPath}.migrationDisposition`);
  enumValue(value.compatibilityMode, ['unchanged', 'read-only-adapter', 'forwarding-wrapper', 'migration-required'], `${contractPath}.compatibilityMode`);
  string(value.rollback, `${contractPath}.rollback`, { max: 2000 });
  booleanValue(value.cloudObserved, `${contractPath}.cloudObserved`);
  booleanValue(value.localValidationRequired, `${contractPath}.localValidationRequired`);
  string(value.notes, `${contractPath}.notes`, { max: 3000, allowEmpty: true });
  return value;
}

export function assertSelfGrowthAssetInventory(value, contractPath = '$') {
  exact(value, ['schemaVersion', 'generatedAt', 'scope', 'entries', 'singleWriterTarget', 'localValidationRequired'], ['schemaVersion', 'generatedAt', 'scope', 'entries', 'singleWriterTarget', 'localValidationRequired'], contractPath);
  if (value.schemaVersion !== 1) throw new Error('self-growth asset inventory schemaVersion must be 1');
  string(value.generatedAt, `${contractPath}.generatedAt`, { max: 32 });
  string(value.scope, `${contractPath}.scope`, { max: 1000 });
  array(value.entries, `${contractPath}.entries`, { min: 1, max: 512 })
    .forEach((entry, index) => assertInventoryEntry(entry, `${contractPath}.entries[${index}]`));
  string(value.singleWriterTarget, `${contractPath}.singleWriterTarget`, { max: 1000 });
  booleanValue(value.localValidationRequired, `${contractPath}.localValidationRequired`);
  const ids = value.entries.map((entry) => entry.assetId);
  if (new Set(ids).size !== ids.length) throw new Error('self-growth asset inventory contains duplicate assetId values');
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}

async function readInventory(root, inventoryPath) {
  const relative = String(inventoryPath || 'docs/intelligence-kernel/self-growth-asset-inventory.json').replaceAll('\\', '/').replace(/^\.\//, '');
  if (!relative || path.posix.isAbsolute(relative) || relative.split('/').includes('..')) {
    throw new Error('inventory path must be repository-relative');
  }
  const canonicalRoot = await fs.realpath(root);
  const target = path.join(canonicalRoot, relative);
  const state = await fs.lstat(target).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
  if (!state?.isFile() || state.isSymbolicLink()) throw new Error(`inventory must be a regular non-symlink file: ${relative}`);
  if (state.size > MAX_INVENTORY_BYTES) throw new Error(`inventory exceeds ${MAX_INVENTORY_BYTES} bytes`);
  const canonicalTarget = await fs.realpath(target);
  if (!canonicalTarget.startsWith(canonicalRoot + path.sep)) throw new Error('Growth inventory escapes its repository; paths must be confined');
  const value = JSON.parse(await fs.readFile(canonicalTarget, 'utf8'));
  assertSelfGrowthAssetInventory(value);
  return { relative, value };
}

export async function auditSelfGrowthAssetInventory(root, options = {}) {
  const { relative, value } = await readInventory(root, options.inventoryPath);
  const issues = [];
  const canonicalRoot = await fs.realpath(root);
  for (const entry of value.entries) {
    const target = path.join(canonicalRoot, entry.path);
    const state = await fs.lstat(target).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
    if (!state) { issues.push(`inventory path is missing: ${entry.path}`); continue; }
    const canonicalTarget = await fs.realpath(target);
    if (state.isSymbolicLink() || !canonicalTarget.startsWith(canonicalRoot + path.sep)) issues.push(`inventory path escapes or is not confined to its repository: ${entry.path}`);
  }
  const delegated = value.entries.filter((entry) => entry.migrationDisposition === 'delegate-to-kernel');
  if (delegated.length !== 1 || delegated[0].path !== value.singleWriterTarget) {
    issues.push('inventory must identify exactly one delegate-to-kernel single writer target');
  }
  const canonicalTakeovers = value.entries.filter((entry) => (
    ['memory-governance', 'retrospective-evidence-governance', 'self-iteration-delivery', 'outcome-evidence-governance'].includes(entry.canonicalOwner)
    && entry.migrationDisposition === 'delegate-to-kernel'
  ));
  if (canonicalTakeovers.length) issues.push('inventory attempts to transfer an existing canonical owner to the Kernel');
  return {
    schemaVersion: 1,
    status: issues.length ? 'error' : 'pass',
    inventoryPath: relative,
    inventoryDigest: intelligenceDigest(value),
    entryCount: value.entries.length,
    localValidationRequired: value.localValidationRequired,
    issues,
  };
}
