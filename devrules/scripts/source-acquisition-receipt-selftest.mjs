#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertSourceInterpretationAllowed,
  buildVerifiedSourceAcquisitionReceipt,
  validateVerifiedSourceAcquisitionReceipt,
} from './devrules-lib/source-acquisition-receipt.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const alwaysReadme = fs.readFileSync(path.join(root, 'always-readme.md'), 'utf8');
const workflow = fs.readFileSync(path.join(root, 'workflows/external-source-acquisition.md'), 'utf8');

assert.match(alwaysReadme, /Gated sources require exact\s+acquired content:\s+`workflows\/external-source-acquisition\.md`/);
for (const marker of [
  'platform-specific acquisition',
  'twitter article',
  'interpretation_allowed',
  'Substitute-source proof',
  '`capability_unavailable`',
  'Never convert `403`',
]) {
  assert.ok(workflow.includes(marker), `Workflow is missing ${marker}`);
}

const now = '2026-09-03T08:00:00.000Z';
const directInput = {
  requestedUrl: 'https://x.com/example_author/status/2073752063591473000?s=20',
  canonicalUrl: 'https://x.com/example_author/status/2073752063591473000',
  identity: {
    platform: 'x',
    objectType: 'status',
    objectId: '2073752063591473000',
    author: '@example_author',
    title: null,
    publishedAt: '2026-07-05T00:00:00.000Z',
  },
  attempts: [
    {
      method: 'web.fetch',
      status: 'http_error',
      observedAt: '2026-09-03T07:55:00.000Z',
      httpStatus: 403,
      reasonCode: 'platform_forbidden',
    },
    {
      method: 'agent-reach.twitter-cli',
      status: 'ok',
      observedAt: '2026-09-03T07:56:00.000Z',
      httpStatus: null,
      reasonCode: null,
    },
  ],
  access: {
    status: 'ok',
    reader: 'agent-reach.twitter-cli',
    readerVersion: '0.8.5',
    accessClass: 'authenticated_session',
    retrievedAt: '2026-09-03T07:56:00.000Z',
  },
  content: {
    bodySha256: `sha256:${'a'.repeat(64)}`,
    bodyChars: 10000,
    complete: true,
    firstAnchor: 'Reference article first paragraph',
    lastAnchor: 'Reference article final paragraph',
    structureAnchors: ['recipe.json', 'matches.json'],
  },
  substitution: {
    kind: 'none',
    sourceUrl: null,
    capturedAt: null,
    freshness: 'current',
    objectIdMatched: true,
    authorMatched: true,
    titleMatched: true,
    anchorMatchCount: 0,
  },
  limitations: [],
  recordedAt: now,
};

const direct = buildVerifiedSourceAcquisitionReceipt(directInput);
assert.equal(direct.disposition, 'interpretation_allowed');
assert.equal(direct.canonicalUrl, 'https://x.com/example_author/status/2073752063591473000');
assert.equal(assertSourceInterpretationAllowed(direct), direct);
assert.equal(validateVerifiedSourceAcquisitionReceipt(direct), direct);

// Public access is not weaker identity evidence when the approved reader
// observes the exact object and its complete body. Generic shells stay denied.
const publicInput = structuredClone(directInput);
publicInput.access.reader = 'browser.in-app';
publicInput.access.accessClass = 'public';
publicInput.attempts.at(-1).method = 'browser.in-app';
assert.equal(assertSourceInterpretationAllowed(buildVerifiedSourceAcquisitionReceipt(publicInput)).disposition, 'interpretation_allowed');
for (const status of ['partial', 'login_required', 'verification_required', 'inaccessible']) {
  const unavailable = structuredClone(publicInput);
  unavailable.access.status = status;
  unavailable.attempts.at(-1).status = status === 'partial' ? 'inaccessible' : status;
  assert.equal(buildVerifiedSourceAcquisitionReceipt(unavailable).disposition, 'blocked', status);
}
assert.throws(() => buildVerifiedSourceAcquisitionReceipt({ ...publicInput,
  identity: { ...publicInput.identity, objectId: '2073752063591473001' },
}), /identity/i);

