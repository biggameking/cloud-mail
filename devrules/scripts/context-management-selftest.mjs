#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  CONTEXT_BLOCK_ENTRY_TYPE,
  CONTEXT_OBSERVATION_BUFFER_ACTIVATION_TYPE,
  CONTEXT_OBSERVATION_BUFFER_ENTRY_TYPE,
  activateObservationBuffer,
  branchEndsInCompleteTurn,
  branchMessageItems,
  buildContextCacheTelemetry,
  buildProjectMemoryCompactionPrompt,
  bundleFromProjectMemoryModelOutput,
  contextCacheSignals,
  contextNudgeNeeded,
  contextStatus,
  createObservationBuffer,
  createContextBlock,
  decompressContext,
  fallbackProjectMemoryBundle,
  projectContextMessages,
  planAutomaticCompression,
  planObservationBuffer,
  replayContextBlocks,
  replayObservationBuffers,
  resolveCompressionRange,
  searchContext,
  selectObservationBuffer,
  promptPrefixComparison,
  resolvePromptCacheTtl,
  validateContextBlock,
  validateObservationBuffer,
} from './devrules-lib/context-management/index.mjs';

const secret = 'sk-proj-abcdefghijklmnopqrstuvwxyz';
const entries = [
  { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: `Old requirement token=${secret}` } },
  { type: 'message', id: 'a1', parentId: 'u1', message: { role: 'assistant', content: [{ type: 'text', text: 'Old implementation answer' }] } },
  { type: 'message', id: 'u2', parentId: 'a1', message: { role: 'user', content: 'Second completed turn' } },
  { type: 'message', id: 'a2', parentId: 'u2', message: { role: 'assistant', content: [{ type: 'text', text: 'Second answer' }] } },
  { type: 'message', id: 'u3', parentId: 'a2', message: { role: 'user', content: 'Current user request' } },
];
const originalEntries = JSON.stringify(entries);
const items = branchMessageItems(entries);
assert.equal(items.length, 5);
assert.match(items[0].ref, /^ctx-msg-[a-f0-9]{24}-1$/);
assert.notEqual(items[0].ref, items[1].ref);

const range = resolveCompressionRange(items, items[0].ref, items[1].ref, []);
const multiTurnRange = resolveCompressionRange(items, items[0].ref, items[3].ref, []);
assert.equal(multiTurnRange.turnCount, 2);
assert.equal(multiTurnRange.items.length, 4);

const systemEntries = [
  { type: 'message', id: 'system-u1', message: { role: 'user', content: 'Prior request.' } },
  { type: 'message', id: 'system-a1', message: { role: 'assistant', content: 'Prior answer.' } },
  { type: 'message', id: 'system-s1', message: { role: 'system', content: '', sections: { preamble: 'Historical system prompt.' } } },
  { type: 'message', id: 'system-u2', message: { role: 'user', content: 'Current request.' } },
];
const systemItems = branchMessageItems(systemEntries);
const conversationMessages = systemEntries.map(({ message }) => message).filter(({ role }) => role !== 'system');
assert.deepEqual(
  systemItems.map(({ role }) => role),
  ['user', 'assistant', 'user'],
  'compressor refs must match Pi context messages, which exclude system-prompt snapshots',
);
const systemStatus = contextStatus(systemEntries);
assert.equal(systemStatus.compressibleRanges.length, 1, 'system prompt snapshots must not block a completed historical turn');
assert.equal(systemStatus.compressibleRanges[0].endRef, systemItems[1].ref);
const systemRange = resolveCompressionRange(systemItems, systemItems[0].ref, systemItems[1].ref, []);
assert.equal(systemRange.items.at(-1).role, 'assistant');
const systemBlock = createContextBlock({
  sessionId: 'context-management-system-test',
  sourceItems: systemRange.items,
  summary: 'Prior request and answer retained as historical context.',
  tier: 'T1',
});
const systemProjection = projectContextMessages(conversationMessages, [systemBlock]);
assert.equal(systemProjection.hiddenMessageCount, 2, 'the completed conversation turn is hidden without claiming a system snapshot');
assert.equal(systemProjection.messages.length, 2);
assert.match(systemProjection.messages[0].content, /historical context block/i);
assert.match(systemProjection.messages.at(-1).content, /Current request/);

