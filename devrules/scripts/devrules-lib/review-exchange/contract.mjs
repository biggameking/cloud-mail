import crypto from 'node:crypto';
import path from 'node:path';

export const REVIEW_EXCHANGE_SCHEMA_VERSION = 1;
export const REVIEW_ARTIFACT_KINDS = Object.freeze(['plan', 'diff', 'markdown', 'assistant-message']);
export const REVIEW_STATUSES = Object.freeze([
  'drafting', 'review_requested', 'revision_requested', 'accepted',
  'handed_off', 'executing', 'closed', 'cancelled',
]);
export const REVIEW_ACTOR_KINDS = Object.freeze(['agent', 'user', 'reviewer', 'project-owner', 'external-executor']);
export const REVIEW_DECISION_CLASSES = Object.freeze([
  'routine-quality', 'product-direction', 'material-user-outcome', 'irreversible',
  'production', 'credential', 'financial', 'workflow-user-owned',
]);
export const REVIEW_MAX_ARTIFACT_BYTES = 512 * 1024;

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

export function reviewDigest(value) {
  const input = typeof value === 'string' ? value : JSON.stringify(canonical(value));
  return `sha256:${crypto.createHash('sha256').update(input).digest('hex')}`;
}

export function deepFreezeReview(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreezeReview(child);
  return Object.freeze(value);
}

export function reviewContentContainsSecret(value) {
  const text = String(value || '');
  return [
    /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i,
    /\bAuthorization\s*:\s*Bearer\s+[^\s,;]+/i,
    /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|password|passwd|client[_-]?secret|private[_-]?key)\b\s*[=:]\s*["']?[^\s,"'};]{8,}/i,
    /\b(?:sk|pk)-(?:live|test|proj)?-?[A-Za-z0-9_-]{12,}\b/,
    /\b(?:ghp|gho|ghu|ghs|github_pat|glpat|xox[baprs])-[_A-Za-z0-9]{10,}\b/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /https?:\/\/[^\s/:]+:[^\s@/]+@/i,
  ].some((pattern) => pattern.test(text));
}

export function assertReviewContentSafe(content, label = 'review artifact') {
  const text = String(content ?? '');
  if (Buffer.byteLength(text, 'utf8') > REVIEW_MAX_ARTIFACT_BYTES) {
    throw new Error(`${label} exceeds ${REVIEW_MAX_ARTIFACT_BYTES} bytes`);
  }
  if (reviewContentContainsSecret(text)) {
    const error = new Error(`${label} contains credential-like material and may not enter durable review state`);
    error.code = 'REVIEW_SECRET_REJECTED';
    throw error;
  }
  return text;
}

export function normalizeReviewActor(actor = {}, fallbackKind = 'agent') {
  const kind = String(actor.kind || fallbackKind);
  if (!REVIEW_ACTOR_KINDS.includes(kind)) throw new Error(`unsupported review actor kind: ${kind}`);
  const id = String(actor.id || `${kind}:unspecified`).trim();
  if (!id || id.length > 160) throw new Error('review actor id must contain 1..160 characters');
  return deepFreezeReview({ kind, id });
}

export function deriveReviewApprovalPolicy(input = {}) {
  const decisionClasses = [...new Set((input.decisionClasses || ['routine-quality']).map(String))];
  for (const value of decisionClasses) {
    if (!REVIEW_DECISION_CLASSES.includes(value)) throw new Error(`unsupported review decision class: ${value}`);
  }
  const reasons = [];
  if (input.explicitUserApproval === true) reasons.push('explicit-user-per-plan-approval');
  const protectedClasses = decisionClasses.filter((value) => value !== 'routine-quality');
  reasons.push(...protectedClasses);
  return deepFreezeReview({
    mode: reasons.length ? 'user-gate' : 'agent-review',
    reasons,
    decisionClasses,
  });
}

export function createReviewArtifact(input = {}) {
  const kind = String(input.kind || 'plan');
  if (!REVIEW_ARTIFACT_KINDS.includes(kind)) throw new Error(`unsupported review artifact kind: ${kind}`);
  const content = assertReviewContentSafe(input.content, 'review artifact');
  const revision = Number(input.revision || 1);
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('review artifact revision must be a positive integer');
  const digest = reviewDigest(content);
  const ref = String(input.ref || `review://artifact/${digest.slice('sha256:'.length)}`).trim();
  if (!ref || ref.length > 1000) throw new Error('review artifact ref must contain 1..1000 characters');
  const repoRelativePath = input.repoRelativePath == null ? null : String(input.repoRelativePath).replace(/\\/g, '/').replace(/^\.\//, '');
  if (repoRelativePath && (path.posix.isAbsolute(repoRelativePath) || repoRelativePath.split('/').includes('..'))) {
    throw new Error('review artifact repository path must remain inside the repository');
  }
  return deepFreezeReview({
    kind,
    ref,
    digest,
    revision,
    content,
    repoRelativePath,
    source: input.source === 'file' ? 'file' : 'inline',
  });
}

export function reviewReceipt(record) {
  const semantic = {
    schemaVersion: record.schemaVersion,
    reviewId: record.reviewId,
    repository: record.repository,
    status: record.status,
    artifact: {
      ref: record.artifact.ref,
      digest: record.artifact.digest,
      revision: record.artifact.revision,
    },
    approvalPolicy: record.approvalPolicy,
    annotations: (record.annotations || []).map((annotation) => ({
      annotationId: annotation.annotationId,
      artifactDigest: annotation.artifactDigest,
      severity: annotation.severity,
      stale: annotation.anchorState.stale,
      disposition: annotation.disposition,
    })),
    handoff: record.handoff ? {
      handoffId: record.handoff.handoffId,
      digest: record.handoff.digest,
      executionOwner: record.handoff.executionOwner,
      acceptedAt: record.handoff.acceptedAt,
    } : null,
  };
  return deepFreezeReview({ ...semantic, digest: reviewDigest(semantic) });
}

export function reviewIntegrityDigest(record) {
  const semantic = structuredClone(record);
  delete semantic.integrityDigest;
  return reviewDigest(semantic);
}
