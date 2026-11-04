import { retrospectiveReviewQueues, retrospectiveReflectionHistory, retrospectiveConversationReflectionHistory,
  retrospectiveProvisionalReflectionHistory, retrospectiveConversationProvisionalReflectionHistory,
  validReflectionCheckpoint, nextReflectionSequence, nextProvisionalReflectionSequence,
  reflectionRepresentationCurrent } from './retrospective-ledger.mjs';
import { sha256 } from './retrospective-privacy.mjs';

const REF = /^[a-z0-9][a-z0-9._:-]{0,95}$/;
const FINGERPRINT = /^sha256:[a-f0-9]{64}$/;
const MODES = new Set(['discussion', 'research', 'planning', 'implementation', 'research-and-implementation', 'review', 'unknown']);
const ALIGNMENTS = new Set(['matched', 'mismatched', 'uncertain', 'user-revised']);
const SNAPSHOT_KEYS = ['unitRef', 'conversationRef', 'fingerprint', 'pipelineSchemaVersion', 'recordCount'];
const PLAN_CURSOR = /^review-plan-([0-3])-([a-z0-9][a-z0-9._:-]{0,95})$/;

function fail(message) {
  throw new Error(`invalid conversation absorption: ${message}`);
}

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
  return value;
}

function exactKeys(value, keys, label) {
  object(value, label);
  if (Object.keys(value).some((key) => !keys.includes(key))) fail(`${label} contains an unsupported field`);
}

function reference(value, label, allowEmpty = false) {
  if (allowEmpty && value === '') return '';
  if (typeof value !== 'string' || !REF.test(value)) fail(`${label} must be an opaque reference`);
  return value;
}

function text(value, label, maximum = 600) {
  if (typeof value !== 'string') fail(`${label} must be text`);
  const result = value.replace(/\s+/g, ' ').trim();
  if (!result || result.length > maximum) fail(`${label} has invalid length`);
  return result;
}

function snapshotFor(state, unitRef, allowEmpty = false) {
  const entry = state.conversationLedger?.[unitRef];
  const unit = state.units?.[unitRef];
  const session = state.sessions?.[unitRef];
  if (!entry || entry.sourcePresent === false || !unit || !session
    || unit.sourceId !== entry.sourceId || session.sourceId !== entry.sourceId
    || !REF.test(unit.adapter || '')
    || unit.status !== 'analyzed'
    || !FINGERPRINT.test(unit.fingerprint || '')
    || entry.lastContentFingerprint !== unit.fingerprint
    || entry.lastPipelineSchemaVersion !== unit.pipelineSchemaVersion
    || !Number.isSafeInteger(unit.pipelineSchemaVersion) || unit.pipelineSchemaVersion < 1
    || !Number.isSafeInteger(session.recordCount)
    || session.recordCount < (allowEmpty && session.eventCount === 0 ? 0 : 1)) return null;
  return {
    unitRef: reference(unitRef, 'unitRef'),
    conversationRef: reference(entry.conversationRef, 'conversationRef'),
    fingerprint: unit.fingerprint,
    pipelineSchemaVersion: unit.pipelineSchemaVersion,
    recordCount: session.recordCount,
  };
}

function sameSnapshot(left, right) {
  return Boolean(left && right && SNAPSHOT_KEYS.every((key) => left[key] === right[key]));
}

function canonicalUnits(state, source = '') {
  const ledger = Object.fromEntries(Object.entries(state.conversationLedger || {})
    .filter(([, entry]) => !source || entry?.sourceId === source));
  if (Object.entries(ledger).some(([unitRef, entry]) => !entry
    || ![1, 2, 3].includes(entry.schemaVersion) || !REF.test(unitRef)
    || !REF.test(entry.conversationRef || ''))) fail('malformed conversation ledger; refresh or repair source state');
  return Object.values(retrospectiveReviewQueues(ledger).queues).flat().map((item) => item.unitRef);
}

function sameConversationVersion(left, right, sourceId) {
  return Boolean(left && right && SNAPSHOT_KEYS.filter((key) => !['unitRef', 'pipelineSchemaVersion'].includes(key))
    .every((key) => left[key] === right[key])
    && reflectionRepresentationCurrent(sourceId, left.pipelineSchemaVersion, right.pipelineSchemaVersion));
}

