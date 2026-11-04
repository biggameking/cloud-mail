import fs from 'node:fs/promises';
import path from 'node:path';

import {
  findingSummary,
  rationale,
  recommendation,
  suggestionTitle,
} from './retrospective-candidate-copy.mjs';
import { assertNoKnownSecrets, sha256 } from './retrospective-privacy.mjs';
import { retrospectiveReportSelection } from './retrospective-report.mjs';
import { writePrivateJson } from './retrospective-storage.mjs';

export const RETROSPECTIVE_DELIVERY_SCHEMA = 1;

const RECEIPT_KEYS = [
  'schemaVersion', 'recordType', 'deviceId', 'generatedAt', 'period',
  'coverage', 'summary', 'suggestions', 'receiptDigest',
];
const NESTED_KEYS = Object.freeze({
  period: ['start', 'end'],
  coverage: ['complete', 'qualityStatus'],
  summary: [
    'activeSignals', 'autonomousItems', 'decisionItems',
    'effectivenessObserved', 'improved', 'recurred',
    'awaitingRuntime', 'observingWindow',
  ],
});
const SUGGESTION_KEYS = ['authority', 'category', 'theme', 'title', 'finding', 'proposal', 'reason'];
const CATEGORIES = new Set([
  'user-correction', 'scope-feedback', 'repeated-manual-work',
  'route-or-capability-gap', 'verification-gap',
]);
const THEMES = new Set([
  'privacy', 'verification', 'routing', 'automation', 'git-release',
  'browser', 'design', 'architecture', 'scope', 'model-agent', 'general',
]);

function exactKeys(value, expected, label, issues) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    issues.push(`${label} must be an object`);
    return;
  }
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) issues.push(`${label} keys are not the declared whitelist`);
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
}

function deliveryDigest(value) {
  const payload = { ...value };
  delete payload.receiptDigest;
  return `sha256:${sha256(stableJson(payload))}`;
}

function validTimestamp(value) {
  return Number.isFinite(Date.parse(String(value || '')));
}

function effectivenessCounts(candidates) {
  const assessments = candidates
    .filter((candidate) => candidate.decisionAt)
    .map((candidate) => candidate.effectiveness?.assessment)
    .filter(Boolean);
  return {
    effectivenessObserved: assessments.length,
    improved: assessments.filter((value) => value === 'no-recurrence-observed').length,
    recurred: assessments.filter((value) => value === 'recurrence-observed').length,
    awaitingRuntime: assessments.filter((value) => value === 'awaiting-effective-runtime').length,
    observingWindow: assessments.filter((value) => value === 'awaiting-observation-window').length,
  };
}

function deliverySuggestion(candidate, authority) {
  return {
    authority,
    category: candidate.category,
    theme: candidate.theme,
    title: suggestionTitle(candidate.category, candidate.theme),
    finding: findingSummary(candidate.category, candidate.theme),
    proposal: recommendation(candidate.category, candidate.theme),
    reason: rationale(candidate.category),
  };
}

