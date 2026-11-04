import crypto from 'node:crypto';

const ACTIVE = 'confirmed';
const RETIRED = 'retired';

export function normalizeSpeechPhrase(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en-US');
}

function validatePhrase(value, name) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${name} is required`);
  if (text.includes('\n') || text.includes('\r')) throw new Error(`${name} must be one short phrase, not transcript text`);
  if ([...text].length > 200) throw new Error(`${name} must be 200 characters or fewer`);
  return text;
}

function normalizeContext(value) {
  const context = String(value || '').trim();
  if (!context) return '';
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(context)) throw new Error('context must be a short non-path label using letters, numbers, dot, underscore, or hyphen');
  return context.toLocaleLowerCase('en-US');
}

function entryId(deviceId, heardNormalized, canonicalNormalized, context) {
  const digest = crypto.createHash('sha256')
    .update([deviceId, context || 'global', heardNormalized, canonicalNormalized].join('\0'))
    .digest('hex')
    .slice(0, 16);
  return `speech-${digest}`;
}

export function emptySpeechPreferences(deviceId) {
  return {
    schemaVersion: 1,
    kind: 'devrules-speech-corrections',
    deviceId,
    updatedAt: '',
    entries: [],
  };
}

export function validateSpeechPreferences(state, expectedDeviceId = '') {
  const issues = [];
  if (!state || state.schemaVersion !== 1) issues.push('schemaVersion must be 1');
  if (state?.kind !== 'devrules-speech-corrections') issues.push('kind must be devrules-speech-corrections');
  if (!state?.deviceId) issues.push('deviceId is required');
  if (expectedDeviceId && state?.deviceId !== expectedDeviceId) issues.push(`deviceId ${state?.deviceId || '<missing>'} does not match current device ${expectedDeviceId}`);
  if (!Array.isArray(state?.entries)) issues.push('entries must be an array');
  const ids = new Set();
  for (const [index, entry] of (state?.entries || []).entries()) {
    if (!entry?.id || ids.has(entry.id)) issues.push(`entries[${index}].id must be unique`);
    ids.add(entry?.id);
    if (![ACTIVE, RETIRED].includes(entry?.status)) issues.push(`entries[${index}].status must be confirmed or retired`);
    if (!entry?.heard || !entry?.canonical) issues.push(`entries[${index}] requires heard and canonical`);
    if (normalizeSpeechPhrase(entry?.heard) !== entry?.heardNormalized) issues.push(`entries[${index}].heardNormalized is invalid`);
    if (normalizeSpeechPhrase(entry?.canonical) !== entry?.canonicalNormalized) issues.push(`entries[${index}].canonicalNormalized is invalid`);
    if (entry?.context && !/^[a-zA-Z0-9._-]{1,80}$/.test(entry.context)) issues.push(`entries[${index}].context is invalid`);
  }
  return issues;
}

export function confirmSpeechCorrection(state, input = {}) {
  const heard = validatePhrase(input.heard, 'heard');
  const canonical = validatePhrase(input.canonical, 'canonical');
  const heardNormalized = normalizeSpeechPhrase(heard);
  const canonicalNormalized = normalizeSpeechPhrase(canonical);
  if (heardNormalized === canonicalNormalized) throw new Error('heard and canonical must differ');
  const context = normalizeContext(input.context);
  const now = input.now || new Date().toISOString();
  const next = structuredClone(state);
  const id = entryId(next.deviceId, heardNormalized, canonicalNormalized, context);
  const existing = next.entries.find((entry) => entry.id === id);
  if (existing) {
    existing.heard = heard;
    existing.canonical = canonical;
    existing.status = ACTIVE;
    existing.confirmationCount = Number(existing.confirmationCount || 0) + 1;
    existing.lastConfirmedAt = now;
    existing.retiredAt = '';
  } else {
    next.entries.push({
      id,
      heard,
      heardNormalized,
      canonical,
      canonicalNormalized,
      context,
      status: ACTIVE,
      source: 'user-confirmed',
      confirmationCount: 1,
      firstConfirmedAt: now,
      lastConfirmedAt: now,
      retiredAt: '',
    });
  }
  next.updatedAt = now;
  next.entries.sort((a, b) => a.id.localeCompare(b.id));
  return { state: next, entry: next.entries.find((entry) => entry.id === id) };
}

export function retireSpeechCorrection(state, id, now = new Date().toISOString()) {
  const next = structuredClone(state);
  const entry = next.entries.find((item) => item.id === id);
  if (!entry) throw new Error(`speech correction not found: ${id}`);
  entry.status = RETIRED;
  entry.retiredAt = now;
  next.updatedAt = now;
  return { state: next, entry };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/gu, '\\s+');
}

function replacementPattern(heard) {
  const escaped = escapeRegExp(String(heard || '').normalize('NFKC').trim());
  const wordLike = /^[a-zA-Z0-9_ ]+$/.test(heard);
  return {
    hasPrefix: wordLike,
    pattern: wordLike
      ? new RegExp(`(^|[^\\p{L}\\p{N}_])(${escaped})(?=$|[^\\p{L}\\p{N}_])`, 'giu')
      : new RegExp(`(${escaped})`, 'giu'),
  };
}

function candidateGroups(state, context) {
  const requestedContext = normalizeContext(context);
  const byHeard = new Map();
  for (const entry of state.entries.filter((item) => item.status === ACTIVE)) {
    if (entry.context && entry.context !== requestedContext) continue;
    if (!byHeard.has(entry.heardNormalized)) byHeard.set(entry.heardNormalized, []);
    byHeard.get(entry.heardNormalized).push(entry);
  }
  const groups = [];
  for (const entries of byHeard.values()) {
    const contextual = requestedContext ? entries.filter((entry) => entry.context === requestedContext) : [];
    const selected = contextual.length ? contextual : entries.filter((entry) => !entry.context);
    if (!selected.length) continue;
    groups.push(selected);
  }
  return groups.sort((a, b) => [...b[0].heard].length - [...a[0].heard].length);
}

function replacementSpans(originalText, groups) {
  const selected = [];
  for (const entries of groups) {
    const { pattern, hasPrefix } = replacementPattern(entries[0].heard);
    for (const match of originalText.matchAll(pattern)) {
      const prefix = hasPrefix ? String(match[1] || '') : '';
      const heardText = String(hasPrefix ? match[2] : match[1]);
      const start = Number(match.index) + prefix.length;
      const end = start + heardText.length;
      const overlaps = selected.some((span) => start < span.end && end > span.start);
      if (!overlaps) selected.push({ start, end, entries });
    }
  }
  return selected.sort((a, b) => a.start - b.start || a.end - b.end);
}

export function resolveSpeechText(state, text, options = {}) {
  const originalText = String(text || '');
  const issues = validateSpeechPreferences(state, options.deviceId || '');
  if (issues.length) return { status: 'invalid', originalText, interpretedText: originalText, changed: false, requiresConfirmation: false, matches: [], ambiguities: [], issues };
  const spans = replacementSpans(originalText, candidateGroups(state, options.context));
  const ambiguities = [];
  const resolutions = [];
  for (const span of spans) {
    const { entries } = span;
    const canonicals = new Map(entries.map((entry) => [entry.canonicalNormalized, entry.canonical]));
    if (canonicals.size !== 1) {
      ambiguities.push({
        heard: entries[0].heard,
        context: entries[0].context || '',
        candidates: [...new Set(entries.map((entry) => entry.canonical))].sort(),
        entryIds: entries.map((entry) => entry.id).sort(),
      });
      continue;
    }
    resolutions.push({ ...span, canonical: [...canonicals.values()][0] });
  }
  if (ambiguities.length) {
    const uniqueAmbiguities = [...new Map(ambiguities.map((item) => [item.entryIds.join('\0'), item])).values()];
    return {
      status: 'ambiguous',
      originalText,
      interpretedText: originalText,
      changed: false,
      requiresConfirmation: true,
      matches: [],
      ambiguities: uniqueAmbiguities,
      issues: [],
    };
  }
  let interpretedText = originalText;
  for (const resolution of [...resolutions].sort((a, b) => b.start - a.start)) {
    interpretedText = `${interpretedText.slice(0, resolution.start)}${resolution.canonical}${interpretedText.slice(resolution.end)}`;
  }
  const matchGroups = new Map();
  for (const resolution of resolutions) {
    const entryIds = resolution.entries.map((entry) => entry.id).sort();
    const key = entryIds.join('\0');
    const current = matchGroups.get(key);
    if (current) current.replacements += 1;
    else matchGroups.set(key, {
      heard: resolution.entries[0].heard,
      canonical: resolution.canonical,
      context: resolution.entries[0].context || '',
      replacements: 1,
      entryIds,
    });
  }
  const matches = [...matchGroups.values()];
  return {
    status: matches.length ? 'resolved' : 'unchanged',
    originalText,
    interpretedText,
    changed: interpretedText !== originalText,
    requiresConfirmation: false,
    matches,
    ambiguities: [],
    issues: [],
  };
}
