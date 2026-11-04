import crypto from 'node:crypto';

import { assertNoKnownSecrets } from '../retrospective-privacy.mjs';

export const DESIGN_HUB_SCHEMA_VERSION = 1;
export const DESIGN_HUB_IMPLEMENTED_CAPABILITIES = Object.freeze([
  'design.hub-contract@1',
]);
export const DESIGN_HUB_PLANNED_CAPABILITIES = Object.freeze([
  'design.intent@1',
  'design.knowledge-retrieval@1',
  'design.direction-synthesis@1',
  'design.critique@1',
  'design.pairwise-preference@1',
  'design.project-compilation@1',
  'design.portfolio-evolution@1',
]);
export const DESIGN_HUB_CONTRACT_KINDS = Object.freeze([
  'source-registry',
  'source-atlas',
  'storage-policy',
  'design-brief',
  'design-session',
  'candidate-plan',
  'direction-card',
  'critique-bundle',
  'pairwise-preference',
  'design-decision-receipt',
  'session-bundle-receipt',
]);

const DIGEST = /^sha256:[a-f0-9]{64}$/;
const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
const PROJECT_REF = /^project-[a-f0-9]{16}$/;
const USER_REF = /^user-[a-f0-9]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const VIEWPORT = /^\d{2,5}x\d{2,5}$/;
const SENSITIVE_FIELD = /(?:^|[_-])(?:api[_-]?key|access[_-]?key|secret|token|password|passwd|cookie|authorization|private[_-]?key|client[_-]?secret|connection[_-]?string|database[_-]?url|dsn)(?:$|[_-])/i;
const DATABASE_URL = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp(?:s)?):\/\/[^\s]+/i;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/;
const AWS_KEY = /\bAKIA[0-9A-Z]{16}\b/;
const COOKIE_HEADER = /\b(?:Cookie|Set-Cookie)\s*:\s*[^\s]+/i;
const SECRET_ASSIGNMENT = /\b[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|COOKIE|AUTHORIZATION|PRIVATE_KEY|API_KEY|ACCESS_KEY)[A-Z0-9_]*\s*=\s*\S+/;

export class DesignHubContractError extends Error {
  constructor(code, contractPath = '$') {
    super(`Design Hub contract failed (${code}) at ${contractPath}`);
    this.name = 'DesignHubContractError';
    this.code = code;
    this.contractPath = contractPath;
  }
}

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
    for (const item of value) {
      const identity = JSON.stringify(canonicalDesignHubValue(item));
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

function digest(value, contractPath) {
  return string(value, contractPath, { pattern: DIGEST, max: 71 });
}

function safeId(value, contractPath) {
  return string(value, contractPath, { pattern: SAFE_ID, max: 120 });
}

function date(value, contractPath) {
  string(value, contractPath, { pattern: DATE, max: 10 });
  if (Number.isNaN(Date.parse(`${value}T00:00:00Z`))) fail('invalid-date', contractPath);
  return value;
}

function datetime(value, contractPath) {
  string(value, contractPath, { pattern: DATETIME, max: 24 });
  if (Number.isNaN(Date.parse(value))) fail('invalid-datetime', contractPath);
  return value;
}

export function assertDesignHubRelativePath(value, contractPath = '$') {
  const normalized = string(value, contractPath, { max: 500 }).replaceAll('\\', '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized) || normalized.endsWith('/')) {
    fail('unsafe-path', contractPath);
  }
  if (normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
    fail('unsafe-path', contractPath);
  }
  return normalized;
}

function sameStringSet(actual, expected) {
  return actual.length === expected.length
    && [...actual].sort().every((entry, index) => entry === [...expected].sort()[index]);
}

function assertCapabilitySet(actual, expected, contractPath) {
  stringArray(actual, contractPath, { unique: true, pattern: /^[a-z][a-z0-9.-]+@[1-9]\d*$/ });
  if (!sameStringSet(actual, expected)) fail('capability-set-mismatch', contractPath);
}

export function assertDesignHubPublicSafe(value, contractPath = '$') {
  function visit(current, currentPath) {
    if (Array.isArray(current)) {
      current.forEach((entry, index) => visit(entry, `${currentPath}[${index}]`));
      return;
    }
    if (current && typeof current === 'object') {
      for (const [key, child] of Object.entries(current)) {
        if (SENSITIVE_FIELD.test(key)) fail('sensitive-field', `${currentPath}.${key}`);
        visit(child, `${currentPath}.${key}`);
      }
      return;
    }
    if (typeof current !== 'string') return;
    if (assertNoKnownSecrets(current).length
      || DATABASE_URL.test(current)
      || JWT.test(current)
      || AWS_KEY.test(current)
      || COOKIE_HEADER.test(current)
      || SECRET_ASSIGNMENT.test(current)) {
      fail('unsafe-public-value', currentPath);
    }
  }
  visit(value, contractPath);
  return value;
}

export function canonicalDesignHubValue(value) {
  if (Array.isArray(value)) return value.map(canonicalDesignHubValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonicalDesignHubValue(value[key])]]
  )));
}