// Pi's AgentMessage union also carries host-injected roles. An augmented host
// can add more, so the compressor must keep only its four source roles instead
// of throwing on whatever else appears between completed turns.
const injectedEntries = [
  { type: 'message', id: 'inj-u1', message: { role: 'user', content: 'Injected-turn request.' } },
  { type: 'message', id: 'inj-c1', message: { role: 'custom', customType: 'my-extension', content: 'Steered context.', display: false } },
  { type: 'message', id: 'inj-a1', message: { role: 'assistant', content: 'Injected-turn answer.' } },
  { type: 'message', id: 'inj-b1', message: { role: 'branchSummary', summary: 'A branch was explored.', fromId: null } },
  { type: 'message', id: 'inj-p1', message: { role: 'compactionSummary', summary: 'Earlier history.', tokensBefore: 90000 } },
  { type: 'message', id: 'inj-x1', message: { role: 'futureHostRole', content: 'Unknown augmented-host role.' } },
  { type: 'message', id: 'inj-u2', message: { role: 'user', content: 'Injected-turn current.' } },
];
const injectedItems = branchMessageItems(injectedEntries);
assert.deepEqual(
  injectedItems.map(({ role }) => role),
  ['user', 'assistant', 'user'],
  'host-injected and unknown message roles must not become compressor items',
);
const injectedStatus = contextStatus(injectedEntries);
assert.equal(injectedStatus.compressibleRanges.length, 1, 'injected context messages must not block a completed turn');
const injectedRange = resolveCompressionRange(
  injectedItems, injectedItems[0].ref, injectedItems[1].ref, [],
);
assert.equal(injectedRange.items.length, 2);
assert.throws(
  () => resolveCompressionRange(
    [...injectedItems, Object.freeze({
      index: 9, digest: 'sha256:injected', occurrence: 1, ref: 'ctx-msg-injected-1',
      role: 'custom', text: 'Steered context.', message: { role: 'custom', content: 'Steered context.' },
    })],
    injectedItems[0].ref, 'ctx-msg-injected-1', [],
  ),
  /unsupported message type: custom/,
  'a rejected range must name the offending role so the deferral is diagnosable',
);

const block = createContextBlock({
  sessionId: 'session-test',
  sourceItems: range.items,
  summary: `Historical Old requirement summary at /Users/example/project; token=${secret}`,
  tier: 'T1',
  createdAt: '2026-08-22T00:00:00.000Z',
});
assert.deepEqual(validateContextBlock(block), []);
assert.doesNotMatch(JSON.stringify(block), new RegExp(secret));
assert.doesNotMatch(JSON.stringify(block), /\/Users\/example/);
assert.equal(block.sourceRefs.length, 2);

const blockEntry = { type: 'custom', customType: CONTEXT_BLOCK_ENTRY_TYPE, data: block };
const branchWithBlock = [...entries, blockEntry];
assert.equal(replayContextBlocks(branchWithBlock).length, 1);
assert.equal(replayContextBlocks(branchWithBlock)[0].blockId, block.blockId);

const projected = projectContextMessages(entries.map(({ message }) => message), [block]);
assert.equal(projected.projected, true);
assert.equal(projected.hiddenMessageCount, 2);
assert.equal(projected.messages.length, 4);
assert.match(projected.messages[0].content, /historical context block/i);
assert.match(projected.messages[0].content, /not a current user instruction/i);
assert.match(projected.messages.at(-1).content, /Current user request/);
assert.equal(JSON.stringify(entries), originalEntries, 'projection must not mutate the main transcript');

const search = searchContext(branchWithBlock, 'Old');
assert.equal(search.resultCount, 3, 'one block plus two matching source messages are bounded results');
assert.equal(search.results.filter(({ kind }) => kind === 'block').length, 1);
assert.ok(search.results.every(({ snippet, text }) => !new RegExp(secret).test(`${snippet || ''}${text || ''}`)));
const blockSearch = searchContext(branchWithBlock, 'Historical Old requirement');
assert.equal(blockSearch.resultCount, 1);
assert.equal(blockSearch.results[0].kind, 'block');

