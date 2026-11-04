import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerWorkflowLiveness from './pi-workflow-liveness-extension.ts';

type RoutingService = {
  continuationContext(prompt?: string): string;
  workflowDescriptor(): { planId: string; routeIds: string[]; criterionIds: string[] };
};
type ModuleContext = { services: Map<string, unknown> };

export default function registerWorkflowLivenessModule(pi: ExtensionAPI, context: ModuleContext) {
  const routing = context.services.get('routing-runtime') as RoutingService | undefined;
  if (!routing
    || typeof routing.continuationContext !== 'function'
    || typeof routing.workflowDescriptor !== 'function') {
    throw new Error('workflow-liveness requires the routing-runtime service');
  }
  return registerWorkflowLiveness(pi, { routing });
}
