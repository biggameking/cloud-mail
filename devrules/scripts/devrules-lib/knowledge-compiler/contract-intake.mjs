import {
  SCOPES,
  REQUESTED_OUTCOMES,
  SOURCE_TYPES,
  RIGHTS_CLASSES,
  CONFIDENTIALITY_CLASSES,
  EGRESS_POLICIES,
  SOURCE_STATUSES,
  OVERLAP_RELATIONSHIPS,
  STATE_OWNER_KINDS,
  isObject,
  add,
  exactObject,
  stringValue,
  booleanValue,
  enumValue,
  arrayValue,
  stringArray,
  digestValue,
  idValue,
  assertValidation,
  stableClone,
  portableReference,
} from './contract-primitives.mjs';

function validateSource(source, path, errors) {
  if (!exactObject(
    source,
    path,
    [
      'sourceId',
      'title',
      'sourceType',
      'contentDigest',
      'rightsClass',
      'confidentialityClass',
      'egressPolicy',
      'processingStatus',
    ],
    [
      'sourceId',
      'title',
      'sourceType',
      'contentDigest',
      'rightsClass',
      'confidentialityClass',
      'egressPolicy',
      'processingStatus',
      'sourceRef',
    ],
    errors,
  )) return;

  idValue(source.sourceId, `${path}.sourceId`, errors);
  stringValue(source.title, `${path}.title`, errors, { max: 500 });
  enumValue(source.sourceType, `${path}.sourceType`, SOURCE_TYPES, errors);
  digestValue(source.contentDigest, `${path}.contentDigest`, errors);
  enumValue(source.rightsClass, `${path}.rightsClass`, RIGHTS_CLASSES, errors);
  enumValue(
    source.confidentialityClass,
    `${path}.confidentialityClass`,
    CONFIDENTIALITY_CLASSES,
    errors,
  );
  enumValue(source.egressPolicy, `${path}.egressPolicy`, EGRESS_POLICIES, errors);
  enumValue(source.processingStatus, `${path}.processingStatus`, SOURCE_STATUSES, errors);
  if (source.sourceRef !== undefined) {
    portableReference(source.sourceRef, `${path}.sourceRef`, errors);
  }
}

