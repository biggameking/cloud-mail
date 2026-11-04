import { WebAcquisitionError, createWebReceipt, webDigest, webOperationId } from './contract.mjs';
import { boundedFind } from './content.mjs';

function boundedText(value, maxChars) {
  const text = String(value || '');
  const limit = Math.max(128, Math.min(Number(maxChars || 4_000), 12_000));
  return { text: text.slice(0, limit), truncated: text.length > limit, limit };
}

export async function retrieveWebContent(cache, responseId, options = {}) {
  if (!cache || typeof cache.get !== 'function') throw new WebAcquisitionError('WEB_CACHE_UNAVAILABLE', 'response retrieval requires the acquisition cache owner');
  const operationId = options.operationId || webOperationId('retrieve');
  const record = await cache.get(responseId);
  if (!record) throw new WebAcquisitionError('WEB_CACHE_MISS', `web response ID is missing or expired: ${responseId}`);
  const payload = record.payload || {};
  let selection;
  if (payload.kind === 'search') {
    const results = Array.isArray(payload.results) ? payload.results : [];
    if (options.sourceIndex !== undefined && options.sourceIndex !== null) {
      const index = Number(options.sourceIndex);
      if (!Number.isSafeInteger(index) || index < 0 || index >= results.length) throw new WebAcquisitionError('WEB_RETRIEVE_INDEX_INVALID', 'search source index is outside the cached result set');
      selection = { kind: 'search-result', sourceIndex: index, result: results[index] };
    } else if (options.findText) {
      const matches = results.filter((result) => JSON.stringify(result).toLocaleLowerCase().includes(String(options.findText).toLocaleLowerCase())).slice(0, 8);
      selection = { kind: 'search-find', findText: String(options.findText), matches };
    } else {
      selection = { kind: 'search-outline', results: results.slice(0, 12).map(({ sourceIndex, sourceRef, title, url }) => ({ sourceIndex, sourceRef, title, url })) };
    }
  } else {
    const body = String(payload.body || payload.text || '');
    if (options.findText) selection = { kind: 'bounded-find', ...boundedFind(body, options.findText, { maxChars: options.maxChars }) };
    else {
      const bounded = boundedText(body, options.maxChars);
      selection = { kind: 'bounded-content', content: bounded.text, truncated: bounded.truncated };
    }
  }
  const bytes = Buffer.byteLength(JSON.stringify(selection), 'utf8');
  const outputTruncated = selection.truncated === true;
  const receipt = createWebReceipt({
    operation: 'retrieve', operationId, sourceRef: record.sourceRef,
    selectedBackend: { id: 'session-response-cache', version: 1, kind: 'local-cache' },
    contentHash: webDigest(selection),
    truncation: { truncated: outputTruncated, limitBytes: Math.max(128, Math.min(Number(options.maxChars || 4_000), 12_000)), returnedBytes: bytes, reason: outputTruncated ? 'bounded-retrieval-limit' : null },
    dataEgress: { class: 'local-only', dataTypes: ['cached-source-selection'], credentialMaterial: false },
    cacheDisposition: { status: 'hit', responseId: record.responseId, scope: cache.kind, expiresAt: record.expiresAt },
    limitations: ['bounded-retrieval-never-dumps-unselected-full-context'],
    sourceProof: payload.kind !== 'search' && Boolean(payload.body || payload.text),
  });
  return {
    schemaVersion: 1, status: 'ok', operation: 'retrieve', operationId,
    sourceRef: record.sourceRef, responseId: record.responseId, selection, receipt,
  };
}