export function validateRetrospectiveDeliveryReceipt(receipt) {
  const issues = [];
  exactKeys(receipt, RECEIPT_KEYS, 'receipt', issues);
  for (const [key, expected] of Object.entries(NESTED_KEYS)) exactKeys(receipt?.[key], expected, key, issues);
  if (receipt?.schemaVersion !== RETROSPECTIVE_DELIVERY_SCHEMA) issues.push('schemaVersion is unsupported');
  if (receipt?.recordType !== 'devrules-retrospective-delivery') issues.push('recordType is invalid');
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(String(receipt?.deviceId || ''))) issues.push('deviceId is invalid');
  if (!validTimestamp(receipt?.generatedAt)) issues.push('generatedAt is invalid');
  if (!validTimestamp(receipt?.period?.start) || !validTimestamp(receipt?.period?.end)) issues.push('period is invalid');
  if (typeof receipt?.coverage?.complete !== 'boolean') issues.push('coverage.complete is invalid');
  if (!['pass', 'degraded'].includes(receipt?.coverage?.qualityStatus)) issues.push('coverage.qualityStatus is invalid');
  for (const [key, value] of Object.entries(receipt?.summary || {})) {
    if (!Number.isInteger(value) || value < 0) issues.push(`summary.${key} is invalid`);
  }
  if (!Array.isArray(receipt?.suggestions) || receipt.suggestions.length > 5) {
    issues.push('suggestions must contain at most five items');
  } else {
    receipt.suggestions.forEach((suggestion, index) => {
      exactKeys(suggestion, SUGGESTION_KEYS, `suggestions[${index}]`, issues);
      if (!['agent', 'user'].includes(suggestion?.authority)) issues.push(`suggestions[${index}].authority is invalid`);
      if (!CATEGORIES.has(suggestion?.category)) issues.push(`suggestions[${index}].category is invalid`);
      if (!THEMES.has(suggestion?.theme)) issues.push(`suggestions[${index}].theme is invalid`);
      for (const key of ['title', 'finding', 'proposal', 'reason']) {
        const value = String(suggestion?.[key] || '');
        if (!value || value.length > 600) issues.push(`suggestions[${index}].${key} is invalid`);
      }
    });
  }
  if (!/^sha256:[a-f0-9]{64}$/.test(String(receipt?.receiptDigest || ''))
    || receipt?.receiptDigest !== deliveryDigest(receipt)) {
    issues.push('receiptDigest does not match the whitelisted payload');
  }
  issues.push(...assertNoKnownSecrets(JSON.stringify(receipt)).map((issue) => `privacy:${issue}`));
  return { status: issues.length ? 'fail' : 'pass', issues };
}

export function buildRetrospectiveDeliveryReceipt(input = {}) {
  const report = input.report || {};
  const candidates = Array.isArray(report.candidates) ? report.candidates : [];
  const { important, routine } = retrospectiveReportSelection(candidates);
  const activeSignals = candidates.filter((candidate) => (
    candidate.currentPeriodCount > 0
    && candidate.category !== 'verification-evidence'
    && candidate.absorption?.action !== 'skip'
  )).length;
  const receipt = {
    schemaVersion: RETROSPECTIVE_DELIVERY_SCHEMA,
    recordType: 'devrules-retrospective-delivery',
    deviceId: String(input.deviceId || ''),
    generatedAt: String(report.generatedAt || ''),
    period: {
      start: String(report.period?.start || ''),
      end: String(report.period?.end || ''),
    },
    coverage: {
      complete: report.coverage?.complete === true,
      qualityStatus: report.coverage?.quality?.status === 'pass' ? 'pass' : 'degraded',
    },
    summary: {
      activeSignals,
      autonomousItems: routine.length,
      decisionItems: important.length,
      ...effectivenessCounts(candidates),
    },
    suggestions: [
      ...routine.map((candidate) => deliverySuggestion(candidate, 'agent')),
      ...important.map((candidate) => deliverySuggestion(candidate, 'user')),
    ].slice(0, 5),
    receiptDigest: '',
  };
  receipt.receiptDigest = deliveryDigest(receipt);
  const validation = validateRetrospectiveDeliveryReceipt(receipt);
  if (validation.status !== 'pass') throw new Error(`invalid retrospective delivery receipt: ${validation.issues.join('; ')}`);
  return receipt;
}

export function retrospectiveSharedDeliveryDirectory(registryContext, options = {}) {
  if (options.sharedDeliveryDir === false) return '';
  if (options.sharedDeliveryDir) return path.resolve(String(options.sharedDeliveryDir));
  return registryContext?.sourceRoot
    ? path.join(registryContext.sourceRoot, '.devrules-source-journal', 'retrospective-reports')
    : '';
}

