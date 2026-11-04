import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import { DIRECTION_AXIS_KEYS } from './direction-contract.mjs';

export const DESIGN_PREFERENCE_CAPABILITY = 'design.preference-learning@1';
export const DESIGN_PREFERENCE_CONTRACT_KINDS = Object.freeze([
  'preference-attribution',
  'preference-observation',
  'preference-promotion-request',
  'preference-record',
  'preference-resolution-request',
  'preference-resolution-receipt',
  'preference-store-event',
  'preference-store-receipt',
]);
export const PREFERENCE_SCOPES = Object.freeze([
  'task', 'project', 'user-domain', 'global-hypothesis', 'shared-candidate',
]);
export const PREFERENCE_POLARITIES = Object.freeze([
  'prefer', 'avoid', 'equivalent', 'uncertain',
]);
export const PREFERENCE_SOURCE_KINDS = Object.freeze([
  'explicit-user', 'project-authority', 'pairwise-derived', 'model-inference',
]);
export const PREFERENCE_DIMENSIONS = Object.freeze([
  ...DIRECTION_AXIS_KEYS, 'signature-move', 'rejected-trait',
]);

const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const PROJECT_REF = /^project-[a-f0-9]{16}$/;
const USER_REF = /^user-[a-f0-9]{16}$/;
const RECORD_ID = /^preference-[a-f0-9]{32}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCALE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;

