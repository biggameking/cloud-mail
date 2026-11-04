import { sha256 } from '../retrospective-privacy.mjs';
import { CONTEXT_DEFAULTS } from './contract.mjs';
import { contextCacheSignals } from './cache-policy.mjs';

export const CONTEXT_AUTOMATION_DEFAULTS = Object.freeze({
  enabled: true,
  usageSignalPercent: 55,
  criticalUsagePercent: 72,
  continuityTurnCount: 6,
  continuityCharacterCount: 16_000,
  targetReclaimRatio: 0.35,
  maxSourceMessages: 24,
  maxSourceCharacters: 40_000,
  emergencySourceCharacters: 160_000,
});

function number(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function rangeDetails(status, items) {
  const byRef = new Map((Array.isArray(items) ? items : []).map((item, index) => [item.ref, { item, index }]));
  return (Array.isArray(status?.compressibleRanges) ? status.compressibleRanges : []).flatMap((range) => {
    const start = byRef.get(range.startRef)?.index;
    const end = byRef.get(range.endRef)?.index;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) return [];
    const source = items.slice(start, end + 1);
    return [{
      ...range,
      start,
      end,
      items: source,
      characters: source.reduce((sum, item) => sum + String(item.text || '').length, 0),
    }];
  });
}

function selectOldestRanges(ranges, estimatedChars, options, { escalate = false } = {}) {
  const target = Math.max(
    options.continuityCharacterCount,
    Math.trunc(Math.max(0, estimatedChars) * options.targetReclaimRatio),
  );
  const selected = [];
  let messages = 0;
  let characters = 0;
  let escalatedOversizedTurn = false;
  for (const [index, range] of ranges.entries()) {
    const nextMessages = messages + range.items.length;
    const nextCharacters = characters + range.characters;
    if (
      nextMessages > options.maxSourceMessages
      || nextCharacters > options.maxSourceCharacters
    ) {
      // Under context pressure, a single oversized oldest turn must not defer
      // compression until the critical threshold: goal-continuation turns can
      // carry huge tool results. Admit only the oldest complete turn; the
      // summarizer clips its prompt to the emergency source budget and the
      // complete-turn invariant remains intact.
      if (
        escalate
        && index === 0
        && selected.length === 0
      ) {
        escalatedOversizedTurn = true;
        selected.push(range);
        messages = nextMessages;
        characters = nextCharacters;
        continue;
      }
      return {
        selected,
        messages,
        characters,
        escalatedOversizedTurn,
        deferredReason: selected.length ? null : 'oldest-complete-turn-exceeds-automatic-bound',
      };
    }
    selected.push(range);
    messages = nextMessages;
    characters = nextCharacters;
    if (characters >= target) break;
  }
  return { selected, messages, characters, escalatedOversizedTurn, deferredReason: null };
}

export function planAutomaticCompression(status, items = [], usage = {}, overrides = {}, cacheContext = {}) {
  const options = {
    ...CONTEXT_AUTOMATION_DEFAULTS,
    ...overrides,
    enabled: overrides.enabled !== false,
    usageSignalPercent: number(overrides.usageSignalPercent, CONTEXT_AUTOMATION_DEFAULTS.usageSignalPercent),
    criticalUsagePercent: number(overrides.criticalUsagePercent, CONTEXT_AUTOMATION_DEFAULTS.criticalUsagePercent),
    continuityTurnCount: number(overrides.continuityTurnCount, CONTEXT_AUTOMATION_DEFAULTS.continuityTurnCount),
    continuityCharacterCount: number(overrides.continuityCharacterCount, CONTEXT_AUTOMATION_DEFAULTS.continuityCharacterCount),
    targetReclaimRatio: number(overrides.targetReclaimRatio, CONTEXT_AUTOMATION_DEFAULTS.targetReclaimRatio),
    maxSourceMessages: number(overrides.maxSourceMessages, CONTEXT_AUTOMATION_DEFAULTS.maxSourceMessages),
    maxSourceCharacters: number(overrides.maxSourceCharacters, CONTEXT_AUTOMATION_DEFAULTS.maxSourceCharacters),
    emergencySourceCharacters: number(overrides.emergencySourceCharacters, CONTEXT_AUTOMATION_DEFAULTS.emergencySourceCharacters),
  };
  const ranges = rangeDetails(status, items);
  const percent = Number.isFinite(Number(usage?.percent)) ? Number(usage.percent) : null;
  const estimatedChars = number(status?.estimatedChars, 0);
  const sessionMessageCount = number(status?.sessionMessageCount, 0);
  const availableCharacters = ranges.reduce((sum, range) => sum + range.characters, 0);
  const cache = contextCacheSignals({
    ...cacheContext,
    sourceCharacterCount: availableCharacters,
    sourceTurnCount: ranges.length,
  }, overrides.cache || {});
  const signals = {
    criticalPressure: percent !== null && percent >= options.criticalUsagePercent,
    usagePressure: percent !== null && percent >= options.usageSignalPercent,
    characterPressure: estimatedChars >= number(status?.thresholds?.nudgeCharacterCount, CONTEXT_DEFAULTS.nudgeCharacterCount),
    messagePressure: sessionMessageCount >= number(status?.thresholds?.nudgeMessageCount, CONTEXT_DEFAULTS.nudgeMessageCount),
    continuityPressure: ranges.length >= options.continuityTurnCount
      && ranges.reduce((sum, range) => sum + range.characters, 0) >= options.continuityCharacterCount,
    providerChangePressure: cache.economicallyMaterial && cache.providerChanged,
    cacheExpiryPressure: cache.economicallyMaterial && cache.cacheExpired,
  };
  const reasons = Object.entries(signals).filter(([, active]) => active).map(([name]) => name);
  const triggered = options.enabled
    && ranges.length > 0
    && (signals.criticalPressure || signals.characterPressure || signals.messagePressure
      || (signals.usagePressure && ranges.length >= 2) || signals.continuityPressure);
  const cacheTriggered = signals.providerChangePressure || signals.cacheExpiryPressure;
  const effectiveTriggered = triggered || (options.enabled && ranges.length > 0 && cacheTriggered);
  const escalatedPressure = signals.criticalPressure
    || signals.usagePressure
    || signals.characterPressure
    || signals.messagePressure
    || signals.continuityPressure;
  const selected = effectiveTriggered
    ? selectOldestRanges(ranges, estimatedChars, options, { escalate: escalatedPressure })
    : { selected: [], messages: 0, characters: 0, deferredReason: null };
  const first = selected.selected[0];
  const last = selected.selected.at(-1);
  const semantic = {
    triggered: effectiveTriggered && Boolean(first && last),
    reasons,
    startRef: first?.startRef || null,
    endRef: last?.endRef || null,
    turnCount: selected.selected.length,
    sourceMessageCount: selected.messages,
    sourceCharacterCount: selected.characters,
    usagePercent: percent,
    signals,
    cache,
    escalatedOversizedTurn: Boolean(selected.escalatedOversizedTurn),
    deferredReason: selected.deferredReason,
  };
  return Object.freeze({
    schemaVersion: 1,
    operation: 'automatic-compression-plan',
    planId: `ctx-auto-${sha256(JSON.stringify(semantic)).slice(0, 24)}`,
    ...semantic,
  });
}
