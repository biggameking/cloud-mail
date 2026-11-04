import { stableRef } from './retrospective-privacy.mjs';

export const RETROSPECTIVE_LEDGER_SCHEMA = 3;

export function reflectionRepresentationCurrent(sourceId, reviewedPipeline, currentPipeline) {
  return reviewedPipeline === undefined
    ? !(currentPipeline >= 16 || (sourceId === 'pi-agent' && currentPipeline >= 15))
    : reviewedPipeline === currentPipeline
      || (reviewedPipeline === 14 && currentPipeline === 15 && sourceId !== 'pi-agent');
}

// One append-only history owns progress. The old semanticReview field is read-only
// migration input, retained verbatim until a newer history entry supersedes it.
export function retrospectiveReflectionHistory(entry) {
  const history = [...(entry?.reflectionHistory || [])];
  const legacy = entry?.semanticReview;
  if (legacy && !history.some((item) => item.reviewId === legacy.reviewId)) {
    history.unshift({ reviewId: legacy.reviewId, reviewedAt: legacy.reviewedAt,
      sourceFingerprint: legacy.sourceSnapshot?.fingerprint,
      sourceRecordCount: legacy.sourceSnapshot?.recordCount,
      status: legacy.coverage, checkpoint: legacy,
      evidenceScope: 'retained ordered review events', readRanges: [], reflectedRanges: [], eventCount: null });
  }
  return history;
}

export function retrospectiveProvisionalReflectionHistory(entry) {
  return [...(entry?.provisionalReflectionHistory || [])];
}

export function retrospectiveConversationReflectionHistory(state, entry) {
  const records = Object.values(state.conversationLedger || {})
    .filter((item) => item.conversationRef === entry.conversationRef)
    .flatMap(retrospectiveReflectionHistory);
  return [...new Map(records.map((item) => [item.reviewId, item])).values()]
    .sort((a, b) => (a.sequence || 0) - (b.sequence || 0)
      || String(a.reviewedAt).localeCompare(String(b.reviewedAt)));
}

export function retrospectiveConversationProvisionalReflectionHistory(state, entry) {
  const records = Object.values(state.conversationLedger || {})
    .filter((item) => item.conversationRef === entry.conversationRef)
    .flatMap(retrospectiveProvisionalReflectionHistory);
  return [...new Map(records.map((item) => [item.reviewId, item])).values()]
    .sort((a, b) => (a.sequence || 0) - (b.sequence || 0)
      || String(a.reviewedAt).localeCompare(String(b.reviewedAt)));
}

export function nextReflectionSequence(state, entry) {
  return retrospectiveConversationReflectionHistory(state, entry).reduce((latest, record) =>
    Number.isSafeInteger(record.sequence) ? Math.max(latest, record.sequence) : latest, 0) + 1;
}

export function nextProvisionalReflectionSequence(state, entry) {
  return retrospectiveConversationProvisionalReflectionHistory(state, entry).reduce((latest, record) =>
    Number.isSafeInteger(record.sequence) ? Math.max(latest, record.sequence) : latest, 0) + 1;
}

export function validReflectionCheckpoint(value) {
  const ref = /^[a-z0-9][a-z0-9._:-]{0,95}$/;
  const keys = ['unitRef', 'conversationRef', 'fingerprint', 'pipelineSchemaVersion', 'recordCount'];
  const snapshot = value?.sourceSnapshot;
  return Boolean(value?.schemaVersion === 1 && ref.test(value.reviewId || '')
    && ['complete', 'partial'].includes(value.coverage)
    && Number.isSafeInteger(value.reviewedTurns) && value.reviewedTurns > 0
    && Number.isSafeInteger(value.totalTurns) && value.reviewedTurns <= value.totalTurns
    && ref.test(value.throughEventRef || '')
    && (value.coverage !== 'complete' || value.reviewedTurns === value.totalTurns)
    && snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
    && Object.keys(snapshot).length === keys.length && Object.keys(snapshot).every((key) => keys.includes(key))
    && ref.test(snapshot.unitRef || '') && ref.test(snapshot.conversationRef || '')
    && /^sha256:[a-f0-9]{64}$/.test(snapshot.fingerprint || '')
    && Number.isSafeInteger(snapshot.pipelineSchemaVersion) && snapshot.pipelineSchemaVersion > 0
    && Number.isSafeInteger(snapshot.recordCount) && snapshot.recordCount > 0);
}

