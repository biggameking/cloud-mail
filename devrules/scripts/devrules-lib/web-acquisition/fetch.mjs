import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WebAcquisitionError,
  createWebReceipt,
  redactWebSecrets,
  webDigest,
  webOperationId,
} from './contract.mjs';
import { extractLocalText, mediaTypeFromPath, normalizeMediaType } from './content.mjs';
import {
  assertBrowserCookieConsent,
  assertHostedFetchConsent,
  normalizePublicWebUrl,
  resolvePublicWebTarget,
} from './network-policy.mjs';

const DEFAULT_MAX_BYTES = 1 * 1_024 * 1_024;
const HARD_MAX_BYTES = 4 * 1_024 * 1_024;
const DEFAULT_MAX_REDIRECTS = 5;
const SENSITIVE_LOCAL_NAMES = /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.netrc|\.pypirc|\.git-credentials|credentials?(?:\.[^/]*)?|id_(?:rsa|dsa|ecdsa|ed25519)|[^/]*\.pem|[^/]*\.key)$/i;

function boundedMaxBytes(value) {
  return Math.max(1_024, Math.min(Number(value || DEFAULT_MAX_BYTES), HARD_MAX_BYTES));
}

function safeLocalPath(input, allowedRoot) {
  if (!allowedRoot) throw new WebAcquisitionError('WEB_FILE_ROOT_REQUIRED', 'local web acquisition requires an explicit allowed root');
  const root = path.resolve(String(allowedRoot));
  const target = path.resolve(String(input));
  const relative = path.relative(root, target);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new WebAcquisitionError('WEB_FILE_SCOPE_BLOCKED', 'local web acquisition path must be a file strictly inside the allowed root');
  }
  if (SENSITIVE_LOCAL_NAMES.test(target.split(path.sep).join('/'))) {
    throw new WebAcquisitionError('WEB_FILE_SENSITIVE_BLOCKED', 'credential-like local files are outside the web acquisition lane');
  }
  return { root, target, relative: relative.split(path.sep).join('/') };
}

function normalizeHeaders(headers = {}) {
  return Object.fromEntries(Object.entries(headers).map(([key, value]) => [String(key).toLowerCase(), String(value)]));
}

function authenticationHeaders(authentication, options = {}) {
  if (!authentication) return { headers: {}, authenticated: false };
  if (options.allowAuthenticated !== true) {
    throw new WebAcquisitionError('WEB_AUTH_FETCH_OPT_IN_REQUIRED', 'authenticated direct fetch is disabled without an explicit opt-in');
  }
  const kind = String(authentication.kind || '');
  if (kind === 'browser-cookie') {
    assertBrowserCookieConsent(options.target, options);
    throw new WebAcquisitionError('WEB_BROWSER_LANE_REQUIRED', 'browser-cookie fetch must execute in the governed browser lane, not direct fetch');
  }
  if (kind === 'bearer' && authentication.token) return { headers: { authorization: `Bearer ${authentication.token}` }, authenticated: true };
  if (kind === 'header' && authentication.name && authentication.value) {
    const name = String(authentication.name).toLowerCase();
    if (name === 'cookie' || name === 'set-cookie') throw new WebAcquisitionError('WEB_BROWSER_LANE_REQUIRED', 'cookie material may not enter direct fetch');
    if (!['authorization', 'x-api-key', 'x-subscription-token'].includes(name)) {
      throw new WebAcquisitionError('WEB_AUTH_HEADER_BLOCKED', `unsupported credential header: ${name}`);
    }
    return { headers: { [name]: String(authentication.value) }, authenticated: true };
  }
  throw new WebAcquisitionError('WEB_AUTH_INVALID', 'authenticated fetch requires a supported secret-resolved credential object');
}