function provisionalCompletion(entry) {
  if (entry?.completion?.state !== 'terminal') return false;
  if (entry.completion.finality) return entry.completion.finality === 'provisional';
  if (entry.completion.reason === 'archived-store') return false;
  return entry.sourceId === 'codex' || entry.completion.reason !== 'explicit-terminal-marker';
}

function checkpointFor(entry, state, provisional = false) {
  const latest = (provisional
    ? retrospectiveConversationProvisionalReflectionHistory(state, entry)
    : retrospectiveConversationReflectionHistory(state, entry)).at(-1);
  const value = latest?.checkpoint;
  // Earlier processing records have ranges but no turn/event cursor snapshot.
  // Preserve their identity and ranges; never invent the missing coordinates.
  if (latest && !value && REF.test(latest.reviewId || '')
    && FINGERPRINT.test(latest.sourceFingerprint || '') && ['partial', 'complete'].includes(latest.status)) {
    return { reviewId: latest.reviewId, coverage: latest.status,
      sourceSnapshot: { unitRef: entry.unitRef, conversationRef: entry.conversationRef,
        fingerprint: latest.sourceFingerprint, recordCount: latest.sourceRecordCount, pipelineSchemaVersion: null },
      throughEventRef: null, reviewedTurns: null, totalTurns: null,
      readRanges: latest.readRanges || [], reflectedRanges: latest.reflectedRanges || [],
      coordinateSystem: latest.coordinateSystem || null };
  }
  if (!validReflectionCheckpoint(value)) return null;
  // Older summary reviews counted adapter events without reading them. Their
  // turn-based checkpoint cannot certify event-coordinate read/reflection ranges.
  if (latest.coordinateSystem === 'adapter-event-v1' && Number.isInteger(latest.eventCount)
    && value.totalTurns !== latest.eventCount) {
    return { ...value, throughEventRef: null, reviewedTurns: 0, totalTurns: latest.eventCount,
      readRanges: [], reflectedRanges: [], coordinateSystem: null,
      resumeReason: 'legacy-turn-count-does-not-match-adapter-event-count' };
  }
  return { ...value,
    readRanges: latest.readRanges || [], reflectedRanges: latest.reflectedRanges || [],
    coordinateSystem: latest.coordinateSystem || null };
}

