import crypto from 'node:crypto';

import {
  SIDE_INQUIRY_INPUT_KINDS,
  SIDE_INQUIRY_RETENTION_POLICIES,
  SIDE_INQUIRY_SCHEMA_VERSION,
  cloneFrozenSideInquiry,
  deepFreezeSideInquiry,
  redactSideInquirySecrets,
  sideInquiryDigest,
} from './contract.mjs';

function nowIso(now) {
  return new Date(now ?? Date.now()).toISOString();
}

function mutable(thread) {
  return structuredClone(thread);
}

function assertThreadState(thread, allowed) {
  if (!thread || !allowed.includes(thread.status)) {
    const error = new Error(`side inquiry state ${thread?.status || 'missing'} does not permit this operation`);
    error.code = 'SIDE_THREAD_STATE';
    throw error;
  }
}

export function createSideInquiryThread(options = {}) {
  const snapshot = options.snapshot;
  if (!snapshot?.ref || !snapshot?.digest) throw new Error('side inquiry thread requires an immutable context snapshot');
  const retentionPolicy = options.retentionPolicy || 'ephemeral-session';
  if (!SIDE_INQUIRY_RETENTION_POLICIES.includes(retentionPolicy)) throw new Error(`unsupported side inquiry retention policy: ${retentionPolicy}`);
  const createdAt = nowIso(options.now);
  const thread = {
    schemaVersion: SIDE_INQUIRY_SCHEMA_VERSION,
    threadId: String(options.threadId || crypto.randomUUID()),
    contextSnapshotRef: snapshot.ref,
    contextSnapshotDigest: snapshot.digest,
    source: { ...snapshot.source },
    model: {
      requested: { ...(options.modelSelection?.requested || {}) },
      resolved: { ...(options.modelSelection?.resolved || {}) },
      fallbackUsed: Boolean(options.modelSelection?.fallbackUsed),
      fallbackReason: options.modelSelection?.fallbackReason || null,
    },
    toolPolicy: { mutatingTools: false, enabledTools: [] },
    retentionPolicy,
    status: 'open',
    queue: [],
    transcript: [],
    nextSequence: 1,
    transfer: null,
    createdAt,
    updatedAt: createdAt,
    staleReason: null,
  };
  thread.lineageDigest = sideInquiryDigest({
    threadId: thread.threadId,
    contextSnapshotDigest: thread.contextSnapshotDigest,
    source: thread.source,
  });
  return deepFreezeSideInquiry(thread);
}

export function enqueueSideInquiryInput(thread, input = {}) {
  assertThreadState(thread, ['open', 'idle', 'running']);
  const kind = String(input.kind || 'follow-up');
  if (!SIDE_INQUIRY_INPUT_KINDS.includes(kind)) throw new Error(`unsupported side inquiry input kind: ${kind}`);
  const text = redactSideInquirySecrets(input.text).trim();
  if (!text) throw new Error('side inquiry input may not be empty');
  const next = mutable(thread);
  const item = {
    sequence: next.nextSequence,
    kind,
    text,
    status: 'queued',
    enqueuedAt: nowIso(input.now),
    dispatchedAt: null,
  };
  next.nextSequence += 1;
  next.queue.push(item);
  next.updatedAt = item.enqueuedAt;
  return deepFreezeSideInquiry(next);
}

export function dispatchSideInquiryInput(thread, sequence, options = {}) {
  assertThreadState(thread, ['open', 'idle', 'running']);
  const next = mutable(thread);
  const item = next.queue.find((candidate) => candidate.sequence === sequence);
  if (!item || item.status !== 'queued') {
    const error = new Error(`side inquiry queue item is unavailable: ${sequence}`);
    error.code = 'SIDE_QUEUE_ITEM_UNAVAILABLE';
    throw error;
  }
  const earlierPending = next.queue.some((candidate) => candidate.sequence < sequence && candidate.status === 'queued');
  if (earlierPending) {
    const error = new Error(`side inquiry queue order violation at sequence ${sequence}`);
    error.code = 'SIDE_QUEUE_ORDER';
    throw error;
  }
  item.status = 'dispatched';
  item.dispatchedAt = nowIso(options.now);
  next.transcript.push({
    sequence: item.sequence,
    role: 'user',
    kind: item.kind,
    text: item.text,
    at: item.dispatchedAt,
  });
  next.status = 'running';
  next.updatedAt = item.dispatchedAt;
  return deepFreezeSideInquiry(next);
}

export function recordSideInquiryAnswer(thread, input = {}) {
  assertThreadState(thread, ['open', 'idle', 'running']);
  const text = redactSideInquirySecrets(input.text).trim();
  if (!text) throw new Error('side inquiry answer may not be empty');
  const next = mutable(thread);
  const at = nowIso(input.now);
  next.transcript.push({
    sequence: next.transcript.length + 1,
    role: 'assistant',
    kind: 'answer',
    text,
    at,
  });
  next.status = input.running ? 'running' : 'idle';
  next.updatedAt = at;
  return deepFreezeSideInquiry(next);
}

export function settleSideInquiryThread(thread, options = {}) {
  assertThreadState(thread, ['open', 'idle', 'running']);
  const next = mutable(thread);
  next.status = next.queue.some(({ status }) => status === 'queued') || options.running ? 'running' : 'idle';
  next.updatedAt = nowIso(options.now);
  return deepFreezeSideInquiry(next);
}

export function abortSideInquiryThread(thread, options = {}) {
  assertThreadState(thread, ['open', 'idle', 'running']);
  const next = mutable(thread);
  next.status = 'aborted';
  next.staleReason = redactSideInquirySecrets(options.reason || 'aborted by user');
  next.updatedAt = nowIso(options.now);
  return deepFreezeSideInquiry(next);
}

export function staleSideInquiryThread(thread, options = {}) {
  if (!thread || ['transferred', 'aborted', 'stale', 'closed'].includes(thread.status)) return cloneFrozenSideInquiry(thread);
  const next = mutable(thread);
  next.status = 'stale';
  next.staleReason = redactSideInquirySecrets(options.reason || 'source session or branch was replaced');
  next.updatedAt = nowIso(options.now);
  return deepFreezeSideInquiry(next);
}

export function recordSideInquiryTransfer(thread, preview, options = {}) {
  assertThreadState(thread, ['open', 'idle']);
  if (thread.transfer) throw new Error('side inquiry transfer is single-use');
  const next = mutable(thread);
  next.status = 'transferred';
  next.transfer = {
    previewId: preview.previewId,
    payloadDigest: preview.payloadDigest,
    selection: { ...preview.selection },
    operation: preview.operation,
    committedAt: nowIso(options.now),
  };
  next.updatedAt = next.transfer.committedAt;
  return deepFreezeSideInquiry(next);
}

export function renderSideInquiryTranscript(thread) {
  if (!thread) return 'No active side inquiry.';
  const header = [
    `Side inquiry ${thread.threadId}`,
    `Status: ${thread.status}`,
    `Snapshot: ${thread.contextSnapshotRef}`,
    `Model: ${thread.model.resolved.model || 'unresolved'} (${thread.model.resolved.effort || 'default'})`,
    'Tools: none (read-only discussion; no main-task changes)',
    '',
  ];
  const body = thread.transcript.flatMap((entry) => [
    `## ${entry.role === 'assistant' ? 'Side answer' : entry.kind} · ${entry.sequence}`,
    '',
    entry.text,
    '',
  ]);
  if (!body.length) body.push('_No side response yet._', '');
  return [...header, ...body].join('\n');
}
