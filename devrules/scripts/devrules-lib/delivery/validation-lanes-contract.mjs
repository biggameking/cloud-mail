import crypto from 'node:crypto';
import { assertNoKnownSecrets } from '../retrospective-privacy.mjs';

export const DELIVERY_VALIDATION_LANES_CAPABILITY = 'delivery.validation-lanes@1';
export const VALIDATION_LANE_TYPES = Object.freeze([
  'cloud-observable', 'repository-local', 'private-project', 'device-runtime',
  'browser-runtime', 'gpu-runtime', 'signing-release', 'manual-review',
]);
export const VALIDATION_LANE_STATUSES = Object.freeze([
  'passed', 'failed', 'deferred', 'not-applicable',
]);
export const VALIDATION_PROTECTED_CLAIMS = Object.freeze([
  'cloud-development', 'local-acceptance', 'merge', 'release', 'runtime-claim',
  'project-authority-promotion', 'dependent-cloud-development', 'dependent-acceptance',
]);

const PATTERN = Object.freeze({
  id: /^[a-z0-9][a-z0-9._-]{1,119}$/,
  change: /^[a-z0-9][a-z0-9._-]{2,79}$/,
  validation: /^VAL-[A-Z0-9][A-Z0-9_-]{0,77}$/,
  commit: /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/,
  ref: /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,239}$/,
  url: /^https:\/\/[^\s]+$/,
  token: /^[a-z0-9][a-z0-9._@\/-]{0,159}$/,
});

export class DeliveryValidationLanesError extends Error {
  constructor(code, contractPath = '$') {
    super(`Delivery validation lanes failed (${code}) at ${contractPath}`);
    this.name = 'DeliveryValidationLanesError';
    this.code = code;
    this.contractPath = contractPath;
  }
}
export const validationLaneFail = (code, contractPath = '$') => {
  throw new DeliveryValidationLanesError(code, contractPath);
};
const object = (value, path) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    validationLaneFail('object-required', path);
  }
};
const exact = (value, allowed, required, path) => {
  object(value, path);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) validationLaneFail('unknown-field', `${path}.${key}`);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) validationLaneFail('missing-field', `${path}.${key}`);
  }
};
const text = (value, path, { min = 1, max = 4000, pattern = null, empty = false } = {}) => {
  if (typeof value !== 'string') validationLaneFail('string-required', path);
  if (!empty && value.trim().length < min) validationLaneFail('string-too-short', path);
  if (value.length > max) validationLaneFail('string-too-long', path);
  if (pattern && value && !pattern.test(value)) validationLaneFail('string-pattern', path);
};
const enumValue = (value, allowed, path) => {
  if (!allowed.includes(value)) validationLaneFail('enum-value', path);
};
const integer = (value, path) => {
  if (!Number.isSafeInteger(value) || value < 1) validationLaneFail('integer-required', path);
};
const list = (value, path, { min = 0, max = 256, pattern = null } = {}) => {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    validationLaneFail('array-size', path);
  }
  const seen = new Set();
  value.forEach((entry, index) => {
    text(entry, `${path}[${index}]`, { max: 2000, pattern });
    if (seen.has(entry)) validationLaneFail('array-duplicate', path);
    seen.add(entry);
  });
};

export function canonicalValidationLaneValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValidationLaneValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [
      key, canonicalValidationLaneValue(value[key]),
    ]));
  }
  return value;
}
export const validationLanesDigest = (value) => `sha256:${crypto.createHash('sha256')
  .update(JSON.stringify(canonicalValidationLaneValue(value))).digest('hex')}`;

export function validateValidationLaneBranch(value, path) {
  text(value, path, { max: 240, pattern: PATTERN.ref });
  if (value.includes('..') || value.includes('@{') || value.includes('//')
    || value.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))) {
    validationLaneFail('git-ref-invalid', path);
  }
}
function pullRequestRepository(value, contractPath) {
  let parsed;
  try { parsed = new URL(value.url); } catch { validationLaneFail('pull-request-url-invalid', contractPath); }
  const match = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/([1-9][0-9]*)$/);
  if (parsed.username || parsed.password || parsed.search || parsed.hash || !match
    || Number(match[3]) !== value.prNumber) validationLaneFail('pull-request-url-binding', contractPath);
  return `${parsed.origin}/${match[1]}/${match[2]}`;
}