const forbidden = buildVerifiedSourceAcquisitionReceipt({
  ...directInput,
  attempts: [{
    method: 'web.fetch',
    status: 'http_error',
    observedAt: '2026-09-03T07:55:00.000Z',
    httpStatus: 403,
    reasonCode: 'platform_forbidden',
  }],
  access: {
    status: 'inaccessible',
    reader: 'web.fetch',
    readerVersion: null,
    accessClass: 'public',
    retrievedAt: '2026-09-03T07:55:00.000Z',
  },
  content: {
    bodySha256: null,
    bodyChars: 0,
    complete: false,
    firstAnchor: null,
    lastAnchor: null,
    structureAnchors: [],
  },
});
assert.equal(forbidden.disposition, 'blocked');
assert.throws(
  () => assertSourceInterpretationAllowed(forbidden),
  (error) => error?.code === 'source-interpretation-blocked',
);

const publicShell = buildVerifiedSourceAcquisitionReceipt({
  ...directInput,
  attempts: [{
    method: 'web.fetch',
    status: 'ok',
    observedAt: '2026-09-03T07:55:00.000Z',
    httpStatus: 200,
    reasonCode: null,
  }],
  access: {
    status: 'ok',
    reader: 'web.fetch',
    readerVersion: null,
    accessClass: 'public',
    retrievedAt: '2026-09-03T07:55:00.000Z',
  },
});
assert.equal(publicShell.disposition, 'blocked');

const historical = buildVerifiedSourceAcquisitionReceipt({
  ...directInput,
  attempts: [
    directInput.attempts[0],
    {
      method: 'repository.capture',
      status: 'ok',
      observedAt: '2026-09-03T07:57:00.000Z',
      httpStatus: null,
      reasonCode: null,
    },
  ],
  access: {
    status: 'ok',
    reader: 'repository.capture',
    readerVersion: 'git:c36f0d361de7fc79d9e7cc255f86e4d9ecfb5818',
    accessClass: 'verified_archive',
    retrievedAt: '2026-09-03T07:57:00.000Z',
  },
  substitution: {
    kind: 'repository_capture',
    sourceUrl: 'https://github.com/example/reference-capture/blob/0123456789012345678901234567890123456789/SOURCE.md',
    capturedAt: '2026-07-06T00:00:00.000Z',
    freshness: 'historical',
    objectIdMatched: true,
    authorMatched: true,
    titleMatched: true,
    anchorMatchCount: 2,
  },
  limitations: ['Historical 2026-07-06 capture; current X revision was not re-read.'],
});
assert.equal(historical.disposition, 'interpretation_allowed');
assert.equal(assertSourceInterpretationAllowed(historical), historical);

const historicalArticleInput = {
  ...historical,
  requestedUrl: 'https://x.com/example_author/article/2073752063591473000',
  canonicalUrl: 'https://x.com/example_author/article/2073752063591473000',
  identity: {
    ...historical.identity,
    objectType: 'article',
    title: 'Exact article title',
  },
  substitution: {
    ...historical.substitution,
    titleMatched: true,
  },
};
const historicalArticle = buildVerifiedSourceAcquisitionReceipt({
  requestedUrl: historicalArticleInput.requestedUrl,
  canonicalUrl: historicalArticleInput.canonicalUrl,
  identity: historicalArticleInput.identity,
  attempts: historicalArticleInput.attempts,
  access: historicalArticleInput.access,
  content: historicalArticleInput.content,
  substitution: historicalArticleInput.substitution,
  limitations: historicalArticleInput.limitations,
  recordedAt: historicalArticleInput.recordedAt,
});
assert.equal(historicalArticle.disposition, 'interpretation_allowed');
assert.equal(
  buildVerifiedSourceAcquisitionReceipt({
    requestedUrl: historicalArticleInput.requestedUrl,
    canonicalUrl: historicalArticleInput.canonicalUrl,
    identity: historicalArticleInput.identity,
    attempts: historicalArticleInput.attempts,
    access: historicalArticleInput.access,
    content: historicalArticleInput.content,
    substitution: { ...historicalArticleInput.substitution, titleMatched: null },
    limitations: historicalArticleInput.limitations,
    recordedAt: historicalArticleInput.recordedAt,
  }).disposition,
  'blocked',
);

