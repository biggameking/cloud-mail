#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  SIDE_INQUIRY_CONTEXT_LABEL,
  abortSideInquiryThread,
  assertSideInquiryLineage,
  commitSideInquiryTransfer,
  createSideInquirySnapshot,
  createSideInquiryStore,
  createSideInquiryThread,
  createSideInquiryTransferPreview,
  dispatchSideInquiryInput,
  enqueueSideInquiryInput,
  recordSideInquiryAnswer,
  recordSideInquiryTransfer,
  resolveSideInquiryModel,
  selectSideInquiryTransfer,
  sideInquiryTranscriptDigest,
  staleSideInquiryThread,
} from './devrules-lib/side-inquiry/index.mjs';

const secret = 'sk-proj-abcdefghijklmnopqrstuvwxyz';
const entries = [
  { type: 'message', id: 'u1', parentId: null, message: { role: 'user', content: `Investigate behavior; api_key=${secret}` } },
  { type: 'message', id: 'a1', parentId: 'u1', message: { role: 'assistant', content: [{ type: 'text', text: 'Existing main answer' }] } },
];
const originalMain = JSON.stringify(entries);
const snapshot = createSideInquirySnapshot({
  sessionId: 'session-a', branchId: 'branch-a', leafId: 'a1', entries,
});
assert.equal(Object.isFrozen(snapshot), true);
assert.equal(Object.isFrozen(snapshot.entries), true);
assert.match(snapshot.ref, /^memory:\/\/devrules\/side-inquiry\/snapshot\/[a-f0-9]{64}$/);
assert.equal(snapshot.source.transcriptDigest, sideInquiryTranscriptDigest(entries));
assert.doesNotMatch(JSON.stringify(snapshot), new RegExp(secret));
assert.throws(() => { snapshot.entries.push({}); }, TypeError);

const currentModel = { provider: 'provider-a', id: 'current', reasoning: true };
const alternateModel = { provider: 'provider-b', id: 'alternate', reasoning: true };
let modelSelection = resolveSideInquiryModel({
  requestedModel: 'provider-b/alternate', requestedEffort: 'high', fallback: 'cancel',
  availableModels: [currentModel, alternateModel], currentModel, currentEffort: 'medium',
});
assert.deepEqual(modelSelection.resolved, { model: 'provider-b/alternate', effort: 'high' });
assert.equal(modelSelection.fallbackUsed, false);
assert.throws(() => resolveSideInquiryModel({
  requestedModel: 'missing/model', fallback: 'cancel', availableModels: [currentModel], currentModel,
}), /unavailable/);
modelSelection = resolveSideInquiryModel({
  requestedModel: 'missing/model', fallback: 'current', availableModels: [currentModel], currentModel,
});
assert.equal(modelSelection.resolved.model, 'provider-a/current');
assert.equal(modelSelection.fallbackUsed, true);
assert.equal(modelSelection.fallbackReason, 'requested-model-unavailable');
assert.throws(() => resolveSideInquiryModel({
  requestedEffort: 'high', fallback: 'cancel', currentModel: { provider: 'plain', id: 'chat', reasoning: false },
}), /effort is unavailable/);
assert.throws(() => resolveSideInquiryModel({
  requestedEffort: 'xhigh', fallback: 'cancel', currentModel,
}), /effort is unavailable/, 'xhigh requires an explicit model mapping and may not be silently clamped');
const effortFallback = resolveSideInquiryModel({
  requestedModel: 'provider-b/alternate', requestedEffort: 'max', fallback: 'current',
  availableModels: [currentModel, alternateModel], currentModel, currentEffort: 'medium',
});
assert.deepEqual(effortFallback.resolved, { model: 'provider-a/current', effort: 'medium' });
assert.equal(effortFallback.fallbackReason, 'requested-effort-unavailable');

let thread = createSideInquiryThread({
  threadId: 'side-1', snapshot, modelSelection,
});
assert.equal(thread.retentionPolicy, 'ephemeral-session');
assert.deepEqual(thread.toolPolicy, { mutatingTools: false, enabledTools: [] });
thread = enqueueSideInquiryInput(thread, { kind: 'question', text: `First? token=${secret}` });
thread = enqueueSideInquiryInput(thread, { kind: 'follow-up', text: 'Second?' });
thread = enqueueSideInquiryInput(thread, { kind: 'steering', text: 'Focus on the contract.' });
assert.deepEqual(thread.queue.map(({ sequence, kind }) => [sequence, kind]), [
  [1, 'question'], [2, 'follow-up'], [3, 'steering'],
]);
assert.doesNotMatch(JSON.stringify(thread), new RegExp(secret));
assert.throws(() => dispatchSideInquiryInput(thread, 2), /queue order/);
thread = dispatchSideInquiryInput(thread, 1);
thread = dispatchSideInquiryInput(thread, 2);
thread = dispatchSideInquiryInput(thread, 3);
thread = recordSideInquiryAnswer(thread, { text: 'Alpha\nBeta\nGamma', running: true });
thread = recordSideInquiryAnswer(thread, { text: 'Delta answer', running: false });
assert.deepEqual(thread.transcript.filter(({ role }) => role === 'user').map(({ kind }) => kind), [
  'question', 'follow-up', 'steering',
]);
assert.equal(JSON.stringify(entries), originalMain, 'pure side inquiry operations must not alter the main transcript');

