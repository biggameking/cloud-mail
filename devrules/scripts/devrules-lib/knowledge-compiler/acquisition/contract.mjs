import net from 'node:net';

import {
  digestObject,
  portableReferenceIssue,
  stableClone,
} from '../contract.mjs';

export const ACQUISITION_SCHEMA_VERSION = 1;
export const ACQUISITION_RECORD_TYPE = 'devrules-knowledge-acquisition-record';
export const ACQUISITION_KINDS = Object.freeze(new Set([
  'article-snapshot',
  'research-source',
]));
export const ACQUISITION_STATUSES = Object.freeze(new Set([
  'ready',
  'incomplete',
  'blocked',
  'unreadable',
  'unknown',
]));
export const RIGHTS_CLASSES = Object.freeze(new Set([
  'user-authored',
  'openly-licensed',
  'public-domain',
  'licensed-internal',
  'third-party-copyrighted',
  'internal-confidential',
  'personal-sensitive',
  'unknown',
]));
export const CONFIDENTIALITY_CLASSES = Object.freeze(new Set([
  'public',
  'internal',
  'confidential',
  'personal-sensitive',
]));
export const EGRESS_POLICIES = Object.freeze(new Set([
  'local-only',
  'explicit-provider-only',
  'blocked',
]));
export const P2_ACQUISITION_METHODS = Object.freeze(new Set([
  'supplied-local',
  'verified-reader',
  'other-explicit',
]));

export const ACQUISITION_AUTHORITY = Object.freeze({
  fetch: false,
  network: false,
  browser: false,
  readCookie: false,
  readCredential: false,
  executeSourceContent: false,
  installDependency: false,
  persistRawContent: false,
  generateKnowledgeIr: false,
  renderCandidate: false,
  updateExistingSkill: false,
  mutateCatalog: false,
  promote: false,
  project: false,
  publish: false,
  globalMutation: false,
  productionWrite: false,
});

const RECORD_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'kind',
  'sourceOwner',
  'sourceId',
  'status',
  'reasonCode',
  'canonicalUrl',
  'title',
  'publisher',
  'authors',
  'publishedAt',
  'retrievedAt',
  'contentDigest',
  'contentDigestKind',
  'contentBytes',
  'mediaType',
  'acquisitionMethod',
  'sourceMethod',
  'rightsClass',
  'confidentialityClass',
  'egressPolicy',
  'citation',
  'contentLocator',
  'evidenceRefs',
  'authority',
  'recordDigest',
]);
const SECRET = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{16,}\b|\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b|\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i;
const PRIVATE_PATH = /(^|[\s("'`=:\[])(?:\/(?:Users|home|mnt|private|var|tmp|Volumes)\/|[A-Za-z]:\\)/m;
const SENSITIVE_QUERY = /^(?:(?:(?:oauth|access|refresh|id)[_-])?(?:token|key)|access[_-]?key|api[_-]?key|auth(?:entication|orization)?|signature|secret|password|session|credential|jwt|bearer)(?:[_-].*)?$/i;
const TRACKING_QUERY = /^(?:utm_.+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|ref|source|spm|from|scene|isappinstalled)$/i;
const EVIDENCE_REF = /^(?:artifact|receipt|repo|review|source|test|sha256):[A-Za-z0-9._:/#@-]+$/;
const ID = /^source:[a-z0-9][a-z0-9._:-]{1,150}$/;
const OWNER = /^[a-z0-9][a-z0-9._:-]{2,127}$/;
const MEDIA_TYPE = /^[a-z0-9.+-]+\/[a-z0-9.+-]+(?:; charset=utf-8)?$/i;
const DIGEST = /^sha256:[a-f0-9]{64}$/;

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exact(value, allowed, label, issues) {
  if (!object(value)) {
    issues.push(`${label} must be an object`);
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) issues.push(`${label}.${key} is not allowed`);
  }
  return true;
}

function line(value, label, issues, { nullable = false, max = 700 } = {}) {
  if (nullable && value === null) return;
  if (
    typeof value !== 'string'
    || !value.trim()
    || value.length > max
    || /[\r\n\0]/.test(value)
    || SECRET.test(value)
  ) issues.push(`${label} must be a bounded non-secret line`);
}

function instant(value, label, issues, nullable = false) {
  if (nullable && value === null) return;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    issues.push(`${label} must be ISO-compatible`);
  }
}

function mappedIpv4(host) {
  const match = host.match(/^::ffff:(.+)$/i);
  if (!match) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(match[1])) return match[1];
  const words = match[1].split(':');
  if (words.length !== 2 || words.some((word) => !/^[a-f0-9]{1,4}$/i.test(word))) return null;
  const high = Number.parseInt(words[0], 16);
  const low = Number.parseInt(words[1], 16);
  return [high >>> 8, high & 255, low >>> 8, low & 255].join('.');
}

function privateIpv4(host) {
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some((part) => part < 0 || part > 255)) return true;
  const [a, b] = octets;
  return (
    a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19))
    || a >= 224
  );
}

function privateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    host === 'localhost'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')
  ) return true;
  const mapped = mappedIpv4(host);
  if (mapped) return privateIpv4(mapped);
  const version = net.isIP(host);
  if (version === 4) return privateIpv4(host);
  if (version === 6) {
    return (
      host === '::'
      || host === '::1'
      || host.startsWith('fc')
      || host.startsWith('fd')
      || /^fe[89ab]/.test(host)
      || host.startsWith('ff')
    );
  }
  return false;
}

export function normalizeCanonicalUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('canonicalUrl must be an absolute URL');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('canonicalUrl must use http or https');
  }
  if (url.username || url.password) {
    throw new Error('canonicalUrl may not contain embedded credentials');
  }
  if (privateHost(url.hostname)) {
    throw new Error('canonicalUrl may not address local or private infrastructure');
  }
  const retained = [];
  for (const [key, valuePart] of url.searchParams.entries()) {
    if (SENSITIVE_QUERY.test(key)) {
      throw new Error('canonicalUrl contains a credential-like query parameter');
    }
    if (TRACKING_QUERY.test(key)) continue;
    if (
      key.length > 80
      || valuePart.length > 500
      || SECRET.test(key)
      || SECRET.test(valuePart)
    ) throw new Error('canonicalUrl contains unsafe query data');
    retained.push([key, valuePart]);
  }
  retained.sort(([leftKey, leftValue], [rightKey, rightValue]) => (
    leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue)
  ));
  url.search = '';
  for (const [key, valuePart] of retained) url.searchParams.append(key, valuePart);
  url.hash = '';
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) {
    url.port = '';
  }
  return url.toString();
}

export function acquisitionRecordDigest(record) {
  const copy = stableClone(record);
  delete copy.recordDigest;
  return digestObject(copy);
}

