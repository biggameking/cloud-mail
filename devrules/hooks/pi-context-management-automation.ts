import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import {
  CONTEXT_AUTOMATION_ENTRY_TYPE,
  CONTEXT_BLOCK_ENTRY_TYPE,
  CONTEXT_DEFAULTS,
  CONTEXT_OBSERVATION_BUFFER_ACTIVATION_TYPE,
  CONTEXT_OBSERVATION_BUFFER_ENTRY_TYPE,
  activateObservationBuffer,
  branchEndsInCompleteTurn,
  branchMessageItems,
  buildContextCacheTelemetry,
  contextStatus,
  createContextBlock,
  createContextReceiptWriter,
  createObservationBuffer,
  planAutomaticCompression,
  planObservationBuffer,
  projectMemoryCompactionSourceCharacters,
  replayContextBlocks,
  resolveCompressionRange,
  selectObservationBuffer,
} from './context-management/index.mjs';

type ModelState = Map<string, { model: any; lastActivityAt: number | null }>;

type ContextAutomationDependencies = {
  automationOptions: any;
  automationEnabled: () => boolean;
  inFlight: Set<string>;
  modelState: ModelState;
  branch: (ctx: ExtensionContext) => any[];
  sessionId: (ctx: ExtensionContext) => string;
  currentModel: (ctx: ExtensionContext) => any;
  latestActivityAt: (entries: any[]) => number | null;
  loadMemory: (ctx: ExtensionContext, request?: Record<string, unknown>) => Promise<any>;
  summarizeForMemory: (args: any) => Promise<any>;
  appendEntry: (customType: string, data: unknown) => unknown;
  appendMemoryBundle: (ctx: ExtensionContext, bundle: any) => Promise<any>;
  maybeReflect: (ctx: ExtensionContext, memory: any) => Promise<any>;
  safeErrorMessage: (error: unknown) => string;
  host: string;
};

function errorFrom(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}

function contextBlockSourceBudget(ctx: ExtensionContext) {
  return Math.min(
    40_000,
    Math.max(8_000, Math.trunc(Number((ctx.model as any)?.contextWindow || 32_000) * 1.2)),
  );
}

