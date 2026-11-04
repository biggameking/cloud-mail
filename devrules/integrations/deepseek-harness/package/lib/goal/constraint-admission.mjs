import crypto from 'node:crypto';

export const GOAL_CONSTRAINT_POLICY_SCHEMA_VERSION = 1;
export const GOAL_CRITERION_SOURCES = Object.freeze([
  'user', 'repository', 'platform', 'safety', 'agent-inferred', 'legacy',
]);
export const GOAL_CRITERION_OBLIGATIONS = Object.freeze(['required', 'conditional', 'advisory']);
export const GOAL_CRITERION_APPLICABILITY = Object.freeze(['current', 'downstream', 'unavailable', 'not-applicable']);
export const GOAL_CRITERION_VERIFICATION = Object.freeze(['direct', 'proxy', 'deferred', 'none']);
export const GOAL_CRITERION_ACTOR_KINDS = Object.freeze([
  'none', 'agent-role', 'workflow-role', 'fictional-role', 'human', 'external-organization', 'platform',
]);
export const GOAL_AUTHORITY_CLASSES = Object.freeze([
  'none', 'production', 'public-release', 'destructive', 'financial', 'credential', 'legal',
  'privacy', 'external-contact', 'material-product', 'ambiguous-target', 'technical-permission',
]);

const BLOCKING_SOURCES = new Set(['user', 'repository', 'platform', 'safety', 'legacy']);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value, label, max = 1000, { optional = false } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (optional) return '';
    throw new Error(`${label} is required`);
  }
  const normalized = String(value).trim();
  if (normalized.length > max) throw new Error(`${label} exceeds ${max} characters`);
  return normalized;
}

function enumValue(value, allowed, fallback, label) {
  const candidate = value === undefined || value === null || value === '' ? fallback : String(value);
  if (!allowed.includes(candidate)) throw new Error(`${label} is unsupported: ${candidate}`);
  return candidate;
}

function bool(value, fallback) {
  if (value !== undefined && typeof value !== 'boolean') throw new Error('blocking must be a boolean');
  return value === undefined ? fallback : value;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}

