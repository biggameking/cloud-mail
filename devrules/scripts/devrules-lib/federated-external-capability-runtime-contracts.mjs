import {
  ADAPTER_KINDS,
  ADAPTER_STATES,
  AVAILABILITY,
  FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES,
  HEALTH,
  INSTALLATION_STATES,
  MATCH_STATUS,
  authority,
  budget,
  capability,
  digest,
  exactShape,
  fail,
  governedRefList,
  permissions,
  projectRef,
  rejectSensitiveMaterial,
  sealed,
  stableId,
  stableIdList,
  timestamp,
} from './federated-external-capability-core.mjs';

function validateConformance(value, label) {
  exactShape(value, ['checkedAt', 'digest', 'evidenceRefs', 'expiresAt'], label, 'adapter-conformance-invalid');
  timestamp(value.checkedAt, `${label}.checkedAt`);
  timestamp(value.expiresAt, `${label}.expiresAt`);
  if (Date.parse(value.expiresAt) <= Date.parse(value.checkedAt)) {
    fail('adapter-conformance-invalid', `${label}.expiresAt must follow checkedAt`);
  }
  governedRefList(value.evidenceRefs, `${label}.evidenceRefs`, { min: 1 });
  digest(value.digest, `${label}.digest`);
  return value;
}

function validateAdapter(value, label) {
  const keys = [
    'authority', 'budgetCeiling', 'capability', 'conformance', 'id', 'inputKinds', 'kind',
    'operation', 'outputKinds', 'permissionsRequired', 'providerRef', 'sourceDigest', 'status',
  ];
  exactShape(value, keys, label, 'adapter-invalid');
  stableId(value.id, `${label}.id`);
  if (!String(value.id).startsWith('adapter:')) fail('adapter-invalid', `${label}.id must be an adapter id`);
  stableId(value.providerRef, `${label}.providerRef`);
  if (!String(value.providerRef).startsWith('provider:')) {
    fail('adapter-invalid', `${label}.providerRef must reference a provider`);
  }
  capability(value.capability, `${label}.capability`);
  digest(value.sourceDigest, `${label}.sourceDigest`);
  if (!ADAPTER_KINDS.has(value.kind)) fail('adapter-invalid', `${label}.kind is unsupported`);
  stableId(value.operation, `${label}.operation`);
  stableIdList(value.inputKinds, `${label}.inputKinds`, { min: 1 });
  stableIdList(value.outputKinds, `${label}.outputKinds`, { min: 1 });
  permissions(value.permissionsRequired, `${label}.permissionsRequired`);
  budget(value.budgetCeiling, `${label}.budgetCeiling`);
  if (!ADAPTER_STATES.has(value.status)) fail('adapter-invalid', `${label}.status is unsupported`);
  if (value.status === 'conformant') validateConformance(value.conformance, `${label}.conformance`);
  else if (value.conformance !== null) fail('adapter-invalid', `${label}.conformance must be null unless conformant`);
  authority(value.authority, `${label}.authority`);
  return value;
}

export function validateAdapterCatalog(value) {
  const keys = ['adapters', 'digest', 'recordType', 'schemaVersion', 'updatedAt'];
  exactShape(value, keys, 'adapter catalog', 'adapter-catalog-invalid');
  if (value.schemaVersion !== 1 || value.recordType !== FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES.adapters) {
    fail('adapter-catalog-invalid', 'adapter catalog metadata is unsupported');
  }
  timestamp(value.updatedAt, 'adapter catalog.updatedAt');
  if (!Array.isArray(value.adapters) || value.adapters.length > 300) {
    fail('adapter-catalog-invalid', 'adapter catalog.adapters must be bounded');
  }
  const ids = new Set();
  value.adapters.forEach((entry, index) => {
    validateAdapter(entry, `adapter catalog.adapters[${index}]`);
    if (ids.has(entry.id)) fail('adapter-catalog-invalid', `adapter catalog duplicates ${entry.id}`);
    ids.add(entry.id);
  });
  rejectSensitiveMaterial(value, 'adapter catalog');
  return sealed(value, 'adapter catalog');
}

