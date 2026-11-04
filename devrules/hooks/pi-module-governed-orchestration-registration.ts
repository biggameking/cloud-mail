import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerDeclarativeOrchestrationExtension from './pi-declarative-orchestration-extension.ts';

type WebService = { workerTools: unknown[] };
type ModuleContext = { services: Map<string, unknown> };

export default function registerGovernedOrchestrationModule(
	pi: ExtensionAPI,
	context: ModuleContext,
) {
	const web = context.services.get('web-acquisition') as WebService | undefined;
	if (!web || !Array.isArray(web.workerTools)) {
		throw new Error('governed-orchestration requires the web-acquisition service');
	}
	return registerDeclarativeOrchestrationExtension(pi, {
		workerTools: web.workerTools,
		capabilityToolMap: {
			'web.search': ['devrules_web_search'],
			'web.fetch': ['devrules_fetch_content'],
			'web.check': ['devrules_source_check'],
			'web.retrieve': ['devrules_get_search_content'],
		},
	});
}