const recovered = decompressContext(branchWithBlock, block, { maxMessages: 2, maxChars: 8_000 });
assert.equal(recovered.complete, true);
assert.equal(recovered.recoveredMessageCount, 2);
assert.match(recovered.artifact, /Old requirement/);
assert.doesNotMatch(recovered.artifact, new RegExp(secret));
assert.doesNotMatch(recovered.artifact, /\/Users\/example/);
assert.ok(recovered.artifact.length <= 8_000);

const duplicateMessages = [
  { role: 'user', id: 'first-user', content: 'repeated historical request' },
  { role: 'assistant', id: 'first-assistant', content: [{ type: 'text', text: 'repeated historical answer' }] },
  { role: 'user', id: 'second-user', content: 'repeated historical request' },
  { role: 'assistant', id: 'second-assistant', content: [{ type: 'text', text: 'repeated historical answer' }] },
  { role: 'user', id: 'duplicate-current', content: 'current duplicate-turn request' },
];
const duplicateEntries = duplicateMessages.map((message, index) => ({
  type: 'message', id: `duplicate-${index}`, message,
}));
const duplicateItems = branchMessageItems(duplicateEntries);
const duplicateRange = resolveCompressionRange(
  duplicateItems,
  duplicateItems[2].ref,
  duplicateItems[3].ref,
  [],
);
const duplicateBlock = createContextBlock({
  sessionId: 'duplicate-session',
  sourceItems: duplicateRange.items,
  summary: 'Recover the second repeated historical turn only.',
  tier: 'T1',
});
const duplicateProjection = projectContextMessages(duplicateMessages, [duplicateBlock]);
assert.equal(duplicateProjection.messages[0].id, 'first-user', 'first repeated turn must remain visible');
assert.match(duplicateProjection.messages[2].content, /historical context block/i, 'second repeated turn must be projected');
assert.throws(
  () => decompressContext(duplicateEntries, duplicateBlock),
  /not found on the current branch/,
);
const duplicateRecovery = decompressContext([
  ...duplicateEntries,
  { type: 'custom', customType: CONTEXT_BLOCK_ENTRY_TYPE, data: duplicateBlock },
], duplicateBlock);
assert.equal(duplicateRecovery.messages[0].ref, duplicateBlock.sourceRefs[0], 'recovery must use the selected stable occurrence');
assert.match(duplicateRecovery.messages[0].ref, /-2$/, 'recovery must not select the first identical occurrence');
assert.ok(validateContextBlock({
  ...duplicateBlock,
  sourceDigests: [`${'f'.repeat(64)}`, ...duplicateBlock.sourceDigests.slice(1)],
}).includes('sourceRefs do not match sourceDigests'));

const status = contextStatus(branchWithBlock, projected.messages);
assert.equal(status.activeBlockCount, 1);
assert.equal(status.hiddenMessageCount, 2);
assert.equal(status.nativeCompactionCount, 0);
assert.ok(status.compressibleRanges.some(({ startRef }) => startRef === items[2].ref));
assert.ok(status.protectedRefs.includes(items[4].ref));
assert.equal(contextNudgeNeeded({ ...status, sessionMessageCount: 24 }, {}), true);

