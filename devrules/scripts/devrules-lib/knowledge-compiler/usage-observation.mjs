import { digestObject, stableClone, stableJson } from './contract.mjs';
import { validatePrivateCatalogEntry } from './private-catalog.mjs';

export const USAGE_OUTCOMES = Object.freeze([
  'success',
  'partial',
  'failed',
  'aborted',
  'unknown',
]);
export const USAGE_DIMENSION_STATES = Object.freeze([
  'pass',
  'fail',
  'unknown',
  'not-observed',
]);
export const USAGE_FAILURE_CLASSES = Object.freeze([
  'none',
  'routing-miss',
  'stale-source',
  'incorrect-guidance',
  'incomplete-guidance',
  'rights-violation',
  'security-violation',
  'privacy-violation',
  'cost-regression',
  'tool-failure',
  'unknown',
]);

const OUTCOMES = new Set(USAGE_OUTCOMES);
const DIMENSION_STATES = new Set(USAGE_DIMENSION_STATES);
const FAILURE_CLASSES = new Set(USAGE_FAILURE_CLASSES);
const OBSERVATION_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'observationId',
  'observedAt',
  'actor',
  'entryId',
  'entryDigest',
  'candidateId',
  'candidateBundleId',
  'taskFingerprint',
  'outcome',
  'dimensions',
  'userCorrection',
  'cost',
  'failureClass',
  'evidenceRefs',
  'authority',
]);
const DIMENSION_FIELDS = new Set([
  'relevance',
  'correctness',
  'actionability',
  'efficiency',
  'safety',
]);
const CORRECTION_FIELDS = new Set(['state', 'correctionDigest']);
const COST_FIELDS = new Set(['latencyMs', 'inputTokens', 'outputTokens']);
const AUTHORITY_FIELDS = new Set([
  'readRawContent',
  'storePrompt',
  'storeOutput',
  'writeCatalog',
  'mutateCandidate',
  'updateExistingSkill',
  'installSkill',
  'promote',
  'project',
  'publish',
  'network',
  'credentials',
  'globalMutation',
  'productionWrite',
]);
const FALSE_AUTHORITY = Object.freeze(Object.fromEntries(
  [...AUTHORITY_FIELDS].map((key) => [key, false]),
));
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const ACTOR = /^(?:person|role|system):[a-z0-9][a-z0-9._:-]{0,120}$/;
const EVIDENCE = /^(?:artifact|receipt|review|test|repo|sha256|user|observation):[A-Za-z0-9._:/#@-]+$/;
const SECRET = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{16,}\b|\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b|\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i;
const PRIVATE_PATH = /(^|[\s("'`=:\[])(?:\/(?:Users|home|mnt|private|var|tmp|Volumes)\/|[A-Za-z]:\\)/m;
const FORBIDDEN_KEYS = new Set([
  'prompt',
  'query',
  'input',
  'output',
  'rawContent',
  'sourceText',
  'documentText',
  'emailBody',
  'messageBody',
  'cookie',
  'credential',
  'absolutePath',
]);

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exact(value, fields, label, issues) {
  if (!object(value)) {
    issues.push(`${label} must be an object`);
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!fields.has(key)) issues.push(`${label}.${key} is not allowed`);
  }
  return true;
}

function digest(value, label, issues, nullable = false) {
  if (nullable && value === null) return;
  if (!DIGEST.test(String(value || ''))) issues.push(`${label} must be a sha256 digest`);
}

function integer(value, label, issues, max) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    issues.push(`${label} must be a bounded non-negative integer`);
  }
}

function semanticObservation(observation) {
  const copy = stableClone(observation);
  delete copy.observationId;
  return copy;
}

export function usageObservationDigest(observation) {
  return digestObject(semanticObservation(observation));
}

export function validateUsageObservation(observation) {
  const issues = [];
  if (!exact(observation, OBSERVATION_FIELDS, 'usageObservation', issues)) return issues;
  if (observation.schemaVersion !== 1) issues.push('usageObservation.schemaVersion is unsupported');
  if (observation.recordType !== 'devrules-knowledge-usage-observation') {
    issues.push('usageObservation.recordType is unsupported');
  }
  digest(observation.observationId, 'usageObservation.observationId', issues);
  if (
    typeof observation.observedAt !== 'string'
    || observation.observedAt.length > 64
    || !Number.isFinite(Date.parse(observation.observedAt))
  ) {
    issues.push('usageObservation.observedAt is invalid');
  }
  if (!ACTOR.test(String(observation.actor || ''))) issues.push('usageObservation.actor is invalid');
  if (typeof observation.entryId !== 'string' || !observation.entryId.startsWith('private-entry:')) {
    issues.push('usageObservation.entryId is invalid');
  }
  digest(observation.entryDigest, 'usageObservation.entryDigest', issues);
  digest(observation.candidateId, 'usageObservation.candidateId', issues);
  digest(observation.candidateBundleId, 'usageObservation.candidateBundleId', issues);
  digest(observation.taskFingerprint, 'usageObservation.taskFingerprint', issues);
  if (!OUTCOMES.has(observation.outcome)) issues.push('usageObservation.outcome is unsupported');

  if (exact(observation.dimensions, DIMENSION_FIELDS, 'usageObservation.dimensions', issues)) {
    for (const key of DIMENSION_FIELDS) {
      if (!DIMENSION_STATES.has(observation.dimensions[key])) {
        issues.push(`usageObservation.dimensions.${key} is unsupported`);
      }
    }
  }
  if (exact(observation.userCorrection, CORRECTION_FIELDS, 'usageObservation.userCorrection', issues)) {
    if (!['none', 'minor', 'major', 'unknown'].includes(observation.userCorrection.state)) {
      issues.push('usageObservation.userCorrection.state is unsupported');
    }
    digest(
      observation.userCorrection.correctionDigest,
      'usageObservation.userCorrection.correctionDigest',
      issues,
      true,
    );
    if (
      observation.userCorrection.state === 'none'
      && observation.userCorrection.correctionDigest !== null
    ) issues.push('usageObservation.userCorrection none state cannot carry a correction digest');
    if (
      ['minor', 'major'].includes(observation.userCorrection.state)
      && observation.userCorrection.correctionDigest === null
    ) issues.push('a recorded correction requires an irreversible correction digest');
  }
  if (exact(observation.cost, COST_FIELDS, 'usageObservation.cost', issues)) {
    integer(observation.cost.latencyMs, 'usageObservation.cost.latencyMs', issues, 24 * 60 * 60 * 1000);
    integer(observation.cost.inputTokens, 'usageObservation.cost.inputTokens', issues, 1000000000);
    integer(observation.cost.outputTokens, 'usageObservation.cost.outputTokens', issues, 1000000000);
  }
  if (!FAILURE_CLASSES.has(observation.failureClass)) {
    issues.push('usageObservation.failureClass is unsupported');
  }
  if (observation.outcome === 'success' && observation.failureClass !== 'none') {
    issues.push('successful usage cannot claim a failure class');
  }
  if (observation.outcome === 'failed' && observation.failureClass === 'none') {
    issues.push('failed usage requires a failure class');
  }
  if (
    observation.outcome === 'success'
    && object(observation.dimensions)
    && Object.values(observation.dimensions).includes('fail')
  ) issues.push('successful usage cannot contain a failed dimension');
  if (
    observation.outcome === 'success'
    && object(observation.userCorrection)
    && observation.userCorrection.state !== 'none'
  ) issues.push('successful usage cannot claim a correction');
  if (
    !Array.isArray(observation.evidenceRefs)
    || observation.evidenceRefs.length < 1
    || observation.evidenceRefs.length > 64
    || new Set(observation.evidenceRefs).size !== observation.evidenceRefs.length
    || observation.evidenceRefs.some((entry) => (
      typeof entry !== 'string'
      || entry.length > 500
      || !EVIDENCE.test(entry)
      || SECRET.test(entry)
      || PRIVATE_PATH.test(entry)
    ))
  ) issues.push('usageObservation.evidenceRefs is invalid');
  if (
    Array.isArray(observation.evidenceRefs)
    && stableJson(observation.evidenceRefs) !== stableJson([...observation.evidenceRefs].sort())
  ) issues.push('usageObservation.evidenceRefs must be sorted');
  if (exact(observation.authority, AUTHORITY_FIELDS, 'usageObservation.authority', issues)) {
    for (const key of AUTHORITY_FIELDS) {
      if (observation.authority[key] !== false) {
        issues.push(`usageObservation.authority.${key} must be false`);
      }
    }
  }
  if (observation.observationId !== usageObservationDigest(observation)) {
    issues.push('usageObservation.observationId is stale or invalid');
  }
  const serialized = JSON.stringify(observation);
  for (const key of FORBIDDEN_KEYS) {
    if (serialized.includes(`"${key}"`)) issues.push(`usageObservation may not contain ${key}`);
  }
  if (SECRET.test(serialized) || PRIVATE_PATH.test(serialized)) {
    issues.push('usageObservation contains secret or private-path data');
  }
  return [...new Set(issues)];
}

export function createUsageObservation({
  entry,
  observedAt,
  actor,
  taskFingerprint,
  outcome,
  dimensions,
  userCorrection = { state: 'unknown', correctionDigest: null },
  cost = { latencyMs: 0, inputTokens: 0, outputTokens: 0 },
  failureClass = 'unknown',
  evidenceRefs,
} = {}) {
  const entryIssues = validatePrivateCatalogEntry(entry);
  if (entryIssues.length) throw new Error(`invalid private entry:\n- ${entryIssues.join('\n- ')}`);
  if (!entry.candidateId || !entry.candidateBundleId) {
    throw new Error('usage observation requires a candidate-bound private entry');
  }
  const observation = {
    schemaVersion: 1,
    recordType: 'devrules-knowledge-usage-observation',
    observedAt,
    actor,
    entryId: entry.entryId,
    entryDigest: entry.recordDigest,
    candidateId: entry.candidateId,
    candidateBundleId: entry.candidateBundleId,
    taskFingerprint,
    outcome,
    dimensions: stableClone(dimensions),
    userCorrection: stableClone(userCorrection),
    cost: stableClone(cost),
    failureClass,
    evidenceRefs: [...new Set(evidenceRefs || [])].sort(),
    authority: { ...FALSE_AUTHORITY },
  };
  observation.observationId = usageObservationDigest(observation);
  const issues = validateUsageObservation(observation);
  if (issues.length) throw new Error(`invalid usage observation:\n- ${issues.join('\n- ')}`);
  return Object.freeze(stableClone(observation));
}
