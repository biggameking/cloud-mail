import {
  DIGEST,
  SAFE_ID,
  array,
  assertIntelligencePublicSafe,
  booleanValue,
  datetime,
  enumValue,
  exact,
  fail,
  numberValue,
  string,
  stringArray,
  validateEvidenceRef,
} from './contract-core.mjs';
import { intelligenceDigest } from './contract-core.mjs';
import { assertExperienceEpisode } from './experience.mjs';
import { assertOutcomeObservation, assertLearningCandidate, assertOutcomeStateBindings } from './outcome-contract.mjs';
export * from './outcome-contract.mjs';

export const INTELLIGENCE_GROWTH_SCHEMA_VERSION = 1;
export const GROWTH_STATE_SCHEMA_VERSION = 2;

export const GROWTH_SIGNAL_KINDS = Object.freeze([
  'manual',
  'legacy-evolution',
  'user-correction',
  'recurrence',
  'regression',
  'rollback',
  'rework',
  'cost-deviation',
  'quality-deviation',
  'unexpected-outcome',
  'validated-success',
]);

export const GROWTH_CYCLE_STATES = Object.freeze([
  'open',
  'observing',
  'abandoned',
  'closed',
]);

export const GROWTH_PRIORITIES = Object.freeze(['low', 'medium', 'high', 'critical']);
export const MIGRATION_RECEIPT_STATES = Object.freeze(['planned', 'applied', 'no-op', 'blocked']);

function rejectAbsolutePathLike(value, contractPath) {
  if (/^(?:\/|~\/|[A-Za-z]:[\\/]|\\\\)/.test(String(value))) {
    fail('absolute-path-forbidden', contractPath);
  }
}

function validateIdList(value, contractPath, options = {}) {
  return stringArray(value, contractPath, {
    min: options.min ?? 0,
    max: options.max ?? 128,
    unique: true,
    itemMax: 160,
    pattern: SAFE_ID,
  });
}

export function assertGrowthEvidenceRef(value, contractPath = '$') {
  validateEvidenceRef(value, contractPath);
  rejectAbsolutePathLike(value.ref, `${contractPath}.ref`);
  return value;
}

export function assertGrowthSignal(value, contractPath = '$') {
  exact(value, [
    'schemaVersion', 'signalId', 'createdAt', 'kind', 'problemKey', 'problem',
    'scope', 'sourceOwner', 'sourceRef', 'contextKey', 'evidence', 'dedupeKey',
    'candidateOnly',
  ], [
    'schemaVersion', 'signalId', 'createdAt', 'kind', 'problemKey', 'problem',
    'scope', 'sourceOwner', 'sourceRef', 'contextKey', 'evidence', 'dedupeKey',
    'candidateOnly',
  ], contractPath);
  if (value.schemaVersion !== INTELLIGENCE_GROWTH_SCHEMA_VERSION) {
    fail('schema-version', `${contractPath}.schemaVersion`);
  }
  string(value.signalId, `${contractPath}.signalId`, { max: 160, pattern: SAFE_ID });
  datetime(value.createdAt, `${contractPath}.createdAt`);
  enumValue(value.kind, GROWTH_SIGNAL_KINDS, `${contractPath}.kind`);
  string(value.problemKey, `${contractPath}.problemKey`, { max: 160, pattern: SAFE_ID });
  string(value.problem, `${contractPath}.problem`, { max: 4000 });
  string(value.scope, `${contractPath}.scope`, { max: 1000 });
  string(value.sourceOwner, `${contractPath}.sourceOwner`, { max: 500 });
  string(value.sourceRef, `${contractPath}.sourceRef`, { max: 1000 });
  rejectAbsolutePathLike(value.sourceRef, `${contractPath}.sourceRef`);
  string(value.contextKey, `${contractPath}.contextKey`, { max: 160, pattern: SAFE_ID });
  array(value.evidence, `${contractPath}.evidence`, { max: 128, unique: true })
    .forEach((entry, index) => assertGrowthEvidenceRef(entry, `${contractPath}.evidence[${index}]`));
  string(value.dedupeKey, `${contractPath}.dedupeKey`, { max: 71, pattern: DIGEST });
  booleanValue(value.candidateOnly, `${contractPath}.candidateOnly`);
  if (value.candidateOnly !== true) fail('growth-signal-must-remain-candidate-only', `${contractPath}.candidateOnly`);
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}

