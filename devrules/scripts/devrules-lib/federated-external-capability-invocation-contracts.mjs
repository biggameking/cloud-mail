import {
  FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES,
  INVOCATION_STATUSES,
  authority,
  budget,
  capability,
  digest,
  exactShape,
  fail,
  governedRef,
  governedRefList,
  permissions,
  positiveInteger,
  projectRef,
  rejectSensitiveMaterial,
  sealed,
  stableId,
  stableIdList,
  timestamp,
} from './federated-external-capability-core.mjs';

export function validateInvocationPlan(value) {
  const keys = [
    'adapterDigest', 'adapterId', 'adoptionDigest', 'adoptionId', 'adoptionRegistryDigest',
    'authority', 'bindingDigest', 'bindingId', 'budget', 'capability', 'createdAt', 'digest',
    'evidenceRequired', 'expiresAt', 'id', 'inputRefs', 'outputWorkspaceRef', 'permissions',
    'projectRef', 'providerRef', 'recordType', 'requestDigest', 'schemaVersion', 'sourceDigest',
  ];
  exactShape(value, keys, 'invocation plan', 'invocation-plan-invalid');
  if (value.schemaVersion !== 1
    || value.recordType !== FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES.invocationPlan) {
    fail('invocation-plan-invalid', 'invocation plan metadata is unsupported');
  }
  stableId(value.id, 'invocation plan.id');
  if (!String(value.id).startsWith('invocation-plan:')) {
    fail('invocation-plan-invalid', 'invocation plan.id must use invocation-plan namespace');
  }
  projectRef(value.projectRef, 'invocation plan.projectRef');
  digest(value.requestDigest, 'invocation plan.requestDigest');
  digest(value.adoptionRegistryDigest, 'invocation plan.adoptionRegistryDigest');
  stableId(value.adoptionId, 'invocation plan.adoptionId');
  if (!value.adoptionId.startsWith('adoption-')) {
    fail('invocation-plan-invalid', 'invocation plan.adoptionId must reference project adoption');
  }
  digest(value.adoptionDigest, 'invocation plan.adoptionDigest');
  stableId(value.providerRef, 'invocation plan.providerRef');
  digest(value.sourceDigest, 'invocation plan.sourceDigest');
  stableId(value.bindingId, 'invocation plan.bindingId');
  digest(value.bindingDigest, 'invocation plan.bindingDigest');
  stableId(value.adapterId, 'invocation plan.adapterId');
  digest(value.adapterDigest, 'invocation plan.adapterDigest');
  capability(value.capability, 'invocation plan.capability');
  governedRefList(value.inputRefs, 'invocation plan.inputRefs', { min: 1 });
  governedRef(value.outputWorkspaceRef, 'invocation plan.outputWorkspaceRef');
  permissions(value.permissions, 'invocation plan.permissions');
  budget(value.budget, 'invocation plan.budget');
  governedRefList(value.evidenceRequired, 'invocation plan.evidenceRequired');
  timestamp(value.createdAt, 'invocation plan.createdAt');
  timestamp(value.expiresAt, 'invocation plan.expiresAt');
  if (Date.parse(value.expiresAt) <= Date.parse(value.createdAt)) {
    fail('invocation-plan-invalid', 'invocation plan.expiresAt must follow createdAt');
  }
  authority(value.authority, 'invocation plan.authority');
  rejectSensitiveMaterial(value, 'invocation plan');
  return sealed(value, 'invocation plan');
}

function validateOutputArtifact(value, label) {
  exactShape(value, ['artifactRef', 'digest', 'kind', 'sizeBytes'], label, 'invocation-receipt-invalid');
  governedRef(value.artifactRef, `${label}.artifactRef`);
  digest(value.digest, `${label}.digest`);
  stableId(value.kind, `${label}.kind`);
  positiveInteger(value.sizeBytes, `${label}.sizeBytes`);
}

export function validateInvocationReceipt(value, plan = null) {
  const keys = [
    'credentialAccessObserved', 'dataEgressObserved', 'digest', 'evidenceRefs', 'finishedAt',
    'id', 'inputDigests', 'issues', 'networkObserved', 'outputs', 'planDigest',
    'projectMutationObserved', 'recordType', 'schemaVersion', 'startedAt', 'status',
  ];
  exactShape(value, keys, 'invocation receipt', 'invocation-receipt-invalid');
  if (value.schemaVersion !== 1
    || value.recordType !== FEDERATED_EXTERNAL_CAPABILITY_RECORD_TYPES.invocationReceipt) {
    fail('invocation-receipt-invalid', 'invocation receipt metadata is unsupported');
  }
  stableId(value.id, 'invocation receipt.id');
  if (!String(value.id).startsWith('invocation-receipt:')) {
    fail('invocation-receipt-invalid', 'invocation receipt.id must use invocation-receipt namespace');
  }
  digest(value.planDigest, 'invocation receipt.planDigest');
  if (!INVOCATION_STATUSES.has(value.status)) {
    fail('invocation-receipt-invalid', 'invocation receipt.status is unsupported');
  }
  timestamp(value.startedAt, 'invocation receipt.startedAt');
  timestamp(value.finishedAt, 'invocation receipt.finishedAt');
  if (Date.parse(value.finishedAt) < Date.parse(value.startedAt)) {
    fail('invocation-receipt-invalid', 'invocation receipt.finishedAt precedes startedAt');
  }
  governedRefList(value.inputDigests, 'invocation receipt.inputDigests');
  if (!Array.isArray(value.outputs) || value.outputs.length > 100) {
    fail('invocation-receipt-invalid', 'invocation receipt.outputs must be bounded');
  }
  value.outputs.forEach((entry, index) => (
    validateOutputArtifact(entry, `invocation receipt.outputs[${index}]`)
  ));
  for (const key of [
    'networkObserved', 'dataEgressObserved', 'credentialAccessObserved',
    'projectMutationObserved',
  ]) {
    if (typeof value[key] !== 'boolean') {
      fail('invocation-receipt-invalid', `invocation receipt.${key} must be boolean`);
    }
  }
  stableIdList(value.issues, 'invocation receipt.issues');
  governedRefList(value.evidenceRefs, 'invocation receipt.evidenceRefs');
  if (plan !== null) {
    validateInvocationPlan(plan);
    if (value.planDigest !== plan.digest) {
      fail('invocation-receipt-invalid', 'invocation receipt does not bind the supplied plan');
    }
    if (value.networkObserved && !plan.permissions.network) {
      fail('invocation-observation-exceeded', 'receipt observed unauthorized network use');
    }
    if (value.dataEgressObserved && !plan.permissions.dataEgress) {
      fail('invocation-observation-exceeded', 'receipt observed unauthorized data egress');
    }
    if (value.credentialAccessObserved && !plan.permissions.secrets) {
      fail('invocation-observation-exceeded', 'receipt observed unauthorized credential access');
    }
    if (value.projectMutationObserved && !plan.permissions.projectWrite) {
      fail('invocation-observation-exceeded', 'receipt observed unauthorized project mutation');
    }
    const totalOutput = value.outputs.reduce((sum, entry) => sum + entry.sizeBytes, 0);
    if (totalOutput > plan.budget.maxOutputBytes) {
      fail('invocation-observation-exceeded', 'receipt output exceeds plan budget');
    }
  }
  rejectSensitiveMaterial(value, 'invocation receipt');
  return sealed(value, 'invocation receipt');
}