export function goalConstraintPolicyDigest(policy) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(policy))).digest('hex')}`;
}

function defaultPolicy(source) {
  if (source === 'agent-inferred') {
    return {
      obligation: 'advisory', applicability: 'current', verification: 'direct', blocking: false,
      protects: 'implementation-quality', sourceRef: 'agent-inference', actorKind: 'none', authorityClass: 'none',
    };
  }
  if (source === 'safety') {
    return {
      obligation: 'required', applicability: 'current', verification: 'direct', blocking: true,
      protects: 'safety-hard-boundary', sourceRef: '', actorKind: 'none', authorityClass: 'destructive',
    };
  }
  return {
    obligation: 'required', applicability: 'current', verification: 'direct', blocking: true,
    protects: 'goal-outcome', sourceRef: source === 'user' ? 'user-request' : source === 'legacy' ? 'legacy-goal-contract' : '',
    actorKind: 'none', authorityClass: 'none',
  };
}

function normalizeRawCriterion(value, index, defaultSource) {
  if (typeof value === 'string') {
    return { id: `criterion-${index + 1}`, text: value, source: defaultSource };
  }
  if (!isRecord(value)) throw new Error(`acceptanceCriteria[${index}] must be a string or object`);
  if (value.policy !== undefined && !isRecord(value.policy)) throw new Error('criterion policy must be an object');
  const policy = value.policy || {};
  return {
    ...policy,
    ...value,
    policy: undefined,
    id: value.id || `criterion-${index + 1}`,
    text: value.text ?? value.statement,
    source: value.source ?? policy.source ?? defaultSource,
  };
}

function reasonFor(policy, requestedBlocking) {
  if (policy.source === 'agent-inferred') return 'agent-inferred-advisory';
  if (policy.blocking && ['user', 'safety'].includes(policy.source)) return 'retained-required-outcome';
  if (policy.applicability === 'downstream') return 'downstream-deferred';
  if (policy.applicability === 'unavailable') return 'environment-unavailable-deferred';
  if (policy.applicability === 'not-applicable') return 'not-applicable';
  if (policy.obligation !== 'required') return `${policy.obligation}-nonblocking`;
  if (!['direct', 'proxy'].includes(policy.verification)) return `${policy.verification}-nonblocking`;
  if (!BLOCKING_SOURCES.has(policy.source)) return 'source-has-no-blocking-authority';
  if (!requestedBlocking) return 'explicitly-nonblocking';
  return policy.verification === 'proxy' ? 'admitted-current-required-proxy' : 'admitted-current-required';
}

export function normalizeGoalCriterionPolicy(value, {
  index = 0,
  defaultSource = 'user',
} = {}) {
  const raw = normalizeRawCriterion(value, index, defaultSource);
  const id = text(raw.id, `acceptanceCriteria[${index}].id`, 100);
  const statement = text(raw.text, `acceptanceCriteria[${index}].text`, 1000);
  const source = enumValue(raw.source, GOAL_CRITERION_SOURCES, defaultSource, `acceptanceCriteria[${index}].source`);
  const defaults = defaultPolicy(source);
  let obligation = enumValue(raw.obligation, GOAL_CRITERION_OBLIGATIONS, defaults.obligation, `acceptanceCriteria[${index}].obligation`);
  let applicability = enumValue(raw.applicability, GOAL_CRITERION_APPLICABILITY, defaults.applicability, `acceptanceCriteria[${index}].applicability`);
  let verification = enumValue(raw.verification, GOAL_CRITERION_VERIFICATION, defaults.verification, `acceptanceCriteria[${index}].verification`);
  let actorKind = enumValue(raw.actorKind, GOAL_CRITERION_ACTOR_KINDS, defaults.actorKind, `acceptanceCriteria[${index}].actorKind`);
  let authorityClass = enumValue(raw.authorityClass, GOAL_AUTHORITY_CLASSES, defaults.authorityClass, `acceptanceCriteria[${index}].authorityClass`);
  let sourceRef = text(raw.sourceRef ?? defaults.sourceRef, `acceptanceCriteria[${index}].sourceRef`, 500, { optional: true });
  let protects = text(raw.protects ?? defaults.protects, `acceptanceCriteria[${index}].protects`, 300, { optional: true });
  let requestedBlocking = bool(raw.blocking, defaults.blocking);

  if (source === 'agent-inferred') {
    obligation = 'advisory';
    requestedBlocking = false;
    sourceRef ||= 'agent-inference';
  }
  if (applicability !== 'current') requestedBlocking = false;
  if (obligation !== 'required') requestedBlocking = false;
  if (!['direct', 'proxy'].includes(verification)) requestedBlocking = false;
  if (!BLOCKING_SOURCES.has(source)) requestedBlocking = false;
  if (source === 'safety') {
    if (!sourceRef.startsWith('safety-bottom-line:')) {
      throw new Error(`acceptanceCriteria[${index}].sourceRef must bind safety criteria to safety-bottom-line:<gate>`);
    }
    if (authorityClass === 'none' || authorityClass === 'technical-permission') {
      throw new Error(`acceptanceCriteria[${index}].authorityClass must name a protected safety boundary`);
    }
  }
  if (['repository', 'platform'].includes(source) && requestedBlocking && (!sourceRef || !protects)) {
    throw new Error(`acceptanceCriteria[${index}] requires sourceRef and protects for a blocking ${source} requirement`);
  }
  // Availability and evidence locality affect work scheduling, not final required outcomes.
  // A role label cannot erase a real permission boundary.
  if (source === 'safety') obligation = 'required';
  if (['user', 'safety'].includes(source) && obligation === 'required') requestedBlocking = true;

  const policy = {
    source,
    sourceRef,
    obligation,
    applicability,
    verification,
    blocking: requestedBlocking,
    protects: protects || 'advisory-context',
    actorKind,
    authorityClass,
  };
  return Object.freeze({ id, text: statement, ...policy, admission: reasonFor(policy, bool(raw.blocking, defaults.blocking)) });
}

function objectiveCriterion(objective, id = 'criterion-objective') {
  const normalized = text(objective, 'objective', 4000);
  const statement = normalized.length <= 1000 ? normalized : `${normalized.slice(0, 997)}...`;
  return normalizeGoalCriterionPolicy({
    id,
    text: statement,
    source: 'user',
    sourceRef: 'goal-objective',
    obligation: 'required',
    applicability: 'current',
    verification: 'direct',
    blocking: true,
    protects: 'goal-outcome',
    actorKind: 'none',
    authorityClass: 'none',
  });
}

export function admitGoalCriteria(criteria, {
  objective,
  defaultSource = 'user',
} = {}) {
  if (criteria !== undefined && !Array.isArray(criteria)) throw new Error('acceptanceCriteria must be an array');
  if (criteria?.length > 32) throw new Error('acceptanceCriteria must contain at most 32 items');
  const input = criteria?.length ? criteria : [objectiveCriterion(objective, 'criterion-1')];
  const normalized = input.map((value, index) => normalizeGoalCriterionPolicy(value, { index, defaultSource }));
  const ids = normalized.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) throw new Error('acceptance criterion ids must be unique');

  const blocking = normalized.filter(({ blocking }) => blocking);
  let baselineCriterionAdded = false;
  if (blocking.length === 0) {
    const used = new Set(ids);
    let id = 'criterion-objective';
    let suffix = 2;
    while (used.has(id)) id = `criterion-objective-${suffix++}`;
    normalized.push(objectiveCriterion(objective, id));
    baselineCriterionAdded = true;
  }

  const admitted = normalized.filter(({ blocking }) => blocking);
  const policy = {
    schemaVersion: GOAL_CONSTRAINT_POLICY_SCHEMA_VERSION,
    baselineCriterionAdded,
    byCriterionId: Object.fromEntries(admitted.map(({ id, text: _text, admission: _admission, ...item }) => [id, item])),
    considerations: normalized.filter(({ blocking }) => !blocking),
  };
  return Object.freeze({
    blockingCriteria: admitted.map(({ id, text: statement }) => Object.freeze({ id, text: statement })),
    policy: Object.freeze({ ...policy, digest: goalConstraintPolicyDigest(policy) }),
  });
}

export function legacyGoalConstraintPolicy(criteria = []) {
  const byCriterionId = Object.fromEntries((criteria || []).map(({ id }) => [id, {
    source: 'legacy', sourceRef: 'legacy-goal-contract', obligation: 'required', applicability: 'current',
    verification: 'direct', blocking: true, protects: 'goal-outcome', actorKind: 'none', authorityClass: 'none',
  }]));
  const policy = { schemaVersion: GOAL_CONSTRAINT_POLICY_SCHEMA_VERSION, baselineCriterionAdded: false, byCriterionId, considerations: [] };
  return Object.freeze({ ...policy, digest: goalConstraintPolicyDigest(policy) });
}

export function validateGoalConstraintPolicy(goal, policy = goal?.constraintPolicy) {
  if (!goal || !Array.isArray(goal.acceptanceCriteria)) throw new Error('goal acceptance criteria are required');
  if (!policy) return legacyGoalConstraintPolicy(goal.acceptanceCriteria);
  if (policy.schemaVersion !== GOAL_CONSTRAINT_POLICY_SCHEMA_VERSION) throw new Error('unsupported goal constraint policy schema');
  const { digest, ...body } = policy;
  if (digest !== goalConstraintPolicyDigest(body)) throw new Error('goal constraint policy digest is stale');
  if (!isRecord(policy.byCriterionId) || !Array.isArray(policy.considerations)
    || JSON.stringify(Object.keys(policy.byCriterionId).sort()) !== JSON.stringify(goal.acceptanceCriteria.map(({ id }) => id).sort())) {
    throw new Error('goal constraint policy must bind every current criterion exactly');
  }
  const admitted = admitGoalCriteria([
    ...goal.acceptanceCriteria.map((criterion) => ({ ...criterion, ...(policy.byCriterionId?.[criterion.id] || {}) })),
    ...(policy.considerations || []),
  ], { objective: goal.objective, defaultSource: 'legacy' });
  if (JSON.stringify(admitted.blockingCriteria) !== JSON.stringify(goal.acceptanceCriteria)) {
    throw new Error('goal constraint policy does not match the admitted blocking criteria');
  }
  const { digest: _digest, ...normalized } = admitted.policy;
  normalized.baselineCriterionAdded = policy.baselineCriterionAdded === true;
  return Object.freeze({ ...normalized, digest: goalConstraintPolicyDigest(normalized) });
}

export function goalCriterionPolicy(goal, criterionId) {
  const current = goal?.constraintPolicy?.byCriterionId?.[criterionId];
  if (current) return current;
  if (!(goal?.acceptanceCriteria || []).some(({ id }) => id === criterionId)) return null;
  return legacyGoalConstraintPolicy(goal.acceptanceCriteria).byCriterionId[criterionId] || null;
}

export function goalConstraintConsiderations(goal) {
  return structuredClone(goal?.constraintPolicy?.considerations || []);
}
