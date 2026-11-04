import { digestObject, stableClone, stableJson } from './contract.mjs';
import { validatePrivateCatalogEntry } from './private-catalog.mjs';
import { STABLE_ID, SECRET, PRIVATE_PATH, object, exact, digest } from './lifecycle-observation-primitives.mjs';
export { buildSourceSnapshot, compareObservedSourceSet, validateSourceDriftObservation } from './lifecycle-source-observation.mjs';

export const LIFECYCLE_EVENT_TYPES = Object.freeze([
  'source-observed',
  'source-drift-detected',
  'candidate-retrieved',
  'candidate-retrieval-miss',
  'candidate-used',
  'candidate-evaluated',
  'review-requested',
  'deprecation-recommended',
  'revocation-recommended',
  'no-change-observed',
]);

const EVENT_TYPE_SET = new Set(LIFECYCLE_EVENT_TYPES);

const EVENT_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'eventId',
  'eventType',
  'observedAt',
  'actor',
  'entryId',
  'entryDigest',
  'candidateId',
  'candidateBundleId',
  'previousEventDigest',
  'details',
  'evidenceRefs',
  'authority',
  'eventDigest',
]);

const LOG_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'logId',
  'revision',
  'events',
  'authority',
  'logDigest',
]);

const DETAIL_FIELDS = new Set([
  'status',
  'reasonCode',
  'sourceSetId',
  'sourceSnapshotDigest',
  'driftObservationDigest',
  'retrievalPlanId',
  'usageObservationId',
  'evaluationId',
  'reviewDecisionId',
  'note',
]);

const DETAIL_DIGEST_FIELDS = new Set([
  'sourceSnapshotDigest',
  'driftObservationDigest',
  'retrievalPlanId',
  'usageObservationId',
  'evaluationId',
  'reviewDecisionId',
]);

const EVENT_REQUIRED_DETAILS = Object.freeze({
  'source-observed': ['status', 'sourceSetId', 'sourceSnapshotDigest'],
  'source-drift-detected': ['status', 'sourceSetId', 'sourceSnapshotDigest', 'driftObservationDigest'],
  'candidate-retrieved': ['status', 'retrievalPlanId'],
  'candidate-retrieval-miss': ['status', 'retrievalPlanId'],
  'candidate-used': ['status', 'usageObservationId'],
  'candidate-evaluated': ['status', 'evaluationId'],
  'review-requested': ['status', 'reviewDecisionId'],
  'deprecation-recommended': ['status', 'reviewDecisionId'],
  'revocation-recommended': ['status', 'reviewDecisionId'],
  'no-change-observed': ['status', 'reviewDecisionId'],
});

const FALSE_AUTHORITY = Object.freeze({
  readRawContent: false,
  writeCatalog: false,
  mutateCandidate: false,
  updateExistingSkill: false,
  installSkill: false,
  promote: false,
  project: false,
  publish: false,
  network: false,
  credentials: false,
  globalMutation: false,
  productionWrite: false,
  deprecate: false,
  revoke: false,
});

const EVENT_ID = /^lifecycle-event:[a-z0-9][a-z0-9._:-]{1,160}$/;

const LOG_ID = /^lifecycle-log:[a-z0-9][a-z0-9._:-]{1,160}$/;

const ACTOR = /^(?:person|role|system):[a-z0-9][a-z0-9._:-]{0,120}$/;

const EVIDENCE = /^(?:artifact|receipt|review|test|repo|sha256|user|observation):[A-Za-z0-9._:/#@-]+$/;

function boundedLine(value, label, issues, { nullable = false, max = 600 } = {}) {
  if (nullable && value === null) return;
  if (
    typeof value !== 'string'
    || !value.trim()
    || value.length > max
    || /[\r\n\0]/.test(value)
    || SECRET.test(value)
    || PRIVATE_PATH.test(value)
  ) issues.push(`${label} must be one bounded non-secret line`);
}

function instant(value, label, issues) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    issues.push(`${label} must be ISO-compatible`);
  }
}

function validateAuthority(value, label, issues) {
  if (!exact(value, new Set(Object.keys(FALSE_AUTHORITY)), label, issues)) return;
  for (const key of Object.keys(FALSE_AUTHORITY)) {
    if (value[key] !== false) issues.push(`${label}.${key} must be false`);
  }
}

