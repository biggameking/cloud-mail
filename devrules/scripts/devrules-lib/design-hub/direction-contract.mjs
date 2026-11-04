import {
  assertDesignHubPublicSafe,
  assertDesignHubRelativePath,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';

export const DESIGN_DIRECTION_CAPABILITY = 'design.direction-synthesis@1';
export const DESIGN_DIRECTION_CONTRACT_KINDS = Object.freeze([
  'direction-synthesis-request',
  'direction-candidate-set',
  'candidate-workspace-receipt',
  'direction-retry-plan',
]);

export const DIRECTION_AXIS_KEYS = Object.freeze([
  'macrostructure',
  'hierarchy',
  'typography',
  'palette',
  'componentVoice',
  'materialImagery',
  'motion',
  'navigationInteraction',
]);

const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const VIEWPORT = /^\d{2,5}x\d{2,5}$/;

export class DesignDirectionContractError extends Error {
  constructor(code, contractPath = '$') {
    super(`Design Hub direction contract failed (${code}) at ${contractPath}`);
    this.name = 'DesignDirectionContractError';
    this.code = code;
    this.contractPath = contractPath;
  }
}

function fail(code, contractPath) {
  throw new DesignDirectionContractError(code, contractPath);
}

function object(value, contractPath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('object-required', contractPath);
  return value;
}

function exact(value, allowed, required, contractPath) {
  object(value, contractPath);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail('unknown-field', `${contractPath}.${key}`);
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) fail('missing-field', `${contractPath}.${key}`);
  }
  return value;
}

function string(value, contractPath, { min = 1, max = 2000, pattern = null, allowEmpty = false } = {}) {
  if (typeof value !== 'string') fail('string-required', contractPath);
  if (!allowEmpty && value.length < min) fail('string-too-short', contractPath);
  if (value.length > max) fail('string-too-long', contractPath);
  if (pattern && !pattern.test(value)) fail('string-pattern', contractPath);
  return value;
}

