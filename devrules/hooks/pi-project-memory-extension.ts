import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import {
  GAME_CONTEXT_HOST_RECEIPT_ENTRY_TYPE,
  buildGameProductionHostContext,
  loadProjectMemory,
  planProjectMemoryReflection,
  publicProjectMemoryStatus,
  createBoundedFailureReceiptWriter,
  recordProjectMemoryBundle,
  searchProjectMemory,
} from './project-memory/index.mjs';

const PROJECT_MEMORY_RECEIPT_ENTRY_TYPE = 'devrules-project-memory-receipt';

const TOOL_NAMES = Object.freeze({
  status: 'devrules_project_memory_status',
  search: 'devrules_project_memory_search',
});

function result(value: unknown) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    details: value,
  };
}

function sessionId(ctx: ExtensionContext) {
  return String(ctx.sessionManager?.getSessionId?.() || '');
}

function errorFrom(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}

export default function registerProjectMemoryExtension(pi: ExtensionAPI, options: Record<string, unknown> = {}) {
  const appendReceipt = createBoundedFailureReceiptWriter({
    appendEntry: (customType: string, data: unknown) => (pi as any).appendEntry(customType, data),
    entryType: PROJECT_MEMORY_RECEIPT_ENTRY_TYPE,
    host: String(options.hostId || 'pi'),
  });
  const load = (cwd: string, loadOptions: Record<string, unknown> = {}) => (
    loadProjectMemory(cwd, { ...options, ...loadOptions })
  );
  const search = (cwd: string, query: string, searchOptions: Record<string, unknown> = {}) => (
    searchProjectMemory(cwd, query, { ...options, ...searchOptions })
  );
  const record = (cwd: string, bundle: unknown) => recordProjectMemoryBundle(cwd, bundle, options);
  const planReflection = async (cwd: string, reflectionOptions: Record<string, unknown> = {}) => {
    const loaded = await load(cwd, reflectionOptions);
    return planProjectMemoryReflection(loaded, reflectionOptions);
  };
  const gameContext = (cwd: string, request: Record<string, unknown> = {}, contextOptions: Record<string, unknown> = {}) => (
    buildGameProductionHostContext(cwd, request, { ...options, ...contextOptions })
  );

  pi.registerTool({
    name: TOOL_NAMES.status,
    label: 'DevRules Project Memory Status',
    description: 'Report the current project-scoped memory authority, device-private candidate count, and privacy or initialization limitations. Does not expose raw private paths or transcripts.',
    promptSnippet: 'Inspect project-scoped canonical and candidate memory status',
    promptGuidelines: [
      'Treat device-private project memory as candidate evidence; it never overrides current instructions, live repository evidence, or Project Truth.',
    ],
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    async execute(_toolCallId: string, _params: unknown, _signal: AbortSignal, _onUpdate: unknown, ctx: ExtensionContext) {
      return result(publicProjectMemoryStatus(await load(ctx.cwd, { sessionId: sessionId(ctx) })));
    },
  } as any);

  pi.registerTool({
    name: TOOL_NAMES.search,
    label: 'DevRules Project Memory Search',
    description: 'Search bounded canonical project memory and device-private memory candidates within the exact current project identity. Results retain authority labels and never search another project.',
    promptSnippet: 'Search bounded project memory with authority labels',
    promptGuidelines: [
      'Use project memory search when compact injected state is insufficient; verify volatile facts against live sources before acting.',
    ],
    parameters: {
      type: 'object', additionalProperties: false,
      required: ['query'],
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 500 },
        limit: { type: 'integer', minimum: 1, maximum: 8 },
      },
    },
    async execute(_toolCallId: string, params: any, _signal: AbortSignal, _onUpdate: unknown, ctx: ExtensionContext) {
      return result(await search(ctx.cwd, params.query, { limit: params.limit, sessionId: sessionId(ctx) }));
    },
  } as any);

  pi.on('before_agent_start', async (event: any, ctx) => {
    try {
      const memory = await load(ctx.cwd, { sessionId: sessionId(ctx) });
      const domain = await gameContext(ctx.cwd, {
        host: 'pi',
        event: 'before_agent_start',
        prompt: String(event.prompt || ''),
      });
      if (domain.receipt && typeof (pi as any).appendEntry === 'function') {
        (pi as any).appendEntry(GAME_CONTEXT_HOST_RECEIPT_ENTRY_TYPE, domain.receipt);
      }
      const injected = [memory.active ? memory.loadout : '', domain.additionalContext].filter(Boolean).join('\n\n');
      if (!injected) return undefined;
      return { systemPrompt: `${event.systemPrompt}\n\n${injected}` };
    } catch (error) {
      // Project memory silently stops reaching the prompt when this throws; the
      // agent keeps working with less context and nothing records why.
      appendReceipt(sessionId(ctx), null, error, 'project-memory-injection');
      if (ctx.hasUI) ctx.ui.notify(`DevRules project-memory injection deferred: ${errorFrom(error).message}`, 'warning');
      return undefined;
    }
  });

  return Object.freeze({
    host: 'pi',
    automaticCapture: 'candidate-only',
    toolNames: Object.freeze(Object.values(TOOL_NAMES)),
    load,
    gameContext,
    planReflection,
    search,
    record,
  });
}

export { TOOL_NAMES as PROJECT_MEMORY_TOOL_NAMES };
