#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  WebAcquisitionError,
  assertBrowserCookieConsent,
  assertHostedFetchConsent,
  checkWebClaim,
  classifyWebAddress,
  createPrivateWebCacheStore,
  createWebAcquisition,
  createWebAcquisitionCache,
  fetchWebSource,
  redactWebSecrets,
  resolvePublicWebTarget,
  retrieveWebContent,
  searchWeb,
  validateWebReceipt,
  webDigest,
} from './devrules-lib/web-acquisition/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = await fs.readFile(path.join(root, 'workflows', 'web-research-acquisition.md'), 'utf8');
assert.match(workflow, /^decision_owner: project$/m, 'external acquisition decisions must remain project-owned');
assert.match(workflow, /^side_effects: external$/m, 'web acquisition must declare the governed external side effect');
assert.match(workflow, /web\.search[\s\S]*web\.fetch[\s\S]*web\.check[\s\S]*web\.retrieve/);
assert.match(workflow, /label every summary as non-proof/i);
assert.match(workflow, /file-content-inspection/);
assert.match(workflow, /browser-execution-lane/);

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address()));
  });
}

function close(server) { return new Promise((resolve) => server.close(resolve)); }

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error instanceof WebAcquisitionError || error instanceof Error, true);
    assert.equal(error.code, code, error.stack);
    return true;
  });
}

const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-web-acquisition-')));
const cacheRoot = path.join(temp, 'private-cache');
const servers = [];

