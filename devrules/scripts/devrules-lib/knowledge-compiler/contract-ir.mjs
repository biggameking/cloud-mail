import {
  add,
  exactObject,
  stringValue,
  booleanValue,
  integerValue,
  enumValue,
  arrayValue,
  stringArray,
  digestValue,
  assertValidation,
  portableReference,
} from './contract-primitives.mjs';

export function validateKnowledgeIr(value) {
  const errors = [];
  const required = [
    'schemaVersion',
    'irId',
    'runId',
    'compilerDigest',
    'policyDigest',
    'sourceIds',
    'units',
    'claims',
    'operationalization',
    'governance',
    'coverage',
  ];

  if (!exactObject(value, '$', required, required, errors)) return { ok: false, errors };

  if (value.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  for (const key of ['irId', 'runId', 'compilerDigest', 'policyDigest']) {
    digestValue(value[key], `$.${key}`, errors);
  }

  stringArray(value.sourceIds, '$.sourceIds', errors, { min: 1, unique: true });
  const sourceIds = new Set(Array.isArray(value.sourceIds) ? value.sourceIds : []);
  const unitIds = new Set();

  if (arrayValue(value.units, '$.units', errors, { min: 1 })) {
    value.units.forEach((unit, index) => {
      const prefix = `$.units[${index}]`;
      const requiredUnit = ['unitId', 'sourceId', 'kind', 'ordinal', 'contentDigest'];
      if (!exactObject(
        unit,
        prefix,
        requiredUnit,
        [...requiredUnit, 'parentUnitId', 'title', 'sourceLocator'],
        errors,
      )) return;

      const validUnitId = stringValue(unit.unitId, `${prefix}.unitId`, errors);
      stringValue(unit.kind, `${prefix}.kind`, errors, { max: Infinity });
      if (unit.parentUnitId !== undefined) {
        stringValue(unit.parentUnitId, `${prefix}.parentUnitId`, errors, { min: 0, max: Infinity });
      }
      if (unit.title !== undefined) {
        stringValue(unit.title, `${prefix}.title`, errors, { min: 0, max: Infinity });
      }
      if (validUnitId) {
        if (unitIds.has(unit.unitId)) add(errors, `${prefix}.unitId`, 'must be unique');
        unitIds.add(unit.unitId);
      }
      if (!sourceIds.has(unit.sourceId)) {
        add(errors, `${prefix}.sourceId`, 'must reference sourceIds');
      }
      integerValue(unit.ordinal, `${prefix}.ordinal`, errors);
      digestValue(unit.contentDigest, `${prefix}.contentDigest`, errors);
      if (unit.sourceLocator !== undefined) {
        portableReference(unit.sourceLocator, `${prefix}.sourceLocator`, errors);
      }
    });
  }

  const claimIds = new Set();
  if (arrayValue(value.claims, '$.claims', errors)) {
    value.claims.forEach((claim, index) => {
      const prefix = `$.claims[${index}]`;
      const requiredClaim = [
        'claimId',
        'claimType',
        'statement',
        'supportingUnitIds',
        'evidenceState',
        'operationalUse',
      ];
      if (!exactObject(
        claim,
        prefix,
        requiredClaim,
        [...requiredClaim, 'timeScope', 'limits'],
        errors,
      )) return;

      stringValue(claim.claimId, `${prefix}.claimId`, errors);
      if (claimIds.has(claim.claimId)) add(errors, `${prefix}.claimId`, 'must be unique');
      claimIds.add(claim.claimId);
      enumValue(
        claim.claimType,
        `${prefix}.claimType`,
        [
          'source-fact',
          'author-claim',
          'compiler-inference',
          'cross-source-consensus',
          'conflict',
          'unknown',
        ],
        errors,
      );
      stringValue(claim.statement, `${prefix}.statement`, errors);
      const supportingUnitErrors = errors.length;
      stringArray(
        claim.supportingUnitIds,
        `${prefix}.supportingUnitIds`,
        errors,
        { unique: true },
      );
      if (errors.length === supportingUnitErrors) {
        for (const unitId of claim.supportingUnitIds) {
          if (!unitIds.has(unitId)) {
            add(errors, `${prefix}.supportingUnitIds`, `references unknown unit ${unitId}`);
          }
        }
      }
      if (
        !['compiler-inference', 'unknown'].includes(claim.claimType)
        && (claim.supportingUnitIds?.length || 0) === 0
      ) {
        add(
          errors,
          `${prefix}.supportingUnitIds`,
          'a source or cross-source claim requires reachable source units',
        );
      }
      enumValue(
        claim.evidenceState,
        `${prefix}.evidenceState`,
        ['supported', 'conflicting', 'unknown', 'stale'],
        errors,
      );
      enumValue(
        claim.operationalUse,
        `${prefix}.operationalUse`,
        ['core', 'reference', 'example', 'constraint', 'none'],
        errors,
      );
      if (claim.timeScope !== undefined) {
        stringValue(claim.timeScope, `${prefix}.timeScope`, errors, { min: 0, max: Infinity });
      }
      if (claim.limits !== undefined) {
        stringArray(claim.limits, `${prefix}.limits`, errors);
      }
    });
  }

  if (exactObject(
    value.operationalization,
    '$.operationalization',
    ['targetTasks', 'triggers', 'inputs', 'outputs', 'validations', 'stopConditions'],
    ['targetTasks', 'triggers', 'inputs', 'outputs', 'validations', 'stopConditions'],
    errors,
  )) {
    for (const key of [
      'targetTasks',
      'triggers',
      'inputs',
      'outputs',
      'validations',
      'stopConditions',
    ]) {
      stringArray(value.operationalization[key], `$.operationalization.${key}`, errors);
    }
  }

  if (exactObject(
    value.governance,
    '$.governance',
    [
      'sourceBound',
      'generatedExecutablePresent',
      'securityFindings',
      'rightsFindings',
      'allowedPromotionTargets',
    ],
    [
      'sourceBound',
      'generatedExecutablePresent',
      'securityFindings',
      'rightsFindings',
      'allowedPromotionTargets',
    ],
    errors,
  )) {
    booleanValue(value.governance.sourceBound, '$.governance.sourceBound', errors);
    booleanValue(
      value.governance.generatedExecutablePresent,
      '$.governance.generatedExecutablePresent',
      errors,
    );
    stringArray(
      value.governance.securityFindings,
      '$.governance.securityFindings',
      errors,
    );
    stringArray(value.governance.rightsFindings, '$.governance.rightsFindings', errors);
    if (arrayValue(
      value.governance.allowedPromotionTargets,
      '$.governance.allowedPromotionTargets',
      errors,
      { unique: true },
    )) {
      value.governance.allowedPromotionTargets.forEach((target, index) => {
        enumValue(
          target,
          `$.governance.allowedPromotionTargets[${index}]`,
          ['none', 'project-specific', 'maintained-private', 'public-review-required'],
          errors,
        );
      });
    }
  }

  const covered = new Set();
  if (arrayValue(value.coverage, '$.coverage', errors, { min: 1 })) {
    value.coverage.forEach((entry, index) => {
      const prefix = `$.coverage[${index}]`;
      if (!exactObject(
        entry,
        prefix,
        ['unitId', 'disposition'],
        ['unitId', 'disposition', 'reason'],
        errors,
      )) return;

      if (!unitIds.has(entry.unitId)) {
        add(errors, `${prefix}.unitId`, 'must reference a known unit');
      }
      if (covered.has(entry.unitId)) {
        add(errors, `${prefix}.unitId`, 'must have exactly one disposition');
      }
      covered.add(entry.unitId);
      enumValue(
        entry.disposition,
        `${prefix}.disposition`,
        [
          'used-core',
          'used-reference',
          'used-example',
          'duplicate',
          'superseded',
          'conflict-preserved',
          'excluded-low-signal',
          'excluded-rights',
          'excluded-security',
          'excluded-unreadable',
          'unresolved',
        ],
        errors,
      );
      if (entry.reason !== undefined) {
        stringValue(entry.reason, `${prefix}.reason`, errors);
      }
    });
  }
  for (const unitId of unitIds) {
    if (!covered.has(unitId)) {
      add(errors, '$.coverage', `missing disposition for unit ${unitId}`);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function assertKnowledgeIr(value) {
  assertValidation(validateKnowledgeIr(value), 'knowledge compiler IR validation');
  return value;
}
