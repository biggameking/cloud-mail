import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  capabilityLifecycleImplementation,
  capabilityRuntimeIdentity,
} from './capability-lifecycle-catalog.mjs';
import { assertNoKnownSecrets } from './retrospective-privacy.mjs';
import { writePrivateJson } from './retrospective-storage.mjs';
import { withFileLock } from './safe-files.mjs';

export const CAPABILITY_RUNTIME_EVENT_SCHEMA_VERSION = 1;
export const CAPABILITY_RUNTIME_AGGREGATE_RECORD_TYPE = 'devrules-capability-runtime-local-aggregate';

const OUTCOMES = Object.freeze(['pass', 'partial', 'fail', 'cancelled']);
const DEGRADATIONS = Object.freeze(['none', 'fallback', 'blocked']);
const RECOVERIES = Object.freeze(['not-needed', 'succeeded', 'failed', 'not-attempted']);
const RESOURCE_BANDS = Object.freeze(['unknown', 'low', 'medium', 'high']);
const COST_BANDS = Object.freeze(['unknown', 'none', 'low', 'medium', 'high']);
const PRIVACY_EVENTS = Object.freeze(['none', 'suspected', 'confirmed']);
const ISSUE_CLASSES = Object.freeze(['none', 'correctness', 'security', 'authority', 'privacy']);
const ISSUE_SEVERITIES = Object.freeze(['none', 'p1', 'p2', 'p3']);
const DURATION_BANDS = Object.freeze([
  ['lt1s', 1_000],
  ['lt5s', 5_000],
  ['lt30s', 30_000],
  ['lt120s', 120_000],
  ['gte120s', Number.POSITIVE_INFINITY],
]);
const EVENT_KEYS = new Set([
  'schemaVersion', 'kind', 'observedAt', 'implementationId', 'implementationRevision',
  'runtimeIdentity', 'capability', 'outcome', 'degradation', 'durationMs', 'retryCount',
  'coordinationCount', 'recovery', 'resourceBand', 'costBand', 'privacyEvent',
  'issueClass', 'issueSeverity', 'lifecycleObservationRef',
]);
const STATE_KEYS = new Set([
  'schemaVersion', 'recordType', 'repoRef', 'implementationId', 'implementationRevision',
  'runtimeIdentity', 'updatedAt', 'buckets',
]);
const BUCKET_KEYS = new Set([
  'day', 'capability', 'count', 'outcomes', 'degradations', 'durationBands',
  'retryCount', 'coordinationCount', 'recoveries', 'resourceBands', 'costBands',
  'privacyEvents', 'issueClasses', 'issueSeverities', 'lifecycleObservationRefs',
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

function boundedInteger(value, label, max) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new Error(`${label} must be a bounded non-negative integer`);
  }
  return value;
}

function oneOf(value, values, label) {
  const normalized = String(value || '');
  if (!values.includes(normalized)) throw new Error(`${label} must use ${values.join('|')}`);
  return normalized;
}

function privacyCheck(value, label) {
  const issues = assertNoKnownSecrets(JSON.stringify(value));
  if (issues.length) throw new Error(`${label} contains prohibited private data (${issues.join(', ')})`);
}

function lifecycleObservationRef(value) {
  if (value === null || value === undefined || value === '') return null;
  const normalized = String(value);
  if (!/^lifecycle-observation-[a-f0-9]{20}$/.test(normalized)) {
    throw new Error('lifecycleObservationRef must be null or an opaque lifecycle observation id');
  }
  return normalized;
}