function validateRealization(value, label) {
  const keys = [
    'adapterIds', 'availability', 'checkedAt', 'enabled', 'expiresAt', 'health',
    'installationState', 'providerRef', 'sourceDigest',
  ];
  exactShape(value, keys, label, 'realization-invalid');
  stableId(value.providerRef, `${label}.providerRef`);
  if (!String(value.providerRef).startsWith('provider:')) {
    fail('realization-invalid', `${label}.providerRef must reference a provider`);
  }
  digest(value.sourceDigest, `${label}.sourceDigest`);
  if (!INSTALLATION_STATES.has(value.installationState)) {
    fail('realization-invalid', `${label}.installationState is unsupported`);
  }
  if (!AVAILABILITY.has(value.availability)) fail('realization-invalid', `${label}.availability is unsupported`);
  if (!HEALTH.has(value.health)) fail('realization-invalid', `${label}.health is unsupported`);
  if (typeof value.enabled !== 'boolean') fail('realization-invalid', `${label}.enabled must be boolean`);
  timestamp(value.checkedAt, `${label}.checkedAt`, { nullable: true });
  timestamp(value.expiresAt, `${label}.expiresAt`, { nullable: true });
  stableIdList(value.adapterIds, `${label}.adapterIds`);
  if (value.installationState === 'not-installed') {
    if (value.availability !== 'unknown' || value.health !== 'unknown' || value.enabled
      || value.checkedAt !== null || value.expiresAt !== null || value.adapterIds.length) {
      fail('realization-invalid', `${label} not-installed state may not claim runtime evidence`);
    }
  } else {
    if (value.checkedAt === null || value.expiresAt === null) {
      fail('realization-invalid', `${label} installed state requires bounded evidence timestamps`);
    }
    if (Date.parse(value.expiresAt) <= Date.parse(value.checkedAt)) {
      fail('realization-invalid', `${label}.expiresAt must follow checkedAt`);
    }
    if (value.availability === 'available' && !['healthy', 'degraded'].includes(value.health)) {
      fail('realization-invalid', `${label} available state requires healthy or degraded health`);
    }
    if (value.availability === 'unavailable' && value.health !== 'failed') {
      fail('realization-invalid', `${label} unavailable state requires failed health`);
    }
    if (value.enabled && (value.availability !== 'available' || !['healthy', 'degraded'].includes(value.health))) {
      fail('realization-invalid', `${label} enabled state requires an available healthy/degraded runtime`);
    }
  }
  return value;
}

export function validateRealizationCatalog(value) {
  const keys = ['deviceRef', 'digest', 'providerRealizations', 'recordType', 'schemaVersion', 'updatedAt'];
  exactShape(value, keys, 'realization catalog', 'realization-catalog-invalid');
  if (value.schemaVersion !== 1 || value.recordType !== FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES.realizations) {
    fail('realization-catalog-invalid', 'realization catalog metadata is unsupported');
  }
  stableId(value.deviceRef, 'realization catalog.deviceRef');
  if (!String(value.deviceRef).startsWith('device:')) {
    fail('realization-catalog-invalid', 'realization catalog.deviceRef must be privacy-safe');
  }
  timestamp(value.updatedAt, 'realization catalog.updatedAt');
  if (!Array.isArray(value.providerRealizations) || value.providerRealizations.length > 300) {
    fail('realization-catalog-invalid', 'realization catalog.providerRealizations must be bounded');
  }
  const providers = new Set();
  value.providerRealizations.forEach((entry, index) => {
    validateRealization(entry, `realization catalog.providerRealizations[${index}]`);
    if (providers.has(entry.providerRef)) {
      fail('realization-catalog-invalid', `realization catalog duplicates ${entry.providerRef}`);
    }
    providers.add(entry.providerRef);
  });
  rejectSensitiveMaterial(value, 'realization catalog');
  return sealed(value, 'realization catalog');
}

