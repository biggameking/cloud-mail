import crypto from 'node:crypto';

import {
  isRecord,
  nonNegativeInteger,
  optionalGoalText,
  requiredGoalText,
} from './contract.mjs';

export const STRICT_CLAIM_SCHEMA_VERSION = 1;
export const STRICT_GATE_ACTOR_ID = 'devrules-goal-gate-v2';
export const STRICT_CLAIM_CRITICALITIES = Object.freeze(['critical', 'required']);
export const STRICT_EVIDENCE_MODALITIES = Object.freeze([
  'test',
  'static-analysis',
  'runtime-observation',
  'interaction',
  'capture',
  'visual-diff',
  'accessibility',
  'provider-readback',
  'manual-observation',
]);
export const STRICT_OBSERVATION_STATUSES = Object.freeze(['pass', 'fail', 'not-observed']);

const CLAIM_KEYS = Object.freeze([
  'criterionId', 'statement', 'criticality', 'requiredModalities', 'dependencies', 'bindings', 'freshness', 'digest',
]);
const DEPENDENCY_KEYS = Object.freeze(['kind', 'value', 'match']);
const BINDING_KEYS = Object.freeze(['project', 'revision', 'candidate', 'environment', 'externalState']);
const FRESHNESS_KEYS = Object.freeze(['mode', 'maxAgeSeconds']);
const ACTOR_KEYS = Object.freeze(['role', 'actorId', 'contextId']);
const ARTIFACT_KEYS = Object.freeze(['kind', 'locator', 'digest']);
const RECEIPT_KEYS = Object.freeze([
  'receiptId', 'criterionId', 'status', 'modality', 'summary', 'bindings', 'artifact', 'producer', 'observedAt',
]);
const VERDICT_KEYS = Object.freeze([
  'criterionId', 'status', 'summary', 'receiptIds', 'counterevidenceReceiptIds', 'evaluator', 'evaluatedAt', 'current',
]);
const IMPACT_KEYS = Object.freeze(['mode', 'paths', 'identities']);
const ROUND_KEYS = Object.freeze(['roundId', 'sequence', 'status', 'roleRuns', 'candidate', 'gate', 'usageTokens', 'recordedAt']);
const ROLE_RUN_KEYS = Object.freeze(['role', 'actorId', 'contextId', 'runId', 'runDigest']);
const CANDIDATE_KEYS = Object.freeze(['mode', 'identity', 'patchDigest', 'changedPaths']);
const ROUND_GATE_KEYS = Object.freeze(['actorId', 'contextId', 'ok', 'reason', 'digest']);
const PROMOTION_KEYS = Object.freeze([
  'roundId', 'candidateIdentity', 'patchDigest', 'changedPaths', 'repositoryDigest', 'producer', 'promotedAt',
]);

function assertExactKeys(value, allowed, label) {
  if (!isRecord(value)) throw new Error(`${label} must be an object`);
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`${label} contains unsupported field(s): ${unknown.sort().join(', ')}`);
}

function uniqueStrings(value, label, { maximum = 64, itemLength = 500 } = {}) {
  if (!Array.isArray(value) || value.length > maximum) throw new Error(`${label} must be an array of at most ${maximum} strings`);
  const normalized = value.map((item, index) => requiredGoalText(item, `${label}[${index}]`, itemLength));
  if (new Set(normalized).size !== normalized.length) throw new Error(`${label} must not contain duplicates`);
  return normalized;
}

function normalizePath(value, label) {
  const path = requiredGoalText(value, label, 1000).replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '');
  if (!path || path === '.' || path.startsWith('/') || /^[A-Za-z]:\//.test(path) || path.includes('\0')) {
    throw new Error(`${label} must be a non-root repository-relative path`);
  }
  const segments = path.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`${label} must not escape or contain empty path segments`);
  }
  return path;
}

function normalizeBindings(value, label) {
  assertExactKeys(value, BINDING_KEYS, label);
  return {
    project: requiredGoalText(value.project, `${label}.project`, 500),
    revision: requiredGoalText(value.revision, `${label}.revision`, 500),
    candidate: requiredGoalText(value.candidate, `${label}.candidate`, 500),
    environment: requiredGoalText(value.environment, `${label}.environment`, 500),
    externalState: optionalGoalText(value.externalState, `${label}.externalState`, 500),
  };
}

