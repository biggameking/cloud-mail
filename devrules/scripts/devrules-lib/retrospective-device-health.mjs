import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertNoKnownSecrets,
  sha256,
} from './retrospective-privacy.mjs';
import { retrospectiveRegistryPublicSummary } from './retrospective-registry.mjs';

export const RETROSPECTIVE_DEVICE_HEALTH_SCHEMA = 1;

const RECEIPT_KEYS = Object.freeze([
  'schemaVersion',
  'recordType',
  'deviceId',
  'deviceBinding',
  'observedAt',
  'runtime',
  'stateSchemaVersion',
  'pipelineSchemaVersion',
  'sourceCoverage',
  'projectMapping',
  'conversations',
  'lastRun',
  'receiptDigest',
]);

const NESTED_KEYS = Object.freeze({
  runtime: ['templateId', 'version', 'revision'],
  sourceCoverage: ['declared', 'ready', 'missing', 'inaccessible', 'unsupported', 'malformed', 'qualityStatus'],
  projectMapping: ['matched', 'unmatched', 'ambiguous', 'portfolioUnavailable'],
  conversations: ['total', 'observing', 'eligible', 'reviewed', 'terminal', 'scans', 'reviewPasses'],
  lastRun: ['completedAt', 'coverageComplete'],
});

const FORBIDDEN_RECEIPT_KEY = /(?:path|sessionid|unitref|content|text|excerpt|evidence)/i;

function exactKeys(value, expected, label, issues) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) issues.push(`${label} keys are not the declared whitelist`);
}

function inspectForbiddenKeys(value, prefix, issues) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => inspectForbiddenKeys(item, `${prefix}[${index}]`, issues));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_RECEIPT_KEY.test(key)) issues.push(`${prefix}.${key} is forbidden in a content-free receipt`);
    inspectForbiddenKeys(child, `${prefix}.${key}`, issues);
  }
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
}

function receiptDigest(value) {
  const payload = { ...value };
  delete payload.receiptDigest;
  return `sha256:${sha256(stableJson(payload))}`;
}

function integer(value) {
  return Math.max(0, Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0);
}

export function validateRetrospectiveDeviceHealthReceipt(receipt) {
  const issues = [];
  exactKeys(receipt, RECEIPT_KEYS, 'receipt', issues);
  for (const [key, expected] of Object.entries(NESTED_KEYS)) exactKeys(receipt?.[key], expected, key, issues);
  inspectForbiddenKeys(receipt, 'receipt', issues);
  if (receipt?.schemaVersion !== RETROSPECTIVE_DEVICE_HEALTH_SCHEMA) issues.push('schemaVersion is unsupported');
  if (receipt?.recordType !== 'devrules-retrospective-device-health') issues.push('recordType is invalid');
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(String(receipt?.deviceId || ''))) issues.push('deviceId is invalid');
  if (!['bound', 'unbound', 'portfolio-unavailable', 'portfolio-invalid'].includes(receipt?.deviceBinding)) {
    issues.push('deviceBinding is invalid');
  }
  if (!Number.isFinite(Date.parse(String(receipt?.observedAt || '')))) issues.push('observedAt is invalid');
  if (!Number.isInteger(receipt?.stateSchemaVersion) || receipt.stateSchemaVersion < 1) issues.push('stateSchemaVersion is invalid');
  if (!Number.isInteger(receipt?.pipelineSchemaVersion) || receipt.pipelineSchemaVersion < 1) issues.push('pipelineSchemaVersion is invalid');
  for (const group of ['sourceCoverage', 'projectMapping', 'conversations']) {
    for (const [key, value] of Object.entries(receipt?.[group] || {})) {
      if (key === 'qualityStatus') continue;
      if (!Number.isInteger(value) || value < 0) issues.push(`${group}.${key} is invalid`);
    }
  }
  if (!['pass', 'degraded'].includes(receipt?.sourceCoverage?.qualityStatus)) {
    issues.push('sourceCoverage.qualityStatus is invalid');
  }
  if (!Number.isFinite(Date.parse(String(receipt?.lastRun?.completedAt || '')))) issues.push('lastRun.completedAt is invalid');
  if (typeof receipt?.lastRun?.coverageComplete !== 'boolean') issues.push('lastRun.coverageComplete is invalid');
  if (!/^sha256:[a-f0-9]{64}$/.test(String(receipt?.receiptDigest || ''))
    || receipt?.receiptDigest !== receiptDigest(receipt)) {
    issues.push('receiptDigest does not match the whitelisted payload');
  }
  issues.push(...assertNoKnownSecrets(JSON.stringify(receipt)).map((issue) => `privacy:${issue}`));
  return { status: issues.length ? 'fail' : 'pass', issues };
}