export async function writeRetrospectiveDeliveryReceipt(input = {}) {
  const receipt = input.receipt;
  const validation = validateRetrospectiveDeliveryReceipt(receipt);
  if (validation.status !== 'pass') throw new Error(`invalid retrospective delivery receipt: ${validation.issues.join('; ')}`);
  const fileName = `${receipt.deviceId}.json`;
  const localPath = path.join(input.localDirectory, fileName);
  await writePrivateJson(localPath, receipt);
  let sharedPath = '';
  if (input.sharedDirectory) {
    sharedPath = path.join(input.sharedDirectory, fileName);
    if (path.resolve(sharedPath) !== path.resolve(localPath)) await writePrivateJson(sharedPath, receipt);
  }
  return { localPath, sharedPath };
}

async function readDirectory(directory) {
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
      if (
        validateRetrospectiveDeliveryReceipt(receipt).status !== 'pass'
        || entry.name !== `${receipt.deviceId}.json`
      ) invalidCount += 1;
      else receipts.push(receipt);
    } catch {
      invalidCount += 1;
    }
  }
  return { status: invalidCount ? 'degraded' : 'pass', receipts, invalidCount };
}

function freshnessState(generatedAt, now) {
  const ageMs = Date.parse(now) - Date.parse(generatedAt);
  if (!Number.isFinite(ageMs) || ageMs < 0) return 'unknown';
  if (ageMs <= 8 * 24 * 60 * 60 * 1000) return 'current';
  if (ageMs <= 14 * 24 * 60 * 60 * 1000) return 'stale';
  return 'offline';
}

export async function readRetrospectiveFleetDeliveries(input = {}) {
  const shared = await readDirectory(input.sharedDirectory);
  const local = input.localDirectory && path.resolve(input.localDirectory) !== path.resolve(input.sharedDirectory || '.')
    ? await readDirectory(input.localDirectory)
    : { status: 'unavailable', receipts: [], invalidCount: 0 };
  const newest = new Map();
  for (const receipt of [...shared.receipts, ...local.receipts]) {
    const current = newest.get(receipt.deviceId);
    if (!current || Date.parse(receipt.generatedAt) > Date.parse(current.generatedAt)) {
      newest.set(receipt.deviceId, receipt);
    }
  }
  const now = String(input.now || new Date().toISOString());
  const knownDeviceIds = input.registryContext?.knownDeviceIds || [];
  const reports = [...newest.values()]
    .map((receipt) => ({ ...receipt, freshness: freshnessState(receipt.generatedAt, now) }))
    .sort((left, right) => left.deviceId.localeCompare(right.deviceId));
  const knownReports = reports.filter((report) => knownDeviceIds.includes(report.deviceId));
  const counts = {
    known: knownDeviceIds.length,
    delivered: knownDeviceIds.filter((deviceId) => newest.has(deviceId)).length,
    current: knownReports.filter((report) => report.freshness === 'current').length,
    stale: knownReports.filter((report) => report.freshness === 'stale').length,
    offline: knownReports.filter((report) => report.freshness === 'offline').length,
    unknown: knownDeviceIds.filter((deviceId) => !newest.has(deviceId)).length,
    unbound: reports.filter((report) => !knownDeviceIds.includes(report.deviceId)).length,
  };
  const collectionDegraded = ['inaccessible', 'degraded'].includes(shared.status)
    || ['inaccessible', 'degraded'].includes(local.status);
  return {
    status: collectionDegraded
      ? 'degraded'
      : counts.known > 0 && counts.current === counts.known ? 'pass'
        : reports.length ? 'degraded' : 'unknown',
    collection: {
      shared: shared.status,
      local: local.status,
      invalidReceiptCount: shared.invalidCount + local.invalidCount,
    },
    counts,
    missingDeviceIds: knownDeviceIds.filter((deviceId) => !newest.has(deviceId)).sort(),
    reports,
  };
}
