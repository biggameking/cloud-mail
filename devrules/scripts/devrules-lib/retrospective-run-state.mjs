import { createRetrospectiveEventAccumulator } from './retrospective-analysis.mjs';
import { observeRetrospectiveConversation } from './retrospective-ledger.mjs';
import { stableRef } from './retrospective-privacy.mjs';
import { stampRetrospectiveRuntime } from './retrospective-runtime.mjs';
import { retrospectiveSemanticPendingCount } from './retrospective-semantic-counts.mjs';
import {
  fingerprintRetrospectiveUnit,
  parseRetrospectiveUnit,
} from './retrospective-sources.mjs';

export const RETROSPECTIVE_PIPELINE_SCHEMA = 16;

function emptyCounts() {
  return {
    discovered: 0,
    analyzed: 0,
    incremental: 0,
    unchanged: 0,
    duplicate: 0,
    excludedByPolicy: 0,
    inaccessible: 0,
    unsupported: 0,
    malformed: 0,
    malformedRecords: 0,
    parsedBytes: 0,
  };
}

export function retrospectiveSourceCoverage(source) {
  const counts = emptyCounts();
  counts.discovered = source.discoveredUnitCount;
  if (source.status === 'inaccessible') counts.inaccessible = Math.max(1, source.inaccessibleRootCount);
  if (source.status === 'unsupported-schema') counts.unsupported = Math.max(1, source.discoveredUnitCount);
  if (source.status === 'excluded-by-policy') counts.excludedByPolicy = source.discoveredUnitCount;
  return {
    id: source.id,
    adapter: source.adapter,
    status: source.status,
    reason: source.status === 'unsupported-schema'
      ? source.reason || 'source exists but its private database schema is not a supported read-only adapter'
      : source.status === 'inaccessible'
        ? 'source exists but the current process cannot read it'
        : source.status === 'excluded-by-policy'
          ? source.reason || 'source is a derived index or cache rather than an authoritative conversation store'
        : source.status === 'missing'
          ? 'source is not installed or has no declared conversation store'
          : '',
    counts,
    units: [],
  };
}

export function duplicateRetrospectiveUnitRefs(sessions) {
  const groups = new Map();
  for (const session of sessions) {
    const key = `${session.sourceId}:${session.sessionId}`;
    const group = groups.get(key) || [];
    group.push(session);
    groups.set(key, group);
  }
  const duplicateRefs = new Set();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((left, right) => (
      Number(right.recordCount || 0) - Number(left.recordCount || 0)
      || String(right.lastAt || '').localeCompare(String(left.lastAt || ''))
      || String(left.unitRef).localeCompare(String(right.unitRef))
    ));
    for (const duplicate of group.slice(1)) duplicateRefs.add(duplicate.unitRef);
  }
  return duplicateRefs;
}

export function reconcileRetrospectiveWorkReceiptEvidence(sessions, receipts) {
  const completed = (receipts || []).filter((receipt) => (
    receipt?.repoRef
    && receipt?.completedAt
    && receipt.verification?.some((item) => item.status === 'pass')
  ));
  return sessions.map((session) => {
    const sessionAt = Date.parse(String(session.lastAt || ''));
    const matched = completed.some((receipt) => {
      const receiptAt = Date.parse(String(receipt.completedAt || ''));
      return [session.projectRef, session.pathProjectRef].filter(Boolean).includes(receipt.repoRef)
        && Number.isFinite(sessionAt)
        && Number.isFinite(receiptAt)
        && Math.abs(receiptAt - sessionAt) <= 36 * 60 * 60 * 1000;
    });
    if (!matched) return session;
    const signals = (session.signals || []).filter((signal) => signal.category !== 'verification-gap');
    const categoryCounts = { ...(session.categoryCounts || {}) };
    delete categoryCounts['verification-gap'];
    return { ...session, signals, categoryCounts, workReceiptEvidence: true };
  });
}

