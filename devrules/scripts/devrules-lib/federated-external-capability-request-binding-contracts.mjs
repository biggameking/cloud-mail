import {
  BINDING_STATES,
  FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES,
  FEDERATED_EXTERNAL_CAPABILITY_SCHEMA_VERSION,
  budget,
  capability,
  digest,
  exactShape,
  fail,
  fallback,
  governedRefList,
  permissions,
  projectRef,
  rejectSensitiveMaterial,
  sealed,
  stableId,
  stableIdList,
  timestamp,
} from './federated-external-capability-core.mjs';

export function validateCapabilityRequest(value) {
  const keys = [
    'allowDegraded', 'budget', 'capability', 'createdAt', 'digest', 'evidenceRequired',
    'expiresAt', 'fallback', 'host', 'id', 'inputKinds', 'outputKinds', 'permissions',
    'platform', 'projectConstraints', 'projectRef', 'recordType', 'scenario', 'schemaVersion',
    'useCase',
  ];
  exactShape(value, keys, 'capability request', 'capability-request-invalid');
  if (value.schemaVersion !== FEDERATED_EXTERNAL_CAPABILITY_SCHEMA_VERSION
    || value.recordType !== FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES.request) {
    fail('capability-request-invalid', 'capability request metadata is unsupported');
  }
  stableId(value.id, 'capability request.id');
  projectRef(value.projectRef, 'capability request.projectRef');
  capability(value.capability, 'capability request.capability');
  stableId(value.scenario, 'capability request.scenario');
  stableId(value.host, 'capability request.host');
  stableId(value.platform, 'capability request.platform');
  if (value.useCase !== null) stableId(value.useCase, 'capability request.useCase');
  stableIdList(value.projectConstraints, 'capability request.projectConstraints');
  stableIdList(value.inputKinds, 'capability request.inputKinds', { min: 1 });
  stableIdList(value.outputKinds, 'capability request.outputKinds', { min: 1 });
  permissions(value.permissions, 'capability request.permissions');
  budget(value.budget, 'capability request.budget');
  governedRefList(value.evidenceRequired, 'capability request.evidenceRequired');
  if (typeof value.allowDegraded !== 'boolean') {
    fail('capability-request-invalid', 'capability request.allowDegraded must be boolean');
  }
  fallback(value.fallback, 'capability request.fallback');
  timestamp(value.createdAt, 'capability request.createdAt');
  timestamp(value.expiresAt, 'capability request.expiresAt');
  if (Date.parse(value.expiresAt) <= Date.parse(value.createdAt)) {
    fail('capability-request-invalid', 'capability request.expiresAt must follow createdAt');
  }
  rejectSensitiveMaterial(value, 'capability request');
  return sealed(value, 'capability request');
}

function validateBinding(value, domain, label) {
  const keys = [
    'budgetCeiling', 'capability', 'evidenceRefs', 'expiresAt', 'fallback', 'hosts', 'id',
    'offerDigest', 'outputAuthority', 'permissionsCeiling', 'platforms', 'providerRef',
    'reviewedAt', 'scenarios', 'sourceDigest', 'state',
  ];
  exactShape(value, keys, label, 'domain-binding-invalid');
  stableId(value.id, `${label}.id`);
  if (!String(value.id).startsWith(`binding:${domain}.`)) {
    fail('domain-binding-invalid', `${label}.id must be owned by ${domain}`);
  }
  stableId(value.providerRef, `${label}.providerRef`);
  if (!String(value.providerRef).startsWith('provider:')) {
    fail('domain-binding-invalid', `${label}.providerRef must reference a provider`);
  }
  capability(value.capability, `${label}.capability`);
  digest(value.sourceDigest, `${label}.sourceDigest`);
  digest(value.offerDigest, `${label}.offerDigest`);
  if (!BINDING_STATES.has(value.state)) fail('domain-binding-invalid', `${label}.state is unsupported`);
  stableIdList(value.scenarios, `${label}.scenarios`, { min: 1 });
  stableIdList(value.hosts, `${label}.hosts`, { min: 1 });
  stableIdList(value.platforms, `${label}.platforms`, { min: 1 });
  permissions(value.permissionsCeiling, `${label}.permissionsCeiling`);
  budget(value.budgetCeiling, `${label}.budgetCeiling`);
  if (value.outputAuthority !== 'candidate-only') {
    fail('domain-binding-invalid', `${label}.outputAuthority must be candidate-only`);
  }
  governedRefList(value.evidenceRefs, `${label}.evidenceRefs`);
  timestamp(value.reviewedAt, `${label}.reviewedAt`, { nullable: true });
  timestamp(value.expiresAt, `${label}.expiresAt`, { nullable: true });
  if (['pilot', 'approved'].includes(value.state)) {
    if (value.reviewedAt === null || value.expiresAt === null || value.evidenceRefs.length === 0) {
      fail('domain-binding-invalid', `${label} ${value.state} state requires review, expiry, and evidence`);
    }
    if (Date.parse(value.expiresAt) <= Date.parse(value.reviewedAt)) {
      fail('domain-binding-invalid', `${label}.expiresAt must follow reviewedAt`);
    }
  } else if (value.reviewedAt !== null || value.expiresAt !== null) {
    fail('domain-binding-invalid', `${label} non-active state may not claim active review timestamps`);
  }
  fallback(value.fallback, `${label}.fallback`);
  return value;
}

export function validateDomainBindingCatalog(value) {
  const keys = ['bindings', 'digest', 'domain', 'protocolVersion', 'recordType', 'schemaVersion', 'updatedAt'];
  exactShape(value, keys, 'domain binding catalog', 'domain-binding-catalog-invalid');
  if (value.schemaVersion !== 1
    || value.protocolVersion !== FEDERATED_EXTERNAL_CAPABILITY_SCHEMA_VERSION
    || value.recordType !== FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES.domainBindings) {
    fail('domain-binding-catalog-invalid', 'domain binding catalog metadata is unsupported');
  }
  stableId(value.domain, 'domain binding catalog.domain');
  timestamp(value.updatedAt, 'domain binding catalog.updatedAt');
  if (!Array.isArray(value.bindings) || value.bindings.length > 200) {
    fail('domain-binding-catalog-invalid', 'domain binding catalog.bindings must be bounded');
  }
  const ids = new Set();
  value.bindings.forEach((entry, index) => {
    validateBinding(entry, value.domain, `domain binding catalog.bindings[${index}]`);
    if (ids.has(entry.id)) {
      fail('domain-binding-catalog-invalid', `domain binding catalog duplicates ${entry.id}`);
    }
    ids.add(entry.id);
  });
  rejectSensitiveMaterial(value, 'domain binding catalog');
  return sealed(value, 'domain binding catalog');
}
