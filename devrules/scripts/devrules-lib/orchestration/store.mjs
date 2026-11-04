import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from '../safe-files.mjs';
import {
  ORCHESTRATION_SCHEMA_VERSION,
  ORCHESTRATION_RUN_STATUSES,
  ORCHESTRATION_TERMINAL_STATUSES,
  OrchestrationError,
  assertJsonValue,
  orchestrationDigest,
  safeRunId,
} from './contract.mjs';

const RECORD_TYPE = 'devrules-governed-orchestration-run';

function lstatOrNull(target) {
  return fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
}

async function ensurePrivateDirectory(directory) {
  const absolute = path.resolve(directory);
  let ancestor = absolute;
  while (ancestor !== path.dirname(ancestor)) {
    const stat = await lstatOrNull(ancestor);
    if (stat) {
      if (stat.isSymbolicLink()) throw new OrchestrationError('ORCH_STORE_SYMLINK_BLOCKED', `orchestration store path traverses a symlink: ${ancestor}`);
      if (ancestor === absolute && !stat.isDirectory()) throw new OrchestrationError('ORCH_STORE_PATH_INVALID', 'orchestration store root is not a directory');
    }
    ancestor = path.dirname(ancestor);
  }
  await fs.mkdir(absolute, { recursive: true, mode: 0o700 });
  const final = await fs.lstat(absolute);
  if (final.isSymbolicLink() || !final.isDirectory()) throw new OrchestrationError('ORCH_STORE_PATH_INVALID', 'orchestration store root is unsafe');
  if (process.platform !== 'win32') await fs.chmod(absolute, 0o700);
}

async function assertRegularOrMissing(filePath) {
  const stat = await lstatOrNull(filePath);
  if (stat?.isSymbolicLink() || (stat && !stat.isFile())) {
    throw new OrchestrationError('ORCH_STORE_SYMLINK_BLOCKED', `unsafe orchestration store entry: ${filePath}`);
  }
  return stat;
}

function semanticRecord(record) {
  const value = structuredClone(record);
  delete value.integrityDigest;
  return value;
}

export function sealOrchestrationRun(record) {
  const value = semanticRecord(record);
  value.schemaVersion = ORCHESTRATION_SCHEMA_VERSION;
  value.recordType = RECORD_TYPE;
  value.integrityDigest = orchestrationDigest(value);
  return value;
}

export function validateOrchestrationRun(record) {
  const issues = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) return ['run record must be one object'];
  try { safeRunId(record.runId); } catch (error) { issues.push(error.message); }
  if (record.schemaVersion !== ORCHESTRATION_SCHEMA_VERSION || record.recordType !== RECORD_TYPE) issues.push('run record identity is invalid');
  if (!ORCHESTRATION_RUN_STATUSES.includes(record.status)) issues.push('run status is invalid');
  if (!Number.isSafeInteger(record.revision) || record.revision < 1) issues.push('run revision is invalid');
  for (const key of ['graphDigest', 'sessionIdentityDigest', 'repositoryIdentityDigest']) {
    if (!/^sha256:[0-9a-f]{64}$/.test(record[key] || '')) issues.push(`${key} is invalid`);
  }
  if (!record.graphSummary || !Array.isArray(record.graphSummary.order) || !Array.isArray(record.graphSummary.nodes)) issues.push('graph summary is invalid');
  if (!record.nodes || typeof record.nodes !== 'object' || Array.isArray(record.nodes)) issues.push('node receipt map is invalid');
  if (!record.budget || !record.usage || !record.cleanup || !record.acceptanceOwner) issues.push('run accounting fields are missing');
  if (!Number.isFinite(Date.parse(String(record.createdAt || ''))) || !Number.isFinite(Date.parse(String(record.updatedAt || '')))) issues.push('run timestamps are invalid');
  try { assertJsonValue(semanticRecord(record), 'orchestration run record', { maxBytes: 8 * 1024 * 1024, maxDepth: 40 }); } catch (error) { issues.push(error.message); }
  if (record.integrityDigest !== orchestrationDigest(semanticRecord(record))) issues.push('run integrity digest is invalid');
  return issues;
}

function validateStored(record) {
  const issues = validateOrchestrationRun(record);
  if (issues.length) throw new OrchestrationError('ORCH_STORE_INTEGRITY_FAILED', `stored orchestration run is invalid: ${issues.join('; ')}`);
  return Object.freeze(structuredClone(record));
}

export function createMemoryOrchestrationStore() {
  const records = new Map();
  return Object.freeze({
    kind: 'ephemeral-memory',
    async create(record) {
      const sealed = sealOrchestrationRun(record);
      if (records.has(sealed.runId)) throw new OrchestrationError('ORCH_RUN_EXISTS', `orchestration run already exists: ${sealed.runId}`);
      validateStored(sealed);
      records.set(sealed.runId, sealed);
      return validateStored(sealed);
    },
    async put(record, options = {}) {
      const id = safeRunId(record.runId);
      const current = records.get(id);
      if (!current) throw new OrchestrationError('ORCH_RUN_MISSING', `orchestration run is missing: ${id}`);
      if (options.expectedIntegrityDigest && current.integrityDigest !== options.expectedIntegrityDigest) {
        throw new OrchestrationError('ORCH_STORE_CONFLICT', 'orchestration run changed concurrently');
      }
      const sealed = sealOrchestrationRun(record);
      validateStored(sealed);
      records.set(id, sealed);
      return validateStored(sealed);
    },
    async get(runId) {
      const record = records.get(safeRunId(runId));
      return record ? validateStored(record) : null;
    },
    async list() { return [...records.values()].map(validateStored).sort((left, right) => left.createdAt.localeCompare(right.createdAt)); },
  });
}