export function validateAcquisitionRecord(record) {
  const issues = [];
  if (!exact(record, RECORD_FIELDS, 'acquisitionRecord', issues)) return issues;
  if (record.schemaVersion !== ACQUISITION_SCHEMA_VERSION) {
    issues.push('acquisitionRecord.schemaVersion is unsupported');
  }
  if (record.recordType !== ACQUISITION_RECORD_TYPE) {
    issues.push('acquisitionRecord.recordType is unsupported');
  }
  if (!ACQUISITION_KINDS.has(record.kind)) issues.push('acquisitionRecord.kind is unsupported');
  if (!OWNER.test(String(record.sourceOwner || ''))) issues.push('acquisitionRecord.sourceOwner is invalid');
  if (!ID.test(String(record.sourceId || ''))) issues.push('acquisitionRecord.sourceId is invalid');
  if (!ACQUISITION_STATUSES.has(record.status)) issues.push('acquisitionRecord.status is unsupported');
  line(record.reasonCode, 'acquisitionRecord.reasonCode', issues, { nullable: true, max: 160 });
  try {
    if (normalizeCanonicalUrl(record.canonicalUrl) !== record.canonicalUrl) {
      issues.push('acquisitionRecord.canonicalUrl is not normalized');
    }
  } catch (error) {
    issues.push(error.message);
  }
  line(record.title, 'acquisitionRecord.title', issues, { max: 300 });
  line(record.publisher, 'acquisitionRecord.publisher', issues, { nullable: true, max: 200 });
  if (!Array.isArray(record.authors) || record.authors.length > 32) {
    issues.push('acquisitionRecord.authors must be a bounded array');
  } else {
    record.authors.forEach((author, index) => line(
      author,
      `acquisitionRecord.authors[${index}]`,
      issues,
      { max: 160 },
    ));
    if (new Set(record.authors).size !== record.authors.length) {
      issues.push('acquisitionRecord.authors must not contain duplicates');
    }
  }
  instant(record.publishedAt, 'acquisitionRecord.publishedAt', issues, true);
  instant(record.retrievedAt, 'acquisitionRecord.retrievedAt', issues);
  if (!DIGEST.test(String(record.contentDigest || ''))) {
    issues.push('acquisitionRecord.contentDigest is invalid');
  }
  if (!['content', 'status-envelope'].includes(record.contentDigestKind)) {
    issues.push('acquisitionRecord.contentDigestKind is invalid');
  }
  if (!Number.isSafeInteger(record.contentBytes) || record.contentBytes < 0 || record.contentBytes > 128 * 1024 * 1024) {
    issues.push('acquisitionRecord.contentBytes is invalid');
  }
  if (!MEDIA_TYPE.test(String(record.mediaType || ''))) {
    issues.push('acquisitionRecord.mediaType is invalid');
  }
  if (!P2_ACQUISITION_METHODS.has(record.acquisitionMethod)) {
    issues.push('acquisitionRecord.acquisitionMethod is unsupported');
  }
  line(record.sourceMethod, 'acquisitionRecord.sourceMethod', issues, { max: 200 });
  if (!RIGHTS_CLASSES.has(record.rightsClass)) issues.push('acquisitionRecord.rightsClass is unsupported');
  if (!CONFIDENTIALITY_CLASSES.has(record.confidentialityClass)) {
    issues.push('acquisitionRecord.confidentialityClass is unsupported');
  }
  if (!EGRESS_POLICIES.has(record.egressPolicy)) {
    issues.push('acquisitionRecord.egressPolicy is unsupported');
  }
  line(record.citation, 'acquisitionRecord.citation', issues, { max: 700 });
  if (record.contentLocator !== null) {
    const locatorIssue = portableReferenceIssue(record.contentLocator);
    if (locatorIssue) issues.push(`acquisitionRecord.contentLocator ${locatorIssue}`);
    if (!String(record.contentLocator).startsWith('private-artifact:')) {
      issues.push('acquisitionRecord.contentLocator must use a private-artifact reference');
    }
  }
  if (
    !Array.isArray(record.evidenceRefs)
    || record.evidenceRefs.length < 1
    || record.evidenceRefs.length > 32
    || new Set(record.evidenceRefs).size !== record.evidenceRefs.length
    || record.evidenceRefs.some((entry) => typeof entry !== 'string' || !EVIDENCE_REF.test(entry))
  ) issues.push('acquisitionRecord.evidenceRefs is invalid');
  if (!exact(record.authority, new Set(Object.keys(ACQUISITION_AUTHORITY)), 'acquisitionRecord.authority', issues)) {
    return [...new Set(issues)];
  }
  for (const key of Object.keys(ACQUISITION_AUTHORITY)) {
    if (record.authority?.[key] !== false) {
      issues.push(`acquisitionRecord.authority.${key} must be false`);
    }
  }
  if (record.status === 'ready') {
    if (record.contentDigestKind !== 'content') issues.push('ready content requires contentDigestKind=content');
    if (record.contentBytes < 1) issues.push('ready content requires positive contentBytes');
    if (!record.contentLocator) issues.push('ready content requires contentLocator');
    if (record.reasonCode !== null) issues.push('ready content requires reasonCode=null');
  } else {
    if (record.contentDigestKind !== 'status-envelope') {
      issues.push('non-ready content requires contentDigestKind=status-envelope');
    }
    if (record.contentBytes !== 0) issues.push('non-ready content requires contentBytes=0');
    if (record.contentLocator !== null) issues.push('non-ready content cannot expose contentLocator');
    if (!record.reasonCode) issues.push('non-ready content requires reasonCode');
  }
  const serialized = JSON.stringify(record);
  if (SECRET.test(serialized)) issues.push('acquisitionRecord contains secret-like data');
  if (PRIVATE_PATH.test(serialized)) issues.push('acquisitionRecord contains a private absolute path');
  for (const forbidden of ['"body"', '"rawContent"', '"htmlContent"', '"cookie"', '"credential"']) {
    if (serialized.includes(forbidden)) issues.push(`acquisitionRecord may not contain ${forbidden}`);
  }
  if (record.recordDigest !== acquisitionRecordDigest(record)) {
    issues.push('acquisitionRecord.recordDigest is stale or invalid');
  }
  return [...new Set(issues)];
}

export function sealAcquisitionRecord(value) {
  const record = {
    ...stableClone(value),
    authority: { ...ACQUISITION_AUTHORITY },
  };
  record.recordDigest = acquisitionRecordDigest(record);
  const issues = validateAcquisitionRecord(record);
  if (issues.length) throw new Error(`invalid acquisition record:\n- ${issues.join('\n- ')}`);
  return Object.freeze(stableClone(record));
}
