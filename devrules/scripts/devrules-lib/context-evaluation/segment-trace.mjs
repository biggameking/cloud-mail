import { createHash } from 'node:crypto';

const TRACE_SCHEMA_VERSION = 1;
const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const MAX_EVENTS = 100_000;
const MAX_LINE_BYTES = 64 * 1024;
const MAX_IDENTIFIER_LENGTH = 160;
const MAX_SOURCE_LENGTH = 2_048;
const MAX_REASON_COUNT = 24;
const MAX_REFERENCE_COUNT = 64;
const MAX_CHECKPOINT_SEGMENTS = 2_048;
const MAX_REFERENCE_LENGTH = 512;
const MAX_SUMMARY_IDS = 100;
const MAX_METADATA_NODES = 4_096;
const MAX_METADATA_DEPTH = 32;

const EVENT_TYPES = new Set([
  'context.admit',
  'context.use',
  'context.evict',
  'context.checkpoint',
]);
const PHASES = new Set([
  'intake',
  'understand',
  'localize',
  'plan',
  'implement',
  'verify',
  'review',
  'handoff',
  'resume',
  'other',
]);
const SEGMENT_KINDS = new Set([
  'authority',
  'user-constraint',
  'conversation',
  'code-evidence',
  'tool-observation',
  'memory',
  'artifact-reference',
  'summary',
  'other',
]);
const AUTHORITIES = new Set([
  'mandatory',
  'scoped',
  'evidence',
  'advisory',
  'user',
  'none',
]);
const REPRESENTATIONS = new Set(['exact', 'extractive', 'summary', 'reference']);
const LIFETIMES = new Set(['turn', 'phase', 'flow', 'pinned', 'artifact']);
const USE_KINDS = new Set([
  'file-modified',
  'test-executed',
  'query-triggered',
  'report-cited',
  'decision-supported',
  'validation-referenced',
  'other',
]);
const EVICTION_REASONS = new Set([
  'phase-complete',
  'superseded',
  'stale',
  'compacted',
  'budget-pressure',
  'manual',
  'other',
]);
const COMMON_KEYS = new Set([
  'schemaVersion',
  'traceId',
  'eventId',
  'sequence',
  'recordedAt',
  'phase',
  'eventType',
  'flowId',
  'taskId',
  'receiptId',
]);
const TYPE_KEYS = Object.freeze({
  'context.admit': new Set([
    'segmentId',
    'source',
    'sourceHash',
    'segmentKind',
    'authority',
    'reasons',
    'representation',
    'lifetime',
    'estimatedTokens',
    'actualTokens',
    'cacheGroup',
    'evidenceRefs',
  ]),
  'context.use': new Set(['segmentId', 'useKind', 'evidenceRefs']),
  'context.evict': new Set(['segmentId', 'evictionReason', 'artifactRef', 'evidenceRefs']),
  'context.checkpoint': new Set(['activeSegmentIds', 'pinnedSegmentIds', 'artifactRefs']),
});
const PROHIBITED_KEYS = new Set([
  'body',
  'completion',
  'completiontext',
  'content',
  'message',
  'modeloutput',
  'output',
  'payload',
  'privatereasoning',
  'prompt',
  'prompttext',
  'raw',
  'rawcontent',
  'sourcebody',
  'sourcetext',
  'stderr',
  'stdout',
  'text',
  'tooloutput',
]);

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (object(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function compareStrings(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function traceError(lineNumber, issue) {
  const prefix = lineNumber ? `context segment trace line ${lineNumber}` : 'context segment trace';
  throw new Error(`${prefix}: ${issue}`);
}

function normalizedKey(key) {
  return String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function rejectRawPayloadKeys(value, lineNumber) {
  const pending = [{ value, depth: 0 }];
  let visited = 0;
  while (pending.length) {
    const current = pending.pop();
    visited += 1;
    if (visited > MAX_METADATA_NODES) traceError(lineNumber, `metadata exceeds ${MAX_METADATA_NODES} nodes`);
    if (current.depth > MAX_METADATA_DEPTH) traceError(lineNumber, `metadata nesting exceeds ${MAX_METADATA_DEPTH}`);
    if (Array.isArray(current.value)) {
      for (const item of current.value) pending.push({ value: item, depth: current.depth + 1 });
      continue;
    }
    if (!object(current.value)) continue;
    for (const [key, item] of Object.entries(current.value)) {
      if (PROHIBITED_KEYS.has(normalizedKey(key))) traceError(lineNumber, 'prohibited raw-content key');
      pending.push({ value: item, depth: current.depth + 1 });
    }
  }
}

function boundedString(value, name, lineNumber, options = {}) {
  const text = typeof value === 'string' ? value : '';
  const minimum = options.minimum ?? 1;
  const maximum = options.maximum ?? MAX_IDENTIFIER_LENGTH;
  if (text.length < minimum || text.length > maximum) {
    traceError(lineNumber, `${name} length must be ${minimum}..${maximum}`);
  }
  if (/[\u0000-\u001f\u007f]/.test(text)) traceError(lineNumber, `${name} contains a control character`);
  if (options.identifier && !/^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/.test(text)) {
    traceError(lineNumber, `${name} must be an opaque identifier`);
  }
  return text;
}

function optionalIdentifier(value, name, lineNumber) {
  return value === undefined ? undefined : boundedString(value, name, lineNumber, { identifier: true });
}

function boundedReference(value, name, lineNumber, maximum = MAX_REFERENCE_LENGTH) {
  const reference = boundedString(value, name, lineNumber, { maximum });
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/.test(reference)) {
    traceError(lineNumber, `${name} must be an opaque scheme:value reference`);
  }
  return reference;
}

function enumValue(value, name, allowed, lineNumber) {
  const text = boundedString(value, name, lineNumber, { maximum: 80 });
  if (!allowed.has(text)) traceError(lineNumber, `unsupported ${name}: ${text}`);
  return text;
}

function nonNegativeInteger(value, name, lineNumber) {
  if (!Number.isSafeInteger(value) || value < 0) traceError(lineNumber, `${name} must be a non-negative safe integer`);
  return value;
}

function optionalTokenCount(value, name, lineNumber) {
  return value === undefined ? undefined : nonNegativeInteger(value, name, lineNumber);
}

function sortedUniqueStrings(value, name, lineNumber, options = {}) {
  if (!Array.isArray(value)) traceError(lineNumber, `${name} must be an array`);
  const minimum = options.minimum ?? 0;
  const maximum = options.maximum ?? MAX_REFERENCE_COUNT;
  if (value.length < minimum || value.length > maximum) {
    traceError(lineNumber, `${name} length must be ${minimum}..${maximum}`);
  }
  const normalized = value.map((item, index) => options.reference === true
    ? boundedReference(item, `${name}[${index}]`, lineNumber, options.itemMaximum ?? MAX_REFERENCE_LENGTH)
    : boundedString(item, `${name}[${index}]`, lineNumber, {
      maximum: options.itemMaximum ?? MAX_REFERENCE_LENGTH,
      identifier: options.identifier === true,
    }));
  if (new Set(normalized).size !== normalized.length) traceError(lineNumber, `${name} contains duplicate values`);
  return Object.freeze([...normalized].sort(compareStrings));
}

function optionalReferences(value, name, lineNumber) {
  return value === undefined
    ? undefined
    : sortedUniqueStrings(value, name, lineNumber, {
      maximum: MAX_REFERENCE_COUNT,
      itemMaximum: MAX_REFERENCE_LENGTH,
      reference: true,
    });
}

function validateTimestamp(value, lineNumber) {
  const timestamp = boundedString(value, 'recordedAt', lineNumber, { maximum: 40 });
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(timestamp) || !Number.isFinite(Date.parse(timestamp))) {
    traceError(lineNumber, 'recordedAt must be an ISO-8601 UTC timestamp');
  }
  const canonical = timestamp.includes('.') ? timestamp : timestamp.replace(/Z$/, '.000Z');
  if (new Date(timestamp).toISOString() !== canonical) {
    traceError(lineNumber, 'recordedAt must identify a real UTC instant');
  }
  return timestamp;
}

function validateHash(value, lineNumber) {
  const hash = boundedString(value, 'sourceHash', lineNumber, { maximum: 71 });
  if (!/^sha256:[a-f0-9]{64}$/.test(hash)) traceError(lineNumber, 'sourceHash must use sha256:<64 lowercase hex>');
  return hash;
}

function assertAllowedKeys(event, lineNumber, eventType) {
  const allowed = new Set([...COMMON_KEYS, ...TYPE_KEYS[eventType]]);
  for (const key of Object.keys(event)) {
    if (!allowed.has(key)) traceError(lineNumber, `unknown field for ${eventType} (key sha256:${sha256(key)})`);
  }
}

function commonEvent(event, lineNumber) {
  if (!object(event)) traceError(lineNumber, 'event must be an object');
  rejectRawPayloadKeys(event, lineNumber);
  if (event.schemaVersion !== TRACE_SCHEMA_VERSION) traceError(lineNumber, 'unsupported schemaVersion');
  const eventType = enumValue(event.eventType, 'eventType', EVENT_TYPES, lineNumber);
  assertAllowedKeys(event, lineNumber, eventType);
  const sequence = nonNegativeInteger(event.sequence, 'sequence', lineNumber);
  if (sequence < 1) traceError(lineNumber, 'sequence must be greater than zero');
  const normalized = {
    schemaVersion: TRACE_SCHEMA_VERSION,
    traceId: boundedString(event.traceId, 'traceId', lineNumber, { identifier: true }),
    eventId: boundedString(event.eventId, 'eventId', lineNumber, { identifier: true }),
    sequence,
    recordedAt: validateTimestamp(event.recordedAt, lineNumber),
    phase: enumValue(event.phase, 'phase', PHASES, lineNumber),
    eventType,
  };
  for (const key of ['flowId', 'taskId', 'receiptId']) {
    const value = optionalIdentifier(event[key], key, lineNumber);
    if (value !== undefined) normalized[key] = value;
  }
  return normalized;
}

function normalizeAdmit(event, normalized, lineNumber) {
  normalized.segmentId = boundedString(event.segmentId, 'segmentId', lineNumber, { identifier: true });
  normalized.source = boundedReference(event.source, 'source', lineNumber, MAX_SOURCE_LENGTH);
  normalized.sourceHash = validateHash(event.sourceHash, lineNumber);
  normalized.segmentKind = enumValue(event.segmentKind, 'segmentKind', SEGMENT_KINDS, lineNumber);
  normalized.authority = enumValue(event.authority, 'authority', AUTHORITIES, lineNumber);
  normalized.reasons = sortedUniqueStrings(event.reasons, 'reasons', lineNumber, {
    minimum: 1,
    maximum: MAX_REASON_COUNT,
    itemMaximum: 96,
    identifier: true,
  });
  normalized.representation = enumValue(event.representation, 'representation', REPRESENTATIONS, lineNumber);
  normalized.lifetime = enumValue(event.lifetime, 'lifetime', LIFETIMES, lineNumber);
  const estimatedTokens = optionalTokenCount(event.estimatedTokens, 'estimatedTokens', lineNumber);
  const actualTokens = optionalTokenCount(event.actualTokens, 'actualTokens', lineNumber);
  const cacheGroup = optionalIdentifier(event.cacheGroup, 'cacheGroup', lineNumber);
  const evidenceRefs = optionalReferences(event.evidenceRefs, 'evidenceRefs', lineNumber);
  if (estimatedTokens !== undefined) normalized.estimatedTokens = estimatedTokens;
  if (actualTokens !== undefined) normalized.actualTokens = actualTokens;
  if (cacheGroup !== undefined) normalized.cacheGroup = cacheGroup;
  if (evidenceRefs !== undefined) normalized.evidenceRefs = evidenceRefs;
}

function normalizeUse(event, normalized, lineNumber) {
  normalized.segmentId = boundedString(event.segmentId, 'segmentId', lineNumber, { identifier: true });
  normalized.useKind = enumValue(event.useKind, 'useKind', USE_KINDS, lineNumber);
  const evidenceRefs = optionalReferences(event.evidenceRefs, 'evidenceRefs', lineNumber);
  if (evidenceRefs !== undefined) normalized.evidenceRefs = evidenceRefs;
}

function normalizeEvict(event, normalized, lineNumber) {
  normalized.segmentId = boundedString(event.segmentId, 'segmentId', lineNumber, { identifier: true });
  normalized.evictionReason = enumValue(event.evictionReason, 'evictionReason', EVICTION_REASONS, lineNumber);
  const artifactRef = event.artifactRef === undefined
    ? undefined
    : boundedReference(event.artifactRef, 'artifactRef', lineNumber, MAX_REFERENCE_LENGTH);
  const evidenceRefs = optionalReferences(event.evidenceRefs, 'evidenceRefs', lineNumber);
  if (artifactRef !== undefined) normalized.artifactRef = artifactRef;
  if (evidenceRefs !== undefined) normalized.evidenceRefs = evidenceRefs;
}

function normalizeCheckpoint(event, normalized, lineNumber) {
  normalized.activeSegmentIds = sortedUniqueStrings(event.activeSegmentIds, 'activeSegmentIds', lineNumber, {
    maximum: MAX_CHECKPOINT_SEGMENTS,
    itemMaximum: MAX_IDENTIFIER_LENGTH,
    identifier: true,
  });
  normalized.pinnedSegmentIds = sortedUniqueStrings(event.pinnedSegmentIds, 'pinnedSegmentIds', lineNumber, {
    maximum: MAX_CHECKPOINT_SEGMENTS,
    itemMaximum: MAX_IDENTIFIER_LENGTH,
    identifier: true,
  });
  const artifactRefs = optionalReferences(event.artifactRefs, 'artifactRefs', lineNumber);
  if (artifactRefs !== undefined) normalized.artifactRefs = artifactRefs;
}

function normalizeEvent(event, lineNumber) {
  const normalized = commonEvent(event, lineNumber);
  if (normalized.eventType === 'context.admit') normalizeAdmit(event, normalized, lineNumber);
  else if (normalized.eventType === 'context.use') normalizeUse(event, normalized, lineNumber);
  else if (normalized.eventType === 'context.evict') normalizeEvict(event, normalized, lineNumber);
  else normalizeCheckpoint(event, normalized, lineNumber);
  return Object.freeze(normalized);
}

export function parseContextSegmentTraceInput(text) {
  const source = String(text || '');
  if (!source.trim()) throw new Error('context segment trace input is empty');
  const inputBytes = Buffer.byteLength(source, 'utf8');
  if (inputBytes > MAX_INPUT_BYTES) throw new Error(`context segment trace input exceeds ${MAX_INPUT_BYTES} bytes`);
  const records = [];
  const lineNumbers = [];
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) traceError(index + 1, `line exceeds ${MAX_LINE_BYTES} bytes`);
    if (records.length >= MAX_EVENTS) throw new Error(`context segment trace exceeds ${MAX_EVENTS} events`);
    try {
      records.push(JSON.parse(line));
      lineNumbers.push(index + 1);
    } catch {
      traceError(index + 1, 'invalid JSONL');
    }
  }
  if (!records.length) throw new Error('context segment trace input has no events');
  return Object.freeze({
    format: 'jsonl',
    records: Object.freeze(records),
    lineNumbers: Object.freeze(lineNumbers),
    inputDigest: `sha256:${sha256(source)}`,
  });
}