function normalizeActor(value, role, label) {
  assertExactKeys(value, ACTOR_KEYS, label);
  if (value.role !== role) throw new Error(`${label}.role must be ${role}`);
  return {
    role,
    actorId: requiredGoalText(value.actorId, `${label}.actorId`, 300),
    contextId: requiredGoalText(value.contextId, `${label}.contextId`, 300),
  };
}

function normalizeArtifact(value, label) {
  assertExactKeys(value, ARTIFACT_KEYS, label);
  const digest = requiredGoalText(value.digest, `${label}.digest`, 100).toLowerCase();
  if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`${label}.digest must be one sha256 digest`);
  return {
    kind: requiredGoalText(value.kind, `${label}.kind`, 100),
    locator: requiredGoalText(value.locator, `${label}.locator`, 2000),
    digest,
  };
}

function normalizeFreshness(value, label) {
  assertExactKeys(value, FRESHNESS_KEYS, label);
  if (!['immutable', 'revision-bound', 'mutable-readback'].includes(value.mode)) {
    throw new Error(`${label}.mode is unsupported`);
  }
  const maxAgeSeconds = value.maxAgeSeconds === null || value.maxAgeSeconds === undefined
    ? null
    : nonNegativeInteger(value.maxAgeSeconds, `${label}.maxAgeSeconds`);
  if (value.mode === 'mutable-readback' && (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds <= 0)) {
    throw new Error(`${label}.maxAgeSeconds must be positive for mutable-readback`);
  }
  if (value.mode !== 'mutable-readback' && maxAgeSeconds !== null) {
    throw new Error(`${label}.maxAgeSeconds must be null unless mode is mutable-readback`);
  }
  return { mode: value.mode, maxAgeSeconds };
}

function normalizeDependency(value, label) {
  assertExactKeys(value, DEPENDENCY_KEYS, label);
  if (!['path', 'identity'].includes(value.kind)) throw new Error(`${label}.kind is unsupported`);
  const match = value.match || 'exact';
  if (value.kind === 'identity' && match !== 'exact') throw new Error(`${label}.match must be exact for identities`);
  if (value.kind === 'path' && !['exact', 'prefix'].includes(match)) throw new Error(`${label}.match is unsupported`);
  return {
    kind: value.kind,
    value: value.kind === 'path'
      ? normalizePath(value.value, `${label}.value`)
      : requiredGoalText(value.value, `${label}.value`, 500),
    match,
  };
}