function validateDetails(value, eventType, issues) {
  if (!exact(value, DETAIL_FIELDS, 'lifecycleEvent.details', issues)) return;
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null) continue;
    if (DETAIL_DIGEST_FIELDS.has(key)) digest(entry, `lifecycleEvent.details.${key}`, issues);
    else if (key === 'sourceSetId' && (typeof entry !== 'string' || !STABLE_ID.test(entry))) {
      issues.push('lifecycleEvent.details.sourceSetId is invalid');
    }
    else boundedLine(entry, `lifecycleEvent.details.${key}`, issues, { max: 600 });
  }
  for (const key of EVENT_TYPE_SET.has(eventType) ? EVENT_REQUIRED_DETAILS[eventType] : []) {
    if (!Object.hasOwn(value, key) || value[key] === null) {
      issues.push(`lifecycleEvent.details.${key} is required for ${eventType}`);
    }
  }
}

function validateEvidenceRefs(value, label, issues) {
  if (
    !Array.isArray(value)
    || value.length < 1
    || value.length > 64
    || new Set(value).size !== value.length
    || value.some((entry) => (
      typeof entry !== 'string'
      || entry.length > 500
      || !EVIDENCE.test(entry)
      || SECRET.test(entry)
      || PRIVATE_PATH.test(entry)
    ))
  ) {
    issues.push(`${label} is invalid`);
    return;
  }
  if (stableJson(value) !== stableJson([...value].sort())) {
    issues.push(`${label} must be sorted`);
  }
}

function semanticEvent(event) {
  const copy = stableClone(event);
  delete copy.eventDigest;
  return copy;
}

function semanticLog(log) {
  const copy = stableClone(log);
  delete copy.logDigest;
  return copy;
}

export function lifecycleEventDigest(event) {
  return digestObject(semanticEvent(event));
}

export function lifecycleLogDigest(log) {
  return digestObject(semanticLog(log));
}

export function validateLifecycleObservationEvent(event) {
  const issues = [];
  if (!exact(event, EVENT_FIELDS, 'lifecycleEvent', issues)) return issues;
  if (event.schemaVersion !== 1) issues.push('lifecycleEvent.schemaVersion is unsupported');
  if (event.recordType !== 'devrules-knowledge-lifecycle-event') {
    issues.push('lifecycleEvent.recordType is unsupported');
  }
  if (typeof event.eventId !== 'string' || !EVENT_ID.test(event.eventId)) issues.push('lifecycleEvent.eventId is invalid');
  if (!EVENT_TYPE_SET.has(event.eventType)) issues.push('lifecycleEvent.eventType is unsupported');
  instant(event.observedAt, 'lifecycleEvent.observedAt', issues);
  if (typeof event.actor !== 'string' || !ACTOR.test(event.actor)) issues.push('lifecycleEvent.actor is invalid');
  if (typeof event.entryId !== 'string' || !STABLE_ID.test(event.entryId)) issues.push('lifecycleEvent.entryId is invalid');
  digest(event.entryDigest, 'lifecycleEvent.entryDigest', issues);
  digest(event.candidateId, 'lifecycleEvent.candidateId', issues, true);
  digest(event.candidateBundleId, 'lifecycleEvent.candidateBundleId', issues, true);
  digest(event.previousEventDigest, 'lifecycleEvent.previousEventDigest', issues, true);
  validateDetails(event.details, event.eventType, issues);
  validateEvidenceRefs(event.evidenceRefs, 'lifecycleEvent.evidenceRefs', issues);
  validateAuthority(event.authority, 'lifecycleEvent.authority', issues);
  if (event.eventDigest !== lifecycleEventDigest(event)) {
    issues.push('lifecycleEvent.eventDigest is stale or invalid');
  }
  const serialized = JSON.stringify(event);
  if (SECRET.test(serialized) || PRIVATE_PATH.test(serialized)) {
    issues.push('lifecycleEvent contains secret or private-path data');
  }
  return [...new Set(issues)];
}