export function computeRetrospectiveOutcomeMetrics({
  receipts,
  receiptMalformedCount,
  candidates,
  executionChains,
  periodStart,
  periodEnd,
}) {
  const startAt = Date.parse(String(periodStart || ''));
  const endAt = Date.parse(String(periodEnd || ''));
  const inPeriod = (Array.isArray(receipts) ? receipts : []).filter((receipt) => {
    const completedAt = Date.parse(String(receipt?.completedAt || ''));
    return Number.isFinite(completedAt)
      && (!Number.isFinite(startAt) || completedAt >= startAt)
      && (!Number.isFinite(endAt) || completedAt <= endAt);
  });
  const metrics = {
    schemaVersion: 1,
    availableReceipts: Array.isArray(receipts) ? receipts.length : 0,
    malformedReceipts: Math.max(0, Number(receiptMalformedCount || 0)),
    receiptsConsidered: inPeriod.length,
    firstPassReceipts: 0,
    reworkReceipts: 0,
    blockedReceipts: 0,
    failedReceipts: 0,
    decidedCandidates: 0,
    recurrenceObservedCandidates: 0,
    noRecurrenceCandidates: 0,
    awaitingEffectivenessCandidates: 0,
    skippedCandidates: 0,
    verificationCandidates: 0,
    optimizationCandidates: 0,
    reviewCandidates: 0,
    escalationDecisionCandidates: 0,
    executionChainCount: Array.isArray(executionChains) ? executionChains.length : 0,
    completeExecutionChainCount: (executionChains || []).filter((chain) => chain.coverage === 'complete').length,
    receiptBackedExecutionChainCount: (executionChains || []).filter(
      (chain) => chain.stages?.checkpoint?.status === 'receipt-observed',
    ).length,
  };
  for (const receipt of inPeriod) {
    const statuses = (Array.isArray(receipt?.verification) ? receipt.verification : [])
      .map((item) => String(item?.status || ''));
    const passed = statuses.includes('pass');
    const failed = statuses.includes('fail');
    const blocked = statuses.includes('blocked');
    if (passed && !failed && !blocked) metrics.firstPassReceipts += 1;
    else if (passed && (failed || blocked)) metrics.reworkReceipts += 1;
    else if (blocked) metrics.blockedReceipts += 1;
    else if (failed) metrics.failedReceipts += 1;
  }
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const action = candidate?.absorption?.action;
    if (action === 'skip') metrics.skippedCandidates += 1;
    if (action === 'verify') metrics.verificationCandidates += 1;
    if (action === 'optimize') metrics.optimizationCandidates += 1;
    if (action === 'review') metrics.reviewCandidates += 1;
    if (action === 'decide') metrics.escalationDecisionCandidates += 1;
    const assessment = candidate?.effectiveness?.assessment;
    if (!assessment || assessment === 'not-decided') continue;
    metrics.decidedCandidates += 1;
    if (assessment === 'recurrence-observed') metrics.recurrenceObservedCandidates += 1;
    if (assessment === 'no-recurrence-observed') metrics.noRecurrenceCandidates += 1;
    if (assessment?.startsWith('awaiting-')) metrics.awaitingEffectivenessCandidates += 1;
  }
  return metrics;
}

export function retrospectiveRunMetadata({
  registrySummary,
  reviewEnabled,
  reviewResult,
  reflectionProgress,
  outcomeMetrics,
  deviceHealthReceipt,
}) {
  const reflectionCounts = reflectionProgress?.counts || {};
  const semanticPendingCount = retrospectiveSemanticPendingCount(reflectionCounts);
  return {
    registry: registrySummary,
    review: {
      enabled: reviewEnabled,
      completedPassCount: reviewResult.passes.length,
      deferredPassCount: reviewResult.deferred.length,
      automatedPassesAreSemanticReflection: false,
    },
    semanticReflection: {
      executionOwner: 'model-capable-agent',
      deterministicRunCanComplete: false,
      counts: reflectionCounts,
      completeCount: Number(reflectionCounts.complete || 0),
      pendingCount: semanticPendingCount,
      unavailableCount: Number(reflectionCounts['source-absent'] || 0),
    },
    workReceipts: {
      consideredCount: outcomeMetrics.receiptsConsidered,
      availableCount: outcomeMetrics.availableReceipts,
      malformedCount: outcomeMetrics.malformedReceipts,
    },
    deviceHealth: {
      deviceId: deviceHealthReceipt.deviceId,
      deviceBinding: deviceHealthReceipt.deviceBinding,
      projectMapping: deviceHealthReceipt.projectMapping,
    },
  };
}

