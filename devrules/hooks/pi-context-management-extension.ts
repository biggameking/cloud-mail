import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import {
  CONTEXT_AUTOMATION_ENTRY_TYPE,
  CONTEXT_AUTOMATION_DEFAULTS,
  CONTEXT_BLOCK_ENTRY_TYPE,
  CONTEXT_OBSERVATION_BUFFER_ACTIVATION_TYPE,
  CONTEXT_OBSERVATION_BUFFER_ENTRY_TYPE,
  CONTEXT_DEFAULTS,
  CONTEXT_MEMORY_ENTRY_TYPE,
  buildProjectMemoryCompactionPrompt,
  bundleFromProjectMemoryModelOutput,
  contextStatus,
  createContextReceiptWriter,
  fallbackProjectMemoryBundle,
  normalizeContextModel,
  replayObservationBuffers,
} from './context-management/index.mjs';
import {
  buildProjectMemoryReflectionPrompt,
  bundleFromProjectMemoryReflectionOutput,
  memoryScopeForSession,
} from './project-memory/index.mjs';
import { loadPiContextMemory, type ProjectMemoryService } from './pi-context-game-memory.ts';
import { createContextAutomation } from './pi-context-management-automation.ts';
import { registerContextManagementLifecycle } from './pi-context-management-lifecycle.ts';
import { createContextTools, TOOL_NAMES } from './pi-context-management-tools.ts';
import { privateProjectIdentity, redactRetrospectiveText } from './retrospective-privacy.mjs';

type ContextManagementOptions = {
  hostId?: string;
  automation?: Record<string, unknown> & { enabled?: boolean };
  projectMemory?: ProjectMemoryService;
};

function branch(ctx: ExtensionContext) {
  return ctx.sessionManager.getBranch();
}

function sessionId(ctx: ExtensionContext) {
  return String(ctx.sessionManager.getSessionId?.() || 'pi-session');
}

function currentModel(ctx: ExtensionContext) {
  return normalizeContextModel({
    provider: (ctx.model as any)?.provider,
    modelId: (ctx.model as any)?.modelId || (ctx.model as any)?.id,
    promptCacheRetention: (ctx.model as any)?.promptCacheRetention,
    cacheRetention: (ctx.model as any)?.cacheRetention,
    cacheTtlMs: (ctx.model as any)?.cacheTtlMs,
  });
}

function latestActivityAt(entries: any[]) {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const timestamp = Number(entries[index]?.message?.timestamp || entries[index]?.createdAt || 0);
    if (Number.isFinite(timestamp) && timestamp > 0) return timestamp;
  }
  return null;
}

function errorFrom(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}

function safeErrorMessage(error: unknown) {
  return redactRetrospectiveText(errorFrom(error).message, { maxChars: 240 }).text || 'unknown error';
}

function currentStatus(ctx: ExtensionContext, currentMessages: unknown[] = []) {
  const entries = branch(ctx);
  const status = contextStatus(entries, currentMessages, {
    nudgeMessageCount: CONTEXT_DEFAULTS.nudgeMessageCount,
    nudgeCharacterCount: CONTEXT_DEFAULTS.nudgeCharacterCount,
  });
  const buffers = replayObservationBuffers(entries);
  return {
    ...status,
    activeBufferCount: buffers.length,
    activeBuffers: buffers.map((buffer) => ({
      bufferId: buffer.bufferId,
      startRef: buffer.sourceRefs[0],
      endRef: buffer.sourceRefs.at(-1),
      sourceMessageCount: buffer.sourceRefs.length,
      modelKey: buffer.modelKey,
    })),
  };
}

function modelText(response: any) {
  return (Array.isArray(response?.content) ? response.content : [])
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
    .trim();
}

function projectIdFallback(ctx: ExtensionContext) {
  return privateProjectIdentity(ctx.cwd, { includeLabel: false }).projectRef;
}

async function memoryLoadout(
  ctx: ExtensionContext,
  service?: ProjectMemoryService,
  request: Record<string, unknown> = {},
) {
  return loadPiContextMemory(service, ctx.cwd, sessionId(ctx), request);
}