function validateMatchCandidate(entry, index) {
  const label = `match plan.candidates[${index}]`;
  exactShape(entry, [
    'adapterId', 'adoptionDigest', 'adoptionId', 'bindingId', 'degraded', 'providerRef',
    'reasons', 'sourceDigest', 'status',
  ], label, 'match-plan-invalid');
  stableId(entry.providerRef, `${label}.providerRef`);
  if (entry.bindingId !== null) stableId(entry.bindingId, `${label}.bindingId`);
  if (entry.adapterId !== null) stableId(entry.adapterId, `${label}.adapterId`);
  if (entry.adoptionId !== null) {
    stableId(entry.adoptionId, `${label}.adoptionId`);
    if (!entry.adoptionId.startsWith('adoption-')) {
      fail('match-plan-invalid', `${label}.adoptionId must reference the project adoption owner`);
    }
    digest(entry.adoptionDigest, `${label}.adoptionDigest`);
  } else if (entry.adoptionDigest !== null) {
    fail('match-plan-invalid', `${label}.adoptionDigest requires adoptionId`);
  }
  if (entry.sourceDigest !== null) digest(entry.sourceDigest, `${label}.sourceDigest`);
  if (!MATCH_STATUS.has(entry.status)) fail('match-plan-invalid', `${label}.status is unsupported`);
  if (typeof entry.degraded !== 'boolean') fail('match-plan-invalid', `${label}.degraded must be boolean`);
  stableIdList(entry.reasons, `${label}.reasons`);
}

export function validateMatchPlan(value) {
  const keys = [
    'adoptionRegistryDigest', 'authority', 'candidates', 'createdAt', 'digest', 'issues',
    'projectRef', 'recordType', 'requestDigest', 'schemaVersion', 'selected', 'status',
  ];
  exactShape(value, keys, 'match plan', 'match-plan-invalid');
  if (value.schemaVersion !== 1 || value.recordType !== FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES.matchPlan) {
    fail('match-plan-invalid', 'match plan metadata is unsupported');
  }
  if (!MATCH_STATUS.has(value.status)) fail('match-plan-invalid', 'match plan.status is unsupported');
  projectRef(value.projectRef, 'match plan.projectRef');
  digest(value.adoptionRegistryDigest, 'match plan.adoptionRegistryDigest', { nullable: true });
  digest(value.requestDigest, 'match plan.requestDigest');
  timestamp(value.createdAt, 'match plan.createdAt');
  if (!Array.isArray(value.candidates) || value.candidates.length > 300) {
    fail('match-plan-invalid', 'match plan.candidates must be bounded');
  }
  value.candidates.forEach(validateMatchCandidate);
  const readyStatus = ['READY', 'READY_DEGRADED'].includes(value.status);
  if (readyStatus && value.selected === null) {
    fail('match-plan-invalid', 'ready match plan requires selected');
  }
  if (!readyStatus && value.selected !== null) {
    fail('match-plan-invalid', 'non-ready match plan may not select a candidate');
  }
  if (value.selected !== null) {
    exactShape(value.selected, [
      'adapterId', 'adoptionDigest', 'adoptionId', 'bindingId', 'providerRef', 'sourceDigest',
    ], 'match plan.selected', 'match-plan-invalid');
    stableId(value.selected.providerRef, 'match plan.selected.providerRef');
    stableId(value.selected.bindingId, 'match plan.selected.bindingId');
    stableId(value.selected.adapterId, 'match plan.selected.adapterId');
    stableId(value.selected.adoptionId, 'match plan.selected.adoptionId');
    if (!value.selected.adoptionId.startsWith('adoption-')) {
      fail('match-plan-invalid', 'match plan.selected.adoptionId must reference project adoption');
    }
    digest(value.selected.adoptionDigest, 'match plan.selected.adoptionDigest');
    digest(value.selected.sourceDigest, 'match plan.selected.sourceDigest');
    if (value.adoptionRegistryDigest === null) {
      fail('match-plan-invalid', 'selected match requires an adoption registry digest');
    }
    const selectedCandidate = value.candidates.find((entry) => (
      entry.providerRef === value.selected.providerRef
      && entry.adoptionId === value.selected.adoptionId
      && entry.adoptionDigest === value.selected.adoptionDigest
      && entry.bindingId === value.selected.bindingId
      && entry.adapterId === value.selected.adapterId
      && entry.sourceDigest === value.selected.sourceDigest
    ));
    if (!selectedCandidate || selectedCandidate.status !== value.status) {
      fail('match-plan-invalid', 'selected must reference a matching ready candidate');
    }
  }
  for (const entry of value.candidates) {
    if (['READY', 'READY_DEGRADED'].includes(entry.status)
      && (entry.adoptionId === null || entry.adoptionDigest === null)) {
      fail('match-plan-invalid', 'ready candidate requires an exact project adoption');
    }
  }
  stableIdList(value.issues, 'match plan.issues');
  authority(value.authority, 'match plan.authority');
  return sealed(value, 'match plan');
}
