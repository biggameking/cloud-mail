import {
  RIGHTS_CLASSES,
  CONFIDENTIALITY_CLASSES,
  EGRESS_POLICIES,
  SOURCE_STATUSES,
  DATE_PATTERN,
  add,
  exactObject,
  stringValue,
  booleanValue,
  integerValue,
  enumValue,
  arrayValue,
  stringArray,
  digestValue,
  idValue,
  assertValidation,
  portableReference,
} from './contract-primitives.mjs';

export function validateSourceSet(value) {
  const errors = [];
  const required = [
    'schemaVersion',
    'sourceSetId',
    'sources',
    'portable',
    'rawBytesEmbedded',
  ];
  if (!exactObject(value, '$', required, required, errors)) return { ok: false, errors };

  if (value.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  idValue(value.sourceSetId, '$.sourceSetId', errors);
  if (value.portable !== true) add(errors, '$.portable', 'must be true');
  if (value.rawBytesEmbedded !== false) add(errors, '$.rawBytesEmbedded', 'must be false');

  if (arrayValue(value.sources, '$.sources', errors, { min: 1 })) {
    const ids = new Set();
    value.sources.forEach((source, index) => {
      const prefix = `$.sources[${index}]`;
      const requiredSource = [
        'sourceId',
        'contentDigest',
        'mediaType',
        'acquisitionMethod',
        'rightsClass',
        'confidentialityClass',
        'egressPolicy',
        'status',
      ];
      if (!exactObject(
        source,
        prefix,
        requiredSource,
        [...requiredSource, 'portableRef', 'observedDate'],
        errors,
      )) return;

      idValue(source.sourceId, `${prefix}.sourceId`, errors);
      if (ids.has(source.sourceId)) add(errors, `${prefix}.sourceId`, 'must be unique');
      ids.add(source.sourceId);
      digestValue(source.contentDigest, `${prefix}.contentDigest`, errors);
      stringValue(source.mediaType, `${prefix}.mediaType`, errors, { max: 160 });
      enumValue(
        source.acquisitionMethod,
        `${prefix}.acquisitionMethod`,
        [
          'supplied-local',
          'verified-reader',
          'existing-candidate',
          'existing-maintained-skill',
          'other-explicit',
        ],
        errors,
      );
      enumValue(source.rightsClass, `${prefix}.rightsClass`, RIGHTS_CLASSES, errors);
      enumValue(
        source.confidentialityClass,
        `${prefix}.confidentialityClass`,
        CONFIDENTIALITY_CLASSES,
        errors,
      );
      enumValue(source.egressPolicy, `${prefix}.egressPolicy`, EGRESS_POLICIES, errors);
      enumValue(source.status, `${prefix}.status`, SOURCE_STATUSES, errors);
      if (source.portableRef !== undefined) {
        portableReference(source.portableRef, `${prefix}.portableRef`, errors);
      }
      if (source.observedDate !== undefined) {
        stringValue(source.observedDate, `${prefix}.observedDate`, errors, {
          min: 10,
          max: 10,
          pattern: DATE_PATTERN,
        });
      }
    });
  }

  return { ok: errors.length === 0, errors };
}

export function assertSourceSet(value) {
  assertValidation(validateSourceSet(value), 'knowledge compiler source-set validation');
  return value;
}

export function validateExtractionRecord(value) {
  const errors = [];
  const required = [
    'schemaVersion',
    'extractionId',
    'providerId',
    'providerDigest',
    'requestedSourceIds',
    'processedSourceIds',
    'failedSources',
    'status',
    'networkUsed',
    'dependenciesInstalled',
    'generatedContentExecuted',
    'units',
    'observations',
  ];

  if (!exactObject(value, '$', required, required, errors)) return { ok: false, errors };

  if (value.schemaVersion !== 1) add(errors, '$.schemaVersion', 'must equal 1');
  digestValue(value.extractionId, '$.extractionId', errors);
  idValue(value.providerId, '$.providerId', errors);
  digestValue(value.providerDigest, '$.providerDigest', errors);
  stringArray(value.requestedSourceIds, '$.requestedSourceIds', errors, {
    min: 1,
    unique: true,
  });
  stringArray(value.processedSourceIds, '$.processedSourceIds', errors, { unique: true });
  enumValue(value.status, '$.status', ['complete', 'partial', 'failed', 'blocked'], errors);
  booleanValue(value.networkUsed, '$.networkUsed', errors);
  booleanValue(value.dependenciesInstalled, '$.dependenciesInstalled', errors);
  if (value.generatedContentExecuted !== false) {
    add(errors, '$.generatedContentExecuted', 'must be false');
  }

  if (arrayValue(value.failedSources, '$.failedSources', errors)) {
    value.failedSources.forEach((failure, index) => {
      const prefix = `$.failedSources[${index}]`;
      if (!exactObject(
        failure,
        prefix,
        ['sourceId', 'reason'],
        ['sourceId', 'reason'],
        errors,
      )) return;
      stringValue(failure.sourceId, `${prefix}.sourceId`, errors);
      stringValue(failure.reason, `${prefix}.reason`, errors, { max: 1000 });
    });
  }

  if (arrayValue(value.units, '$.units', errors)) {
    const ids = new Set();
    value.units.forEach((unit, index) => {
      const prefix = `$.units[${index}]`;
      const requiredUnit = [
        'unitId',
        'sourceId',
        'kind',
        'ordinal',
        'contentDigest',
        'textRef',
      ];
      if (!exactObject(
        unit,
        prefix,
        requiredUnit,
        [...requiredUnit, 'parentUnitId', 'title'],
        errors,
      )) return;

      stringValue(unit.unitId, `${prefix}.unitId`, errors);
      if (ids.has(unit.unitId)) add(errors, `${prefix}.unitId`, 'must be unique');
      ids.add(unit.unitId);
      stringValue(unit.sourceId, `${prefix}.sourceId`, errors);
      enumValue(
        unit.kind,
        `${prefix}.kind`,
        ['document', 'chapter', 'section', 'appendix', 'table', 'figure-caption', 'other'],
        errors,
      );
      integerValue(unit.ordinal, `${prefix}.ordinal`, errors);
      digestValue(unit.contentDigest, `${prefix}.contentDigest`, errors);
      portableReference(unit.textRef, `${prefix}.textRef`, errors);
      if (unit.parentUnitId !== undefined) {
        stringValue(unit.parentUnitId, `${prefix}.parentUnitId`, errors, { max: Infinity });
      }
      if (unit.title !== undefined) {
        stringValue(unit.title, `${prefix}.title`, errors, { min: 0, max: Infinity });
      }
    });
  }

  if (exactObject(
    value.observations,
    '$.observations',
    ['sanitizationFindings', 'mediaLoss', 'structureWarnings'],
    ['sanitizationFindings', 'mediaLoss', 'structureWarnings'],
    errors,
  )) {
    stringArray(
      value.observations.sanitizationFindings,
      '$.observations.sanitizationFindings',
      errors,
    );
    stringArray(value.observations.mediaLoss, '$.observations.mediaLoss', errors);
    stringArray(
      value.observations.structureWarnings,
      '$.observations.structureWarnings',
      errors,
    );
  }

  if (errors.length > 0) return { ok: false, errors };

  const requested = new Set(
    Array.isArray(value.requestedSourceIds) ? value.requestedSourceIds : [],
  );
  for (const sourceId of Array.isArray(value.processedSourceIds)
    ? value.processedSourceIds
    : []) {
    if (!requested.has(sourceId)) {
      add(errors, '$.processedSourceIds', `contains unrequested source ${sourceId}`);
    }
  }

  for (const [index, failure] of value.failedSources.entries()) {
    if (!requested.has(failure.sourceId)) {
      add(errors, `$.failedSources[${index}].sourceId`, 'must reference requestedSourceIds');
    }
  }
  const processed = new Set(value.processedSourceIds);
  for (const [index, unit] of value.units.entries()) {
    if (!processed.has(unit.sourceId)) {
      add(errors, `$.units[${index}].sourceId`, 'must reference processedSourceIds');
    }
  }

  if (
    value.status === 'complete'
    && (
      (value.failedSources?.length || 0) > 0
      || value.processedSourceIds?.length !== value.requestedSourceIds?.length
    )
  ) {
    add(
      errors,
      '$.status',
      'complete requires every requested source to be processed and no failures',
    );
  }

  return { ok: errors.length === 0, errors };
}

export function assertExtractionRecord(value) {
  assertValidation(
    validateExtractionRecord(value),
    'knowledge compiler extraction-record validation',
  );
  return value;
}