function requestPinned(target, options = {}) {
  return new Promise((resolve, reject) => {
    const client = target.url.protocol === 'https:' ? https : http;
    const maxBytes = boundedMaxBytes(options.maxBytes);
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(result);
    };
    const request = client.request(target.url, {
      method: 'GET',
      headers: options.headers,
      lookup: (_hostname, lookupOptions, callback) => {
        const family = typeof lookupOptions === 'number' ? lookupOptions : lookupOptions?.family;
        if (family && family !== target.selectedFamily) {
          callback(new Error(`pinned address family ${target.selectedFamily} does not satisfy requested family ${family}`));
          return;
        }
        if (typeof lookupOptions === 'object' && lookupOptions?.all === true) {
          callback(null, [{ address: target.selectedAddress, family: target.selectedFamily }]);
        } else {
          callback(null, target.selectedAddress, target.selectedFamily);
        }
      },
      signal: options.signal,
    }, (response) => {
      const headers = normalizeHeaders(response.headers);
      if (response.statusCode >= 300 && response.statusCode < 400) {
        response.resume();
        finish(null, { status: response.statusCode, headers, body: Buffer.alloc(0), truncated: false, observedBytes: 0 });
        return;
      }
      const chunks = [];
      let returnedBytes = 0;
      let observedBytes = 0;
      let truncated = false;
      response.on('data', (chunk) => {
        const bytes = Buffer.from(chunk);
        observedBytes += bytes.length;
        if (returnedBytes < maxBytes) {
          const selected = bytes.subarray(0, Math.max(0, maxBytes - returnedBytes));
          if (selected.length) chunks.push(selected);
          returnedBytes += selected.length;
        }
        if (observedBytes > maxBytes) {
          truncated = true;
          response.destroy();
          finish(null, { status: response.statusCode, headers, body: Buffer.concat(chunks), truncated, observedBytes });
        }
      });
      response.once('end', () => finish(null, {
        status: response.statusCode,
        headers,
        body: Buffer.concat(chunks),
        truncated,
        observedBytes,
      }));
      response.once('error', (error) => {
        if (!truncated) finish(error);
      });
    });
    request.setTimeout(Math.max(500, Math.min(Number(options.timeoutMs || 15_000), 60_000)), () => {
      request.destroy(new WebAcquisitionError('WEB_FETCH_TIMEOUT', `direct fetch timed out for ${target.host}`));
    });
    request.once('error', (error) => finish(error));
    request.end();
  });
}

async function fetchLocalFile(input, options, operationId) {
  const { target, relative } = safeLocalPath(input, options.allowedRoot);
  const stat = await fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') throw new WebAcquisitionError('WEB_FILE_MISSING', `local acquisition file does not exist: ${relative}`);
    throw error;
  });
  if (stat.isSymbolicLink() || !stat.isFile()) throw new WebAcquisitionError('WEB_FILE_TYPE_BLOCKED', 'local acquisition source must be a regular non-symlink file');
  const maxBytes = boundedMaxBytes(options.maxBytes);
  const handle = await fs.open(target, 'r');
  let bytes;
  try {
    const buffer = Buffer.alloc(Math.min(stat.size, maxBytes) + (stat.size > maxBytes ? 0 : 0));
    const read = await handle.read(buffer, 0, buffer.length, 0);
    bytes = buffer.subarray(0, read.bytesRead);
  } finally {
    await handle.close();
  }
  const mediaType = normalizeMediaType(options.mediaType, mediaTypeFromPath(target));
  const parsed = extractLocalText(bytes, mediaType, { maxChars: options.maxChars });
  const truncated = stat.size > maxBytes || parsed.truncated === true;
  const receipt = createWebReceipt({
    operation: 'fetch', operationId, sourceRef: `file:${relative}`,
    selectedBackend: { id: 'local-bounded-file', version: 1, kind: 'local-parser' },
    contentHash: webDigest(bytes),
    truncation: { truncated, limitBytes: maxBytes, returnedBytes: bytes.length, observedBytes: stat.size, reason: truncated ? 'bounded-local-read' : null },
    dataEgress: { class: 'local-only', dataTypes: ['file-bytes'], credentialMaterial: false },
    cacheDisposition: { status: 'bypassed', scope: 'none', reason: 'local-files-are-not-cached-by-fetch-kernel' },
    limitations: parsed.limitations,
    sourceProof: Boolean(parsed.text),
  });
  return {
    schemaVersion: 1, status: 'ok', operation: 'fetch', operationId,
    sourceRef: receipt.sourceRef, finalUrl: null, mediaType, httpStatus: null,
    body: parsed.text, passages: [], parser: parsed.parser, receipt,
  };
}

