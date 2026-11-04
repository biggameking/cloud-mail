import crypto from 'node:crypto';
import path from 'node:path';

import {
  REVIEW_EXCHANGE_SCHEMA_VERSION,
  REVIEW_STATUSES,
  assertReviewContentSafe,
  createReviewArtifact,
  deepFreezeReview,
  deriveReviewApprovalPolicy,
  normalizeReviewActor,
  reviewDigest,
  reviewReceipt,
} from './contract.mjs';
import { createReviewAnnotation, rebaseReviewAnnotations, resolveReviewAnnotation } from './annotations.mjs';
import { createReviewDiff } from './diff.mjs';

function nowIso(value) {
  return String(value || new Date().toISOString());
}

function assertStatus(record, allowed, operation) {
  if (!record || !allowed.includes(record.status)) {
    const error = new Error(`${operation} is invalid from review status ${record?.status || 'missing'}`);
    error.code = 'REVIEW_INVALID_TRANSITION';
    throw error;
  }
}

function appendHistory(record, event, actor, at, details = {}) {
  record.history.push({ sequence: record.history.length + 1, event, actor, at, ...details });
}

export function createReviewExchange(input = {}) {
  const createdAt = nowIso(input.createdAt);
  const actor = normalizeReviewActor(input.actor, 'agent');
  const artifact = createReviewArtifact(input.artifact || input);
  const reviewId = String(input.reviewId || crypto.randomUUID());
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(reviewId)) throw new Error('review id is not a safe stable identifier');
  const cwd = String(input.cwd || '');
  if (!cwd || !path.isAbsolute(cwd)) throw new Error('review exchange requires an exact absolute cwd');
  const normalizedCwd = path.resolve(cwd);
  const identityDigest = reviewDigest(normalizedCwd);
  if (input.repositoryIdentityDigest && input.repositoryIdentityDigest !== identityDigest) {
    throw new Error('review repository identity digest does not match cwd');
  }
  const repository = {
    cwd: normalizedCwd,
    identityDigest,
  };
  const record = {
    schemaVersion: REVIEW_EXCHANGE_SCHEMA_VERSION,
    reviewId,
    title: assertReviewContentSafe(String(input.title || 'Untitled review').slice(0, 240), 'review title'),
    status: 'drafting',
    repository,
    artifact,
    revisions: [artifact],
    diffs: [],
    annotations: [],
    approvalPolicy: deriveReviewApprovalPolicy(input.approval || input),
    actorAuthority: actor,
    phase: {
      active: true,
      ownerAdapter: String(input.ownerAdapter || 'devrules/review-exchange'),
      hiddenToolsOwned: [],
      allowArtifactWrite: Boolean(input.allowArtifactWrite),
      enteredAt: createdAt,
      exitedAt: null,
    },
    handoff: null,
    history: [],
    createdAt,
    updatedAt: createdAt,
  };
  appendHistory(record, 'created', actor, createdAt, { artifactDigest: artifact.digest });
  return deepFreezeReview(record);
}

export function requestReview(record, input = {}) {
  assertStatus(record, ['drafting'], 'request review');
  const next = structuredClone(record);
  const actor = normalizeReviewActor(input.actor, 'agent');
  const at = nowIso(input.at);
  next.status = 'review_requested';
  next.updatedAt = at;
  appendHistory(next, 'review_requested', actor, at, { artifactDigest: next.artifact.digest });
  return deepFreezeReview(next);
}

export function addReviewAnnotation(record, input = {}) {
  assertStatus(record, ['review_requested'], 'add annotation');
  const next = structuredClone(record);
  const annotation = createReviewAnnotation(next.artifact, input);
  next.annotations.push(annotation);
  next.updatedAt = annotation.createdAt;
  appendHistory(next, 'annotation_added', annotation.author, annotation.createdAt, { annotationId: annotation.annotationId });
  return deepFreezeReview(next);
}