const uncompressedStatus = contextStatus(entries, entries.map(({ message }) => message));
const quietPlan = planAutomaticCompression(uncompressedStatus, items, { percent: 20 });
assert.equal(quietPlan.triggered, false);
const now = Date.parse('2026-08-24T00:00:00.000Z');
const warmCache = contextCacheSignals({
  currentModel: { provider: 'google', modelId: 'gemini-test' },
  previousModel: { provider: 'google', modelId: 'gemini-test' },
  lastActivityAt: now - 1_000,
  now,
  sourceTurnCount: 2,
});
assert.equal(warmCache.activationRecommended, false, 'a warm unchanged prompt cache must not force compression');
assert.equal(
  resolvePromptCacheTtl({ promptCacheRetention: '24h' }).ttlMs,
  24 * 60 * 60 * 1_000,
  'explicit provider retention metadata must preserve a full 24-hour window',
);
const nonMaterialProviderChange = planAutomaticCompression(
  uncompressedStatus,
  items,
  { percent: 20 },
  {},
  {
    currentModel: { provider: 'openai', modelId: 'gpt-test' },
    previousModel: { provider: 'google', modelId: 'gemini-test' },
    lastActivityAt: now - 1_000,
    now,
  },
);
assert.equal(nonMaterialProviderChange.triggered, false, 'tiny ranges must not compress merely because the model changed');
const providerChangePlan = planAutomaticCompression(
  uncompressedStatus,
  items,
  { percent: 20 },
  { cache: { cacheActivationTurnCount: 2 } },
  {
    currentModel: { provider: 'openai', modelId: 'gpt-test' },
    previousModel: { provider: 'google', modelId: 'gemini-test' },
    lastActivityAt: now - 1_000,
    now,
  },
);
assert.equal(providerChangePlan.triggered, true, 'provider/model changes should activate an economically material prepared checkpoint');
assert.ok(providerChangePlan.reasons.includes('providerChangePressure'));
const expiredCachePlan = planAutomaticCompression(
  uncompressedStatus,
  items,
  { percent: 20 },
  { cache: { cacheTtlMs: 1_000, cacheActivationTurnCount: 2 } },
  {
    currentModel: { provider: 'openai', modelId: 'gpt-test' },
    previousModel: { provider: 'openai', modelId: 'gpt-test' },
    lastActivityAt: now - 2_000,
    now,
  },
);
assert.equal(expiredCachePlan.triggered, true, 'expired prompt-cache windows should activate prepared context');
assert.ok(expiredCachePlan.reasons.includes('cacheExpiryPressure'));
const usagePlan = planAutomaticCompression(uncompressedStatus, items, { percent: 60 });
assert.equal(usagePlan.triggered, true, 'usage pressure plus multiple completed turns should trigger automation');
assert.equal(usagePlan.turnCount, 2);
assert.equal(usagePlan.startRef, items[0].ref);
assert.equal(usagePlan.endRef, items[3].ref);
const continuityPlan = planAutomaticCompression(uncompressedStatus, items, { percent: 10 }, {
  continuityTurnCount: 2,
  continuityCharacterCount: 1,
});
assert.equal(continuityPlan.triggered, true, 'long-session continuity should trigger independently of token usage');
assert.ok(continuityPlan.reasons.includes('continuityPressure'));
const oversizedPlan = planAutomaticCompression(uncompressedStatus, items, { percent: 80 }, {
  maxSourceCharacters: 1,
});
assert.equal(oversizedPlan.triggered, true, 'critical pressure admits the bounded oldest complete turn instead of deferring forever');
assert.equal(oversizedPlan.turnCount, 1, 'escalation admits only the single oldest complete turn');
assert.equal(oversizedPlan.startRef, items[0].ref);
assert.equal(oversizedPlan.endRef, items[1].ref);
assert.equal(oversizedPlan.deferredReason, null);
const oversizedDeferredPlan = planAutomaticCompression(uncompressedStatus, items, { percent: 80 }, {
  maxSourceCharacters: 1,
  emergencySourceCharacters: 1,
});
assert.equal(oversizedDeferredPlan.triggered, true, 'critical pressure admits the oldest complete turn even beyond the ordinary emergency bound');
assert.equal(oversizedDeferredPlan.escalatedOversizedTurn, true, 'the overrun is reported so the summarizer budget can be raised');
assert.equal(oversizedDeferredPlan.deferredReason, null, 'a critically full window is reclaimed instead of deferred forever');
const subCriticalOversizedPlan = planAutomaticCompression(uncompressedStatus, items, { percent: 60 }, {
  maxSourceCharacters: 1,
});
assert.equal(subCriticalOversizedPlan.triggered, true, 'ordinary usage pressure must reclaim an oversized oldest turn before critical pressure');
assert.equal(subCriticalOversizedPlan.turnCount, 1, 'emergency selection stays within the oldest complete turn');
assert.equal(subCriticalOversizedPlan.escalatedOversizedTurn, true, 'the summarizer receives the emergency source budget');
assert.equal(subCriticalOversizedPlan.deferredReason, null);
const oversizedObservationPlan = planObservationBuffer(uncompressedStatus, items, [], {
  bufferTurnCount: 1,
  bufferCharacterCount: 1,
  maxSourceCharacters: 1,
});
assert.equal(oversizedObservationPlan.triggered, true, 'an oversized oldest turn must not starve idle observation');
assert.equal(oversizedObservationPlan.escalatedOversizedTurn, true, 'the admission is reported so the source budget is understood');
assert.equal(oversizedObservationPlan.turnCount, 1, 'escalation admits only the oldest complete turn');
const beyondEmergencyObservationPlan = planObservationBuffer(uncompressedStatus, items, [], {
  bufferTurnCount: 1,
  bufferCharacterCount: 1,
  maxSourceCharacters: 1,
  emergencySourceCharacters: 1,
});
assert.equal(beyondEmergencyObservationPlan.triggered, false, 'the escape stays bounded by the emergency source budget');
assert.equal(beyondEmergencyObservationPlan.reason, 'oldest-complete-turn-exceeds-observation-bound');

