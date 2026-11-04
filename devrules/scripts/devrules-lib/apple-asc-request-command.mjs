import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { createCredentialBackend, resolveCredentialProfile } from './developer-service-credentials.mjs';
import { validateCredentialReference } from './developer-service-credential-reference.mjs';
import { inspectSafeguardOutput } from '../../hooks/safeguard-core.mjs';

// Bounded App Store Connect adapter. The generic `services credential exec`
// lane discards all child output, so it can never return the provider readback
// that apple-developer-api-automation.md requires. This adapter keeps the key
// and bearer token inside this process, sends one request to the fixed Apple
// origin, and releases the provider response only after it passes the
// Safeguard output inspector and an exact check that neither the key nor the
// token appears in it.

const API_ORIGIN = 'https://api.appstoreconnect.apple.com';
const PATH_PATTERN = /^\/v[1-9]\/[A-Za-z0-9]/;
const MUTATING_METHODS = new Set(['POST', 'PATCH', 'DELETE']);
const METHODS = new Set(['GET', 'GET-ALL', ...MUTATING_METHODS]);
const MAX_PAGES = 200;

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function signBearer({ issuerId, keyId, signingKey, now = Date.now() }) {
  const issuedAt = Math.floor(now / 1000) - 20;
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${encode({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${encode({
    iss: issuerId, iat: issuedAt, exp: issuedAt + 1_200, aud: 'appstoreconnect-v1',
  })}`;
  const signature = crypto.sign('sha256', Buffer.from(input), {
    key: signingKey, dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `${input}.${signature}`;
}

export function normalizeAscRequest({ method, requestPath }) {
  const upper = String(method || 'GET').toUpperCase();
  if (!METHODS.has(upper)) throw new Error(`unsupported App Store Connect method: ${method}`);
  const value = String(requestPath || '');
  const url = new URL(value, API_ORIGIN);
  if (url.origin !== API_ORIGIN || url.username || url.password || url.hash || !PATH_PATTERN.test(url.pathname)) {
    throw new Error('App Store Connect path must be a /v<N>/ resource on the fixed Apple API origin');
  }
  return { method: upper, url: url.href, mutating: MUTATING_METHODS.has(upper) };
}

function resolveIdentity(resolved) {
  const expected = resolved.profile.expectedIdentity || {};
  const issuerId = String(expected.issuerId || resolved.account.identity?.issuerId || '');
  const keyId = String(expected.keyId || '');
  if (!issuerId || !keyId) throw new Error('Apple API profile is missing issuer ID or key ID');
  if (resolved.account.provider !== 'apple') throw new Error(`${resolved.account.accountRef} is not an Apple account`);
  if (resolved.profile.method !== 'rest-api' || !resolved.profile.capabilities?.includes('app-store-connect-api')) {
    throw new Error(`${resolved.profile.profileId} is not an App Store Connect REST API profile`);
  }
  return { issuerId, keyId, teamId: String(expected.teamId || resolved.account.identity?.teamId || '') };
}

async function performRequest({ fetchImpl, bearer, method, url, body }) {
  const response = await fetchImpl(url, {
    method,
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${bearer}`,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await response.text();
  let payload = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { unparsedBodyBytes: Buffer.byteLength(text) }; }
  return { status: response.status, ok: response.ok, payload };
}

async function collect({ fetchImpl, bearer, url }) {
  const data = [];
  const included = [];
  let next = url;
  let pages = 0;
  while (next) {
    if (++pages > MAX_PAGES) throw new Error(`App Store Connect pagination exceeded ${MAX_PAGES} pages`);
    next = normalizeAscRequest({ method: 'GET', requestPath: next }).url;
    const page = await performRequest({ fetchImpl, bearer, method: 'GET', url: next });
    if (!page.ok) return page;
    const pageData = page.payload.data;
    data.push(...(Array.isArray(pageData) ? pageData : pageData ? [pageData] : []));
    included.push(...(page.payload.included || []));
    next = page.payload.links?.next || '';
  }
  return { status: 200, ok: true, payload: { data, included, meta: { pages } } };
}

function isAppleUploadUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && !url.port && (url.hostname === 'apple.com' || url.hostname.endsWith('.apple.com'));
  } catch {
    return false;
  }
}