export function normalizeCapabilityRuntimeEvent(input) {
  if (!isObject(input)) throw new Error('capability runtime event must be one object');
  exactKeys(input, EVENT_KEYS, 'capability runtime event');
  if (input.schemaVersion !== CAPABILITY_RUNTIME_EVENT_SCHEMA_VERSION || input.kind !== 'capability-runtime-event') {
    throw new Error('capability runtime event requires schemaVersion 1 and kind capability-runtime-event');
  }
  if (!stableId(input.implementationId)) throw new Error('implementationId must be a stable id');
  if (!Number.isSafeInteger(input.implementationRevision) || input.implementationRevision < 1) {
    throw new Error('implementationRevision must be a positive integer');
  }
  const runtimeIdentity = String(input.runtimeIdentity || '');
  if (!/^[-a-zA-Z0-9@/:._#]+$/.test(runtimeIdentity) || runtimeIdentity.length > 300) {
    throw new Error('runtimeIdentity must be one bounded opaque identity');
  }
  const capability = String(input.capability || '');
  if (!/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+@\d+$/.test(capability)) {
    throw new Error('capability must be a versioned capability identity');
  }
  const issueClass = oneOf(input.issueClass, ISSUE_CLASSES, 'issueClass');
  const issueSeverity = oneOf(input.issueSeverity, ISSUE_SEVERITIES, 'issueSeverity');
  if ((issueClass === 'none') !== (issueSeverity === 'none')) {
    throw new Error('issueClass and issueSeverity must both be none or both describe an issue');
  }
  const privacyEvent = oneOf(input.privacyEvent, PRIVACY_EVENTS, 'privacyEvent');
  if (privacyEvent === 'confirmed' && issueClass !== 'privacy') {
    throw new Error('a confirmed privacy event must be classified as a privacy issue');
  }
  const normalized = {
    schemaVersion: 1,
    kind: 'capability-runtime-event',
    observedAt: timestamp(input.observedAt, 'observedAt'),
    implementationId: String(input.implementationId),
    implementationRevision: input.implementationRevision,
    runtimeIdentity,
    capability,
    outcome: oneOf(input.outcome, OUTCOMES, 'outcome'),
    degradation: oneOf(input.degradation, DEGRADATIONS, 'degradation'),
    durationMs: boundedInteger(input.durationMs, 'durationMs', 86_400_000),
    retryCount: boundedInteger(input.retryCount, 'retryCount', 1_000),
    coordinationCount: boundedInteger(input.coordinationCount, 'coordinationCount', 1_000),
    recovery: oneOf(input.recovery, RECOVERIES, 'recovery'),
    resourceBand: oneOf(input.resourceBand, RESOURCE_BANDS, 'resourceBand'),
    costBand: oneOf(input.costBand, COST_BANDS, 'costBand'),
    privacyEvent,
    issueClass,
    issueSeverity,
    lifecycleObservationRef: lifecycleObservationRef(input.lifecycleObservationRef),
  };
  privacyCheck(normalized, 'capability runtime event');
  return normalized;
}

function countMap(values) {
  return Object.fromEntries(values.map((value) => [value, 0]));
}

function durationBand(durationMs) {
  return DURATION_BANDS.find(([, upper]) => durationMs < upper)?.[0] || 'gte120s';
}

function emptyState(repoRef, implementation) {
  return {
    schemaVersion: 1,
    recordType: CAPABILITY_RUNTIME_AGGREGATE_RECORD_TYPE,
    repoRef,
    implementationId: implementation.id,
    implementationRevision: implementation.revision,
    runtimeIdentity: capabilityRuntimeIdentity(implementation),
    updatedAt: null,
    buckets: [],
  };
}

function validCountMap(value, keys) {
  return isObject(value)
    && Object.keys(value).length === keys.length
    && Object.keys(value).every((key) => keys.includes(key))
    && keys.every((key) => Number.isSafeInteger(value[key]) && value[key] >= 0);
}

function validBucket(value, capabilitySet) {
  return isObject(value)
    && Object.keys(value).length === BUCKET_KEYS.size
    && Object.keys(value).every((key) => BUCKET_KEYS.has(key))
    && /^\d{4}-\d{2}-\d{2}$/.test(value.day || '')
    && capabilitySet.has(value.capability)
    && Number.isSafeInteger(value.count) && value.count >= 0
    && validCountMap(value.outcomes, OUTCOMES)
    && validCountMap(value.degradations, DEGRADATIONS)
    && validCountMap(value.durationBands, DURATION_BANDS.map(([band]) => band))
    && Number.isSafeInteger(value.retryCount) && value.retryCount >= 0
    && Number.isSafeInteger(value.coordinationCount) && value.coordinationCount >= 0
    && validCountMap(value.recoveries, RECOVERIES)
    && validCountMap(value.resourceBands, RESOURCE_BANDS)
    && validCountMap(value.costBands, COST_BANDS)
    && validCountMap(value.privacyEvents, PRIVACY_EVENTS)
    && validCountMap(value.issueClasses, ISSUE_CLASSES)
    && validCountMap(value.issueSeverities, ISSUE_SEVERITIES)
    && Array.isArray(value.lifecycleObservationRefs)
    && value.lifecycleObservationRefs.length <= 40
    && value.lifecycleObservationRefs.every((item) => /^lifecycle-observation-[a-f0-9]{20}$/.test(item));
}

function validateState(value, repoRef, implementation) {
  const capabilities = new Set(implementation.capabilities.map(({ identity }) => identity));
  return isObject(value)
    && Object.keys(value).length === STATE_KEYS.size
    && Object.keys(value).every((key) => STATE_KEYS.has(key))
    && value.schemaVersion === 1
    && value.recordType === CAPABILITY_RUNTIME_AGGREGATE_RECORD_TYPE
    && value.repoRef === repoRef
    && value.implementationId === implementation.id
    && value.implementationRevision === implementation.revision
    && value.runtimeIdentity === capabilityRuntimeIdentity(implementation)
    && (value.updatedAt === null || /^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/.test(value.updatedAt))
    && Array.isArray(value.buckets)
    && value.buckets.length <= 90 * implementation.capabilities.length
    && value.buckets.every((bucket) => validBucket(bucket, capabilities))
    && assertNoKnownSecrets(JSON.stringify(value)).length === 0;
}

async function lstatOrNull(target) {
  return fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
}

async function assertSafeAncestors(target, label) {
  let current = path.resolve(target);
  while (true) {
    const stat = await lstatOrNull(current);
    if (stat?.isSymbolicLink()) throw new Error(`${label} traverses a symlink: ${current}`);
    if (current === path.parse(current).root) break;
    current = path.dirname(current);
  }
}

async function ensurePrivateDirectory(directory, label) {
  await assertSafeAncestors(directory, label);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(directory);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`${label} must be a real directory`);
  if (process.platform !== 'win32') await fs.chmod(directory, 0o700);
}