export function resolveAnnotation(record, input = {}) {
  assertStatus(record, ['review_requested', 'revision_requested', 'drafting'], 'resolve annotation');
  const next = structuredClone(record);
  const index = next.annotations.findIndex(({ annotationId }) => annotationId === input.annotationId);
  if (index < 0) throw new Error(`unknown review annotation: ${input.annotationId}`);
  next.annotations[index] = resolveReviewAnnotation(next.annotations[index], input);
  next.updatedAt = next.annotations[index].resolution.resolvedAt;
  appendHistory(next, 'annotation_resolved', next.annotations[index].resolution.actor, next.updatedAt, {
    annotationId: input.annotationId,
    disposition: next.annotations[index].disposition,
  });
  return deepFreezeReview(next);
}

export function requestReviewRevision(record, input = {}) {
  assertStatus(record, ['review_requested'], 'request revision');
  const next = structuredClone(record);
  const actor = normalizeReviewActor(input.actor, 'reviewer');
  const at = nowIso(input.at);
  next.status = 'revision_requested';
  next.updatedAt = at;
  appendHistory(next, 'revision_requested', actor, at, {
    annotationIds: next.annotations.filter(({ disposition }) => disposition === 'open').map(({ annotationId }) => annotationId),
  });
  return deepFreezeReview(next);
}

export function reviseReviewArtifact(record, input = {}) {
  assertStatus(record, ['revision_requested', 'drafting'], 'revise artifact');
  const next = structuredClone(record);
  const actor = normalizeReviewActor(input.actor, 'agent');
  const at = nowIso(input.at);
  const artifact = createReviewArtifact({
    ...next.artifact,
    ...input.artifact,
    content: input.content ?? input.artifact?.content,
    revision: next.artifact.revision + 1,
  });
  const diff = createReviewDiff(next.artifact, artifact, { createdAt: at, diffId: input.diffId });
  next.artifact = artifact;
  next.revisions.push(artifact);
  next.diffs.push(diff);
  next.annotations = rebaseReviewAnnotations(next.annotations, artifact);
  next.status = 'drafting';
  next.updatedAt = at;
  appendHistory(next, 'artifact_revised', actor, at, { beforeDigest: diff.before.digest, afterDigest: diff.after.digest, diffId: diff.diffId });
  return deepFreezeReview(next);
}

export function acceptReview(record, input = {}) {
  assertStatus(record, ['review_requested'], 'accept review');
  const actor = normalizeReviewActor(input.actor, record.approvalPolicy.mode === 'user-gate' ? 'user' : 'agent');
  if (record.approvalPolicy.mode === 'user-gate' && !['user', 'project-owner'].includes(actor.kind)) {
    const error = new Error(`review ${record.reviewId} requires user/project-owner acceptance: ${record.approvalPolicy.reasons.join(', ')}`);
    error.code = 'REVIEW_USER_GATE_REQUIRED';
    throw error;
  }
  const unresolvedBlocking = record.annotations.filter(({ disposition, severity, anchorState }) => (
    disposition === 'open' && (severity === 'error' || severity === 'blocker' || anchorState.stale)
  ));
  if (unresolvedBlocking.length) {
    const error = new Error(`review has ${unresolvedBlocking.length} unresolved blocking or stale annotation(s)`);
    error.code = 'REVIEW_BLOCKING_ANNOTATIONS';
    throw error;
  }
  const next = structuredClone(record);
  const at = nowIso(input.at);
  next.status = 'accepted';
  next.updatedAt = at;
  appendHistory(next, 'accepted', actor, at, { artifactDigest: next.artifact.digest });
  return deepFreezeReview(next);
}

export function createReviewHandoff(record, input = {}) {
  assertStatus(record, ['accepted'], 'create handoff');
  const executionOwner = normalizeReviewActor(input.executionOwner, 'external-executor');
  const actor = normalizeReviewActor(input.actor, 'agent');
  const at = nowIso(input.at);
  const receipt = reviewReceipt(record);
  const semantic = {
    schemaVersion: 1,
    handoffId: String(input.handoffId || crypto.randomUUID()),
    reviewId: record.reviewId,
    artifact: structuredClone(record.artifact),
    cwd: record.repository.cwd,
    repositoryIdentityDigest: record.repository.identityDigest,
    reviewReceiptDigest: receipt.digest,
    executionOwner,
    createdAt: at,
    acceptedAt: null,
  };
  const next = structuredClone(record);
  next.handoff = { ...semantic, digest: reviewDigest(semantic) };
  next.status = 'handed_off';
  next.phase.active = false;
  next.phase.exitedAt = at;
  next.updatedAt = at;
  appendHistory(next, 'handed_off', actor, at, { handoffId: next.handoff.handoffId, handoffDigest: next.handoff.digest });
  return deepFreezeReview(next);
}

