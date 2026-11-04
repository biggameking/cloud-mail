#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { createWebAcquisition } from './devrules-lib/web-acquisition/index.mjs';
import { stageWebCapabilityExtension, webCapabilityHarness } from './pi-web-capability-test-harness.mjs';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address()));
  });
}

function close(server) { return new Promise((resolve) => server.close(resolve)); }

async function execute(harness, name, params) {
  return harness.tools.get(name).execute(`call-${name}`, params, harness.signal, () => {}, harness.ctx);
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-web-extension-')));
const server = http.createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end('<h1>Adapter Evidence</h1><p>The governed Pi web adapter works.</p>');
});

try {
  await stageWebCapabilityExtension(root);
  const module = await import(`${pathToFileURL(path.join(root, 'pi-web-capability-extension.ts')).href}?v=${Date.now()}`);
  const address = await listen(server);
  const searchAdapter = {
    id: 'extension-fixture-search', version: 1, kind: 'test', targetHost: 'search.fixture', configured: true,
    async search() {
      return {
        results: [{ title: 'Adapter Evidence', url: `http://127.0.0.1:${address.port}/evidence`, summary: 'Discovery only' }],
        providerObservation: { mode: 'hermetic-fixture' },
      };
    },
  };
  const service = createWebAcquisition({
    searchAdapters: [searchAdapter],
    fetchOptions: {
      allowRanges: ['127.0.0.1/32'],
      resolver: async () => [{ address: '127.0.0.1', family: 4 }],
    },
  });
  const harness = webCapabilityHarness();
  const registered = module.default(harness.pi, { service });
  assert.deepEqual([...harness.tools.keys()].sort(), [
    'devrules_fetch_content',
    'devrules_get_search_content',
    'devrules_source_check',
    'devrules_web_search',
  ]);
  assert.equal(registered.compatibilityAliases, false);
  for (const legacy of ['web_search', 'fetch_content', 'source_check', 'get_search_content']) {
    assert.equal(harness.tools.has(legacy), false, `${legacy} must remain unowned during shadow migration`);
  }

  const search = await execute(harness, 'devrules_web_search', { query: 'adapter evidence', numResults: 3 });
  assert.equal(search.isError, undefined);
  assert.equal(search.details.status, 'ok');
  assert.equal(search.details.results[0].sourceProof, false);
  assert.match(search.details.responseId, /^web-response-/);
  assert.equal(search.details.receipt.dataEgress.class, 'provider-query');

  const fetch = await execute(harness, 'devrules_fetch_content', { url: `http://127.0.0.1:${address.port}/evidence` });
  assert.equal(fetch.isError, undefined);
  assert.match(fetch.details.body, /governed Pi web adapter works/);
  assert.equal(fetch.details.receipt.sourceProof, true);
  assert.match(fetch.details.responseId, /^web-response-/);

  const check = await execute(harness, 'devrules_source_check', {
    claim: 'The governed Pi web adapter works.', sources: [`http://127.0.0.1:${address.port}/evidence`],
  });
  assert.equal(check.isError, undefined);
  assert.equal(check.details.judgment.status, 'supported');
  assert.ok(check.details.evidence[0].passageId);
  assert.ok(Number.isSafeInteger(check.details.evidence[0].startOffset));

  const retrieve = await execute(harness, 'devrules_get_search_content', {
    responseId: fetch.details.responseId, findText: 'Pi web adapter', maxChars: 400,
  });
  assert.equal(retrieve.isError, undefined);
  assert.equal(retrieve.details.selection.found, true);
  assert.equal(retrieve.details.receipt.cacheDisposition.status, 'hit');

  const blocked = webCapabilityHarness();
  module.default(blocked.pi, { service: createWebAcquisition({ searchAdapters: [] }) });
  const ssrf = await execute(blocked, 'devrules_fetch_content', { url: 'http://127.0.0.1/private' });
  assert.equal(ssrf.isError, true);
  assert.equal(ssrf.details.error.code, 'WEB_SSRF_BLOCKED');
  const noProvider = await execute(blocked, 'devrules_web_search', { query: 'truthful degraded state' });
  assert.equal(noProvider.isError, true);
  assert.equal(noProvider.details.status, 'degraded');
  assert.match(noProvider.details.receipt.limitations.join(' '), /no-zero-config-guarantee/);

  assert.throws(() => module.default(webCapabilityHarness().pi, {
    service,
    compatibilityAliases: true,
    ownershipReadback: 'unknown',
  }), /exact unclaimed ownership readback/);
  const cutover = webCapabilityHarness();
  module.default(cutover.pi, { service, compatibilityAliases: true, ownershipReadback: 'unclaimed' });
  assert.equal(cutover.tools.size, 8);
  assert.ok(cutover.tools.has('web_search'));

  console.log('Pi web capability extension self-test: PASS');
} finally {
  await close(server);
  await fs.rm(root, { recursive: true, force: true });
}
