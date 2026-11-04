import crypto from 'node:crypto';

import {
  ACQUISITION_RECORD_TYPE,
  ACQUISITION_SCHEMA_VERSION,
  normalizeCanonicalUrl,
  sealAcquisitionRecord,
} from './contract.mjs';

const ARTICLE_FIELDS = new Set([
  'status',
  'reason_code',
  'reason',
  'url',
  'title',
  'author',
  'account',
  'published_at',
  'description',
  'cover',
  'body',
  'body_chars',
  'body_sha256',
  'response_bytes',
  'source_method',
  'retrieved_at',
  'attempts',
]);
const POLICY_FIELDS = new Set([
  'sourceId',
  'rightsClass',
  'confidentialityClass',
  'egressPolicy',
  'contentLocator',
  'citation',
  'evidenceRefs',
]);
const RESEARCH_FIELDS = new Set([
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
]);

function exact(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${label}.${key} is not allowed`);
  }
}

function hexSha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function statusForArticle(status) {
  if (status === 'ok') return 'ready';
  if (['login_required', 'verification_required', 'unavailable'].includes(status)) return 'blocked';
  if (status === 'inaccessible') return 'incomplete';
  if (status === 'error') return 'unknown';
  return 'unknown';
}

function defaultArticleTitle(snapshot, status) {
  if (typeof snapshot.title === 'string' && snapshot.title.trim()) return snapshot.title;
  return status === 'blocked' ? 'Blocked article acquisition' : 'Incomplete article acquisition';
}

function articleAuthors(snapshot) {
  const values = [snapshot.author, snapshot.account]
    .filter((value) => typeof value === 'string' && value.trim());
  return [...new Set(values)];
}

export function normalizeArticleInternalizerSnapshot(snapshot, policy) {
  exact(snapshot, ARTICLE_FIELDS, 'snapshot');
  exact(policy, POLICY_FIELDS, 'policy');
  const status = statusForArticle(snapshot.status);
  const canonicalUrl = normalizeCanonicalUrl(snapshot.url);
  const sourceId = policy.sourceId || `source:web:${hexSha256(canonicalUrl).slice(0, 24)}`;
  const retrievedAt = snapshot.retrieved_at;
  const sourceMethod = snapshot.source_method || 'article-internalizer:unknown';
  const title = defaultArticleTitle(snapshot, status);
  const authors = articleAuthors(snapshot);
  const citation = policy.citation || [
    authors.join(', '),
    `“${title}”`,
    snapshot.account || null,
    canonicalUrl,
  ].filter(Boolean).join(', ');

  if (status === 'ready') {
    if (typeof snapshot.body !== 'string' || !snapshot.body.trim()) {
      throw new Error('ready article snapshot requires body');
    }
    const actualChars = [...snapshot.body].length;
    if (snapshot.body_chars !== actualChars) {
      throw new Error('snapshot.body_chars does not match the Unicode code-point count');
    }
    const actualHex = hexSha256(snapshot.body);
    if (snapshot.body_sha256 !== actualHex) {
      throw new Error('snapshot.body_sha256 does not match body');
    }
    if (!policy.contentLocator) {
      throw new Error('ready article snapshot requires an existing private contentLocator');
    }
    return sealAcquisitionRecord({
      schemaVersion: ACQUISITION_SCHEMA_VERSION,
      recordType: ACQUISITION_RECORD_TYPE,
      kind: 'article-snapshot',
      sourceOwner: 'article-internalizer',
      sourceId,
      status,
      reasonCode: null,
      canonicalUrl,
      title,
      publisher: snapshot.account || null,
      authors,
      publishedAt: snapshot.published_at || null,
      retrievedAt,
      contentDigest: `sha256:${actualHex}`,
      contentDigestKind: 'content',
      contentBytes: Buffer.byteLength(snapshot.body, 'utf8'),
      mediaType: 'text/markdown; charset=utf-8',
      acquisitionMethod: 'verified-reader',
      sourceMethod,
      rightsClass: policy.rightsClass,
      confidentialityClass: policy.confidentialityClass,
      egressPolicy: policy.egressPolicy,
      citation,
      contentLocator: policy.contentLocator,
      evidenceRefs: [...policy.evidenceRefs],
    });
  }

  const reasonCode = snapshot.reason_code || `article-${snapshot.status || 'unknown'}`;
  const statusEnvelope = {
    sourceOwner: 'article-internalizer',
    sourceId,
    status,
    reasonCode,
    canonicalUrl,
    retrievedAt,
    sourceMethod,
  };
  return sealAcquisitionRecord({
    schemaVersion: ACQUISITION_SCHEMA_VERSION,
    recordType: ACQUISITION_RECORD_TYPE,
    kind: 'article-snapshot',
    sourceOwner: 'article-internalizer',
    sourceId,
    status,
    reasonCode,
    canonicalUrl,
    title,
    publisher: snapshot.account || null,
    authors,
    publishedAt: snapshot.published_at || null,
    retrievedAt,
    contentDigest: `sha256:${hexSha256(JSON.stringify(statusEnvelope))}`,
    contentDigestKind: 'status-envelope',
    contentBytes: 0,
    mediaType: 'text/markdown; charset=utf-8',
    acquisitionMethod: 'verified-reader',
    sourceMethod,
    rightsClass: policy.rightsClass,
    confidentialityClass: policy.confidentialityClass,
    egressPolicy: policy.egressPolicy,
    citation,
    contentLocator: null,
    evidenceRefs: [...policy.evidenceRefs],
  });
}

export function normalizeResearchAcquisition(input) {
  exact(input, RESEARCH_FIELDS, 'researchAcquisition');
  const status = input.status;
  const ready = status === 'ready';
  const canonicalUrl = normalizeCanonicalUrl(input.canonicalUrl);
  const reasonCode = ready ? null : input.reasonCode;
  const contentDigest = ready
    ? input.contentDigest
    : `sha256:${hexSha256(JSON.stringify({
      sourceOwner: input.sourceOwner,
      sourceId: input.sourceId,
      status,
      reasonCode,
      canonicalUrl,
      retrievedAt: input.retrievedAt,
    }))}`;
  return sealAcquisitionRecord({
    schemaVersion: ACQUISITION_SCHEMA_VERSION,
    recordType: ACQUISITION_RECORD_TYPE,
    kind: 'research-source',
    sourceOwner: input.sourceOwner,
    sourceId: input.sourceId,
    status,
    reasonCode,
    canonicalUrl,
    title: input.title,
    publisher: input.publisher ?? null,
    authors: [...(input.authors || [])],
    publishedAt: input.publishedAt ?? null,
    retrievedAt: input.retrievedAt,
    contentDigest,
    contentDigestKind: ready ? 'content' : 'status-envelope',
    contentBytes: ready ? input.contentBytes : 0,
    mediaType: input.mediaType,
    acquisitionMethod: input.acquisitionMethod,
    sourceMethod: input.sourceMethod,
    rightsClass: input.rightsClass,
    confidentialityClass: input.confidentialityClass,
    egressPolicy: input.egressPolicy,
    citation: input.citation,
    contentLocator: ready ? input.contentLocator : null,
    evidenceRefs: [...input.evidenceRefs],
  });
}
