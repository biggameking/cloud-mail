import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { createWebAcquisition } from './web-acquisition/index.mjs';
import { createBraveSearchAdapter } from './web-acquisition/providers/brave-search.mjs';
import { webErrorArtifact } from './web-acquisition/contract.mjs';

const NAMESPACED_TOOLS = Object.freeze({
	search: 'devrules_web_search',
	fetch: 'devrules_fetch_content',
	check: 'devrules_source_check',
	retrieve: 'devrules_get_search_content',
});

const COMPATIBILITY_TOOLS = Object.freeze({
	search: 'web_search',
	fetch: 'fetch_content',
	check: 'source_check',
	retrieve: 'get_search_content',
});

function textResult(value: unknown, isError = false) {
	return {
		content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
		details: value,
		...(isError ? { isError: true } : {}),
	};
}

function runtimeServiceOptions(env: NodeJS.ProcessEnv) {
	if (env.NODE_ENV !== 'test' || env.DEVRULES_WEB_TEST_MODE !== '1' || !env.DEVRULES_WEB_TEST_SEARCH_ENDPOINT) return {};
	const allowRanges = String(env.DEVRULES_WEB_TEST_ALLOW_RANGE || '').split(',').map((value) => value.trim()).filter(Boolean);
	return {
		searchAdapters: [createBraveSearchAdapter({
			token: 'hermetic-runtime-smoke-only',
			endpoint: env.DEVRULES_WEB_TEST_SEARCH_ENDPOINT,
			allowTestEndpoint: true,
		})],
		...(allowRanges.length ? { fetchOptions: { allowRanges } } : {}),
	};
}

function definitions(service: any) {
	return {
		search: {
			label: 'DevRules Web Search',
			description: 'Search through a configured read-only provider. Summaries are discovery metadata, never passage proof; returns a provenance receipt and response ID.',
			parameters: {
				type: 'object', additionalProperties: false, required: ['query'],
				properties: {
					query: { type: 'string', minLength: 1, maxLength: 800 },
					numResults: { type: 'integer', minimum: 1, maximum: 20, default: 5 },
					country: { type: 'string', minLength: 2, maxLength: 2 },
					searchLang: { type: 'string', minLength: 2, maxLength: 16 },
				},
			},
			execute: async (_id: string, params: any, signal: AbortSignal) => {
				try {
					const result = await service.search(params.query, {
						count: params.numResults, country: params.country, searchLang: params.searchLang, signal,
					});
					return textResult(result, result.status !== 'ok');
				} catch (error) { return textResult(webErrorArtifact(error, { operation: 'search' }), true); }
			},
		},
		fetch: {
			label: 'DevRules Fetch Content',
			description: 'Fetch one public HTTP(S) source through SSRF-safe pinned DNS and bounded local parsing. Auth, browser cookies, and hosted remote fetch are unavailable in this tool.',
			parameters: {
				type: 'object', additionalProperties: false, required: ['url'],
				properties: {
					url: { type: 'string', minLength: 1, maxLength: 2_048 },
					maxBytes: { type: 'integer', minimum: 1_024, maximum: 4_194_304, default: 1_048_576 },
					maxChars: { type: 'integer', minimum: 256, maximum: 500_000, default: 120_000 },
					cache: { type: 'boolean', default: true },
				},
			},
			execute: async (_id: string, params: any, signal: AbortSignal) => {
				try {
					return textResult(await service.fetch(params.url, {
						maxBytes: params.maxBytes, maxChars: params.maxChars, cache: params.cache, signal,
					}));
				} catch (error) { return textResult(webErrorArtifact(error, { operation: 'fetch' }), true); }
			},
		},
		check: {
			label: 'DevRules Source Check',
			description: 'Check one claim against fetched public source bodies and return passage IDs, offsets, hashes, source-quality signals, and explicit uncertainty.',
			parameters: {
				type: 'object', additionalProperties: false, required: ['claim', 'sources'],
				properties: {
					claim: { type: 'string', minLength: 1, maxLength: 2_000 },
					sources: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'string', minLength: 1, maxLength: 2_048 } },
				},
			},
			execute: async (_id: string, params: any, signal: AbortSignal) => {
				try {
					return textResult(await service.check(params.claim, params.sources, { fetchOptions: { signal } }));
				} catch (error) { return textResult(webErrorArtifact(error, { operation: 'check' }), true); }
			},
		},
		retrieve: {
			label: 'DevRules Get Search Content',
			description: 'Retrieve one bounded selection from the current session response cache by response ID; never dumps an unselected full context.',
			parameters: {
				type: 'object', additionalProperties: false, required: ['responseId'],
				properties: {
					responseId: { type: 'string', pattern: '^web-response-[0-9a-f]{24}$' },
					sourceIndex: { type: 'integer', minimum: 0 },
					findText: { type: 'string', minLength: 1, maxLength: 500 },
					maxChars: { type: 'integer', minimum: 128, maximum: 12_000, default: 4_000 },
				},
			},
			execute: async (_id: string, params: any) => {
				try {
					return textResult(await service.retrieve(params.responseId, {
						sourceIndex: params.sourceIndex, findText: params.findText, maxChars: params.maxChars,
					}));
				} catch (error) { return textResult(webErrorArtifact(error, { operation: 'retrieve' }), true); }
			},
		},
	};
}

export default function registerWebCapabilityExtension(pi: ExtensionAPI, options: Record<string, any> = {}) {
	const env = options.env || process.env;
	const service = options.service || createWebAcquisition({
		env,
		...runtimeServiceOptions(env),
		...(options.serviceOptions || {}),
	});
	const toolDefinitions = definitions(service);
	const registered: string[] = [];
	const workerTools: any[] = [];
	for (const [operation, name] of Object.entries(NAMESPACED_TOOLS)) {
		const definition = { name, ...(toolDefinitions as any)[operation] };
		pi.registerTool(definition);
		workerTools.push(definition);
		registered.push(name);
	}
	if (options.compatibilityAliases === true) {
		if (options.ownershipReadback !== 'unclaimed') {
			throw new Error('web compatibility aliases require an exact unclaimed ownership readback after legacy package removal');
		}
		for (const [operation, name] of Object.entries(COMPATIBILITY_TOOLS)) {
			pi.registerTool({ name, ...(toolDefinitions as any)[operation] });
			registered.push(name);
		}
	}
	return Object.freeze({ service, toolNames: Object.freeze(registered), workerTools: Object.freeze(workerTools), compatibilityAliases: options.compatibilityAliases === true });
}

export { COMPATIBILITY_TOOLS, NAMESPACED_TOOLS };