export function createContextAutomation({
  automationOptions,
  automationEnabled,
  inFlight,
  modelState,
  branch,
  sessionId,
  currentModel,
  latestActivityAt,
  loadMemory,
  summarizeForMemory,
  appendEntry,
  appendMemoryBundle,
  maybeReflect,
  safeErrorMessage,
  host,
}: ContextAutomationDependencies) {
  // Dedupes deferred-compression telemetry: one session entry per distinct
  // deferred planId instead of one per idle check.
  const lastDeferredPlanId = new Map<string, string>();
  // A compression or observation round that ends in an exception used to be
  // visible only as a transient UI warning, so the ledger could not answer
  // "did automatic reclaim run, defer, or throw?".
  const appendFailureReceipt = createContextReceiptWriter({ appendEntry, host });
  const maybeBufferObservation = async (
    ctx: ExtensionContext,
    entries: any[],
    items: any[],
    status: any,
    prompt = '',
  ) => {
    const plan = planObservationBuffer(status, items, entries, {
      ...automationOptions,
      maxSourceCharacters: Math.min(
        Number(automationOptions.maxSourceCharacters || 40_000),
        contextBlockSourceBudget(ctx),
      ),
    });
    if (!plan.triggered || !plan.startRef || !plan.endRef) return { status: 'not-needed', plan };
    const blocks = replayContextBlocks(entries);
    const range = resolveCompressionRange(items, plan.startRef, plan.endRef, blocks, { allowSettledTail: true });
    if (projectMemoryCompactionSourceCharacters(range.items) > contextBlockSourceBudget(ctx)) {
      return {
        status: 'not-needed',
        plan: { ...plan, triggered: false, reason: 'observation-source-exceeds-prompt-bound' },
      };
    }
    const memory = await loadMemory(ctx, { prompt });
    const generated = await summarizeForMemory({
      ctx,
      sourceItems: range.items,
      projectMemory: memory,
      sourceKind: 'context-block',
      signal: ctx.signal,
    });
    const buffer = createObservationBuffer({
      sessionId: sessionId(ctx),
      sourceItems: range.items,
      bundle: generated.bundle,
      modelKey: currentModel(ctx).key,
      usage: generated.usage,
    });
    appendEntry(CONTEXT_OBSERVATION_BUFFER_ENTRY_TYPE, buffer);
    return { status: 'buffered', plan, buffer, fallback: generated.fallback };
  };

  const maybeAutomaticCompress = async (
    ctx: ExtensionContext,
    phase: 'before-agent-start' | 'agent-settled' = 'before-agent-start',
    prompt = '',
  ) => {
    if (!automationEnabled()) return { status: 'disabled' };
    const identity = sessionId(ctx);
    if (inFlight.has(identity)) return { status: 'in-flight' };
    const entries = branch(ctx);
    const includeSettledTail = phase === 'agent-settled'
      && branchEndsInCompleteTurn(entries);
    const { items, status } = contextState(entries, includeSettledTail);
    const previous = modelState.get(identity);
    const plan = planAutomaticCompression(
      status,
      items,
      ctx.getContextUsage?.() || {},
      automationOptions,
      {
        currentModel: currentModel(ctx),
        previousModel: previous?.model || {},
        lastActivityAt: previous?.lastActivityAt || latestActivityAt(entries),
        now: Date.now(),
      },
    );
    if (!plan.triggered || !plan.startRef || !plan.endRef) {
      if (phase === 'agent-settled' && includeSettledTail) {
        inFlight.add(identity);
        try {
          return await maybeBufferObservation(ctx, entries, items, status, prompt);
        } catch (error) {
          appendFailureReceipt(identity, null, error, 'observation');
          if (ctx.hasUI) ctx.ui.notify(`DevRules automatic context observation deferred: ${errorFrom(error).message}`, 'warning');
          return { status: 'failed', plan, error: errorFrom(error).message };
        } finally {
          inFlight.delete(identity);
        }
      }
      // Pressure demanded compression but selection deferred (for example an
      // oversized oldest complete turn). Record the deferral once per distinct
      // plan so the decision is diagnosable instead of silently invisible.
      if (plan.reasons?.length && plan.deferredReason) {
        const lastDeferred = lastDeferredPlanId.get(identity);
        if (lastDeferred !== plan.planId) {
          lastDeferredPlanId.set(identity, plan.planId);
          appendEntry(CONTEXT_AUTOMATION_ENTRY_TYPE, {
            schemaVersion: 1,
            status: 'deferred',
            planId: plan.planId,
            host,
            reasons: plan.reasons,
            deferredReason: plan.deferredReason,
            usagePercent: plan.usagePercent,
            createdAt: new Date().toISOString(),
          });
        }
      }
      return { status: 'not-needed', plan };
    }
    inFlight.add(identity);
    try {
      const blocks = replayContextBlocks(entries);
      const memory = await loadMemory(ctx, { prompt });
      const buffered = phase === 'before-agent-start'
        ? selectObservationBuffer(entries, items, plan, blocks)
        : null;
      const range = buffered?.range || resolveCompressionRange(items, plan.startRef, plan.endRef, blocks, {
        allowSettledTail: includeSettledTail,
      });
      const generated = buffered
        ? { bundle: buffered.buffer.bundle, usage: buffered.buffer.usage, fallback: null }
        : await summarizeForMemory({
          ctx,
          sourceItems: range.items,
          projectMemory: memory,
          sourceKind: 'context-block',
          signal: ctx.signal,
          maxSourceChars: plan.escalatedOversizedTurn
            ? Number(automationOptions.emergencySourceCharacters)
            : undefined,
        });
      const block = buffered
        ? activateObservationBuffer(buffered, { sessionId: identity, tier: 'T1' })
        : createContextBlock({
          sessionId: identity,
          sourceItems: range.items,
          summary: generated.bundle.summary,
          tier: 'T1',
        });
      appendEntry(CONTEXT_BLOCK_ENTRY_TYPE, block);
      if (buffered) appendEntry(CONTEXT_OBSERVATION_BUFFER_ACTIVATION_TYPE, {
        schemaVersion: 1,
        bufferId: buffered.buffer.bufferId,
        blockId: block.blockId,
        activatedAt: new Date().toISOString(),
      });
      let memoryWrite;
      try {
        memoryWrite = await appendMemoryBundle(ctx, generated.bundle);
      } catch (error) {
        memoryWrite = { status: 'failed', reason: safeErrorMessage(error) };
      }
      let reflection;
      try {
        reflection = await maybeReflect(ctx, memory);
      } catch (error) {
        reflection = { status: 'failed', reason: safeErrorMessage(error) };
      }
      const telemetry = buildContextCacheTelemetry({
        sourceCharacterCount: range.items.reduce((sum: number, item: any) => sum + String(item.text || '').length, 0),
        summaryCharacterCount: generated.bundle.summary.length,
        sourceMessageCount: range.items.length,
        sourceTurnCount: range.turnCount || range.items.filter((item: any) => item.role === 'user').length,
        activation: plan.cache,
        modelUsage: generated.usage,
        usageScope: buffered ? 'prepared-observation-generation' : 'activation-summary-generation',
        promptEnvelope: memory.cacheEnvelope,
      });
      appendEntry(CONTEXT_AUTOMATION_ENTRY_TYPE, {
        schemaVersion: 1,
        status: 'compressed',
        planId: plan.planId,
        host,
        blockId: block.blockId,
        bundleId: generated.bundle.bundleId,
        sourceDigest: block.sourceDigest,
        reasons: plan.reasons,
        signals: plan.signals,
        turnCount: range.turnCount,
        sourceMessageCount: range.items.length,
        bufferId: buffered?.buffer.bufferId || null,
        fallback: generated.fallback,
        memoryWrite,
        reflection,
        telemetry,
        createdAt: new Date().toISOString(),
      });
      return { status: 'compressed', plan, block, bundle: generated.bundle, memoryWrite, reflection, telemetry };
    } catch (error) {
      appendFailureReceipt(identity, plan, error, 'compression');
      if (ctx.hasUI) ctx.ui.notify(`DevRules automatic context compression deferred: ${errorFrom(error).message}`, 'warning');
      return { status: 'failed', plan, error: errorFrom(error).message };
    } finally {
      inFlight.delete(identity);
    }
  };

  return Object.freeze({ maybeAutomaticCompress });
}