export function createPrivateOrchestrationStore(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'governed-orchestration'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) throw new OrchestrationError('ORCH_STORE_ROOT_UNSAFE', `unsafe orchestration store root: ${dataRoot}`);
  const maxRuns = Math.max(1, Math.min(Number(options.maxRuns || 64), 512));
  const maxBytes = Math.max(1024 * 1024, Math.min(Number(options.maxBytes || 32 * 1024 * 1024), 256 * 1024 * 1024));
  const maxRunBytes = Math.max(128 * 1024, Math.min(Number(options.maxRunBytes || 8 * 1024 * 1024), maxBytes));
  const lockPath = path.join(dataRoot, '.orchestration.lock');
  const target = (runId) => path.join(dataRoot, `${safeRunId(runId)}.json`);

  async function prepare() { await ensurePrivateDirectory(dataRoot); }

  async function read(runId) {
    const filePath = target(runId);
    if (!await assertRegularOrMissing(filePath)) return null;
    return validateStored(JSON.parse(await fs.readFile(filePath, 'utf8')));
  }

  async function entries() {
    const stat = await lstatOrNull(dataRoot);
    if (!stat) return [];
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new OrchestrationError('ORCH_STORE_PATH_INVALID', 'orchestration store root is unsafe');
    const directoryEntries = await fs.readdir(dataRoot, { withFileTypes: true });
    const records = [];
    for (const entry of directoryEntries.filter(({ name }) => name.endsWith('.json')).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink() || !entry.isFile()) throw new OrchestrationError('ORCH_STORE_SYMLINK_BLOCKED', `unsafe orchestration store entry: ${entry.name}`);
      records.push(await read(entry.name.slice(0, -5)));
    }
    return records;
  }

  async function prune(extraBytes, keepId) {
    const records = await entries();
    const rows = await Promise.all(records.map(async (record) => ({
      record,
      bytes: (await fs.stat(target(record.runId))).size,
    })));
    let totalBytes = rows.reduce((sum, row) => sum + row.bytes, 0);
    const removable = rows
      .filter(({ record }) => record.runId !== keepId && ORCHESTRATION_TERMINAL_STATUSES.includes(record.status))
      .sort((left, right) => left.record.updatedAt.localeCompare(right.record.updatedAt));
    while ((rows.length >= maxRuns || totalBytes + extraBytes > maxBytes) && removable.length) {
      const row = removable.shift();
      await fs.rm(target(row.record.runId), { force: true });
      rows.splice(rows.indexOf(row), 1);
      totalBytes -= row.bytes;
    }
    if (rows.length >= maxRuns || totalBytes + extraBytes > maxBytes) {
      throw new OrchestrationError('ORCH_STORE_LIMIT_EXCEEDED', 'private orchestration store is full of active or retained runs');
    }
  }

  async function write(record, options = {}) {
    const sealed = sealOrchestrationRun(record);
    const issues = validateOrchestrationRun(sealed);
    if (issues.length) throw new OrchestrationError('ORCH_RUN_RECORD_INVALID', issues.join('; '));
    const content = `${JSON.stringify(sealed, null, 2)}\n`;
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > maxRunBytes) throw new OrchestrationError('ORCH_STORE_RUN_TOO_LARGE', `orchestration run exceeds ${maxRunBytes} bytes`);
    const filePath = target(sealed.runId);
    await assertRegularOrMissing(filePath);
    const current = await read(sealed.runId);
    if (options.createOnly && current) throw new OrchestrationError('ORCH_RUN_EXISTS', `orchestration run already exists: ${sealed.runId}`);
    if (!options.createOnly && !current) throw new OrchestrationError('ORCH_RUN_MISSING', `orchestration run is missing: ${sealed.runId}`);
    if (options.expectedIntegrityDigest && current?.integrityDigest !== options.expectedIntegrityDigest) {
      throw new OrchestrationError('ORCH_STORE_CONFLICT', 'orchestration run changed concurrently');
    }
    await prune(current ? Math.max(0, bytes - Buffer.byteLength(JSON.stringify(current), 'utf8')) : bytes, sealed.runId);
    await atomicWriteFile(filePath, content, { mode: 0o600 });
    if (process.platform !== 'win32') await fs.chmod(filePath, 0o600);
    return validateStored(sealed);
  }

  return Object.freeze({
    kind: 'private-device',
    dataRoot,
    limits: Object.freeze({ maxRuns, maxBytes, maxRunBytes }),
    async create(record) {
      await prepare();
      return withFileLock(lockPath, () => write(record, { createOnly: true }), { waitMs: Number(options.lockWaitMs || 500) });
    },
    async put(record, putOptions = {}) {
      await prepare();
      return withFileLock(lockPath, () => write(record, putOptions), { waitMs: Number(options.lockWaitMs || 500) });
    },
    async get(runId) {
      const stat = await lstatOrNull(dataRoot);
      if (!stat) return null;
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new OrchestrationError('ORCH_STORE_PATH_INVALID', 'orchestration store root is unsafe');
      return read(runId);
    },
    async list() { return entries(); },
  });
}