function validateSource(value) {
  exact(value, ['baseRef', 'baseCommit', 'headRef', 'headCommit'], [
    'baseRef', 'baseCommit', 'headRef', 'headCommit',
  ], '$.source');
  validateValidationLaneBranch(value.baseRef, '$.source.baseRef');
  text(value.baseCommit, '$.source.baseCommit', { max: 64, pattern: PATTERN.commit });
  validateValidationLaneBranch(value.headRef, '$.source.headRef');
  text(value.headCommit, '$.source.headCommit', { max: 64, pattern: PATTERN.commit });
}
function validatePullRequest(value, path, { dependency = false } = {}) {
  const base = ['prNumber', 'url', 'branch', 'headCommit', 'provisionalOutputs'];
  const fields = dependency ? [...base, 'restackRequired', 'mergeBeforeChild'] : [...base, 'draft'];
  exact(value, fields, fields, path);
  integer(value.prNumber, `${path}.prNumber`);
  text(value.url, `${path}.url`, { max: 1000, pattern: PATTERN.url });
  validateValidationLaneBranch(value.branch, `${path}.branch`);
  text(value.headCommit, `${path}.headCommit`, { max: 64, pattern: PATTERN.commit });
  list(value.provisionalOutputs, `${path}.provisionalOutputs`, { max: 128, pattern: PATTERN.token });
  pullRequestRepository(value, path);
  if (dependency) {
    if (value.restackRequired !== true || value.mergeBeforeChild !== true) {
      validationLaneFail('parent-ordering-required', path);
    }
  } else if (value.draft !== true) {
    validationLaneFail('stacked-pull-request-must-remain-draft', `${path}.draft`);
  }
}
function validatePolicy(value) {
  const fields = [
    'deferredLocalDoesNotBlockCloud', 'failedCloudObservableBlocksCloud',
    'acceptanceRequiresProtectedClaimsPassed', 'mergeRequiresLocalAcceptance',
    'releaseRequiresMerge', 'dependentAcceptanceRequiresParentMerge',
  ];
  exact(value, fields, fields, '$.policy');
  for (const field of fields) {
    if (value[field] !== true) validationLaneFail('policy-must-remain-enabled', `$.policy.${field}`);
  }
}
function validateExecution(value, path) {
  exact(value, ['kind', 'command', 'steps'], ['kind', 'command', 'steps'], path);
  enumValue(value.kind, ['command', 'procedure'], `${path}.kind`);
  text(value.command, `${path}.command`, {
    min: value.kind === 'procedure' ? 0 : 1,
    empty: value.kind === 'procedure',
  });
  list(value.steps, `${path}.steps`, { min: value.kind === 'procedure' ? 1 : 0, max: 64 });
  if (value.kind === 'command' && value.steps.length) validationLaneFail('command-steps-forbidden', path);
  if (value.kind === 'procedure' && value.command) validationLaneFail('procedure-command-forbidden', path);
}
export const DEFERRED_REQUIRED_BEFORE = Object.freeze([
  'none', 'local-merge', 'stage-boundary', 'target-release', 'production-release',
]);

export function normalizeDeferredValidationGate(item, path = '$.validation.deferred') {
  if (typeof item.blocking !== 'boolean') validationLaneFail('deferred-blocking-required', path);
  const requiredBefore = item.requiredBefore === undefined ? (item.blocking ? 'local-merge' : 'none') : item.requiredBefore;
  enumValue(requiredBefore, DEFERRED_REQUIRED_BEFORE, `${path}.requiredBefore`);
  if (item.blocking !== (requiredBefore === 'local-merge')) validationLaneFail('deferred-blocking-gate-conflict', path);
  if (item.blockingDevelopment !== undefined && item.blockingDevelopment !== false) {
    validationLaneFail('deferred-cannot-block-development', path);
  }
  if (requiredBefore === 'target-release') text(item.target, `${path}.target`, { max: 120, pattern: PATTERN.token });
  else if (item.target !== undefined) validationLaneFail('target-only-for-target-release', path);
  return { requiredBefore, ...(item.target !== undefined ? { target: item.target } : {}) };
}

