import { sha256 } from '../retrospective-privacy.mjs';

const AUTOMATION_ENTRY_TYPE = 'devrules-context-auto-compression';
const GAME_CONTEXT_ENTRY_TYPE = 'devrules-game-context-injection';
const GAME_CONTEXT_RECEIPT_KIND = 'devrules-game-context-host-receipt';
const TELEMETRY_KIND = 'devrules-context-cache-telemetry';
const KNOWN_REASONS = new Set([
  'cacheExpiryPressure',
  'continuityPressure',
  'criticalPressure',
  'providerChangePressure',
  'usagePressure',
]);
const KNOWN_MEMORY_STATUSES = new Set(['failed', 'persisted', 'skipped']);
const KNOWN_REFLECTION_STATUSES = new Set(['failed', 'not-needed', 'reflected', 'skipped']);
const KNOWN_STRATEGIES = new Set([
  'stable-prefix-append-only-observations',
  'stable-prefix-project-memory-plus-game-packet',
]);
const KNOWN_USAGE_SCOPES = new Set([
  'activation-summary-generation',
  'checkpoint-generation',
  'main-request',
  'prepared-observation-generation',
]);

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function counterIncrement(counter, key) {
  counter[key] = (counter[key] || 0) + 1;
}

function knownBucket(value, allowed) {
  const key = String(value || '');
  return allowed.has(key) ? key : 'other';
}

function parseJsonLines(text) {
  const records = [];
  for (const [index, line] of String(text || '').split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      throw new Error(`invalid JSONL at line ${index + 1}`);
    }
  }
  return records;
}

export function parseContextTelemetryInput(text) {
  const source = String(text || '');
  if (!source.trim()) throw new Error('context telemetry input is empty');
  let parsed;
  let format = 'json';
  try {
    parsed = JSON.parse(source);
  } catch {
    format = 'jsonl';
    parsed = parseJsonLines(source);
  }
  const records = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.entries)
      ? parsed.entries
      : [parsed];
  return Object.freeze({
    format,
    records: Object.freeze(records),
    inputDigest: `sha256:${sha256(source)}`,
  });
}

function telemetryIssues(telemetry) {
  const issues = [];
  if (!object(telemetry)) return ['telemetry-not-object'];
  if (telemetry.schemaVersion !== 1) issues.push('unsupported-schema-version');
  if (telemetry.kind !== TELEMETRY_KIND) issues.push('unexpected-kind');
  for (const key of [
    'sourceMessageCount',
    'sourceTurnCount',
    'sourceCharacterCount',
    'summaryCharacterCount',
    'reclaimedCharacters',
  ]) {
    if (finite(telemetry[key]) === null) issues.push(`invalid-${key}`);
  }
  if (!object(telemetry.usage)) issues.push('usage-not-object');
  return [...new Set(issues)];
}

function receiptFromRecord(record) {
  if (record?.type === 'custom' && record.customType === AUTOMATION_ENTRY_TYPE) return record.data;
  if (record?.kind === TELEMETRY_KIND) return { telemetry: record };
  if (record?.telemetry?.kind === TELEMETRY_KIND) return record;
  return null;
}

function gameContextReceiptFromRecord(record) {
  const receipt = record?.type === 'custom' && record.customType === GAME_CONTEXT_ENTRY_TYPE
    ? record.data
    : record?.kind === GAME_CONTEXT_RECEIPT_KIND
      ? record
      : null;
  return receipt?.kind === GAME_CONTEXT_RECEIPT_KIND ? receipt : null;
}

function blankUsage() {
  return {
    eventCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    eligibleInputTokens: 0,
    cacheUsageReportedEvents: 0,
    costReportedEvents: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

function addUsage(target, usage) {
  target.eventCount += 1;
  for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'eligibleInputTokens']) {
    target[key] += finite(usage?.[key]) || 0;
  }
  if (usage?.cacheUsageReported === true) target.cacheUsageReportedEvents += 1;
  if (usage?.costReported === true && object(usage.cost)) {
    target.costReportedEvents += 1;
    for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'total']) {
      target.cost[key] += finite(usage.cost[key]) || 0;
    }
  }
}