// Asset upload (screenshots, previews, review screenshots): reserve, PUT the
// bytes to Apple's pre-signed upload operations, then commit with the MD5.
// The reservation carries signed upload URLs, so it is consumed in process
// and only identifiers and delivery state are returned.
async function uploadAsset({ fetchImpl, bearer, request, body, filePath }) {
  if (request.method !== 'POST' || !body?.data?.type) {
    throw new Error('--upload-file requires --method POST and a reservation --body with data.type');
  }
  const bytes = await fs.readFile(path.resolve(String(filePath)));
  const fileName = path.basename(String(filePath));
  const reservationBody = structuredClone(body);
  reservationBody.data.attributes = { ...(reservationBody.data.attributes || {}), fileName, fileSize: bytes.length };
  const reserved = await performRequest({ fetchImpl, bearer, method: 'POST', url: request.url, body: reservationBody });
  if (!reserved.ok) {
    const errors = (reserved.payload.errors || []).map((entry) => ({ status: entry.status, code: entry.code, detail: entry.detail }));
    return { status: 'provider-error', httpStatus: reserved.status, stage: 'reserve', errors, applied: true };
  }
  const resource = reserved.payload.data || {};
  const operations = resource.attributes?.uploadOperations || [];
  if (!resource.id || operations.length === 0) {
    return { status: 'provider-error', httpStatus: reserved.status, stage: 'reserve', errors: [{ detail: 'no upload operations returned' }], applied: true };
  }
  for (const operation of operations) {
    if (operation.method !== 'PUT' || !Number.isSafeInteger(operation.offset) || !Number.isSafeInteger(operation.length) || operation.offset < 0 || operation.length <= 0 || operation.offset + operation.length > bytes.length) throw new Error('Invalid Apple upload operation');
    if (!isAppleUploadUrl(operation.url)) throw new Error('App Store Connect returned a non-Apple upload URL; upload stopped');
    const headers = Object.fromEntries((operation.requestHeaders || []).map((header) => [header.name, header.value]));
    const response = await fetchImpl(operation.url, {
      method: 'PUT',
      redirect: 'error',
      headers,
      body: bytes.subarray(operation.offset, operation.offset + operation.length),
      signal: AbortSignal.timeout(300_000),
    });
    if (!response.ok) {
      return { status: 'provider-error', httpStatus: response.status, stage: 'upload', resourceId: resource.id, applied: true };
    }
  }
  const checksum = crypto.createHash('md5').update(bytes).digest('hex');
  const commitUrl = `${new URL(request.url).origin}${new URL(request.url).pathname}/${encodeURIComponent(resource.id)}`;
  const committed = await performRequest({
    fetchImpl,
    bearer,
    method: 'PATCH',
    url: commitUrl,
    body: { data: { type: resource.type, id: resource.id, attributes: { uploaded: true, sourceFileChecksum: checksum } } },
  });
  return {
    status: committed.ok ? 'ok' : 'provider-error',
    httpStatus: committed.status,
    stage: 'commit',
    applied: true,
    resourceType: resource.type,
    resourceId: resource.id,
    fileName,
    fileSize: bytes.length,
    sourceFileChecksum: checksum,
    assetDeliveryState: committed.payload.data?.attributes?.assetDeliveryState?.state || null,
    errors: committed.ok ? undefined : (committed.payload.errors || []).map((entry) => ({ status: entry.status, code: entry.code, detail: entry.detail })),
  };
}

