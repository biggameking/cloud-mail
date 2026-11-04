import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerContextEvidenceExtension from './pi-context-evidence-extension.ts';
import registerContextManagementExtension from './pi-context-management-extension.ts';

type ModuleContext = {
  services: Map<string, unknown>;
};

type ProjectMemoryService = {
  load(cwd: string, options?: Record<string, unknown>): Promise<unknown>;
  gameContext?(cwd: string, request?: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
  record(cwd: string, bundle: unknown): Promise<unknown>;
  planReflection(cwd: string, options?: Record<string, unknown>): Promise<unknown>;
};

export default function registerContextManagementModule(pi: ExtensionAPI, context: ModuleContext) {
  const projectMemory = context.services.get('project-memory') as ProjectMemoryService | undefined;
  const contextManagement = registerContextManagementExtension(pi, { hostId: 'pi', projectMemory });
  const contextEvidence = registerContextEvidenceExtension(pi, { hostId: 'pi' });
  return Object.freeze({
    ...contextManagement,
    toolNames: Object.freeze([...contextManagement.toolNames, ...contextEvidence.toolNames]),
    contextEvidence,
  });
}
