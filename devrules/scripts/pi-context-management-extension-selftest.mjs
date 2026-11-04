#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

import { buildHostProjection, compileModuleCatalog } from './devrules-lib/modules/index.mjs';
import { createPiContextHarness } from './pi-context-management-test-harness.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const harness = (initialEntries = [], options = {}) => createPiContextHarness(initialEntries, options, templateRoot);

async function stageContextProjection(root) {
  const catalog = await compileModuleCatalog(templateRoot);
  const plan = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
  assert.equal(plan.status, 'pass', plan.issues.join('; '));
  const selected = plan.files.filter((file) => (
    file.target.startsWith('context-management/')
    || file.target.startsWith('project-memory/')
    || file.target === 'retrospective-privacy.mjs'
    || file.target === 'safe-files.mjs'
    || file.target === 'project-truth-ledger.mjs'
    || file.target === 'pi-context-management-extension.ts'
    || file.target === 'pi-context-management-tools.ts'
    || file.target === 'pi-context-management-lifecycle.ts'
    || file.target === 'pi-context-management-automation.ts'
    || file.target === 'pi-context-game-memory.ts'
    || file.target === 'pi-module-context-management-registration.ts'
  ));
  for (const file of selected) {
    const target = path.join(root, ...file.target.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content, 'utf8');
  }
  return plan;
}