export function buildRetrospectiveDeviceHealthReceipt(input = {}) {
  const registry = retrospectiveRegistryPublicSummary(input.registryContext);
  const sources = Array.isArray(input.coverageSources) ? input.coverageSources : [];
  const sessions = Object.values(input.sessions || {});
  const ledger = input.ledgerSummary || {};
  const projectMapping = { matched: 0, unmatched: 0, ambiguous: 0, portfolioUnavailable: 0 };
  for (const session of sessions) {
    const state = String(session?.registryMatch?.state || 'portfolio-unavailable');
    if (state === 'matched') projectMapping.matched += 1;
    else if (state === 'ambiguous') projectMapping.ambiguous += 1;
    else if (state === 'unmatched') projectMapping.unmatched += 1;
    else projectMapping.portfolioUnavailable += 1;
  }
  const receipt = {
    schemaVersion: RETROSPECTIVE_DEVICE_HEALTH_SCHEMA,
    recordType: 'devrules-retrospective-device-health',
    deviceId: registry.deviceId,
    deviceBinding: registry.deviceBinding,
    observedAt: String(input.observedAt || ''),
    runtime: {
      templateId: String(input.runtime?.templateId || ''),
      version: String(input.runtime?.version || ''),
      revision: Number.isInteger(input.runtime?.revision) ? input.runtime.revision : -1,
    },
    stateSchemaVersion: integer(input.stateSchemaVersion),
    pipelineSchemaVersion: integer(input.pipelineSchemaVersion),
    sourceCoverage: {
      declared: sources.length,
      ready: sources.filter((source) => source.status === 'ready').length,
      missing: sources.filter((source) => source.status === 'missing').length,
      inaccessible: sources.filter((source) => source.status === 'inaccessible').length,
      unsupported: sources.filter((source) => source.status === 'unsupported-schema').length,
      malformed: sources.reduce((sum, source) => sum + integer(source.counts?.malformed), 0),
      qualityStatus: input.qualityStatus === 'pass' ? 'pass' : 'degraded',
    },
    projectMapping,
    conversations: {
      total: integer(ledger.conversationUnitCount),
      observing: integer(ledger.observingCount),
      eligible: integer(ledger.eligibleCount),
      reviewed: integer(ledger.reviewedCount),
      terminal: integer(ledger.terminalCount),
      scans: integer(ledger.scanCount),
      reviewPasses: integer(ledger.reviewPassCount),
    },
    lastRun: {
      completedAt: String(input.observedAt || ''),
      coverageComplete: input.coverageComplete === true,
    },
    receiptDigest: '',
  };
  receipt.receiptDigest = receiptDigest(receipt);
  const validation = validateRetrospectiveDeviceHealthReceipt(receipt);
  if (validation.status !== 'pass') throw new Error(`invalid retrospective device health receipt: ${validation.issues.join('; ')}`);
  return receipt;
}

export function retrospectiveSharedHealthDirectory(registryContext, options = {}) {
  if (options.sharedHealthDir === false) return '';
  if (options.sharedHealthDir) return path.resolve(String(options.sharedHealthDir));
  return registryContext?.sourceRoot
    ? path.join(registryContext.sourceRoot, '.devrules-source-journal', 'retrospective-health')
    : '';
}