assert.equal(selectSideInquiryTransfer(thread, { kind: 'latest' }).text, 'Delta answer');
assert.equal(selectSideInquiryTransfer(thread, { kind: 'suffix', count: 2 }).text, 'Alpha\nBeta\nGamma\n\nDelta answer');
assert.equal(selectSideInquiryTransfer(thread, { kind: 'line-range', start: 1, end: 1 }).text, 'Delta answer');
assert.equal(selectSideInquiryTransfer(thread, { kind: 'text-range', start: 1, end: 5 }).text, 'Delta');
assert.equal(selectSideInquiryTransfer(thread, { kind: 'entire' }).text, 'Alpha\nBeta\nGamma\n\nDelta answer');

const editor = 'Keep this draft.';
const preview = createSideInquiryTransferPreview(thread, {
  selection: { kind: 'text-range', start: 1, end: 5 }, operation: 'append', editorText: editor,
  previewId: 'preview-1',
});
assert.equal(preview.requiresConfirmation, false);
assert.match(preview.payload, new RegExp(SIDE_INQUIRY_CONTEXT_LABEL));
assert.match(preview.payload, /Delta$/);
assert.doesNotMatch(preview.payload, /Alpha|Beta|Gamma|answer/);
assert.equal(preview.estimatedSize.bytes, Buffer.byteLength(preview.payload));
assert.throws(() => commitSideInquiryTransfer(thread, preview, {
  currentEditorText: `${editor} changed`,
}), /editor changed/);
const committed = commitSideInquiryTransfer(thread, preview, { currentEditorText: editor });
assert.equal(committed.resultText, `${editor}\n\n${preview.payload}`);
thread = recordSideInquiryTransfer(thread, preview);
assert.equal(thread.status, 'transferred');
assert.throws(() => createSideInquiryTransferPreview(thread, { kind: 'latest' }), /not ready/);

let replaceThread = createSideInquiryThread({ threadId: 'side-replace', snapshot, modelSelection });
replaceThread = enqueueSideInquiryInput(replaceThread, { kind: 'question', text: 'Replace?' });
replaceThread = dispatchSideInquiryInput(replaceThread, 1);
replaceThread = recordSideInquiryAnswer(replaceThread, { text: 'Only replacement text' });
const replacePreview = createSideInquiryTransferPreview(replaceThread, {
  selection: { kind: 'latest' }, operation: 'replace', editorText: 'non-empty', previewId: 'replace-preview',
});
assert.equal(replacePreview.requiresConfirmation, true);
assert.throws(() => commitSideInquiryTransfer(replaceThread, replacePreview, {
  currentEditorText: 'non-empty',
}), /explicit confirmation/);
assert.equal(commitSideInquiryTransfer(replaceThread, replacePreview, {
  currentEditorText: 'non-empty', confirmed: true,
}).resultText, replacePreview.payload);

let aborted = createSideInquiryThread({ threadId: 'side-abort', snapshot, modelSelection });
aborted = abortSideInquiryThread(aborted, { reason: 'stop now' });
assert.equal(aborted.status, 'aborted');
assert.throws(() => createSideInquiryTransferPreview(aborted, { kind: 'latest' }), /not ready/);

let stale = createSideInquiryThread({ threadId: 'side-stale', snapshot, modelSelection });
assert.doesNotThrow(() => assertSideInquiryLineage(stale, snapshot.source));
assert.throws(() => assertSideInquiryLineage(stale, { ...snapshot.source, leafId: 'other' }), /stale/);
stale = staleSideInquiryThread(stale, { reason: 'session replacement' });
assert.equal(stale.status, 'stale');

const store = createSideInquiryStore();
store.create({ threadId: 'stored', snapshot, modelSelection });
assert.equal(store.size(), 1);
store.clear('reload');
assert.equal(store.size(), 0, 'ephemeral-session retention must clear on reload');
assert.equal(store.get(), null);

console.log('side inquiry kernel selftest: PASS');