async function summarizeForMemory({
  ctx,
  sourceItems,
  projectMemory,
  sourceKind,
  previousSummary = '',
  signal,
  maxSourceChars,
}: {
  ctx: ExtensionContext;
  sourceItems: any[];
  projectMemory: any;
  sourceKind: 'context-block' | 'native-compaction';
  previousSummary?: string;
  signal?: AbortSignal;
  maxSourceChars?: number;
}) {
  const createdAt = new Date().toISOString();
  const scope = memoryScopeForSession(
    projectMemory.projectId || projectIdFallback(ctx),
    sessionId(ctx),
  );
  if (!ctx.model) {
    return {
      bundle: fallbackProjectMemoryBundle({
        projectId: projectMemory.projectId || projectIdFallback(ctx),
        sourceItems,
        host: 'pi',
        sourceKind,
        previousSummary,
        scope,
        createdAt,
      }),
      usage: undefined,
      fallback: 'model-unavailable',
    };
  }
  try {
    const prompt = buildProjectMemoryCompactionPrompt({
      sourceItems,
      projectMemoryLoadout: projectMemory.loadout,
      previousSummary,
      mode: sourceKind,
      maxMemoryChars: projectMemory.gameContext?.status === 'injected' ? 32_000 : 18_000,
      maxSourceChars: Math.min(
        Number.isFinite(Number(maxSourceChars)) && Number(maxSourceChars) > 0
          ? Number(maxSourceChars)
          : (sourceKind === 'context-block' ? 40_000 : 160_000),
        Math.max(8_000, Math.trunc(Number(ctx.model.contextWindow || 32_000) * 1.2)),
      ),
    });
    const response = await ctx.modelRegistry.complete(ctx.model, {
      messages: [{
        role: 'user',
        content: [{ type: 'text', text: prompt }],
        timestamp: Date.now(),
      }],
    }, {
      maxTokens: 4_096,
      signal,
      cacheRetention: 'none',
    });
    const text = modelText(response);
    if (!text) throw new Error('structured compaction response was empty');
    return {
      bundle: bundleFromProjectMemoryModelOutput({
        text,
        projectId: projectMemory.projectId || projectIdFallback(ctx),
        sourceItems,
        host: 'pi',
        sourceKind,
        previousSummary,
        scope,
        createdAt,
      }),
      usage: response.usage,
      fallback: null,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      bundle: fallbackProjectMemoryBundle({
        projectId: projectMemory.projectId || projectIdFallback(ctx),
        sourceItems,
        host: 'pi',
        sourceKind,
        previousSummary,
        scope,
        createdAt,
      }),
      usage: undefined,
      fallback: safeErrorMessage(error),
    };
  }
}

function contextBlockSourceBudget(ctx: ExtensionContext) {
  return Math.min(
    40_000,
    Math.max(8_000, Math.trunc(Number((ctx.model as any)?.contextWindow || 32_000) * 1.2)),
  );
}

