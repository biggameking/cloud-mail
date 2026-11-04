import crypto from 'node:crypto';

import {
  SIDE_INQUIRY_CONTEXT_LABEL,
  SIDE_INQUIRY_TRANSFER_KINDS,
  SIDE_INQUIRY_TRANSFER_OPERATIONS,
  deepFreezeSideInquiry,
  redactSideInquirySecrets,
  sideInquiryDigest,
} from './contract.mjs';

function assistantAnswers(thread) {
  return (thread?.transcript || []).filter(({ role, text }) => role === 'assistant' && text).map(({ text }) => text);
}

function integer(value, label, minimum = 1) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) throw new Error(`${label} must be an integer >= ${minimum}`);
  return parsed;
}

export function selectSideInquiryTransfer(thread, input = {}) {
  const kind = String(input.kind || 'latest');
  if (!SIDE_INQUIRY_TRANSFER_KINDS.includes(kind)) throw new Error(`unsupported side inquiry transfer kind: ${kind}`);
  const answers = assistantAnswers(thread);
  if (!answers.length) throw new Error('side inquiry has no assistant answer to transfer');
  let text;
  const selection = { kind };
  if (kind === 'latest') {
    text = answers.at(-1);
  } else if (kind === 'suffix') {
    const count = integer(input.count || 1, 'suffix count');
    selection.count = count;
    text = answers.slice(-count).join('\n\n');
  } else if (kind === 'entire') {
    text = answers.join('\n\n');
  } else if (kind === 'line-range') {
    const lines = answers.at(-1).split('\n');
    const start = integer(input.start, 'line start');
    const end = integer(input.end, 'line end');
    if (end < start || end > lines.length) throw new Error(`line range must be within 1..${lines.length}`);
    Object.assign(selection, { start, end });
    text = lines.slice(start - 1, end).join('\n');
  } else {
    const codepoints = [...answers.at(-1)];
    const start = integer(input.start, 'text start');
    const end = integer(input.end, 'text end');
    if (end < start || end > codepoints.length) throw new Error(`text range must be within 1..${codepoints.length}`);
    Object.assign(selection, { start, end });
    text = codepoints.slice(start - 1, end).join('');
  }
  text = redactSideInquirySecrets(text).trim();
  if (!text) throw new Error('side inquiry transfer selection is empty after redaction');
  return deepFreezeSideInquiry({ selection, text, digest: sideInquiryDigest(text) });
}

function payloadFor(thread, selected) {
  return [
    `[${SIDE_INQUIRY_CONTEXT_LABEL}]`,
    `Source: side inquiry ${thread.threadId}; snapshot ${thread.contextSnapshotDigest}`,
    '',
    selected.text,
  ].join('\n');
}

function appendEditor(editorText, payload) {
  const base = String(editorText || '');
  if (!base) return payload;
  return `${base}${base.endsWith('\n') ? '\n' : '\n\n'}${payload}`;
}

export function createSideInquiryTransferPreview(thread, input = {}) {
  if (!thread || !['open', 'idle'].includes(thread.status)) {
    const error = new Error(`side inquiry is not ready for transfer: ${thread?.status || 'missing'}`);
    error.code = 'SIDE_TRANSFER_STATE';
    throw error;
  }
  if (thread.transfer) throw new Error('side inquiry transfer is single-use');
  const operation = String(input.operation || 'append');
  if (!SIDE_INQUIRY_TRANSFER_OPERATIONS.includes(operation)) throw new Error(`unsupported side inquiry transfer operation: ${operation}`);
  const editorText = String(input.editorText || '');
  const selected = selectSideInquiryTransfer(thread, input.selection || input);
  const payload = payloadFor(thread, selected);
  const resultText = operation === 'append' ? appendEditor(editorText, payload) : payload;
  const semantic = {
    threadId: thread.threadId,
    lineageDigest: thread.lineageDigest,
    contextSnapshotDigest: thread.contextSnapshotDigest,
    selection: selected.selection,
    selectedDigest: selected.digest,
    operation,
    editorBaseDigest: sideInquiryDigest(editorText),
    payloadDigest: sideInquiryDigest(payload),
    resultDigest: sideInquiryDigest(resultText),
  };
  return deepFreezeSideInquiry({
    schemaVersion: 1,
    previewId: String(input.previewId || crypto.randomUUID()),
    ...semantic,
    previewDigest: sideInquiryDigest(semantic),
    sourceLabel: SIDE_INQUIRY_CONTEXT_LABEL,
    estimatedSize: {
      characters: [...payload].length,
      bytes: Buffer.byteLength(payload, 'utf8'),
    },
    requiresConfirmation: operation === 'replace' && editorText.length > 0,
    payload,
    resultText,
  });
}

export function commitSideInquiryTransfer(thread, preview, input = {}) {
  if (!thread || !['open', 'idle'].includes(thread.status) || thread.transfer) {
    const error = new Error(`side inquiry transfer cannot commit from ${thread?.status || 'missing'}`);
    error.code = 'SIDE_TRANSFER_STATE';
    throw error;
  }
  if (!preview || preview.threadId !== thread.threadId || preview.lineageDigest !== thread.lineageDigest
    || preview.contextSnapshotDigest !== thread.contextSnapshotDigest) {
    const error = new Error('side inquiry transfer preview does not match the current thread lineage');
    error.code = 'SIDE_TRANSFER_STALE';
    throw error;
  }
  const semantic = {
    threadId: preview.threadId,
    lineageDigest: preview.lineageDigest,
    contextSnapshotDigest: preview.contextSnapshotDigest,
    selection: preview.selection,
    selectedDigest: preview.selectedDigest,
    operation: preview.operation,
    editorBaseDigest: preview.editorBaseDigest,
    payloadDigest: preview.payloadDigest,
    resultDigest: preview.resultDigest,
  };
  if (sideInquiryDigest(semantic) !== preview.previewDigest
    || sideInquiryDigest(preview.payload) !== preview.payloadDigest
    || sideInquiryDigest(preview.resultText) !== preview.resultDigest) {
    const error = new Error('side inquiry transfer preview integrity check failed');
    error.code = 'SIDE_TRANSFER_TAMPERED';
    throw error;
  }
  if (sideInquiryDigest(String(input.currentEditorText || '')) !== preview.editorBaseDigest) {
    const error = new Error('editor changed after transfer preview; create a new preview');
    error.code = 'SIDE_EDITOR_CONCURRENT_CHANGE';
    throw error;
  }
  if (preview.requiresConfirmation && input.confirmed !== true) {
    const error = new Error('replacing non-empty editor text requires explicit confirmation');
    error.code = 'SIDE_REPLACE_CONFIRMATION_REQUIRED';
    throw error;
  }
  return deepFreezeSideInquiry({
    previewId: preview.previewId,
    operation: preview.operation,
    resultText: preview.resultText,
    payloadDigest: preview.payloadDigest,
    resultDigest: preview.resultDigest,
    selection: { ...preview.selection },
  });
}