export function designHubDigest(value) {
  return `sha256:${crypto.createHash('sha256')
    .update(JSON.stringify(canonicalDesignHubValue(value)))
    .digest('hex')}`;
}

export function designHubJson(value) {
  return `${JSON.stringify(canonicalDesignHubValue(value), null, 2)}\n`;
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

function validateSourceRegistry(value) {
  exact(value, [
    'schemaVersion', 'id', 'atlas', 'defaultRightsMode', 'allowedStatuses',
    'allowedIntegrationModes', 'prohibitedIngestion', 'plannedCapabilities',
    'reviewedAt', 'reviewAfter',
  ], [
    'schemaVersion', 'id', 'atlas', 'defaultRightsMode', 'allowedStatuses',
    'allowedIntegrationModes', 'prohibitedIngestion', 'plannedCapabilities',
    'reviewedAt', 'reviewAfter',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.id, '$.id');
  exact(value.atlas, ['path', 'sha256', 'recordId'], ['path', 'sha256', 'recordId'], '$.atlas');
  assertDesignHubRelativePath(value.atlas.path, '$.atlas.path');
  digest(value.atlas.sha256, '$.atlas.sha256');
  safeId(value.atlas.recordId, '$.atlas.recordId');
  if (value.defaultRightsMode !== 'reference-only') fail('rights-default', '$.defaultRightsMode');
  stringArray(value.allowedStatuses, '$.allowedStatuses', { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.allowedIntegrationModes, '$.allowedIntegrationModes', { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.prohibitedIngestion, '$.prohibitedIngestion', { min: 1, unique: true, pattern: SAFE_ID });
  assertCapabilitySet(value.plannedCapabilities, DESIGN_HUB_PLANNED_CAPABILITIES, '$.plannedCapabilities');
  date(value.reviewedAt, '$.reviewedAt');
  date(value.reviewAfter, '$.reviewAfter');
}

function validateSourceAtlas(value) {
  exact(value, [
    'schemaVersion', 'id', 'description', 'observedAt', 'allowedStatuses',
    'allowedIntegrationModes', 'defaultRightsMode', 'sources',
  ], [
    'schemaVersion', 'id', 'description', 'observedAt', 'allowedStatuses',
    'allowedIntegrationModes', 'defaultRightsMode', 'sources',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.id, '$.id');
  string(value.description, '$.description', { max: 1000 });
  date(value.observedAt, '$.observedAt');
  const statuses = stringArray(value.allowedStatuses, '$.allowedStatuses', { min: 1, unique: true, pattern: SAFE_ID });
  const modes = stringArray(value.allowedIntegrationModes, '$.allowedIntegrationModes', { min: 1, unique: true, pattern: SAFE_ID });
  if (value.defaultRightsMode !== 'reference-only') fail('rights-default', '$.defaultRightsMode');
  const sources = array(value.sources, '$.sources', { min: 1, max: 512 });
  const ids = new Set();
  sources.forEach((source, index) => {
    const base = `$.sources[${index}]`;
    exact(source, [
      'id', 'name', 'category', 'canonicalUrl', 'repository', 'license', 'status',
      'integrationMode', 'priority', 'useFor', 'notFor', 'rightsNotes', 'reviewAfter',
    ], [
      'id', 'name', 'category', 'canonicalUrl', 'repository', 'license', 'status',
      'integrationMode', 'priority', 'useFor', 'notFor', 'rightsNotes', 'reviewAfter',
    ], base);
    safeId(source.id, `${base}.id`);
    if (ids.has(source.id)) fail('source-id-duplicate', `${base}.id`);
    ids.add(source.id);
    string(source.name, `${base}.name`, { max: 200 });
    safeId(source.category, `${base}.category`);
    string(source.canonicalUrl, `${base}.canonicalUrl`, { pattern: /^https:\/\//, max: 500 });
    string(source.repository, `${base}.repository`, {
      allowEmpty: true, min: 0, max: 500, pattern: source.repository ? /^https:\/\// : null,
    });
    string(source.license, `${base}.license`, { max: 500 });
    enumValue(source.status, statuses, `${base}.status`);
    enumValue(source.integrationMode, modes, `${base}.integrationMode`);
    string(source.priority, `${base}.priority`, { max: 40 });
    stringArray(source.useFor, `${base}.useFor`, { min: 1, unique: true, itemMax: 300 });
    stringArray(source.notFor, `${base}.notFor`, { min: 1, unique: true, itemMax: 300 });
    string(source.rightsNotes, `${base}.rightsNotes`, { max: 1000 });
    date(source.reviewAfter, `${base}.reviewAfter`);
    if (source.status === 'blocked' && source.integrationMode !== 'no-ingestion') {
      fail('blocked-source-ingestion', `${base}.integrationMode`);
    }
  });
}

function validateStoragePolicy(value) {
  exact(value, [
    'schemaVersion', 'id', 'projectReports', 'sharedGit', 'devicePrivate', 'writes',
  ], [
    'schemaVersion', 'id', 'projectReports', 'sharedGit', 'devicePrivate', 'writes',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.id, '$.id');
  exact(value.projectReports, [
    'root', 'mode', 'fileMode', 'allowedFiles', 'forbiddenAuthorityRoots',
  ], [
    'root', 'mode', 'fileMode', 'allowedFiles', 'forbiddenAuthorityRoots',
  ], '$.projectReports');
  if (assertDesignHubRelativePath(value.projectReports.root, '$.projectReports.root') !== 'devrules/reports/design-hub') {
    fail('report-root', '$.projectReports.root');
  }
  if (value.projectReports.mode !== 'create-only') fail('write-mode', '$.projectReports.mode');
  if (value.projectReports.fileMode !== '0600') fail('file-mode', '$.projectReports.fileMode');
  stringArray(value.projectReports.allowedFiles, '$.projectReports.allowedFiles', { min: 4, unique: true, pattern: /^[a-z0-9.-]+$/ });
  stringArray(value.projectReports.forbiddenAuthorityRoots, '$.projectReports.forbiddenAuthorityRoots', { min: 1, unique: true, itemMax: 200 });
  exact(value.sharedGit, ['allowedRoots', 'prohibitedKinds'], ['allowedRoots', 'prohibitedKinds'], '$.sharedGit');
  stringArray(value.sharedGit.allowedRoots, '$.sharedGit.allowedRoots', { min: 1, unique: true, itemMax: 300 });
  value.sharedGit.allowedRoots.forEach((entry, index) => assertDesignHubRelativePath(entry, `$.sharedGit.allowedRoots[${index}]`));
  stringArray(value.sharedGit.prohibitedKinds, '$.sharedGit.prohibitedKinds', { min: 1, unique: true, pattern: SAFE_ID });
  exact(value.devicePrivate, ['rootHint', 'requiredKinds', 'gitDisposition'], ['rootHint', 'requiredKinds', 'gitDisposition'], '$.devicePrivate');
  if (value.devicePrivate.rootHint !== '<device-private>/design-hub') fail('device-private-root', '$.devicePrivate.rootHint');
  stringArray(value.devicePrivate.requiredKinds, '$.devicePrivate.requiredKinds', { min: 1, unique: true, pattern: SAFE_ID });
  if (value.devicePrivate.gitDisposition !== 'forbidden') fail('device-private-git', '$.devicePrivate.gitDisposition');
  exact(value.writes, [
    'defaultMode', 'applyFlag', 'overwrite', 'symlinkTraversal', 'background', 'lockFile',
  ], [
    'defaultMode', 'applyFlag', 'overwrite', 'symlinkTraversal', 'background', 'lockFile',
  ], '$.writes');
  if (value.writes.defaultMode !== 'dry-run') fail('default-write-mode', '$.writes.defaultMode');
  if (value.writes.applyFlag !== '--apply') fail('apply-flag', '$.writes.applyFlag');
  for (const key of ['overwrite', 'symlinkTraversal', 'background']) {
    if (value.writes[key] !== 'forbidden') fail('forbidden-write-property', `$.writes.${key}`);
  }
  assertDesignHubRelativePath(value.writes.lockFile, '$.writes.lockFile');
}

function validateDesignBrief(value) {
  exact(value, [
    'schemaVersion', 'briefId', 'projectRef', 'authority', 'mode', 'risk',
    'surfaceIds', 'states', 'viewports', 'platforms', 'primaryTask',
    'contentHierarchy', 'authenticContentFixtures', 'constraints',
    'protectedBehavior', 'currentOwners', 'openQuestions', 'successEvidence',
  ], [
    'schemaVersion', 'briefId', 'projectRef', 'authority', 'mode', 'risk',
    'surfaceIds', 'states', 'viewports', 'platforms', 'primaryTask',
    'contentHierarchy', 'authenticContentFixtures', 'constraints',
    'protectedBehavior', 'currentOwners', 'openQuestions', 'successEvidence',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.briefId, '$.briefId');
  string(value.projectRef, '$.projectRef', { pattern: PROJECT_REF, max: 24 });
  validateAuthority(value.authority, '$.authority');
  enumValue(value.mode, ['established', 'open', 'reference-study', 'exact-reproduction', 'audit-repair'], '$.mode');
  enumValue(value.risk, ['low', 'medium', 'high', 'flagship'], '$.risk');
  stringArray(value.surfaceIds, '$.surfaceIds', { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.states, '$.states', { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.viewports, '$.viewports', { min: 1, unique: true, pattern: VIEWPORT });
  stringArray(value.platforms, '$.platforms', { min: 1, unique: true, pattern: SAFE_ID });
  string(value.primaryTask, '$.primaryTask', { max: 1000 });
  const hierarchy = array(value.contentHierarchy, '$.contentHierarchy', { min: 1, max: 64 });
  const hierarchyIds = new Set();
  hierarchy.forEach((entry, index) => {
    const base = `$.contentHierarchy[${index}]`;
    exact(entry, ['priority', 'id', 'summary'], ['priority', 'id', 'summary'], base);
    enumValue(entry.priority, ['P1', 'P2', 'P3'], `${base}.priority`);
    safeId(entry.id, `${base}.id`);
    if (hierarchyIds.has(entry.id)) fail('hierarchy-id-duplicate', `${base}.id`);
    hierarchyIds.add(entry.id);
    string(entry.summary, `${base}.summary`, { max: 1000 });
  });
  const fixtures = array(value.authenticContentFixtures, '$.authenticContentFixtures', { min: 1, max: 128 });
  const fixtureIds = new Set();
  fixtures.forEach((entry, index) => {
    const base = `$.authenticContentFixtures[${index}]`;
    exact(entry, ['id', 'state', 'description'], ['id', 'state', 'description'], base);
    safeId(entry.id, `${base}.id`);
    if (fixtureIds.has(entry.id)) fail('fixture-id-duplicate', `${base}.id`);
    fixtureIds.add(entry.id);
    safeId(entry.state, `${base}.state`);
    if (!value.states.includes(entry.state)) fail('fixture-state-unknown', `${base}.state`);
    string(entry.description, `${base}.description`, { max: 2000 });
  });
  for (const [key, min] of [
    ['constraints', 0], ['protectedBehavior', 0], ['currentOwners', 1],
    ['openQuestions', 0], ['successEvidence', 1],
  ]) {
    stringArray(value[key], `$.${key}`, { min, unique: true, itemMax: 1000 });
  }
}

function validateDesignSession(value) {
  exact(value, [
    'schemaVersion', 'sessionId', 'briefDigest', 'projectRef', 'authority', 'mode',
    'risk', 'surfaceIds', 'states', 'viewports', 'createdAt', 'status',
    'implementedCapabilities', 'plannedCapabilities',
  ], [
    'schemaVersion', 'sessionId', 'briefDigest', 'projectRef', 'authority', 'mode',
    'risk', 'surfaceIds', 'states', 'viewports', 'createdAt', 'status',
    'implementedCapabilities', 'plannedCapabilities',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.sessionId, '$.sessionId');
  digest(value.briefDigest, '$.briefDigest');
  string(value.projectRef, '$.projectRef', { pattern: PROJECT_REF, max: 24 });
  validateAuthority(value.authority, '$.authority');
  enumValue(value.mode, ['established', 'open', 'reference-study', 'exact-reproduction', 'audit-repair'], '$.mode');
  enumValue(value.risk, ['low', 'medium', 'high', 'flagship'], '$.risk');
  stringArray(value.surfaceIds, '$.surfaceIds', { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.states, '$.states', { min: 1, unique: true, pattern: SAFE_ID });
  stringArray(value.viewports, '$.viewports', { min: 1, unique: true, pattern: VIEWPORT });
  datetime(value.createdAt, '$.createdAt');
  if (value.status !== 'contract-ready') fail('session-status', '$.status');
  assertCapabilitySet(value.implementedCapabilities, DESIGN_HUB_IMPLEMENTED_CAPABILITIES, '$.implementedCapabilities');
  assertCapabilitySet(value.plannedCapabilities, DESIGN_HUB_PLANNED_CAPABILITIES, '$.plannedCapabilities');
}

function validateCandidatePlan(value) {
  exact(value, [
    'schemaVersion', 'sessionId', 'briefDigest', 'status', 'reason',
    'candidateCount', 'candidates', 'blockedCapabilities',
  ], [
    'schemaVersion', 'sessionId', 'briefDigest', 'status', 'reason',
    'candidateCount', 'candidates', 'blockedCapabilities',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.sessionId, '$.sessionId');
  digest(value.briefDigest, '$.briefDigest');
  if (value.status !== 'not-generated') fail('candidate-status', '$.status');
  if (value.reason !== 'phase-0-contract-only') fail('candidate-reason', '$.reason');
  if (value.candidateCount !== 0) fail('candidate-count', '$.candidateCount');
  if (!Array.isArray(value.candidates) || value.candidates.length !== 0) fail('candidate-leak', '$.candidates');
  assertCapabilitySet(value.blockedCapabilities, DESIGN_HUB_PLANNED_CAPABILITIES, '$.blockedCapabilities');
}

function validateDirectionCard(value) {
  exact(value, [
    'schemaVersion', 'id', 'structuralFamily', 'hierarchyStrategy', 'typographyRoles',
    'paletteLogic', 'componentVoice', 'materialAndImagery', 'motionLanguage',
    'signatureMove', 'antiReference', 'implementationRisk', 'sourceMechanisms',
  ], [
    'schemaVersion', 'id', 'structuralFamily', 'hierarchyStrategy', 'typographyRoles',
    'paletteLogic', 'componentVoice', 'materialAndImagery', 'motionLanguage',
    'signatureMove', 'antiReference', 'implementationRisk', 'sourceMechanisms',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.id, '$.id');
  string(value.structuralFamily, '$.structuralFamily', { max: 1000 });
  string(value.hierarchyStrategy, '$.hierarchyStrategy', { max: 1000 });
  for (const key of ['typographyRoles', 'paletteLogic', 'componentVoice', 'materialAndImagery', 'motionLanguage', 'implementationRisk']) {
    object(value[key], `$.${key}`);
  }
  string(value.signatureMove, '$.signatureMove', { max: 1000 });
  string(value.antiReference, '$.antiReference', { max: 1000 });
  stringArray(value.sourceMechanisms, '$.sourceMechanisms', { unique: true, itemMax: 300 });
}

function validateCritiqueBundle(value) {
  exact(value, [
    'schemaVersion', 'candidateId', 'deterministicChecks', 'critics',
    'contradictions', 'criticalVetoes', 'repairHypotheses',
  ], [
    'schemaVersion', 'candidateId', 'deterministicChecks', 'critics',
    'contradictions', 'criticalVetoes', 'repairHypotheses',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.candidateId, '$.candidateId');
  array(value.deterministicChecks, '$.deterministicChecks', { max: 256 });
  const critics = array(value.critics, '$.critics', { min: 1, max: 64 });
  critics.forEach((critic, index) => {
    const base = `$.critics[${index}]`;
    exact(critic, [
      'role', 'verdict', 'evidenceBindings', 'largestResidual',
      'nextRepairHypothesis', 'criticalVeto', 'limitations',
    ], [
      'role', 'verdict', 'evidenceBindings', 'largestResidual',
      'nextRepairHypothesis', 'criticalVeto', 'limitations',
    ], base);
    safeId(critic.role, `${base}.role`);
    enumValue(critic.verdict, ['pass', 'partial', 'fail', 'not-observed'], `${base}.verdict`);
    stringArray(critic.evidenceBindings, `${base}.evidenceBindings`, { unique: true, itemMax: 500 });
    string(critic.largestResidual, `${base}.largestResidual`, { allowEmpty: true, min: 0, max: 1000 });
    string(critic.nextRepairHypothesis, `${base}.nextRepairHypothesis`, { allowEmpty: true, min: 0, max: 1000 });
    booleanValue(critic.criticalVeto, `${base}.criticalVeto`);
    stringArray(critic.limitations, `${base}.limitations`, { unique: true, itemMax: 500 });
  });
  stringArray(value.contradictions, '$.contradictions', { unique: true, itemMax: 1000 });
  stringArray(value.criticalVetoes, '$.criticalVetoes', { unique: true, itemMax: 1000 });
  stringArray(value.repairHypotheses, '$.repairHypotheses', { unique: true, itemMax: 1000 });
  if (critics.some((critic) => critic.criticalVeto) && value.criticalVetoes.length === 0) {
    fail('critical-veto-unbound', '$.criticalVetoes');
  }
}

function validatePairwisePreference(value) {
  exact(value, [
    'schemaVersion', 'pairId', 'contextDigest', 'left', 'right', 'presentationOrder',
    'choice', 'reasons', 'rejectedTraits', 'scope', 'confidence', 'observedAt',
    'reviewAfter', 'promotion',
  ], [
    'schemaVersion', 'pairId', 'contextDigest', 'left', 'right', 'presentationOrder',
    'choice', 'reasons', 'rejectedTraits', 'scope', 'confidence', 'observedAt',
    'reviewAfter', 'promotion',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.pairId, '$.pairId');
  digest(value.contextDigest, '$.contextDigest');
  safeId(value.left, '$.left');
  safeId(value.right, '$.right');
  if (value.left === value.right) fail('pair-identical', '$.right');
  if (value.presentationOrder !== 'randomized') fail('pair-order', '$.presentationOrder');
  enumValue(value.choice, ['left', 'right', 'tie', 'reject-both'], '$.choice');
  stringArray(value.reasons, '$.reasons', { min: 1, unique: true, itemMax: 1000 });
  stringArray(value.rejectedTraits, '$.rejectedTraits', { unique: true, itemMax: 500 });
  exact(value.scope, ['user', 'project', 'surfaceFamily'], ['user', 'project', 'surfaceFamily'], '$.scope');
  string(value.scope.user, '$.scope.user', { pattern: USER_REF, max: 17 });
  string(value.scope.project, '$.scope.project', { pattern: PROJECT_REF, max: 24 });
  safeId(value.scope.surfaceFamily, '$.scope.surfaceFamily');
  numberValue(value.confidence, '$.confidence', { min: 0, max: 1 });
  datetime(value.observedAt, '$.observedAt');
  date(value.reviewAfter, '$.reviewAfter');
  enumValue(value.promotion, ['observation', 'project-preference', 'user-preference', 'shared-candidate'], '$.promotion');
}

function validateDecisionReceipt(value) {
  exact(value, [
    'schemaVersion', 'decisionId', 'sessionId', 'productAuthorityDigest',
    'designAuthorityDigest', 'candidateDigests', 'selectedDirection',
    'rejectedDirections', 'decisionOwner', 'reasons', 'exceptions',
    'implementationContract', 'reviewTriggers', 'decidedAt',
  ], [
    'schemaVersion', 'decisionId', 'sessionId', 'productAuthorityDigest',
    'designAuthorityDigest', 'candidateDigests', 'selectedDirection',
    'rejectedDirections', 'decisionOwner', 'reasons', 'exceptions',
    'implementationContract', 'reviewTriggers', 'decidedAt',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.decisionId, '$.decisionId');
  safeId(value.sessionId, '$.sessionId');
  digest(value.productAuthorityDigest, '$.productAuthorityDigest');
  digest(value.designAuthorityDigest, '$.designAuthorityDigest');
  object(value.candidateDigests, '$.candidateDigests');
  const candidates = Object.keys(value.candidateDigests);
  if (candidates.length < 1 || candidates.length > 16) fail('candidate-digest-count', '$.candidateDigests');
  for (const candidate of candidates) {
    safeId(candidate, `$.candidateDigests.${candidate}`);
    digest(value.candidateDigests[candidate], `$.candidateDigests.${candidate}`);
  }
  safeId(value.selectedDirection, '$.selectedDirection');
  if (!candidates.includes(value.selectedDirection)) fail('selected-candidate-unknown', '$.selectedDirection');
  stringArray(value.rejectedDirections, '$.rejectedDirections', { unique: true, pattern: SAFE_ID });
  if (value.rejectedDirections.includes(value.selectedDirection)) fail('selected-candidate-rejected', '$.rejectedDirections');
  value.rejectedDirections.forEach((entry) => {
    if (!candidates.includes(entry)) fail('rejected-candidate-unknown', '$.rejectedDirections');
  });
  enumValue(value.decisionOwner, ['user', 'project'], '$.decisionOwner');
  stringArray(value.reasons, '$.reasons', { min: 1, unique: true, itemMax: 1000 });
  stringArray(value.exceptions, '$.exceptions', { unique: true, itemMax: 1000 });
  exact(value.implementationContract, ['mode', 'scope'], ['mode', 'scope'], '$.implementationContract');
  enumValue(value.implementationContract.mode, ['project-native'], '$.implementationContract.mode');
  string(value.implementationContract.scope, '$.implementationContract.scope', { max: 1000 });
  stringArray(value.reviewTriggers, '$.reviewTriggers', { min: 1, unique: true, itemMax: 500 });
  datetime(value.decidedAt, '$.decidedAt');
}

function validateBundleReceipt(value) {
  exact(value, [
    'schemaVersion', 'sessionId', 'projectRef', 'planDigest', 'authority',
    'files', 'createdAt', 'status',
  ], [
    'schemaVersion', 'sessionId', 'projectRef', 'planDigest', 'authority',
    'files', 'createdAt', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.sessionId, '$.sessionId');
  string(value.projectRef, '$.projectRef', { pattern: PROJECT_REF, max: 24 });
  digest(value.planDigest, '$.planDigest');
  validateAuthority(value.authority, '$.authority');
  exact(value.files, [
    'design-brief.json', 'design-session.json', 'candidate-plan.json',
  ], [
    'design-brief.json', 'design-session.json', 'candidate-plan.json',
  ], '$.files');
  for (const key of ['design-brief.json', 'design-session.json', 'candidate-plan.json']) {
    digest(value.files[key], `$.files.${key}`);
  }
  datetime(value.createdAt, '$.createdAt');
  if (value.status !== 'contract-ready') fail('bundle-status', '$.status');
}

const VALIDATORS = Object.freeze({
  'source-registry': validateSourceRegistry,
  'source-atlas': validateSourceAtlas,
  'storage-policy': validateStoragePolicy,
  'design-brief': validateDesignBrief,
  'design-session': validateDesignSession,
  'candidate-plan': validateCandidatePlan,
  'direction-card': validateDirectionCard,
  'critique-bundle': validateCritiqueBundle,
  'pairwise-preference': validatePairwisePreference,
  'design-decision-receipt': validateDecisionReceipt,
  'session-bundle-receipt': validateBundleReceipt,
});

export function validateDesignHubContract(kind, value) {
  if (!DESIGN_HUB_CONTRACT_KINDS.includes(kind)) fail('unknown-contract-kind', '$kind');
  assertDesignHubPublicSafe(value);
  VALIDATORS[kind](value);
  return {
    schemaVersion: 1,
    status: 'valid',
    kind,
    digest: designHubDigest(value),
  };
}