function numberValue(value, contractPath, { min = -Infinity, max = Infinity, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail('number-required', contractPath);
  if (integer && !Number.isSafeInteger(value)) fail('integer-required', contractPath);
  if (value < min || value > max) fail('number-range', contractPath);
  return value;
}

function booleanValue(value, contractPath) {
  if (typeof value !== 'boolean') fail('boolean-required', contractPath);
  return value;
}

function enumValue(value, allowed, contractPath) {
  if (!allowed.includes(value)) fail('enum-value', contractPath);
  return value;
}

function array(value, contractPath, { min = 0, max = 256, unique = false } = {}) {
  if (!Array.isArray(value)) fail('array-required', contractPath);
  if (value.length < min || value.length > max) fail('array-size', contractPath);
  if (unique) {
    const seen = new Set();
    for (const entry of value) {
      const identity = JSON.stringify(canonicalDesignHubValue(entry));
      if (seen.has(identity)) fail('array-duplicate', contractPath);
      seen.add(identity);
    }
  }
  return value;
}

function stringArray(value, contractPath, options = {}) {
  const values = array(value, contractPath, options);
  values.forEach((entry, index) => string(entry, `${contractPath}[${index}]`, {
    min: options.itemMin ?? 1,
    max: options.itemMax ?? 500,
    pattern: options.pattern ?? null,
    allowEmpty: options.allowEmpty ?? false,
  }));
  return values;
}

function safeId(value, contractPath) {
  return string(value, contractPath, { pattern: SAFE_ID, max: 120 });
}

function digest(value, contractPath) {
  return string(value, contractPath, { pattern: DIGEST, max: 71 });
}

function datetime(value, contractPath) {
  string(value, contractPath, { pattern: DATETIME, max: 24 });
  if (Number.isNaN(Date.parse(value))) fail('invalid-datetime', contractPath);
  return value;
}

function validateAxis(value, contractPath) {
  exact(value, ['strategy', 'description', 'signals'], ['strategy', 'description', 'signals'], contractPath);
  safeId(value.strategy, `${contractPath}.strategy`);
  string(value.description, `${contractPath}.description`, { min: 16, max: 1200 });
  stringArray(value.signals, `${contractPath}.signals`, {
    min: 1,
    max: 24,
    unique: true,
    pattern: SAFE_ID,
  });
}

function validateContentLock(value, contractPath) {
  exact(value, [
    'surfaceIds', 'fixtureIds', 'states', 'viewports', 'locale', 'appearance',
    'contentDigest', 'behaviorDigest', 'approvedLiteralMetrics',
  ], [
    'surfaceIds', 'fixtureIds', 'states', 'viewports', 'locale', 'appearance',
    'contentDigest', 'behaviorDigest', 'approvedLiteralMetrics',
  ], contractPath);
  stringArray(value.surfaceIds, `${contractPath}.surfaceIds`, { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.fixtureIds, `${contractPath}.fixtureIds`, { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.states, `${contractPath}.states`, { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.viewports, `${contractPath}.viewports`, { min: 1, unique: true, pattern: VIEWPORT });
  string(value.locale, `${contractPath}.locale`, { min: 2, max: 32, pattern: /^[a-z]{2,3}(?:-[A-Z]{2})?$/ });
  enumValue(value.appearance, ['light', 'dark', 'system'], `${contractPath}.appearance`);
  digest(value.contentDigest, `${contractPath}.contentDigest`);
  digest(value.behaviorDigest, `${contractPath}.behaviorDigest`);
  stringArray(value.approvedLiteralMetrics, `${contractPath}.approvedLiteralMetrics`, {
    max: 64,
    unique: true,
    itemMax: 80,
  });
}

function validateAntiReference(value, contractPath) {
  exact(value, ['id', 'description'], ['id', 'description'], contractPath);
  safeId(value.id, `${contractPath}.id`);
  string(value.description, `${contractPath}.description`, { min: 12, max: 1000 });
}

function validatePaletteGovernance(value, contractPath) {
  exact(value, [
    'gradientUsed', 'gradientHues', 'semanticRole', 'rationale',
  ], [
    'gradientUsed', 'gradientHues', 'semanticRole', 'rationale',
  ], contractPath);
  booleanValue(value.gradientUsed, `${contractPath}.gradientUsed`);
  stringArray(value.gradientHues, `${contractPath}.gradientHues`, {
    max: 12,
    unique: true,
    pattern: SAFE_ID,
  });
  enumValue(value.semanticRole, ['none', 'brand', 'data', 'state', 'material', 'spatial'], `${contractPath}.semanticRole`);
  string(value.rationale, `${contractPath}.rationale`, {
    allowEmpty: true,
    min: 0,
    max: 1000,
  });
  if (!value.gradientUsed && (value.gradientHues.length || value.semanticRole !== 'none' || value.rationale)) {
    fail('gradient-state-mismatch', contractPath);
  }
  if (value.gradientUsed && value.gradientHues.length < 2) fail('gradient-hues-required', `${contractPath}.gradientHues`);
}

function validateContainerGovernance(value, contractPath) {
  exact(value, [
    'surfaceStrategy', 'maxContainmentDepth', 'containerBudget', 'rationale',
  ], [
    'surfaceStrategy', 'maxContainmentDepth', 'containerBudget', 'rationale',
  ], contractPath);
  enumValue(value.surfaceStrategy, ['direct-content', 'mixed', 'bounded-panels', 'canvas'], `${contractPath}.surfaceStrategy`);
  numberValue(value.maxContainmentDepth, `${contractPath}.maxContainmentDepth`, { min: 0, max: 2, integer: true });
  numberValue(value.containerBudget, `${contractPath}.containerBudget`, { min: 0, max: 6, integer: true });
  string(value.rationale, `${contractPath}.rationale`, { min: 12, max: 1000 });
}

function validateSignatureMove(value, contractPath) {
  exact(value, ['id', 'description', 'productRationale'], ['id', 'description', 'productRationale'], contractPath);
  safeId(value.id, `${contractPath}.id`);
  string(value.description, `${contractPath}.description`, { min: 20, max: 1200 });
  string(value.productRationale, `${contractPath}.productRationale`, { min: 20, max: 1200 });
}

function validateAntiReferenceResponse(value, contractPath) {
  exact(value, ['antiReferenceId', 'response'], ['antiReferenceId', 'response'], contractPath);
  safeId(value.antiReferenceId, `${contractPath}.antiReferenceId`);
  string(value.response, `${contractPath}.response`, { min: 16, max: 1000 });
}

function validateOwnerMapping(value, contractPath) {
  exact(value, ['id', 'kind', 'disposition', 'source', 'rationale'], ['id', 'kind', 'disposition', 'source', 'rationale'], contractPath);
  safeId(value.id, `${contractPath}.id`);
  enumValue(value.kind, ['component', 'pattern', 'token', 'asset', 'content', 'motion', 'navigation'], `${contractPath}.kind`);
  enumValue(value.disposition, ['reuse', 'extend', 'new'], `${contractPath}.disposition`);
  string(value.source, `${contractPath}.source`, { allowEmpty: true, min: 0, max: 500 });
  if (value.source) assertDesignHubRelativePath(value.source, `${contractPath}.source`);
  if (value.disposition !== 'new' && !value.source) fail('owner-source-required', `${contractPath}.source`);
  if (value.disposition === 'new' && value.source) fail('new-owner-source-forbidden', `${contractPath}.source`);
  string(value.rationale, `${contractPath}.rationale`, { min: 12, max: 1000 });
}

function validateAssetGap(value, contractPath) {
  exact(value, ['id', 'kind', 'reason', 'rightsMode', 'blocking'], ['id', 'kind', 'reason', 'rightsMode', 'blocking'], contractPath);
  safeId(value.id, `${contractPath}.id`);
  safeId(value.kind, `${contractPath}.kind`);
  string(value.reason, `${contractPath}.reason`, { min: 12, max: 1000 });
  enumValue(value.rightsMode, ['none', 'project-owned', 'original-required', 'licensed-required'], `${contractPath}.rightsMode`);
  booleanValue(value.blocking, `${contractPath}.blocking`);
}

function validateImplementationRisk(value, contractPath) {
  exact(value, ['complexity', 'risks', 'performance', 'accessibility', 'fallback'], ['complexity', 'risks', 'performance', 'accessibility', 'fallback'], contractPath);
  enumValue(value.complexity, ['low', 'medium', 'high'], `${contractPath}.complexity`);
  for (const key of ['risks', 'performance', 'accessibility']) {
    stringArray(value[key], `${contractPath}.${key}`, { max: 32, unique: true, itemMax: 1000 });
  }
  stringArray(value.fallback, `${contractPath}.fallback`, { min: 1, max: 32, unique: true, itemMax: 1000 });
}

function validateCandidateSeed(value, contractPath, { compiled = false } = {}) {
  const baseFields = [
    'id', 'name', 'thesis', 'axes', 'paletteGovernance', 'containerGovernance',
    'signatureMove', 'antiReferenceResponses', 'ownerMappings', 'assetGaps',
    'implementationRisk', 'mechanismRefs',
  ];
  const compiledFields = [
    'axisFingerprints', 'mechanismBindings', 'contentLockDigest', 'candidateDigest',
  ];
  exact(value, compiled ? [...baseFields, ...compiledFields] : baseFields,
    compiled ? [...baseFields, ...compiledFields] : baseFields, contractPath);
  safeId(value.id, `${contractPath}.id`);
  string(value.name, `${contractPath}.name`, { min: 3, max: 120 });
  string(value.thesis, `${contractPath}.thesis`, { min: 30, max: 1600 });
  exact(value.axes, DIRECTION_AXIS_KEYS, DIRECTION_AXIS_KEYS, `${contractPath}.axes`);
  for (const axis of DIRECTION_AXIS_KEYS) validateAxis(value.axes[axis], `${contractPath}.axes.${axis}`);
  validatePaletteGovernance(value.paletteGovernance, `${contractPath}.paletteGovernance`);
  validateContainerGovernance(value.containerGovernance, `${contractPath}.containerGovernance`);
  validateSignatureMove(value.signatureMove, `${contractPath}.signatureMove`);
  array(value.antiReferenceResponses, `${contractPath}.antiReferenceResponses`, { min: 1, max: 32 })
    .forEach((entry, index) => validateAntiReferenceResponse(entry, `${contractPath}.antiReferenceResponses[${index}]`));
  array(value.ownerMappings, `${contractPath}.ownerMappings`, { min: 1, max: 64 })
    .forEach((entry, index) => validateOwnerMapping(entry, `${contractPath}.ownerMappings[${index}]`));
  array(value.assetGaps, `${contractPath}.assetGaps`, { max: 64 })
    .forEach((entry, index) => validateAssetGap(entry, `${contractPath}.assetGaps[${index}]`));
  validateImplementationRisk(value.implementationRisk, `${contractPath}.implementationRisk`);
  stringArray(value.mechanismRefs, `${contractPath}.mechanismRefs`, {
    min: 1,
    max: 64,
    unique: true,
    pattern: SAFE_ID,
  });
}

function validateDirectionSynthesisRequest(value) {
  exact(value, [
    'schemaVersion', 'requestId', 'candidateSetId', 'intentDigest',
    'knowledgeReceiptDigest', 'candidateCount', 'contentLock', 'antiReferences',
    'candidateSeeds', 'selectionPolicy', 'writePolicy',
  ], [
    'schemaVersion', 'requestId', 'candidateSetId', 'intentDigest',
    'knowledgeReceiptDigest', 'candidateCount', 'contentLock', 'antiReferences',
    'candidateSeeds', 'selectionPolicy', 'writePolicy',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.requestId, '$.requestId');
  safeId(value.candidateSetId, '$.candidateSetId');
  digest(value.intentDigest, '$.intentDigest');
  digest(value.knowledgeReceiptDigest, '$.knowledgeReceiptDigest');
  numberValue(value.candidateCount, '$.candidateCount', { min: 2, max: 3, integer: true });
  validateContentLock(value.contentLock, '$.contentLock');
  const antiIds = new Set();
  array(value.antiReferences, '$.antiReferences', { min: 1, max: 32 }).forEach((entry, index) => {
    validateAntiReference(entry, `$.antiReferences[${index}]`);
    if (antiIds.has(entry.id)) fail('anti-reference-id-duplicate', `$.antiReferences[${index}].id`);
    antiIds.add(entry.id);
  });
  const candidateIds = new Set();
  const signatureIds = new Set();
  const seeds = array(value.candidateSeeds, '$.candidateSeeds', { min: 2, max: 3 });
  if (seeds.length !== value.candidateCount) fail('candidate-count-mismatch', '$.candidateSeeds');
  seeds.forEach((entry, index) => {
    validateCandidateSeed(entry, `$.candidateSeeds[${index}]`);
    if (candidateIds.has(entry.id)) fail('candidate-id-duplicate', `$.candidateSeeds[${index}].id`);
    candidateIds.add(entry.id);
    if (signatureIds.has(entry.signatureMove.id)) fail('signature-move-duplicate', `$.candidateSeeds[${index}].signatureMove.id`);
    signatureIds.add(entry.signatureMove.id);
    const responseIds = entry.antiReferenceResponses.map(({ antiReferenceId }) => antiReferenceId);
    if (new Set(responseIds).size !== responseIds.length) fail('anti-reference-response-duplicate', `$.candidateSeeds[${index}].antiReferenceResponses`);
    if (responseIds.length !== antiIds.size || [...antiIds].some((id) => !responseIds.includes(id))) {
      fail('anti-reference-response-incomplete', `$.candidateSeeds[${index}].antiReferenceResponses`);
    }
  });
  exact(value.selectionPolicy, ['status', 'selectionOwner', 'rejectBothAllowed'], ['status', 'selectionOwner', 'rejectBothAllowed'], '$.selectionPolicy');
  if (value.selectionPolicy.status !== 'unselected') fail('selection-status', '$.selectionPolicy.status');
  enumValue(value.selectionPolicy.selectionOwner, ['user', 'project'], '$.selectionPolicy.selectionOwner');
  if (value.selectionPolicy.rejectBothAllowed !== true) fail('reject-both-required', '$.selectionPolicy.rejectBothAllowed');
  exact(value.writePolicy, ['projectWrites', 'authorityPromotion', 'candidateWorkspace'], ['projectWrites', 'authorityPromotion', 'candidateWorkspace'], '$.writePolicy');
  if (value.writePolicy.projectWrites !== 'forbidden') fail('project-write-boundary', '$.writePolicy.projectWrites');
  if (value.writePolicy.authorityPromotion !== 'forbidden') fail('authority-promotion-boundary', '$.writePolicy.authorityPromotion');
  if (value.writePolicy.candidateWorkspace !== 'device-private-only') fail('candidate-workspace-boundary', '$.writePolicy.candidateWorkspace');
}

function validateMechanismBinding(value, contractPath) {
  exact(value, ['id', 'owner', 'kind', 'sourceDisposition', 'recordDigest'], ['id', 'owner', 'kind', 'sourceDisposition', 'recordDigest'], contractPath);
  safeId(value.id, `${contractPath}.id`);
  safeId(value.owner, `${contractPath}.owner`);
  safeId(value.kind, `${contractPath}.kind`);
  safeId(value.sourceDisposition, `${contractPath}.sourceDisposition`);
  digest(value.recordDigest, `${contractPath}.recordDigest`);
}

function validateCompiledCandidate(value, contractPath) {
  validateCandidateSeed(value, contractPath, { compiled: true });
  exact(value.axisFingerprints, DIRECTION_AXIS_KEYS, DIRECTION_AXIS_KEYS, `${contractPath}.axisFingerprints`);
  for (const axis of DIRECTION_AXIS_KEYS) digest(value.axisFingerprints[axis], `${contractPath}.axisFingerprints.${axis}`);
  array(value.mechanismBindings, `${contractPath}.mechanismBindings`, { min: 1, max: 64 })
    .forEach((entry, index) => validateMechanismBinding(entry, `${contractPath}.mechanismBindings[${index}]`));
  digest(value.contentLockDigest, `${contractPath}.contentLockDigest`);
  digest(value.candidateDigest, `${contractPath}.candidateDigest`);
  const recomputed = designHubDigest(Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'candidateDigest')));
  if (recomputed !== value.candidateDigest) fail('candidate-digest-mismatch', `${contractPath}.candidateDigest`);
}

function validatePairwiseDiversity(value, contractPath) {
  exact(value, ['left', 'right', 'differentAxes', 'requiredAxisPresent', 'status'], ['left', 'right', 'differentAxes', 'requiredAxisPresent', 'status'], contractPath);
  safeId(value.left, `${contractPath}.left`);
  safeId(value.right, `${contractPath}.right`);
  if (value.left === value.right) fail('pair-identical', contractPath);
  stringArray(value.differentAxes, `${contractPath}.differentAxes`, { min: 3, max: DIRECTION_AXIS_KEYS.length, unique: true });
  value.differentAxes.forEach((axis, index) => enumValue(axis, DIRECTION_AXIS_KEYS, `${contractPath}.differentAxes[${index}]`));
  if (value.requiredAxisPresent !== true || !value.differentAxes.includes('macrostructure')) fail('macrostructure-diversity-required', contractPath);
  if (value.status !== 'pass') fail('pairwise-diversity-status', `${contractPath}.status`);
}

function validateDirectionCandidateSet(value) {
  exact(value, [
    'schemaVersion', 'candidateSetId', 'requestId', 'capability', 'projectRef',
    'authority', 'intentDigest', 'knowledgeReceiptDigest', 'contentLock',
    'contentLockDigest', 'candidateCount', 'candidates', 'pairwiseDiversity',
    'selection', 'writePolicy', 'status',
  ], [
    'schemaVersion', 'candidateSetId', 'requestId', 'capability', 'projectRef',
    'authority', 'intentDigest', 'knowledgeReceiptDigest', 'contentLock',
    'contentLockDigest', 'candidateCount', 'candidates', 'pairwiseDiversity',
    'selection', 'writePolicy', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.candidateSetId, '$.candidateSetId');
  safeId(value.requestId, '$.requestId');
  if (value.capability !== DESIGN_DIRECTION_CAPABILITY) fail('capability-mismatch', '$.capability');
  string(value.projectRef, '$.projectRef', { pattern: /^project-[a-f0-9]{16}$/, max: 24 });
  exact(value.authority, ['projectAuthorityDigest', 'productAuthorityDigest', 'designAuthorityDigest'], ['projectAuthorityDigest', 'productAuthorityDigest', 'designAuthorityDigest'], '$.authority');
  for (const key of Object.keys(value.authority)) digest(value.authority[key], `$.authority.${key}`);
  digest(value.intentDigest, '$.intentDigest');
  digest(value.knowledgeReceiptDigest, '$.knowledgeReceiptDigest');
  validateContentLock(value.contentLock, '$.contentLock');
  digest(value.contentLockDigest, '$.contentLockDigest');
  if (designHubDigest(value.contentLock) !== value.contentLockDigest) fail('content-lock-digest-mismatch', '$.contentLockDigest');
  numberValue(value.candidateCount, '$.candidateCount', { min: 2, max: 3, integer: true });
  const candidates = array(value.candidates, '$.candidates', { min: 2, max: 3 });
  if (candidates.length !== value.candidateCount) fail('candidate-count-mismatch', '$.candidates');
  candidates.forEach((entry, index) => validateCompiledCandidate(entry, `$.candidates[${index}]`));
  const expectedPairs = value.candidateCount * (value.candidateCount - 1) / 2;
  const pairs = array(value.pairwiseDiversity, '$.pairwiseDiversity', { min: expectedPairs, max: expectedPairs });
  pairs.forEach((entry, index) => validatePairwiseDiversity(entry, `$.pairwiseDiversity[${index}]`));
  exact(value.selection, ['status', 'selectionOwner', 'rejectBothAllowed', 'selectedCandidateId'], ['status', 'selectionOwner', 'rejectBothAllowed', 'selectedCandidateId'], '$.selection');
  if (value.selection.status !== 'unselected' || value.selection.selectedCandidateId !== '') fail('selection-boundary', '$.selection');
  enumValue(value.selection.selectionOwner, ['user', 'project'], '$.selection.selectionOwner');
  if (value.selection.rejectBothAllowed !== true) fail('reject-both-required', '$.selection.rejectBothAllowed');
  exact(value.writePolicy, ['projectWrites', 'authorityPromotion', 'candidateWorkspace'], ['projectWrites', 'authorityPromotion', 'candidateWorkspace'], '$.writePolicy');
  if (value.writePolicy.projectWrites !== 'forbidden' || value.writePolicy.authorityPromotion !== 'forbidden' || value.writePolicy.candidateWorkspace !== 'device-private-only') {
    fail('write-policy-boundary', '$.writePolicy');
  }
  if (value.status !== 'compiled') fail('candidate-set-status', '$.status');
}

function validateWorkspaceFile(value, contractPath) {
  exact(value, ['path', 'digest', 'bytes'], ['path', 'digest', 'bytes'], contractPath);
  assertDesignHubRelativePath(value.path, `${contractPath}.path`);
  digest(value.digest, `${contractPath}.digest`);
  numberValue(value.bytes, `${contractPath}.bytes`, { min: 1, max: 16 * 1024 * 1024, integer: true });
}

function validateCandidateWorkspaceReceipt(value) {
  exact(value, [
    'schemaVersion', 'workspaceId', 'workspaceRootDigest', 'candidateSetId', 'candidateSetDigest',
    'createdAt', 'rootPolicy', 'files', 'writeMode', 'projectWriteCount',
    'authorityPromotion', 'status',
  ], [
    'schemaVersion', 'workspaceId', 'workspaceRootDigest', 'candidateSetId', 'candidateSetDigest',
    'createdAt', 'rootPolicy', 'files', 'writeMode', 'projectWriteCount',
    'authorityPromotion', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.workspaceId, '$.workspaceId');
  digest(value.workspaceRootDigest, '$.workspaceRootDigest');
  safeId(value.candidateSetId, '$.candidateSetId');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  datetime(value.createdAt, '$.createdAt');
  if (value.rootPolicy !== '<device-private>/design-hub/candidates') fail('workspace-root-policy', '$.rootPolicy');
  const paths = new Set();
  array(value.files, '$.files', { min: 3, max: 8 }).forEach((entry, index) => {
    validateWorkspaceFile(entry, `$.files[${index}]`);
    if (paths.has(entry.path)) fail('workspace-file-duplicate', `$.files[${index}].path`);
    paths.add(entry.path);
  });
  enumValue(value.writeMode, ['dry-run', 'create-only'], '$.writeMode');
  if (value.projectWriteCount !== 0) fail('project-write-boundary', '$.projectWriteCount');
  if (value.authorityPromotion !== 'forbidden') fail('authority-promotion-boundary', '$.authorityPromotion');
  enumValue(value.status, ['planned', 'applied', 'current'], '$.status');
}

function validateDirectionRetryPlan(value) {
  exact(value, [
    'schemaVersion', 'retryId', 'candidateSetDigest', 'reason', 'rejectedCandidateIds',
    'preservedLocks', 'requiredChanges', 'status',
  ], [
    'schemaVersion', 'retryId', 'candidateSetDigest', 'reason', 'rejectedCandidateIds',
    'preservedLocks', 'requiredChanges', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.retryId, '$.retryId');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  string(value.reason, '$.reason', { min: 20, max: 1200 });
  stringArray(value.rejectedCandidateIds, '$.rejectedCandidateIds', { min: 2, max: 3, unique: true, pattern: SAFE_ID });
  exact(value.preservedLocks, ['contentLockDigest', 'intentDigest', 'knowledgeReceiptDigest'], ['contentLockDigest', 'intentDigest', 'knowledgeReceiptDigest'], '$.preservedLocks');
  for (const key of Object.keys(value.preservedLocks)) digest(value.preservedLocks[key], `$.preservedLocks.${key}`);
  stringArray(value.requiredChanges, '$.requiredChanges', { min: 1, max: 32, unique: true, itemMax: 1000 });
  if (value.status !== 'retry-required') fail('retry-status', '$.status');
}

const VALIDATORS = Object.freeze({
  'direction-synthesis-request': validateDirectionSynthesisRequest,
  'direction-candidate-set': validateDirectionCandidateSet,
  'candidate-workspace-receipt': validateCandidateWorkspaceReceipt,
  'direction-retry-plan': validateDirectionRetryPlan,
});

export function validateDesignDirectionContract(kind, value) {
  if (!DESIGN_DIRECTION_CONTRACT_KINDS.includes(kind)) fail('unknown-contract-kind', '$kind');
  assertDesignHubPublicSafe(value);
  VALIDATORS[kind](value);
  return {
    schemaVersion: 1,
    status: 'valid',
    kind,
    digest: designHubDigest(value),
  };
}