export function acceptReviewHandoff(record, input = {}) {
  assertStatus(record, ['handed_off'], 'accept handoff');
  const handoff = record.handoff;
  if (!handoff || input.handoffId !== handoff.handoffId || input.handoffDigest !== handoff.digest
    || input.artifactDigest !== handoff.artifact.digest || input.cwd !== handoff.cwd
    || input.reviewReceiptDigest !== handoff.reviewReceiptDigest) {
    const error = new Error('handoff acceptance must match review, artifact, cwd, receipt, and exact handoff digest');
    error.code = 'REVIEW_HANDOFF_MISMATCH';
    throw error;
  }
  const actor = normalizeReviewActor(input.actor, 'external-executor');
  if (actor.id !== handoff.executionOwner.id || actor.kind !== handoff.executionOwner.kind) {
    const error = new Error('handoff acceptance actor is not the declared execution owner');
    error.code = 'REVIEW_HANDOFF_OWNER_MISMATCH';
    throw error;
  }
  const next = structuredClone(record);
  const at = nowIso(input.at);
  next.handoff.acceptedAt = at;
  next.status = 'executing';
  next.updatedAt = at;
  appendHistory(next, 'execution_claimed', actor, at, { handoffId: handoff.handoffId });
  return deepFreezeReview(next);
}

export function beginReviewExecution(record, input = {}) {
  assertStatus(record, ['accepted'], 'begin execution');
  const next = structuredClone(record);
  const actor = normalizeReviewActor(input.actor, 'agent');
  const at = nowIso(input.at);
  next.status = 'executing';
  next.phase.active = false;
  next.phase.exitedAt = at;
  next.updatedAt = at;
  appendHistory(next, 'execution_started', actor, at, { artifactDigest: next.artifact.digest });
  return deepFreezeReview(next);
}

export function closeReview(record, input = {}) {
  assertStatus(record, ['accepted', 'handed_off', 'executing'], 'close review');
  const next = structuredClone(record);
  const actor = normalizeReviewActor(input.actor, 'agent');
  const at = nowIso(input.at);
  next.status = 'closed';
  next.phase.active = false;
  next.phase.exitedAt ||= at;
  next.updatedAt = at;
  appendHistory(next, 'closed', actor, at);
  return deepFreezeReview(next);
}

export function cancelReview(record, input = {}) {
  assertStatus(record, ['drafting', 'review_requested', 'revision_requested'], 'cancel review');
  const next = structuredClone(record);
  const actor = normalizeReviewActor(input.actor, 'agent');
  const at = nowIso(input.at);
  next.status = 'cancelled';
  next.phase.active = false;
  next.phase.exitedAt = at;
  next.updatedAt = at;
  appendHistory(next, 'cancelled', actor, at, { reason: String(input.reason || 'cancelled') });
  return deepFreezeReview(next);
}

export function reviewRecoveryStatus(record, options = {}) {
  if (!record) return deepFreezeReview({ state: 'missing', reviewId: String(options.reviewId || '') });
  if (!REVIEW_STATUSES.includes(record.status)) return deepFreezeReview({ state: 'stale', reviewId: record.reviewId, reason: 'unsupported-status' });
  if (options.currentArtifactDigest && options.currentArtifactDigest !== record.artifact.digest) {
    return deepFreezeReview({ state: 'stale', reviewId: record.reviewId, status: record.status, reason: 'artifact-digest-changed' });
  }
  const completed = ['closed', 'cancelled'].includes(record.status);
  return deepFreezeReview({
    state: completed ? 'completed' : 'pending',
    reviewId: record.reviewId,
    status: record.status,
    artifactDigest: record.artifact.digest,
    receipt: reviewReceipt(record),
  });
}