const toolResultTailEntries = [
  { type: 'message', id: 'tool-u1', parentId: null, message: { role: 'user', content: 'Read a file.' } },
  {
    type: 'message', id: 'tool-a1', parentId: 'tool-u1',
    message: {
      role: 'assistant',
      content: [{ type: 'toolCall', id: 'tool-call-1', name: 'read', arguments: {} }],
      stopReason: 'toolUse',
    },
  },
  {
    type: 'message', id: 'tool-r1', parentId: 'tool-a1',
    message: { role: 'toolResult', toolCallId: 'tool-call-1', toolName: 'read', content: 'file contents' },
  },
];
assert.equal(branchEndsInCompleteTurn(toolResultTailEntries), false, 'a model must consume a tool result before its turn is complete');
assert.equal(
  contextStatus(toolResultTailEntries, [], { includeSettledTail: true }).compressibleRanges.length,
  0,
  'a tool-result tail must remain protected after agent_settled',
);

const settledEntries = [
  ...entries,
  { type: 'message', id: 'a3', parentId: 'u3', message: { role: 'assistant', content: 'Current turn is now fully settled.' } },
];
const settledItems = branchMessageItems(settledEntries);
const settledStatus = contextStatus(settledEntries, [], { includeSettledTail: true });
assert.equal(settledStatus.compressibleRanges.length, 3);
assert.deepEqual(settledStatus.protectedRefs, []);
assert.throws(
  () => resolveCompressionRange(settledItems, settledItems[4].ref, settledItems[5].ref, []),
  /current user turn/,
);
const settledRange = resolveCompressionRange(
  settledItems,
  settledItems[4].ref,
  settledItems[5].ref,
  [],
  { allowSettledTail: true },
);
assert.equal(settledRange.turnCount, 1, 'only the automatic settled-event lane may close the tail turn');

