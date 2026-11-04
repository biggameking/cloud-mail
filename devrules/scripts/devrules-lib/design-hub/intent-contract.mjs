import {
  DesignHubContractError,
  assertDesignHubPublicSafe,
  assertDesignHubRelativePath,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';

export const DESIGN_INTENT_CAPABILITY = 'design.intent@1';
export const DESIGN_INTENT_IMPLEMENTED_CAPABILITIES = Object.freeze([
  'design.hub-contract@1',
  DESIGN_INTENT_CAPABILITY,
]);
export const DESIGN_INTENT_DEFERRED_CAPABILITIES = Object.freeze([
  'design.knowledge-retrieval@1',
  'design.direction-synthesis@1',
  'design.critique@1',
  'design.pairwise-preference@1',
  'design.project-compilation@1',
  'design.portfolio-evolution@1',
]);
export const DESIGN_INTENT_CONTRACT_KINDS = Object.freeze([
  'preference-context',
  'surface-graph',
  'content-state-fixtures',
  'unresolved-decision-ledger',
  'design-intent',
]);

const DIGEST = /^sha256:[a-f0-9]{64}$/;
const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
const PROJECT_REF = /^project-[a-f0-9]{16}$/;
const VIEWPORT = /^\d{2,5}x\d{2,5}$/;

function fail(code, contractPath) {
  throw new DesignHubContractError(code, contractPath);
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
}

function string(value, contractPath, { min = 1, max = 2000, pattern = null, allowEmpty = false } = {}) {
  if (typeof value !== 'string') fail('string-required', contractPath);
  if (!allowEmpty && value.length < min) fail('string-too-short', contractPath);
  if (value.length > max) fail('string-too-long', contractPath);
  if (pattern && !pattern.test(value)) fail('string-pattern', contractPath);
  return value;
}

function array(value, contractPath, { min = 0, max = 256, unique = false } = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail('array-size', contractPath);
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

function enumValue(value, allowed, contractPath) {
  if (!allowed.includes(value)) fail('enum-value', contractPath);
}

function digest(value, contractPath) {
  string(value, contractPath, { pattern: DIGEST, max: 71 });
}

function safeId(value, contractPath) {
  string(value, contractPath, { pattern: SAFE_ID, max: 120 });
}

function booleanValue(value, contractPath) {
  if (typeof value !== 'boolean') fail('boolean-required', contractPath);
}

function validateAuthority(value, contractPath) {
  exact(value, [
    'projectAuthorityDigest', 'productAuthorityDigest', 'designAuthorityDigest',
  ], [
    'projectAuthorityDigest', 'productAuthorityDigest', 'designAuthorityDigest',
  ], contractPath);
  digest(value.projectAuthorityDigest, `${contractPath}.projectAuthorityDigest`);
  digest(value.productAuthorityDigest, `${contractPath}.productAuthorityDigest`);
  digest(value.designAuthorityDigest, `${contractPath}.designAuthorityDigest`);
}

function validateHierarchy(value, contractPath) {
  const hierarchy = array(value, contractPath, { min: 1, max: 64 });
  const ids = new Set();
  hierarchy.forEach((entry, index) => {
    const base = `${contractPath}[${index}]`;
    exact(entry, ['priority', 'id', 'summary'], ['priority', 'id', 'summary'], base);
    enumValue(entry.priority, ['P1', 'P2', 'P3'], `${base}.priority`);
    safeId(entry.id, `${base}.id`);
    if (ids.has(entry.id)) fail('hierarchy-id-duplicate', `${base}.id`);
    ids.add(entry.id);
    string(entry.summary, `${base}.summary`, { max: 1000 });
  });
}

function validatePreferenceContext(value, contractPath = '$') {
  exact(value, ['schemaVersion', 'status', 'source', 'recordDigests', 'limitations'], [
    'schemaVersion', 'status', 'source', 'recordDigests', 'limitations',
  ], contractPath);
  if (value.schemaVersion !== 1) fail('schema-version', `${contractPath}.schemaVersion`);
  enumValue(value.status, ['not-configured', 'provided'], `${contractPath}.status`);
  enumValue(value.source, ['none', 'explicit-input'], `${contractPath}.source`);
  stringArray(value.recordDigests, `${contractPath}.recordDigests`, { unique: true, pattern: DIGEST });
  stringArray(value.limitations, `${contractPath}.limitations`, { unique: true, itemMax: 500 });
  if (value.status === 'not-configured' && (value.source !== 'none' || value.recordDigests.length)) {
    fail('preference-context-state', contractPath);
  }
  if (value.status === 'provided' && (value.source !== 'explicit-input' || !value.recordDigests.length)) {
    fail('preference-context-state', contractPath);
  }
}

function validateSurfaceGraph(value, contractPath = '$') {
  exact(value, ['schemaVersion', 'projectRef', 'authority', 'mode', 'surfaces'], [
    'schemaVersion', 'projectRef', 'authority', 'mode', 'surfaces',
  ], contractPath);
  if (value.schemaVersion !== 1) fail('schema-version', `${contractPath}.schemaVersion`);
  string(value.projectRef, `${contractPath}.projectRef`, { pattern: PROJECT_REF, max: 24 });
  validateAuthority(value.authority, `${contractPath}.authority`);
  enumValue(value.mode, ['established', 'open', 'reference-study', 'exact-reproduction', 'audit-repair'], `${contractPath}.mode`);
  const ids = new Set();
  array(value.surfaces, `${contractPath}.surfaces`, { min: 1, max: 64 }).forEach((surface, index) => {
    const base = `${contractPath}.surfaces[${index}]`;
    exact(surface, [
      'id', 'primaryTask', 'contentHierarchy', 'states', 'viewports', 'platforms',
      'protectedBehavior', 'currentOwners',
    ], [
      'id', 'primaryTask', 'contentHierarchy', 'states', 'viewports', 'platforms',
      'protectedBehavior', 'currentOwners',
    ], base);
    safeId(surface.id, `${base}.id`);
    if (ids.has(surface.id)) fail('surface-id-duplicate', `${base}.id`);
    ids.add(surface.id);
    string(surface.primaryTask, `${base}.primaryTask`, { max: 1000 });
    validateHierarchy(surface.contentHierarchy, `${base}.contentHierarchy`);
    stringArray(surface.states, `${base}.states`, { min: 1, unique: true, pattern: SAFE_ID });
    stringArray(surface.viewports, `${base}.viewports`, { min: 1, unique: true, pattern: VIEWPORT });
    stringArray(surface.platforms, `${base}.platforms`, { min: 1, unique: true, pattern: SAFE_ID });
    stringArray(surface.protectedBehavior, `${base}.protectedBehavior`, { unique: true, itemMax: 1000 });
    stringArray(surface.currentOwners, `${base}.currentOwners`, { min: 1, unique: true, itemMax: 500 });
  });
}

function validateContentStateFixtures(value, contractPath = '$') {
  exact(value, ['schemaVersion', 'projectRef', 'authority', 'fixtures'], [
    'schemaVersion', 'projectRef', 'authority', 'fixtures',
  ], contractPath);
  if (value.schemaVersion !== 1) fail('schema-version', `${contractPath}.schemaVersion`);
  string(value.projectRef, `${contractPath}.projectRef`, { pattern: PROJECT_REF, max: 24 });
  validateAuthority(value.authority, `${contractPath}.authority`);
  const ids = new Set();
  array(value.fixtures, `${contractPath}.fixtures`, { min: 1, max: 256 }).forEach((fixture, index) => {
    const base = `${contractPath}.fixtures[${index}]`;
    exact(fixture, ['id', 'state', 'kind', 'surfaceIds', 'description', 'provenanceBindings'], [
      'id', 'state', 'kind', 'surfaceIds', 'description', 'provenanceBindings',
    ], base);
    safeId(fixture.id, `${base}.id`);
    if (ids.has(fixture.id)) fail('fixture-id-duplicate', `${base}.id`);
    ids.add(fixture.id);
    safeId(fixture.state, `${base}.state`);
    enumValue(fixture.kind, [
      'default', 'short', 'long', 'empty', 'loading', 'partial', 'error',
      'restricted', 'localized', 'success',
    ], `${base}.kind`);
    stringArray(fixture.surfaceIds, `${base}.surfaceIds`, { min: 1, unique: true, pattern: SAFE_ID });
    string(fixture.description, `${base}.description`, { max: 2000 });
    stringArray(fixture.provenanceBindings, `${base}.provenanceBindings`, { min: 1, unique: true, itemMax: 500 });
  });
}

function validateDecisionLedger(value, contractPath = '$') {
  exact(value, ['schemaVersion', 'projectRef', 'authority', 'status', 'decisions'], [
    'schemaVersion', 'projectRef', 'authority', 'status', 'decisions',
  ], contractPath);
  if (value.schemaVersion !== 1) fail('schema-version', `${contractPath}.schemaVersion`);
  string(value.projectRef, `${contractPath}.projectRef`, { pattern: PROJECT_REF, max: 24 });
  validateAuthority(value.authority, `${contractPath}.authority`);
  enumValue(value.status, ['clear', 'open', 'blocked'], `${contractPath}.status`);
  const ids = new Set();
  const decisions = array(value.decisions, `${contractPath}.decisions`, { max: 128 });
  decisions.forEach((decision, index) => {
    const base = `${contractPath}.decisions[${index}]`;
    exact(decision, ['id', 'question', 'owner', 'blocking', 'scope', 'source'], [
      'id', 'question', 'owner', 'blocking', 'scope', 'source',
    ], base);
    safeId(decision.id, `${base}.id`);
    if (ids.has(decision.id)) fail('decision-id-duplicate', `${base}.id`);
    ids.add(decision.id);
    string(decision.question, `${base}.question`, { max: 1000 });
    enumValue(decision.owner, ['user', 'project', 'product', 'design', 'engineering', 'unknown'], `${base}.owner`);
    booleanValue(decision.blocking, `${base}.blocking`);
    string(decision.scope, `${base}.scope`, { max: 500 });
    enumValue(decision.source, ['brief', 'authority-discovery', 'preference-context'], `${base}.source`);
  });
  const blocking = decisions.some(({ blocking }) => blocking);
  if (!decisions.length && value.status !== 'clear') fail('decision-ledger-status', `${contractPath}.status`);
  if (blocking && value.status !== 'blocked') fail('decision-ledger-status', `${contractPath}.status`);
  if (decisions.length && !blocking && value.status !== 'open') fail('decision-ledger-status', `${contractPath}.status`);
}

function validateEvidenceBinding(value, contractPath) {
  exact(value, ['path', 'digest', 'kind'], ['path', 'digest', 'kind'], contractPath);
  assertDesignHubRelativePath(value.path, `${contractPath}.path`);
  digest(value.digest, `${contractPath}.digest`);
  enumValue(value.kind, [
    'product-authority', 'design-authority', 'token-theme', 'component',
    'asset', 'manifest', 'user-instruction',
  ], `${contractPath}.kind`);
}

function validateDesignIntent(value) {
  exact(value, [
    'schemaVersion', 'intentId', 'projectRef', 'authority', 'inputDigest', 'mode',
    'risk', 'compilationStatus', 'implementedCapabilities', 'deferredCapabilities',
    'evidenceBindings', 'productIntent', 'surfaceGraph', 'contentStateFixtures',
    'productionIntent', 'directionPolicy', 'preferenceContext',
    'unresolvedDecisions', 'outputPolicy',
  ], [
    'schemaVersion', 'intentId', 'projectRef', 'authority', 'inputDigest', 'mode',
    'risk', 'compilationStatus', 'implementedCapabilities', 'deferredCapabilities',
    'evidenceBindings', 'productIntent', 'surfaceGraph', 'contentStateFixtures',
    'productionIntent', 'directionPolicy', 'preferenceContext',
    'unresolvedDecisions', 'outputPolicy',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.intentId, '$.intentId');
  string(value.projectRef, '$.projectRef', { pattern: PROJECT_REF, max: 24 });
  validateAuthority(value.authority, '$.authority');
  digest(value.inputDigest, '$.inputDigest');
  enumValue(value.mode, ['established', 'open', 'reference-study', 'exact-reproduction', 'audit-repair'], '$.mode');
  enumValue(value.risk, ['low', 'medium', 'high', 'flagship'], '$.risk');
  enumValue(value.compilationStatus, ['ready', 'ready-with-open-decisions', 'blocked'], '$.compilationStatus');
  stringArray(value.implementedCapabilities, '$.implementedCapabilities', { min: 2, unique: true, pattern: /^[a-z][a-z0-9.-]+@[1-9]\d*$/ });
  if (JSON.stringify([...value.implementedCapabilities].sort()) !== JSON.stringify([...DESIGN_INTENT_IMPLEMENTED_CAPABILITIES].sort())) {
    fail('capability-set-mismatch', '$.implementedCapabilities');
  }
  stringArray(value.deferredCapabilities, '$.deferredCapabilities', { unique: true, pattern: /^[a-z][a-z0-9.-]+@[1-9]\d*$/ });
  if (JSON.stringify([...value.deferredCapabilities].sort()) !== JSON.stringify([...DESIGN_INTENT_DEFERRED_CAPABILITIES].sort())) {
    fail('capability-set-mismatch', '$.deferredCapabilities');
  }
  array(value.evidenceBindings, '$.evidenceBindings', { min: 1, max: 512 })
    .forEach((entry, index) => validateEvidenceBinding(entry, `$.evidenceBindings[${index}]`));
  exact(value.productIntent, ['primaryTask', 'contentHierarchy', 'constraints', 'protectedBehavior', 'successEvidence'], [
    'primaryTask', 'contentHierarchy', 'constraints', 'protectedBehavior', 'successEvidence',
  ], '$.productIntent');
  string(value.productIntent.primaryTask, '$.productIntent.primaryTask', { max: 1000 });
  validateHierarchy(value.productIntent.contentHierarchy, '$.productIntent.contentHierarchy');
  stringArray(value.productIntent.constraints, '$.productIntent.constraints', { unique: true, itemMax: 1000 });
  stringArray(value.productIntent.protectedBehavior, '$.productIntent.protectedBehavior', { unique: true, itemMax: 1000 });
  stringArray(value.productIntent.successEvidence, '$.productIntent.successEvidence', { min: 1, unique: true, itemMax: 1000 });
  validateSurfaceGraph(value.surfaceGraph, '$.surfaceGraph');
  validateContentStateFixtures(value.contentStateFixtures, '$.contentStateFixtures');
  exact(value.productionIntent, [
    'platforms', 'viewports', 'currentOwners', 'componentOwners', 'tokenOwners',
    'assetOwners', 'authorityTargets',
  ], [
    'platforms', 'viewports', 'currentOwners', 'componentOwners', 'tokenOwners',
    'assetOwners', 'authorityTargets',
  ], '$.productionIntent');
  stringArray(value.productionIntent.platforms, '$.productionIntent.platforms', { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.productionIntent.viewports, '$.productionIntent.viewports', { min: 1, unique: true, pattern: VIEWPORT });
  stringArray(value.productionIntent.currentOwners, '$.productionIntent.currentOwners', { min: 1, unique: true, itemMax: 500 });
  for (const key of ['componentOwners', 'tokenOwners', 'assetOwners', 'authorityTargets']) {
    stringArray(value.productionIntent[key], `$.productionIntent.${key}`, { unique: true, itemMax: 500 });
    value.productionIntent[key].forEach((entry, index) => assertDesignHubRelativePath(entry, `$.productionIntent.${key}[${index}]`));
  }
  exact(value.directionPolicy, ['candidateGeneration', 'executionOwner', 'reason'], [
    'candidateGeneration', 'executionOwner', 'reason',
  ], '$.directionPolicy');
  enumValue(value.directionPolicy.candidateGeneration, ['not-required', 'deferred', 'forbidden'], '$.directionPolicy.candidateGeneration');
  safeId(value.directionPolicy.executionOwner, '$.directionPolicy.executionOwner');
  string(value.directionPolicy.reason, '$.directionPolicy.reason', { max: 1000 });
  validatePreferenceContext(value.preferenceContext, '$.preferenceContext');
  validateDecisionLedger(value.unresolvedDecisions, '$.unresolvedDecisions');
  exact(value.outputPolicy, ['writes', 'projectAuthorityPromotion', 'candidateGeneration'], [
    'writes', 'projectAuthorityPromotion', 'candidateGeneration',
  ], '$.outputPolicy');
  if (value.outputPolicy.writes !== 'none') fail('intent-write-boundary', '$.outputPolicy.writes');
  if (value.outputPolicy.projectAuthorityPromotion !== 'forbidden') fail('intent-authority-promotion', '$.outputPolicy.projectAuthorityPromotion');
  if (value.outputPolicy.candidateGeneration !== 'forbidden') fail('intent-candidate-generation', '$.outputPolicy.candidateGeneration');
  if (value.mode === 'exact-reproduction' && value.directionPolicy.executionOwner !== 'ui-fidelity-engineering') {
    fail('exact-reproduction-owner', '$.directionPolicy.executionOwner');
  }
  if (value.unresolvedDecisions.status === 'blocked' && value.compilationStatus !== 'blocked') {
    fail('intent-status-ledger-mismatch', '$.compilationStatus');
  }
}

const VALIDATORS = Object.freeze({
  'preference-context': validatePreferenceContext,
  'surface-graph': validateSurfaceGraph,
  'content-state-fixtures': validateContentStateFixtures,
  'unresolved-decision-ledger': validateDecisionLedger,
  'design-intent': validateDesignIntent,
});

export function validateDesignIntentContract(kind, value) {
  if (!DESIGN_INTENT_CONTRACT_KINDS.includes(kind)) fail('unknown-contract-kind', '$kind');
  assertDesignHubPublicSafe(value);
  VALIDATORS[kind](value);
  return {
    schemaVersion: 1,
    status: 'valid',
    kind,
    digest: designHubDigest(value),
  };
}
