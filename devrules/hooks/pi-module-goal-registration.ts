import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerGoalExtension from './pi-global-goal-extension.ts';

type RoutingService = { continuationContext(prompt?: string): string };
type ModuleContext = { services: Map<string, unknown> };

export default function registerGoalModule(pi: ExtensionAPI, context: ModuleContext) {
	const routing = context.services.get('routing-runtime') as RoutingService | undefined;
	if (!routing || typeof routing.continuationContext !== 'function') {
		throw new Error('goal-kernel requires the routing-runtime service');
	}
	return registerGoalExtension(pi, {
		continuationContext: routing.continuationContext.bind(routing),
		getOrchestrationController: () => {
			const orchestration = context.services.get('governed-orchestration') as {
				controller?: { invokeFreshRole?: (...args: any[]) => Promise<any> };
			} | undefined;
			return typeof orchestration?.controller?.invokeFreshRole === 'function' ? orchestration.controller : null;
		},
		compatibilityAliases: false,
	});
}
