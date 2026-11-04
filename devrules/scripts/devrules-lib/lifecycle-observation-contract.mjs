export const LIFECYCLE_OBSERVATION_SCHEMA_VERSION = 1;

export const LIFECYCLE_MATERIAL_KINDS = new Set([
  'project-truth',
  'repository-guidance',
  'product-plan',
  'git',
  'agent-thread',
  'lifecycle-handoff',
  'verification-evidence',
  'other',
]);

export const LIFECYCLE_RECOVERY_OUTCOMES = new Set(['clear', 'partial', 'unclear']);
export const LIFECYCLE_NEXT_ACTION_OUTCOMES = new Set(['followed', 'corrected', 'not-applicable']);
export const LIFECYCLE_CONTINUATION_OUTCOMES = new Set(['resumed', 'blocked', 'completed']);
export const LIFECYCLE_OBSERVED_FRICTIONS = new Set([
  'missing-project-truth',
  'missing-phase',
  'missing-completion-boundary',
  'unclear-owner',
  'phase-conflict',
  'initiative-ambiguity',
  'repeated-question',
  'duplicate-dispatch',
  'wrong-continuation',
  'other',
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringsIn(values, allowed) {
  return Array.isArray(values)
    && values.every((value) => typeof value === 'string' && allowed.has(value));
}

function boundedInteger(value, max = 1000) {
  return Number.isInteger(value) && value >= 0 && value <= max;
}

function validRecovery(value) {
  if (!isObject(value) || !boundedInteger(value.durationMs, Number.MAX_SAFE_INTEGER)) return false;
  try {
    const { durationMs: _durationMs, ...input } = value;
    return JSON.stringify(normalizeLifecycleRecoveryResult(input)) === JSON.stringify(input);
  } catch {
    return false;
  }
}

export function normalizeLifecycleRecoveryResult(input = {}) {
  const materialKinds = [...new Set(input.materialKinds || [])].sort();
  const observedFrictions = [...new Set(input.observedFrictions || [])].sort();
  if (!stringsIn(materialKinds, LIFECYCLE_MATERIAL_KINDS)) {
    throw new Error(`materialKinds must use: ${[...LIFECYCLE_MATERIAL_KINDS].join(', ')}`);
  }
  if (!stringsIn(observedFrictions, LIFECYCLE_OBSERVED_FRICTIONS)) {
    throw new Error(`observedFrictions must use: ${[...LIFECYCLE_OBSERVED_FRICTIONS].join(', ')}`);
  }
  const materialCount = Number(input.materialCount);
  const clarificationCount = Number(input.clarificationCount);
  const repeatedQuestionCount = Number(input.repeatedQuestionCount);
  if (!boundedInteger(materialCount) || materialCount < materialKinds.length) {
    throw new Error('materialCount must be a non-negative integer at least as large as materialKinds');
  }
  if (!boundedInteger(clarificationCount, 100)) {
    throw new Error('clarificationCount must be an integer from 0 to 100');
  }
  if (!boundedInteger(repeatedQuestionCount, 100)) {
    throw new Error('repeatedQuestionCount must be an integer from 0 to 100');
  }
  const recoveryOutcome = String(input.recoveryOutcome || '');
  const nextActionOutcome = String(input.nextActionOutcome || '');
  const continuationOutcome = String(input.continuationOutcome || '');
  if (!LIFECYCLE_RECOVERY_OUTCOMES.has(recoveryOutcome)) {
    throw new Error(`recoveryOutcome must use: ${[...LIFECYCLE_RECOVERY_OUTCOMES].join(', ')}`);
  }
  if (!LIFECYCLE_NEXT_ACTION_OUTCOMES.has(nextActionOutcome)) {
    throw new Error(`nextActionOutcome must use: ${[...LIFECYCLE_NEXT_ACTION_OUTCOMES].join(', ')}`);
  }
  if (!LIFECYCLE_CONTINUATION_OUTCOMES.has(continuationOutcome)) {
    throw new Error(`continuationOutcome must use: ${[...LIFECYCLE_CONTINUATION_OUTCOMES].join(', ')}`);
  }
  return {
    materialCount,
    materialKinds,
    clarificationCount,
    repeatedQuestionCount,
    recoveryOutcome,
    nextActionOutcome,
    continuationOutcome,
    observedFrictions,
  };
}

export function validLifecycleObservation(value) {
  return isObject(value)
    && value.schemaVersion === LIFECYCLE_OBSERVATION_SCHEMA_VERSION
    && value.recordType === 'devrules-lifecycle-observation'
    && /^lifecycle-observation-[a-f0-9]{20}$/.test(value.observationId || '')
    && /^project-[a-f0-9]{16}$/.test(value.repoRef || '')
    && (/^\d+\.\d+\.\d+$/.test(value.devrulesVersion || '') || value.devrulesVersion === 'unknown')
    && Number.isFinite(Date.parse(value.startedAt || ''))
    && (value.finishedAt === '' || Number.isFinite(Date.parse(value.finishedAt || '')))
    && boundedInteger(value.overviewDurationMs, Number.MAX_SAFE_INTEGER)
    && isObject(value.overview)
    && typeof value.overview.status === 'string'
    && typeof value.overview.state === 'string'
    && Array.isArray(value.overview.sourceStatuses)
    && value.overview.sourceStatuses.every((item) => (
      isObject(item) && typeof item.id === 'string' && typeof item.status === 'string'
    ))
    && Array.isArray(value.overview.conflictKinds)
    && Array.isArray(value.overview.waitingKinds)
    && Array.isArray(value.overview.nextActionKinds)
    && Array.isArray(value.overview.flowSignalKinds)
    && Array.isArray(value.automaticFrictions)
    && ((value.recovery === null && value.finishedAt === '')
      || (validRecovery(value.recovery) && value.finishedAt !== ''));
}