/** Read-only projection of the existing ledger, including unfinished conversations. */
export function buildConversationAbsorptionPlan(state, options = {}) {
  object(state, 'state');
  const source = options.source ? reference(options.source, 'source') : '';
  const revisit = options.revisit ? reference(options.revisit, 'revisit') : '';
  const after = options.after ? reference(options.after, 'after') : '';
  if (after && revisit) fail('targeted revisit cannot be combined with pagination');
  const reason = options.reason == null ? '' : text(options.reason, 'reason', 300);
  if (Boolean(revisit) !== Boolean(reason)) fail('targeted revisit requires both --revisit and --reason');
  const limit = options.limit == null ? 20 : Number(options.limit);
  if (!Number.isSafeInteger(limit) || limit < 1) fail('limit must be a positive integer');
  const work = [];
  const skipped = [];
  const unavailable = [];
  const observing = [];
  let revisitFound = !revisit;
  for (const unitRef of canonicalUnits(state, source)) {
    const entry = state.conversationLedger[unitRef];
    if (revisit && entry.conversationRef !== revisit) continue;
    revisitFound = true;
    if (entry.completion?.state !== 'terminal') {
      observing.push({
        unitRef,
        conversationRef: entry.conversationRef,
        reason: 'conversation-observing',
      });
      continue;
    }
    const provisional = provisionalCompletion(entry);
    const snapshot = snapshotFor(state, unitRef, true);
    if (!snapshot) {
      unavailable.push({ unitRef, conversationRef: entry.conversationRef, reason: entry.sourcePresent === false ? 'source-absent' : 'source-refresh-required' });
      continue;
    }
    if (state.sessions[unitRef]?.eventCount === 0) {
      unavailable.push({ unitRef, conversationRef: entry.conversationRef, reason: 'no-retained-events' });
      continue;
    }
    // Model-bridge completions and parent-agent task sessions carry no human
    // steering; their intent belongs to the parent conversation.
    if (['model-bridge', 'delegated-task'].includes(state.sessions[unitRef]?.sessionOrigin)) {
      skipped.push({ conversationRef: entry.conversationRef, reason: 'machine-originated-session' });
      continue;
    }
    // A Codex snapshot with no retained direct-user evidence cannot establish
    // a task contract. For a child, the parent payload may be encrypted; a
    // short NEW_TASK header does not recover it. For a root, there is no
    // parent assignment to use instead.
    const session = state.sessions[unitRef];
    const readableIntent = session?.parentSessionId && session.delegationHeaderObserved === true
      ? session.delegatedIntentAvailable === true
      : session?.userEventCount !== 0;
    if (entry.sourceId === 'codex' && !readableIntent) {
      unavailable.push({ unitRef, conversationRef: entry.conversationRef,
        reason: session?.parentSessionId ? 'delegated-intent-unavailable' : 'user-intent-unavailable' });
      continue;
    }
    const previous = checkpointFor(entry, state, provisional);
    const unchanged = sameConversationVersion(previous?.sourceSnapshot, snapshot, entry.sourceId);
    if (unchanged && previous.coverage === 'complete' && !revisit) {
      skipped.push({ conversationRef: snapshot.conversationRef, reviewId: previous.reviewId, reason: 'unchanged-complete-semantic-review' });
      continue;
    }
    const baseReason = !previous ? 'not-semantically-reviewed' : unchanged ? 'incomplete-review' : 'source-snapshot-changed';
    work.push({
      sourceId: entry.sourceId,
      sourceAdapter: state.units[unitRef].adapter,
      sourceSnapshot: snapshot,
      previousReviewId: previous?.reviewId || '',
      reason: revisit ? 'explicit-rereview' : provisional ? `provisional-${baseReason}` : baseReason,
      reviewDisposition: provisional ? 'provisional' : 'formal',
      rereviewReason: reason,
      resume: previous ? {
        reviewFile: `${previous.reviewId}.json`,
        throughEventRef: previous.throughEventRef,
        reviewedTurns: previous.reviewedTurns,
        totalTurns: previous.totalTurns,
        coverage: previous.coverage,
        sourceSnapshot: previous.sourceSnapshot,
        readRanges: previous.readRanges || [], reflectedRanges: previous.reflectedRanges || [],
        coordinateSystem: previous.coordinateSystem || null,
        ...(previous.resumeReason ? { resumeReason: previous.resumeReason } : {}),
      } : null,
    });
  }
  if (!revisitFound) fail('requested conversation is not in the selected source scope');
  const priority = (item) => item.reason === 'source-snapshot-changed' || item.reason === 'explicit-rereview'
    ? 0 : item.reason === 'incomplete-review' ? 1 : item.reviewDisposition === 'provisional' ? 3 : 2;
  work.sort((left, right) => priority(left) - priority(right)
    || left.sourceSnapshot.conversationRef.localeCompare(right.sourceSnapshot.conversationRef));
  const cursor = after.match(PLAN_CURSOR);
  const remaining = work.filter((item) => {
    if (!after) return true;
    if (!cursor) return item.sourceSnapshot.conversationRef.localeCompare(after) > 0;
    const rank = priority(item);
    const cursorRank = Number(cursor[1]);
    return rank > cursorRank || (rank === cursorRank
      && item.sourceSnapshot.conversationRef.localeCompare(cursor[2]) > 0);
  });
  const page = remaining.slice(0, limit);
  const nextCursor = page.length
    ? `review-plan-${priority(page.at(-1))}-${page.at(-1).sourceSnapshot.conversationRef}`
    : null;
  return {
    command: 'conversation-review-plan',
    status: !state.lastCompletedRunAt ? 'baseline-required' : work.length ? 'review-required'
      : unavailable.length ? 'source-refresh-required' : observing.length ? 'observing-only'
        : skipped.length ? 'no-pending-work' : 'no-indexed-conversations',
    applied: false,
    sourceScope: source || 'all-indexed-sources',
    lastSourceRunAt: state.lastCompletedRunAt || null,
    counts: { pending: work.length,
      formalPending: work.filter((item) => item.reviewDisposition === 'formal').length,
      provisionalPending: work.filter((item) => item.reviewDisposition === 'provisional').length,
      unchanged: skipped.length, unavailable: unavailable.length, observing: observing.length },
    limit,
    after: after || null,
    nextAfter: remaining.length > limit ? nextCursor : null,
    truncated: { work: remaining.length > limit, skipped: skipped.length > limit,
      unavailable: unavailable.length > limit, observing: observing.length > limit },
    work: page,
    skipped: skipped.slice(0, limit),
    unavailable: unavailable.slice(0, limit),
    observing: observing.slice(0, limit),
    limitations: ['A source snapshot and stored coverage are not proof of semantic quality, implementation, or effectiveness.'],
  };
}