function observationPaths(repoRef, implementationId, options = {}) {
  if (!/^project-[a-f0-9]{16}$/.test(String(repoRef || ''))) throw new Error('repoRef is invalid');
  if (!stableId(implementationId)) throw new Error('implementationId is invalid');
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(
    options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'capability-lifecycle-observations'),
  );
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe capability lifecycle observation root: ${dataRoot}`);
  }
  const projectRoot = path.join(dataRoot, repoRef);
  return {
    dataRoot,
    projectRoot,
    target: path.join(projectRoot, `${implementationId}.json`),
    lock: path.join(projectRoot, `${implementationId}.lock`),
  };
}

async function readState(repoRef, implementation, options = {}) {
  const paths = observationPaths(repoRef, implementation.id, options);
  await assertSafeAncestors(paths.dataRoot, 'capability lifecycle observation root');
  await assertSafeAncestors(paths.projectRoot, 'capability lifecycle project root');
  const stat = await lstatOrNull(paths.target);
  if (stat?.isSymbolicLink() || (stat && !stat.isFile())) {
    throw new Error(`capability lifecycle observation state must be a regular file: ${paths.target}`);
  }
  if (!stat) return { state: emptyState(repoRef, implementation), paths, exists: false, mode: null };
  const state = JSON.parse(await fs.readFile(paths.target, 'utf8'));
  if (!validateState(state, repoRef, implementation)) {
    throw new Error(`capability lifecycle observation state is invalid: ${paths.target}`);
  }
  return { state, paths, exists: true, mode: stat.mode & 0o777 };
}

function emptyBucket(day, capability) {
  return {
    day,
    capability,
    count: 0,
    outcomes: countMap(OUTCOMES),
    degradations: countMap(DEGRADATIONS),
    durationBands: countMap(DURATION_BANDS.map(([band]) => band)),
    retryCount: 0,
    coordinationCount: 0,
    recoveries: countMap(RECOVERIES),
    resourceBands: countMap(RESOURCE_BANDS),
    costBands: countMap(COST_BANDS),
    privacyEvents: countMap(PRIVACY_EVENTS),
    issueClasses: countMap(ISSUE_CLASSES),
    issueSeverities: countMap(ISSUE_SEVERITIES),
    lifecycleObservationRefs: [],
  };
}

function nextState(current, event, implementation) {
  const next = structuredClone(current);
  const day = event.observedAt.slice(0, 10);
  let bucket = next.buckets.find((item) => item.day === day && item.capability === event.capability);
  if (!bucket) {
    bucket = emptyBucket(day, event.capability);
    next.buckets.push(bucket);
  }
  bucket.count += 1;
  bucket.outcomes[event.outcome] += 1;
  bucket.degradations[event.degradation] += 1;
  bucket.durationBands[durationBand(event.durationMs)] += 1;
  bucket.retryCount += event.retryCount;
  bucket.coordinationCount += event.coordinationCount;
  bucket.recoveries[event.recovery] += 1;
  bucket.resourceBands[event.resourceBand] += 1;
  bucket.costBands[event.costBand] += 1;
  bucket.privacyEvents[event.privacyEvent] += 1;
  bucket.issueClasses[event.issueClass] += 1;
  bucket.issueSeverities[event.issueSeverity] += 1;
  if (event.lifecycleObservationRef && !bucket.lifecycleObservationRefs.includes(event.lifecycleObservationRef)) {
    bucket.lifecycleObservationRefs.push(event.lifecycleObservationRef);
    bucket.lifecycleObservationRefs.sort();
    bucket.lifecycleObservationRefs = bucket.lifecycleObservationRefs.slice(-40);
  }
  next.updatedAt = `${day}T00:00:00.000Z`;
  const retainedDays = [...new Set(next.buckets.map(({ day: value }) => value))].sort().slice(-90);
  next.buckets = next.buckets
    .filter((item) => retainedDays.includes(item.day))
    .sort((left, right) => `${left.day}:${left.capability}`.localeCompare(`${right.day}:${right.capability}`));
  if (!validateState(next, current.repoRef, implementation)) throw new Error('generated capability runtime aggregate is invalid');
  return next;
}

function addMap(target, source) {
  for (const [key, value] of Object.entries(source)) target[key] = (target[key] || 0) + value;
}

function percentileBand(bands, percentile) {
  const total = Object.values(bands).reduce((sum, value) => sum + value, 0);
  if (!total) return 0;
  const target = Math.ceil(total * percentile);
  const representative = { lt1s: 1_000, lt5s: 5_000, lt30s: 30_000, lt120s: 120_000, gte120s: 120_000 };
  let cumulative = 0;
  for (const [band] of DURATION_BANDS) {
    cumulative += bands[band] || 0;
    if (cumulative >= target) return representative[band];
  }
  return 120_000;
}

function summarizeBuckets(buckets) {
  const summary = {
    windowStart: buckets[0]?.day ? `${buckets[0].day}T00:00:00.000Z` : null,
    windowEnd: buckets.at(-1)?.day ? `${buckets.at(-1).day}T23:59:59.999Z` : null,
    count: 0,
    outcomes: countMap(OUTCOMES),
    degradations: countMap(DEGRADATIONS),
    durationBands: countMap(DURATION_BANDS.map(([band]) => band)),
    retryCount: 0,
    coordinationCount: 0,
    recoveries: countMap(RECOVERIES),
    resourceBands: countMap(RESOURCE_BANDS),
    costBands: countMap(COST_BANDS),
    privacyEvents: countMap(PRIVACY_EVENTS),
    issueClasses: countMap(ISSUE_CLASSES),
    issueSeverities: countMap(ISSUE_SEVERITIES),
    lifecycleObservationRefs: [],
  };
  for (const bucket of buckets) {
    summary.count += bucket.count;
    summary.retryCount += bucket.retryCount;
    summary.coordinationCount += bucket.coordinationCount;
    for (const key of ['outcomes', 'degradations', 'durationBands', 'recoveries', 'resourceBands', 'costBands', 'privacyEvents', 'issueClasses', 'issueSeverities']) {
      addMap(summary[key], bucket[key]);
    }
    summary.lifecycleObservationRefs.push(...bucket.lifecycleObservationRefs);
  }
  summary.lifecycleObservationRefs = [...new Set(summary.lifecycleObservationRefs)].sort().slice(-40);
  summary.durationMsP50 = percentileBand(summary.durationBands, 0.5);
  summary.durationMsP90 = percentileBand(summary.durationBands, 0.9);
  delete summary.durationBands;
  summary.limitations = [
    'descriptive-content-free-aggregate-only',
    'duration-percentiles-are-bounded-histogram-upper-bounds',
    'raw-events-not-retained',
    'counts-never-authorize-lifecycle-transition',
  ];
  return summary;
}

function publicEvent(event) {
  return { ...event, observedAt: event.observedAt.slice(0, 10) };
}

function eventDisposition(event, implementation) {
  if (event.implementationRevision !== implementation.revision) return 'ignored-stale-runtime';
  if (event.runtimeIdentity !== capabilityRuntimeIdentity(implementation)) return 'ignored-foreign-runtime';
  const capability = implementation.capabilities.find(({ identity }) => identity === event.capability);
  if (!capability) throw new Error(`${event.capability} is not owned by ${implementation.id}`);
  if (capability.state === 'retired') return 'ignored-retired-implementation';
  return 'accepted';
}

export async function recordCapabilityRuntimeEvent(repoRef, input, options = {}) {
  const event = normalizeCapabilityRuntimeEvent(input);
  const implementation = capabilityLifecycleImplementation(event.implementationId, options.catalog);
  if (!implementation) throw new Error(`unknown capability implementation: ${event.implementationId}`);
  const disposition = eventDisposition(event, implementation);
  if (disposition !== 'accepted') {
    return {
      status: disposition,
      applied: false,
      counted: false,
      reason: 'runtime identity does not match the currently monitored devrules implementation',
      event: publicEvent(event),
    };
  }
  const current = await readState(repoRef, implementation, options);
  const planned = nextState(current.state, event, implementation);
  const capabilityBuckets = planned.buckets.filter(({ capability }) => capability === event.capability);
  if (options.apply !== true) {
    return {
      status: 'dry-run',
      applied: false,
      counted: true,
      event: publicEvent(event),
      aggregate: summarizeBuckets(capabilityBuckets),
    };
  }
  await ensurePrivateDirectory(current.paths.dataRoot, 'capability lifecycle observation root');
  await ensurePrivateDirectory(current.paths.projectRoot, 'capability lifecycle project root');
  return withFileLock(current.paths.lock, async () => {
    if (process.platform !== 'win32') await fs.chmod(current.paths.lock, 0o600);
    const fresh = await readState(repoRef, implementation, options);
    const next = nextState(fresh.state, event, implementation);
    await writePrivateJson(fresh.paths.target, next);
    const readback = await readState(repoRef, implementation, options);
    const aggregate = summarizeBuckets(readback.state.buckets.filter(({ capability }) => capability === event.capability));
    return {
      status: 'recorded',
      applied: true,
      counted: true,
      event: publicEvent(event),
      privateStateMode: readback.mode,
      aggregate,
    };
  });
}

export async function readCapabilityRuntimeAggregate(repoRef, implementationId, options = {}) {
  const implementation = capabilityLifecycleImplementation(implementationId, options.catalog);
  if (!implementation) throw new Error(`unknown capability implementation: ${implementationId}`);
  const current = await readState(repoRef, implementation, options);
  return {
    status: current.exists ? 'observed' : 'absent',
    privateStateMode: current.mode,
    implementationId,
    implementationRevision: implementation.revision,
    runtimeIdentity: capabilityRuntimeIdentity(implementation),
    capabilities: Object.fromEntries(implementation.capabilities.map(({ identity }) => [
      identity,
      summarizeBuckets(current.state.buckets.filter(({ capability }) => capability === identity)),
    ])),
  };
}
