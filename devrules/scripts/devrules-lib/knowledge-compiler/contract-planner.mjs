import {
  FORMATION_OUTCOMES,
  STATE_OWNER_KINDS,
  CANDIDATE_CLASSES,
  add,
  exactObject,
  stringValue,
  booleanValue,
  enumValue,
  arrayValue,
  stringArray,
  digestValue,
  assertValidation,
  digestObject,
  portableReference,
  forbiddenDestinationReason,
} from './contract-primitives.mjs';

function validateGate(gate, path, errors) {
  if (!exactObject(
    gate,
    path,
    ['id', 'state', 'reason'],
    ['id', 'state', 'reason'],
    errors,
  )) return;
  stringValue(gate.id, `${path}.id`, errors);
  enumValue(
    gate.state,
    `${path}.state`,
    ['pass', 'fail', 'unknown', 'not-applicable'],
    errors,
  );
  stringValue(gate.reason, `${path}.reason`, errors);
}

export function validatePlannerOutput(value) {
  const errors = [];
  const required = [
    'schemaVersion',
    'planId',
    'semanticDigest',
    'requestId',
    'status',
    'selectedOutcome',
    'selectedCandidateClass',
    'requiredStages',
    'gates',
    'blockers',
    'warnings',
    'evaluationPlan',
    'stateOwner',
    'allowedDestinations',
    'deniedDestinations',
    'recovery',
    'readOnly',
    'providerExecutionAuthorized',
    'candidateRenderingAuthorized',
    'promotionAuthorized',
    'projectionAuthorized',
    'publicationAuthorized',
  ];

  if (!exactObject(value, '$', required, required, errors)) return { ok: false, errors };

  if (value.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  digestValue(value.planId, '$.planId', errors);
  digestValue(value.semanticDigest, '$.semanticDigest', errors);
  stringValue(value.requestId, '$.requestId', errors);
  enumValue(value.status, '$.status', ['ready', 'blocked', 'rejected'], errors);
  enumValue(value.selectedOutcome, '$.selectedOutcome', FORMATION_OUTCOMES, errors);
  enumValue(
    value.selectedCandidateClass,
    '$.selectedCandidateClass',
    CANDIDATE_CLASSES,
    errors,
  );
  stringArray(value.requiredStages, '$.requiredStages', errors, { unique: true });

  if (arrayValue(value.gates, '$.gates', errors)) {
    const gateIds = new Set();
    value.gates.forEach((gate, index) => {
      validateGate(gate, `$.gates[${index}]`, errors);
      if (gateIds.has(gate?.id)) {
        add(errors, `$.gates[${index}].id`, 'must be unique');
      }
      gateIds.add(gate?.id);
    });
  }

  if (arrayValue(value.blockers, '$.blockers', errors)) {
    const blockerCodes = new Set();
    value.blockers.forEach((blocker, index) => {
      const prefix = `$.blockers[${index}]`;
      if (!exactObject(
        blocker,
        prefix,
        ['code', 'reason'],
        ['code', 'reason', 'recovery'],
        errors,
      )) return;
      stringValue(blocker.code, `${prefix}.code`, errors);
      stringValue(blocker.reason, `${prefix}.reason`, errors);
      if (blocker.recovery !== undefined) {
        stringValue(blocker.recovery, `${prefix}.recovery`, errors);
      }
      if (blockerCodes.has(blocker.code)) {
        add(errors, `${prefix}.code`, 'must be unique');
      }
      blockerCodes.add(blocker.code);
    });
  }

  stringArray(value.warnings, '$.warnings', errors);
  if (exactObject(
    value.evaluationPlan,
    '$.evaluationPlan',
    [
      'baselineRequired',
      'taskFixturesRequired',
      'metrics',
      'unknownUntilObserved',
    ],
    [
      'baselineRequired',
      'taskFixturesRequired',
      'metrics',
      'unknownUntilObserved',
    ],
    errors,
  )) {
    booleanValue(
      value.evaluationPlan.baselineRequired,
      '$.evaluationPlan.baselineRequired',
      errors,
    );
    booleanValue(
      value.evaluationPlan.taskFixturesRequired,
      '$.evaluationPlan.taskFixturesRequired',
      errors,
    );
    stringArray(value.evaluationPlan.metrics, '$.evaluationPlan.metrics', errors, {
      unique: true,
    });
    stringArray(
      value.evaluationPlan.unknownUntilObserved,
      '$.evaluationPlan.unknownUntilObserved',
      errors,
      { unique: true },
    );
  }

  if (exactObject(
    value.stateOwner,
    '$.stateOwner',
    ['kind', 'selected', 'writable'],
    ['kind', 'selected', 'writable', 'ref'],
    errors,
  )) {
    enumValue(value.stateOwner.kind, '$.stateOwner.kind', STATE_OWNER_KINDS, errors);
    booleanValue(value.stateOwner.selected, '$.stateOwner.selected', errors);
    booleanValue(value.stateOwner.writable, '$.stateOwner.writable', errors);
    if (value.stateOwner.ref !== undefined) {
      portableReference(value.stateOwner.ref, '$.stateOwner.ref', errors);
    }
    if (value.stateOwner.kind === 'none') {
      if (value.stateOwner.selected !== false) {
        add(errors, '$.stateOwner.selected', 'must be false when kind is none');
      }
      if (value.stateOwner.writable !== false) {
        add(errors, '$.stateOwner.writable', 'must be false when kind is none');
      }
      if (value.stateOwner.ref !== undefined) {
        add(errors, '$.stateOwner.ref', 'must be absent when kind is none');
      }
    } else {
      if (value.stateOwner.selected !== true) {
        add(errors, '$.stateOwner.selected', 'must be true for a persistent owner');
      }
      if (value.stateOwner.ref === undefined) {
        add(errors, '$.stateOwner.ref', 'is required for a persistent owner');
      }
    }
  }

  if (stringArray(
    value.allowedDestinations,
    '$.allowedDestinations',
    errors,
    // Portable reference identities have no prose-length limit in intake or schema.
    { unique: true, maxItem: Infinity },
  )) {
    const destinationFields = new Set([
      'staging',
      'output',
      'promotionTarget',
      'publicationTarget',
    ]);
    value.allowedDestinations.forEach((destination, index) => {
      if (typeof destination !== 'string') return;
      const separator = destination.indexOf(':');
      const field = separator === -1 ? '' : destination.slice(0, separator);
      const target = separator === -1 ? '' : destination.slice(separator + 1);
      if (!destinationFields.has(field)) {
        add(errors, `$.allowedDestinations[${index}]`, 'has an unknown destination field');
        return;
      }
      const reason = forbiddenDestinationReason(target, field);
      if (reason) {
        add(errors, `$.allowedDestinations[${index}]`, `is forbidden: ${reason}`);
      }
    });
  }
  stringArray(
    value.deniedDestinations,
    '$.deniedDestinations',
    errors,
    { unique: true, maxItem: Infinity },
  );
  stringArray(value.recovery, '$.recovery', errors, { unique: true });

  if (value.readOnly !== true) add(errors, '$.readOnly', 'must be true');
  for (const key of [
    'providerExecutionAuthorized',
    'candidateRenderingAuthorized',
    'promotionAuthorized',
    'projectionAuthorized',
    'publicationAuthorized',
  ]) {
    if (value[key] !== false) add(errors, `$.${key}`, 'must be false in P2');
  }

  // Dependent semantic checks require valid containers and field types.
  if (errors.length) return { ok: false, errors };

  if (value.selectedOutcome === 'DEFER' && value.status !== 'blocked') {
    add(errors, '$.status', 'DEFER requires blocked status');
  }
  if (value.selectedOutcome === 'REJECT' && value.status !== 'rejected') {
    add(errors, '$.status', 'REJECT requires rejected status');
  }
  if (
    !['DEFER', 'REJECT'].includes(value.selectedOutcome)
    && value.status !== 'ready'
  ) {
    add(errors, '$.status', 'a non-blocked outcome requires ready status');
  }
  if (value.status === 'ready') {
    if ((value.gates || []).some((gate) => ['fail', 'unknown'].includes(gate.state))) {
      add(errors, '$.gates', 'ready cannot include failed or unknown gates');
    }
    if ((value.blockers || []).length !== 0) {
      add(errors, '$.blockers', 'ready cannot include blockers');
    }
  }

  const copy = structuredClone(value);
  delete copy.planId;
  const expectedPlanId = digestObject(copy);
  if (value.planId !== expectedPlanId) {
    add(errors, '$.planId', `must equal canonical plan digest ${expectedPlanId}`);
  }

  return { ok: errors.length === 0, errors };
}

export function assertPlannerOutput(value) {
  assertValidation(
    validatePlannerOutput(value),
    'knowledge compiler planner-output validation',
  );
  return value;
}