const memoryPrompt = buildProjectMemoryCompactionPrompt({
  sourceItems: multiTurnRange.items,
  projectMemoryLoadout: 'Canonical truth: keep Codex native.',
  mode: 'context-block',
});
assert.match(memoryPrompt, /DEVRULES_PROJECT_MEMORY_COMPACTION_V1/);
assert.match(memoryPrompt, /candidate is not Project Truth/i);
assert.match(memoryPrompt, /keep Codex native/);
const boundedPrompt = buildProjectMemoryCompactionPrompt({
  sourceItems: [
    { ...multiTurnRange.items[0], text: `head-marker ${'h'.repeat(2_000)}` },
    { ...multiTurnRange.items[1], text: `middle-marker ${'m'.repeat(2_000)}` },
    { ...multiTurnRange.items[2], text: `tail-marker ${'t'.repeat(2_000)}` },
  ],
  maxSourceChars: 1_000,
});
assert.match(boundedPrompt, /head-marker/);
assert.match(boundedPrompt, /tail-marker/);
assert.match(boundedPrompt, /middle historical evidence omitted/);
const memoryBundle = bundleFromProjectMemoryModelOutput({
  text: JSON.stringify({
    checkpoint: {
      goal: 'Automate Pi context compression.',
      currentState: 'Two completed turns are ready for a reversible checkpoint.',
      completed: ['Range selection is deterministic.'],
      constraints: ['Codex keeps native compaction.'],
      openLoops: ['Persist private candidates.'],
      nextActions: ['Run Pi runtime smoke.'],
    },
    candidates: [{
      kind: 'constraint',
      text: 'Default-enable the DevRules context adapter only for Pi.',
      scope: 'host adapters',
      confidence: 'high',
      evidenceRefs: [],
    }],
    retrievalHints: ['Pi automatic context'],
  }),
  projectId: 'project-0000000000000000',
  sourceItems: multiTurnRange.items,
  host: 'pi',
  sourceKind: 'context-block',
  createdAt: '2026-08-23T00:00:00.000Z',
});
assert.equal(memoryBundle.promotion, 'candidate-only');
assert.equal(memoryBundle.candidates[0].evidenceRefs.length, 4, 'small ranges should retain bounded source evidence');
assert.match(memoryBundle.summary, /Automate Pi context compression/);
const bufferPlan = planObservationBuffer(uncompressedStatus, items, entries, {
  bufferTurnCount: 2,
  bufferCharacterCount: 99_999,
});
assert.equal(bufferPlan.triggered, true);
const observationBuffer = createObservationBuffer({
  sessionId: 'session-test',
  sourceItems: multiTurnRange.items,
  bundle: memoryBundle,
  modelKey: 'google/gemini-test',
  usage: { inputTokens: 100, outputTokens: 20 },
  createdAt: '2026-08-23T00:00:05.000Z',
});
assert.deepEqual(validateObservationBuffer(observationBuffer), []);
assert.ok(validateObservationBuffer({
  ...observationBuffer,
  sourceDigests: [`${'f'.repeat(64)}`, ...observationBuffer.sourceDigests.slice(1)],
}).includes('sourceDigest does not match sourceDigests'));
assert.deepEqual(observationBuffer.usage, {
  inputTokens: 100,
  outputTokens: 20,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  eligibleInputTokens: 100,
  cacheUsageReported: false,
  cacheHitRatio: null,
  costReported: false,
  cost: null,
});
const bufferEntry = {
  type: 'custom',
  customType: CONTEXT_OBSERVATION_BUFFER_ENTRY_TYPE,
  data: observationBuffer,
};
assert.equal(replayObservationBuffers([...entries, bufferEntry]).length, 1);
const selectedBuffer = selectObservationBuffer(
  [...entries, bufferEntry],
  items,
  { triggered: true, startRef: multiTurnRange.items[0].ref, endRef: multiTurnRange.items.at(-1).ref },
  [],
);
assert.equal(selectedBuffer.buffer.bufferId, observationBuffer.bufferId);
const activatedBufferBlock = activateObservationBuffer(selectedBuffer, { sessionId: 'session-test' });
assert.equal(activatedBufferBlock.summary, memoryBundle.summary);
const activatedEntries = [...entries, bufferEntry, {
  type: 'custom',
  customType: CONTEXT_OBSERVATION_BUFFER_ACTIVATION_TYPE,
  data: { bufferId: observationBuffer.bufferId },
}];
assert.equal(replayObservationBuffers(activatedEntries).length, 0, 'activation markers must retire durable buffers on replay');