// Deterministic review passes and semantic reflection are independent progress.
// A clock-based revisit never completes or schedules a semantic rereview.
export function retrospectiveReflectionProgress(state) {
  const conversations = canonicalConversationEntries(Object.values(state.conversationLedger || {}));
  const items = conversations.map(({ entry }) => {
    const completion = normalizedCompletion(entry.completion, entry.sourceId);
    const latest = retrospectiveConversationReflectionHistory(state, entry).at(-1);
    const provisional = retrospectiveConversationProvisionalReflectionHistory(state, entry).at(-1);
    const valid = !latest?.checkpoint || validReflectionCheckpoint(latest.checkpoint);
    const sameContent = latest?.sourceFingerprint === entry.lastContentFingerprint;
    const pipeline = entry.lastPipelineSchemaVersion;
    const reviewedPipeline = latest?.checkpoint?.sourceSnapshot?.pipelineSchemaVersion ?? latest?.pipelineSchemaVersion;
    const sameRepresentation = reflectionRepresentationCurrent(entry.sourceId, reviewedPipeline, pipeline);
    const current = valid && sameContent && sameRepresentation
      && (latest?.sourceRecordCount == null || latest.sourceRecordCount === state.sessions?.[entry.unitRef]?.recordCount);
    const provisionalCurrent = provisional?.sourceFingerprint === entry.lastContentFingerprint
      && reflectionRepresentationCurrent(entry.sourceId,
        provisional?.checkpoint?.sourceSnapshot?.pipelineSchemaVersion ?? provisional?.pipelineSchemaVersion,
        pipeline)
      && (provisional?.sourceRecordCount == null || provisional.sourceRecordCount === state.sessions?.[entry.unitRef]?.recordCount);
    const status = entry.sourcePresent === false ? 'source-absent'
      : completion.state !== 'terminal' ? 'observing'
        : completion.finality === 'provisional' ? 'provisional'
          : !latest ? 'unreflected' : !valid ? 'invalid-progress' : !current ? 'changed' : latest.status;
    const selected = status === 'provisional' ? provisional : latest;
    const selectedCurrent = status === 'provisional' ? provisionalCurrent : current;
    return {
      unitRef: entry.unitRef, conversationRef: entry.conversationRef, sourceId: entry.sourceId,
      sourceFingerprint: entry.lastContentFingerprint,
      eventCount: selectedCurrent ? selected?.eventCount ?? null : null,
      sourceRecordCount: state.sessions?.[entry.unitRef]?.recordCount ?? null,
      evidenceScope: selectedCurrent ? selected?.evidenceScope ?? null : null,
      status, reviewId: selected?.reviewId || null,
      readRanges: selectedCurrent ? selected?.readRanges || [] : [], reflectedRanges: selectedCurrent ? selected?.reflectedRanges || [] : [],
      previousVersionRetained: Boolean((latest && !current) || (provisional && !provisionalCurrent)),
      reason: status === 'observing' ? 'conversation-not-finalized'
        : status === 'provisional' ? provisionalCurrent
          ? `provisional-${provisional.status}` : 'awaiting-provisional-review'
        : !latest ? 'no-recorded-semantic-reflection' : !valid ? 'invalid-semantic-checkpoint'
        : !sameContent ? 'source-version-changed' : !sameRepresentation ? 'source-representation-changed'
        : !current ? 'source-version-changed'
        : latest.status === 'partial' ? 'unfinished-recorded-scope' : 'unchanged-complete-no-rereview',
    };
  });
  return {
    automatedPassesAreReflection: false,
    versionBasis: 'last-scan-not-live-source-probe',
    counts: items.reduce((counts, item) => ({ ...counts, [item.status]: (counts[item.status] || 0) + 1 }), {}),
    items,
  };
}
export const DEFAULT_RETROSPECTIVE_REVIEW_POLICY = Object.freeze({
  minReviewPasses: 2,
  maxReviewPasses: 3,
  revisitAfterDays: 10,
  minRevisitDays: 7,
  maxRevisitDays: 14,
});

