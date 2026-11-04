import { sha256 } from '../retrospective-privacy.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const CONTEXT_CACHE_DEFAULTS = Object.freeze({
  genericTtlMs: 5 * MINUTE,
  cacheActivationCharacterCount: 8_000,
  cacheActivationTurnCount: 6,
  providerTtls: Object.freeze({}),
});

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function normalized(value) {
  return String(value || '').trim().toLowerCase();
}

export function normalizeContextModel(value = {}) {
  const provider = normalized(value.provider || value.providerId);
  const modelId = String(value.modelId || value.id || value.model || '').trim();
  const promptCacheRetention = String(value.promptCacheRetention || value.cacheRetention || '').trim();
  const cacheTtlMs = finite(value.cacheTtlMs);
  return Object.freeze({
    provider,
    modelId,
    key: provider || modelId ? `${provider || 'unknown'}/${modelId || 'unknown'}` : '',
    promptCacheRetention,
    cacheTtlMs,
  });
}

export function resolvePromptCacheTtl(model = {}, options = {}) {
  const explicit = finite(options.cacheTtlMs ?? model.cacheTtlMs);
  if (explicit !== null) return Object.freeze({ ttlMs: explicit, source: 'explicit' });
  const retention = normalized(model.promptCacheRetention || model.cacheRetention);
  if (retention === '24h') return Object.freeze({ ttlMs: DAY, source: 'provider-retention' });
  if (retention === 'in_memory') return Object.freeze({ ttlMs: 5 * MINUTE, source: 'provider-retention' });
  const provider = normalized(model.provider || model.providerId);
  const providerTtls = { ...CONTEXT_CACHE_DEFAULTS.providerTtls, ...(options.providerTtls || {}) };
  const match = Object.entries(providerTtls).find(([key]) => provider.includes(key));
  return Object.freeze({
    ttlMs: finite(match?.[1]) ?? finite(options.genericTtlMs) ?? CONTEXT_CACHE_DEFAULTS.genericTtlMs,
    source: match ? 'provider-profile' : 'generic-profile',
  });
}

export function contextCacheSignals({
  currentModel = {},
  previousModel = {},
  lastActivityAt,
  now = Date.now(),
  sourceCharacterCount = 0,
  sourceTurnCount = 0,
} = {}, options = {}) {
  const current = normalizeContextModel(currentModel);
  const previous = normalizeContextModel(previousModel);
  const ttl = resolvePromptCacheTtl(currentModel, options);
  const activity = finite(lastActivityAt);
  const currentTime = finite(now) ?? Date.now();
  const idleMs = activity === null ? null : Math.max(0, currentTime - activity);
  const providerChanged = Boolean(current.key && previous.key && current.key !== previous.key);
  const cacheExpired = idleMs !== null && (ttl.ttlMs === 0 || idleMs >= ttl.ttlMs);
  const minimumChars = finite(options.cacheActivationCharacterCount)
    ?? CONTEXT_CACHE_DEFAULTS.cacheActivationCharacterCount;
  const minimumTurns = finite(options.cacheActivationTurnCount)
    ?? CONTEXT_CACHE_DEFAULTS.cacheActivationTurnCount;
  const economicallyMaterial = Number(sourceCharacterCount || 0) >= minimumChars
    || Number(sourceTurnCount || 0) >= minimumTurns;
  return Object.freeze({
    currentModel: current,
    previousModel: previous,
    ttlMs: ttl.ttlMs,
    ttlSource: ttl.source,
    lastActivityAt: activity,
    observedAt: currentTime,
    idleMs,
    providerChanged,
    cacheExpired,
    economicallyMaterial,
    activationRecommended: economicallyMaterial && (providerChanged || cacheExpired),
  });
}

function usageNumber(usage, keys) {
  for (const key of keys) {
    const value = finite(usage?.[key]);
    if (value !== null) return value;
  }
  return 0;
}

function hasAnyKey(value, keys) {
  return Boolean(value) && typeof value === 'object' && keys.some((key) => Object.hasOwn(value, key));
}