function contextState(entries: any[], includeSettledTail: boolean) {
  const items = branchMessageItems(entries);
  const status = contextStatus(entries, [], {
    nudgeMessageCount: CONTEXT_DEFAULTS.nudgeMessageCount,
    nudgeCharacterCount: CONTEXT_DEFAULTS.nudgeCharacterCount,
    includeSettledTail,
  });
  let lastCompactionIndex = -1;
  for (let index = 0; index < entries.length; index += 1) {
    if (entries[index]?.type === 'compaction') lastCompactionIndex = index;
  }
  if (lastCompactionIndex < 0) return { items, status };
  const compaction = entries[lastCompactionIndex];
  const keptIndex = entries.findIndex((entry) => entry?.id === compaction.firstKeptEntryId);
  const activeEntryIndex = keptIndex >= 0 ? keptIndex : lastCompactionIndex + 1;
  const messageOffset = entries.slice(0, activeEntryIndex).filter((entry) => entry?.type === 'message').length;
  const activeItems = items.slice(messageOffset);
  const activeRefs = new Set(activeItems.map(({ ref }) => ref));
  return {
    items,
    status: {
      ...status,
      sessionMessageCount: activeItems.length,
      estimatedChars: activeItems.reduce((sum, item) => sum + item.text.length, 0),
      compressibleRanges: status.compressibleRanges.filter((range) => (
        activeRefs.has(range.startRef) && activeRefs.has(range.endRef)
      )),
    },
  };
}