const COMPLETION_STATES = new Set(['terminal', 'ongoing', 'unknown']);
const NOVELTY_STATES = new Set(['new-gap', 'reinforcement', 'no-new-gap']);
const QUEUE_STATES = Object.freeze(['observing', 'provisional', 'initial', 'cooldown', 'revisit', 'saturated']);

function requiredText(value, label) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${label} is required`);
  return text;
}

function isoTimestamp(value, label) {
  const text = requiredText(value, label);
  if (!Number.isFinite(Date.parse(text))) throw new Error(`${label} must be ISO-8601`);
  return new Date(text).toISOString();
}

function addDays(value, days) {
  return new Date(Date.parse(value) + days * 24 * 60 * 60 * 1000).toISOString();
}

export function normalizeRetrospectiveReviewPolicy(value = {}) {
  const policy = {
    ...DEFAULT_RETROSPECTIVE_REVIEW_POLICY,
    ...(value && typeof value === 'object' ? value : {}),
  };
  for (const key of ['minReviewPasses', 'maxReviewPasses', 'revisitAfterDays', 'minRevisitDays', 'maxRevisitDays']) {
    if (!Number.isInteger(policy[key]) || policy[key] < 1) throw new Error(`review policy ${key} must be a positive integer`);
  }
  if (policy.minReviewPasses < 2 || policy.minReviewPasses > policy.maxReviewPasses) {
    throw new Error('review policy must require two or more passes and minReviewPasses cannot exceed maxReviewPasses');
  }
  if (policy.maxReviewPasses > 3) throw new Error('review policy maxReviewPasses cannot exceed 3');
  if (policy.minRevisitDays < 7 || policy.maxRevisitDays > 14
    || policy.minRevisitDays > policy.revisitAfterDays
    || policy.revisitAfterDays > policy.maxRevisitDays) {
    throw new Error('review policy revisitAfterDays must stay inside the 7-14 day window');
  }
  return policy;
}

function normalizedCompletion(value = {}, sourceId = '') {
  const state = COMPLETION_STATES.has(value?.state) ? value.state : 'unknown';
  const reason = String(value?.reason || (state === 'unknown' ? 'no-terminal-signal' : ''));
  const finality = state !== 'terminal' ? 'observing'
    : reason === 'archived-store' ? 'archive-confirmed'
      : sourceId === 'codex' ? 'provisional'
        : (value?.finality === 'explicit-terminal' || reason === 'explicit-terminal-marker') ? 'explicit-terminal'
        : 'provisional';
  return {
    state,
    reason,
    finality,
    observedAt: String(value?.observedAt || ''),
  };
}

function formalCompletion(completion) {
  return completion?.state === 'terminal'
    && ['archive-confirmed', 'explicit-terminal'].includes(completion?.finality);
}

export function retrospectiveCompletionIsFormal(completion, sourceId = '') {
  return formalCompletion(normalizedCompletion(completion, sourceId));
}

function normalizedPasses(value) {
  return Array.isArray(value) ? value.map((item) => ({
    ...item,
    novelty: NOVELTY_STATES.has(item?.novelty)
      ? item.novelty
      : Array.isArray(item?.findingRefs) && item.findingRefs.length ? 'new-gap' : 'no-new-gap',
  })) : [];
}

function saturationFor(reviewPasses, policy) {
  if (reviewPasses.length >= policy.maxReviewPasses) return 'maximum-review-passes';
  if (reviewPasses.length >= policy.minReviewPasses
    && reviewPasses.slice(-2).every((reviewPass) => reviewPass.novelty === 'no-new-gap')) {
    return 'consecutive-no-new-gap';
  }
  return '';
}

function normalizedEpochs(value, policy) {
  return Array.isArray(value)
    ? value.map((epoch) => {
        const reviewPasses = normalizedPasses(epoch?.reviewPasses);
        const saturationReason = String(epoch?.saturationReason || saturationFor(reviewPasses, policy));
        const lastReviewedAt = String(reviewPasses.at(-1)?.reviewedAt || '');
        return {
          ...epoch,
          state: saturationReason && !['superseded', 'reopened'].includes(epoch?.state)
            ? 'saturated'
            : epoch?.state,
          reviewPasses,
          nextReviewAt: saturationReason || !lastReviewedAt
            ? ''
            : String(epoch?.nextReviewAt || addDays(lastReviewedAt, policy.revisitAfterDays)),
          saturatedAt: saturationReason
            ? String(epoch?.saturatedAt || lastReviewedAt || epoch?.terminalObservedAt || '')
            : '',
          saturationReason,
        };
      })
    : [];
}

function reviewCounts(epochs, activeEpochId) {
  const lifetimeReviewPassCount = epochs.reduce(
    (sum, epoch) => sum + normalizedPasses(epoch.reviewPasses).length,
    0,
  );
  const activeEpoch = epochs.find((epoch) => epoch.epochId === activeEpochId);
  return {
    lifetimeReviewPassCount,
    activeReviewPassCount: normalizedPasses(activeEpoch?.reviewPasses).length,
  };
}

function queueState(entry, now, policy) {
  if (entry.sourcePresent === false) return 'observing';
  if (entry.completion?.state === 'terminal' && entry.completion?.finality === 'provisional') return 'provisional';
  if (!formalCompletion(entry.completion) || !entry.activeEpochId) return 'observing';
  const active = entry.epochs.find((epoch) => epoch.epochId === entry.activeEpochId);
  if (!active) return 'observing';
  if (active.state === 'saturated' || active.saturationReason) return 'saturated';
  if (active.reviewPasses.length === 0) return 'initial';
  const nextReviewAt = active.nextReviewAt || addDays(active.reviewPasses.at(-1).reviewedAt, policy.revisitAfterDays);
  return Date.parse(now) >= Date.parse(nextReviewAt) ? 'revisit' : 'cooldown';
}

function baseLedgerEntry(previous, input, policy) {
  const session = input.session || {};
  const unitRef = requiredText(input.unitRef, 'unitRef');
  const sourceId = requiredText(session.sourceId, 'session.sourceId');
  const sessionId = requiredText(session.sessionId, 'session.sessionId');
  const conversationRef = stableRef('conversation', `${sourceId}:${sessionId}`);
  const compatible = previous
    && [1, 2, RETROSPECTIVE_LEDGER_SCHEMA].includes(previous.schemaVersion)
    && previous.unitRef === unitRef
    && previous.conversationRef === conversationRef;
  if (compatible) {
    return {
      ...previous,
      schemaVersion: RETROSPECTIVE_LEDGER_SCHEMA,
      epochs: normalizedEpochs(previous.epochs, policy),
    };
  }
  return {
    schemaVersion: RETROSPECTIVE_LEDGER_SCHEMA,
    unitRef,
    conversationRef,
    sourceId,
    sessionId,
    projectRef: String(session.projectRef || ''),
    portfolioProjectId: String(session.portfolioProjectId || ''),
    conversationDeviceId: String(session.conversationDeviceId || ''),
    registryMatch: session.registryMatch && typeof session.registryMatch === 'object'
      ? { ...session.registryMatch }
      : { state: 'portfolio-unavailable', matchBasis: '' },
    scanCount: 0,
    lastScannedAt: '',
    lastPipelineSchemaVersion: 0,
    lastRuntime: {},
    lastContentFingerprint: '',
    sourcePresent: true,
    lastSourceAbsentAt: '',
    completion: normalizedCompletion(),
    state: 'observing',
    queueState: 'observing',
    nextReviewAt: '',
    activeEpochId: '',
    activeReviewPassCount: 0,
    lifetimeReviewPassCount: 0,
    epochs: [],
  };
}

function supersedeEpoch(epoch, observedAt, state) {
  if (!epoch || ['superseded', 'reopened'].includes(epoch.state)) return epoch;
  return {
    ...epoch,
    state,
    nextReviewAt: '',
    ...(state === 'reopened' ? { reopenedAt: observedAt } : { supersededAt: observedAt }),
  };
}

function normalizedLedgerEntry(entry, policy) {
  if (!entry || ![1, 2, RETROSPECTIVE_LEDGER_SCHEMA].includes(entry.schemaVersion)) return null;
  return {
    ...entry,
    schemaVersion: RETROSPECTIVE_LEDGER_SCHEMA,
    completion: normalizedCompletion(entry.completion, entry.sourceId),
    epochs: normalizedEpochs(entry.epochs, policy),
  };
}

function canonicalConversationEntries(entries) {
  const grouped = new Map();
  for (const entry of entries) {
    const values = grouped.get(entry.conversationRef) || [];
    values.push(entry);
    grouped.set(entry.conversationRef, values);
  }
  return [...grouped.values()].map((replicas) => {
    replicas.sort((left, right) => (
      Number(right.sourcePresent !== false) - Number(left.sourcePresent !== false)
      || String(right.lastScannedAt || '').localeCompare(String(left.lastScannedAt || ''))
      || Number(right.completion?.state === 'ongoing') - Number(left.completion?.state === 'ongoing')
      || Number(right.activeReviewPassCount || 0) - Number(left.activeReviewPassCount || 0)
      || String(left.unitRef || '').localeCompare(String(right.unitRef || ''))
    ));
    return { entry: replicas[0], replicaCount: replicas.length };
  });
}

export function observeRetrospectiveConversation(previous, input = {}) {
  const policy = normalizeRetrospectiveReviewPolicy(input.policy);
  const observedAt = isoTimestamp(input.observedAt, 'observedAt');
  const contentFingerprint = requiredText(input.contentFingerprint, 'contentFingerprint');
  const completion = normalizedCompletion(input.session?.completion, input.session?.sourceId);
  const entry = baseLedgerEntry(previous, input, policy);
  let epochs = normalizedEpochs(entry.epochs, policy);
  let activeEpochId = String(entry.activeEpochId || '');
  let activeEpoch = epochs.find((epoch) => epoch.epochId === activeEpochId);

  if (formalCompletion(completion)) {
    if (!activeEpoch || activeEpoch.contentFingerprint !== contentFingerprint) {
      if (activeEpoch) {
        epochs = epochs.map((epoch) => (
          epoch.epochId === activeEpoch.epochId ? supersedeEpoch(epoch, observedAt, 'superseded') : epoch
        ));
      }
      const sequence = epochs.length + 1;
      activeEpoch = {
        epochId: stableRef('review-epoch', `${entry.conversationRef}:${sequence}:${contentFingerprint}`),
        sequence,
        contentFingerprint,
        openedAt: observedAt,
        terminalObservedAt: completion.observedAt || observedAt,
        terminalReason: completion.reason,
        state: 'eligible',
        reviewPasses: [],
        nextReviewAt: '',
        saturatedAt: '',
        saturationReason: '',
      };
      epochs.push(activeEpoch);
      activeEpochId = activeEpoch.epochId;
    }
  } else if (activeEpoch && (formalCompletion(entry.completion)
    || activeEpoch.contentFingerprint !== contentFingerprint)) {
    epochs = epochs.map((epoch) => (
      epoch.epochId === activeEpoch.epochId ? supersedeEpoch(epoch, observedAt, 'reopened') : epoch
    ));
    activeEpochId = '';
    activeEpoch = null;
  }

  const counts = reviewCounts(epochs, activeEpochId);
  const draft = { ...entry, sourcePresent: true, completion, activeEpochId, epochs };
  const currentQueueState = queueState(draft, observedAt, policy);
  const active = epochs.find((epoch) => epoch.epochId === activeEpochId);
  const state = currentQueueState === 'observing'
    ? 'observing'
    : currentQueueState === 'provisional' ? 'provisional'
    : currentQueueState === 'initial' ? 'eligible'
      : currentQueueState === 'saturated' ? 'saturated' : 'reviewed';
  return {
    ...entry,
    schemaVersion: RETROSPECTIVE_LEDGER_SCHEMA,
    projectRef: String(input.session?.projectRef || entry.projectRef || ''),
    portfolioProjectId: String(input.session?.portfolioProjectId || entry.portfolioProjectId || ''),
    conversationDeviceId: String(input.session?.conversationDeviceId || entry.conversationDeviceId || ''),
    registryMatch: input.session?.registryMatch && typeof input.session.registryMatch === 'object'
      ? { ...input.session.registryMatch }
      : { ...(entry.registryMatch || { state: 'portfolio-unavailable', matchBasis: '' }) },
    scanCount: Number(entry.scanCount || 0) + 1,
    lastScannedAt: observedAt,
    lastPipelineSchemaVersion: Number(input.pipelineSchemaVersion || 0),
    lastRuntime: input.session?.devrulesRuntime && typeof input.session.devrulesRuntime === 'object'
      ? { ...input.session.devrulesRuntime }
      : {},
    lastContentFingerprint: contentFingerprint,
    sourcePresent: true,
    completion,
    state,
    queueState: currentQueueState,
    nextReviewAt: active?.nextReviewAt || '',
    activeEpochId,
    ...counts,
    epochs,
  };
}

export function recordRetrospectiveReviewPass(rawEntry, input = {}) {
  const policy = normalizeRetrospectiveReviewPolicy(input.policy);
  const entry = normalizedLedgerEntry(rawEntry, policy);
  if (!entry) throw new Error('a current conversation ledger entry is required');
  if (!formalCompletion(entry.completion) || !entry.activeEpochId) {
    throw new Error('review passes require a terminal conversation epoch');
  }
  const reviewedAt = isoTimestamp(input.reviewedAt, 'reviewedAt');
  const perspectiveId = requiredText(input.perspectiveId, 'perspectiveId');
  const epochs = normalizedEpochs(entry.epochs, policy);
  const activeIndex = epochs.findIndex((epoch) => epoch.epochId === entry.activeEpochId);
  if (activeIndex < 0) throw new Error('active conversation epoch is missing');
  const active = epochs[activeIndex];
  const currentQueueState = queueState({ ...entry, epochs }, reviewedAt, policy);
  if (currentQueueState === 'saturated') throw new Error('the active conversation epoch is already saturated');
  if (currentQueueState === 'cooldown') throw new Error(`the next review pass is not due until ${active.nextReviewAt}`);
  if (!['initial', 'revisit'].includes(currentQueueState)) throw new Error('the conversation is not eligible for review');
  if (active.reviewPasses.some((reviewPass) => reviewPass.perspectiveId === perspectiveId)) {
    throw new Error('each review pass requires a fresh perspectiveId');
  }
  const findingRefs = Array.isArray(input.findingRefs) ? [...new Set(input.findingRefs.map(String))] : [];
  const novelty = input.novelty == null
    ? findingRefs.length ? 'new-gap' : 'no-new-gap'
    : String(input.novelty);
  if (!NOVELTY_STATES.has(novelty)) throw new Error('review pass novelty is invalid');
  const passNumber = active.reviewPasses.length + 1;
  const reviewPass = {
    reviewPassRef: stableRef('review-pass', `${active.epochId}:${passNumber}:${perspectiveId}:${reviewedAt}`),
    passNumber,
    perspectiveId,
    reviewedAt,
    novelty,
    contentFingerprint: active.contentFingerprint,
    pipelineSchemaVersion: Number(input.pipelineSchemaVersion || 0),
    runtime: input.runtime && typeof input.runtime === 'object' ? { ...input.runtime } : {},
    findingRefs,
    dispositions: Array.isArray(input.dispositions) ? [...new Set(input.dispositions.map(String))] : [],
  };
  const reviewPasses = [...active.reviewPasses, reviewPass];
  const saturationReason = saturationFor(reviewPasses, policy);
  epochs[activeIndex] = {
    ...active,
    state: saturationReason ? 'saturated' : 'reviewed',
    reviewPasses,
    nextReviewAt: saturationReason ? '' : addDays(reviewedAt, policy.revisitAfterDays),
    saturatedAt: saturationReason ? reviewedAt : '',
    saturationReason,
  };
  const counts = reviewCounts(epochs, entry.activeEpochId);
  const currentQueue = queueState({ ...entry, epochs }, reviewedAt, policy);
  return {
    ...entry,
    schemaVersion: RETROSPECTIVE_LEDGER_SCHEMA,
    state: currentQueue === 'saturated' ? 'saturated' : 'reviewed',
    queueState: currentQueue,
    nextReviewAt: epochs[activeIndex].nextReviewAt,
    ...counts,
    epochs,
  };
}

function queueWorkItem(entry, queue, active, replicaCount) {
  return {
    queue,
    unitRef: entry.unitRef,
    conversationRef: entry.conversationRef,
    projectRef: entry.projectRef || '',
    portfolioProjectId: entry.portfolioProjectId || '',
    conversationDeviceId: entry.conversationDeviceId || '',
    epochId: active?.epochId || '',
    activeReviewPassCount: active?.reviewPasses?.length || 0,
    lastReviewedAt: active?.reviewPasses?.at(-1)?.reviewedAt || '',
    nextReviewAt: active?.nextReviewAt || '',
    replicaCount,
  };
}

export function retrospectiveReviewQueues(ledger = {}, options = {}) {
  const policy = normalizeRetrospectiveReviewPolicy(options.policy);
  const entries = Object.values(ledger || {}).map((entry) => normalizedLedgerEntry(entry, policy)).filter(Boolean);
  const conversations = canonicalConversationEntries(entries);
  const fallbackNow = entries.map((entry) => entry.lastScannedAt).filter(Boolean).sort().at(-1)
    || '1970-01-01T00:00:00.000Z';
  const now = isoTimestamp(options.now || fallbackNow, 'now');
  const queues = Object.fromEntries(QUEUE_STATES.map((queue) => [queue, []]));
  for (const { entry, replicaCount } of conversations) {
    const queue = queueState(entry, now, policy);
    const active = entry.epochs.find((epoch) => epoch.epochId === entry.activeEpochId);
    queues[queue].push(queueWorkItem(entry, queue, active, replicaCount));
  }
  for (const queue of QUEUE_STATES) {
    queues[queue].sort((left, right) => (
      String(left.nextReviewAt || '').localeCompare(String(right.nextReviewAt || ''))
      || left.conversationRef.localeCompare(right.conversationRef)
    ));
  }
  return {
    schemaVersion: 1,
    now,
    policy,
    summary: Object.fromEntries(QUEUE_STATES.map((queue) => [`${queue}Count`, queues[queue].length])),
    work: [...queues.initial, ...queues.revisit],
    queues,
  };
}

export function retrospectiveLedgerSummary(ledger = {}, options = {}) {
  const policy = normalizeRetrospectiveReviewPolicy(options.policy);
  const ledgerEntries = Object.values(ledger || {})
    .map((entry) => normalizedLedgerEntry(entry, policy))
    .filter(Boolean);
  const entries = canonicalConversationEntries(ledgerEntries).map(({ entry }) => entry);
  const reviewQueues = retrospectiveReviewQueues(ledger, options);
  return {
    conversationUnitCount: entries.length,
    ledgerUnitCount: ledgerEntries.length,
    absentCount: entries.filter((entry) => entry.sourcePresent === false).length,
    observingCount: reviewQueues.summary.observingCount,
    provisionalCount: reviewQueues.summary.provisionalCount,
    eligibleCount: reviewQueues.summary.initialCount,
    reviewedCount: reviewQueues.summary.cooldownCount + reviewQueues.summary.revisitCount,
    saturatedCount: reviewQueues.summary.saturatedCount,
    cooldownCount: reviewQueues.summary.cooldownCount,
    revisitQueueCount: reviewQueues.summary.revisitCount,
    terminalCount: entries.filter((entry) => entry.completion?.state === 'terminal').length,
    finalizedCount: entries.filter((entry) => formalCompletion(normalizedCompletion(entry.completion, entry.sourceId))).length,
    scanCount: entries.reduce((sum, entry) => sum + Number(entry.scanCount || 0), 0),
    reviewPassCount: entries.reduce((sum, entry) => (
      sum + entry.epochs.reduce((epochSum, epoch) => epochSum + epoch.reviewPasses.length, 0)
    ), 0),
  };
}
