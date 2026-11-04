import {
  SAFE_ID,
  VIEWPORT,
  EVIDENCE_KINDS,
  fail,
  exact,
  string,
  numberValue,
  enumValue,
  array,
  stringArray,
  safeId,
  digest,
  datetime,
} from './critique-contract-primitives.mjs';
import { assertDesignHubRelativePath } from './contract.mjs';

function validateContextLock(value, contractPath) {
  exact(value, [
    'contentLockDigest', 'surfaceIds', 'fixtureIds', 'states', 'viewports',
    'locale', 'appearance',
  ], [
    'contentLockDigest', 'surfaceIds', 'fixtureIds', 'states', 'viewports',
    'locale', 'appearance',
  ], contractPath);
  digest(value.contentLockDigest, `${contractPath}.contentLockDigest`);
  stringArray(value.surfaceIds, `${contractPath}.surfaceIds`, {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  stringArray(value.fixtureIds, `${contractPath}.fixtureIds`, {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  stringArray(value.states, `${contractPath}.states`, {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  stringArray(value.viewports, `${contractPath}.viewports`, {
    min: 1, unique: true, pattern: VIEWPORT,
  });
  string(value.locale, `${contractPath}.locale`, {
    min: 2, max: 32, pattern: /^[a-z]{2,3}(?:-[A-Z]{2})?$/,
  });
  enumValue(value.appearance, ['light', 'dark', 'system'], `${contractPath}.appearance`);
}

function validateEvidenceRecord(value, contractPath) {
  exact(value, [
    'id', 'candidateId', 'kind', 'state', 'viewport', 'locale', 'appearance',
    'path', 'digest', 'observedAt', 'freshness', 'limitations',
  ], [
    'id', 'candidateId', 'kind', 'state', 'viewport', 'locale', 'appearance',
    'path', 'digest', 'observedAt', 'freshness', 'limitations',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  safeId(value.candidateId, `${contractPath}.candidateId`);
  enumValue(value.kind, EVIDENCE_KINDS, `${contractPath}.kind`);
  safeId(value.state, `${contractPath}.state`);
  string(value.viewport, `${contractPath}.viewport`, { pattern: VIEWPORT, max: 11 });
  string(value.locale, `${contractPath}.locale`, {
    min: 2, max: 32, pattern: /^[a-z]{2,3}(?:-[A-Z]{2})?$/,
  });
  enumValue(value.appearance, ['light', 'dark', 'system'], `${contractPath}.appearance`);
  assertDesignHubRelativePath(value.path, `${contractPath}.path`);
  digest(value.digest, `${contractPath}.digest`);
  datetime(value.observedAt, `${contractPath}.observedAt`);
  enumValue(value.freshness, ['current', 'stale'], `${contractPath}.freshness`);
  stringArray(value.limitations, `${contractPath}.limitations`, {
    unique: true, itemMax: 800,
  });
}

function validateEvidenceVerificationRecord(value, contractPath) {
  exact(value, [
    'id', 'candidateId', 'kind', 'path', 'digest', 'bytes', 'format',
  ], [
    'id', 'candidateId', 'kind', 'path', 'digest', 'bytes', 'format',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  safeId(value.candidateId, `${contractPath}.candidateId`);
  enumValue(value.kind, EVIDENCE_KINDS, `${contractPath}.kind`);
  assertDesignHubRelativePath(value.path, `${contractPath}.path`);
  digest(value.digest, `${contractPath}.digest`);
  numberValue(value.bytes, `${contractPath}.bytes`, {
    min: 1, max: 33554432, integer: true,
  });
  enumValue(value.format, ['png-verified', 'json-verified'], `${contractPath}.format`);
  if (value.kind === 'screenshot' && value.format !== 'png-verified') {
    fail('screenshot-verification-format', `${contractPath}.format`);
  }
  if (value.kind !== 'screenshot' && value.format !== 'json-verified') {
    fail('json-verification-format', `${contractPath}.format`);
  }
}

export function validateCandidateEvidenceBundle(value) {
  exact(value, [
    'schemaVersion', 'evidenceBundleId', 'candidateSetId', 'candidateSetDigest',
    'contextLock', 'capturedAt', 'asOf', 'maxAgeHours', 'records', 'status',
  ], [
    'schemaVersion', 'evidenceBundleId', 'candidateSetId', 'candidateSetDigest',
    'contextLock', 'capturedAt', 'asOf', 'maxAgeHours', 'records', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.evidenceBundleId, '$.evidenceBundleId');
  safeId(value.candidateSetId, '$.candidateSetId');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  validateContextLock(value.contextLock, '$.contextLock');
  datetime(value.capturedAt, '$.capturedAt');
  datetime(value.asOf, '$.asOf');
  numberValue(value.maxAgeHours, '$.maxAgeHours', {
    min: 1, max: 720, integer: true,
  });
  const ids = new Set();
  array(value.records, '$.records', { min: 1, max: 4096 }).forEach((entry, index) => {
    validateEvidenceRecord(entry, `$.records[${index}]`);
    if (ids.has(entry.id)) fail('evidence-id-duplicate', `$.records[${index}].id`);
    ids.add(entry.id);
  });
  enumValue(value.status, ['complete', 'partial'], '$.status');
}

export function validateCandidateEvidenceVerification(value) {
  exact(value, [
    'schemaVersion', 'evidenceBundleDigest', 'evidenceRootDigest',
    'rootPolicy', 'records', 'status',
  ], [
    'schemaVersion', 'evidenceBundleDigest', 'evidenceRootDigest',
    'rootPolicy', 'records', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  digest(value.evidenceBundleDigest, '$.evidenceBundleDigest');
  digest(value.evidenceRootDigest, '$.evidenceRootDigest');
  if (value.rootPolicy !== '<device-private>/design-hub/evidence') {
    fail('evidence-root-policy', '$.rootPolicy');
  }
  const ids = new Set();
  array(value.records, '$.records', { min: 1, max: 4096 }).forEach((entry, index) => {
    validateEvidenceVerificationRecord(entry, `$.records[${index}]`);
    if (ids.has(entry.id)) fail('evidence-verification-id-duplicate', `$.records[${index}].id`);
    ids.add(entry.id);
  });
  if (value.status !== 'verified') fail('evidence-verification-status', '$.status');
}