function redirectUrl(current, location) {
  try { return normalizePublicWebUrl(new URL(String(location || ''), current).href); }
  catch (error) {
    if (error instanceof WebAcquisitionError) throw error;
    throw new WebAcquisitionError('WEB_REDIRECT_INVALID', 'web redirect location is invalid');
  }
}

async function directHttpFetch(input, options, operationId) {
  const maxBytes = boundedMaxBytes(options.maxBytes);
  const maxRedirects = Math.max(0, Math.min(Number(options.maxRedirects ?? DEFAULT_MAX_REDIRECTS), 8));
  let current = normalizePublicWebUrl(input);
  const auth = authenticationHeaders(options.authentication, { ...options, target: current.href });
  const origin = current.origin;
  const transport = options.transport || requestPinned;
  const redirects = [];
  let response;
  let target;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    target = await resolvePublicWebTarget(current, { resolver: options.resolver, allowRanges: options.allowRanges });
    const crossOrigin = current.origin !== origin;
    if (crossOrigin && auth.authenticated) throw new WebAcquisitionError('WEB_AUTH_REDIRECT_BLOCKED', 'authenticated fetch may not follow a cross-origin redirect');
    response = await transport(target, {
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      maxBytes,
      headers: {
        accept: 'text/html,application/xhtml+xml,application/json,text/plain,application/pdf;q=0.8,*/*;q=0.2',
        'accept-encoding': 'identity',
        'user-agent': 'devrules-web-acquisition/1',
        ...auth.headers,
      },
    });
    if (!(response.status >= 300 && response.status < 400)) break;
    if (hop >= maxRedirects) throw new WebAcquisitionError('WEB_REDIRECT_LIMIT', `web redirect limit exceeded (${maxRedirects})`);
    const location = response.headers?.location;
    if (!location) throw new WebAcquisitionError('WEB_REDIRECT_LOCATION_MISSING', 'web redirect response has no Location header');
    const next = redirectUrl(current, location);
    redirects.push({ fromHost: current.hostname, toHost: next.hostname, status: response.status });
    current = next;
  }
  if (!response || !target) throw new WebAcquisitionError('WEB_FETCH_FAILED', 'direct fetch produced no response');
  if (response.status < 200 || response.status >= 300) {
    throw new WebAcquisitionError('WEB_HTTP_STATUS', `direct fetch returned HTTP ${response.status}`, { host: current.hostname, status: response.status });
  }
  const bodyBytes = Buffer.from(response.body || Buffer.alloc(0));
  const mediaType = normalizeMediaType(response.headers?.['content-type'], mediaTypeFromPath(current.pathname));
  const parsed = extractLocalText(bodyBytes, mediaType, { maxChars: options.maxChars });
  const truncated = response.truncated === true || parsed.truncated === true;
  const limitations = [
    ...parsed.limitations,
    ...(redirects.length ? [`redirects-followed:${redirects.length}`] : []),
    ...(auth.authenticated ? ['authenticated-content-not-cacheable-by-default'] : []),
  ];
  const receipt = createWebReceipt({
    operation: 'fetch', operationId, sourceRef: current.href,
    selectedBackend: { id: 'direct-http-pinned', version: 1, kind: 'direct-fetch' },
    contentHash: webDigest(bodyBytes),
    truncation: {
      truncated, limitBytes: maxBytes, returnedBytes: bodyBytes.length,
      observedBytes: Number.isSafeInteger(response.observedBytes) ? response.observedBytes : bodyBytes.length,
      reason: truncated ? 'network-byte-or-parser-character-limit' : null,
    },
    dataEgress: {
      class: auth.authenticated ? 'authenticated-direct' : 'public-direct',
      targetHost: current.hostname,
      dataTypes: ['url', ...(auth.authenticated ? ['credential-header'] : [])],
      credentialMaterial: auth.authenticated,
    },
    cacheDisposition: {
      status: auth.authenticated ? 'bypassed' : 'pending-owner-decision',
      scope: 'none',
      reason: auth.authenticated ? 'authenticated-fetch-default-no-cache' : 'cache-owned-by-acquisition-service',
    },
    limitations,
    sourceProof: Boolean(parsed.text),
  });
  return {
    schemaVersion: 1, status: 'ok', operation: 'fetch', operationId,
    sourceRef: receipt.sourceRef, finalUrl: current.href, mediaType, httpStatus: response.status,
    redirectChain: redirects, body: parsed.text, passages: [], parser: parsed.parser,
    authenticated: auth.authenticated, receipt,
  };
}