function normalizeIntentAssessments(values, review, { delegatedTask = false } = {}) {
  if (!Array.isArray(values) || !values.length) fail('intentAssessments must cover the reviewed user intent');
  const goals = new Set(review.goalRevisions.map((item) => item.revisionId));
  const events = new Map(review.steeringTimeline.map((item) => [item.eventRef, item]));
  const seen = new Set();
  const result = values.map((value) => {
    exactKeys(value, ['goalRevisionId', 'expectedMode', 'observedMode', 'alignment', 'impact', 'evidenceRefs'], 'intentAssessment');
    const goalRevisionId = reference(value.goalRevisionId, 'goalRevisionId');
    if (!goals.has(goalRevisionId) || seen.has(goalRevisionId)) fail('intent assessment references an unknown or duplicate goal');
    seen.add(goalRevisionId);
    if (!MODES.has(value.expectedMode) || !MODES.has(value.observedMode)) fail('unsupported intent mode');
    if (!ALIGNMENTS.has(value.alignment)) fail('unsupported intent alignment');
    if (!Array.isArray(value.evidenceRefs) || !value.evidenceRefs.length) fail('intent assessment needs ordered evidence references');
    const evidenceRefs = value.evidenceRefs.map((ref) => reference(ref, 'intent evidence'));
    if (new Set(evidenceRefs).size !== evidenceRefs.length || evidenceRefs.some((ref) => !events.has(ref))) fail('unknown or duplicate intent evidence');
    const hasUserEvidence = evidenceRefs.some((ref) => events.get(ref).kind.startsWith('user-'));
    const hasDelegatedEvidence = evidenceRefs.some((ref) => events.get(ref).kind === 'delegated-direction');
    if (!hasUserEvidence && !(delegatedTask && hasDelegatedEvidence)) {
      fail('expected intent needs direct-user evidence or source-bound delegated-task evidence');
    }
    if (value.observedMode !== 'unknown' && !evidenceRefs.some((ref) =>
      !events.get(ref).kind.startsWith('user-') && events.get(ref).kind !== 'delegated-direction')) {
      fail('known observed behavior needs action/outcome evidence or unknown mode');
    }
    return { goalRevisionId, expectedMode: value.expectedMode, observedMode: value.observedMode, alignment: value.alignment, impact: text(value.impact, 'intent impact'), evidenceRefs };
  });
  if (review.coverage.status === 'complete' && seen.size !== goals.size) fail('complete review must assess every goal revision');
  return result;
}