export function validateIntake(input) {
  const errors = [];
  const required = [
    'schemaVersion',
    'requestId',
    'scope',
    'requestedOutcome',
    'targetTasks',
    'reuseEvidence',
    'sources',
    'operationality',
    'overlap',
    'stateOwner',
    'destinations',
    'permissions',
  ];

  if (!exactObject(input, '$', required, required, errors)) return { ok: false, errors };

  if (input.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  idValue(input.requestId, '$.requestId', errors);
  enumValue(input.scope, '$.scope', SCOPES, errors);
  enumValue(input.requestedOutcome, '$.requestedOutcome', REQUESTED_OUTCOMES, errors);
  stringArray(input.targetTasks, '$.targetTasks', errors, {
    min: 1,
    unique: true,
    maxItem: 240,
  });

  if (exactObject(
    input.reuseEvidence,
    '$.reuseEvidence',
    ['expectedRecurrence', 'failureCost', 'ordinaryRetrievalSufficient'],
    ['expectedRecurrence', 'failureCost', 'ordinaryRetrievalSufficient'],
    errors,
  )) {
    enumValue(
      input.reuseEvidence.expectedRecurrence,
      '$.reuseEvidence.expectedRecurrence',
      ['one-off', 'occasional', 'recurrent'],
      errors,
    );
    enumValue(
      input.reuseEvidence.failureCost,
      '$.reuseEvidence.failureCost',
      ['low', 'medium', 'high'],
      errors,
    );
    booleanValue(
      input.reuseEvidence.ordinaryRetrievalSufficient,
      '$.reuseEvidence.ordinaryRetrievalSufficient',
      errors,
    );
  }

  if (arrayValue(input.sources, '$.sources', errors, { min: 1 })) {
    const ids = new Set();
    input.sources.forEach((source, index) => {
      validateSource(source, `$.sources[${index}]`, errors);
      if (isObject(source) && typeof source.sourceId === 'string') {
        if (ids.has(source.sourceId)) add(errors, `$.sources[${index}].sourceId`, 'must be unique');
        ids.add(source.sourceId);
      }
    });
  }

  if (exactObject(
    input.operationality,
    '$.operationality',
    [
      'procedures',
      'decisionRules',
      'validations',
      'stableTriggers',
      'sourceBoundRequired',
      'generalizable',
    ],
    [
      'procedures',
      'decisionRules',
      'validations',
      'stableTriggers',
      'sourceBoundRequired',
      'generalizable',
    ],
    errors,
  )) {
    for (const key of [
      'procedures',
      'decisionRules',
      'validations',
      'stableTriggers',
      'sourceBoundRequired',
      'generalizable',
    ]) {
      booleanValue(input.operationality[key], `$.operationality.${key}`, errors);
    }
  }

  if (exactObject(
    input.overlap,
    '$.overlap',
    ['relationship'],
    ['relationship', 'ownerId', 'authorityDigest'],
    errors,
  )) {
    enumValue(
      input.overlap.relationship,
      '$.overlap.relationship',
      OVERLAP_RELATIONSHIPS,
      errors,
    );
    if (input.overlap.ownerId !== undefined) {
      idValue(input.overlap.ownerId, '$.overlap.ownerId', errors);
    }
    if (input.overlap.authorityDigest !== undefined) {
      digestValue(input.overlap.authorityDigest, '$.overlap.authorityDigest', errors);
    }
    if (
      ['exact', 'partial', 'conflicting'].includes(input.overlap.relationship)
      && !input.overlap.ownerId
    ) {
      add(
        errors,
        '$.overlap.ownerId',
        'is required for an exact, partial, or conflicting relationship',
      );
    }
  }

  if (exactObject(
    input.stateOwner,
    '$.stateOwner',
    ['kind', 'writable'],
    ['kind', 'writable', 'ref'],
    errors,
  )) {
    enumValue(input.stateOwner.kind, '$.stateOwner.kind', STATE_OWNER_KINDS, errors);
    booleanValue(input.stateOwner.writable, '$.stateOwner.writable', errors);
    if (input.stateOwner.kind === 'none') {
      if (input.stateOwner.ref !== undefined) {
        add(errors, '$.stateOwner.ref', 'must be absent when kind is none');
      }
      if (input.stateOwner.writable !== false) {
        add(errors, '$.stateOwner.writable', 'must be false when kind is none');
      }
    } else {
      if (input.stateOwner.ref === undefined) {
        add(errors, '$.stateOwner.ref', 'is required for a persistent owner');
      } else {
        portableReference(input.stateOwner.ref, '$.stateOwner.ref', errors);
      }
    }
  }

  if (exactObject(
    input.destinations,
    '$.destinations',
    [],
    ['staging', 'output', 'promotionTarget', 'publicationTarget'],
    errors,
  )) {
    for (const key of ['staging', 'output', 'promotionTarget', 'publicationTarget']) {
      if (input.destinations[key] !== undefined) {
        portableReference(input.destinations[key], `$.destinations.${key}`, errors);
      }
    }
  }

  if (exactObject(
    input.permissions,
    '$.permissions',
    [
      'allowPersistentState',
      'allowModelEgress',
      'allowProviderExecution',
      'allowCandidateRendering',
      'allowPromotion',
      'allowPublication',
    ],
    [
      'allowPersistentState',
      'allowModelEgress',
      'allowProviderExecution',
      'allowCandidateRendering',
      'allowPromotion',
      'allowPublication',
    ],
    errors,
  )) {
    for (const key of [
      'allowPersistentState',
      'allowModelEgress',
      'allowProviderExecution',
      'allowCandidateRendering',
      'allowPromotion',
      'allowPublication',
    ]) {
      booleanValue(input.permissions[key], `$.permissions.${key}`, errors);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function assertIntake(input) {
  assertValidation(validateIntake(input), 'knowledge compiler intake validation');
  return input;
}

export function canonicalizeIntake(input) {
  assertIntake(input);
  const result = structuredClone(input);
  result.targetTasks = [...result.targetTasks].sort();
  result.sources = [...result.sources].sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  return stableClone(result);
}