function finalizeUsage(scope, usage) {
  return Object.freeze({
    scope,
    ...usage,
    cacheHitRatio: usage.cacheUsageReportedEvents > 0 && usage.eligibleInputTokens > 0
      ? usage.cacheReadTokens / usage.eligibleInputTokens
      : null,
  });
}

export function aggregateContextTelemetry(input) {
  const parsed = typeof input === 'string' ? parseContextTelemetryInput(input) : input;
  if (!parsed || !Array.isArray(parsed.records)) throw new Error('invalid parsed context telemetry input');
  const totals = {
    sourceMessageCount: 0,
    sourceTurnCount: 0,
    sourceCharacterCount: 0,
    summaryCharacterCount: 0,
    reclaimedCharacters: 0,
  };
  const activations = { providerChanged: 0, cacheExpired: 0, buffered: 0, fallback: 0 };
  const reasons = {};
  const strategies = {};
  const memoryWrites = {};
  const reflections = {};
  const invalidIssues = {};
  const scopeUsage = new Map();
  const gameContext = {
    eventCount: 0,
    injected: 0,
    degraded: 0,
    totalChars: 0,
    evidence: 0,
    memoryCandidates: 0,
    excludedEvidence: 0,
    excludedMemoryCandidates: 0,
    packetIds: new Set(),
    hosts: {},
    events: {},
    lanes: {},
    reasons: {},
  };
  const observedAt = [];
  let eventCount = 0;
  let invalidTelemetryEventCount = 0;
  let ignoredRecordCount = 0;

  for (const record of parsed.records) {
    const gameReceipt = gameContextReceiptFromRecord(record);
    if (gameReceipt) {
      gameContext.eventCount += 1;
      counterIncrement(gameContext.hosts, String(gameReceipt.host || 'other').slice(0, 40));
      counterIncrement(gameContext.events, String(gameReceipt.event || 'other').slice(0, 60));
      counterIncrement(gameContext.lanes, String(gameReceipt.lane || 'other').slice(0, 40));
      if (gameReceipt.status === 'injected') {
        gameContext.injected += 1;
        gameContext.totalChars += finite(gameReceipt.totalChars) || 0;
        gameContext.evidence += finite(gameReceipt.injectedEvidence) || 0;
        gameContext.memoryCandidates += finite(gameReceipt.injectedMemoryCandidates) || 0;
        gameContext.excludedEvidence += finite(gameReceipt.excludedEvidence) || 0;
        gameContext.excludedMemoryCandidates += finite(gameReceipt.excludedMemoryCandidates) || 0;
        if (typeof gameReceipt.packetId === 'string') gameContext.packetIds.add(gameReceipt.packetId);
      } else {
        gameContext.degraded += 1;
        counterIncrement(gameContext.reasons, String(gameReceipt.reason || 'other').slice(0, 80));
      }
      continue;
    }
    const receipt = receiptFromRecord(record);
    if (!receipt) {
      ignoredRecordCount += 1;
      continue;
    }
    const telemetry = receipt.telemetry;
    const issues = telemetryIssues(telemetry);
    if (issues.length) {
      invalidTelemetryEventCount += 1;
      for (const issue of issues) counterIncrement(invalidIssues, issue);
      continue;
    }
    eventCount += 1;
    for (const key of Object.keys(totals)) totals[key] += finite(telemetry[key]) || 0;
    if (telemetry.activation?.providerChanged === true) activations.providerChanged += 1;
    if (telemetry.activation?.cacheExpired === true) activations.cacheExpired += 1;
    if (receipt.bufferId) activations.buffered += 1;
    if (receipt.fallback === true) activations.fallback += 1;
    for (const reason of Array.isArray(receipt.reasons) ? receipt.reasons : []) {
      counterIncrement(reasons, knownBucket(reason, KNOWN_REASONS));
    }
    counterIncrement(strategies, knownBucket(telemetry.promptEnvelope?.strategy, KNOWN_STRATEGIES));
    counterIncrement(memoryWrites, knownBucket(receipt.memoryWrite?.status, KNOWN_MEMORY_STATUSES));
    counterIncrement(reflections, knownBucket(receipt.reflection?.status, KNOWN_REFLECTION_STATUSES));
    const scope = knownBucket(telemetry.usageScope, KNOWN_USAGE_SCOPES);
    if (!scopeUsage.has(scope)) scopeUsage.set(scope, blankUsage());
    addUsage(scopeUsage.get(scope), telemetry.usage);
    const timestamp = String(receipt.createdAt || '');
    if (/^\d{4}-\d{2}-\d{2}T/.test(timestamp) && Number.isFinite(Date.parse(timestamp))) observedAt.push(timestamp);
  }

  const usageByScope = [...scopeUsage.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([scope, usage]) => finalizeUsage(scope, usage));
  const observedEventCount = eventCount + gameContext.eventCount;
  const status = invalidTelemetryEventCount > 0 || gameContext.degraded > 0
    ? 'degraded'
    : observedEventCount > 0 ? 'pass' : 'empty';
  return Object.freeze({
    schemaVersion: 1,
    command: 'context telemetry',
    status,
    source: Object.freeze({
      format: parsed.format,
      inputDigest: parsed.inputDigest,
      recordCount: parsed.records.length,
      telemetryEventCount: eventCount,
      gameContextEventCount: gameContext.eventCount,
      invalidTelemetryEventCount,
      ignoredRecordCount,
    }),
    timeline: Object.freeze({
      firstObservedAt: observedAt.length ? [...observedAt].sort()[0] : null,
      lastObservedAt: observedAt.length ? [...observedAt].sort().at(-1) : null,
    }),
    compression: Object.freeze({
      ...totals,
      weightedCompressionRatio: totals.summaryCharacterCount > 0
        ? totals.sourceCharacterCount / totals.summaryCharacterCount
        : null,
      reclaimedRate: totals.sourceCharacterCount > 0
        ? totals.reclaimedCharacters / totals.sourceCharacterCount
        : null,
    }),
    activations: Object.freeze({ ...activations, reasons: Object.freeze(reasons) }),
    promptStrategies: Object.freeze(strategies),
    memoryWrites: Object.freeze(memoryWrites),
    reflections: Object.freeze(reflections),
    gameContext: Object.freeze({
      eventCount: gameContext.eventCount,
      injected: gameContext.injected,
      degraded: gameContext.degraded,
      uniquePacketCount: gameContext.packetIds.size,
      totalChars: gameContext.totalChars,
      injectedEvidence: gameContext.evidence,
      injectedMemoryCandidates: gameContext.memoryCandidates,
      excludedEvidence: gameContext.excludedEvidence,
      excludedMemoryCandidates: gameContext.excludedMemoryCandidates,
      hosts: Object.freeze(gameContext.hosts),
      events: Object.freeze(gameContext.events),
      lanes: Object.freeze(gameContext.lanes),
      reasons: Object.freeze(gameContext.reasons),
    }),
    usageByScope: Object.freeze(usageByScope),
    invalidIssues: Object.freeze(invalidIssues),
    limitations: Object.freeze([
      'telemetry describes compression and cache economics; it does not prove task quality or memory correctness',
      'usage scopes remain separate and no cross-scope cache-hit ratio is reported',
      'source messages, summaries, model identifiers, paths, and source digests are not emitted',
      'game context receipts contain stable packet identities and counters only; packet text and task prompts are not emitted',
    ]),
  });
}