export function createLifecycleObservationEvent({
  entry,
  eventId,
  eventType,
  observedAt,
  actor,
  previousEventDigest = null,
  details = {},
  evidenceRefs,
} = {}) {
  const entryIssues = validatePrivateCatalogEntry(entry);
  if (entryIssues.length) throw new Error(`invalid private entry:\n- ${entryIssues.join('\n- ')}`);
  const event = {
    schemaVersion: 1,
    recordType: 'devrules-knowledge-lifecycle-event',
    eventId,
    eventType,
    observedAt,
    actor,
    entryId: entry.entryId,
    entryDigest: entry.recordDigest,
    candidateId: entry.candidateId,
    candidateBundleId: entry.candidateBundleId,
    previousEventDigest,
    details: stableClone(details),
    evidenceRefs: [...new Set(evidenceRefs || [])].sort(),
    authority: { ...FALSE_AUTHORITY },
  };
  event.eventDigest = lifecycleEventDigest(event);
  const issues = validateLifecycleObservationEvent(event);
  if (issues.length) throw new Error(`invalid lifecycle observation event:\n- ${issues.join('\n- ')}`);
  return Object.freeze(stableClone(event));
}

export function validateLifecycleObservationLog(log) {
  const issues = [];
  if (!exact(log, LOG_FIELDS, 'lifecycleLog', issues)) return issues;
  if (log.schemaVersion !== 1) issues.push('lifecycleLog.schemaVersion is unsupported');
  if (log.recordType !== 'devrules-knowledge-lifecycle-log') {
    issues.push('lifecycleLog.recordType is unsupported');
  }
  if (typeof log.logId !== 'string' || !LOG_ID.test(log.logId)) issues.push('lifecycleLog.logId is invalid');
  if (!Number.isSafeInteger(log.revision) || log.revision < 1) {
    issues.push('lifecycleLog.revision must be a positive integer');
  }
  if (!Array.isArray(log.events) || log.events.length > 100000) {
    issues.push('lifecycleLog.events must be a bounded array');
  } else {
    const ids = new Set();
    let previous = null;
    let previousObservedAt = null;
    log.events.forEach((event, index) => {
      for (const issue of validateLifecycleObservationEvent(event)) {
        issues.push(`lifecycleLog.events[${index}]: ${issue}`);
      }
      if (!object(event)) return;
      if (ids.has(event.eventId)) issues.push(`lifecycleLog.events[${index}].eventId is duplicated`);
      ids.add(event.eventId);
      if (event.previousEventDigest !== previous) {
        issues.push(`lifecycleLog.events[${index}].previousEventDigest breaks the append-only chain`);
      }
      if (
        previousObservedAt !== null
        && Number.isFinite(Date.parse(event.observedAt))
        && Date.parse(event.observedAt) < previousObservedAt
      ) issues.push(`lifecycleLog.events[${index}].observedAt moves backwards`);
      previous = event.eventDigest;
      previousObservedAt = Number.isFinite(Date.parse(event.observedAt))
        ? Date.parse(event.observedAt)
        : previousObservedAt;
    });
    if (log.revision !== log.events.length + 1) {
      issues.push('lifecycleLog.revision must equal events.length + 1');
    }
  }
  validateAuthority(log.authority, 'lifecycleLog.authority', issues);
  if (log.logDigest !== lifecycleLogDigest(log)) issues.push('lifecycleLog.logDigest is stale or invalid');
  return [...new Set(issues)];
}

export function createLifecycleObservationLog({
  logId = 'lifecycle-log:knowledge-compiler',
  events = [],
} = {}) {
  const log = {
    schemaVersion: 1,
    recordType: 'devrules-knowledge-lifecycle-log',
    logId,
    revision: events.length + 1,
    events: events.map((event) => stableClone(event)),
    authority: { ...FALSE_AUTHORITY },
  };
  log.logDigest = lifecycleLogDigest(log);
  const issues = validateLifecycleObservationLog(log);
  if (issues.length) throw new Error(`invalid lifecycle observation log:\n- ${issues.join('\n- ')}`);
  return Object.freeze(stableClone(log));
}

export function appendLifecycleObservation(log, eventInput) {
  const issues = validateLifecycleObservationLog(log);
  if (issues.length) throw new Error(`invalid lifecycle log:\n- ${issues.join('\n- ')}`);
  const event = createLifecycleObservationEvent({
    ...eventInput,
    previousEventDigest: log.events.at(-1)?.eventDigest || null,
  });
  const next = {
    ...stableClone(log),
    revision: log.revision + 1,
    events: [...log.events.map((item) => stableClone(item)), stableClone(event)],
  };
  next.logDigest = lifecycleLogDigest(next);
  const nextIssues = validateLifecycleObservationLog(next);
  if (nextIssues.length) throw new Error(`invalid next lifecycle log:\n- ${nextIssues.join('\n- ')}`);
  return Object.freeze(stableClone(next));
}
