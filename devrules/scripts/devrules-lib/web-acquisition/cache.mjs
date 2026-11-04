import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from '../safe-files.mjs';
import { WebAcquisitionError, webDigest } from './contract.mjs';

const CACHE_SCHEMA_VERSION = 1;
const CACHE_RECORD_TYPE = 'devrules-web-acquisition-cache';

function safeResponseId(value) {
  const id = String(value || '');
  if (!/^web-response-[0-9a-f]{24}$/.test(id)) throw new WebAcquisitionError('WEB_CACHE_ID_INVALID', 'web cache response ID is invalid');
  return id;
}

function responseId(seed = `${Date.now()}\0${Math.random()}`) {
  return `web-response-${webDigest(seed).slice('sha256:'.length, 'sha256:'.length + 24)}`;
}

function payloadBytes(value) {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

function envelopeDigest(record) {
  return webDigest({ ...record, integrityDigest: undefined });
}

function validateRecord(record) {
  const issues = [];
  try { safeResponseId(record?.responseId); } catch (error) { issues.push(error.message); }
  if (record?.schemaVersion !== CACHE_SCHEMA_VERSION || record?.recordType !== CACHE_RECORD_TYPE) issues.push('cache record identity is invalid');
  if (!Number.isFinite(Date.parse(String(record?.createdAt || ''))) || !Number.isFinite(Date.parse(String(record?.expiresAt || '')))) issues.push('cache timestamps are invalid');
  if (!Number.isSafeInteger(record?.bytes) || record.bytes < 0 || record.bytes !== payloadBytes(record?.payload)) issues.push('cache byte count is invalid');
  if (record?.contentHash !== webDigest(record?.payload)) issues.push('cache payload hash is invalid');
  if (record?.integrityDigest !== envelopeDigest(record)) issues.push('cache integrity digest is invalid');
  if (record?.authenticated !== true && record?.authenticated !== false) issues.push('cache authentication flag is invalid');
  return issues;
}

function createRecord(payload, options = {}) {
  const now = Number(options.now || Date.now());
  const ttlMs = Math.max(1_000, Math.min(Number(options.ttlMs || 60 * 60 * 1_000), 24 * 60 * 60 * 1_000));
  const record = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    recordType: CACHE_RECORD_TYPE,
    responseId: safeResponseId(options.responseId || responseId(`${now}\0${Math.random()}\0${options.sourceRef || ''}`)),
    kind: String(options.kind || 'artifact'),
    sourceRef: String(options.sourceRef || 'cache:unresolved'),
    authenticated: options.authenticated === true,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
    bytes: payloadBytes(payload),
    contentHash: webDigest(payload),
    payload: structuredClone(payload),
  };
  record.integrityDigest = envelopeDigest(record);
  const issues = validateRecord(record);
  if (issues.length) throw new WebAcquisitionError('WEB_CACHE_RECORD_INVALID', issues.join('; '));
  return record;
}

async function lstatOrNull(target) {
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
      if (stat.isSymbolicLink()) throw new WebAcquisitionError('WEB_CACHE_SYMLINK_BLOCKED', `web cache path may not traverse a symlink: ${ancestor}`);
      if (ancestor === absolute && !stat.isDirectory()) throw new WebAcquisitionError('WEB_CACHE_PATH_INVALID', `web cache root is not a directory: ${ancestor}`);
    }
    ancestor = path.dirname(ancestor);
  }
  await fs.mkdir(absolute, { recursive: true, mode: 0o700 });
  const final = await fs.lstat(absolute);
  if (final.isSymbolicLink() || !final.isDirectory()) throw new WebAcquisitionError('WEB_CACHE_PATH_INVALID', `unsafe web cache root: ${absolute}`);
  if (process.platform !== 'win32') await fs.chmod(absolute, 0o700);
}

async function assertRegularOrMissing(filePath) {
  const stat = await lstatOrNull(filePath);
  if (stat?.isSymbolicLink() || (stat && !stat.isFile())) {
    throw new WebAcquisitionError('WEB_CACHE_SYMLINK_BLOCKED', `unsafe web cache entry: ${filePath}`);
  }
  return stat;
}