export function assertGrowthAction(value, contractPath = '$') {
  exact(value, ['id', 'summary', 'owner', 'status', 'evidenceRefs'], ['id', 'summary', 'owner', 'status', 'evidenceRefs'], contractPath);
  string(value.id, `${contractPath}.id`, { max: 160, pattern: SAFE_ID });
  string(value.summary, `${contractPath}.summary`, { max: 2000 });
  string(value.owner, `${contractPath}.owner`, { max: 500 });
  enumValue(value.status, ['planned', 'in-progress', 'blocked', 'done', 'cancelled'], `${contractPath}.status`);
  stringArray(value.evidenceRefs, `${contractPath}.evidenceRefs`, { max: 64, unique: true, itemMax: 1000 });
  return value;
}

export function assertGrowthCycle(value, contractPath = '$') {
  const v2 = value?.schemaVersion === GROWTH_STATE_SCHEMA_VERSION;
  const outcomeFields = v2 ? ['outcomeObservationId','outcomeClassification','lessonKey','episodeId'] : [];
  exact(value, [
    'schemaVersion', 'cycleId', 'createdAt', 'updatedAt', 'state', 'priority',
    'problemKey', 'contextKey', 'signalIds', 'decisionId', 'snapshotId',
    'decisionPacketDigest', 'activationReceiptDigest', 'selectedOption',
    'expectedOutcomes', 'successIndicators', 'failureThresholds',
    'observationWindow', 'observationOwner', 'rollbackPlan', 'actionPlan',
    'closeReason', 'closeEvidence', ...outcomeFields,
  ], [
    'schemaVersion', 'cycleId', 'createdAt', 'updatedAt', 'state', 'priority',
    'problemKey', 'contextKey', 'signalIds', 'decisionId', 'snapshotId',
    'decisionPacketDigest', 'activationReceiptDigest', 'selectedOption',
    'expectedOutcomes', 'successIndicators', 'failureThresholds',
    'observationWindow', 'observationOwner', 'rollbackPlan', 'actionPlan',
    'closeReason', 'closeEvidence', ...outcomeFields,
  ], contractPath);
  if (!v2 && value.schemaVersion !== INTELLIGENCE_GROWTH_SCHEMA_VERSION) {
    fail('schema-version', `${contractPath}.schemaVersion`);
  }
  string(value.cycleId, `${contractPath}.cycleId`, { max: 160, pattern: SAFE_ID });
  datetime(value.createdAt, `${contractPath}.createdAt`);
  datetime(value.updatedAt, `${contractPath}.updatedAt`);
  enumValue(value.state, v2 ? GROWTH_CYCLE_STATES : GROWTH_CYCLE_STATES.filter(s => s !== 'closed'), `${contractPath}.state`);
  enumValue(value.priority, GROWTH_PRIORITIES, `${contractPath}.priority`);
  string(value.problemKey, `${contractPath}.problemKey`, { max: 160, pattern: SAFE_ID });
  string(value.contextKey, `${contractPath}.contextKey`, { max: 160, pattern: SAFE_ID });
  validateIdList(value.signalIds, `${contractPath}.signalIds`, { min: 1 });
  string(value.decisionId, `${contractPath}.decisionId`, { max: 160, pattern: SAFE_ID });
  string(value.snapshotId, `${contractPath}.snapshotId`, { max: 160, pattern: SAFE_ID });
  string(value.decisionPacketDigest, `${contractPath}.decisionPacketDigest`, { max: 71, pattern: DIGEST });
  string(value.activationReceiptDigest, `${contractPath}.activationReceiptDigest`, { max: 71, pattern: DIGEST });
  string(value.selectedOption, `${contractPath}.selectedOption`, { max: 160, pattern: SAFE_ID });
  stringArray(value.expectedOutcomes, `${contractPath}.expectedOutcomes`, { min: 1, max: 64, unique: true, itemMax: 1000 });
  stringArray(value.successIndicators, `${contractPath}.successIndicators`, { min: 1, max: 64, unique: true, itemMax: 1000 });
  stringArray(value.failureThresholds, `${contractPath}.failureThresholds`, { min: 1, max: 64, unique: true, itemMax: 1000 });
  string(value.observationWindow, `${contractPath}.observationWindow`, { max: 500 });
  string(value.observationOwner, `${contractPath}.observationOwner`, { max: 500 });
  string(value.rollbackPlan, `${contractPath}.rollbackPlan`, { max: 3000 });
  array(value.actionPlan, `${contractPath}.actionPlan`, { max: 128, unique: true })
    .forEach((entry, index) => assertGrowthAction(entry, `${contractPath}.actionPlan[${index}]`));
  string(value.closeReason, `${contractPath}.closeReason`, { max: 3000, allowEmpty: true });
  array(value.closeEvidence, `${contractPath}.closeEvidence`, { max: 128, unique: true })
    .forEach((entry, index) => assertGrowthEvidenceRef(entry, `${contractPath}.closeEvidence[${index}]`));
  if (value.state === 'abandoned' && !value.closeReason) {
    fail('abandoned-cycle-without-reason', `${contractPath}.closeReason`);
  }
  if (value.state !== 'abandoned' && (value.closeReason || value.closeEvidence.length)) {
    fail('open-cycle-with-close-data', contractPath);
  }
  for (const key of outcomeFields) string(value[key], `${contractPath}.${key}`, { max:160, allowEmpty:true, pattern: key === 'outcomeClassification' ? undefined : /^(?:[A-Za-z0-9][A-Za-z0-9._:-]*|)$/ });
  if (v2 && value.state === 'closed' && (!value.outcomeObservationId || !value.episodeId || !value.outcomeClassification)) fail('closed-cycle-missing-outcome', contractPath);
  if (v2 && value.state !== 'closed' && value.episodeId) fail('nonclosed-cycle-with-episode', contractPath);
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}

