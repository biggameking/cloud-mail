#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  acquisitionReadiness,
  normalizeArticleInternalizerSnapshot,
  normalizeCanonicalUrl,
  normalizeResearchAcquisition,
  toKnowledgeCompilerAcquisitionBundle,
  validateAcquisitionRecord,
} from './index.mjs';

const body = '# Bounded work\n\nVerify before changing. 🚦';
const bodyHex = crypto.createHash('sha256').update(body, 'utf8').digest('hex');
const policy = {
  sourceId: 'source:web:bounded-work',
  rightsClass: 'openly-licensed',
  confidentialityClass: 'public',
  egressPolicy: 'explicit-provider-only',
  contentLocator: 'private-artifact:acquisition/bounded-work',
  citation: 'A. Author, “Bounded Work,” Example Press, 2026.',
  evidenceRefs: ['receipt:article-internalizer/bounded-work'],
};
const snapshot = {
  status: 'ok',
  url: 'https://example.com/article?utm_source=test&id=42#section',
  title: 'Bounded Work',
  author: 'A. Author',
  account: 'Example Press',
  published_at: '2026-01-10T00:00:00Z',
  description: 'fixture',
  cover: '',
  body,
  body_chars: [...body].length,
  body_sha256: bodyHex,
  response_bytes: 1234,
  source_method: 'article-internalizer:fixture',
  retrieved_at: '2026-09-01T08:00:00Z',
  attempts: [{ method: 'fixture', status: 'ok' }],
};

const article = normalizeArticleInternalizerSnapshot(snapshot, policy);
assert.deepEqual(validateAcquisitionRecord(article), []);
assert.equal(article.canonicalUrl, 'https://example.com/article?id=42');
assert.equal(article.contentDigest, `sha256:${bodyHex}`);
assert.equal(article.contentBytes, Buffer.byteLength(body, 'utf8'));
assert.equal(article.authority.network, false);
assert.equal(JSON.stringify(article).includes(body), false);
assert.equal(JSON.stringify(article).includes('attempts'), false);

assert.equal(
  normalizeCanonicalUrl('https://example.com/a?b=2&a=1&utm_campaign=x#fragment'),
  'https://example.com/a?a=1&b=2',
);
assert.equal(
  normalizeCanonicalUrl('https://example.com/a?author=alice'),
  'https://example.com/a?author=alice',
);
assert.throws(() => normalizeCanonicalUrl('https://user:pass@example.com/a'), /embedded credentials/);
assert.throws(() => normalizeCanonicalUrl('https://example.com/a?token=secret'), /credential-like/);
assert.throws(() => normalizeCanonicalUrl('https://example.com/a?oauth_token=secret'), /credential-like/);
assert.throws(() => normalizeCanonicalUrl('http://127.0.0.1/admin'), /private infrastructure/);
assert.throws(() => normalizeCanonicalUrl('http://[::1]/admin'), /private infrastructure/);
assert.throws(() => normalizeCanonicalUrl('http://[::ffff:127.0.0.1]/admin'), /private infrastructure/);
assert.throws(() => normalizeCanonicalUrl('file:///tmp/a'), /http or https/);

assert.throws(() => normalizeArticleInternalizerSnapshot({ ...snapshot, body_sha256: '0'.repeat(64) }, policy), /does not match body/);
assert.throws(() => normalizeArticleInternalizerSnapshot({ ...snapshot, body_chars: 1 }, policy), /code-point count/);
assert.throws(() => normalizeArticleInternalizerSnapshot(snapshot, { ...policy, contentLocator: '/tmp/body.md' }), /portable|private-artifact/);
assert.throws(() => normalizeArticleInternalizerSnapshot(snapshot, {
  ...policy,
  citation: 'Private fixture at /Users/example/source.md',
}), /private absolute path/);
assert.throws(() => normalizeArticleInternalizerSnapshot(snapshot, {
  ...policy,
  evidenceRefs: ['receipt:github_pat_abcdefghijklmnop'],
}), /secret-like/);