export function createPrivateWebCacheStore(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'web-acquisition-cache'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new WebAcquisitionError('WEB_CACHE_ROOT_UNSAFE', `unsafe web cache root: ${dataRoot}`);
  }
  const maxEntries = Math.max(1, Math.min(Number(options.maxEntries || 64), 512));
  const maxBytes = Math.max(64 * 1_024, Math.min(Number(options.maxBytes || 32 * 1_024 * 1_024), 256 * 1_024 * 1_024));
  const maxEntryBytes = Math.max(16 * 1_024, Math.min(Number(options.maxEntryBytes || 4 * 1_024 * 1_024), maxBytes));
  const lockPath = path.join(dataRoot, '.cache.lock');

  function target(id) { return path.join(dataRoot, `${safeResponseId(id)}.json`); }

  async function readRecord(id) {
    const filePath = target(id);
    if (!await assertRegularOrMissing(filePath)) return null;
    const record = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const issues = validateRecord(record);
    if (issues.length) throw new WebAcquisitionError('WEB_CACHE_INTEGRITY_FAILED', `stored web cache record is invalid: ${issues.join('; ')}`);
    if (Date.parse(record.expiresAt) <= Date.now()) return null;
    return Object.freeze(record);
  }

  async function entries() {
    const root = await lstatOrNull(dataRoot);
    if (!root) return [];
    if (root.isSymbolicLink() || !root.isDirectory()) throw new WebAcquisitionError('WEB_CACHE_PATH_INVALID', `unsafe web cache root: ${dataRoot}`);
    const names = await fs.readdir(dataRoot, { withFileTypes: true });
    const records = [];
    for (const entry of names.filter(({ name }) => name.endsWith('.json'))) {
      if (entry.isSymbolicLink() || !entry.isFile()) throw new WebAcquisitionError('WEB_CACHE_SYMLINK_BLOCKED', `unsafe web cache directory entry: ${entry.name}`);
      const record = await readRecord(entry.name.slice(0, -5));
      if (record) records.push(record);
    }
    return records.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async function prune(extraBytes = 0) {
    const records = await entries();
    let total = records.reduce((sum, record) => sum + record.bytes, 0);
    const queue = [...records];
    while (queue.length >= maxEntries || total + extraBytes > maxBytes) {
      const oldest = queue.shift();
      if (!oldest) break;
      await fs.rm(target(oldest.responseId), { force: true });
      total -= oldest.bytes;
    }
  }

  return Object.freeze({
    kind: 'private-disk',
    dataRoot,
    limits: Object.freeze({ maxEntries, maxBytes, maxEntryBytes }),
    async get(id) { return readRecord(id); },
    async put(payload, putOptions = {}) {
      if (putOptions.authenticated === true && putOptions.explicitAuthenticatedCache !== true) {
        throw new WebAcquisitionError('WEB_AUTH_CACHE_OPT_IN_REQUIRED', 'authenticated web content is not cached without an explicit private-cache opt-in');
      }
      const record = createRecord(payload, putOptions);
      if (record.bytes > maxEntryBytes) throw new WebAcquisitionError('WEB_CACHE_ENTRY_TOO_LARGE', `web cache entry exceeds ${maxEntryBytes} bytes`);
      await ensurePrivateDirectory(dataRoot);
      return withFileLock(lockPath, async () => {
        await prune(record.bytes);
        const filePath = target(record.responseId);
        await assertRegularOrMissing(filePath);
        await atomicWriteFile(filePath, `${JSON.stringify(record)}\n`, { mode: 0o600 });
        if (process.platform !== 'win32') await fs.chmod(filePath, 0o600);
        return Object.freeze(record);
      }, { waitMs: Number(options.lockWaitMs || 250) });
    },
    async remove(id) {
      const filePath = target(id);
      await assertRegularOrMissing(filePath);
      await fs.rm(filePath, { force: true });
    },
    async list() { return entries(); },
  });
}

export function createWebAcquisitionCache(options = {}) {
  const maxEntries = Math.max(1, Math.min(Number(options.maxEntries || 64), 512));
  const maxBytes = Math.max(64 * 1_024, Math.min(Number(options.maxBytes || 16 * 1_024 * 1_024), 128 * 1_024 * 1_024));
  const maxEntryBytes = Math.max(16 * 1_024, Math.min(Number(options.maxEntryBytes || 2 * 1_024 * 1_024), maxBytes));
  const ttlMs = Math.max(1_000, Math.min(Number(options.ttlMs || 60 * 60 * 1_000), 24 * 60 * 60 * 1_000));
  const records = new Map();
  let totalBytes = 0;

  function evict() {
    for (const [id, record] of records) {
      if (Date.parse(record.expiresAt) <= Date.now()) {
        records.delete(id);
        totalBytes -= record.bytes;
      }
    }
    while (records.size >= maxEntries || totalBytes > maxBytes) {
      const first = records.entries().next().value;
      if (!first) break;
      records.delete(first[0]);
      totalBytes -= first[1].bytes;
    }
  }

  return Object.freeze({
    kind: 'ephemeral-session',
    limits: Object.freeze({ maxEntries, maxBytes, maxEntryBytes, ttlMs }),
    async put(payload, putOptions = {}) {
      if (putOptions.authenticated === true) {
        throw new WebAcquisitionError('WEB_AUTH_CACHE_PRIVATE_STORE_REQUIRED', 'authenticated web content may only use an explicitly enabled private disk cache');
      }
      const record = createRecord(payload, { ...putOptions, ttlMs: putOptions.ttlMs || ttlMs });
      if (record.bytes > maxEntryBytes) throw new WebAcquisitionError('WEB_CACHE_ENTRY_TOO_LARGE', `web cache entry exceeds ${maxEntryBytes} bytes`);
      evict();
      while (records.size >= maxEntries || totalBytes + record.bytes > maxBytes) {
        const first = records.entries().next().value;
        if (!first) break;
        records.delete(first[0]);
        totalBytes -= first[1].bytes;
      }
      records.set(record.responseId, record);
      totalBytes += record.bytes;
      return Object.freeze(record);
    },
    async get(id) {
      safeResponseId(id);
      const record = records.get(id);
      if (!record) return null;
      if (Date.parse(record.expiresAt) <= Date.now()) {
        records.delete(id);
        totalBytes -= record.bytes;
        return null;
      }
      return Object.freeze(record);
    },
    async remove(id) {
      safeResponseId(id);
      const record = records.get(id);
      if (record) totalBytes -= record.bytes;
      records.delete(id);
    },
    async list() { evict(); return [...records.values()].map((record) => Object.freeze(record)); },
  });
}
