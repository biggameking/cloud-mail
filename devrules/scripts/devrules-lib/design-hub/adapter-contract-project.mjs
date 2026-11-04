import { assertDesignHubRelativePath } from './contract.mjs';
import { DIRECTION_AXIS_KEYS } from './direction-contract.mjs';
import { DESIGN_PROJECT_COMPILATION_CAPABILITY, ADAPTER_TARGETS, ADAPTER_PREREQUISITES, SAFE_ID, OWNER_KINDS, STRUCTURED_SOURCE_KINDS, SOURCE_PRIORITY, fail, exact, string, booleanValue, numberValue, enumValue, array, stringArray, safeId, digest, projectRef, authority, sameStringSet } from './adapter-contract-primitives.mjs';

export function validateAuthorityRoot(value, contractPath) {
  exact(value, ['path', 'digest', 'fileCount', 'kind'], [
    'path', 'digest', 'fileCount', 'kind',
  ], contractPath);
  assertDesignHubRelativePath(value.path, `${contractPath}.path`);
  digest(value.digest, `${contractPath}.digest`);
  numberValue(value.fileCount, `${contractPath}.fileCount`, {
    min: 1, max: 4096, integer: true,
  });
  enumValue(value.kind, ['product-authority', 'design-authority'], `${contractPath}.kind`);
}
export function validateStructuredSource(value, contractPath) {
  exact(value, ['path', 'digest', 'size', 'kind', 'target'], [
    'path', 'digest', 'size', 'kind', 'target',
  ], contractPath);
  assertDesignHubRelativePath(value.path, `${contractPath}.path`);
  digest(value.digest, `${contractPath}.digest`);
  numberValue(value.size, `${contractPath}.size`, {
    min: 0, max: 16 * 1024 * 1024, integer: true,
  });
  enumValue(value.kind, STRUCTURED_SOURCE_KINDS, `${contractPath}.kind`);
  enumValue(value.target, ADAPTER_TARGETS, `${contractPath}.target`);
}
export function validateProjectOwner(value, contractPath) {
  exact(value, ['id', 'kind', 'path', 'digest', 'disposition'], [
    'id', 'kind', 'path', 'digest', 'disposition',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  enumValue(value.kind, ['component', 'token', 'asset'], `${contractPath}.kind`);
  assertDesignHubRelativePath(value.path, `${contractPath}.path`);
  digest(value.digest, `${contractPath}.digest`);
  if (value.disposition !== 'preserve') fail('project-owner-disposition', `${contractPath}.disposition`);
}

export function validateProjectAdapterSnapshot(value) {
  exact(value, [
    'schemaVersion', 'snapshotId', 'capability', 'projectRef', 'authority',
    'status', 'targets', 'sourcePriority', 'authorityRoots', 'structuredSources',
    'owners', 'limits', 'projectWrites', 'networkRequests',
  ], [
    'schemaVersion', 'snapshotId', 'capability', 'projectRef', 'authority',
    'status', 'targets', 'sourcePriority', 'authorityRoots', 'structuredSources',
    'owners', 'limits', 'projectWrites', 'networkRequests',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.snapshotId, '$.snapshotId');
  if (value.capability !== DESIGN_PROJECT_COMPILATION_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  projectRef(value.projectRef, '$.projectRef');
  authority(value.authority, '$.authority');
  enumValue(value.status, ['ready', 'coarse', 'conflict', 'truncated'], '$.status');
  stringArray(value.targets, '$.targets', {
    min: 1, max: ADAPTER_TARGETS.length, unique: true,
  }).forEach((entry, index) => enumValue(entry, ADAPTER_TARGETS, `$.targets[${index}]`));
  stringArray(value.sourcePriority, '$.sourcePriority', {
    min: SOURCE_PRIORITY.length, max: SOURCE_PRIORITY.length, unique: true,
  });
  if (!sameStringSet(value.sourcePriority, SOURCE_PRIORITY)
    || value.sourcePriority.some((entry, index) => entry !== SOURCE_PRIORITY[index])) {
    fail('source-priority-mismatch', '$.sourcePriority');
  }
  const rootPaths = new Set();
  array(value.authorityRoots, '$.authorityRoots', { max: 64 }).forEach((entry, index) => {
    validateAuthorityRoot(entry, `$.authorityRoots[${index}]`);
    const key = `${entry.kind}:${entry.path}`;
    if (rootPaths.has(key)) fail('authority-root-duplicate', `$.authorityRoots[${index}]`);
    rootPaths.add(key);
  });
  const sourcePaths = new Set();
  array(value.structuredSources, '$.structuredSources', { max: 4096 })
    .forEach((entry, index) => {
      validateStructuredSource(entry, `$.structuredSources[${index}]`);
      if (sourcePaths.has(entry.path)) {
        fail('structured-source-duplicate', `$.structuredSources[${index}].path`);
      }
      sourcePaths.add(entry.path);
    });
  const ownerIds = new Set();
  const ownerPaths = new Set();
  array(value.owners, '$.owners', { max: 4096 }).forEach((entry, index) => {
    validateProjectOwner(entry, `$.owners[${index}]`);
    if (ownerIds.has(entry.id)) fail('project-owner-id-duplicate', `$.owners[${index}].id`);
    if (ownerPaths.has(entry.path)) fail('project-owner-path-duplicate', `$.owners[${index}].path`);
    ownerIds.add(entry.id);
    ownerPaths.add(entry.path);
  });
  exact(value.limits, [
    'maxFiles', 'maxFileBytes', 'maxDepth', 'observedFiles', 'truncated',
  ], [
    'maxFiles', 'maxFileBytes', 'maxDepth', 'observedFiles', 'truncated',
  ], '$.limits');
  numberValue(value.limits.maxFiles, '$.limits.maxFiles', { min: 1, max: 100000, integer: true });
  numberValue(value.limits.maxFileBytes, '$.limits.maxFileBytes', { min: 1, max: 64 * 1024 * 1024, integer: true });
  numberValue(value.limits.maxDepth, '$.limits.maxDepth', { min: 1, max: 32, integer: true });
  numberValue(value.limits.observedFiles, '$.limits.observedFiles', { min: 0, max: 100000, integer: true });
  booleanValue(value.limits.truncated, '$.limits.truncated');
  if ((value.status === 'truncated') !== value.limits.truncated) fail('snapshot-truncation-state', '$.status');
  if (value.projectWrites !== 0) fail('project-write-boundary', '$.projectWrites');
  if (value.networkRequests !== 0) fail('network-boundary', '$.networkRequests');
}

export function validateProjectCompilationRequest(value) {
  exact(value, [
    'schemaVersion', 'requestId', 'capability', 'projectRef', 'authority',
    'intentDigest', 'candidateSetDigest', 'decisionReceiptDigest',
    'selectedCandidateId', 'targetSurfaceIds', 'requestedAdapterIds',
    'outputMode', 'projectStackPolicy', 'permissions', 'policies',
  ], [
    'schemaVersion', 'requestId', 'capability', 'projectRef', 'authority',
    'intentDigest', 'candidateSetDigest', 'decisionReceiptDigest',
    'selectedCandidateId', 'targetSurfaceIds', 'requestedAdapterIds',
    'outputMode', 'projectStackPolicy', 'permissions', 'policies',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.requestId, '$.requestId');
  if (value.capability !== DESIGN_PROJECT_COMPILATION_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  projectRef(value.projectRef, '$.projectRef');
  authority(value.authority, '$.authority');
  digest(value.intentDigest, '$.intentDigest');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  digest(value.decisionReceiptDigest, '$.decisionReceiptDigest');
  safeId(value.selectedCandidateId, '$.selectedCandidateId');
  stringArray(value.targetSurfaceIds, '$.targetSurfaceIds', {
    min: 1, max: 64, unique: true, pattern: SAFE_ID,
  });
  stringArray(value.requestedAdapterIds, '$.requestedAdapterIds', {
    min: 1, max: 32, unique: true, pattern: SAFE_ID,
  });
  if (!value.requestedAdapterIds.includes('project-native')) {
    fail('project-native-adapter-required', '$.requestedAdapterIds');
  }
  if (value.outputMode !== 'plan-only') fail('output-mode-boundary', '$.outputMode');
  if (value.projectStackPolicy !== 'preserve') {
    fail('project-stack-policy', '$.projectStackPolicy');
  }
  exact(value.permissions, [
    'install', 'externalExecution', 'network', 'projectWrite', 'authorityPromotion',
  ], [
    'install', 'externalExecution', 'network', 'projectWrite', 'authorityPromotion',
  ], '$.permissions');
  for (const key of Object.keys(value.permissions)) {
    if (value.permissions[key] !== false) fail('cloud-permission-forbidden', `$.permissions.${key}`);
  }
  exact(value.policies, [
    'structuredBeforePixels', 'externalAdoption', 'healthyStackMigration',
    'generatedFiles', 'reducedMotion', 'performanceEvidence',
  ], [
    'structuredBeforePixels', 'externalAdoption', 'healthyStackMigration',
    'generatedFiles', 'reducedMotion', 'performanceEvidence',
  ], '$.policies');
  if (value.policies.structuredBeforePixels !== true
    || value.policies.externalAdoption !== 'explicit'
    || value.policies.healthyStackMigration !== 'forbidden'
    || value.policies.generatedFiles !== 'owner-and-regeneration-required'
    || value.policies.reducedMotion !== 'required-for-motion'
    || value.policies.performanceEvidence !== 'required-before-runtime-adoption') {
    fail('compilation-policy-mismatch', '$.policies');
  }
}

export function validateDirectionProjection(value, contractPath) {
  exact(value, [
    'thesis', 'signatureMove', 'axes', 'paletteGovernance', 'containerGovernance',
  ], [
    'thesis', 'signatureMove', 'axes', 'paletteGovernance', 'containerGovernance',
  ], contractPath);
  string(value.thesis, `${contractPath}.thesis`, { min: 30, max: 1600 });
  exact(value.signatureMove, ['id', 'description', 'productRationale'], [
    'id', 'description', 'productRationale',
  ], `${contractPath}.signatureMove`);
  safeId(value.signatureMove.id, `${contractPath}.signatureMove.id`);
  string(value.signatureMove.description, `${contractPath}.signatureMove.description`, { min: 20, max: 1200 });
  string(value.signatureMove.productRationale, `${contractPath}.signatureMove.productRationale`, { min: 20, max: 1200 });
  exact(value.axes, DIRECTION_AXIS_KEYS, DIRECTION_AXIS_KEYS, `${contractPath}.axes`);
  for (const axis of DIRECTION_AXIS_KEYS) {
    const entry = value.axes[axis];
    exact(entry, ['strategy', 'description', 'signals'], [
      'strategy', 'description', 'signals',
    ], `${contractPath}.axes.${axis}`);
    safeId(entry.strategy, `${contractPath}.axes.${axis}.strategy`);
    string(entry.description, `${contractPath}.axes.${axis}.description`, { min: 16, max: 1200 });
    stringArray(entry.signals, `${contractPath}.axes.${axis}.signals`, {
      min: 1, max: 24, unique: true, pattern: SAFE_ID,
    });
  }
  exact(value.paletteGovernance, [
    'gradientUsed', 'gradientHues', 'semanticRole', 'rationale',
  ], [
    'gradientUsed', 'gradientHues', 'semanticRole', 'rationale',
  ], `${contractPath}.paletteGovernance`);
  booleanValue(value.paletteGovernance.gradientUsed, `${contractPath}.paletteGovernance.gradientUsed`);
  stringArray(value.paletteGovernance.gradientHues, `${contractPath}.paletteGovernance.gradientHues`, {
    max: 12, unique: true, pattern: SAFE_ID,
  });
  enumValue(value.paletteGovernance.semanticRole, [
    'none', 'brand', 'data', 'state', 'material', 'spatial',
  ], `${contractPath}.paletteGovernance.semanticRole`);
  string(value.paletteGovernance.rationale, `${contractPath}.paletteGovernance.rationale`, {
    allowEmpty: true, min: 0, max: 1000,
  });
  exact(value.containerGovernance, [
    'surfaceStrategy', 'maxContainmentDepth', 'containerBudget', 'rationale',
  ], [
    'surfaceStrategy', 'maxContainmentDepth', 'containerBudget', 'rationale',
  ], `${contractPath}.containerGovernance`);
  enumValue(value.containerGovernance.surfaceStrategy, [
    'direct-content', 'mixed', 'bounded-panels', 'canvas',
  ], `${contractPath}.containerGovernance.surfaceStrategy`);
  numberValue(value.containerGovernance.maxContainmentDepth,
    `${contractPath}.containerGovernance.maxContainmentDepth`, { min: 0, max: 2, integer: true });
  numberValue(value.containerGovernance.containerBudget,
    `${contractPath}.containerGovernance.containerBudget`, { min: 0, max: 6, integer: true });
  string(value.containerGovernance.rationale, `${contractPath}.containerGovernance.rationale`, { min: 12, max: 1000 });
}

export function validateAdapterDecision(value, contractPath) {
  exact(value, [
    'adapterId', 'disposition', 'prerequisiteStatus', 'missingPrerequisites',
    'reasons', 'installAllowed', 'executionAllowed', 'networkAllowed',
    'projectWriteAllowed', 'adoptionRequired', 'runtimeEvidenceRequired',
    'sourceDisposition',
  ], [
    'adapterId', 'disposition', 'prerequisiteStatus', 'missingPrerequisites',
    'reasons', 'installAllowed', 'executionAllowed', 'networkAllowed',
    'projectWriteAllowed', 'adoptionRequired', 'runtimeEvidenceRequired',
    'sourceDisposition',
  ], contractPath);
  safeId(value.adapterId, `${contractPath}.adapterId`);
  enumValue(value.disposition, [
    'selected-plan-only', 'candidate-only', 'excluded',
  ], `${contractPath}.disposition`);
  enumValue(value.prerequisiteStatus, [
    'pass', 'review-required', 'unavailable',
  ], `${contractPath}.prerequisiteStatus`);
  stringArray(value.missingPrerequisites, `${contractPath}.missingPrerequisites`, {
    max: ADAPTER_PREREQUISITES.length, unique: true,
  }).forEach((entry, index) => enumValue(
    entry,
    ADAPTER_PREREQUISITES,
    `${contractPath}.missingPrerequisites[${index}]`,
  ));
  stringArray(value.reasons, `${contractPath}.reasons`, {
    min: 1, max: 32, unique: true, itemMax: 1000,
  });
  for (const key of [
    'installAllowed', 'executionAllowed', 'networkAllowed', 'projectWriteAllowed',
  ]) {
    if (value[key] !== false) fail('adapter-cloud-effect-forbidden', `${contractPath}.${key}`);
  }
  booleanValue(value.adoptionRequired, `${contractPath}.adoptionRequired`);
  booleanValue(value.runtimeEvidenceRequired, `${contractPath}.runtimeEvidenceRequired`);
  enumValue(value.sourceDisposition, [
    'project-owned', 'reference-only', 'research-only', 'blocked',
  ], `${contractPath}.sourceDisposition`);
  if (value.disposition === 'selected-plan-only'
    && (value.adapterId !== 'project-native' || value.adoptionRequired)) {
    fail('selected-adapter-policy', contractPath);
  }
  if (value.adapterId !== 'project-native' && value.disposition !== 'excluded'
    && !value.adoptionRequired) {
    fail('external-adoption-required', contractPath);
  }
}

export function validateCompilationOwnerMapping(value, contractPath) {
  exact(value, [
    'id', 'kind', 'candidateDisposition', 'candidateSource', 'sourceStatus',
    'projectOwnerId', 'action', 'rationale',
  ], [
    'id', 'kind', 'candidateDisposition', 'candidateSource', 'sourceStatus',
    'projectOwnerId', 'action', 'rationale',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  enumValue(value.kind, OWNER_KINDS, `${contractPath}.kind`);
  enumValue(value.candidateDisposition, ['reuse', 'extend', 'new'], `${contractPath}.candidateDisposition`);
  string(value.candidateSource, `${contractPath}.candidateSource`, {
    allowEmpty: true, min: 0, max: 500,
  });
  if (value.candidateSource) assertDesignHubRelativePath(value.candidateSource, `${contractPath}.candidateSource`);
  enumValue(value.sourceStatus, ['observed', 'unresolved', 'new-owner'], `${contractPath}.sourceStatus`);
  safeId(value.projectOwnerId, `${contractPath}.projectOwnerId`, { allowEmpty: true });
  enumValue(value.action, [
    'reuse-owner', 'extend-owner-plan', 'create-owner-through-project-workflow',
    'resolve-owner-before-implementation',
  ], `${contractPath}.action`);
  string(value.rationale, `${contractPath}.rationale`, { min: 12, max: 1000 });
  if (value.sourceStatus === 'observed' && !value.projectOwnerId) {
    fail('observed-owner-id-required', contractPath);
  }
  if (value.sourceStatus !== 'observed' && value.projectOwnerId) {
    fail('unresolved-owner-id-forbidden', contractPath);
  }
}

export function validateAssetRequirement(value, contractPath) {
  exact(value, [
    'id', 'kind', 'reason', 'rightsMode', 'blocking', 'disposition',
  ], [
    'id', 'kind', 'reason', 'rightsMode', 'blocking', 'disposition',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  safeId(value.kind, `${contractPath}.kind`);
  string(value.reason, `${contractPath}.reason`, { min: 12, max: 1000 });
  enumValue(value.rightsMode, [
    'none', 'project-owned', 'original-required', 'licensed-required',
  ], `${contractPath}.rightsMode`);
  booleanValue(value.blocking, `${contractPath}.blocking`);
  enumValue(value.disposition, [
    'none', 'project-owned', 'original-required', 'licensed-required',
  ], `${contractPath}.disposition`);
}

export function validateUnresolved(value, contractPath) {
  exact(value, ['id', 'kind', 'description', 'blockingFor', 'adapterId'], [
    'id', 'kind', 'description', 'blockingFor', 'adapterId',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  enumValue(value.kind, [
    'project-authority', 'project-owner', 'adapter-prerequisite', 'adapter-adoption',
    'asset-rights', 'runtime-evidence', 'performance', 'reduced-motion',
  ], `${contractPath}.kind`);
  string(value.description, `${contractPath}.description`, { min: 12, max: 1200 });
  enumValue(value.blockingFor, [
    'project-implementation', 'adapter-adoption', 'local-acceptance',
  ], `${contractPath}.blockingFor`);
  safeId(value.adapterId, `${contractPath}.adapterId`, { allowEmpty: true });
}

export function validateProjectCompilationPlan(value) {
  exact(value, [
    'schemaVersion', 'planId', 'capability', 'mode', 'requestDigest',
    'registryDigest', 'sourceAtlasDigest', 'projectSnapshotDigest', 'projectRef',
    'authority', 'intentDigest', 'candidateSetDigest', 'decisionReceiptDigest',
    'selectedCandidateId', 'selectedCandidateDigest', 'targetSurfaceIds',
    'sourcePriority', 'directionProjection', 'adapterDecisions', 'ownerMappings',
    'assetRequirements', 'implementationRisk', 'generatedFilePlan', 'unresolved',
    'writeBoundary', 'status',
  ], [
    'schemaVersion', 'planId', 'capability', 'mode', 'requestDigest',
    'registryDigest', 'sourceAtlasDigest', 'projectSnapshotDigest', 'projectRef',
    'authority', 'intentDigest', 'candidateSetDigest', 'decisionReceiptDigest',
    'selectedCandidateId', 'selectedCandidateDigest', 'targetSurfaceIds',
    'sourcePriority', 'directionProjection', 'adapterDecisions', 'ownerMappings',
    'assetRequirements', 'implementationRisk', 'generatedFilePlan', 'unresolved',
    'writeBoundary', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.planId, '$.planId');
  if (value.capability !== DESIGN_PROJECT_COMPILATION_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  if (value.mode !== 'plan-only') fail('plan-mode-boundary', '$.mode');
  for (const key of [
    'requestDigest', 'registryDigest', 'sourceAtlasDigest', 'projectSnapshotDigest',
    'intentDigest', 'candidateSetDigest', 'decisionReceiptDigest',
    'selectedCandidateDigest',
  ]) digest(value[key], `$.${key}`);
  projectRef(value.projectRef, '$.projectRef');
  authority(value.authority, '$.authority');
  safeId(value.selectedCandidateId, '$.selectedCandidateId');
  stringArray(value.targetSurfaceIds, '$.targetSurfaceIds', {
    min: 1, max: 64, unique: true, pattern: SAFE_ID,
  });
  stringArray(value.sourcePriority, '$.sourcePriority', {
    min: SOURCE_PRIORITY.length, max: SOURCE_PRIORITY.length, unique: true,
  });
  if (value.sourcePriority.some((entry, index) => entry !== SOURCE_PRIORITY[index])) {
    fail('source-priority-mismatch', '$.sourcePriority');
  }
  validateDirectionProjection(value.directionProjection, '$.directionProjection');
  const decisionIds = new Set();
  array(value.adapterDecisions, '$.adapterDecisions', { min: 1, max: 32 })
    .forEach((entry, index) => {
      validateAdapterDecision(entry, `$.adapterDecisions[${index}]`);
      if (decisionIds.has(entry.adapterId)) {
        fail('adapter-decision-duplicate', `$.adapterDecisions[${index}].adapterId`);
      }
      decisionIds.add(entry.adapterId);
    });
  if (!decisionIds.has('project-native')) fail('project-native-decision-required', '$.adapterDecisions');
  const ownerIds = new Set();
  array(value.ownerMappings, '$.ownerMappings', { min: 1, max: 128 })
    .forEach((entry, index) => {
      validateCompilationOwnerMapping(entry, `$.ownerMappings[${index}]`);
      if (ownerIds.has(entry.id)) fail('owner-mapping-duplicate', `$.ownerMappings[${index}].id`);
      ownerIds.add(entry.id);
    });
  const assetIds = new Set();
  array(value.assetRequirements, '$.assetRequirements', { max: 128 })
    .forEach((entry, index) => {
      validateAssetRequirement(entry, `$.assetRequirements[${index}]`);
      if (assetIds.has(entry.id)) fail('asset-requirement-duplicate', `$.assetRequirements[${index}].id`);
      assetIds.add(entry.id);
    });
  exact(value.implementationRisk, ['complexity', 'risks', 'performance', 'accessibility', 'fallback'], [
    'complexity', 'risks', 'performance', 'accessibility', 'fallback',
  ], '$.implementationRisk');
  enumValue(value.implementationRisk.complexity, ['low', 'medium', 'high'], '$.implementationRisk.complexity');
  for (const key of ['risks', 'performance', 'accessibility']) {
    stringArray(value.implementationRisk[key], `$.implementationRisk.${key}`, {
      max: 32, unique: true, itemMax: 1000,
    });
  }
  stringArray(value.implementationRisk.fallback, '$.implementationRisk.fallback', {
    min: 1, max: 32, unique: true, itemMax: 1000,
  });
  if (!Array.isArray(value.generatedFilePlan) || value.generatedFilePlan.length !== 0) {
    fail('generated-file-plan-empty-cloud', '$.generatedFilePlan');
  }
  const unresolvedIds = new Set();
  array(value.unresolved, '$.unresolved', { max: 256 }).forEach((entry, index) => {
    validateUnresolved(entry, `$.unresolved[${index}]`);
    if (unresolvedIds.has(entry.id)) fail('unresolved-id-duplicate', `$.unresolved[${index}].id`);
    unresolvedIds.add(entry.id);
  });
  exact(value.writeBoundary, [
    'projectWrites', 'productionUiWrites', 'authorityPromotions',
    'dependencyInstalls', 'externalExecutions', 'networkRequests',
  ], [
    'projectWrites', 'productionUiWrites', 'authorityPromotions',
    'dependencyInstalls', 'externalExecutions', 'networkRequests',
  ], '$.writeBoundary');
  for (const key of Object.keys(value.writeBoundary)) {
    if (value.writeBoundary[key] !== 0) fail('plan-effect-boundary', `$.writeBoundary.${key}`);
  }
  enumValue(value.status, ['ready', 'ready-with-unresolved'], '$.status');
  if ((value.unresolved.length > 0) !== (value.status === 'ready-with-unresolved')) {
    fail('plan-status-mismatch', '$.status');
  }
}

export function validateProjectCompilationReceipt(value) {
  exact(value, [
    'schemaVersion', 'command', 'status', 'capability', 'requestDigest',
    'planDigest', 'registryDigest', 'sourceAtlasDigest', 'projectSnapshotDigest',
    'selectedCandidateId', 'projectWrites', 'productionUiWrites',
    'authorityPromotions', 'dependencyInstalls', 'externalExecutions',
    'networkRequests', 'cloudEvidence', 'localValidation', 'limitations',
  ], [
    'schemaVersion', 'command', 'status', 'capability', 'requestDigest',
    'planDigest', 'registryDigest', 'sourceAtlasDigest', 'projectSnapshotDigest',
    'selectedCandidateId', 'projectWrites', 'productionUiWrites',
    'authorityPromotions', 'dependencyInstalls', 'externalExecutions',
    'networkRequests', 'cloudEvidence', 'localValidation', 'limitations',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  if (value.command !== 'design-hub adapter plan') fail('receipt-command', '$.command');
  enumValue(value.status, ['ready', 'ready-with-unresolved'], '$.status');
  if (value.capability !== DESIGN_PROJECT_COMPILATION_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  for (const key of [
    'requestDigest', 'planDigest', 'registryDigest', 'sourceAtlasDigest',
    'projectSnapshotDigest',
  ]) digest(value[key], `$.${key}`);
  safeId(value.selectedCandidateId, '$.selectedCandidateId');
  for (const key of [
    'projectWrites', 'productionUiWrites', 'authorityPromotions',
    'dependencyInstalls', 'externalExecutions', 'networkRequests',
  ]) {
    if (value[key] !== 0) fail('receipt-effect-boundary', `$.${key}`);
  }
  if (value.cloudEvidence !== 'source-plan-only') fail('cloud-evidence-boundary', '$.cloudEvidence');
  if (value.localValidation !== 'deferred') fail('local-validation-boundary', '$.localValidation');
  stringArray(value.limitations, '$.limitations', {
    min: 1, max: 32, unique: true, itemMax: 500,
  });
}
