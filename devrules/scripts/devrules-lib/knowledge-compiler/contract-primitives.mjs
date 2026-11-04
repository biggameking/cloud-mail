import crypto from 'node:crypto';

export const SCOPES = Object.freeze([
  'corpus-bound',
  'multi-source-synthesis',
  'research-first',
  'update-fold-in',
  'generalized-procedure',
]);

export const FORMATION_OUTCOMES = Object.freeze([
  'ANALYZE_ONLY',
  'REFERENCE_PACKAGE',
  'UPDATE_EXISTING',
  'PRIVATE_SOURCE_BOUND_CANDIDATE',
  'GENERALIZED_OPERATIONAL_CANDIDATE',
  'HYBRID_CANDIDATE',
  'DEFER',
  'REJECT',
]);

export const REQUESTED_OUTCOMES = Object.freeze(['AUTO', ...FORMATION_OUTCOMES]);

export const SOURCE_TYPES = Object.freeze([
  'pdf',
  'epub',
  'docx',
  'rtf',
  'html',
  'markdown',
  'text',
  'article',
  'policy',
  'manual',
  'standard',
  'research-dossier',
  'existing-skill',
  'document-set',
  'other',
]);

export const RIGHTS_CLASSES = Object.freeze([
  'user-authored',
  'openly-licensed',
  'public-domain',
  'licensed-internal',
  'third-party-copyrighted',
  'internal-confidential',
  'personal-sensitive',
  'unknown',
]);

export const CONFIDENTIALITY_CLASSES = Object.freeze([
  'public',
  'internal',
  'confidential',
  'personal-sensitive',
]);

export const EGRESS_POLICIES = Object.freeze([
  'local-only',
  'explicit-provider-only',
  'blocked',
]);

export const SOURCE_STATUSES = Object.freeze([
  'ready',
  'incomplete',
  'blocked',
  'unreadable',
  'unknown',
]);

export const OVERLAP_RELATIONSHIPS = Object.freeze([
  'none',
  'exact',
  'partial',
  'conflicting',
  'unknown',
]);

export const STATE_OWNER_KINDS = Object.freeze([
  'none',
  'device-private',
  'project-local',
]);

export const CANDIDATE_CLASSES = Object.freeze([
  'none',
  'source-bound-reference',
  'operational-procedure',
  'hybrid',
  'creative-method',
]);

export const LIFECYCLE_STATES = Object.freeze([
  'staged',
  'candidate',
  'verified',
  'promoted',
  'active',
  'blocked',
  'deprecated',
  'revoked',
]);

const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const ID_PATTERN = /^[a-z0-9][a-z0-9._:-]{2,127}$/;
export const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

const PUBLIC_RIGHTS = new Set(['user-authored', 'openly-licensed', 'public-domain']);
const PRIVATE_RIGHTS = new Set([
  'licensed-internal',
  'third-party-copyrighted',
  'internal-confidential',
  'personal-sensitive',
  'unknown',
]);

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function add(errors, path, message) {
  errors.push(`${path}: ${message}`);
}

export function exactObject(value, path, required, allowed, errors) {
  if (!isObject(value)) {
    add(errors, path, 'must be an object');
    return false;
  }

  for (const key of required) {
    if (!Object.hasOwn(value, key)) add(errors, `${path}.${key}`, 'is required');
  }

  const allowedSet = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!allowedSet.has(key)) add(errors, `${path}.${key}`, 'is not allowed');
  }
  return true;
}

export function stringValue(value, path, errors, { min = 1, max = 2000, pattern = null } = {}) {
  if (typeof value !== 'string') {
    add(errors, path, 'must be a string');
    return false;
  }
  if (value.length < min) add(errors, path, `must contain at least ${min} characters`);
  if (value.length > max) add(errors, path, `must contain at most ${max} characters`);
  if (pattern && !pattern.test(value)) add(errors, path, 'has an invalid format');
  return true;
}

export function booleanValue(value, path, errors) {
  if (typeof value !== 'boolean') {
    add(errors, path, 'must be boolean');
    return false;
  }
  return true;
}

export function integerValue(value, path, errors, minimum = 0) {
  if (!Number.isInteger(value) || value < minimum) {
    add(errors, path, `must be an integer >= ${minimum}`);
    return false;
  }
  return true;
}

export function enumValue(value, path, allowed, errors) {
  if (!allowed.includes(value)) {
    add(errors, path, `must be one of: ${allowed.join(', ')}`);
    return false;
  }
  return true;
}