function canonicalDigest(value) {
  function canonical(current) {
    if (Array.isArray(current)) return current.map(canonical);
    if (!isRecord(current)) return current;
    return Object.fromEntries(Object.keys(current).sort().map((key) => [key, canonical(current[key])]));
  }
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

function requiredDigest(value, label, { allowEmpty = false } = {}) {
  const digest = allowEmpty && (value === '' || value === undefined)
    ? ''
    : requiredGoalText(value, label, 100).toLowerCase();
  if (digest && !/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`${label} must be one sha256 digest`);
  return digest;
}

export function normalizeStrictClaimContract(value, label = 'strict claim') {
  assertExactKeys(value, CLAIM_KEYS, label);
  const requiredModalities = uniqueStrings(value.requiredModalities, `${label}.requiredModalities`, { maximum: 12, itemLength: 100 });
  if (!requiredModalities.length || requiredModalities.some((item) => !STRICT_EVIDENCE_MODALITIES.includes(item))) {
    throw new Error(`${label}.requiredModalities must contain supported modalities`);
  }
  if (!Array.isArray(value.dependencies) || !value.dependencies.length || value.dependencies.length > 64) {
    throw new Error(`${label}.dependencies must contain 1-64 dependency scopes`);
  }
  const dependencies = value.dependencies.map((dependency, index) => normalizeDependency(dependency, `${label}.dependencies[${index}]`));
  const dependencyKeys = dependencies.map((dependency) => JSON.stringify(dependency));
  if (new Set(dependencyKeys).size !== dependencyKeys.length) throw new Error(`${label}.dependencies must not contain duplicates`);
  if (!STRICT_CLAIM_CRITICALITIES.includes(value.criticality)) throw new Error(`${label}.criticality is unsupported`);
  const contract = {
    criterionId: requiredGoalText(value.criterionId, `${label}.criterionId`, 100),
    statement: requiredGoalText(value.statement, `${label}.statement`, 1000),
    criticality: value.criticality,
    requiredModalities,
    dependencies,
    bindings: normalizeBindings(value.bindings, `${label}.bindings`),
    freshness: normalizeFreshness(value.freshness, `${label}.freshness`),
  };
  const digest = canonicalDigest(contract);
  if (value.digest !== undefined && value.digest !== digest) throw new Error(`${label}.digest is invalid`);
  return Object.freeze({ ...contract, digest });
}

export function normalizeStrictClaimContracts(goal, values) {
  if (!goal) throw new Error('no goal exists');
  if (!Array.isArray(values) || values.length !== goal.acceptanceCriteria.length) {
    throw new Error('strict claims must cover every acceptance criterion exactly once');
  }
  const criteria = new Map(goal.acceptanceCriteria.map((criterion) => [criterion.id, criterion]));
  const claims = values.map((value, index) => normalizeStrictClaimContract(value, `strictClaims[${index}]`));
  if (new Set(claims.map(({ criterionId }) => criterionId)).size !== claims.length) {
    throw new Error('strict claims must not repeat a criterion');
  }
  for (const claim of claims) {
    const criterion = criteria.get(claim.criterionId);
    if (!criterion) throw new Error(`strict claim references unknown criterion: ${claim.criterionId}`);
    if (criterion.text !== claim.statement) throw new Error(`strict claim statement must match ${claim.criterionId}`);
  }
  return claims;
}

export function normalizeStrictGateActor(value) {
  const actor = normalizeActor(value, 'gate', 'gateActor');
  if (actor.actorId !== STRICT_GATE_ACTOR_ID) throw new Error(`gateActor.actorId must be ${STRICT_GATE_ACTOR_ID}`);
  return actor;
}

export function normalizeStrictReceipt(value, label = 'strict receipt') {
  assertExactKeys(value, RECEIPT_KEYS, label);
  if (!STRICT_OBSERVATION_STATUSES.includes(value.status)) throw new Error(`${label}.status is unsupported`);
  if (!STRICT_EVIDENCE_MODALITIES.includes(value.modality)) throw new Error(`${label}.modality is unsupported`);
  return Object.freeze({
    receiptId: requiredGoalText(value.receiptId, `${label}.receiptId`, 300),
    criterionId: requiredGoalText(value.criterionId, `${label}.criterionId`, 100),
    status: value.status,
    modality: value.modality,
    summary: requiredGoalText(value.summary, `${label}.summary`, 1000),
    bindings: normalizeBindings(value.bindings, `${label}.bindings`),
    artifact: normalizeArtifact(value.artifact, `${label}.artifact`),
    producer: normalizeActor(value.producer, 'producer', `${label}.producer`),
    observedAt: nonNegativeInteger(value.observedAt, `${label}.observedAt`),
  });
}

export function normalizeStrictVerdict(value, label = 'strict verdict') {
  assertExactKeys(value, VERDICT_KEYS, label);
  if (!STRICT_OBSERVATION_STATUSES.includes(value.status)) throw new Error(`${label}.status is unsupported`);
  return Object.freeze({
    criterionId: requiredGoalText(value.criterionId, `${label}.criterionId`, 100),
    status: value.status,
    summary: requiredGoalText(value.summary, `${label}.summary`, 1000),
    receiptIds: uniqueStrings(value.receiptIds, `${label}.receiptIds`, { maximum: 64, itemLength: 300 }),
    counterevidenceReceiptIds: uniqueStrings(value.counterevidenceReceiptIds, `${label}.counterevidenceReceiptIds`, { maximum: 64, itemLength: 300 }),
    evaluator: normalizeActor(value.evaluator, 'evaluator', `${label}.evaluator`),
    evaluatedAt: nonNegativeInteger(value.evaluatedAt, `${label}.evaluatedAt`),
    current: value.current === true,
  });
}

export function normalizeStrictImpact(value) {
  assertExactKeys(value, IMPACT_KEYS, 'strict evidence impact');
  if (!['known', 'unknown'].includes(value.mode)) throw new Error('strict evidence impact.mode is unsupported');
  const paths = uniqueStrings(value.paths || [], 'strict evidence impact.paths', { maximum: 256, itemLength: 1000 })
    .map((item, index) => normalizePath(item, `strict evidence impact.paths[${index}]`));
  const identities = uniqueStrings(value.identities || [], 'strict evidence impact.identities', { maximum: 256, itemLength: 500 });
  if (value.mode === 'unknown' && (paths.length || identities.length)) throw new Error('unknown impact cannot claim known paths or identities');
  if (value.mode === 'known' && !paths.length && !identities.length) throw new Error('known impact requires a path or identity');
  return Object.freeze({ mode: value.mode, paths, identities });
}

export function normalizeStrictRoundRecord(value, label = 'strict round') {
  assertExactKeys(value, ROUND_KEYS, label);
  if (!['continue', 'candidate-accepted', 'complete-eligible', 'waiting', 'blocked', 'failed'].includes(value.status)) {
    throw new Error(`${label}.status is unsupported`);
  }
  if (!Array.isArray(value.roleRuns) || !value.roleRuns.length || value.roleRuns.length > 3) {
    throw new Error(`${label}.roleRuns must contain 1-3 role runs`);
  }
  const roleRuns = value.roleRuns.map((roleRun, index) => {
    const roleLabel = `${label}.roleRuns[${index}]`;
    assertExactKeys(roleRun, ROLE_RUN_KEYS, roleLabel);
    if (!['manager', 'executor', 'evaluator'].includes(roleRun.role)) throw new Error(`${roleLabel}.role is unsupported`);
    const runId = requiredGoalText(roleRun.runId, `${roleLabel}.runId`, 100);
    if (!/^orch-run-[0-9a-f]{24}$/.test(runId)) throw new Error(`${roleLabel}.runId is invalid`);
    return {
      role: roleRun.role,
      actorId: requiredGoalText(roleRun.actorId, `${roleLabel}.actorId`, 300),
      contextId: requiredGoalText(roleRun.contextId, `${roleLabel}.contextId`, 300),
      runId,
      runDigest: requiredDigest(roleRun.runDigest, `${roleLabel}.runDigest`),
    };
  });
  if (new Set(roleRuns.map(({ role }) => role)).size !== roleRuns.length) throw new Error(`${label}.roleRuns must not repeat a role`);
  if (new Set(roleRuns.map(({ actorId }) => actorId)).size !== roleRuns.length) throw new Error(`${label}.roleRuns actor IDs must be separated`);
  if (new Set(roleRuns.map(({ contextId }) => contextId)).size !== roleRuns.length) throw new Error(`${label}.roleRuns context IDs must be fresh`);
  assertExactKeys(value.candidate, CANDIDATE_KEYS, `${label}.candidate`);
  if (!['none', 'current-repository', 'isolated-patch'].includes(value.candidate.mode)) throw new Error(`${label}.candidate.mode is unsupported`);
  const changedPaths = uniqueStrings(value.candidate.changedPaths || [], `${label}.candidate.changedPaths`, { maximum: 256, itemLength: 1000 })
    .map((item, index) => normalizePath(item, `${label}.candidate.changedPaths[${index}]`));
  const candidate = {
    mode: value.candidate.mode,
    identity: value.candidate.mode === 'none' ? '' : requiredGoalText(value.candidate.identity, `${label}.candidate.identity`, 500),
    patchDigest: requiredDigest(value.candidate.patchDigest, `${label}.candidate.patchDigest`, { allowEmpty: true }),
    changedPaths,
  };
  if (candidate.mode === 'isolated-patch' && !candidate.patchDigest) throw new Error(`${label}.candidate.patchDigest is required for isolated-patch`);
  if (candidate.mode === 'none' && (candidate.identity || candidate.patchDigest || candidate.changedPaths.length)) {
    throw new Error(`${label}.candidate none mode cannot carry candidate evidence`);
  }
  assertExactKeys(value.gate, ROUND_GATE_KEYS, `${label}.gate`);
  const gate = {
    actorId: requiredGoalText(value.gate.actorId, `${label}.gate.actorId`, 300),
    contextId: requiredGoalText(value.gate.contextId, `${label}.gate.contextId`, 300),
    ok: value.gate.ok === true,
    reason: requiredGoalText(value.gate.reason, `${label}.gate.reason`, 1000),
    digest: requiredDigest(value.gate.digest, `${label}.gate.digest`),
  };
  if (roleRuns.some(({ actorId }) => actorId === gate.actorId) || roleRuns.some(({ contextId }) => contextId === gate.contextId)) {
    throw new Error(`${label} gate must not alias a model role`);
  }
  return Object.freeze({
    roundId: requiredGoalText(value.roundId, `${label}.roundId`, 200),
    sequence: nonNegativeInteger(value.sequence, `${label}.sequence`),
    status: value.status,
    roleRuns,
    candidate,
    gate,
    usageTokens: nonNegativeInteger(value.usageTokens, `${label}.usageTokens`),
    recordedAt: nonNegativeInteger(value.recordedAt, `${label}.recordedAt`),
  });
}

export function normalizeStrictCandidatePromotion(value, label = 'strict candidate promotion') {
  assertExactKeys(value, PROMOTION_KEYS, label);
  const changedPaths = uniqueStrings(value.changedPaths || [], `${label}.changedPaths`, { maximum: 256, itemLength: 1000 })
    .map((item, index) => normalizePath(item, `${label}.changedPaths[${index}]`));
  return Object.freeze({
    roundId: requiredGoalText(value.roundId, `${label}.roundId`, 200),
    candidateIdentity: requiredGoalText(value.candidateIdentity, `${label}.candidateIdentity`, 500),
    patchDigest: requiredDigest(value.patchDigest, `${label}.patchDigest`),
    changedPaths,
    repositoryDigest: requiredDigest(value.repositoryDigest, `${label}.repositoryDigest`),
    producer: normalizeActor(value.producer, 'producer', `${label}.producer`),
    promotedAt: nonNegativeInteger(value.promotedAt, `${label}.promotedAt`),
  });
}

function pathDependencyMatches(dependency, changedPath) {
  if (dependency.match === 'exact') return dependency.value === changedPath;
  return changedPath === dependency.value || changedPath.startsWith(`${dependency.value}/`);
}

export function strictInvalidatedCriterionIds(strict, impactValue) {
  if (!strict) return [];
  const impact = normalizeStrictImpact(impactValue);
  const claims = Object.values(strict.contractsByCriterion || {});
  if (impact.mode === 'unknown') return claims.map(({ criterionId }) => criterionId).sort();
  const pathSet = impact.paths;
  const identitySet = new Set(impact.identities);
  return claims.filter((claim) => claim.dependencies.some((dependency) => (
    dependency.kind === 'identity'
      ? identitySet.has(dependency.value)
      : pathSet.some((changedPath) => pathDependencyMatches(dependency, changedPath))
  ))).map(({ criterionId }) => criterionId).sort();
}

export function strictReceiptIsCurrent(strict, receipt, at) {
  const invalidatedAt = strict.invalidatedAtByCriterion?.[receipt.criterionId] || strict.contractRegisteredAt;
  if (receipt.observedAt < invalidatedAt) return false;
  const claim = strict.contractsByCriterion?.[receipt.criterionId];
  if (!claim) return false;
  if (claim.freshness.mode === 'mutable-readback' && at - receipt.observedAt > claim.freshness.maxAgeSeconds) return false;
  return true;
}

export function strictBindingsMatch(left, right) {
  return BINDING_KEYS.every((key) => left[key] === right[key]);
}

export function evaluateStrictGoalCompletion(state, { at = state.goal?.updatedAt || 0 } = {}) {
  if (!state.goal || !state.strict) return { ok: false, missing: [], stale: [], failed: [], reason: 'strict claims are not registered' };
  const missing = [];
  const stale = [];
  const failed = [];
  const details = {};
  for (const criterion of state.goal.acceptanceCriteria) {
    const claim = state.strict.contractsByCriterion[criterion.id];
    const verdict = state.strict.verdictsByCriterion[criterion.id];
    const issues = [];
    if (!claim || !verdict) {
      missing.push(criterion.id);
      details[criterion.id] = { issues: [!claim ? 'claim-contract-missing' : 'verdict-missing'] };
      continue;
    }
    if (!verdict.current || verdict.evaluatedAt < (state.strict.invalidatedAtByCriterion[criterion.id] || state.strict.contractRegisteredAt)) {
      stale.push(criterion.id);
      issues.push('verdict-stale');
    }
    const cited = verdict.receiptIds.map((receiptId) => state.strict.receiptsById[receiptId]).filter(Boolean);
    const unknownReceiptIds = verdict.receiptIds.filter((receiptId) => !state.strict.receiptsById[receiptId]);
    if (unknownReceiptIds.length) issues.push('receipt-missing');
    const currentReceipts = Object.values(state.strict.receiptsById).filter((receipt) => (
      receipt.criterionId === criterion.id && strictReceiptIsCurrent(state.strict, receipt, at)
    ));
    const currentNegative = currentReceipts.filter((receipt) => receipt.status !== 'pass');
    if (currentNegative.length) issues.push('unresolved-counterevidence');
    if (verdict.status !== 'pass') issues.push(`verdict-${verdict.status}`);
    if (cited.some((receipt) => receipt.criterionId !== criterion.id)) issues.push('receipt-criterion-mismatch');
    if (cited.some((receipt) => !strictReceiptIsCurrent(state.strict, receipt, at))) issues.push('receipt-stale');
    if (cited.some((receipt) => !strictBindingsMatch(receipt.bindings, claim.bindings))) issues.push('receipt-binding-mismatch');
    const modalities = new Set(cited.filter((receipt) => receipt.status === 'pass').map(({ modality }) => modality));
    if (claim.requiredModalities.some((modality) => !modalities.has(modality))) issues.push('required-modality-missing');
    const producers = new Set(cited.map(({ producer }) => producer.actorId));
    const producerContexts = new Set(cited.map(({ producer }) => producer.contextId));
    if (producers.has(verdict.evaluator.actorId) || producerContexts.has(verdict.evaluator.contextId)) issues.push('producer-evaluator-alias');
    if (verdict.evaluator.actorId === state.strict.gateActor.actorId || verdict.evaluator.contextId === state.strict.gateActor.contextId) {
      issues.push('evaluator-gate-alias');
    }
    const declaredCounterevidence = new Set(verdict.counterevidenceReceiptIds);
    if (currentNegative.some(({ receiptId }) => !declaredCounterevidence.has(receiptId))) issues.push('counterevidence-omitted');
    if (issues.length) failed.push(criterion.id);
    details[criterion.id] = {
      issues,
      citedReceiptIds: verdict.receiptIds,
      currentCounterevidenceReceiptIds: currentNegative.map(({ receiptId }) => receiptId),
    };
  }
  if (state.strict.pendingCandidate) failed.push('candidate-promotion');
  const ok = missing.length === 0 && stale.length === 0 && failed.length === 0;
  return {
    ok,
    missing,
    stale,
    failed,
    details,
    pendingCandidate: state.strict.pendingCandidate ? structuredClone(state.strict.pendingCandidate) : null,
    reason: ok
      ? 'every strict claim has current, identity-bound, role-separated evidence with no unresolved counterevidence'
      : `strict completion rejected (${[
        missing.length ? `missing: ${missing.join(', ')}` : '',
        stale.length ? `stale: ${stale.join(', ')}` : '',
        failed.length ? `failed: ${failed.join(', ')}` : '',
      ].filter(Boolean).join('; ')})`,
  };
}