export function retrospectiveStateForSources(previousState, sources, observedAt = '') {
  const nextSessions = { ...(previousState.sessions || {}) };
  const nextUnits = { ...(previousState.units || {}) };
  const nextConversationLedger = { ...(previousState.conversationLedger || {}) };
  for (const source of sources.filter((item) => item.status === 'ready')) {
    const currentRefs = new Set(source.units.map((unit) => unit.unitRef));
    for (const [unitRef, unitState] of Object.entries(nextUnits)) {
      if (unitState.sourceId !== source.id || currentRefs.has(unitRef)) continue;
      delete nextUnits[unitRef];
      delete nextSessions[unitRef];
    }
    for (const [unitRef, entry] of Object.entries(nextConversationLedger)) {
      if (entry?.sourceId !== source.id || currentRefs.has(unitRef)) continue;
      nextConversationLedger[unitRef] = {
        ...entry,
        sourcePresent: false,
        lastSourceAbsentAt: observedAt || entry.lastSourceAbsentAt || '',
        queueState: 'observing',
      };
    }
  }
  return { nextSessions, nextUnits, nextConversationLedger };
}

function mergeIncrementalSession(previous, delta) {
  const numericFields = [
    'recordCount', 'malformedCount', 'eventCount', 'userEventCount', 'assistantEventCount',
    'toolEventCount', 'redactionCount', 'truncatedEventCount',
  ];
  const merged = {
    ...previous,
    ...Object.fromEntries(numericFields.map((field) => [
      field,
      Number(previous[field] || 0) + Number(delta[field] || 0),
    ])),
    firstAt: [previous.firstAt, delta.firstAt].filter(Boolean).sort()[0] || '',
    lastAt: [previous.lastAt, delta.lastAt].filter(Boolean).sort().at(-1) || '',
    model: delta.model || previous.model || '',
    completion: delta.completion || previous.completion || {
      state: 'unknown',
      reason: 'no-terminal-signal',
      observedAt: delta.lastAt || previous.lastAt || '',
    },
    implementationIntent: Boolean(previous.implementationIntent || delta.implementationIntent),
    delegationHeaderObserved: Boolean(previous.delegationHeaderObserved || delta.delegationHeaderObserved),
    delegatedIntentAvailable: Boolean(previous.delegatedIntentAvailable || delta.delegatedIntentAvailable),
    // Origin is decided by the session's first request; a later delta cannot
    // reclassify it, and legacy sessions without user events adopt the delta's.
    ...(previous.sessionOrigin || (Number(previous.userEventCount || 0) === 0 && delta.sessionOrigin)
      ? { sessionOrigin: previous.sessionOrigin || delta.sessionOrigin } : {}),
    parsedBytes: Number(delta.parsedBytes || 0),
    checkpointOffset: delta.checkpointOffset,
  };
  const categories = new Set([
    ...Object.keys(previous.categoryCounts || {}),
    ...Object.keys(delta.categoryCounts || {}),
  ]);
  merged.categoryCounts = Object.fromEntries([...categories].map((category) => [
    category,
    Number(previous.categoryCounts?.[category] || 0) + Number(delta.categoryCounts?.[category] || 0),
  ]));
  const signals = new Map([...(previous.signals || []), ...(delta.signals || [])].map((signal) => [signal.signalRef, signal]));
  merged.signals = [...signals.values()];
  return merged;
}