try {
  for (const [address, expected] of [
    ['127.0.0.1', false], ['10.0.0.1', false], ['169.254.169.254', false], ['192.168.1.3', false],
    ['198.51.100.9', false], ['::1', false], ['fc00::1', false], ['fe80::1', false], ['2606:4700:4700::1111', true],
  ]) assert.equal(classifyWebAddress(address).allowed, expected, address);
  assert.equal(classifyWebAddress('127.0.0.1', { allowRanges: ['127.0.0.1/32'] }).allowed, true);
  assert.throws(() => classifyWebAddress('127.0.0.1', { allowRanges: ['127.0.0.0/8'] }), /narrow/);
  await expectCode(resolvePublicWebTarget('http://localhost/value'), 'WEB_HOST_BLOCKED');
  await expectCode(resolvePublicWebTarget('http://public.invalid/value', {
    resolver: async () => [{ address: '169.254.169.254', family: 4 }],
  }), 'WEB_SSRF_BLOCKED');
  await expectCode(resolvePublicWebTarget('http://[::ffff:127.0.0.1]/value'), 'WEB_SSRF_BLOCKED');
  await expectCode(resolvePublicWebTarget('http://[::ffff:7f00:1]/value'), 'WEB_SSRF_BLOCKED');
  await expectCode(resolvePublicWebTarget('http://[::1]/value'), 'WEB_SSRF_BLOCKED');

  const server = http.createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { location: '/page' });
      response.end();
      return;
    }
    if (request.url === '/loop') {
      response.writeHead(302, { location: '/loop' });
      response.end();
      return;
    }
    if (request.url === '/large') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('x'.repeat(20_000));
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<html><style>hidden</style><body><h1>Example Domain</h1><p>Grounded passage evidence.</p></body></html>');
  });
  servers.push(server);
  const address = await listen(server);
  const explicitLocal = {
    allowRanges: ['127.0.0.1/32'],
    resolver: async () => [{ address: '127.0.0.1', family: 4 }],
  };
  const fetched = await fetchWebSource(`http://127.0.0.1:${address.port}/redirect`, explicitLocal);
  assert.equal(fetched.status, 'ok');
  assert.equal(fetched.redirectChain.length, 1);
  assert.match(fetched.body, /Example Domain/);
  assert.equal(fetched.receipt.dataEgress.class, 'public-direct');
  assert.equal(validateWebReceipt(fetched.receipt).length, 0);
  const large = await fetchWebSource(`http://127.0.0.1:${address.port}/large`, { ...explicitLocal, maxBytes: 2_048 });
  assert.equal(large.receipt.truncation.truncated, true);
  assert.equal(Buffer.byteLength(large.body), 2_048);
  await expectCode(fetchWebSource(`http://127.0.0.1:${address.port}/loop`, { ...explicitLocal, maxRedirects: 2 }), 'WEB_REDIRECT_LIMIT');

  let resolutions = 0;
  await expectCode(fetchWebSource('https://rebind.example/start', {
    resolver: async () => {
      resolutions += 1;
      return [{ address: resolutions === 1 ? '93.184.216.34' : '127.0.0.1', family: 4 }];
    },
    transport: async () => ({ status: 302, headers: { location: '/next' }, body: Buffer.alloc(0), truncated: false, observedBytes: 0 }),
  }), 'WEB_SSRF_BLOCKED');
  assert.equal(resolutions, 2, 'every redirect hop must resolve and revalidate');

  assert.throws(() => assertHostedFetchConsent('https://example.com', {}), /explicit target-bound opt-in/);
  assert.throws(() => assertHostedFetchConsent('https://example.com', {
    allowHostedProvider: true,
    hostedConsent: { targetHost: 'wrong.example', dataTypes: ['url'], cachePolicy: 'none' },
  }), /bind target host/);
  assert.deepEqual(assertHostedFetchConsent('https://example.com', {
    allowHostedProvider: true,
    hostedConsent: { targetHost: 'example.com', dataTypes: ['url'], cachePolicy: 'none' },
  }), { targetHost: 'example.com', dataTypes: ['url'], cachePolicy: 'none' });
  assert.throws(() => assertBrowserCookieConsent('https://example.com', {}), /governed browser lane/);

  const token = 'secret-value-that-must-never-appear';
  const first = {
    id: 'failing-search', version: 1, kind: 'test', targetHost: 'first.example', configured: true,
    async search() { throw new Error(`Authorization: Bearer ${token}`); },
  };
  const second = {
    id: 'working-search', version: 1, kind: 'test', targetHost: 'second.example', configured: true,
    async search() {
      return { results: [{ title: 'Example', url: 'https://example.com/', summary: 'Discovery snippet only.' }], providerObservation: { mode: 'fixture' } };
    },
  };
  const searched = await searchWeb('example query', { adapters: [first, second], count: 3 });
  assert.equal(searched.status, 'ok');
  assert.equal(searched.receipt.fallback.used, true);
  assert.deepEqual(searched.receipt.fallback.attemptedBackends, ['failing-search', 'working-search']);
  assert.equal(searched.results[0].sourceProof, false);
  assert.equal(JSON.stringify(searched).includes(token), false);
  assert.match(redactWebSecrets(`x-subscription-token=${token}`), /REDACTED/);
  const degraded = await searchWeb('no provider', { adapters: [] });
  assert.equal(degraded.status, 'degraded');
  assert.match(degraded.receipt.limitations.join(' '), /no-zero-config-guarantee/);

  const memory = createWebAcquisitionCache({ maxEntries: 3, maxBytes: 256_000, ttlMs: 60_000 });
  const searchRecord = await memory.put({ kind: 'search', results: searched.results }, { kind: 'search', sourceRef: searched.sourceRef });
  const outline = await retrieveWebContent(memory, searchRecord.responseId);
  assert.equal(outline.selection.kind, 'search-outline');
  const selected = await retrieveWebContent(memory, searchRecord.responseId, { sourceIndex: 0 });
  assert.equal(selected.selection.result.url, 'https://example.com/');
  assert.equal(selected.receipt.cacheDisposition.status, 'hit');
  await expectCode(memory.put({ kind: 'fetch', body: 'private' }, { authenticated: true, sourceRef: 'https://private.example' }), 'WEB_AUTH_CACHE_PRIVATE_STORE_REQUIRED');

  const privateStore = createPrivateWebCacheStore({ dataRoot: cacheRoot, maxEntries: 2, maxBytes: 256_000 });
  await expectCode(privateStore.put({ kind: 'fetch', body: 'private' }, {
    authenticated: true, sourceRef: 'https://private.example',
  }), 'WEB_AUTH_CACHE_OPT_IN_REQUIRED');
  const privateRecord = await privateStore.put({ kind: 'fetch', body: 'private' }, {
    authenticated: true, explicitAuthenticatedCache: true, sourceRef: 'https://private.example',
  });
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(cacheRoot)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(path.join(cacheRoot, `${privateRecord.responseId}.json`))).mode & 0o777, 0o600);
  }
  assert.equal((await privateStore.get(privateRecord.responseId)).payload.body, 'private');
  const symlinkRoot = path.join(temp, 'cache-link');
  await fs.symlink(cacheRoot, symlinkRoot, process.platform === 'win32' ? 'junction' : 'dir');
  const unsafeStore = createPrivateWebCacheStore({ dataRoot: symlinkRoot });
  await expectCode(unsafeStore.put({ value: 1 }, { sourceRef: 'test' }), 'WEB_CACHE_SYMLINK_BLOCKED');

  const fakeTransport = async () => ({
    status: 200, headers: { 'content-type': 'text/plain' },
    body: Buffer.from('Authenticated evidence'), truncated: false, observedBytes: 22,
  });
  const publicResolver = async () => [{ address: '93.184.216.34', family: 4 }];
  await expectCode(fetchWebSource('https://public.example/private', {
    resolver: publicResolver, transport: fakeTransport,
    authentication: { kind: 'bearer', token }, allowAuthenticated: true, cache: true,
  }), 'WEB_AUTH_CACHE_OPT_IN_REQUIRED');
  const authenticated = await fetchWebSource('https://public.example/private', {
    resolver: publicResolver, transport: fakeTransport,
    authentication: { kind: 'bearer', token }, allowAuthenticated: true,
  });
  assert.equal(authenticated.receipt.cacheDisposition.status, 'bypassed');
  assert.equal(authenticated.receipt.dataEgress.credentialMaterial, true);
  assert.equal(JSON.stringify(authenticated).includes(token), false);

  const checked = await checkWebClaim('Example Domain', [{
    sourceRef: fetched.sourceRef, body: fetched.body,
    contentHash: fetched.receipt.contentHash, receipt: fetched.receipt,
  }]);
  assert.equal(checked.judgment.status, 'supported');
  assert.ok(checked.evidence.length >= 1);
  assert.match(checked.evidence[0].passageId, /^passage-/);
  assert.equal(checked.evidence[0].passageHash, webDigest(checked.evidence[0].passage));
  assert.equal(checked.receipt.sourceProof, true);
  const insufficient = await checkWebClaim('A claim absent from the page', [{ sourceRef: fetched.sourceRef, body: fetched.body }]);
  assert.equal(insufficient.judgment.status, 'insufficient');
  assert.ok(insufficient.evidence.length >= 1, 'even insufficient judgments must cite inspected passages');
  await expectCode(checkWebClaim('No source', []), 'WEB_CHECK_SOURCE_BODY_REQUIRED');

  const service = createWebAcquisition({ searchAdapters: [second], fetchOptions: explicitLocal });
  const serviceSearch = await service.search('example');
  assert.match(serviceSearch.responseId, /^web-response-/);
  const serviceRetrieve = await service.retrieve(serviceSearch.responseId, { sourceIndex: 0 });
  assert.equal(serviceRetrieve.selection.result.sourceRef, 'https://example.com/');
  const serviceFetch = await service.fetch(`http://127.0.0.1:${address.port}/page`);
  assert.match(serviceFetch.responseId, /^web-response-/);
  const serviceFind = await service.retrieve(serviceFetch.responseId, { findText: 'Grounded passage', maxChars: 300 });
  assert.equal(serviceFind.selection.found, true);
  const serviceCheck = await service.check('Grounded passage evidence.', [`http://127.0.0.1:${address.port}/page`]);
  assert.equal(serviceCheck.judgment.status, 'supported');

  const localRoot = path.join(temp, 'repo');
  await fs.mkdir(localRoot);
  await fs.writeFile(path.join(localRoot, 'source.txt'), 'local evidence', 'utf8');
  const local = await fetchWebSource(path.join(localRoot, 'source.txt'), { allowedRoot: localRoot });
  assert.equal(local.receipt.dataEgress.class, 'local-only');
  const uppercaseFileUrl = pathToFileURL(path.join(localRoot, 'source.txt')).href.replace(/^file:/, 'FILE:');
  const uppercaseFile = await fetchWebSource(uppercaseFileUrl, { allowedRoot: localRoot });
  assert.equal(uppercaseFile.body, 'local evidence');
  await fs.writeFile(path.join(localRoot, '.env'), 'TOKEN=forbidden', 'utf8');
  await expectCode(fetchWebSource(path.join(localRoot, '.env'), { allowedRoot: localRoot }), 'WEB_FILE_SENSITIVE_BLOCKED');

  console.log('Web acquisition self-test: PASS');
} finally {
  await Promise.all(servers.map(close));
  await fs.rm(temp, { recursive: true, force: true });
}
