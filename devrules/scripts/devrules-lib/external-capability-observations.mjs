import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { EXTERNAL_CAPABILITY_OUTCOMES } from './external-capability-adoption-contract.mjs';
import { assertNoKnownSecrets } from './retrospective-privacy.mjs';
import { writePrivateJson } from './retrospective-storage.mjs';
import { withFileLock } from './safe-files.mjs';

export const EXTERNAL_CAPABILITY_OBSERVATION_SCHEMA_VERSION = 1;
export const EXTERNAL_CAPABILITY_OBSERVATION_RECORD_TYPE = 'devrules-external-capability-local-aggregate';

const OUTCOMES = new Set(EXTERNAL_CAPABILITY_OUTCOMES);
const EVENT_KEYS = new Set(['schemaVersion', 'kind', 'observedAt', 'outcome', 'durationMs', 'retryCount', 'resourceId']);
const CASE_KEYS = new Set([
  'schemaVersion', 'kind', 'caseId', 'observedAt', 'outcome', 'summary', 'evidenceRef',
  'acceptedAt', 'acceptedBy', 'failures', 'limitations',
]);
const AGGREGATE_REVIEW_KEYS = new Set(['schemaVersion', 'kind', 'acceptedAt', 'acceptedBy']);
const STATE_KEYS = new Set(['schemaVersion', 'recordType', 'repoRef', 'adoptionId', 'updatedAt', 'buckets']);
const BUCKET_KEYS = new Set(['day', 'count', 'outcomes', 'durationMsTotal', 'durationBands', 'retryCount', 'resources']);
const DURATION_BANDS = Object.freeze([
  ['lt1s', 1_000],
  ['lt5s', 5_000],
  ['lt30s', 30_000],
  ['lt120s', 120_000],
  ['gte120s', Number.POSITIVE_INFINITY],
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, allowed, label) {
  const unknown = Object.keys(value || {}).filter((key) => !allowed.has(key));
  if (unknown.length) throw new Error(`${label} has unsupported fields: ${unknown.join(', ')}`);
}

function stableId(value) {
  return /^[a-z0-9][a-z0-9._:-]*$/.test(String(value || ''));
}

function timestamp(value, label) {
  if (!Number.isFinite(Date.parse(String(value || '')))) throw new Error(`${label} must be ISO-compatible`);
  return new Date(value).toISOString();
}

function boundedInteger(value, label, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new Error(`${label} must be a bounded non-negative integer`);
  return value;
}

function boundedIds(value, label) {
  if (!Array.isArray(value) || value.length > 40 || value.some((item) => !stableId(item))) {
    throw new Error(`${label} must contain at most 40 stable ids`);
  }
  return [...new Set(value.map(String))].sort();
}

function privacyCheck(value, label) {
  const issues = assertNoKnownSecrets(JSON.stringify(value));
  if (issues.length) throw new Error(`${label} contains prohibited private data (${issues.join(', ')})`);
}

export function normalizeExternalCapabilityBehaviorEvent(input) {
  if (!isObject(input)) throw new Error('behavioral observation input must be one object');
  exactKeys(input, EVENT_KEYS, 'behavioral observation input');
  if (input.schemaVersion !== EXTERNAL_CAPABILITY_OBSERVATION_SCHEMA_VERSION || input.kind !== 'behavioral-event') {
    throw new Error('behavioral observation requires schemaVersion 1 and kind behavioral-event');
  }
  const outcome = String(input.outcome || '');
  if (!OUTCOMES.has(outcome)) throw new Error(`outcome must use ${[...OUTCOMES].join('|')}`);
  const resourceId = String(input.resourceId || 'unknown');
  if (!stableId(resourceId)) throw new Error('resourceId must be a stable id or unknown');
  const normalized = {
    schemaVersion: 1,
    kind: 'behavioral-event',
    observedAt: timestamp(input.observedAt, 'observedAt'),
    outcome,
    durationMs: boundedInteger(input.durationMs, 'durationMs', 86_400_000),
    retryCount: boundedInteger(input.retryCount, 'retryCount', 1_000),
    resourceId,
  };
  privacyCheck(normalized, 'behavioral observation');
  return normalized;
}

export function normalizeExternalCapabilityReviewedCase(input) {
  if (!isObject(input)) throw new Error('reviewed case input must be one object');
  exactKeys(input, CASE_KEYS, 'reviewed case input');
  if (input.schemaVersion !== 1 || input.kind !== 'reviewed-case') {
    throw new Error('reviewed case requires schemaVersion 1 and kind reviewed-case');
  }
  const outcome = String(input.outcome || '');
  if (!OUTCOMES.has(outcome)) throw new Error(`outcome must use ${[...OUTCOMES].join('|')}`);
  if (!stableId(input.caseId) || !stableId(input.acceptedBy)) throw new Error('caseId and acceptedBy must be stable ids');
  const summary = String(input.summary || '').trim();
  if (!summary || summary.length > 400 || /[\r\n\0]/.test(summary)) {
    throw new Error('summary must be one bounded non-empty paraphrase');
  }
  const evidenceRef = String(input.evidenceRef || '');
  if (!/^(?:test|repo|artifact|receipt|sha256):[a-zA-Z0-9._:/#-]+$/.test(evidenceRef)) {
    throw new Error('evidenceRef must be an opaque governed reference');
  }
  const normalized = {
    schemaVersion: 1,
    kind: 'reviewed-case',
    caseId: String(input.caseId),
    observedAt: timestamp(input.observedAt, 'observedAt'),
    outcome,
    summary,
    evidenceRef,
    acceptedAt: timestamp(input.acceptedAt, 'acceptedAt'),
    acceptedBy: String(input.acceptedBy),
    failures: boundedIds(input.failures, 'failures'),
    limitations: boundedIds(input.limitations, 'limitations'),
  };
  privacyCheck(normalized, 'reviewed case');
  return normalized;
}

export function normalizeExternalCapabilityAggregateReview(input) {
  if (!isObject(input)) throw new Error('aggregate review input must be one object');
  exactKeys(input, AGGREGATE_REVIEW_KEYS, 'aggregate review input');
  if (input.schemaVersion !== 1 || input.kind !== 'reviewed-aggregate') {
    throw new Error('aggregate review requires schemaVersion 1 and kind reviewed-aggregate');
  }
  if (!stableId(input.acceptedBy)) throw new Error('acceptedBy must be a stable id');
  return {
    schemaVersion: 1,
    kind: 'reviewed-aggregate',
    acceptedAt: timestamp(input.acceptedAt, 'acceptedAt'),
    acceptedBy: String(input.acceptedBy),
  };
}

function observationPaths(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(
    options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'external-capability-observations'),
  );
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe external capability observation root: ${dataRoot}`);
  }
  return { homeDir, dataRoot };
}

function validateRefs(repoRef, adoptionId) {
  if (!/^project-[a-f0-9]{16}$/.test(String(repoRef || ''))) throw new Error('repoRef is invalid');
  if (!/^adoption-[a-f0-9]{16}$/.test(String(adoptionId || ''))) throw new Error('adoptionId is invalid');
}

function emptyOutcomes() {
  return Object.fromEntries(EXTERNAL_CAPABILITY_OUTCOMES.map((outcome) => [outcome, 0]));
}

function emptyBands() {
  return Object.fromEntries(DURATION_BANDS.map(([band]) => [band, 0]));
}

function emptyState(repoRef, adoptionId) {
  return {
    schemaVersion: 1,
    recordType: EXTERNAL_CAPABILITY_OBSERVATION_RECORD_TYPE,
    repoRef,
    adoptionId,
    updatedAt: null,
    buckets: [],
  };
}

function validCountMap(value, keys) {
  return isObject(value) && Object.keys(value).every((key) => keys.includes(key))
    && keys.every((key) => Number.isSafeInteger(value[key]) && value[key] >= 0);
}

function validBucket(value) {
  return isObject(value)
    && Object.keys(value).every((key) => BUCKET_KEYS.has(key))
    && /^\d{4}-\d{2}-\d{2}$/.test(value.day || '')
    && Number.isSafeInteger(value.count) && value.count >= 0
    && Number.isSafeInteger(value.durationMsTotal) && value.durationMsTotal >= 0
    && Number.isSafeInteger(value.retryCount) && value.retryCount >= 0
    && validCountMap(value.outcomes, EXTERNAL_CAPABILITY_OUTCOMES)
    && validCountMap(value.durationBands, DURATION_BANDS.map(([band]) => band))
    && isObject(value.resources)
    && Object.entries(value.resources).every(([id, count]) => stableId(id) && Number.isSafeInteger(count) && count >= 0);
}

function validateState(value, repoRef, adoptionId) {
  return isObject(value)
    && Object.keys(value).every((key) => STATE_KEYS.has(key))
    && value.schemaVersion === 1
    && value.recordType === EXTERNAL_CAPABILITY_OBSERVATION_RECORD_TYPE
    && value.repoRef === repoRef
    && value.adoptionId === adoptionId
    && (value.updatedAt === null || Number.isFinite(Date.parse(value.updatedAt)))
    && Array.isArray(value.buckets)
    && value.buckets.length <= 90
    && value.buckets.every(validBucket)
    && assertNoKnownSecrets(JSON.stringify(value)).length === 0;
}

async function assertNoSymlink(target, label) {
  const stat = await fs.lstat(target).catch((error) => (error?.code === 'ENOENT' ? null : Promise.reject(error)));
  if (stat?.isSymbolicLink()) throw new Error(`${label} may not be a symlink: ${target}`);
  if (stat && !stat.isDirectory() && label.endsWith('root')) throw new Error(`${label} must be a directory: ${target}`);
}

async function readState(repoRef, adoptionId, options = {}) {
  validateRefs(repoRef, adoptionId);
  const { dataRoot } = observationPaths(options);
  const directory = path.join(dataRoot, repoRef);
  const target = path.join(directory, `${adoptionId}.json`);
  await assertNoSymlink(dataRoot, 'observation root');
  await assertNoSymlink(directory, 'observation project root');
  const stat = await fs.lstat(target).catch((error) => (error?.code === 'ENOENT' ? null : Promise.reject(error)));
  if (stat?.isSymbolicLink() || (stat && !stat.isFile())) throw new Error(`observation state must be a regular file: ${target}`);
  if (!stat) return { state: emptyState(repoRef, adoptionId), target, exists: false, mode: null };
  const state = JSON.parse(await fs.readFile(target, 'utf8'));
  if (!validateState(state, repoRef, adoptionId)) throw new Error(`external capability observation state is invalid: ${target}`);
  return { state, target, exists: true, mode: stat.mode & 0o777 };
}

function durationBand(durationMs) {
  return DURATION_BANDS.find(([, upper]) => durationMs < upper)?.[0] || 'gte120s';
}

function nextState(current, event) {
  const next = structuredClone(current);
  const day = event.observedAt.slice(0, 10);
  let bucket = next.buckets.find((item) => item.day === day);
  if (!bucket) {
    bucket = {
      day,
      count: 0,
      outcomes: emptyOutcomes(),
      durationMsTotal: 0,
      durationBands: emptyBands(),
      retryCount: 0,
      resources: {},
    };
    next.buckets.push(bucket);
  }
  bucket.count += 1;
  bucket.outcomes[event.outcome] += 1;
  bucket.durationMsTotal += event.durationMs;
  bucket.durationBands[durationBand(event.durationMs)] += 1;
  bucket.retryCount += event.retryCount;
  bucket.resources[event.resourceId] = (bucket.resources[event.resourceId] || 0) + 1;
  next.updatedAt = `${day}T00:00:00.000Z`;
  next.buckets = next.buckets.sort((left, right) => left.day.localeCompare(right.day)).slice(-90);
  return next;
}

export async function recordExternalCapabilityBehaviorEvent(repoRef, adoptionId, input, options = {}) {
  const event = normalizeExternalCapabilityBehaviorEvent(input);
  const apply = options.apply === true;
  const current = await readState(repoRef, adoptionId, options);
  const planned = nextState(current.state, event);
  if (!validateState(planned, repoRef, adoptionId)) throw new Error('generated external capability aggregate is invalid');
  if (!apply) return { status: 'dry-run', applied: false, event: { ...event, observedAt: event.observedAt.slice(0, 10) }, aggregate: summarizeState(planned) };
  const { dataRoot } = observationPaths(options);
  await fs.mkdir(dataRoot, { recursive: true, mode: 0o700 });
  await fs.chmod(dataRoot, 0o700).catch(() => {});
  await assertNoSymlink(dataRoot, 'observation root');
  const projectRoot = path.join(dataRoot, repoRef);
  await fs.mkdir(projectRoot, { recursive: true, mode: 0o700 });
  await fs.chmod(projectRoot, 0o700).catch(() => {});
  await assertNoSymlink(projectRoot, 'observation project root');
  const lock = path.join(projectRoot, `${adoptionId}.lock`);
  return withFileLock(lock, async () => {
    await assertNoSymlink(path.dirname(lock), 'observation project root');
    const fresh = await readState(repoRef, adoptionId, options);
    const next = nextState(fresh.state, event);
    await writePrivateJson(fresh.target, next);
    const readback = await readState(repoRef, adoptionId, options);
    if (!validateState(readback.state, repoRef, adoptionId)) throw new Error('behavior aggregate readback failed');
    return { status: 'recorded', applied: true, event: { ...event, observedAt: event.observedAt.slice(0, 10) }, aggregate: summarizeState(readback.state) };
  });
}

function percentileBand(bands, percentile) {
  const total = Object.values(bands).reduce((sum, value) => sum + value, 0);
  if (!total) return 0;
  const target = Math.ceil(total * percentile);
  let cumulative = 0;
  const representative = { lt1s: 1_000, lt5s: 5_000, lt30s: 30_000, lt120s: 120_000, gte120s: 120_000 };
  for (const [band] of DURATION_BANDS) {
    cumulative += bands[band] || 0;
    if (cumulative >= target) return representative[band];
  }
  return 120_000;
}

function summarizeState(state) {
  const outcomes = emptyOutcomes();
  const bands = emptyBands();
  const resources = {};
  let count = 0;
  let retryCount = 0;
  for (const bucket of state.buckets) {
    count += bucket.count;
    retryCount += bucket.retryCount;
    for (const outcome of EXTERNAL_CAPABILITY_OUTCOMES) outcomes[outcome] += bucket.outcomes[outcome];
    for (const [band] of DURATION_BANDS) bands[band] += bucket.durationBands[band];
    for (const [resource, value] of Object.entries(bucket.resources)) resources[resource] = (resources[resource] || 0) + value;
  }
  return {
    windowStart: state.buckets[0]?.day ? `${state.buckets[0].day}T00:00:00.000Z` : null,
    windowEnd: state.buckets.at(-1)?.day ? `${state.buckets.at(-1).day}T23:59:59.999Z` : null,
    count,
    outcomes,
    durationMsP50: percentileBand(bands, 0.5),
    durationMsP90: percentileBand(bands, 0.9),
    retryCount,
    resources,
    limitations: ['duration-percentiles-are-bounded-histogram-upper-bounds', 'raw-events-not-retained'],
  };
}

export async function readExternalCapabilityBehaviorAggregate(repoRef, adoptionId, options = {}) {
  const current = await readState(repoRef, adoptionId, options);
  return {
    status: current.exists ? 'observed' : 'absent',
    privateStateMode: current.mode,
    aggregate: summarizeState(current.state),
  };
}

export function reviewedAggregateSnapshot(aggregate, reviewInput) {
  const review = normalizeExternalCapabilityAggregateReview(reviewInput);
  if (!aggregate || aggregate.count < 1 || !aggregate.windowStart || !aggregate.windowEnd) {
    throw new Error('a reviewed aggregate requires at least one local behavioral observation');
  }
  return {
    windowStart: aggregate.windowStart,
    windowEnd: aggregate.windowEnd,
    count: aggregate.count,
    outcomes: Object.fromEntries(EXTERNAL_CAPABILITY_OUTCOMES.map((outcome) => [outcome, aggregate.outcomes[outcome] || 0])),
    durationMsP50: aggregate.durationMsP50,
    durationMsP90: aggregate.durationMsP90,
    retryCount: aggregate.retryCount,
    acceptedAt: review.acceptedAt,
    acceptedBy: review.acceptedBy,
  };
}
