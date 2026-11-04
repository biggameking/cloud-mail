import {
  WebAcquisitionError,
  createWebReceipt,
  redactWebSecrets,
  webDigest,
  webOperationId,
} from './contract.mjs';

function validateAdapter(adapter) {
  if (!adapter?.id || !Number.isSafeInteger(adapter.version) || typeof adapter.search !== 'function') {
    throw new WebAcquisitionError('WEB_SEARCH_ADAPTER_INVALID', 'web search adapter must expose stable id, version, and search()');
  }
  return adapter;
}

function boundedQuery(value) {
  const query = String(value || '').trim();
  if (!query) throw new WebAcquisitionError('WEB_SEARCH_QUERY_REQUIRED', 'web search query may not be empty');
  if (query.length > 800) throw new WebAcquisitionError('WEB_SEARCH_QUERY_LIMIT', 'web search query exceeds the devrules 800-character limit');
  return query;
}

function normalizeResult(result, index) {
  let url;
  try {
    url = new URL(String(result?.url || ''));
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    url.hash = '';
  } catch { return null; }
  return {
    sourceIndex: index,
    sourceRef: url.href,
    title: String(result?.title || url.href).slice(0, 500),
    url: url.href,
    summary: String(result?.summary || '').slice(0, 2_000),
    language: result?.language ? String(result.language).slice(0, 40) : null,
    age: result?.age ? String(result.age).slice(0, 100) : null,
    sourceProof: false,
    limitation: 'provider-summary-is-discovery-metadata-not-passage-evidence',
  };
}

export async function searchWeb(queryInput, options = {}) {
  const query = boundedQuery(queryInput);
  const count = Math.max(1, Math.min(Number(options.count || 5), 20));
  const operationId = options.operationId || webOperationId('search');
  const adapters = (options.adapters || []).map(validateAdapter);
  const attemptedBackends = [];
  const failures = [];
  for (const adapter of adapters) {
    attemptedBackends.push(adapter.id);
    if (adapter.configured === false) {
      failures.push({ backend: adapter.id, code: 'WEB_SEARCH_BACKEND_UNCONFIGURED' });
      continue;
    }
    try {
      const result = await adapter.search({
        query, count, country: options.country, searchLang: options.searchLang,
        timeoutMs: options.timeoutMs, signal: options.signal,
      });
      const results = (result?.results || []).map(normalizeResult).filter(Boolean).slice(0, count).map((item, index) => ({ ...item, sourceIndex: index }));
      const fallbackUsed = attemptedBackends.length > 1;
      const semanticContent = { results, providerObservation: result?.providerObservation || {} };
      const receipt = createWebReceipt({
        operation: 'search', operationId, sourceRef: `search:${operationId}`,
        selectedBackend: { id: adapter.id, version: adapter.version, kind: adapter.kind || 'search-provider' },
        fallback: {
          used: fallbackUsed,
          state: fallbackUsed ? 'fallback-selected' : 'not-needed',
          attemptedBackends,
          reason: fallbackUsed ? failures.map(({ backend, code }) => `${backend}:${code}`).join(', ') : null,
        },
        contentHash: webDigest(semanticContent),
        truncation: { truncated: false, limitBytes: null, returnedBytes: Buffer.byteLength(JSON.stringify(semanticContent)), observedBytes: null },
        dataEgress: { class: 'provider-query', targetHost: adapter.targetHost || null, dataTypes: ['query', 'result-count', ...(options.country ? ['country'] : []), ...(options.searchLang ? ['search-language'] : [])], credentialMaterial: adapter.configured === true },
        cacheDisposition: { status: 'pending-owner-decision', scope: 'none', reason: 'cache-owned-by-acquisition-service' },
        limitations: ['search-summaries-are-not-source-proof', ...(results.length ? [] : ['provider-returned-no-web-results'])],
        sourceProof: false,
      });
      return {
        schemaVersion: 1, status: 'ok', operation: 'search', operationId,
        sourceRef: receipt.sourceRef, resultCount: results.length, results,
        providerObservation: redactWebSecrets(result?.providerObservation || {}), receipt,
      };
    } catch (error) {
      const normalized = error instanceof WebAcquisitionError
        ? error
        : new WebAcquisitionError('WEB_SEARCH_PROVIDER_FAILED', error instanceof Error ? error.message : String(error));
      failures.push({ backend: adapter.id, code: normalized.code, message: redactWebSecrets(normalized.message).slice(0, 300) });
    }
  }
  const receipt = createWebReceipt({
    operation: 'search', operationId, sourceRef: `search:${operationId}`,
    selectedBackend: { id: 'none', version: 1, kind: 'unavailable' },
    fallback: { used: attemptedBackends.length > 1, state: 'exhausted', attemptedBackends, reason: failures.map(({ backend, code }) => `${backend}:${code}`).join(', ') || 'no-configured-search-backend' },
    truncation: { truncated: false },
    dataEgress: { class: 'provider-query', targetHost: null, dataTypes: ['query'], credentialMaterial: false },
    cacheDisposition: { status: 'bypassed', scope: 'none', reason: 'no-search-result-to-cache' },
    limitations: ['search-backend-unavailable', 'configure-a-verified-read-only-provider', 'no-zero-config-guarantee'],
    sourceProof: false,
  });
  return {
    schemaVersion: 1, status: 'degraded', operation: 'search', operationId,
    sourceRef: receipt.sourceRef, resultCount: 0, results: [], failures, receipt,
  };
}