function parsedInput(input) {
  if (typeof input === 'string') return parseContextSegmentTraceInput(input);
  if (!object(input) || !Array.isArray(input.records)) throw new Error('invalid parsed context segment trace input');
  if (!input.records.length) throw new Error('context segment trace input has no events');
  if (input.records.length > MAX_EVENTS) throw new Error(`context segment trace exceeds ${MAX_EVENTS} events`);
  const lineNumbers = Array.isArray(input.lineNumbers) ? input.lineNumbers : input.records.map((_, index) => index + 1);
  if (lineNumbers.length !== input.records.length || lineNumbers.some((line) => !Number.isSafeInteger(line) || line < 1)) {
    throw new Error('context segment trace lineNumbers must match records with positive safe integers');
  }
  return {
    format: input.format === 'jsonl' ? 'jsonl' : 'records',
    records: input.records,
    lineNumbers,
    inputDigest: /^sha256:[a-f0-9]{64}$/.test(String(input.inputDigest || '')) ? input.inputDigest : null,
  };
}

function sortedIds(iterable) {
  return [...iterable].sort(compareStrings);
}

function equalStringSets(left, right) {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function publicSegment(segment) {
  return Object.freeze({
    segmentId: segment.segmentId,
    source: segment.source,
    sourceHash: segment.sourceHash,
    segmentKind: segment.segmentKind,
    authority: segment.authority,
    admissionPhase: segment.phase,
    admittedAtSequence: segment.sequence,
    reasons: segment.reasons,
    representation: segment.representation,
    lifetime: segment.lifetime,
    ...(segment.estimatedTokens === undefined ? {} : { estimatedTokens: segment.estimatedTokens }),
    ...(segment.actualTokens === undefined ? {} : { actualTokens: segment.actualTokens }),
    ...(segment.cacheGroup === undefined ? {} : { cacheGroup: segment.cacheGroup }),
    ...(segment.evidenceRefs === undefined ? {} : { evidenceRefs: segment.evidenceRefs }),
  });
}

function replayParsed(parsed, options = {}) {
  const atSequence = options.atSequence === undefined
    ? null
    : nonNegativeInteger(options.atSequence, 'atSequence');
  if (atSequence !== null && atSequence < 1) throw new Error('context segment trace: atSequence must be greater than zero');

  const normalizedEntries = parsed.records.map((rawEvent, index) => ({
    event: normalizeEvent(rawEvent, parsed.lineNumbers[index] || index + 1),
    lineNumber: parsed.lineNumbers[index] || index + 1,
  }));
  const traceId = normalizedEntries[0].event.traceId;
  const eventIds = new Set();
  let previousSequence = 0;
  for (const { event, lineNumber } of normalizedEntries) {
    if (event.traceId !== traceId) traceError(lineNumber, `mixed traceId ${event.traceId}`);
    if (eventIds.has(event.eventId)) traceError(lineNumber, `duplicate eventId ${event.eventId}`);
    if (event.sequence <= previousSequence) traceError(lineNumber, 'sequence must be strictly increasing');
    eventIds.add(event.eventId);
    previousSequence = event.sequence;
  }

  const selectedEntries = atSequence === null
    ? normalizedEntries
    : normalizedEntries.filter(({ event }) => event.sequence <= atSequence);
  if (!selectedEntries.length) {
    throw new Error(`context segment trace: atSequence ${atSequence} precedes the first event`);
  }
  const stoppedBeforeSequence = selectedEntries.length < normalizedEntries.length
    ? normalizedEntries[selectedEntries.length].event.sequence
    : null;
  const active = new Map();
  const evicted = new Map();
  const admitted = new Map();
  const uses = [];
  const useCounts = new Map();
  const normalizedEvents = [];
  let checkpointCount = 0;
  let lastCheckpoint = null;

  for (const { event, lineNumber } of selectedEntries) {
    normalizedEvents.push(event);
    if (event.eventType === 'context.admit') {
      if (admitted.has(event.segmentId)) traceError(lineNumber, `duplicate admission for ${event.segmentId}`);
      admitted.set(event.segmentId, event);
      active.set(event.segmentId, event);
    } else if (event.eventType === 'context.use') {
      if (!active.has(event.segmentId)) traceError(lineNumber, `use requires active segment ${event.segmentId}`);
      const use = Object.freeze({
        eventId: event.eventId,
        sequence: event.sequence,
        recordedAt: event.recordedAt,
        phase: event.phase,
        segmentId: event.segmentId,
        useKind: event.useKind,
        ...(event.evidenceRefs === undefined ? {} : { evidenceRefs: event.evidenceRefs }),
      });
      uses.push(use);
      useCounts.set(event.segmentId, (useCounts.get(event.segmentId) || 0) + 1);
    } else if (event.eventType === 'context.evict') {
      const segment = active.get(event.segmentId);
      if (!segment) traceError(lineNumber, `eviction requires active segment ${event.segmentId}`);
      active.delete(event.segmentId);
      evicted.set(event.segmentId, Object.freeze({
        ...publicSegment(segment),
        evictedAtSequence: event.sequence,
        evictionPhase: event.phase,
        evictionReason: event.evictionReason,
        ...(event.artifactRef === undefined ? {} : { artifactRef: event.artifactRef }),
        ...(event.evidenceRefs === undefined ? {} : { evictionEvidenceRefs: event.evidenceRefs }),
      }));
    } else {
      const actualActive = sortedIds(active.keys());
      if (!equalStringSets(actualActive, event.activeSegmentIds)) {
        traceError(
          lineNumber,
          `checkpoint active set mismatch (expected ${actualActive.length}, digest sha256:${sha256(canonicalJson(actualActive))})`,
        );
      }
      const expectedPinned = sortedIds([...active.values()]
        .filter((segment) => segment.lifetime === 'pinned')
        .map((segment) => segment.segmentId));
      if (!equalStringSets(expectedPinned, event.pinnedSegmentIds)) {
        traceError(
          lineNumber,
          `checkpoint pinned set mismatch (expected ${expectedPinned.length}, digest sha256:${sha256(canonicalJson(expectedPinned))})`,
        );
      }
      checkpointCount += 1;
      lastCheckpoint = Object.freeze({
        eventId: event.eventId,
        sequence: event.sequence,
        recordedAt: event.recordedAt,
        phase: event.phase,
        activeSegmentIds: event.activeSegmentIds,
        pinnedSegmentIds: event.pinnedSegmentIds,
        ...(event.artifactRefs === undefined ? {} : { artifactRefs: event.artifactRefs }),
      });
    }
  }

  return Object.freeze({
    traceId,
    normalizedEvents: Object.freeze(normalizedEvents),
    stoppedBeforeSequence,
    complete: selectedEntries.length === normalizedEntries.length,
    admitted,
    active,
    evicted,
    uses: Object.freeze(uses),
    useCounts,
    checkpointCount,
    lastCheckpoint,
  });
}

function traceEnvelope(parsed, replay) {
  const first = replay.normalizedEvents[0] || null;
  const last = replay.normalizedEvents.at(-1) || null;
  return Object.freeze({
    traceId: replay.traceId,
    traceDigest: `sha256:${sha256(canonicalJson(replay.normalizedEvents))}`,
    eventCount: replay.normalizedEvents.length,
    sourceEventCount: parsed.records.length,
    segmentCount: replay.admitted.size,
    checkpointCount: replay.checkpointCount,
    firstSequence: first?.sequence ?? null,
    lastSequence: last?.sequence ?? null,
    firstRecordedAt: first?.recordedAt ?? null,
    lastRecordedAt: last?.recordedAt ?? null,
    complete: replay.complete,
    stoppedBeforeSequence: replay.stoppedBeforeSequence,
  });
}

function sourceEnvelope(parsed, replay) {
  return Object.freeze({
    format: parsed.format,
    inputDigest: parsed.inputDigest || `sha256:${sha256(canonicalJson(replay.normalizedEvents))}`,
    recordCount: parsed.records.length,
  });
}

export function validateContextSegmentTrace(input) {
  const parsed = parsedInput(input);
  const replay = replayParsed(parsed);
  return Object.freeze({
    schemaVersion: 1,
    command: 'context trace-validate',
    status: 'pass',
    source: sourceEnvelope(parsed, replay),
    trace: traceEnvelope(parsed, replay),
    guarantees: Object.freeze({
      metadataOnly: true,
      deterministicReplay: true,
      lifecycleConsistent: true,
      causalityClaimed: false,
      runtimeMutation: false,
    }),
  });
}

export function replayContextSegmentTrace(input, options = {}) {
  const parsed = parsedInput(input);
  const replay = replayParsed(parsed, options);
  const activeSegments = sortedIds(replay.active.keys()).map((segmentId) => publicSegment(replay.active.get(segmentId)));
  const evictedSegments = sortedIds(replay.evicted.keys()).map((segmentId) => replay.evicted.get(segmentId));
  const pinnedSegmentIds = activeSegments
    .filter((segment) => segment.lifetime === 'pinned')
    .map((segment) => segment.segmentId);
  return Object.freeze({
    schemaVersion: 1,
    command: 'context trace-replay',
    status: 'pass',
    source: sourceEnvelope(parsed, replay),
    trace: traceEnvelope(parsed, replay),
    state: Object.freeze({
      activeSegments: Object.freeze(activeSegments),
      evictedSegments: Object.freeze(evictedSegments),
      pinnedSegmentIds: Object.freeze(pinnedSegmentIds),
      uses: replay.uses,
      useCounts: Object.freeze(Object.fromEntries(sortedIds(replay.useCounts.keys())
        .map((segmentId) => [segmentId, replay.useCounts.get(segmentId)]))),
      lastCheckpoint: replay.lastCheckpoint,
    }),
    interpretation: 'observable-association-not-model-causality',
  });
}

function increment(counter, key, amount = 1) {
  counter[key] = (counter[key] || 0) + amount;
}

function sortedCounter(counter) {
  return Object.freeze(Object.fromEntries(Object.entries(counter).sort(([left], [right]) => compareStrings(left, right))));
}

function tokenSummary(segments) {
  const totals = {
    segmentCount: segments.length,
    estimatedTokens: 0,
    actualTokens: 0,
    estimatedReportedSegments: 0,
    actualReportedSegments: 0,
  };
  for (const segment of segments) {
    if (segment.estimatedTokens !== undefined) {
      totals.estimatedTokens += segment.estimatedTokens;
      totals.estimatedReportedSegments += 1;
    }
    if (segment.actualTokens !== undefined) {
      totals.actualTokens += segment.actualTokens;
      totals.actualReportedSegments += 1;
    }
  }
  return Object.freeze(totals);
}

export function summarizeContextSegmentTrace(input) {
  const parsed = parsedInput(input);
  const replay = replayParsed(parsed);
  const admitted = [...replay.admitted.values()];
  const active = [...replay.active.values()];
  const evicted = [...replay.evicted.values()];
  const eventsByPhase = {};
  const eventsByType = {};
  const segmentsByKind = {};
  const segmentsByAuthority = {};
  const segmentsByAdmissionPhase = {};
  const segmentsByRepresentation = {};
  const segmentsByLifetime = {};
  const usesByKind = {};

  for (const event of replay.normalizedEvents) {
    increment(eventsByPhase, event.phase);
    increment(eventsByType, event.eventType);
    if (event.eventType === 'context.use') increment(usesByKind, event.useKind);
  }
  for (const segment of admitted) {
    increment(segmentsByKind, segment.segmentKind);
    increment(segmentsByAuthority, segment.authority);
    increment(segmentsByAdmissionPhase, segment.phase);
    increment(segmentsByRepresentation, segment.representation);
    increment(segmentsByLifetime, segment.lifetime);
  }

  const usedSegmentIds = sortedIds(replay.useCounts.keys());
  const unusedSegmentIds = sortedIds(admitted
    .map((segment) => segment.segmentId)
    .filter((segmentId) => !replay.useCounts.has(segmentId)));
  const boundedUnusedIds = unusedSegmentIds.slice(0, MAX_SUMMARY_IDS);
  const segmentCount = admitted.length;

  return Object.freeze({
    schemaVersion: 1,
    command: 'context trace-summary',
    status: 'pass',
    source: sourceEnvelope(parsed, replay),
    trace: traceEnvelope(parsed, replay),
    lifecycle: Object.freeze({
      admitted: segmentCount,
      active: active.length,
      evicted: evicted.length,
      pinned: active.filter((segment) => segment.lifetime === 'pinned').length,
      checkpoints: replay.checkpointCount,
      useEvents: replay.uses.length,
      usedSegments: usedSegmentIds.length,
      unusedSegments: unusedSegmentIds.length,
      useCoverage: segmentCount > 0 ? usedSegmentIds.length / segmentCount : null,
      interpretation: 'observable-association-not-model-causality',
    }),
    tokens: Object.freeze({
      admitted: tokenSummary(admitted),
      active: tokenSummary(active),
      evicted: tokenSummary(evicted),
    }),
    distributions: Object.freeze({
      eventsByPhase: sortedCounter(eventsByPhase),
      eventsByType: sortedCounter(eventsByType),
      segmentsByKind: sortedCounter(segmentsByKind),
      segmentsByAuthority: sortedCounter(segmentsByAuthority),
      segmentsByAdmissionPhase: sortedCounter(segmentsByAdmissionPhase),
      segmentsByRepresentation: sortedCounter(segmentsByRepresentation),
      segmentsByLifetime: sortedCounter(segmentsByLifetime),
      usesByKind: sortedCounter(usesByKind),
    }),
    provenance: Object.freeze({
      requiredSegments: segmentCount,
      completeSegments: segmentCount,
      coverage: segmentCount > 0 ? 1 : null,
      sourceHashAlgorithm: 'sha256',
    }),
    unusedSegmentIds: Object.freeze(boundedUnusedIds),
    unusedSegmentIdsTruncated: unusedSegmentIds.length > boundedUnusedIds.length,
    guarantees: Object.freeze({
      metadataOnly: true,
      qualityVerdict: false,
      deletionAuthority: false,
      runtimeMutation: false,
    }),
  });
}

// Explicit opt-in producer for hosts that can observe segment lifecycle
// boundaries. It accepts only the same metadata-only event shape consumed by
// the validator; raw prompt, message, tool output, and model output fields are
// rejected before anything is retained.
export function createContextSegmentTraceEmitter(options = {}) {
  const enabled = options.enabled === true;
  const traceId = enabled
    ? boundedString(options.traceId, 'traceId', undefined, { identifier: true })
    : String(options.traceId || 'disabled');
  const clock = typeof options.clock === 'function' ? options.clock : () => new Date().toISOString();
  const events = [];

  function record(eventType, payload = {}) {
    if (!enabled) return null;
    const sequence = events.length + 1;
    const candidate = {
      ...payload,
      schemaVersion: TRACE_SCHEMA_VERSION,
      traceId,
      eventId: `event-${sha256(`${traceId}:${sequence}:${eventType}`).slice(0, 20)}`,
      sequence,
      recordedAt: clock(),
      phase: payload.phase || 'other',
      eventType,
    };
    const normalized = normalizeEvent(candidate, sequence);
    events.push(normalized);
    return normalized;
  }

  return Object.freeze({
    enabled,
    record,
    snapshot() {
      const records = events.map((event) => structuredClone(event));
      return Object.freeze({
        enabled,
        eventCount: records.length,
        records: Object.freeze(records),
        jsonl: records.length ? `${records.map((event) => JSON.stringify(event)).join('\n')}\n` : '',
      });
    },
  });
}

export const contextSegmentTraceContract = Object.freeze({
  schemaVersion: TRACE_SCHEMA_VERSION,
  maxInputBytes: MAX_INPUT_BYTES,
  maxEvents: MAX_EVENTS,
  maxLineBytes: MAX_LINE_BYTES,
  maxIdentifierLength: MAX_IDENTIFIER_LENGTH,
  maxSourceLength: MAX_SOURCE_LENGTH,
  maxReasonCount: MAX_REASON_COUNT,
  maxReferenceCount: MAX_REFERENCE_COUNT,
  maxCheckpointSegments: MAX_CHECKPOINT_SEGMENTS,
  maxReferenceLength: MAX_REFERENCE_LENGTH,
  maxSummaryIds: MAX_SUMMARY_IDS,
  maxMetadataNodes: MAX_METADATA_NODES,
  maxMetadataDepth: MAX_METADATA_DEPTH,
  eventTypes: Object.freeze([...EVENT_TYPES]),
  phases: Object.freeze([...PHASES]),
  segmentKinds: Object.freeze([...SEGMENT_KINDS]),
  authorities: Object.freeze([...AUTHORITIES]),
  representations: Object.freeze([...REPRESENTATIONS]),
  lifetimes: Object.freeze([...LIFETIMES]),
  useKinds: Object.freeze([...USE_KINDS]),
  evictionReasons: Object.freeze([...EVICTION_REASONS]),
});
