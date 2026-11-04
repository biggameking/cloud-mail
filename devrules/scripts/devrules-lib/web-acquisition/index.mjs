import { createWebAcquisitionCache } from './cache.mjs';
import { checkWebClaim } from './check.mjs';
import { createWebReceipt } from './contract.mjs';
import { fetchWebSource } from './fetch.mjs';
import { configuredBraveSearchAdapter } from './providers/brave-search.mjs';
import { retrieveWebContent } from './retrieve.mjs';
import { searchWeb } from './search.mjs';

function receiptWithCache(receipt, cacheDisposition) {
  return createWebReceipt({ ...receipt, cacheDisposition });
}

export function createWebAcquisition(options = {}) {
  const cache = options.cache || createWebAcquisitionCache(options.cacheOptions);
  const privateCache = options.privateCache || null;
  const adapters = options.searchAdapters || [configuredBraveSearchAdapter(options.env || process.env, options.braveSearchOptions)];
  const fetchDefaults = options.fetchOptions || {};

  async function storePublic(payload, artifact, kind) {
    const record = await cache.put(payload, { kind, sourceRef: artifact.sourceRef });
    return {
      ...artifact,
      responseId: record.responseId,
      receipt: receiptWithCache(artifact.receipt, {
        status: 'stored', responseId: record.responseId, scope: cache.kind, expiresAt: record.expiresAt,
      }),
    };
  }

  return Object.freeze({
    cache,
    privateCache,
    async search(query, searchOptions = {}) {
      const artifact = await searchWeb(query, { ...searchOptions, adapters: searchOptions.adapters || adapters });
      if (artifact.status !== 'ok') return artifact;
      return storePublic({
        kind: 'search', operationId: artifact.operationId, sourceRef: artifact.sourceRef,
        results: artifact.results, providerObservation: artifact.providerObservation,
      }, artifact, 'search');
    },
    async fetch(source, fetchOptions = {}) {
      const merged = { ...fetchDefaults, ...fetchOptions };
      const artifact = await fetchWebSource(source, merged);
      if (artifact.authenticated) {
        if (merged.cache !== true) return artifact;
        if (!privateCache) throw new Error('authenticated cache opt-in requires a configured private web cache store');
        const record = await privateCache.put({
          kind: 'fetch', operationId: artifact.operationId, sourceRef: artifact.sourceRef,
          body: artifact.body, mediaType: artifact.mediaType, contentHash: artifact.receipt.contentHash,
        }, {
          kind: 'fetch', sourceRef: artifact.sourceRef, authenticated: true,
          explicitAuthenticatedCache: merged.explicitAuthenticatedCache === true,
        });
        return {
          ...artifact,
          responseId: record.responseId,
          receipt: receiptWithCache(artifact.receipt, {
            status: 'stored', responseId: record.responseId, scope: privateCache.kind, expiresAt: record.expiresAt,
            reason: 'explicit-authenticated-private-cache-opt-in',
          }),
        };
      }
      if (merged.cache === false || artifact.receipt.dataEgress.class === 'local-only') return artifact;
      return storePublic({
        kind: 'fetch', operationId: artifact.operationId, sourceRef: artifact.sourceRef,
        body: artifact.body, mediaType: artifact.mediaType, contentHash: artifact.receipt.contentHash,
      }, artifact, 'fetch');
    },
    async check(claim, sourceInputs, checkOptions = {}) {
      const inputs = [];
      for (const source of (sourceInputs || []).slice(0, 8)) {
        if (source && typeof source === 'object' && source.body) inputs.push(source);
        else inputs.push(await this.fetch(String(source), { cache: true, ...(checkOptions.fetchOptions || {}) }));
      }
      return checkWebClaim(claim, inputs, checkOptions);
    },
    async retrieve(responseId, retrieveOptions = {}) {
      let owner = cache;
      let record = await cache.get(responseId).catch(() => null);
      if (!record && privateCache) {
        record = await privateCache.get(responseId).catch(() => null);
        if (record) owner = privateCache;
      }
      if (!record) return retrieveWebContent(cache, responseId, retrieveOptions);
      return retrieveWebContent(owner, responseId, retrieveOptions);
    },
  });
}

export * from './cache.mjs';
export * from './check.mjs';
export * from './content.mjs';
export * from './contract.mjs';
export * from './fetch.mjs';
export * from './network-policy.mjs';
export * from './providers/brave-search.mjs';
export * from './retrieve.mjs';
export * from './search.mjs';