async function readReceiptDirectory(directory) {
  if (!directory) return { status: 'unavailable', receipts: [], invalidCount: 0 };
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    return error?.code === 'ENOENT'
      ? { status: 'missing', receipts: [], invalidCount: 0 }
      : { status: 'inaccessible', receipts: [], invalidCount: 0 };
  }
  const receipts = [];
  let invalidCount = 0;
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith('.json')) continue;
    try {
      const receipt = JSON.parse(await fs.readFile(path.join(directory, entry.name), 'utf8'));
      if (validateRetrospectiveDeviceHealthReceipt(receipt).status !== 'pass') invalidCount += 1;
      else receipts.push(receipt);
    } catch {
      invalidCount += 1;
    }
  }
  return { status: invalidCount ? 'degraded' : 'pass', receipts, invalidCount };
}

function freshnessState(observedAt, now) {
  const ageMs = Date.parse(now) - Date.parse(observedAt);
  if (!Number.isFinite(ageMs) || ageMs < 0) return 'unknown';
  if (ageMs <= 8 * 24 * 60 * 60 * 1000) return 'current';
  if (ageMs <= 14 * 24 * 60 * 60 * 1000) return 'stale';
  return 'offline';
}

export async function readRetrospectiveFleetHealth(input = {}) {
  const shared = await readReceiptDirectory(input.sharedHealthDir);
  const local = input.localHealthDir && path.resolve(input.localHealthDir) !== path.resolve(input.sharedHealthDir || '.')
    ? await readReceiptDirectory(input.localHealthDir)
    : { status: 'unavailable', receipts: [], invalidCount: 0 };
  const newest = new Map();
  for (const receipt of [...shared.receipts, ...local.receipts]) {
    const existing = newest.get(receipt.deviceId);
    if (!existing || receipt.observedAt > existing.observedAt) newest.set(receipt.deviceId, receipt);
  }
  const now = String(input.now || new Date().toISOString());
  const knownDeviceIds = input.registryContext?.knownDeviceIds || [];
  const devices = knownDeviceIds.map((deviceId) => {
    const receipt = newest.get(deviceId);
    return receipt
      ? { deviceId, state: freshnessState(receipt.observedAt, now), observedAt: receipt.observedAt, deviceBinding: receipt.deviceBinding }
      : { deviceId, state: 'unknown', observedAt: '', deviceBinding: 'bound' };
  });
  for (const receipt of newest.values()) {
    if (knownDeviceIds.includes(receipt.deviceId)) continue;
    devices.push({
      deviceId: receipt.deviceId,
      state: receipt.deviceBinding === 'unbound' ? 'unbound' : freshnessState(receipt.observedAt, now),
      observedAt: receipt.observedAt,
      deviceBinding: receipt.deviceBinding,
    });
  }
  devices.sort((left, right) => left.deviceId.localeCompare(right.deviceId));
  const collectionDegraded = ['inaccessible', 'degraded'].includes(shared.status)
    || ['inaccessible', 'degraded'].includes(local.status);
  const allCurrent = devices.length > 0 && devices.every((device) => device.state === 'current');
  const anyObserved = devices.some((device) => device.observedAt);
  return {
    status: collectionDegraded ? 'degraded' : allCurrent ? 'pass' : anyObserved ? 'degraded' : 'unknown',
    collection: {
      shared: shared.status,
      local: local.status,
      invalidReceiptCount: shared.invalidCount + local.invalidCount,
    },
    counts: {
      known: knownDeviceIds.length,
      current: devices.filter((device) => device.state === 'current').length,
      stale: devices.filter((device) => device.state === 'stale').length,
      offline: devices.filter((device) => device.state === 'offline').length,
      unknown: devices.filter((device) => device.state === 'unknown').length,
      unbound: devices.filter((device) => device.state === 'unbound').length,
    },
    devices,
  };
}
