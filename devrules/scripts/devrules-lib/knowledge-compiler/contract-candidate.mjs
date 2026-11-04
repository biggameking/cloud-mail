import {
  add,
  exactObject,
  stringValue,
  booleanValue,
  integerValue,
  enumValue,
  stringArray,
  digestValue,
  assertValidation,
  portableReference,
} from './contract-primitives.mjs';

export function validateSkillPlan(value) {
  const errors = [];
  const required = [
    'schemaVersion',
    'planId',
    'formationOutcome',
    'candidateClass',
    'sourceBound',
    'targetTasks',
    'triggers',
    'files',
    'targetLane',
    'promotionAuthorized',
    'projectionAuthorized',
    'publicationAuthorized',
  ];
  const allowed = [...required, 'existingOwnerId'];

  if (!exactObject(value, '$', required, allowed, errors)) return { ok: false, errors };

  if (value.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  digestValue(value.planId, '$.planId', errors);
  enumValue(
    value.formationOutcome,
    '$.formationOutcome',
    [
      'UPDATE_EXISTING',
      'PRIVATE_SOURCE_BOUND_CANDIDATE',
      'GENERALIZED_OPERATIONAL_CANDIDATE',
      'HYBRID_CANDIDATE',
    ],
    errors,
  );
  enumValue(
    value.candidateClass,
    '$.candidateClass',
    ['source-bound-reference', 'operational-procedure', 'hybrid', 'creative-method'],
    errors,
  );
  booleanValue(value.sourceBound, '$.sourceBound', errors);
  stringArray(value.targetTasks, '$.targetTasks', errors, { min: 1, unique: true });
  stringArray(value.triggers, '$.triggers', errors, { min: 1, unique: true });

  if (stringArray(value.files, '$.files', errors, { min: 1, unique: true })) {
    value.files.forEach((file, index) => {
      portableReference(file, `$.files[${index}]`, errors);
    });
  }

  enumValue(
    value.targetLane,
    '$.targetLane',
    ['private-candidate', 'project-specific-candidate', 'maintained-private-review'],
    errors,
  );

  for (const key of [
    'promotionAuthorized',
    'projectionAuthorized',
    'publicationAuthorized',
  ]) {
    if (value[key] !== false) add(errors, `$.${key}`, 'must be false for a candidate plan');
  }

  if (value.formationOutcome === 'UPDATE_EXISTING' && !value.existingOwnerId) {
    add(errors, '$.existingOwnerId', 'is required for UPDATE_EXISTING');
  }

  return { ok: errors.length === 0, errors };
}

export function assertSkillPlan(value) {
  assertValidation(validateSkillPlan(value), 'knowledge compiler Skill-plan validation');
  return value;
}

export function validateCandidatePackage(value) {
  const errors = [];
  const required = [
    'schemaVersion',
    'candidateId',
    'state',
    'candidateClass',
    'sourceDigests',
    'files',
    'provenance',
    'coverage',
    'security',
    'rights',
    'evaluation',
    'publicationPolicy',
    'maintainedAuthority',
    'hostProjection',
  ];

  if (!exactObject(value, '$', required, required, errors)) return { ok: false, errors };

  if (value.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  digestValue(value.candidateId, '$.candidateId', errors);
  enumValue(
    value.state,
    '$.state',
    ['staged', 'candidate', 'verified', 'blocked', 'deprecated', 'revoked'],
    errors,
  );
  enumValue(
    value.candidateClass,
    '$.candidateClass',
    ['source-bound-reference', 'operational-procedure', 'hybrid', 'creative-method'],
    errors,
  );

  if (stringArray(value.sourceDigests, '$.sourceDigests', errors, {
    min: 1,
    unique: true,
  })) {
    value.sourceDigests.forEach((entry, index) => {
      digestValue(entry, `$.sourceDigests[${index}]`, errors);
    });
  }

  if (stringArray(value.files, '$.files', errors, { min: 1, unique: true })) {
    value.files.forEach((entry, index) => {
      portableReference(entry, `$.files[${index}]`, errors);
    });
  }

  if (exactObject(
    value.provenance,
    '$.provenance',
    ['claimCount', 'reachableClaimCount', 'inferenceCount'],
    ['claimCount', 'reachableClaimCount', 'inferenceCount'],
    errors,
  )) {
    integerValue(value.provenance.claimCount, '$.provenance.claimCount', errors);
    integerValue(
      value.provenance.reachableClaimCount,
      '$.provenance.reachableClaimCount',
      errors,
    );
    integerValue(value.provenance.inferenceCount, '$.provenance.inferenceCount', errors);
    if (value.provenance.reachableClaimCount > value.provenance.claimCount) {
      add(
        errors,
        '$.provenance.reachableClaimCount',
        'must not exceed claimCount',
      );
    }
  }

  if (exactObject(
    value.coverage,
    '$.coverage',
    ['unitCount', 'disposedUnitCount', 'unresolvedUnitCount'],
    ['unitCount', 'disposedUnitCount', 'unresolvedUnitCount'],
    errors,
  )) {
    integerValue(value.coverage.unitCount, '$.coverage.unitCount', errors);
    integerValue(value.coverage.disposedUnitCount, '$.coverage.disposedUnitCount', errors);
    integerValue(value.coverage.unresolvedUnitCount, '$.coverage.unresolvedUnitCount', errors);
    if (value.coverage.disposedUnitCount !== value.coverage.unitCount) {
      add(errors, '$.coverage.disposedUnitCount', 'must equal unitCount');
    }
  }

  if (exactObject(
    value.security,
    '$.security',
    ['state', 'findings', 'generatedExecutablePresent', 'generatedExecutableExecuted'],
    ['state', 'findings', 'generatedExecutablePresent', 'generatedExecutableExecuted'],
    errors,
  )) {
    enumValue(value.security.state, '$.security.state', ['pass', 'fail', 'unknown'], errors);
    stringArray(value.security.findings, '$.security.findings', errors);
    booleanValue(
      value.security.generatedExecutablePresent,
      '$.security.generatedExecutablePresent',
      errors,
    );
    if (value.security.generatedExecutableExecuted !== false) {
      add(errors, '$.security.generatedExecutableExecuted', 'must be false');
    }
  }

  if (exactObject(
    value.rights,
    '$.rights',
    ['state', 'allowedLanes', 'findings'],
    ['state', 'allowedLanes', 'findings'],
    errors,
  )) {
    enumValue(value.rights.state, '$.rights.state', ['pass', 'fail', 'unknown'], errors);
    if (stringArray(value.rights.allowedLanes, '$.rights.allowedLanes', errors, {
      unique: true,
    })) {
      value.rights.allowedLanes.forEach((lane, index) => {
        enumValue(
          lane,
          `$.rights.allowedLanes[${index}]`,
          [
            'private-candidate',
            'project-specific-candidate',
            'maintained-private-review',
            'public-review-required',
          ],
          errors,
        );
      });
    }
    stringArray(value.rights.findings, '$.rights.findings', errors);
  }

  if (exactObject(
    value.evaluation,
    '$.evaluation',
    ['state', 'baselineCompared', 'unknownMetrics'],
    ['state', 'baselineCompared', 'unknownMetrics'],
    errors,
  )) {
    enumValue(
      value.evaluation.state,
      '$.evaluation.state',
      ['pass', 'fail', 'unknown'],
      errors,
    );
    booleanValue(
      value.evaluation.baselineCompared,
      '$.evaluation.baselineCompared',
      errors,
    );
    stringArray(
      value.evaluation.unknownMetrics,
      '$.evaluation.unknownMetrics',
      errors,
      { unique: true },
    );
  }

  if (exactObject(
    value.publicationPolicy,
    '$.publicationPolicy',
    [
      'privateUseAllowed',
      'maintainedPrivateReviewAllowed',
      'publicReviewAllowed',
      'reason',
    ],
    [
      'privateUseAllowed',
      'maintainedPrivateReviewAllowed',
      'publicReviewAllowed',
      'reason',
    ],
    errors,
  )) {
    booleanValue(
      value.publicationPolicy.privateUseAllowed,
      '$.publicationPolicy.privateUseAllowed',
      errors,
    );
    booleanValue(
      value.publicationPolicy.maintainedPrivateReviewAllowed,
      '$.publicationPolicy.maintainedPrivateReviewAllowed',
      errors,
    );
    booleanValue(
      value.publicationPolicy.publicReviewAllowed,
      '$.publicationPolicy.publicReviewAllowed',
      errors,
    );
    stringValue(
      value.publicationPolicy.reason,
      '$.publicationPolicy.reason',
      errors,
    );
  }

  if (value.maintainedAuthority !== false) {
    add(errors, '$.maintainedAuthority', 'must be false for a compiler candidate');
  }
  if (value.hostProjection !== false) {
    add(errors, '$.hostProjection', 'must be false for a compiler candidate');
  }

  if (value.state === 'verified') {
    if (value.security?.state !== 'pass') {
      add(errors, '$.security.state', 'verified requires pass');
    }
    if (value.rights?.state !== 'pass') {
      add(errors, '$.rights.state', 'verified requires pass');
    }
    if (
      value.evaluation?.state !== 'pass'
      || value.evaluation?.baselineCompared !== true
    ) {
      add(errors, '$.evaluation', 'verified requires a passing comparative baseline');
    }
    if ((value.evaluation?.unknownMetrics?.length || 0) !== 0) {
      add(errors, '$.evaluation.unknownMetrics', 'verified cannot hide unknown metrics');
    }
    if ((value.coverage?.unresolvedUnitCount || 0) !== 0) {
      add(errors, '$.coverage.unresolvedUnitCount', 'verified requires zero unresolved units');
    }
    if (value.provenance?.claimCount !== value.provenance?.reachableClaimCount) {
      add(errors, '$.provenance', 'verified requires every material claim to be reachable');
    }
  }

  return { ok: errors.length === 0, errors };
}

export function assertCandidatePackage(value) {
  assertValidation(
    validateCandidatePackage(value),
    'knowledge compiler candidate-package validation',
  );
  return value;
}
