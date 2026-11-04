import { WebAcquisitionError, redactWebSecrets } from '../contract.mjs';

export const BRAVE_SEARCH_BACKEND_ID = 'brave-search-v1';
export const BRAVE_SEARCH_ENDPOINT = 'https://api.search.brave.com/res/v1/web/search';
const MAX_RESPONSE_BYTES = 2 * 1_024 * 1_024;

function abortSignal(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(Math.max(500, Math.min(Number(timeoutMs || 15_000), 60_000)));
  return signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout;
}

export function createBraveSearchAdapter(options = {}) {
  const token = String(options.token || '');
  const endpoint = String(options.endpoint || BRAVE_SEARCH_ENDPOINT);
  const testEndpointAllowed = options.allowTestEndpoint === true && process.env.NODE_ENV === 'test';
  if (endpoint !== BRAVE_SEARCH_ENDPOINT && !testEndpointAllowed) {
    throw new WebAcquisitionError('WEB_SEARCH_ENDPOINT_BLOCKED', 'Brave adapter endpoint must remain the verified official HTTPS endpoint');
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  return Object.freeze({
    id: BRAVE_SEARCH_BACKEND_ID,
    version: 1,
    kind: 'read-only-search-provider',
    targetHost: new URL(endpoint).hostname,
    configured: Boolean(token),
    observation: Object.freeze({
      officialInterface: 'GET /res/v1/web/search',
      authentication: 'X-Subscription-Token',
      verifiedAt: '2026-08-20',
      documentation: 'https://api-dashboard.search.brave.com/api-reference/web/search/get',
    }),
    async search(input = {}) {
      if (!token) throw new WebAcquisitionError('WEB_SEARCH_BACKEND_UNCONFIGURED', 'Brave Search requires an explicitly configured subscription token');
      const query = String(input.query || '').trim();
      if (!query) throw new WebAcquisitionError('WEB_SEARCH_QUERY_REQUIRED', 'web search query may not be empty');
      if (query.length > 400 || query.split(/\s+/).length > 50) {
        throw new WebAcquisitionError('WEB_SEARCH_QUERY_LIMIT', 'Brave Search query exceeds the official 400-character or 50-word limit');
      }
      const url = new URL(endpoint);
      url.searchParams.set('q', query);
      url.searchParams.set('count', String(Math.max(1, Math.min(Number(input.count || 5), 20))));
      if (input.country) url.searchParams.set('country', String(input.country).toUpperCase());
      if (input.searchLang) url.searchParams.set('search_lang', String(input.searchLang).toLowerCase());
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: {
            accept: 'application/json',
            'accept-encoding': 'identity',
            'x-subscription-token': token,
            'user-agent': 'devrules-web-acquisition/1',
          },
          redirect: 'error',
          signal: abortSignal(input.signal, input.timeoutMs),
        });
      } catch (error) {
        throw new WebAcquisitionError('WEB_SEARCH_PROVIDER_FAILED', redactWebSecrets(error instanceof Error ? error.message : String(error)), { backend: BRAVE_SEARCH_BACKEND_ID });
      }
      if (!response.ok) {
        throw new WebAcquisitionError('WEB_SEARCH_PROVIDER_STATUS', `Brave Search returned HTTP ${response.status}`, { backend: BRAVE_SEARCH_BACKEND_ID, status: response.status });
      }
      const declaredLength = Number(response.headers.get('content-length') || 0);
      if (declaredLength > MAX_RESPONSE_BYTES) throw new WebAcquisitionError('WEB_SEARCH_RESPONSE_LIMIT', 'Brave Search response exceeds the bounded response limit');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_RESPONSE_BYTES) throw new WebAcquisitionError('WEB_SEARCH_RESPONSE_LIMIT', 'Brave Search response exceeds the bounded response limit');
      let value;
      try { value = JSON.parse(bytes.toString('utf8')); }
      catch { throw new WebAcquisitionError('WEB_SEARCH_RESPONSE_INVALID', 'Brave Search returned invalid JSON'); }
      const results = Array.isArray(value?.web?.results) ? value.web.results : [];
      return {
        results: results.slice(0, Math.max(1, Math.min(Number(input.count || 5), 20))).flatMap((result) => {
          if (!result?.url) return [];
          return [{
            title: String(result.title || result.url).slice(0, 500),
            url: String(result.url),
            summary: String(result.description || '').slice(0, 2_000),
            language: result.language ? String(result.language) : null,
            age: result.age ? String(result.age) : null,
          }];
        }),
        providerObservation: {
          backend: BRAVE_SEARCH_BACKEND_ID,
          resultCount: results.length,
          queryAltered: value?.query?.altered || null,
          responseBytes: bytes.length,
        },
      };
    },
  });
}

export function configuredBraveSearchAdapter(env = process.env, options = {}) {
  return createBraveSearchAdapter({
    ...options,
    token: options.token ?? env.BRAVE_SEARCH_API_KEY ?? '',
  });
}