export async function runAppleAscRequestCommand(options = {}, context = {}) {
  const request = normalizeAscRequest({ method: options.method, requestPath: options.path });
  const body = hasText(options.body)
    ? JSON.parse(await fs.readFile(path.resolve(String(options.body)), 'utf8'))
    : undefined;
  if (body !== undefined && !request.mutating) throw new Error('--body is only valid for POST, PATCH, or DELETE');
  const accountsDir = path.resolve(String(
    options.accounts || path.join(context.templateRoot || process.cwd(), 'registry', 'developer-account-records'),
  ));
  const resolved = context.resolvedProfile || await resolveCredentialProfile({
    accountsDir,
    profileId: String(options.profile || ''),
  });
  const identity = resolveIdentity(resolved);
  const base = {
    schemaVersion: 1,
    command: 'apple asc request',
    accountRef: resolved.account.accountRef,
    profileId: resolved.profile.profileId,
    teamId: identity.teamId,
    method: request.method,
    path: new URL(request.url).pathname + new URL(request.url).search,
  };
  if (request.mutating && options.apply !== true) {
    return { ...base, status: 'planned', applied: false, bodyTopLevelKeys: Object.keys(body?.data || {}) };
  }

  const reference = resolved.credentialRef;
  const validation = context.backend ? { valid: true } : validateCredentialReference(reference);
  if (!validation.valid) throw new Error(`Apple API profile credentialRef is not executable: ${validation.errors.join('; ')}`);
  const backend = context.backend || createCredentialBackend(reference, options);
  let signingKey;
  try { signingKey = await backend.read(); } catch { throw new Error('Apple API key backend read failed; diagnostic withheld'); }
  const bearer = signBearer({ ...identity, signingKey });
  const transport = context.fetchImpl || fetch;
  const fetchImpl = async (...args) => {
    try { return await transport(...args); } catch { throw new Error('Apple request transport failed; diagnostic withheld'); }
  };
  if (hasText(options['upload-file'])) {
    const uploaded = await uploadAsset({ fetchImpl, bearer, request, body, filePath: options['upload-file'] });
    const renderedUpload = JSON.stringify(uploaded);
    const inspectedUpload = inspectSafeguardOutput(renderedUpload, { host: 'generic', stage: 'implementation' });
    const exactLeak = renderedUpload.includes(bearer) || renderedUpload.includes(JSON.stringify(signingKey).slice(1, -1));
    signingKey = '';
    if (inspectedUpload.status === 'quarantined' || exactLeak) return { ...base, status: 'response-quarantined', applied: true, receipt: inspectedUpload.receipt };
    return { ...base, ...uploaded };
  }
  const result = request.method === 'GET-ALL'
    ? await collect({ fetchImpl, bearer, url: request.url })
    : await performRequest({ fetchImpl, bearer, method: request.method, url: request.url, body });

  const rendered = JSON.stringify(result.payload, null, 2);
  const inspected = inspectSafeguardOutput(rendered, { host: 'generic', stage: 'implementation' });
  const keyBody = signingKey.trim().split('\n').filter((line) => !line.startsWith('-----')).join('');
  const exactLeak = rendered.includes(bearer) || (keyBody.length > 0 && rendered.includes(keyBody));
  signingKey = '';
  if (inspected.status === 'quarantined' || exactLeak) {
    return {
      ...base,
      status: 'response-quarantined',
      httpStatus: result.status,
      applied: request.mutating,
      receipt: inspected.receipt,
    };
  }
  const summary = {
    ...base,
    status: result.ok ? 'ok' : 'provider-error',
    httpStatus: result.status,
    applied: request.mutating,
  };
  if (hasText(options.output)) {
    const target = path.resolve(String(options.output));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, `${rendered}\n`, { mode: 0o644 });
    return { ...summary, output: target, responseBytes: Buffer.byteLength(rendered) };
  }
  return { ...summary, response: result.payload };
}

export function appleAscRequestCommandFailed(result) {
  return !['ok', 'planned'].includes(result.status);
}

export function renderAppleAscRequestResult(result) {
  if (result.response !== undefined) return JSON.stringify(result.response, null, 2);
  return JSON.stringify({ ...result }, null, 2);
}