export function arrayValue(value, path, errors, { min = 0, unique = false } = {}) {
  if (!Array.isArray(value)) {
    add(errors, path, 'must be an array');
    return false;
  }
  if (value.length < min) add(errors, path, `must contain at least ${min} items`);
  if (unique) {
    const seen = new Set();
    for (const item of value) {
      const key = stableJson(item);
      if (seen.has(key)) add(errors, path, 'must not contain duplicate items');
      seen.add(key);
    }
  }
  return true;
}

export function stringArray(value, path, errors, { min = 0, unique = false, maxItem = 2000 } = {}) {
  if (!arrayValue(value, path, errors, { min, unique })) return false;
  value.forEach((item, index) => {
    stringValue(item, `${path}[${index}]`, errors, { max: maxItem });
  });
  return true;
}

export function digestValue(value, path, errors) {
  return stringValue(value, path, errors, {
    min: 71,
    max: 71,
    pattern: DIGEST_PATTERN,
  });
}

export function idValue(value, path, errors) {
  return stringValue(value, path, errors, {
    min: 3,
    max: 128,
    pattern: ID_PATTERN,
  });
}

export function assertValidation(result, label) {
  if (!result.ok) {
    throw new Error(`${label} failed:\n- ${result.errors.join('\n- ')}`);
  }
}

export function stableClone(value) {
  if (Array.isArray(value)) return value.map(stableClone);
  if (!isObject(value)) return value;
  const output = {};
  for (const key of Object.keys(value).sort()) output[key] = stableClone(value[key]);
  return output;
}

export function stableJson(value) {
  return JSON.stringify(stableClone(value));
}

export function digestObject(value) {
  return `sha256:${crypto.createHash('sha256').update(stableJson(value)).digest('hex')}`;
}

export function portableReferenceIssue(value) {
  if (typeof value !== 'string' || !value.trim()) return 'must be a non-empty string';
  const normalized = value.trim().replaceAll('\\', '/');
  if (normalized.includes('\0')) return 'must not contain a NUL character';
  if (normalized === '.' || normalized === '..') {
    return 'must not select an implicit current or parent directory';
  }
  if (normalized.startsWith('/') || normalized.startsWith('~/') || /^[A-Za-z]:\//.test(normalized)) {
    return 'must be portable and must not contain an absolute private path';
  }
  if (normalized.split('/').includes('..')) return 'must not contain parent traversal';
  return null;
}

export function portableReference(value, path, errors) {
  const issue = portableReferenceIssue(value);
  if (issue) add(errors, path, issue);
  return !issue;
}

export function forbiddenDestinationReason(value, field = 'destination') {
  if (typeof value !== 'string' || !value.trim()) return 'empty destination';
  const normalized = value.trim().normalize('NFKC').replaceAll('\\', '/').toLowerCase();
  const pathLike = normalized
    .replace(/^(?:\.\/)+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');

  if (field === 'publicationTarget') return 'P2 cannot target publication';
  if (
    /^[a-z][a-z0-9+.-]*:\/\//.test(normalized)
    || normalized.startsWith('file:')
    || /^[^/\s@]+@[^:\s]+:/.test(normalized)
  ) {
    return 'remote, URI, and live filesystem destinations require a later explicit owner';
  }
  if (
    normalized.startsWith('/')
    || normalized.startsWith('~/')
    || /^[a-z]:\//.test(normalized)
  ) {
    return 'absolute live filesystem destinations require a later explicit owner';
  }
  if (normalized.startsWith('public:')) {
    return 'public destinations require a separately authorized publication owner';
  }
  if (pathLike === 'core-skills' || pathLike.startsWith('core-skills/')) {
    return 'core-skills is a mirror, never a compiler destination';
  }
  if (/(^|\/)\.(claude|agents|codex|cursor)\/skills(\/|$)/.test(pathLike)) {
    return 'host Skill homes are projections, never compiler destinations';
  }
  if (pathLike === 'hooks/hooks.json' || pathLike === 'routing/recovery-index.json') {
    return 'generated compatibility artifacts are not compiler destinations';
  }
  if (/(^|\/)(skills-manifest\.json|manifest\.generated\.json)$/.test(pathLike)) {
    return 'generated or maintained Skill manifests are not compiler destinations';
  }
  if (
    pathLike === 'main'
    || pathLike === 'refs/heads/main'
    || pathLike.endsWith(':main')
    || pathLike.includes('default-branch')
  ) {
    return 'a maintained default branch is not a compiler destination';
  }
  if (
    pathLike === 'devrules'
    || pathLike === 'repo-root'
    || pathLike === 'source-repository'
  ) {
    return 'the DevRules source root is not compiler staging';
  }
  return null;
}

export function publicRightsClass(value) {
  return PUBLIC_RIGHTS.has(value);
}

export function privateRightsClass(value) {
  return PRIVATE_RIGHTS.has(value);
}
