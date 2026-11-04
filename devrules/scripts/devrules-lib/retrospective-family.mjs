import { stableRef } from './retrospective-privacy.mjs';
import { USER_GOVERNANCE_SIGNAL_CATEGORIES } from './retrospective-signal-rules.mjs';

function timestampValue(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function mergeSessionPair(current, incoming) {
  if (!current) return incoming;
  const signals = new Map();
  for (const signal of [...(current.signals || []), ...(incoming.signals || [])]) {
    signals.set(signal.signalRef, signal);
  }
  const categoryCounts = {};
  for (const category of new Set([
    ...Object.keys(current.categoryCounts || {}),
    ...Object.keys(incoming.categoryCounts || {}),
  ])) {
    categoryCounts[category] = Math.max(
      Number(current.categoryCounts?.[category] || 0),
      Number(incoming.categoryCounts?.[category] || 0),
    );
  }
  const primary = Number(incoming.recordCount || 0) >= Number(current.recordCount || 0)
    ? incoming
    : current;
  return {
    ...primary,
    firstAt: [current.firstAt, incoming.firstAt].filter(Boolean).sort()[0] || '',
    lastAt: [current.lastAt, incoming.lastAt].filter(Boolean).sort().at(-1) || '',
    recordCount: Math.max(Number(current.recordCount || 0), Number(incoming.recordCount || 0)),
    malformedCount: Math.max(Number(current.malformedCount || 0), Number(incoming.malformedCount || 0)),
    duplicateUnitCount: Number(current.duplicateUnitCount || 0) + 1,
    categoryCounts,
    signals: [...signals.values()].sort((a, b) => timestampValue(a.timestamp) - timestampValue(b.timestamp)),
  };
}

export function deduplicateRetrospectiveSessions(sessions) {
  const byId = new Map();
  for (const session of sessions) {
    const key = `${session.sourceId}:${session.sessionId}`;
    byId.set(key, mergeSessionPair(byId.get(key), session));
  }
  return [...byId.values()];
}

function rootSessionKey(session, byKey) {
  const visited = new Set();
  let current = session;
  while (current?.parentSessionId) {
    const key = `${current.sourceId}:${current.parentSessionId}`;
    if (visited.has(key) || !byKey.has(key)) break;
    visited.add(key);
    current = byKey.get(key);
  }
  return `${current.sourceId}:${current.sessionId}`;
}

export function buildRetrospectiveFamilies(sessions) {
  const byKey = new Map(sessions.map((session) => [`${session.sourceId}:${session.sessionId}`, session]));
  const families = new Map();
  for (const session of sessions) {
    const rootKey = rootSessionKey(session, byKey);
    const family = families.get(rootKey) || {
      familyRef: stableRef('family', rootKey),
      rootKey,
      sourceIds: new Set(),
      sessionCount: 0,
      supportingSessionCount: 0,
      unitRefs: new Set(),
      conversationRefs: new Set(),
      projectRefs: new Set(),
      receiptProjectRefs: new Set(),
      projectLabels: new Set(),
      firstAt: '',
      lastAt: '',
      userEventCount: 0,
      assistantEventCount: 0,
      toolEventCount: 0,
      implementationIntent: false,
      signals: [],
    };
    family.sourceIds.add(session.sourceId);
    family.sessionCount += 1;
    if (session.parentSessionId) family.supportingSessionCount += 1;
    if (session.unitRef) family.unitRefs.add(session.unitRef);
    family.conversationRefs.add(stableRef('conversation', `${session.sourceId}:${session.sessionId}`));
    if (session.projectRef) family.projectRefs.add(session.projectRef);
    if (session.projectRef) family.receiptProjectRefs.add(session.projectRef);
    if (session.pathProjectRef) family.receiptProjectRefs.add(session.pathProjectRef);
    if (session.projectLabel) family.projectLabels.add(session.projectLabel);
    family.firstAt = [family.firstAt, session.firstAt].filter(Boolean).sort()[0] || '';
    family.lastAt = [family.lastAt, session.lastAt].filter(Boolean).sort().at(-1) || '';
    family.userEventCount += Number(session.userEventCount || 0);
    family.assistantEventCount += Number(session.assistantEventCount || 0);
    family.toolEventCount += Number(session.toolEventCount || 0);
    family.implementationIntent = Boolean(family.implementationIntent || session.implementationIntent);
    for (const signal of session.signals || []) {
      if (session.parentSessionId && USER_GOVERNANCE_SIGNAL_CATEGORIES.has(signal.category)) continue;
      family.signals.push({
        ...signal,
        sourceId: session.sourceId,
        devrulesRuntime: signal.devrulesRuntime || session.devrulesRuntime || null,
      });
    }
    families.set(rootKey, family);
  }
  return [...families.values()].map((family) => ({
    ...family,
    sourceIds: [...family.sourceIds].sort(),
    unitRefs: [...family.unitRefs].sort(),
    conversationRefs: [...family.conversationRefs].sort(),
    projectRefs: [...family.projectRefs].sort(),
    receiptProjectRefs: [...family.receiptProjectRefs].sort(),
    projectLabels: [...family.projectLabels].sort(),
    signals: family.signals.sort((a, b) => timestampValue(a.timestamp) - timestampValue(b.timestamp)),
  }));
}