async function hostedFallback(input, options, operationId, directError) {
  if (typeof options.hostedProvider !== 'function') throw directError;
  const consent = assertHostedFetchConsent(input, options);
  const result = await options.hostedProvider({ url: String(input), consent, signal: options.signal });
  const body = String(result?.body || '');
  const limit = boundedMaxBytes(options.maxBytes);
  const bytes = Buffer.from(body, 'utf8');
  const bounded = bytes.subarray(0, limit);
  const text = bounded.toString('utf8');
  const receipt = createWebReceipt({
    operation: 'fetch', operationId, sourceRef: String(result?.finalUrl || input),
    selectedBackend: { id: String(result?.backendId || 'configured-hosted-fetch'), version: 1, kind: 'hosted-fetch' },
    fallback: { used: true, state: 'hosted-fallback-selected', attemptedBackends: ['direct-http-pinned', String(result?.backendId || 'configured-hosted-fetch')], reason: directError.code || directError.message },
    contentHash: webDigest(bounded),
    truncation: { truncated: bytes.length > bounded.length, limitBytes: limit, returnedBytes: bounded.length, observedBytes: bytes.length, reason: bytes.length > bounded.length ? 'hosted-body-byte-limit' : null },
    dataEgress: { class: 'hosted-remote', targetHost: consent.targetHost, dataTypes: consent.dataTypes, credentialMaterial: false },
    cacheDisposition: { status: 'bypassed', scope: 'none', reason: `hosted-consent-cache-policy:${consent.cachePolicy}` },
    limitations: ['hosted-provider-result', 'provider-observed-not-directly-pinned'],
    sourceProof: Boolean(text),
  });
  return {
    schemaVersion: 1, status: 'ok', operation: 'fetch', operationId,
    sourceRef: receipt.sourceRef, finalUrl: receipt.sourceRef, mediaType: normalizeMediaType(result?.mediaType, 'text/plain'),
    httpStatus: result?.status || null, redirectChain: [], body: text, passages: [],
    parser: { id: 'configured-hosted-provider', version: 1, localOnly: false }, authenticated: false, receipt,
  };
}

export async function fetchWebSource(input, options = {}) {
  const operationId = options.operationId || webOperationId('fetch');
  const value = String(input || '');
  if (!value) throw new WebAcquisitionError('WEB_SOURCE_REQUIRED', 'web fetch requires a URL or local file source');
  if (options.authentication && options.cache === true && options.explicitAuthenticatedCache !== true) {
    throw new WebAcquisitionError('WEB_AUTH_CACHE_OPT_IN_REQUIRED', 'authenticated fetch caching is disabled unless an explicit private-cache opt-in is supplied');
  }
  const looksWindowsPath = /^[A-Za-z]:[\\/]/.test(value);
  const looksUrl = !looksWindowsPath && /^[a-z][a-z0-9+.-]*:/i.test(value);
  const isFileUrl = value.toLowerCase().startsWith('file:');
  if (!looksUrl || isFileUrl) {
    const filePath = isFileUrl ? fileURLToPath(value) : value;
    return fetchLocalFile(filePath, options, operationId);
  }
  try {
    return await directHttpFetch(value, options, operationId);
  } catch (error) {
    const normalized = error instanceof WebAcquisitionError
      ? error
      : new WebAcquisitionError('WEB_FETCH_FAILED', redactWebSecrets(error instanceof Error ? error.message : String(error)));
    return hostedFallback(value, options, operationId, normalized);
  }
}