export function assertMigrationReceipt(value, contractPath = '$') {
  exact(value, [
    'schemaVersion', 'receiptId', 'createdAt', 'sourceKind', 'sourceOwner',
    'sourceRef', 'sourceDigest', 'status', 'importedSignalIds', 'skippedSignalIds',
    'previousRevision', 'nextRevision', 'rollbackRef', 'candidateOnly',
  ], [
    'schemaVersion', 'receiptId', 'createdAt', 'sourceKind', 'sourceOwner',
    'sourceRef', 'sourceDigest', 'status', 'importedSignalIds', 'skippedSignalIds',
    'previousRevision', 'nextRevision', 'rollbackRef', 'candidateOnly',
  ], contractPath);
  if (value.schemaVersion !== INTELLIGENCE_GROWTH_SCHEMA_VERSION) {
    fail('schema-version', `${contractPath}.schemaVersion`);
  }
  string(value.receiptId, `${contractPath}.receiptId`, { max: 160, pattern: SAFE_ID });
  datetime(value.createdAt, `${contractPath}.createdAt`);
  enumValue(value.sourceKind, ['legacy-evolution', 'retrospective-candidate', 'manual-import'], `${contractPath}.sourceKind`);
  string(value.sourceOwner, `${contractPath}.sourceOwner`, { max: 500 });
  string(value.sourceRef, `${contractPath}.sourceRef`, { max: 1000 });
  rejectAbsolutePathLike(value.sourceRef, `${contractPath}.sourceRef`);
  string(value.sourceDigest, `${contractPath}.sourceDigest`, { max: 71, pattern: DIGEST });
  enumValue(value.status, MIGRATION_RECEIPT_STATES, `${contractPath}.status`);
  validateIdList(value.importedSignalIds, `${contractPath}.importedSignalIds`);
  validateIdList(value.skippedSignalIds, `${contractPath}.skippedSignalIds`);
  numberValue(value.previousRevision, `${contractPath}.previousRevision`, { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true });
  numberValue(value.nextRevision, `${contractPath}.nextRevision`, { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true });
  string(value.rollbackRef, `${contractPath}.rollbackRef`, { max: 1000 });
  rejectAbsolutePathLike(value.rollbackRef, `${contractPath}.rollbackRef`);
  booleanValue(value.candidateOnly, `${contractPath}.candidateOnly`);
  if (!value.candidateOnly) fail('migration-receipt-must-remain-candidate-only', `${contractPath}.candidateOnly`);
  if (value.status === 'applied' && value.nextRevision <= value.previousRevision) {
    fail('applied-migration-without-revision-advance', `${contractPath}.nextRevision`);
  }
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}

export function emptyGrowthState(now = '1970-01-01T00:00:00.000Z') {
  return {
    schemaVersion: GROWTH_STATE_SCHEMA_VERSION,
    observations: [], episodes: [], learningCandidates: [],
    revision: 0,
    updatedAt: now,
    signals: [],
    cycles: [],
    migrationReceipts: [],
  };
}