assert.throws(
  () => buildVerifiedSourceAcquisitionReceipt({
    ...directInput,
    identity: { ...directInput.identity, objectId: '2073752063591473999' },
  }),
  (error) => error?.code === 'source-acquisition-identity-mismatch',
);
assert.throws(
  () => buildVerifiedSourceAcquisitionReceipt({
    ...directInput,
    identity: { ...directInput.identity, author: '@another_user' },
  }),
  (error) => error?.code === 'source-acquisition-identity-mismatch',
);
assert.throws(
  () => buildVerifiedSourceAcquisitionReceipt({
    ...historical,
    requestedUrl: undefined,
  }),
  (error) => error?.code === 'source-acquisition-invalid',
);
assert.throws(
  () => buildVerifiedSourceAcquisitionReceipt({
    ...directInput,
    requestedUrl: 'https://user:secret@x.com/example_author/status/2073752063591473000',
  }),
  (error) => error?.code === 'source-acquisition-url-invalid',
);

const tampered = { ...direct, disposition: 'blocked' };
assert.throws(
  () => validateVerifiedSourceAcquisitionReceipt(tampered),
  (error) => error?.code === 'source-acquisition-tampered',
);

const web = buildVerifiedSourceAcquisitionReceipt({
  requestedUrl: 'https://example.com/articles/source-integrity?utm_source=test',
  canonicalUrl: 'https://example.com/articles/source-integrity?utm_source=test',
  identity: {
    platform: 'web',
    objectType: 'article',
    objectId: null,
    author: 'Example Author',
    title: 'Source Integrity',
    publishedAt: null,
  },
  attempts: [{
    method: 'web.article-reader',
    status: 'ok',
    observedAt: '2026-09-03T07:58:00.000Z',
    httpStatus: 200,
    reasonCode: null,
  }],
  access: {
    status: 'ok',
    reader: 'web.article-reader',
    readerVersion: '1',
    accessClass: 'public',
    retrievedAt: '2026-09-03T07:58:00.000Z',
  },
  content: {
    bodySha256: `sha256:${'b'.repeat(64)}`,
    bodyChars: 1000,
    complete: true,
    firstAnchor: 'First paragraph',
    lastAnchor: 'Last paragraph',
    structureAnchors: [],
  },
  substitution: {
    kind: 'none',
    sourceUrl: null,
    capturedAt: null,
    freshness: 'current',
    objectIdMatched: true,
    authorMatched: true,
    titleMatched: true,
    anchorMatchCount: 0,
  },
  limitations: [],
  recordedAt: now,
});
assert.equal(web.disposition, 'interpretation_allowed');
assert.throws(
  () => buildVerifiedSourceAcquisitionReceipt({
    ...Object.fromEntries([
      'requestedUrl', 'canonicalUrl', 'identity', 'attempts', 'access',
      'content', 'substitution', 'limitations', 'recordedAt',
    ].map((key) => [key, web[key]])),
    canonicalUrl: 'https://unrelated.example/articles/source-integrity',
  }),
  (error) => error?.code === 'source-acquisition-canonical-url-mismatch',
  'a generic web classification must not admit a different host as the requested source',
);

process.stdout.write(`${JSON.stringify({
  status: 'pass',
  coverage: ['public-and-authenticated-original', 'partial-and-shell-denial', 'identity-and-substitution-integrity'],
  directX: direct.receiptId,
  historicalX: historical.receiptId,
  blocked403: forbidden.receiptId,
  externalWrites: 0,
}, null, 2)}\n`);
