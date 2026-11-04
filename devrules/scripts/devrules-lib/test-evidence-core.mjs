import crypto from 'node:crypto';
import path from 'node:path';

export const TEST_EVIDENCE_SCHEMA_VERSION = 1;
export const TEST_EVIDENCE_MANIFEST_RELATIVE_PATH = '.devrules/test-evidence.json';
export const CORE_EVIDENCE_FIELDS = Object.freeze(['claim', 'targetFailure', 'oracle', 'observationBoundary']);
export const ALLOWED_TEST_RISKS = new Set(['low', 'medium', 'high', 'critical']);

export class TestEvidenceManifestError extends Error {
  constructor(message, code = 'invalid-test-evidence-manifest') {
    super(message);
    this.name = 'TestEvidenceManifestError';
    this.code = code;
  }
}

export function normalizeRelative(value) {
  return String(value || '')
    .replaceAll('\\', '/')
    .replace(/^\.\//u, '')
    .replace(/\/{2,}/gu, '/')
    .replace(/\/$/u, '');
}

export function normalizeProjectRelativePath(value) {
  const raw = String(value || '').replaceAll('\\', '/');
  const normalized = normalizeRelative(raw);
  if (!normalized
    || path.posix.isAbsolute(raw)
    || /^[A-Za-z]:\//u.test(raw)
    || normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')
    || path.posix.normalize(normalized) !== normalized) {
    return null;
  }
  return normalized;
}

export function hashValue(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function meaningful(value) {
  if (typeof value === 'string') return value.trim().length >= 4;
  if (Array.isArray(value)) return value.length > 0 && value.every((entry) => meaningful(entry));
  if (value && typeof value === 'object') return Object.keys(value).length > 0;
  return false;
}