const telemetry = buildContextCacheTelemetry({
  sourceCharacterCount: 1_000,
  summaryCharacterCount: 200,
  sourceMessageCount: 4,
  sourceTurnCount: 2,
  activation: providerChangePlan.cache,
  modelUsage: {
    input: 200,
    output: 50,
    cacheRead: 800,
    cacheWrite: 0,
    cost: { input: 0.002, output: 0.003, cacheRead: 0.001, cacheWrite: 0, total: 0.006 },
  },
  usageScope: 'main-request',
  promptEnvelope: {
    strategy: 'stable-prefix-append-only-observations',
    stablePrefixDigest: 'sha256:stable',
    observationDigest: 'sha256:observations',
    stablePrefixChars: 700,
    observationChars: 300,
    epochIds: ['epoch-1'],
  },
});
assert.equal(telemetry.reclaimedCharacters, 800);
assert.equal(telemetry.compressionRatio, 5);
assert.equal(telemetry.usage.cacheHitRatio, 0.8);
assert.equal(telemetry.usage.cacheUsageReported, true);
assert.equal(telemetry.usage.cost.total, 0.006);
assert.equal(telemetry.usageScope, 'main-request');
assert.equal(telemetry.activation.providerChanged, true);
const prefixGrowth = promptPrefixComparison('stable-prefix\nobservation-1', 'stable-prefix\nobservation-1\nobservation-2');
assert.equal(prefixGrowth.appendCompatible, true);
assert.equal(prefixGrowth.reusablePrefixChars, 'stable-prefix\nobservation-1'.length);
const fallbackBundle = fallbackProjectMemoryBundle({
  projectId: 'project-0000000000000000',
  sourceItems: multiTurnRange.items,
  host: 'pi',
  sourceKind: 'native-compaction',
  previousSummary: 'Previously accepted goal and unresolved blocker.',
  createdAt: '2026-08-23T00:00:00.000Z',
});
assert.match(fallbackBundle.summary, /Previously accepted goal and unresolved blocker/);
assert.equal(fallbackBundle.candidates.length, 0, 'fallback must not infer durable candidates');

assert.throws(
  () => resolveCompressionRange(items, items[4].ref, items[4].ref, []),
  /current user turn|protected/,
);
assert.throws(
  () => resolveCompressionRange(items, 'ctx-msg-000000000000000000000000-1', items[1].ref, []),
  /stale|unavailable/,
);
assert.throws(
  () => resolveCompressionRange(items, items[0].ref, items[1].ref, [block]),
  /overlaps existing block/,
);

const splitTurnEntries = [
  { type: 'message', id: 's1', message: { role: 'user', content: 'split' } },
  { type: 'message', id: 's2', parentId: 's1', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'call-1', name: 'read', arguments: {} }] } },
  { type: 'message', id: 's3', parentId: 's2', message: { role: 'toolResult', toolCallId: 'call-1', toolName: 'read', content: [{ type: 'text', text: 'result' }] } },
  { type: 'message', id: 's4', parentId: 's3', message: { role: 'user', content: 'current' } },
];
const splitItems = branchMessageItems(splitTurnEntries);
const incompleteTurnEntries = [
  splitTurnEntries[0],
  splitTurnEntries[1],
  { type: 'message', id: 's4', parentId: 's2', message: { role: 'user', content: 'current' } },
];
const splitStatus = contextStatus(incompleteTurnEntries);
assert.equal(
  splitStatus.compressibleRanges.length,
  0,
  'turns with an unmatched tool call must not be advertised as compressible',
);
assert.throws(
  () => resolveCompressionRange(splitItems, splitItems[0].ref, splitItems[1].ref, []),
  /split a tool call from its result/,
);

const staleBranch = [...entries.slice(2), blockEntry];
const staleProjection = projectContextMessages(staleBranch.map(({ message }) => message), [block]);
assert.equal(staleProjection.projected, false, 'a block from another branch must not hide unmatched messages');
assert.throws(() => decompressContext(staleBranch, block), /stale/);

const nativeCompaction = [...branchWithBlock, { type: 'compaction', id: 'cmp-1', summary: 'native', tokensBefore: 100 }];
assert.equal(contextStatus(nativeCompaction, projected.messages).nativeCompactionCount, 1);

console.log('context management selftest: PASS');