export async function processRetrospectiveUnit(unit, previousState, options, generatedAt) {
  const fingerprint = await fingerprintRetrospectiveUnit(unit);
  const previousUnit = previousState.units?.[unit.unitRef];
  const previousSession = previousState.sessions?.[unit.unitRef];
  const previousLedgerEntry = previousState.conversationLedger?.[unit.unitRef];
  // Revision 16 normalizes these adapters' timestamps and stops swallowing
  // JSONL consumer failures. Replay affected snapshots even without new bytes.
  const legacyNeedsReplay = ['codex-jsonl', 'claude-jsonl', 'factory-jsonl'].includes(unit.adapter)
    || (unit.files.some((file) => file.endsWith('.jsonl')) && previousSession?.malformedCount > 0);
  const delegationCompatible = unit.adapter !== 'codex-jsonl' || !previousSession?.parentSessionId
    || typeof previousSession.delegationHeaderObserved === 'boolean';
  const pipelineCompatible = delegationCompatible && (previousUnit?.pipelineSchemaVersion === RETROSPECTIVE_PIPELINE_SCHEMA
    || ([14, 15].includes(previousUnit?.pipelineSchemaVersion)
      && !legacyNeedsReplay
      && !(previousUnit.pipelineSchemaVersion === 14 && unit.adapter === 'pi-jsonl')));
  if (
    previousUnit?.fingerprint === fingerprint.fingerprint
    && previousUnit.status === 'analyzed'
    && pipelineCompatible
    && previousSession
  ) {
    // An unchanged, unaffected cache keeps its representation identity so it
    // does not invalidate semantic review merely because another adapter changed.
    const pipelineSchemaVersion = Math.max(previousUnit.pipelineSchemaVersion, 15);
    return {
      status: 'unchanged',
      unitState: { ...previousUnit, pipelineSchemaVersion },
      session: previousSession,
      fingerprint,
      ledgerEntry: observeRetrospectiveConversation(previousLedgerEntry, {
        unitRef: unit.unitRef,
        session: previousSession,
        contentFingerprint: fingerprint.fingerprint,
        observedAt: generatedAt,
        pipelineSchemaVersion,
      }),
    };
  }
  const currentFile = fingerprint.files?.length === 1 ? fingerprint.files[0] : null;
  const checkpoint = previousUnit?.checkpoint;
  const incremental = Boolean(
    previousSession
    && previousUnit?.status === 'analyzed'
    && pipelineCompatible
    && currentFile
    && checkpoint
    && checkpoint.fileRef === currentFile.fileRef
    && checkpoint.dev === currentFile.dev
    && checkpoint.ino === currentFile.ino
    && Number(checkpoint.offset) >= 0
    && Number(checkpoint.offset) <= currentFile.size
    && ['codex-jsonl', 'claude-jsonl', 'factory-jsonl', 'gemini-json', 'generic-agent-json', 'pi-jsonl'].includes(unit.adapter)
  );
  const accumulator = createRetrospectiveEventAccumulator({
    maxRetainedPerCategory: options.maxRetainedPerCategory,
  });
  const parsed = await parseRetrospectiveUnit(unit, {
    homeDir: options.homeDir,
    maxEvidenceChars: options.maxEvidenceChars,
    includeProjectLabels: options.includeProjectLabels,
    registryContext: options.registryContext,
    onEvent: accumulator.consume,
    startOffset: incremental ? checkpoint.offset : 0,
    startRecordIndex: incremental ? checkpoint.recordCount : 0,
    previousSession: incremental ? previousSession : null,
  });
  const analysis = accumulator.finish(parsed);
  const deltaSession = { ...parsed, ...analysis, events: undefined, unitRef: unit.unitRef };
  const session = stampRetrospectiveRuntime(incremental
    ? mergeIncrementalSession(previousSession, deltaSession)
    : deltaSession, options.devrulesRuntime);
  const unitState = {
    sourceId: unit.sourceId,
    adapter: unit.adapter,
    status: 'analyzed',
    pipelineSchemaVersion: RETROSPECTIVE_PIPELINE_SCHEMA,
    fingerprint: fingerprint.fingerprint,
    backingFileCount: fingerprint.backingFileCount,
    byteCount: fingerprint.byteCount,
    schemaFingerprint: session.schemaFingerprint,
    sessionRef: stableRef('session', `${session.sourceId}:${session.sessionId}`),
    checkpoint: Number.isFinite(parsed.checkpointOffset) && currentFile
      ? {
          fileRef: currentFile.fileRef,
          dev: currentFile.dev,
          ino: currentFile.ino,
          offset: parsed.checkpointOffset,
          recordCount: session.recordCount,
        }
      : null,
    processedAt: generatedAt,
  };
  return {
    status: incremental ? 'incremental' : 'analyzed',
    session,
    fingerprint,
    unitState,
    ledgerEntry: observeRetrospectiveConversation(previousLedgerEntry, {
      unitRef: unit.unitRef,
      session,
      contentFingerprint: fingerprint.fingerprint,
      observedAt: generatedAt,
      pipelineSchemaVersion: RETROSPECTIVE_PIPELINE_SCHEMA,
    }),
  };
}