export function assertGrowthState(value, contractPath = '$') {
  const v2 = value?.schemaVersion === GROWTH_STATE_SCHEMA_VERSION;
  const outcomeFields = v2 ? ['observations','episodes','learningCandidates'] : [];
  exact(value, ['schemaVersion', 'revision', 'updatedAt', 'signals', 'cycles', 'migrationReceipts', ...outcomeFields], ['schemaVersion', 'revision', 'updatedAt', 'signals', 'cycles', 'migrationReceipts', ...outcomeFields], contractPath);
  if (!v2 && value.schemaVersion !== INTELLIGENCE_GROWTH_SCHEMA_VERSION) {
    fail('schema-version', `${contractPath}.schemaVersion`);
  }
  numberValue(value.revision, `${contractPath}.revision`, { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true });
  datetime(value.updatedAt, `${contractPath}.updatedAt`);
  array(value.signals, `${contractPath}.signals`, { max: 4096 })
    .forEach((entry, index) => assertGrowthSignal(entry, `${contractPath}.signals[${index}]`));
  array(value.cycles, `${contractPath}.cycles`, { max: 2048 })
    .forEach((entry, index) => assertGrowthCycle(entry, `${contractPath}.cycles[${index}]`));
  array(value.migrationReceipts, `${contractPath}.migrationReceipts`, { max: 2048 })
    .forEach((entry, index) => assertMigrationReceipt(entry, `${contractPath}.migrationReceipts[${index}]`));

  if (v2) {
    if(value.cycles.some(c=>c.schemaVersion!==2))fail('v2-state-with-legacy-cycle',contractPath);
    array(value.observations, `${contractPath}.observations`, { max:4096 }).forEach((o,i)=>assertOutcomeObservation(o, `${contractPath}.observations[${i}]`));
    array(value.episodes, `${contractPath}.episodes`, { max:2048 }).forEach((e,i)=>assertExperienceEpisode(e, `${contractPath}.episodes[${i}]`));
    array(value.learningCandidates, `${contractPath}.learningCandidates`, { max:2048 }).forEach((c,i)=>assertLearningCandidate(c, `${contractPath}.learningCandidates[${i}]`));
    assertOutcomeStateBindings(value, contractPath);
  } else if (value.cycles.some(c=>c.schemaVersion !== 1)) fail('legacy-state-with-v2-cycle', contractPath);
  const ids = [
    ...(v2 ? [...value.observations.map(o=>o.observationId), ...value.episodes.map(e=>e.episodeId), ...value.learningCandidates.map(c=>c.candidateId)] : []),
    ...value.signals.map((entry) => entry.signalId),
    ...value.cycles.map((entry) => entry.cycleId),
    ...value.migrationReceipts.map((entry) => entry.receiptId),
  ];
  if (new Set(ids).size !== ids.length) fail('duplicate-growth-record-id', contractPath);

  const signalIds = new Set(value.signals.map((entry) => entry.signalId));
  for (const cycle of value.cycles) {
    for (const signalId of cycle.signalIds) {
      if (!signalIds.has(signalId)) fail('growth-cycle-missing-signal', `${contractPath}.cycles`);
    }
  }
  const openProblems = value.cycles
    .filter((entry) => ['open', 'observing'].includes(entry.state))
    .map((entry) => entry.problemKey);
  if (new Set(openProblems).size !== openProblems.length) {
    fail('duplicate-open-problem-cycle', `${contractPath}.cycles`);
  }
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}

export function growthRecordId(prefix, value) {
  return `${prefix}-${intelligenceDigest(value).slice(7, 23)}`;
}

// Reads upgrade only in memory. A changed explicit mutation persists the v2
// envelope under the existing writer; an idempotent operation does not write.
export function upgradeGrowthState(value) {
  assertGrowthState(value);
  if (value.schemaVersion === GROWTH_STATE_SCHEMA_VERSION) return structuredClone(value);
  const state = structuredClone(value);
  state.schemaVersion = GROWTH_STATE_SCHEMA_VERSION;
  state.observations = []; state.episodes = []; state.learningCandidates = [];
  state.cycles = state.cycles.map(c => ({...c, schemaVersion:2, outcomeObservationId:'',outcomeClassification:'',lessonKey:'',episodeId:''}));
  return assertGrowthState(state);
}