const blocked = normalizeArticleInternalizerSnapshot({
  status: 'login_required',
  reason_code: 'wechat_login_required',
  reason: 'login required',
  url: 'https://mp.weixin.qq.com/s?__biz=public&mid=1',
  source_method: 'article-internalizer:fixture',
  retrieved_at: '2026-09-01T08:01:00Z',
  response_bytes: 100,
  attempts: [{ method: 'fixture', status: 'login_required' }],
}, {
  ...policy,
  sourceId: 'source:web:blocked-article',
  contentLocator: null,
  rightsClass: 'unknown',
  confidentialityClass: 'internal',
  egressPolicy: 'local-only',
  evidenceRefs: ['receipt:article-internalizer/blocked'],
});
assert.equal(blocked.status, 'blocked');
assert.equal(blocked.contentLocator, null);
assert.equal(blocked.contentBytes, 0);
assert.equal(blocked.contentDigestKind, 'status-envelope');

const research = normalizeResearchAcquisition({
  sourceOwner: 'browser-research',
  sourceId: 'source:web:research-note',
  status: 'ready',
  reasonCode: null,
  canonicalUrl: 'https://research.example.org/paper?utm_medium=x',
  title: 'Research Note',
  publisher: 'Example Research',
  authors: ['R. Author'],
  publishedAt: '2026-05-01T00:00:00Z',
  retrievedAt: '2026-09-01T08:02:00Z',
  contentDigest: `sha256:${'b'.repeat(64)}`,
  contentBytes: 321,
  mediaType: 'text/markdown; charset=utf-8',
  acquisitionMethod: 'verified-reader',
  sourceMethod: 'browser-research:verified-reader',
  rightsClass: 'third-party-copyrighted',
  confidentialityClass: 'public',
  egressPolicy: 'local-only',
  citation: 'R. Author, “Research Note,” 2026.',
  contentLocator: 'private-artifact:research/research-note',
  evidenceRefs: ['receipt:browser-research/research-note'],
});
assert.deepEqual(validateAcquisitionRecord(research), []);

const complete = toKnowledgeCompilerAcquisitionBundle([article]);
assert.equal(complete.extractionRecord.status, 'complete');
assert.deepEqual(complete.extractionRecord.processedSourceIds, [article.sourceId]);
assert.equal(complete.sourceSet.sources[0].rightsClass, 'openly-licensed');
assert.equal(complete.sourceSet.rawBytesEmbedded, false);
assert.equal(JSON.stringify(complete).includes(body), false);
assert.equal(complete.readiness.selectedFormationOutcome, null);
assert.equal(complete.readiness.formationAuthority, 'P2-planner-only');

const partial = toKnowledgeCompilerAcquisitionBundle([article, blocked]);
assert.equal(partial.extractionRecord.status, 'partial');
assert.deepEqual(partial.extractionRecord.processedSourceIds, [article.sourceId]);
assert.deepEqual(partial.extractionRecord.failedSources.map((entry) => entry.sourceId), [blocked.sourceId]);
assert.equal(partial.readiness.partialPlanningPossible, true);
assert.equal(partial.readiness.rightsReviewRequired, true);

const allBlocked = toKnowledgeCompilerAcquisitionBundle([blocked]);
assert.equal(allBlocked.extractionRecord.status, 'blocked');
assert.deepEqual(allBlocked.extractionRecord.units, []);
assert.equal(allBlocked.readiness.readyForP2Planning, false);

const rights = acquisitionReadiness([research]);
assert.equal(rights.rightsReviewRequired, true);
assert.deepEqual(rights.rightsReviewSources, [research.sourceId]);

assert.throws(() => toKnowledgeCompilerAcquisitionBundle([article, article]), /duplicate sourceId/);
const tampered = structuredClone(article);
tampered.title = 'Tampered';
assert.notDeepEqual(validateAcquisitionRecord(tampered), []);

const here = path.dirname(fileURLToPath(import.meta.url));
for (const name of ['contract.mjs', 'normalize.mjs', 'compatibility.mjs', 'index.mjs']) {
  const source = await fs.readFile(path.join(here, name), 'utf8');
  assert.equal(
    /from ['"]node:(?:child_process|http|https|tls|dgram|worker_threads)['"]/.test(source),
    false,
    `${name} must not fetch or execute`,
  );
}

process.stdout.write('knowledge-compiler P5 acquisition compatibility selftest: PASS\n');
