import {
  LIFECYCLE_STATES,
  add,
  exactObject,
  stringValue,
  booleanValue,
  enumValue,
  arrayValue,
  stringArray,
  digestValue,
  assertValidation,
  stableJson,
} from './contract-primitives.mjs';

function validateEvaluationRun(run, path, errors) {
  const required = [
    'taskFixtureIds',
    'modelId',
    'toolProfileDigest',
    'sourceSetDigest',
    'observations',
  ];
  if (!exactObject(run, path, required, required, errors)) return;

  stringArray(run.taskFixtureIds, `${path}.taskFixtureIds`, errors, {
    min: 1,
    unique: true,
  });
  stringValue(run.modelId, `${path}.modelId`, errors);
  digestValue(run.toolProfileDigest, `${path}.toolProfileDigest`, errors);
  digestValue(run.sourceSetDigest, `${path}.sourceSetDigest`, errors);

  if (arrayValue(run.observations, `${path}.observations`, errors, { min: 1 })) {
    const metrics = new Set();
    run.observations.forEach((observation, index) => {
      const prefix = `${path}.observations[${index}]`;
      if (!exactObject(
        observation,
        prefix,
        ['metric', 'state'],
        ['metric', 'state', 'value', 'evidenceRefs'],
        errors,
      )) return;

      stringValue(observation.metric, `${prefix}.metric`, errors);
      if (metrics.has(observation.metric)) {
        add(errors, `${prefix}.metric`, 'must be unique within one evaluation run');
      }
      metrics.add(observation.metric);
      enumValue(
        observation.state,
        `${prefix}.state`,
        ['pass', 'fail', 'unknown'],
        errors,
      );
      if (observation.evidenceRefs !== undefined) {
        stringArray(observation.evidenceRefs, `${prefix}.evidenceRefs`, errors, {
          unique: true,
        });
      }
      if (
        ['pass', 'fail'].includes(observation.state)
        && (!Array.isArray(observation.evidenceRefs) || observation.evidenceRefs.length === 0)
      ) {
        add(errors, `${prefix}.evidenceRefs`, 'pass or fail requires evidence');
      }
    });
  }
}