const entries = [
  { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: 'Old requirement' } },
  { type: 'message', id: 'a1', parentId: 'u1', message: { role: 'assistant', content: [{ type: 'text', text: 'Old answer' }] } },
  { type: 'message', id: 'u2', parentId: 'a1', message: { role: 'user', content: 'Second completed turn' } },
  { type: 'message', id: 'a2', parentId: 'u2', message: { role: 'assistant', content: [{ type: 'text', text: 'Second answer' }] } },
  { type: 'message', id: 'u3', parentId: 'a2', message: { role: 'user', content: 'Current request' } },
];

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-context-extension-')));
try {
  await stageContextProjection(root);
  const extension = await import(`${pathToFileURL(path.join(root, 'pi-context-management-extension.ts')).href}?v=${Date.now()}`);
  const h = harness(entries, { autoFlag: false });
  const registered = extension.default(h.pi, { automation: { enabled: false } });
  assert.deepEqual([...h.tools.keys()].sort(), [
    'devrules_context_compress',
    'devrules_context_decompress',
    'devrules_context_search',
    'devrules_context_status',
  ]);
  assert.deepEqual(registered.toolNames, [
    'devrules_context_status', 'devrules_context_compress',
    'devrules_context_search', 'devrules_context_decompress',
  ]);
  assert.ok(h.handlers.has('session_start'));
  assert.ok(h.handlers.has('context'));
  assert.ok(h.handlers.has('before_agent_start'));
  assert.ok(h.handlers.has('agent_settled'));
  assert.ok(h.handlers.has('session_before_compact'));
  assert.ok(h.handlers.has('session_compact'));
  assert.ok(h.commands.has('devrules-context'));
  assert.equal(h.flags.get('devrules-context-auto'), false);

  await h.emit('session_start', { type: 'session_start', reason: 'new' });
  const statusBefore = await h.tools.get('devrules_context_status').execute('status-1', {}, new AbortController().signal, () => {}, h.ctx);
  assert.equal(statusBefore.details.activeBlockCount, 0);
  assert.equal(statusBefore.details.compressibleRanges.length, 2);
  const sourceBefore = JSON.stringify(h.entries);

  const range = statusBefore.details.compressibleRanges[0];
  const compressed = await h.tools.get('devrules_context_compress').execute('compress-1', {
    startRef: range.startRef, endRef: range.endRef,
    summary: 'Old historical requirement and answer; keep as evidence only.', tier: 'T1',
  }, new AbortController().signal, () => {}, h.ctx);
  assert.equal(compressed.details.reversible, true);
  assert.equal(compressed.details.mainTranscriptMutation, 'none');
  assert.equal(h.entries.filter((entry) => entry.type === 'custom' && entry.customType === 'devrules-context-block').length, 1);
  assert.notEqual(JSON.stringify(h.entries), sourceBefore, 'only the explicit state entry should be appended');
  assert.equal(h.entries.filter((entry) => entry.type === 'message').length, entries.length);

  const contextResult = (await h.emit('context', {
    type: 'context', messages: entries.map(({ message }) => message),
  })).at(-1);
  assert.equal(contextResult.messages.length, 4);
  assert.match(contextResult.messages[0].content, /historical context block/i);
  assert.match(contextResult.messages.at(-1).content, /Current request/);

  const searched = await h.tools.get('devrules_context_search').execute('search-1', {
    query: 'Old historical', limit: 8,
  }, new AbortController().signal, () => {}, h.ctx);
  assert.equal(searched.details.resultCount, 1);
  assert.equal(searched.details.results[0].kind, 'block');

  const recovered = await h.tools.get('devrules_context_decompress').execute('decompress-1', {
    blockId: compressed.details.blockId, maxMessages: 2, maxChars: 4_000,
  }, new AbortController().signal, () => {}, h.ctx);
  assert.equal(recovered.details.complete, true);
  assert.match(recovered.details.artifact, /Old requirement/);
  assert.ok(recovered.details.artifact.length <= 4_000);

  await assert.rejects(
    h.tools.get('devrules_context_compress').execute('compress-current', {
      startRef: statusBefore.details.protectedRefs.at(-1),
      endRef: statusBefore.details.protectedRefs.at(-1),
      summary: 'Must fail because this is current.', tier: 'T1',
    }, new AbortController().signal, () => {}, h.ctx),
    /current user turn|protected/,
  );

  const reloaded = harness(h.entries, { autoFlag: false });
  extension.default(reloaded.pi, { automation: { enabled: false } });
  await reloaded.emit('session_start', { type: 'session_start', reason: 'reload' });
  const statusAfterReload = await reloaded.tools.get('devrules_context_status').execute('status-2', {}, new AbortController().signal, () => {}, reloaded.ctx);
  assert.equal(statusAfterReload.details.activeBlockCount, 1);
  assert.equal(statusAfterReload.details.hiddenMessageCount, 2);

  const memoryRecords = [];
  const projectMemory = {
    async load() {
      return {
        active: true,
        projectId: 'project-1111111111111111',
        loadout: 'Canonical project memory: keep Codex native and Pi automatic.',
        cacheEnvelope: {
          strategy: 'stable-prefix-append-only-observations',
          stablePrefixDigest: `sha256:${'a'.repeat(64)}`,
          observationDigest: `sha256:${'b'.repeat(64)}`,
          stablePrefixChars: 100,
          observationChars: 20,
          epochIds: ['pm-epoch-selftest'],
        },
        limitations: [],
      };
    },
    async record(cwd, bundle) {
      memoryRecords.push({ cwd, bundle });
      return { status: 'persisted', projectId: bundle.projectId, bundleId: bundle.bundleId };
    },
    async gameContext() {
      return {
        status: 'injected',
        additionalContext: '## DevRules game production context packet\nPlan-owned task RUN-EP-SELFTEST remains authoritative.',
        receipt: {
          stablePrefixDigest: `sha256:${'c'.repeat(64)}`,
          liveSuffixDigest: `sha256:${'d'.repeat(64)}`,
        },
        packet: {
          cacheEnvelope: { stablePrefixChars: 90, liveSuffixChars: 40 },
        },
      };
    },
  };
  const automatic = harness(entries, {
    contextUsage: { tokens: 6_000, contextWindow: 10_000, percent: 60 },
  });
  extension.default(automatic.pi, {
    hostId: 'pi',
    projectMemory,
    automation: { continuityTurnCount: 2 },
  });
  await automatic.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(automatic.modelRequests.length, 1, 'automation should summarize without asking the conversational agent to call a tool');
  assert.match(JSON.stringify(automatic.modelRequests[0].context), /DEVRULES_PROJECT_MEMORY_COMPACTION_V1/);
  assert.match(JSON.stringify(automatic.modelRequests[0].context), /keep Codex native and Pi automatic/);
  assert.match(JSON.stringify(automatic.modelRequests[0].context), /DevRules game production context packet/);
  assert.equal(automatic.entries.filter((entry) => entry.customType === 'devrules-context-block').length, 1);
  assert.equal(automatic.entries.filter((entry) => entry.customType === 'devrules-context-memory-bundle').length, 1);
  assert.equal(automatic.entries.filter((entry) => entry.customType === 'devrules-context-auto-compression').length, 1);
  assert.equal(automatic.entries.filter((entry) => entry.type === 'message').length, entries.length, 'automatic compression must preserve source messages');
  assert.equal(memoryRecords.length, 1);
  assert.equal(memoryRecords[0].bundle.promotion, 'candidate-only');
  assert.equal(memoryRecords[0].bundle.candidates[0].authority, 'conversation-candidate');
  assert.equal(memoryRecords[0].bundle.candidates[0].text, 'Only Pi enables DevRules context automation by default.');
  const automaticReceipt = automatic.entries.find((entry) => entry.customType === 'devrules-context-auto-compression');
  assert.equal(automaticReceipt.data.status, 'compressed', 'a successful automatic round must be labelled in the ledger');
  assert.equal(automaticReceipt.data.telemetry.kind, 'devrules-context-cache-telemetry');
  assert.equal(automaticReceipt.data.telemetry.promptEnvelope.strategy, 'stable-prefix-project-memory-plus-game-packet');

  const automaticProjection = (await automatic.emit('context', {
    type: 'context', messages: entries.map(({ message }) => message),
  })).at(-1);
  assert.equal(automaticProjection.messages.length, 2, 'two completed turns should collapse into one historical block');
  assert.match(automaticProjection.messages[0].content, /Retain the historical project goal/);
  assert.match(automaticProjection.messages.at(-1).content, /Current request/);

  // A round that throws must be diagnosable after the fact. Before this, the
  // only trace was a transient UI warning, which is how a compression-blocking
  // defect survived six days and a false "fixed" claim.
  const failing = harness(entries, {
    contextUsage: { tokens: 6_000, contextWindow: 10_000, percent: 60 },
  });
  const appendEntry = failing.pi.appendEntry.bind(failing.pi);
  failing.pi.appendEntry = (customType, data) => {
    if (customType === 'devrules-context-block') throw new Error('selftest ledger write failed');
    return appendEntry(customType, data);
  };
  extension.default(failing.pi, {
    hostId: 'pi',
    projectMemory,
    automation: { continuityTurnCount: 2 },
  });
  await failing.emit('agent_settled', { type: 'agent_settled' });
  await failing.emit('agent_settled', { type: 'agent_settled' });
  const failedReceipts = failing.entries.filter((entry) => (
    entry.customType === 'devrules-context-auto-compression' && entry.data?.status === 'failed'
  ));
  assert.equal(failedReceipts.length, 1, 'a throwing automatic round leaves one bounded ledger receipt');
  assert.equal(failedReceipts[0].data.lane, 'compression');
  assert.match(failedReceipts[0].data.error, /selftest ledger write failed/);
  assert.ok(failedReceipts[0].data.reasons.length > 0, 'the receipt keeps the pressure that demanded compression');
  assert.equal(failing.entries.filter((entry) => entry.customType === 'devrules-context-block').length, 0, 'a failed round must not half-apply a block');
  assert.ok(failing.notifications.some(({ message }) => /compression deferred/.test(message)), 'the UI warning is still emitted');

  // The same silent-catch class exists in the native-compaction enhancement and
  // post-compaction memory capture hooks: Pi proceeds, and the failure vanishes
  // with the banner. Both must leave a receipt too.
  const brokenMemory = {
    ...projectMemory,
    async load() { throw new Error('selftest memory load failed'); },
    async record() { throw new Error('selftest memory record failed'); },
  };
  const compacting = harness(entries, { contextUsage: { tokens: 1_000, contextWindow: 10_000, percent: 10 } });
  extension.default(compacting.pi, { hostId: 'pi', projectMemory: brokenMemory, automation: { enabled: false } });
  await compacting.emit('session_before_compact', {
    type: 'session_before_compact',
    preparation: {
      messagesToSummarize: entries.map(({ message }) => message),
      turnPrefixMessages: [],
      firstKeptEntryId: entries.at(-1)?.id || 'leaf',
      tokensBefore: 9_000,
      previousSummary: '',
      fileOps: { read: new Set(), written: new Set(), edited: new Set() },
    },
    signal: new AbortController().signal,
  });
  await compacting.emit('session_compact', {
    type: 'session_compact',
    compactionEntry: {
      type: 'compaction',
      details: { devrulesMemoryBundle: { bundleId: 'bundle-selftest', projectId: 'project-1111111111111111', candidates: [] } },
    },
  });
  const lifecycleReceipts = compacting.entries
    .filter((entry) => entry.customType === 'devrules-context-auto-compression' && entry.data?.status === 'failed')
    .map((entry) => entry.data.lane);
  assert.deepEqual(
    lifecycleReceipts,
    ['native-compaction-enhancement', 'post-compaction-memory-capture'],
    'silent context catches must each leave one bounded receipt',
  );
  await automatic.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(automatic.modelRequests.length, 1, 'already-covered ranges must not be summarized again');

  const reflectingRecords = [];
  const reflectingMemory = {
    ...projectMemory,
    async record(cwd, bundle) {
      reflectingRecords.push({ cwd, bundle });
      return { status: 'persisted', projectId: bundle.projectId, bundleId: bundle.bundleId };
    },
    async planReflection() {
      const source = reflectingRecords.find(({ bundle }) => bundle.phase === 'observation')?.bundle;
      if (!source) return { triggered: false };
      return {
        triggered: true,
        reasons: ['observationBundlePressure'],
        scope: source.scope,
        sourceBundleIds: [source.bundleId],
        sourceBundles: [source],
      };
    },
  };
  const reflecting = harness(entries, {
    contextUsage: { tokens: 6_000, contextWindow: 10_000, percent: 60 },
  });
  extension.default(reflecting.pi, { hostId: 'pi', projectMemory: reflectingMemory });
  await reflecting.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(reflecting.modelRequests.length, 2, 'triggered reflection should be one explicit second structured model call');
  assert.match(JSON.stringify(reflecting.modelRequests[1].context), /DEVRULES_PROJECT_MEMORY_REFLECTION_V1/);
  assert.equal(reflectingRecords.length, 2);
  assert.equal(reflectingRecords[0].bundle.phase, 'observation');
  assert.equal(reflectingRecords[1].bundle.phase, 'reflection');
  assert.equal(reflectingRecords[1].bundle.promotion, 'candidate-only');
  assert.deepEqual(reflectingRecords[1].bundle.source.bundleRefs, [reflectingRecords[0].bundle.bundleId]);
  const reflectingReceipt = reflecting.entries.find((entry) => entry.customType === 'devrules-context-auto-compression');
  assert.equal(reflectingReceipt.data.reflection.status, 'reflected');

  const settledEntries = [
    ...entries,
    { type: 'message', id: 'a3', parentId: 'u3', message: { role: 'assistant', content: 'Current request completed.' } },
  ];
  const bufferedRecords = [];
  const bufferedMemory = {
    ...projectMemory,
    async record(cwd, bundle) {
      bufferedRecords.push({ cwd, bundle });
      return { status: 'persisted', projectId: bundle.projectId, bundleId: bundle.bundleId };
    },
  };
  const buffered = harness(settledEntries, {
    contextUsage: { tokens: 1_000, contextWindow: 10_000, percent: 10 },
    model: { provider: 'google', id: 'gemini-cache-source' },
  });
  extension.default(buffered.pi, {
    hostId: 'pi',
    projectMemory: bufferedMemory,
    automation: {
      bufferTurnCount: 2,
      bufferCharacterCount: 99_999,
      cache: { cacheActivationTurnCount: 2 },
    },
  });
  await buffered.emit('session_start', { type: 'session_start', reason: 'new' });
  await buffered.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(buffered.modelRequests.length, 1, 'idle settled turns should prepare one observation buffer');
  assert.equal(buffered.entries.filter((entry) => entry.customType === 'devrules-context-observation-buffer').length, 1);
  assert.equal(buffered.entries.filter((entry) => entry.customType === 'devrules-context-block').length, 0);
  assert.equal(bufferedRecords.length, 0, 'buffer preparation must not prematurely persist a live memory observation');

  buffered.ctx.model = { provider: 'openai', id: 'gpt-cache-target' };
  buffered.entries.push({
    type: 'message',
    id: 'u4',
    parentId: 'a3',
    message: { role: 'user', content: 'New request after provider change.' },
  });
  await buffered.emit('before_agent_start', { type: 'before_agent_start', systemPrompt: 'base' });
  assert.equal(buffered.modelRequests.length, 1, 'provider-change activation must reuse the prepared buffer without another model call');
  assert.equal(buffered.entries.filter((entry) => entry.customType === 'devrules-context-block').length, 1);
  assert.equal(buffered.entries.filter((entry) => entry.customType === 'devrules-context-observation-buffer-activation').length, 1);
  assert.equal(bufferedRecords.length, 1);
  const bufferedStatus = await buffered.tools.get('devrules_context_status').execute(
    'buffer-status', {}, new AbortController().signal, () => {}, buffered.ctx,
  );
  assert.equal(bufferedStatus.details.activeBufferCount, 0);
  const bufferedReceipt = buffered.entries.find((entry) => entry.customType === 'devrules-context-auto-compression');
  assert.equal(bufferedReceipt.data.bufferId.startsWith('ctx-buffer-'), true);
  assert.equal(bufferedReceipt.data.telemetry.activation.providerChanged, true);
  assert.equal(bufferedReceipt.data.telemetry.usageScope, 'prepared-observation-generation');
  assert.ok(bufferedReceipt.data.reasons.includes('providerChangePressure'));

  const interruptedTurnEntries = [
    {
      type: 'message', id: 'interrupted-u1', parentId: null,
      message: { role: 'user', content: 'Historical request before a provider interruption.' },
    },
    {
      type: 'message', id: 'interrupted-a1', parentId: 'interrupted-u1',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'interrupted-call', name: 'read', arguments: {} }],
        stopReason: 'error',
        errorMessage: 'terminated',
      },
    },
    {
      type: 'message', id: 'interrupted-u2', parentId: 'interrupted-a1',
      message: { role: 'user', content: 'Continue after the interrupted request.' },
    },
    {
      type: 'message', id: 'interrupted-a2', parentId: 'interrupted-u2',
      message: { role: 'assistant', content: 'Recovered response.', stopReason: 'stop' },
    },
  ];
  const interruptedTurn = harness(interruptedTurnEntries);
  extension.default(interruptedTurn.pi, {
    hostId: 'pi',
    automation: { bufferTurnCount: 1, bufferCharacterCount: 1 },
  });
  await interruptedTurn.emit('session_start', { type: 'session_start', reason: 'new' });
  await assert.doesNotReject(
    interruptedTurn.emit('agent_settled', { type: 'agent_settled' }),
    'an interrupted historical tool call must not escape the optional settled hook',
  );
  assert.equal(interruptedTurn.modelRequests.length, 1, 'the later complete turn should remain bufferable');
  const interruptedBuffer = interruptedTurn.entries.find((entry) => (
    entry.customType === 'devrules-context-observation-buffer'
  ));
  assert.equal(interruptedBuffer.data.sourceRefs.length, 2, 'the buffer must exclude the interrupted tool-call turn');

  const interruptedTail = harness(interruptedTurnEntries.slice(0, 2));
  extension.default(interruptedTail.pi, {
    hostId: 'pi',
    automation: { bufferTurnCount: 1, bufferCharacterCount: 1 },
  });
  await interruptedTail.emit('session_start', { type: 'session_start', reason: 'new' });
  await assert.doesNotReject(
    interruptedTail.emit('agent_settled', { type: 'agent_settled' }),
    'an error response with an unmatched tool call is not a settled completed response',
  );
  assert.equal(interruptedTail.modelRequests.length, 0);
  assert.equal(interruptedTail.entries.filter((entry) => (
    entry.customType === 'devrules-context-observation-buffer'
  )).length, 0);

  const toolResultTail = harness([
    { type: 'message', id: 'result-u1', parentId: null, message: { role: 'user', content: 'Read a file.' } },
    {
      type: 'message', id: 'result-a1', parentId: 'result-u1',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'result-call', name: 'read', arguments: {} }],
        stopReason: 'toolUse',
      },
    },
    {
      type: 'message', id: 'result-r1', parentId: 'result-a1',
      message: { role: 'toolResult', toolCallId: 'result-call', toolName: 'read', content: 'file contents' },
    },
  ]);
  extension.default(toolResultTail.pi, {
    hostId: 'pi',
    automation: { bufferTurnCount: 1, bufferCharacterCount: 1 },
  });
  await toolResultTail.emit('session_start', { type: 'session_start', reason: 'new' });
  await toolResultTail.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(toolResultTail.modelRequests.length, 0, 'a tool-result tail still awaits the next model response');
  assert.equal(toolResultTail.entries.filter((entry) => (
    entry.customType === 'devrules-context-observation-buffer'
  )).length, 0);

  const oversizedObservation = harness([
    { type: 'message', id: 'large-u1', parentId: null, message: { role: 'user', content: `large ${'x'.repeat(20_000)}` } },
    {
      type: 'message', id: 'large-a1', parentId: 'large-u1',
      message: { role: 'assistant', content: 'Complete response.', stopReason: 'stop' },
    },
  ], { model: { provider: 'selftest', id: 'small-context', contextWindow: 10_000 } });
  extension.default(oversizedObservation.pi, {
    hostId: 'pi',
    automation: { bufferTurnCount: 1, bufferCharacterCount: 1 },
  });
  await oversizedObservation.emit('session_start', { type: 'session_start', reason: 'new' });
  await oversizedObservation.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(oversizedObservation.modelRequests.length, 0, 'oversized observations must defer instead of clipping unseen evidence');
  assert.equal(oversizedObservation.entries.filter((entry) => (
    entry.customType === 'devrules-context-observation-buffer'
  )).length, 0);

  const observationFailure = harness([
    { type: 'message', id: 'failure-u1', parentId: null, message: { role: 'user', content: 'Complete request.' } },
    {
      type: 'message', id: 'failure-a1', parentId: 'failure-u1',
      message: { role: 'assistant', content: 'Complete response.', stopReason: 'stop' },
    },
  ]);
  extension.default(observationFailure.pi, {
    hostId: 'pi',
    projectMemory: {
      ...projectMemory,
      async load() { throw new Error('fixture memory load failed'); },
    },
    automation: { bufferTurnCount: 1, bufferCharacterCount: 1 },
  });
  await observationFailure.emit('session_start', { type: 'session_start', reason: 'new' });
  await assert.doesNotReject(
    observationFailure.emit('agent_settled', { type: 'agent_settled' }),
    'optional observation failures must not escape the settled hook',
  );
  assert.match(
    observationFailure.notifications.at(-1).message,
    /automatic context observation deferred: fixture memory load failed/,
  );

  const failedNative = await observationFailure.emit('session_before_compact', {
    type: 'session_before_compact',
    signal: new AbortController().signal,
    preparation: {
      messagesToSummarize: observationFailure.entries.slice(0, 2).map(({ message }) => message),
      turnPrefixMessages: [],
      firstKeptEntryId: 'native-next',
      tokensBefore: 1_000,
      fileOps: {},
    },
  });
  assert.equal(failedNative.at(-1), undefined, 'optional memory failure must preserve Pi native compaction');
  assert.match(observationFailure.notifications.at(-1).message, /native compaction enhancement deferred: fixture memory load failed/);

  const compactEvent = {
    type: 'session_before_compact',
    signal: new AbortController().signal,
    preparation: {
      messagesToSummarize: entries.slice(0, 2).map(({ message }) => message),
      turnPrefixMessages: [],
      previousSummary: 'Earlier native summary.',
      firstKeptEntryId: 'u2',
      tokensBefore: 4_000,
      fileOps: {
        read: new Set(['read-only.md', 'edited.md']),
        written: new Set(['written.md']),
        edited: new Set(['edited.md']),
      },
    },
  };
  const native = (await automatic.emit('session_before_compact', compactEvent)).at(-1);
  assert.match(native.compaction.summary, /Retain the historical project goal/);
  assert.equal(native.compaction.firstKeptEntryId, 'u2');
  assert.deepEqual(native.compaction.details.readFiles, ['read-only.md']);
  assert.deepEqual(native.compaction.details.modifiedFiles, ['edited.md', 'written.md']);
  assert.equal(native.compaction.details.devrulesMemoryBundle.promotion, 'candidate-only');
  await automatic.emit('session_compact', {
    type: 'session_compact',
    compactionEntry: native.compaction,
  });
  assert.equal(memoryRecords.length, 2, 'Pi native compaction should feed the same project-memory service');
  assert.equal(automatic.entries.filter((entry) => entry.customType === 'devrules-context-memory-bundle').length, 2);

  const longMessages = Array.from({ length: 80 }, (_, i) => ({ role: 'user', content: `Completed historical item ${i}` }));
  const longNative = (await automatic.emit('session_before_compact', {
    ...compactEvent,
    preparation: { ...compactEvent.preparation, messagesToSummarize: longMessages },
  })).at(-1);
  assert.ok(longNative?.compaction, 'long native compaction must retain the enhancement');
  assert.equal(longNative.compaction.details.devrulesContinuityCapsule.contextRefs.length, 64);

  console.log('Pi context management extension selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