export function normalizeCacheUsage(usage = {}) {
  const inputTokens = usageNumber(usage, ['inputTokens', 'input', 'promptTokens', 'prompt_tokens']);
  const outputTokens = usageNumber(usage, ['outputTokens', 'output', 'completionTokens', 'completion_tokens']);
  const cacheReadTokens = usageNumber(usage, [
    'cacheReadTokens', 'cacheRead', 'cachedInputTokens', 'cached_input_tokens', 'promptCacheHitTokens',
  ]);
  const cacheWriteTokens = usageNumber(usage, ['cacheWriteTokens', 'cacheWrite', 'promptCacheWriteTokens']);
  const cacheUsageReported = typeof usage?.cacheUsageReported === 'boolean'
    ? usage.cacheUsageReported
    : hasAnyKey(usage, [
      'cacheReadTokens', 'cacheRead', 'cachedInputTokens', 'cached_input_tokens', 'promptCacheHitTokens',
      'cacheWriteTokens', 'cacheWrite', 'promptCacheWriteTokens',
    ]);
  const eligibleInputTokens = inputTokens + cacheReadTokens + cacheWriteTokens;
  const costReported = typeof usage?.costReported === 'boolean'
    ? usage.costReported
    : hasAnyKey(usage?.cost, ['input', 'output', 'cacheRead', 'cacheWrite', 'total']);
  const cost = costReported ? Object.freeze({
    input: finite(usage.cost?.input) ?? 0,
    output: finite(usage.cost?.output) ?? 0,
    cacheRead: finite(usage.cost?.cacheRead) ?? 0,
    cacheWrite: finite(usage.cost?.cacheWrite) ?? 0,
    total: finite(usage.cost?.total) ?? 0,
  }) : null;
  return Object.freeze({
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    eligibleInputTokens,
    cacheUsageReported,
    cacheHitRatio: cacheUsageReported && eligibleInputTokens > 0 ? cacheReadTokens / eligibleInputTokens : null,
    costReported,
    cost,
  });
}

export function buildContextCacheTelemetry({
  sourceCharacterCount = 0,
  summaryCharacterCount = 0,
  sourceMessageCount = 0,
  sourceTurnCount = 0,
  activation = {},
  modelUsage = {},
  usageScope = 'checkpoint-generation',
  promptEnvelope = {},
} = {}) {
  const sourceChars = Math.max(0, Number(sourceCharacterCount || 0));
  const summaryChars = Math.max(0, Number(summaryCharacterCount || 0));
  const usage = normalizeCacheUsage(modelUsage);
  return Object.freeze({
    schemaVersion: 1,
    kind: 'devrules-context-cache-telemetry',
    activation: Object.freeze({
      providerChanged: activation.providerChanged === true,
      cacheExpired: activation.cacheExpired === true,
      ttlMs: finite(activation.ttlMs),
      ttlSource: String(activation.ttlSource || ''),
      idleMs: finite(activation.idleMs),
      currentModel: String(activation.currentModel?.key || ''),
      previousModel: String(activation.previousModel?.key || ''),
    }),
    sourceMessageCount: Math.max(0, Number(sourceMessageCount || 0)),
    sourceTurnCount: Math.max(0, Number(sourceTurnCount || 0)),
    sourceCharacterCount: sourceChars,
    summaryCharacterCount: summaryChars,
    reclaimedCharacters: Math.max(0, sourceChars - summaryChars),
    compressionRatio: summaryChars > 0 ? sourceChars / summaryChars : null,
    usage,
    usageScope: String(usageScope || 'checkpoint-generation').slice(0, 80),
    promptEnvelope: Object.freeze({
      strategy: String(promptEnvelope.strategy || ''),
      stablePrefixDigest: String(promptEnvelope.stablePrefixDigest || ''),
      observationDigest: String(promptEnvelope.observationDigest || ''),
      stablePrefixChars: Math.max(0, Number(promptEnvelope.stablePrefixChars || 0)),
      observationChars: Math.max(0, Number(promptEnvelope.observationChars || 0)),
      epochIds: Object.freeze(Array.isArray(promptEnvelope.epochIds) ? promptEnvelope.epochIds.map(String).slice(0, 4) : []),
    }),
  });
}

export function promptPrefixComparison(previous = '', current = '') {
  const left = String(previous || '');
  const right = String(current || '');
  const limit = Math.min(left.length, right.length);
  let prefixChars = 0;
  while (prefixChars < limit && left.charCodeAt(prefixChars) === right.charCodeAt(prefixChars)) prefixChars += 1;
  return Object.freeze({
    previousDigest: `sha256:${sha256(left)}`,
    currentDigest: `sha256:${sha256(right)}`,
    previousChars: left.length,
    currentChars: right.length,
    reusablePrefixChars: prefixChars,
    previousReuseRatio: left.length > 0 ? prefixChars / left.length : 1,
    currentReuseRatio: right.length > 0 ? prefixChars / right.length : 1,
    appendCompatible: prefixChars === left.length,
  });
}