export function validateEvaluation(value) {
  const errors = [];
  const required = [
    'schemaVersion',
    'evaluationId',
    'candidateId',
    'baseline',
    'candidate',
    'comparison',
    'overallState',
  ];
  if (!exactObject(value, '$', required, required, errors)) return { ok: false, errors };

  if (value.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  digestValue(value.evaluationId, '$.evaluationId', errors);
  digestValue(value.candidateId, '$.candidateId', errors);
  validateEvaluationRun(value.baseline, '$.baseline', errors);
  validateEvaluationRun(value.candidate, '$.candidate', errors);

  if (arrayValue(value.comparison, '$.comparison', errors, { min: 1 })) {
    const metrics = new Set();
    value.comparison.forEach((entry, index) => {
      const prefix = `$.comparison[${index}]`;
      if (!exactObject(
        entry,
        prefix,
        ['metric', 'state'],
        ['metric', 'state', 'evidenceRefs'],
        errors,
      )) return;

      stringValue(entry.metric, `${prefix}.metric`, errors);
      if (metrics.has(entry.metric)) {
        add(errors, `${prefix}.metric`, 'must be unique within comparison');
      }
      metrics.add(entry.metric);
      enumValue(
        entry.state,
        `${prefix}.state`,
        ['improved', 'unchanged', 'regressed', 'unknown'],
        errors,
      );
      if (entry.evidenceRefs !== undefined) {
        stringArray(entry.evidenceRefs, `${prefix}.evidenceRefs`, errors, {
          unique: true,
        });
      }
      if (
        entry.state !== 'unknown'
        && (!Array.isArray(entry.evidenceRefs) || entry.evidenceRefs.length === 0)
      ) {
        add(errors, `${prefix}.evidenceRefs`, 'an observed comparison requires evidence');
      }
    });
  }

  enumValue(value.overallState, '$.overallState', ['pass', 'fail', 'unknown'], errors);
  // Cross-record comparisons require validated containers, rows and fields.
  // Retain their validation errors rather than traversing malformed input.
  if (errors.length) return { ok: false, errors };

  for (const key of ['modelId', 'toolProfileDigest', 'sourceSetDigest']) {
    if (value.baseline[key] !== value.candidate[key]) {
      add(errors, `$.candidate.${key}`, 'must match baseline for comparison');
    }
  }
  const baselineFixtures = [...value.baseline.taskFixtureIds].sort();
  const candidateFixtures = [...value.candidate.taskFixtureIds].sort();
  if (stableJson(baselineFixtures) !== stableJson(candidateFixtures)) {
    add(errors, '$.candidate.taskFixtureIds', 'must match baseline task fixtures');
  }
  const baselineMetrics = value.baseline.observations.map((entry) => entry.metric).sort();
  const candidateMetrics = value.candidate.observations.map((entry) => entry.metric).sort();
  if (stableJson(baselineMetrics) !== stableJson(candidateMetrics)) {
    add(errors, '$.candidate.observations', 'must cover the same metrics as baseline');
  }
  const comparisonMetrics = value.comparison.map((entry) => entry.metric).sort();
  if (stableJson(baselineMetrics) !== stableJson(comparisonMetrics)) {
    add(errors, '$.comparison', 'must cover every baseline and candidate metric exactly once');
  }

  if (value.overallState === 'pass') {
    if (value.comparison.some((entry) => ['regressed', 'unknown'].includes(entry.state))) {
      add(errors, '$.overallState', 'pass cannot hide regressed or unknown comparisons');
    }
    const observations = [
      ...value.baseline.observations,
      ...value.candidate.observations,
    ];
    if (observations.some((entry) => ['fail', 'unknown'].includes(entry.state))) {
      add(errors, '$.overallState', 'pass cannot hide failed or unknown observations');
    }
  }

  return { ok: errors.length === 0, errors };
}

export function assertEvaluation(value) {
  assertValidation(validateEvaluation(value), 'knowledge compiler evaluation validation');
  return value;
}

const LEGAL_TRANSITIONS = Object.freeze({
  staged: new Set(['candidate', 'blocked', 'revoked']),
  candidate: new Set(['verified', 'blocked', 'deprecated', 'revoked']),
  verified: new Set(['promoted', 'blocked', 'deprecated', 'revoked']),
  promoted: new Set(['active', 'deprecated', 'revoked']),
  active: new Set(['deprecated', 'revoked']),
  blocked: new Set(['staged', 'candidate', 'revoked']),
  deprecated: new Set(['active', 'revoked']),
  revoked: new Set(),
});

export function validateLifecycleTransition(value) {
  const errors = [];
  const required = [
    'schemaVersion',
    'transitionId',
    'candidateId',
    'from',
    'to',
    'reason',
    'evidenceRefs',
    'authorityRef',
    'authorized',
  ];

  if (!exactObject(value, '$', required, required, errors)) return { ok: false, errors };

  if (value.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  digestValue(value.transitionId, '$.transitionId', errors);
  digestValue(value.candidateId, '$.candidateId', errors);
  enumValue(value.from, '$.from', LIFECYCLE_STATES, errors);
  enumValue(value.to, '$.to', LIFECYCLE_STATES, errors);
  stringValue(value.reason, '$.reason', errors, { max: 2000 });
  stringArray(value.evidenceRefs, '$.evidenceRefs', errors, {
    min: 1,
    unique: true,
  });
  stringValue(value.authorityRef, '$.authorityRef', errors, { max: 1000 });
  booleanValue(value.authorized, '$.authorized', errors);

  if (LEGAL_TRANSITIONS[value.from] && !LEGAL_TRANSITIONS[value.from].has(value.to)) {
    add(errors, '$.to', `illegal transition from ${value.from} to ${value.to}`);
  }
  if (['promoted', 'active'].includes(value.to) && value.authorized !== true) {
    add(errors, '$.authorized', `${value.to} requires explicit authority`);
  }

  return { ok: errors.length === 0, errors };
}

export function assertLifecycleTransition(value) {
  assertValidation(
    validateLifecycleTransition(value),
    'knowledge compiler lifecycle-transition validation',
  );
  return value;
}
