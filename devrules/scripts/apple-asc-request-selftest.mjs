#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  appleAscRequestCommandFailed,
  normalizeAscRequest,
  runAppleAscRequestCommand,
} from './devrules-lib/apple-asc-request-command.mjs';

const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const signingKey = privateKey.export({ type: 'pkcs8', format: 'pem' });
const resolvedProfile = {
  account: { accountRef: 'apple:example', provider: 'apple', identity: { teamId: 'TEAM123', issuerId: 'issuer-1' } },
  profile: {
    profileId: 'apple:example:asc-api',
    method: 'rest-api',
    capabilities: ['app-store-connect-api'],
    expectedIdentity: { teamId: 'TEAM123', issuerId: 'issuer-1', keyId: 'KEY123' },
  },
  credentialRef: {},
};
const backend = { async read() { return signingKey; } };

function fakeFetch(respond) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    assert.equal(init.redirect, 'error', 'all requests reject redirects');
    calls.push({ url: String(url), init });
    const { status = 200, body = {} } = respond(String(url), init);
    return { status, ok: status >= 200 && status < 300, async text() { return JSON.stringify(body); } };
  };
  return { calls, fetchImpl };
}

// Path and method guards.
assert.throws(() => normalizeAscRequest({ method: 'GET', requestPath: 'https://example.com/v1/apps' }), /fixed Apple API origin/);
assert.throws(() => normalizeAscRequest({ method: 'GET', requestPath: '/apps' }), /fixed Apple API origin/);
assert.throws(() => normalizeAscRequest({ method: 'PUT', requestPath: '/v1/apps' }), /unsupported/);
assert.equal(normalizeAscRequest({ method: 'patch', requestPath: '/v1/apps/1' }).mutating, true);

// Mutations are planned unless --apply is present, and no request is sent.
{
  const { calls, fetchImpl } = fakeFetch(() => ({}));
  const result = await runAppleAscRequestCommand(
    { method: 'PATCH', path: '/v1/apps/1' },
    { resolvedProfile, backend, fetchImpl },
  );
  assert.equal(result.status, 'planned');
  assert.equal(calls.length, 0);
  assert.equal(appleAscRequestCommandFailed(result), false);
}