export class DesignPreferenceContractError extends Error {
  constructor(code, contractPath = '$') {
    super(`Design Hub preference contract failed (${code}) at ${contractPath}`);
    this.name = 'DesignPreferenceContractError';
    this.code = code;
    this.contractPath = contractPath;
  }
}
function fail(code, contractPath = '$') {
  throw new DesignPreferenceContractError(code, contractPath);
}
function object(value, contractPath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('object-required', contractPath);
  }
  return value;
}
function exact(value, allowed, required, contractPath) {
  object(value, contractPath);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail('unknown-field', `${contractPath}.${key}`);
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      fail('missing-field', `${contractPath}.${key}`);
    }
  }
}
function text(value, contractPath, {
  min = 1,
  max = 2000,
  pattern = null,
  allowEmpty = false,
} = {}) {
  if (typeof value !== 'string') fail('string-required', contractPath);
  if (!allowEmpty && value.length < min) fail('string-too-short', contractPath);
  if (value.length > max) fail('string-too-long', contractPath);
  if (pattern && !pattern.test(value)) fail('string-pattern', contractPath);
}
function enumValue(value, allowed, contractPath) {
  if (!allowed.includes(value)) fail('enum-value', contractPath);
}
function booleanValue(value, contractPath) {
  if (typeof value !== 'boolean') fail('boolean-required', contractPath);
}
function numberValue(value, contractPath, {
  min = -Infinity,
  max = Infinity,
  integer = false,
} = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail('number-required', contractPath);
  }
  if (integer && !Number.isSafeInteger(value)) fail('integer-required', contractPath);
  if (value < min || value > max) fail('number-range', contractPath);
}
function list(value, contractPath, { min = 0, max = 256, unique = false } = {}) {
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
function stringList(value, contractPath, options = {}) {
  const values = list(value, contractPath, options);
  values.forEach((entry, index) => text(entry, `${contractPath}[${index}]`, {
    min: options.itemMin ?? 1,
    max: options.itemMax ?? 500,
    pattern: options.pattern ?? null,
    allowEmpty: options.allowEmpty ?? false,
  }));
  return values;
}
function safeId(value, contractPath, { allowEmpty = false } = {}) {
  text(value, contractPath, {
    min: allowEmpty ? 0 : 1,
    max: 120,
    allowEmpty,
    pattern: value ? SAFE_ID : null,
  });
}
function digest(value, contractPath, { allowEmpty = false } = {}) {
  text(value, contractPath, {
    min: allowEmpty ? 0 : 71,
    max: 71,
    allowEmpty,
    pattern: value ? DIGEST : null,
  });
}
function userRef(value, contractPath) {
  text(value, contractPath, { pattern: USER_REF, max: 21 });
}
function projectRef(value, contractPath) {
  text(value, contractPath, { pattern: PROJECT_REF, max: 24 });
}
function recordId(value, contractPath, { allowEmpty = false } = {}) {
  text(value, contractPath, {
    min: allowEmpty ? 0 : 43,
    max: 43,
    allowEmpty,
    pattern: value ? RECORD_ID : null,
  });
}
function dateTime(value, contractPath) {
  text(value, contractPath, { pattern: DATETIME, max: 24 });
  if (Number.isNaN(Date.parse(value)) || new Date(value).toISOString() !== value.replace(/Z$/, value.includes('.') ? 'Z' : '.000Z')) fail('invalid-datetime', contractPath);
}
function dateOnly(value, contractPath) {
  text(value, contractPath, { pattern: DATE, max: 10 });
  if (Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) fail('invalid-date', contractPath);
}
function overlaps(left, right) {
  const set = new Set(right);
  return left.some((entry) => set.has(entry));
}
function sameSet(left, right) {
  return left.length === right.length
    && [...left].sort().every((entry, index) => entry === [...right].sort()[index]);
}

function validateAuthority(value, contractPath) {
  const keys = [
    'projectAuthorityDigest', 'productAuthorityDigest', 'designAuthorityDigest',
  ];
  exact(value, keys, keys, contractPath);
  for (const key of keys) digest(value[key], `${contractPath}.${key}`);
}
function validateContext(value, contractPath) {
  const keys = [
    'userRef', 'projectRef', 'authority', 'intentDigest', 'contentLockDigest',
    'surfaceIds', 'productDomain', 'surfaceType', 'taskType', 'platform',
    'locale', 'appearance', 'sessionId',
  ];
  exact(value, keys, keys, contractPath);
  userRef(value.userRef, `${contractPath}.userRef`);
  projectRef(value.projectRef, `${contractPath}.projectRef`);
  validateAuthority(value.authority, `${contractPath}.authority`);
  digest(value.intentDigest, `${contractPath}.intentDigest`);
  digest(value.contentLockDigest, `${contractPath}.contentLockDigest`);
  stringList(value.surfaceIds, `${contractPath}.surfaceIds`, {
    min: 1, max: 64, unique: true, pattern: SAFE_ID,
  });
  for (const key of ['productDomain', 'surfaceType', 'taskType', 'platform', 'sessionId']) {
    safeId(value[key], `${contractPath}.${key}`);
  }
  text(value.locale, `${contractPath}.locale`, { pattern: LOCALE, max: 32 });
  enumValue(value.appearance, ['light', 'dark', 'system'], `${contractPath}.appearance`);
}
function validateProof(value, contractPath) {
  const keys = [
    'candidateSetDigest', 'critiqueBundleDigest', 'pairwiseRequestDigest',
    'blindBoardDigest', 'decisionReceiptDigest', 'projectAuthorityDigest',
    'intentDigest', 'contentLockDigest',
  ];
  exact(value, keys, keys, contractPath);
  for (const key of keys) digest(value[key], `${contractPath}.${key}`);
}
function validateAttributionSummary(value, contractPath) {
  const keys = ['actorType', 'explicitness', 'scopeSuggestion'];
  exact(value, keys, keys, contractPath);
  enumValue(value.actorType, ['user', 'project-owner', 'model'], `${contractPath}.actorType`);
  enumValue(value.explicitness, ['explicit', 'inferred'], `${contractPath}.explicitness`);
  enumValue(value.scopeSuggestion, PREFERENCE_SCOPES, `${contractPath}.scopeSuggestion`);
}
function validateMechanism(value, contractPath) {
  const keys = [
    'mechanismKey', 'candidateId', 'dimension', 'axisId', 'mechanism',
    'evidence', 'candidateRole',
  ];
  exact(value, keys, keys, contractPath);
  safeId(value.mechanismKey, `${contractPath}.mechanismKey`);
  safeId(value.candidateId, `${contractPath}.candidateId`, { allowEmpty: true });
  enumValue(value.dimension, PREFERENCE_DIMENSIONS, `${contractPath}.dimension`);
  safeId(value.axisId, `${contractPath}.axisId`);
  text(value.mechanism, `${contractPath}.mechanism`, { min: 4, max: 1200 });
  text(value.evidence, `${contractPath}.evidence`, { min: 4, max: 1200 });
  enumValue(value.candidateRole, [
    'selected', 'alternative', 'shared', 'rejected-trait',
  ], `${contractPath}.candidateRole`);
  if (value.candidateRole === 'rejected-trait' && value.candidateId) {
    fail('rejected-trait-candidate-forbidden', contractPath);
  }
}
function validateSignal(value, contractPath) {
  const keys = [
    'mechanismKey', 'polarity', 'sourceKind', 'confidenceSeed', 'reason',
  ];
  exact(value, keys, keys, contractPath);
  safeId(value.mechanismKey, `${contractPath}.mechanismKey`);
  enumValue(value.polarity, PREFERENCE_POLARITIES, `${contractPath}.polarity`);
  enumValue(value.sourceKind, PREFERENCE_SOURCE_KINDS, `${contractPath}.sourceKind`);
  numberValue(value.confidenceSeed, `${contractPath}.confidenceSeed`, {
    min: 0.05, max: 0.95,
  });
  text(value.reason, `${contractPath}.reason`, { min: 4, max: 1200 });
  if (value.sourceKind === 'model-inference' && value.confidenceSeed > 0.35) {
    fail('model-confidence-too-high', `${contractPath}.confidenceSeed`);
  }
}
function validateConstraints(value, contractPath) {
  const keys = [
    'projectRefs', 'productDomains', 'surfaceIds', 'surfaceTypes', 'taskTypes',
    'platforms', 'locales', 'appearances', 'excludedProjectRefs',
    'excludedProductDomains',
  ];
  exact(value, keys, keys, contractPath);
  stringList(value.projectRefs, `${contractPath}.projectRefs`, {
    max: 64, unique: true, pattern: PROJECT_REF,
  });
  for (const key of [
    'productDomains', 'surfaceIds', 'surfaceTypes', 'taskTypes', 'platforms',
  ]) {
    stringList(value[key], `${contractPath}.${key}`, {
      max: 64, unique: true, pattern: SAFE_ID,
    });
  }
  stringList(value.locales, `${contractPath}.locales`, {
    max: 64, unique: true, pattern: LOCALE,
  });
  stringList(value.appearances, `${contractPath}.appearances`, {
    max: 3, unique: true,
  }).forEach((entry, index) => enumValue(
    entry, ['light', 'dark', 'system'], `${contractPath}.appearances[${index}]`,
  ));
  stringList(value.excludedProjectRefs, `${contractPath}.excludedProjectRefs`, {
    max: 64, unique: true, pattern: PROJECT_REF,
  });
  stringList(value.excludedProductDomains, `${contractPath}.excludedProductDomains`, {
    max: 64, unique: true, pattern: SAFE_ID,
  });
}

function validateAttribution(value) {
  const keys = [
    'schemaVersion', 'attributionId', 'userRef', 'projectRef',
    'projectAuthorityDigest', 'decisionReceiptDigest', 'actorType',
    'explicitness', 'likedMechanismKeys', 'rejectedMechanismKeys',
    'equivalentMechanismKeys', 'reasons', 'scopeSuggestion', 'status',
  ];
  exact(value, keys, keys, '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.attributionId, '$.attributionId');
  userRef(value.userRef, '$.userRef');
  projectRef(value.projectRef, '$.projectRef');
  digest(value.projectAuthorityDigest, '$.projectAuthorityDigest');
  digest(value.decisionReceiptDigest, '$.decisionReceiptDigest');
  enumValue(value.actorType, ['user', 'project-owner', 'model'], '$.actorType');
  enumValue(value.explicitness, ['explicit', 'inferred'], '$.explicitness');
  const liked = stringList(value.likedMechanismKeys, '$.likedMechanismKeys', {
    max: 64, unique: true, pattern: SAFE_ID,
  });
  const rejected = stringList(value.rejectedMechanismKeys, '$.rejectedMechanismKeys', {
    max: 64, unique: true, pattern: SAFE_ID,
  });
  const equivalent = stringList(value.equivalentMechanismKeys, '$.equivalentMechanismKeys', {
    max: 64, unique: true, pattern: SAFE_ID,
  });
  if (!liked.length && !rejected.length && !equivalent.length) {
    fail('attribution-signal-required', '$');
  }
  stringList(value.reasons, '$.reasons', {
    min: 1, max: 64, unique: true, itemMax: 1200,
  });
  enumValue(value.scopeSuggestion, PREFERENCE_SCOPES, '$.scopeSuggestion');
  if (value.status !== 'submitted') fail('attribution-status', '$.status');
  if (overlaps(liked, rejected)
    || overlaps(liked, equivalent)
    || overlaps(rejected, equivalent)) {
    fail('attribution-signal-overlap', '$');
  }
  if (value.actorType === 'model') {
    if (value.explicitness !== 'inferred') {
      fail('model-explicit-attribution-forbidden', '$.explicitness');
    }
    if (!['task', 'project'].includes(value.scopeSuggestion)) {
      fail('model-scope-too-broad', '$.scopeSuggestion');
    }
  }
  if (value.actorType === 'user' && value.explicitness !== 'explicit') {
    fail('user-attribution-must-be-explicit', '$.explicitness');
  }
  if (value.actorType === 'project-owner') {
    if (value.explicitness !== 'explicit') {
      fail('project-owner-attribution-must-be-explicit', '$.explicitness');
    }
    if (!['task', 'project'].includes(value.scopeSuggestion)) {
      fail('project-owner-scope-too-broad', '$.scopeSuggestion');
    }
  }
}
function validateObservation(value) {
  const keys = [
    'schemaVersion', 'observationId', 'capability', 'decisionProof', 'decision',
    'context', 'attribution', 'attributionDigest', 'mechanismCandidates',
    'signals', 'promotion', 'persistence', 'status',
  ];
  exact(value, keys, keys, '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.observationId, '$.observationId');
  if (value.capability !== DESIGN_PREFERENCE_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  validateProof(value.decisionProof, '$.decisionProof');
  exact(value.decision, [
    'outcome', 'selectedCandidateId', 'selectionOwner', 'observedAt',
  ], [
    'outcome', 'selectedCandidateId', 'selectionOwner', 'observedAt',
  ], '$.decision');
  enumValue(value.decision.outcome, [
    'candidate', 'tie', 'reject-both',
  ], '$.decision.outcome');
  safeId(value.decision.selectedCandidateId, '$.decision.selectedCandidateId', {
    allowEmpty: true,
  });
  enumValue(value.decision.selectionOwner, ['user', 'project'], '$.decision.selectionOwner');
  dateTime(value.decision.observedAt, '$.decision.observedAt');
  if (value.decision.outcome === 'candidate' && !value.decision.selectedCandidateId) {
    fail('selected-candidate-required', '$.decision.selectedCandidateId');
  }
  if (value.decision.outcome !== 'candidate' && value.decision.selectedCandidateId) {
    fail('selected-candidate-forbidden', '$.decision.selectedCandidateId');
  }
  validateContext(value.context, '$.context');
  validateAttributionSummary(value.attribution, '$.attribution');
  for (const key of ['intentDigest', 'contentLockDigest']) {
    if (value.context[key] !== value.decisionProof[key]) fail('observation-proof-context-binding', `$.context.${key}`);
  }
  if (value.context.authority.projectAuthorityDigest !== value.decisionProof.projectAuthorityDigest) fail('observation-proof-authority-binding', '$.context.authority');
  if (value.attribution.actorType === 'model' && (value.attribution.explicitness !== 'inferred' || !['task','project'].includes(value.attribution.scopeSuggestion))) fail('model-attribution-boundary', '$.attribution');
  digest(value.attributionDigest, '$.attributionDigest');
  const mechanisms = new Set();
  list(value.mechanismCandidates, '$.mechanismCandidates', {
    min: 1, max: 256,
  }).forEach((entry, index) => {
    validateMechanism(entry, `$.mechanismCandidates[${index}]`);
    if (mechanisms.has(entry.mechanismKey)) {
      fail('mechanism-key-duplicate', `$.mechanismCandidates[${index}]`);
    }
    mechanisms.add(entry.mechanismKey);
  });
  const signaled = new Set();
  list(value.signals, '$.signals', { max: 256, unique: true })
    .forEach((entry, index) => {
      validateSignal(entry, `$.signals[${index}]`);
      if (signaled.has(entry.mechanismKey)) fail('signal-mechanism-duplicate', '$.signals');
      signaled.add(entry.mechanismKey);
      if (value.attribution.actorType === 'model' && !['model-inference','pairwise-derived'].includes(entry.sourceKind)) fail('model-signal-source-binding', '$.signals');
      if (entry.sourceKind === 'explicit-user' && (value.attribution.actorType !== 'user' || value.attribution.explicitness !== 'explicit')) fail('explicit-signal-attribution-binding', '$.signals');
      if (entry.sourceKind === 'project-authority' && value.attribution.actorType !== 'project-owner') fail('project-signal-attribution-binding', '$.signals');
      if (!mechanisms.has(entry.mechanismKey)) {
        fail('signal-mechanism-unknown', `$.signals[${index}]`);
      }
    });
  if (value.promotion !== 'candidate-only') {
    fail('observation-promotion', '$.promotion');
  }
  if (value.persistence !== 'device-private-only') {
    fail('observation-persistence', '$.persistence');
  }
  if (value.status !== 'observed') fail('observation-status', '$.status');
}
function validatePromotionRequest(value) {
  const keys = [
    'schemaVersion', 'requestId', 'userRef', 'mechanismKey', 'polarity',
    'targetScope', 'scopeRef', 'observationDigests', 'existingRecordDigests',
    'explicitConfirmationDigests', 'conflictObservationDigests',
    'explicitInstructionDigest', 'requestedBy', 'asOf', 'status',
  ];
  exact(value, keys, keys, '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.requestId, '$.requestId');
  userRef(value.userRef, '$.userRef');
  safeId(value.mechanismKey, '$.mechanismKey');
  enumValue(value.polarity, ['prefer', 'avoid'], '$.polarity');
  enumValue(value.targetScope, PREFERENCE_SCOPES, '$.targetScope');
  safeId(value.scopeRef, '$.scopeRef');
  for (const key of [
    'observationDigests', 'existingRecordDigests',
    'explicitConfirmationDigests', 'conflictObservationDigests',
  ]) {
    stringList(value[key], `$.${key}`, {
      min: key === 'observationDigests' ? 1 : 0,
      max: 1024,
      unique: true,
      pattern: DIGEST,
    });
  }
  digest(value.explicitInstructionDigest, '$.explicitInstructionDigest', {
    allowEmpty: true,
  });
  enumValue(value.requestedBy, ['user', 'project-owner', 'agent'], '$.requestedBy');
  dateOnly(value.asOf, '$.asOf');
  if (value.status !== 'requested') fail('promotion-request-status', '$.status');
  if (value.requestedBy === 'agent'
    && ['global-hypothesis', 'shared-candidate'].includes(value.targetScope)) {
    fail('agent-broad-promotion-forbidden', '$.targetScope');
  }
}
function validateConfidenceBasis(value, contractPath) {
  const keys = [
    'sourceKind', 'observationCount', 'independentDecisionCount',
    'explicitConfirmationCount', 'conflictCount', 'projectCount',
    'domainCount', 'decayMultiplier', 'asOf',
  ];
  exact(value, keys, keys, contractPath);
  enumValue(value.sourceKind, PREFERENCE_SOURCE_KINDS, `${contractPath}.sourceKind`);
  for (const key of [
    'observationCount', 'independentDecisionCount', 'explicitConfirmationCount',
    'conflictCount', 'projectCount', 'domainCount',
  ]) {
    numberValue(value[key], `${contractPath}.${key}`, {
      min: 0, max: 100000, integer: true,
    });
  }
  numberValue(value.decayMultiplier, `${contractPath}.decayMultiplier`, {
    min: 0.1, max: 1,
  });
  dateOnly(value.asOf, `${contractPath}.asOf`);
  if (value.independentDecisionCount > value.observationCount) {
    fail('independent-decision-count-range', `${contractPath}.independentDecisionCount`);
  }
}
function validateProvenance(value, contractPath) {
  const keys = [
    'origin', 'modelInference', 'userConfirmed', 'projectAuthorityConfirmed',
  ];
  exact(value, keys, keys, contractPath);
  enumValue(value.origin, PREFERENCE_SOURCE_KINDS, `${contractPath}.origin`);
  for (const key of ['modelInference', 'userConfirmed', 'projectAuthorityConfirmed']) {
    booleanValue(value[key], `${contractPath}.${key}`);
  }
  if (value.origin === 'model-inference' && !value.modelInference) {
    fail('model-provenance-mismatch', contractPath);
  }
}
function validateRecord(value) {
  const keys = [
    'schemaVersion', 'recordId', 'capability', 'userRef', 'mechanismKey',
    'dimension', 'mechanism', 'polarity', 'scope', 'scopeRef', 'constraints',
    'supportObservationDigests', 'independentDecisionDigests',
    'explicitConfirmationDigests', 'conflictObservationDigests', 'confidence',
    'confidenceBasis', 'provenance', 'status', 'applyMode', 'createdAt',
    'updatedAt', 'reviewAfter', 'supersedesRecordDigest',
  ];
  exact(value, keys, keys, '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  recordId(value.recordId, '$.recordId');
  if (value.capability !== DESIGN_PREFERENCE_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  userRef(value.userRef, '$.userRef');
  safeId(value.mechanismKey, '$.mechanismKey');
  enumValue(value.dimension, PREFERENCE_DIMENSIONS, '$.dimension');
  text(value.mechanism, '$.mechanism', { min: 4, max: 1200 });
  enumValue(value.polarity, ['prefer', 'avoid'], '$.polarity');
  enumValue(value.scope, PREFERENCE_SCOPES, '$.scope');
  safeId(value.scopeRef, '$.scopeRef');
  validateConstraints(value.constraints, '$.constraints');
  for (const key of [
    'supportObservationDigests', 'independentDecisionDigests',
    'explicitConfirmationDigests', 'conflictObservationDigests',
  ]) {
    stringList(value[key], `$.${key}`, {
      max: 4096, unique: true, pattern: DIGEST,
    });
  }
  numberValue(value.confidence, '$.confidence', { min: 0.05, max: 0.95 });
  validateConfidenceBasis(value.confidenceBasis, '$.confidenceBasis');
  if (value.confidenceBasis.independentDecisionCount
    !== value.independentDecisionDigests.length) {
    fail('independent-decision-digest-count', '$.independentDecisionDigests');
  }
  validateProvenance(value.provenance, '$.provenance');
  enumValue(value.status, [
    'candidate', 'active', 'contested', 'hypothesis', 'expired',
  ], '$.status');
  enumValue(value.applyMode, [
    'never-auto', 'suggestion-only', 'eligible-within-exact-scope',
  ], '$.applyMode');
  if (value.status !== 'active' && value.applyMode !== 'never-auto') {
    fail('inactive-record-apply-mode', '$.applyMode');
  }
  if (value.scope === 'global-hypothesis'
    && (!['hypothesis', 'contested', 'expired'].includes(value.status) || value.applyMode !== 'never-auto')) {
    fail('global-hypothesis-policy', '$');
  }
  if (value.scope === 'shared-candidate'
    && (!['candidate', 'contested', 'expired'].includes(value.status) || value.applyMode !== 'never-auto')) {
    fail('shared-candidate-policy', '$');
  }
  if (value.conflictObservationDigests.length && (value.status === 'active' || value.applyMode !== 'never-auto')) fail('record-conflict-boundary', '$');
  if (value.provenance.modelInference && value.status === 'active') fail('model-record-activation-forbidden', '$');
  if (value.confidenceBasis.observationCount !== value.supportObservationDigests.length
    || value.confidenceBasis.explicitConfirmationCount > value.explicitConfirmationDigests.length
    || value.confidenceBasis.conflictCount > value.conflictObservationDigests.length) fail('record-evidence-count-binding', '$.confidenceBasis');
  if (value.scope === 'task' && (['projectRefs','productDomains','surfaceTypes','taskTypes','platforms','locales','appearances'].some(key => value.constraints[key].length !== 1) || !value.constraints.surfaceIds.length)) fail('task-record-scope-binding', '$.constraints');
  if (value.scope === 'project' && (value.constraints.projectRefs.length !== 1 || value.constraints.projectRefs[0] !== value.scopeRef || !value.constraints.surfaceIds.length)) fail('project-record-scope-binding', '$.constraints');
  if (value.scope === 'user-domain' && (value.constraints.productDomains.length !== 1 || value.constraints.productDomains[0] !== value.scopeRef)) fail('domain-record-scope-binding', '$.constraints');
  if (value.applyMode === 'eligible-within-exact-scope' && value.scope !== 'project') fail('record-apply-scope-boundary', '$.applyMode');
  dateTime(value.createdAt, '$.createdAt');
  dateTime(value.updatedAt, '$.updatedAt');
  if (Date.parse(value.updatedAt) < Date.parse(value.createdAt)) fail('record-time-order', '$.updatedAt');
  dateOnly(value.reviewAfter, '$.reviewAfter');
  digest(value.supersedesRecordDigest, '$.supersedesRecordDigest', {
    allowEmpty: true,
  });
}
function validateResolutionRequest(value) {
  const keys = [
    'schemaVersion', 'requestId', 'userRef', 'context', 'recordDigests',
    'explicitInstructionDigest', 'projectAuthorityDirectiveDigest',
    'asOf', 'status',
  ];
  exact(value, keys, keys, '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.requestId, '$.requestId');
  userRef(value.userRef, '$.userRef');
  validateContext(value.context, '$.context');
  if (value.context.userRef !== value.userRef) {
    fail('resolution-user-binding', '$.userRef');
  }
  stringList(value.recordDigests, '$.recordDigests', {
    max: 4096, unique: true, pattern: DIGEST,
  });
  digest(value.explicitInstructionDigest, '$.explicitInstructionDigest', {
    allowEmpty: true,
  });
  digest(value.projectAuthorityDirectiveDigest, '$.projectAuthorityDirectiveDigest', {
    allowEmpty: true,
  });
  dateOnly(value.asOf, '$.asOf');
  if (value.status !== 'requested') fail('resolution-request-status', '$.status');
}
function validateResolutionEntry(value, contractPath, { suppressed = false } = {}) {
  const keys = [
    'recordId', 'mechanismKey', 'polarity', 'scope', 'scopeRef', 'confidence',
    'applyMode', 'precedence', 'reason',
  ];
  exact(value, keys, keys, contractPath);
  recordId(value.recordId, `${contractPath}.recordId`);
  safeId(value.mechanismKey, `${contractPath}.mechanismKey`);
  enumValue(value.polarity, ['prefer', 'avoid'], `${contractPath}.polarity`);
  enumValue(value.scope, PREFERENCE_SCOPES, `${contractPath}.scope`);
  safeId(value.scopeRef, `${contractPath}.scopeRef`);
  numberValue(value.confidence, `${contractPath}.confidence`, {
    min: 0.05, max: 0.95,
  });
  enumValue(value.applyMode, [
    'never-auto', 'suggestion-only', 'eligible-within-exact-scope',
  ], `${contractPath}.applyMode`);
  numberValue(value.precedence, `${contractPath}.precedence`, {
    min: 1, max: 100, integer: true,
  });
  text(value.reason, `${contractPath}.reason`, { min: 4, max: 1200 });
  if (!suppressed && value.applyMode === 'never-auto') {
    fail('recommendation-never-auto', contractPath);
  }
}
function validateConflict(value, contractPath) {
  exact(value, ['mechanismKey', 'recordIds', 'reason'], [
    'mechanismKey', 'recordIds', 'reason',
  ], contractPath);
  safeId(value.mechanismKey, `${contractPath}.mechanismKey`);
  stringList(value.recordIds, `${contractPath}.recordIds`, {
    min: 2, max: 64, unique: true, pattern: RECORD_ID,
  });
  text(value.reason, `${contractPath}.reason`, { min: 4, max: 1200 });
}
function validateResolutionReceipt(value) {
  const keys = [
    'schemaVersion', 'command', 'status', 'requestDigest', 'policyDigest',
    'recommendations', 'suppressed', 'conflicts', 'override',
    'projectWriteCount', 'sharedGitWriteCount', 'networkRequestCount',
  ];
  exact(value, keys, keys, '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  if (value.command !== 'design-hub preference resolve') {
    fail('resolution-command', '$.command');
  }
  enumValue(value.status, ['ready', 'overridden', 'conflict'], '$.status');
  digest(value.requestDigest, '$.requestDigest');
  digest(value.policyDigest, '$.policyDigest');
  list(value.recommendations, '$.recommendations', { max: 256 })
    .forEach((entry, index) => validateResolutionEntry(
      entry, `$.recommendations[${index}]`,
    ));
  list(value.suppressed, '$.suppressed', { max: 4096 })
    .forEach((entry, index) => validateResolutionEntry(
      entry, `$.suppressed[${index}]`, { suppressed: true },
    ));
  list(value.conflicts, '$.conflicts', { max: 256 })
    .forEach((entry, index) => validateConflict(entry, `$.conflicts[${index}]`));
  exact(value.override, [
    'explicitInstruction', 'projectAuthorityDirective',
  ], [
    'explicitInstruction', 'projectAuthorityDirective',
  ], '$.override');
  booleanValue(value.override.explicitInstruction, '$.override.explicitInstruction');
  booleanValue(value.override.projectAuthorityDirective, '$.override.projectAuthorityDirective');
  if ((value.override.explicitInstruction || value.override.projectAuthorityDirective)
    && (value.status !== 'overridden' || value.recommendations.length)) {
    fail('resolution-override-boundary', '$');
  }
  if (value.conflicts.length && value.status !== 'conflict'
    && value.status !== 'overridden') {
    fail('resolution-conflict-status', '$.status');
  }
  for (const key of [
    'projectWriteCount', 'sharedGitWriteCount', 'networkRequestCount',
  ]) {
    if (value[key] !== 0) fail('resolution-effect-boundary', `$.${key}`);
  }
}
function validateStoreEvent(value) {
  const keys = [
    'schemaVersion', 'eventId', 'userRef', 'action', 'recordId',
    'observationDigest', 'previousRecordDigest', 'nextRecordDigest',
    'record', 'actorType', 'reason', 'createdAt', 'status',
  ];
  exact(value, keys, keys, '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.eventId, '$.eventId');
  userRef(value.userRef, '$.userRef');
  enumValue(value.action, [
    'observation-append', 'record-promote', 'record-correct',
    'record-revoke', 'record-delete', 'record-purge',
  ], '$.action');
  recordId(value.recordId, '$.recordId', { allowEmpty: true });
  digest(value.observationDigest, '$.observationDigest', { allowEmpty: true });
  digest(value.previousRecordDigest, '$.previousRecordDigest', { allowEmpty: true });
  digest(value.nextRecordDigest, '$.nextRecordDigest', { allowEmpty: true });
  if (value.record !== null) validateRecord(value.record);
  enumValue(value.actorType, ['user', 'project-owner', 'agent'], '$.actorType');
  text(value.reason, '$.reason', { min: 4, max: 1200 });
  dateTime(value.createdAt, '$.createdAt');
  enumValue(value.status, ['planned', 'applied'], '$.status');

  if (value.action === 'observation-append') {
    if (value.recordId || !value.observationDigest || value.previousRecordDigest
      || value.nextRecordDigest || value.record !== null) {
      fail('observation-event-shape', '$');
    }
    return;
  }
  if (value.actorType !== 'user') fail('record-write-user-required', '$.actorType');
  if (!value.recordId || value.observationDigest) {
    fail('record-event-shape', '$');
  }
  if (value.action === 'record-promote') {
    if (value.previousRecordDigest || !value.nextRecordDigest || !value.record
      || value.record.recordId !== value.recordId
      || value.record.userRef !== value.userRef
      || designHubDigest(value.record) !== value.nextRecordDigest) {
      fail('record-promote-event-shape', '$');
    }
    return;
  }
  if (value.action === 'record-correct') {
    if (!value.previousRecordDigest || !value.nextRecordDigest || !value.record
      || value.record.recordId !== value.recordId
      || value.record.userRef !== value.userRef
      || designHubDigest(value.record) !== value.nextRecordDigest
      || value.record.supersedesRecordDigest !== value.previousRecordDigest) {
      fail('record-correct-event-shape', '$');
    }
    return;
  }
  if (!value.previousRecordDigest || value.nextRecordDigest || value.record !== null) {
    fail('record-removal-event-shape', '$');
  }
  if (value.action === 'record-purge') {
    if (value.actorType !== 'user'
      || value.reason !== 'user-requested-physical-purge') {
      fail('record-purge-user-boundary', '$');
    }
  }
}
function validateStoreReceipt(value) {
  const keys = [
    'schemaVersion', 'storeId', 'rootDigest', 'policyDigest', 'eventDigests',
    'activeRecordDigests', 'tombstonedRecordIds', 'eventCount',
    'activeRecordCount', 'tombstoneCount', 'rootPolicy', 'writeMode',
    'projectWriteCount', 'sharedGitWriteCount', 'networkRequestCount', 'status',
  ];
  exact(value, keys, keys, '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.storeId, '$.storeId');
  digest(value.rootDigest, '$.rootDigest');
  digest(value.policyDigest, '$.policyDigest');
  stringList(value.eventDigests, '$.eventDigests', {
    max: 100000, unique: true, pattern: DIGEST,
  });
  stringList(value.activeRecordDigests, '$.activeRecordDigests', {
    max: 100000, unique: true, pattern: DIGEST,
  });
  stringList(value.tombstonedRecordIds, '$.tombstonedRecordIds', {
    max: 100000, unique: true, pattern: RECORD_ID,
  });
  for (const key of ['eventCount', 'activeRecordCount', 'tombstoneCount']) {
    numberValue(value[key], `$.${key}`, {
      min: 0, max: 100000, integer: true,
    });
  }
  if (value.eventCount !== value.eventDigests.length
    || value.activeRecordCount !== value.activeRecordDigests.length
    || value.tombstoneCount !== value.tombstonedRecordIds.length) {
    fail('store-receipt-count-mismatch', '$');
  }
  if (value.rootPolicy !== '<device-private>/design-hub/preferences') {
    fail('store-root-policy', '$.rootPolicy');
  }
  enumValue(value.writeMode, [
    'dry-run', 'create-only', 'explicit-purge',
  ], '$.writeMode');
  for (const key of [
    'projectWriteCount', 'sharedGitWriteCount', 'networkRequestCount',
  ]) {
    if (value[key] !== 0) fail('store-effect-boundary', `$.${key}`);
  }
  enumValue(value.status, ['planned', 'applied', 'current'], '$.status');
}

const VALIDATORS = Object.freeze({
  'preference-attribution': validateAttribution,
  'preference-observation': validateObservation,
  'preference-promotion-request': validatePromotionRequest,
  'preference-record': validateRecord,
  'preference-resolution-request': validateResolutionRequest,
  'preference-resolution-receipt': validateResolutionReceipt,
  'preference-store-event': validateStoreEvent,
  'preference-store-receipt': validateStoreReceipt,
});

export function validateDesignPreferenceContract(kind, value) {
  if (!DESIGN_PREFERENCE_CONTRACT_KINDS.includes(kind)) {
    fail('unknown-contract-kind', '$kind');
  }
  assertDesignHubPublicSafe(value);
  VALIDATORS[kind](value);
  return {
    schemaVersion: 1,
    status: 'valid',
    kind,
    digest: designHubDigest(value),
  };
}

export function preferenceScopeRank(scope) {
  const index = PREFERENCE_SCOPES.indexOf(scope);
  if (index < 0) fail('unknown-preference-scope', '$scope');
  return index + 1;
}

export function preferenceSetsEqual(left, right) {
  return sameSet(left, right);
}