/** Bind a validated targeted review to one observed snapshot; never consume periodic passes. */
export function bindConversationAbsorptionReview(review, input, state) {
  exactKeys(input, ['sourceSnapshot', 'previousReviewId', 'throughEventRef', 'rereviewReason', 'intentAssessments'], 'absorption');
  if (review.analysisMode !== 'host-assisted-redacted-structured-review') fail('deterministic extraction cannot close a semantic review');
  exactKeys(input.sourceSnapshot, SNAPSHOT_KEYS, 'sourceSnapshot');
  const unitRef = reference(input.sourceSnapshot.unitRef, 'sourceSnapshot.unitRef');
  const current = snapshotFor(state, unitRef);
  if (!current || !sameSnapshot(current, input.sourceSnapshot)) fail('source snapshot changed or is unavailable; refresh the plan');
  if (!canonicalUnits(state).includes(unitRef)) fail('source is not the current canonical conversation replica');
  const entry = state.conversationLedger[unitRef];
  if (review.source.adapter !== state.units[unitRef].adapter
    || review.source.conversationRef !== current.conversationRef
    || (entry.projectRef && review.source.projectRef !== entry.projectRef)) fail('review source identity does not match the snapshot');
  const previousReviewId = reference(input.previousReviewId, 'previousReviewId', true);
  const throughEventRef = reference(input.throughEventRef, 'throughEventRef');
  if (review.steeringTimeline.at(-1)?.eventRef !== throughEventRef) fail('review cursor must be the final retained ordered event');
  const absorption = {
    sourceSnapshot: current,
    previousReviewId,
    throughEventRef,
    rereviewReason: input.rereviewReason ? text(input.rereviewReason, 'rereviewReason', 300) : '',
    intentAssessments: normalizeIntentAssessments(input.intentAssessments, review, {
      delegatedTask: review.source.adapter === 'codex-jsonl'
        && Boolean(state.sessions[unitRef]?.parentSessionId)
        && review.coverage.userInterventionCount === 0,
    }),
  };
  const semantic = { ...review, absorption };
  delete semantic.generatedAt;
  delete semantic.reviewId;
  delete semantic.contentDigest;
  const digest = sha256(JSON.stringify(semantic));
  const bound = { ...review, absorption, reviewId: `conversation-review-${digest.slice(0, 20)}`, contentDigest: digest };
  const provisional = provisionalCompletion(entry);
  const previous = checkpointFor(entry, state, provisional);
  if (previous?.reviewId === bound.reviewId && sameConversationVersion(previous.sourceSnapshot, current)) {
    return { review: bound, state, progressKind: provisional ? 'provisional' : 'formal', checkpointCurrent: true };
  }
  if ((previous?.reviewId || '') !== previousReviewId) fail('review progress changed; resume from the latest checkpoint');
  if (previous?.coverage === 'complete' && sameConversationVersion(previous.sourceSnapshot, current) && !absorption.rereviewReason) {
    fail('unchanged complete review requires an explicit targeted rereview reason');
  }
  if (previous && sameConversationVersion(previous.sourceSnapshot, current)
    && review.coverage.reviewedTurns < previous.reviewedTurns && !absorption.rereviewReason) fail('review progress cannot move backwards without a rereview reason');
  if (previous && sameConversationVersion(previous.sourceSnapshot, current)
    && review.coverage.totalTurns < previous.totalTurns && !absorption.rereviewReason) fail('total turns cannot shrink without a rereview reason');
  const processing = review.processing;
  if (processing) {
    if (processing.unitRef !== unitRef || processing.sourceFingerprint !== current.fingerprint
      || processing.sourceRecordCount !== current.recordCount || processing.status !== review.coverage.status) {
      fail('processing and absorption must bind the same source snapshot and coverage');
    }
    const candidates = new Set((state.candidates || []).map((item) => item.candidateId));
    if (processing.experienceLinks.some((link) => !candidates.has(link.candidateId))) fail('processing must reuse existing experience candidate identities');
  }
  const checkpoint = {
    schemaVersion: 1,
    sourceSnapshot: current,
    reviewId: bound.reviewId,
    previousReviewId,
    throughEventRef,
    coverage: review.coverage.status,
    reviewedTurns: review.coverage.reviewedTurns,
    totalTurns: review.coverage.totalTurns,
    reviewedAt: review.generatedAt,
  };
  return {
    review: bound,
    progressKind: provisional ? 'provisional' : 'formal',
    checkpointCurrent: false,
    state: {
      ...state,
      updatedAt: review.generatedAt,
      conversationLedger: { ...state.conversationLedger, [unitRef]: { ...entry,
        [provisional ? 'provisionalReflectionHistory' : 'reflectionHistory']: [
          ...(provisional ? retrospectiveProvisionalReflectionHistory(entry) : retrospectiveReflectionHistory(entry)), {
          reviewId: bound.reviewId, reviewedAt: review.generatedAt, unitRef,
          sequence: provisional ? nextProvisionalReflectionSequence(state, entry) : nextReflectionSequence(state, entry),
          sourceFingerprint: current.fingerprint, sourceRecordCount: current.recordCount,
          status: review.coverage.status, eventCount: null,
          evidenceScope: 'retained ordered review events; numeric adapter ranges not supplied',
          readRanges: [], reflectedRanges: [], ...processing, checkpoint,
        }],
      } },
    },
  };
}