// A clean provider response is released; the bearer travels only in the header.
{
  const { calls, fetchImpl } = fakeFetch(() => ({ body: { data: { type: 'apps', id: '1', attributes: { name: 'Example' } } } }));
  const result = await runAppleAscRequestCommand(
    { method: 'GET', path: '/v1/apps/1?fields[apps]=name' },
    { resolvedProfile, backend, fetchImpl },
  );
  assert.equal(result.status, 'ok');
  assert.equal(result.response.data.attributes.name, 'Example');
  assert.equal(calls.length, 1);
  const bearer = calls[0].init.headers.Authorization.slice('Bearer '.length);
  assert.match(bearer, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(JSON.stringify(result).includes(bearer), false);
}

// A response that echoes the bearer is quarantined, not released.
{
  const { fetchImpl } = fakeFetch((url, init) => ({ body: { echoed: init.headers.Authorization.slice(7) } }));
  const result = await runAppleAscRequestCommand(
    { method: 'GET', path: '/v1/apps/1' },
    { resolvedProfile, backend, fetchImpl },
  );
  assert.equal(result.status, 'response-quarantined');
  assert.equal(result.response, undefined);
  assert.equal(appleAscRequestCommandFailed(result), true);
}

// Pagination follows links.next on the Apple origin and merges data.
{
  const { calls, fetchImpl } = fakeFetch((url) => (url.includes('cursor=2')
    ? { body: { data: [{ id: 'b' }] } }
    : { body: { data: [{ id: 'a' }], links: { next: 'https://api.appstoreconnect.apple.com/v1/apps?cursor=2' } } }));
  const result = await runAppleAscRequestCommand(
    { method: 'GET-ALL', path: '/v1/apps' },
    { resolvedProfile, backend, fetchImpl },
  );
  assert.deepEqual(result.response.data.map((entry) => entry.id), ['a', 'b']);
  assert.equal(calls.length, 2);
}

// Provider errors are failures that still carry the provider payload.
{
  const { fetchImpl } = fakeFetch(() => ({ status: 409, body: { errors: [{ status: '409', detail: 'exists' }] } }));
  const result = await runAppleAscRequestCommand(
    { method: 'POST', path: '/v1/things', apply: true },
    { resolvedProfile, backend, fetchImpl },
  );
  assert.equal(result.status, 'provider-error');
  assert.equal(result.httpStatus, 409);
  assert.equal(appleAscRequestCommandFailed(result), true);
}

// Asset upload: reserve, PUT to Apple upload operations, commit; no signed URL is returned.
{
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const pathModule = await import('node:path');
  const dir = await fs.mkdtemp(pathModule.join(os.tmpdir(), 'asc-upload-'));
  const asset = pathModule.join(dir, 'shot.png');
  await fs.writeFile(asset, Buffer.from('0123456789'));
  const signed = 'https://store-001.blobstore.apple.com/upload?X-Amz-Signature=abc';
  const { calls, fetchImpl } = fakeFetch((url, init) => {
    if (url === signed) return { status: 200 };
    if (init.method === 'POST') {
      return { status: 201, body: { data: { type: 'appScreenshots', id: 'shot-1', attributes: { uploadOperations: [
        { method: 'PUT', url: signed, offset: 0, length: 10, requestHeaders: [{ name: 'Content-Type', value: 'image/png' }] },
      ] } } } };
    }
    return { body: { data: { type: 'appScreenshots', id: 'shot-1', attributes: { assetDeliveryState: { state: 'UPLOAD_COMPLETE' } } } } };
  });
  const result = await runAppleAscRequestCommand(
    { method: 'POST', path: '/v1/appScreenshots', apply: true, 'upload-file': asset,
      body: undefined },
    { resolvedProfile, backend, fetchImpl, bodyOverride: null },
  ).catch((error) => error);
  assert.match(String(result.message || ''), /requires --method POST and a reservation --body/);
  const bodyFile = pathModule.join(dir, 'body.json');
  await fs.writeFile(bodyFile, JSON.stringify({ data: { type: 'appScreenshots', relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: 'set-1' } } } } }));
  const uploaded = await runAppleAscRequestCommand(
    { method: 'POST', path: '/v1/appScreenshots', apply: true, 'upload-file': asset, body: bodyFile },
    { resolvedProfile, backend, fetchImpl },
  );
  assert.equal(uploaded.status, 'ok');
  assert.equal(uploaded.resourceId, 'shot-1');
  assert.equal(uploaded.assetDeliveryState, 'UPLOAD_COMPLETE');
  assert.equal(JSON.stringify(uploaded).includes('X-Amz-Signature'), false);
  assert.deepEqual(calls.map((call) => call.init.method), ['POST', 'PUT', 'PATCH']);
  assert.equal(JSON.parse(calls[0].init.body).data.attributes.fileSize, 10);
  assert.equal(JSON.parse(calls[2].init.body).data.attributes.sourceFileChecksum, '781e5e245d69b566979b86e28d23f2c7');
  for (const leak of ['bearer', 'key']) {
    const hostile = fakeFetch((url, init) => ({ status: 400, body: { errors: [{ detail: leak === 'bearer' ? init.headers.Authorization.slice(7) : signingKey }] } }));
    const quarantined = await runAppleAscRequestCommand(
      { method: 'POST', path: '/v1/appScreenshots', apply: true, 'upload-file': asset, body: bodyFile },
      { resolvedProfile, backend, fetchImpl: hostile.fetchImpl },
    );
    assert.equal(quarantined.status, 'response-quarantined');
    assert.equal(quarantined.errors, undefined);
  }
  await fs.rm(dir, { recursive: true, force: true });
}

await assert.rejects(runAppleAscRequestCommand({ path: '/v1/apps' }, {
  resolvedProfile, backend, fetchImpl: async () => { throw new Error('upstream private diagnostic'); },
}), /transport failed; diagnostic withheld/);

console.log('apple asc request selftest passed');