function validateLane(value, index) {
  const path = `$.lanes[${index}]`;
  const fields = [
    'id', 'lane', 'status', 'cloudImpact', 'requiredEnvironment', 'execution',
    'expectedEvidence', 'evidenceRefs', 'protects', 'reason', 'owner', 'dependencyTags',
  ];
  exact(value, [...fields, 'requiredBefore', 'target'], fields, path);
  if (value.requiredBefore !== undefined) {
    normalizeDeferredValidationGate({ ...value, blocking: value.requiredBefore === 'local-merge' }, path);
  } else if (value.target !== undefined) validationLaneFail('target-requires-gate', path);
  text(value.id, `${path}.id`, { max: 80, pattern: PATTERN.validation });
  enumValue(value.lane, VALIDATION_LANE_TYPES, `${path}.lane`);
  enumValue(value.status, VALIDATION_LANE_STATUSES, `${path}.status`);
  enumValue(value.cloudImpact, ['none', 'source-contract'], `${path}.cloudImpact`);
  list(value.requiredEnvironment, `${path}.requiredEnvironment`, { min: 1, max: 64, pattern: PATTERN.token });
  validateExecution(value.execution, `${path}.execution`);
  list(value.expectedEvidence, `${path}.expectedEvidence`, {
    min: value.status === 'not-applicable' ? 0 : 1, max: 64,
  });
  list(value.evidenceRefs, `${path}.evidenceRefs`, {
    min: ['passed', 'failed'].includes(value.status) ? 1 : 0, max: 128,
  });
  list(value.protects, `${path}.protects`, {
    min: value.status === 'not-applicable' || (value.status === 'deferred' && value.requiredBefore === 'none') ? 0 : 1,
    max: VALIDATION_PROTECTED_CLAIMS.length,
  });
  value.protects.forEach((claim) => enumValue(claim, VALIDATION_PROTECTED_CLAIMS, `${path}.protects`));
  text(value.reason, `${path}.reason`, { min: 8, max: 2000 });
  text(value.owner, `${path}.owner`, { max: 200 });
  list(value.dependencyTags, `${path}.dependencyTags`, { max: 64, pattern: PATTERN.token });

  const cloudClaim = value.protects.some((claim) => claim.includes('cloud-development'));
  if (value.lane !== 'cloud-observable' && cloudClaim && value.cloudImpact !== 'source-contract') {
    validationLaneFail('local-lane-cloud-block-requires-source-contract', `${path}.cloudImpact`);
  }
  if (!cloudClaim && value.cloudImpact === 'source-contract') {
    validationLaneFail('source-contract-impact-without-cloud-claim', `${path}.cloudImpact`);
  }
  if (value.status === 'not-applicable' && (value.protects.length || value.evidenceRefs.length)) {
    validationLaneFail('not-applicable-cannot-protect-or-cite', path);
  }
}

export function validateDeliveryValidationLanesBundle(value) {
  const fields = [
    'schemaVersion', 'capability', 'bundleId', 'changeId', 'phaseId',
    'source', 'pullRequest', 'parent', 'policy', 'lanes', 'status',
  ];
  const required = fields.filter((field) => field !== 'pullRequest');
  exact(value, fields, required, '$');
  if (value.schemaVersion !== 1) validationLaneFail('schema-version', '$.schemaVersion');
  if (value.capability !== DELIVERY_VALIDATION_LANES_CAPABILITY) {
    validationLaneFail('capability-mismatch', '$.capability');
  }
  text(value.bundleId, '$.bundleId', { max: 120, pattern: PATTERN.id });
  text(value.changeId, '$.changeId', { max: 80, pattern: PATTERN.change });
  text(value.phaseId, '$.phaseId', { max: 120, pattern: PATTERN.token });
  validateSource(value.source);
  if (value.pullRequest != null) {
    validatePullRequest(value.pullRequest, '$.pullRequest');
    if (value.pullRequest.branch !== value.source.headRef
      || value.pullRequest.headCommit !== value.source.headCommit) {
      validationLaneFail('pull-request-source-binding', '$.pullRequest');
    }
  }
  if (value.parent !== null) {
    validatePullRequest(value.parent, '$.parent', { dependency: true });
    if (value.parent.branch !== value.source.baseRef || value.parent.headCommit !== value.source.baseCommit
      || value.parent.branch === value.source.headRef) validationLaneFail('parent-source-binding', '$.parent');
    if (value.pullRequest && (value.parent.prNumber === value.pullRequest.prNumber
      || pullRequestRepository(value.parent, '$.parent') !== pullRequestRepository(value.pullRequest, '$.pullRequest'))) {
      validationLaneFail('parent-repository-binding', '$.parent');
    }
  }
  validatePolicy(value.policy);
  const ids = new Set();
  if (!Array.isArray(value.lanes) || !value.lanes.length || value.lanes.length > 1024) validationLaneFail('lanes-required', '$.lanes');
  value.lanes.forEach((entry, index) => {
    validateLane(entry, index);
    if (ids.has(entry.id)) validationLaneFail('lane-id-duplicate', `$.lanes[${index}].id`);
    ids.add(entry.id);
  });
  if (value.status !== 'current') validationLaneFail('bundle-status', '$.status');
  const safety = assertNoKnownSecrets(JSON.stringify(value));
  if (safety.length) validationLaneFail(`public-safety:${safety[0]}`, '$');
  return {
    schemaVersion: 1,
    capability: DELIVERY_VALIDATION_LANES_CAPABILITY,
    status: 'valid',
    digest: validationLanesDigest(value),
    laneCount: value.lanes.length,
  };
}