async function reflectProjectMemory({ ctx, plan, signal }: { ctx: ExtensionContext; plan: any; signal?: AbortSignal }) {
  if (!ctx.model) return { status: 'skipped', reason: 'model-unavailable' };
  try {
    const prompt = buildProjectMemoryReflectionPrompt({
      plan,
      maxSourceChars: Math.max(8_000, Math.trunc(Number((ctx.model as any).contextWindow || 32_000) * 1.2)),
    });
    const response = await ctx.modelRegistry.complete(ctx.model, {
      messages: [{
        role: 'user',
        content: [{ type: 'text', text: prompt }],
        timestamp: Date.now(),
      }],
    }, {
      maxTokens: 4_096,
      signal,
      cacheRetention: 'none',
    });
    const text = modelText(response);
    if (!text) throw new Error('project memory reflection response was empty');
    return {
      status: 'reflected',
      bundle: bundleFromProjectMemoryReflectionOutput({
        text,
        projectId: plan.sourceBundles[0].projectId,
        plan,
        host: 'pi',
      }),
      usage: response.usage,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { status: 'failed', reason: safeErrorMessage(error) };
  }
}


export default function registerContextManagementExtension(pi: ExtensionAPI, options: ContextManagementOptions = {}) {
  const appendEntry = pi.appendEntry.bind(pi);
  const projectMemory = options.projectMemory;
  const automationOptions = { ...CONTEXT_AUTOMATION_DEFAULTS, ...(options.automation || {}) };
  const inFlight = new Set<string>();
  const modelState = new Map<string, { model: any; lastActivityAt: number | null }>();
  const definitions = createContextTools({ appendEntry, branch, sessionId, currentStatus });

  pi.registerFlag('devrules-context-auto', {
    description: 'Automatic Pi context checkpoints and project-memory candidates (on|off)',
    type: 'string',
    default: 'on',
  });

  const automationEnabled = () => {
    const flag = String(pi.getFlag('devrules-context-auto') ?? 'on').trim().toLowerCase();
    return automationOptions.enabled !== false && !['off', 'false', '0', 'disabled'].includes(flag);
  };

  const appendMemoryBundle = async (ctx: ExtensionContext, bundle: any) => {
    const exists = branch(ctx).some((entry) => (
      entry?.type === 'custom'
      && entry.customType === CONTEXT_MEMORY_ENTRY_TYPE
      && entry.data?.bundleId === bundle.bundleId
    ));
    if (!exists) appendEntry(CONTEXT_MEMORY_ENTRY_TYPE, bundle);
    if (!projectMemory) return { status: 'skipped', reason: 'project-memory-service-unavailable' };
    return projectMemory.record(ctx.cwd, bundle);
  };

  const maybeReflect = async (ctx: ExtensionContext, memory: any) => {
    if (!projectMemory?.planReflection) return { status: 'skipped', reason: 'project-memory-reflection-unavailable' };
    const scope = memoryScopeForSession(memory.projectId || projectIdFallback(ctx), sessionId(ctx));
    const plan = await projectMemory.planReflection(ctx.cwd, {
      sessionId: sessionId(ctx),
      scope,
      reflectionBundleCount: (automationOptions as any).reflectionBundleCount,
      reflectionObservationChars: (automationOptions as any).reflectionObservationChars,
      maxSourceChars: Math.max(8_000, Math.trunc(Number((ctx.model as any)?.contextWindow || 32_000) * 1.2)),
    });
    if (!plan.triggered) return { status: 'not-needed', plan };
    const reflected = await reflectProjectMemory({ ctx, plan, signal: ctx.signal });
    if (reflected.status !== 'reflected') return { ...reflected, plan };
    const memoryWrite = await appendMemoryBundle(ctx, reflected.bundle);
    return { ...reflected, plan, memoryWrite };
  };

  const { maybeAutomaticCompress } = createContextAutomation({
    automationOptions,
    automationEnabled,
    inFlight,
    modelState,
    branch,
    sessionId,
    currentModel,
    latestActivityAt,
    loadMemory: (ctx, request) => memoryLoadout(ctx, projectMemory, request),
    summarizeForMemory,
    appendEntry,
    appendMemoryBundle,
    maybeReflect,
    safeErrorMessage,
    host: options.hostId || 'pi',
  });

  for (const definition of Object.values(definitions)) {
    pi.registerTool(definition as any);
  }

  registerContextManagementLifecycle(pi, {
    branch,
    sessionId,
    currentModel,
    latestRecordedModel: (entries) => {
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const message = entries[index]?.message;
        const model = normalizeContextModel({
          provider: message?.provider || message?.providerId,
          modelId: message?.modelId || message?.model,
        });
        if (model.key) return model;
      }
      return null;
    },
    latestActivityAt,
    currentStatus,
    statusText: (status) => [
      `context messages=${status.sessionMessageCount}; current=${status.currentContextMessageCount}; chars=${status.estimatedChars}`,
      `blocks=${status.activeBlockCount}; buffers=${status.activeBufferCount || 0}; hidden=${status.hiddenMessageCount}; nativeCompactions=${status.nativeCompactionCount}`,
      `compressibleRanges=${status.compressibleRanges.length}`,
    ].join(' · '),
    automationEnabled,
    maybeAutomaticCompress,
    appendMemoryBundle,
    loadMemory: (ctx) => memoryLoadout(ctx, projectMemory),
    summarizeForMemory,
    appendContextReceipt: createContextReceiptWriter({
      appendEntry,
      host: options.hostId || 'pi',
    }),
    modelState,
  });

  return Object.freeze({
    toolNames: Object.freeze(Object.values(TOOL_NAMES)),
    entryType: CONTEXT_BLOCK_ENTRY_TYPE,
    memoryEntryType: CONTEXT_MEMORY_ENTRY_TYPE,
    observationBufferEntryType: CONTEXT_OBSERVATION_BUFFER_ENTRY_TYPE,
    observationBufferActivationType: CONTEXT_OBSERVATION_BUFFER_ACTIVATION_TYPE,
    automationEntryType: CONTEXT_AUTOMATION_ENTRY_TYPE,
    automation: Object.freeze({ host: options.hostId || 'pi', defaultEnabled: true }),
  });
}

export { TOOL_NAMES };
