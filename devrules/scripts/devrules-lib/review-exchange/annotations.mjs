import crypto from 'node:crypto';

import {
  assertReviewContentSafe,
  deepFreezeReview,
  normalizeReviewActor,
  reviewDigest,
} from './contract.mjs';

export const REVIEW_ANNOTATION_SEVERITIES = Object.freeze(['info', 'warning', 'error', 'blocker']);
export const REVIEW_ANNOTATION_DISPOSITIONS = Object.freeze(['open', 'resolved', 'dismissed', 'superseded']);

function positiveInteger(value, label) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(`${label} must be a positive integer`);
  return number;
}

export function selectedReviewText(artifact, anchor = {}) {
  const content = String(artifact?.content || '');
  const kind = String(anchor.kind || 'line');
  if (kind === 'line' || kind === 'file') {
    const lines = content.split('\n');
    const start = positiveInteger(anchor.startLine, 'annotation startLine');
    const end = positiveInteger(anchor.endLine ?? start, 'annotation endLine');
    if (end < start || end > lines.length) throw new Error(`annotation line anchor must be within 1..${lines.length}`);
    return lines.slice(start - 1, end).join('\n');
  }
  if (kind === 'text' || kind === 'message') {
    const characters = [...content];
    const start = positiveInteger(anchor.startOffset, 'annotation startOffset');
    const end = positiveInteger(anchor.endOffset ?? start, 'annotation endOffset');
    if (end < start || end > characters.length) throw new Error(`annotation text anchor must be within 1..${characters.length}`);
    return characters.slice(start - 1, end).join('');
  }
  throw new Error(`unsupported annotation anchor kind: ${kind}`);
}

function normalizedAnchor(artifact, anchor) {
  const kind = String(anchor.kind || 'line');
  const base = {
    kind,
    artifactRef: artifact.ref,
    fileRef: anchor.fileRef == null ? null : String(anchor.fileRef),
    messageRef: anchor.messageRef == null ? null : String(anchor.messageRef),
  };
  if (kind === 'line' || kind === 'file') {
    base.startLine = positiveInteger(anchor.startLine, 'annotation startLine');
    base.endLine = positiveInteger(anchor.endLine ?? base.startLine, 'annotation endLine');
  } else {
    base.startOffset = positiveInteger(anchor.startOffset, 'annotation startOffset');
    base.endOffset = positiveInteger(anchor.endOffset ?? base.startOffset, 'annotation endOffset');
  }
  return base;
}

export function createReviewAnnotation(artifact, input = {}) {
  const severity = String(input.severity || 'warning');
  if (!REVIEW_ANNOTATION_SEVERITIES.includes(severity)) throw new Error(`unsupported annotation severity: ${severity}`);
  const comment = assertReviewContentSafe(input.comment, 'review annotation comment').trim();
  if (!comment) throw new Error('review annotation comment may not be empty');
  const anchor = normalizedAnchor(artifact, input.anchor || {});
  const selectedText = selectedReviewText(artifact, anchor);
  const selectedTextHash = reviewDigest(selectedText);
  if (input.selectedTextHash && input.selectedTextHash !== selectedTextHash) {
    const error = new Error('annotation selected-text hash does not match the artifact anchor');
    error.code = 'REVIEW_ANCHOR_HASH_MISMATCH';
    throw error;
  }
  return deepFreezeReview({
    schemaVersion: 1,
    annotationId: String(input.annotationId || crypto.randomUUID()),
    artifactRef: artifact.ref,
    artifactDigest: artifact.digest,
    artifactRevision: artifact.revision,
    anchor,
    selectedTextHash,
    comment,
    severity,
    author: normalizeReviewActor(input.author, 'reviewer'),
    createdAt: String(input.createdAt || new Date().toISOString()),
    anchorState: { stale: false, checkedAgainstDigest: artifact.digest, reason: null },
    disposition: 'open',
    resolution: null,
  });
}

export function rebaseReviewAnnotations(annotations, artifact) {
  return deepFreezeReview((annotations || []).map((annotation) => {
    let stale = true;
    let reason = 'anchor-no-longer-matches-selected-text';
    try {
      stale = reviewDigest(selectedReviewText(artifact, annotation.anchor)) !== annotation.selectedTextHash;
      reason = stale ? reason : null;
    } catch {
      reason = 'anchor-out-of-range';
    }
    return {
      ...structuredClone(annotation),
      anchorState: { stale, checkedAgainstDigest: artifact.digest, reason },
    };
  }));
}

export function resolveReviewAnnotation(annotation, input = {}) {
  const disposition = String(input.disposition || 'resolved');
  if (!REVIEW_ANNOTATION_DISPOSITIONS.includes(disposition) || disposition === 'open') {
    throw new Error('annotation resolution disposition must be resolved, dismissed, or superseded');
  }
  const comment = assertReviewContentSafe(input.comment || '', 'annotation resolution').trim();
  return deepFreezeReview({
    ...structuredClone(annotation),
    disposition,
    resolution: {
      comment,
      actor: normalizeReviewActor(input.actor, 'agent'),
      resolvedAt: String(input.resolvedAt || new Date().toISOString()),
    },
  });
}
