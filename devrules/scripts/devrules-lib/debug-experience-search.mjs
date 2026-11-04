import { redactRetrospectiveText } from './retrospective-privacy.mjs';

function queryText(value, label, { max = 1200 } = {}) {
  const normalized = String(value ?? '').replaceAll('\0', '').trim();
  if (normalized.length > max) throw new Error(`${label} must be at most ${max} characters`);
  return normalized;
}

function queryStringArray(value, label, { maxItems = 40, maxChars = 600 } = {}) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  if (value.length > maxItems) throw new Error(`${label} must contain at most ${maxItems} items`);
  return [...new Set(value.map((item, index) => {
    const normalized = queryText(item, `${label}[${index}]`, { max: maxChars });
    if (!normalized) throw new Error(`${label}[${index}] is required`);
    return normalized;
  }))];
}

function tokens(value) {
  return [...new Set(String(value || '').toLocaleLowerCase().split(/[^\p{L}\p{N}_.-]+/u).filter((item) => item.length >= 2))];
}

export function debugCaseSummary(item) {
  return {
    id: item.id,
    problemFingerprint: item.problemFingerprint,
    title: item.title,
    signature: item.signature,
    boundary: item.boundary,
    symptom: item.symptom,
    status: item.status,
    causalStatus: item.causalStatus,
    platform: item.environment.platform,
    stack: item.environment.stack,
    tags: item.environment.tags,
    betterFirstCheck: item.betterFirstCheck,
    updatedAt: item.updatedAt,
  };
}

export function buildDebugIndex(cases, generatedAt = new Date().toISOString()) {
  return {
    schemaVersion: 1,
    generatedAt,
    caseCount: cases.length,
    cases: [...cases].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).map(debugCaseSummary),
  };
}

export function searchDebugCases(cases, query = {}) {
  const normalizedText = queryText(query.text, 'search text', { max: 800 }).toLocaleLowerCase();
  const queryTokens = tokens(normalizedText);
  const queryStack = queryStringArray(query.stack, 'search stack', { maxItems: 20, maxChars: 80 }).map((item) => item.toLocaleLowerCase());
  const queryTags = queryStringArray(query.tags, 'search tags', { maxItems: 30, maxChars: 80 }).map((item) => item.toLocaleLowerCase());
  const fingerprint = queryText(query.problemFingerprint, 'search problemFingerprint', { max: 80 });
  const platform = queryText(query.platform, 'search platform', { max: 80 }).toLocaleLowerCase();
  return cases.map((item) => {
    let score = 0;
    const reasons = [];
    if (fingerprint && item.problemFingerprint === fingerprint) { score += 1000; reasons.push('exact-problem-fingerprint'); }
    if (platform && item.environment.platform.toLocaleLowerCase() === platform) { score += 120; reasons.push('same-platform'); }
    const itemStack = item.environment.stack.map((value) => value.toLocaleLowerCase());
    const stackMatches = queryStack.filter((value) => itemStack.includes(value));
    if (stackMatches.length) { score += 80 * stackMatches.length; reasons.push(`stack:${stackMatches.join(',')}`); }
    const itemTags = item.environment.tags.map((value) => value.toLocaleLowerCase());
    const tagMatches = queryTags.filter((value) => itemTags.includes(value));
    if (tagMatches.length) { score += 40 * tagMatches.length; reasons.push(`tags:${tagMatches.join(',')}`); }
    const searchable = `${item.title}\n${item.signature}\n${item.symptom}\n${item.rootCause}\n${item.betterFirstCheck}`.toLocaleLowerCase();
    const textMatches = queryTokens.filter((value) => searchable.includes(value));
    if (textMatches.length) { score += 15 * textMatches.length; reasons.push(`text:${textMatches.join(',')}`); }
    if (item.causalStatus === 'confirmed') score += 20;
    if (item.status === 'resolved') score += 10;
    return { score, reasons, case: debugCaseSummary(item) };
  }).filter((item) => item.score > 0 || (!fingerprint && !platform && queryStack.length === 0 && queryTags.length === 0 && queryTokens.length === 0))
    .sort((left, right) => right.score - left.score || right.case.updatedAt.localeCompare(left.case.updatedAt));
}

export function distillDebugCases(cases) {
  const groups = new Map();
  for (const item of cases) {
    const group = groups.get(item.problemFingerprint) || [];
    group.push(item);
    groups.set(item.problemFingerprint, group);
  }
  return [...groups.entries()].map(([problemFingerprint, items]) => {
    const newest = [...items].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    const durableLesson = [...items]
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .find((item) => item.abstractions.lesson)?.abstractions.lesson || '';
    const confirmed = items.filter((item) => item.causalStatus === 'confirmed');
    const recurrences = items.filter((item) => item.relations.recurrenceOf.length > 0);
    const abstractions = items.map((item) => item.abstractions);
    return {
      problemFingerprint,
      caseIds: items.map((item) => item.id).sort(),
      caseCount: items.length,
      confirmedCount: confirmed.length,
      recurrenceCount: recurrences.length,
      lessonCandidate: durableLesson || (confirmed.length ? `${newest.symptom} First check: ${newest.betterFirstCheck || 'repeat the smallest failing operation with environment evidence.'}` : ''),
      architectureSignals: [...new Set(abstractions.flatMap((item) => item.architectureSignals))],
      testSignals: [...new Set(abstractions.flatMap((item) => item.testSignals))],
      observabilitySignals: [...new Set(abstractions.flatMap((item) => item.observabilitySignals))],
      automationSignals: [...new Set(abstractions.flatMap((item) => item.automationSignals))],
      evolutionCandidate: newest.abstractions.evolutionCandidate,
      causalStatus: confirmed.length ? 'confirmed' : items.some((item) => item.causalStatus === 'probable') ? 'probable' : 'unresolved',
    };
  }).sort((left, right) => right.recurrenceCount - left.recurrenceCount || right.caseCount - left.caseCount || left.problemFingerprint.localeCompare(right.problemFingerprint));
}

export function publicDebugSearchResult(projectRef, projectLabel, match) {
  const redacted = (value, maxChars) => redactRetrospectiveText(value, { maxChars }).text;
  return {
    projectRef,
    projectLabel: redacted(projectLabel, 80),
    score: match.score,
    reasons: match.reasons,
    case: {
      id: match.case.id,
      problemFingerprint: match.case.problemFingerprint,
      title: redacted(match.case.title, 240),
      signature: redacted(match.case.signature, 240),
      boundary: redacted(match.case.boundary, 120),
      symptom: redacted(match.case.symptom, 320),
      status: match.case.status,
      causalStatus: match.case.causalStatus,
      platform: redacted(match.case.platform, 80),
      stack: match.case.stack.map((item) => redacted(item, 80)),
      tags: match.case.tags.map((item) => redacted(item, 80)),
      betterFirstCheck: redacted(match.case.betterFirstCheck, 320),
      updatedAt: match.case.updatedAt,
    },
  };
}
