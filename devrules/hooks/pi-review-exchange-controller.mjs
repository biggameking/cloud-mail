import path from 'node:path';

import { normalizeHostAction } from './action-envelope.mjs';
import {
  acceptReview,
  acceptReviewHandoff,
  addReviewAnnotation,
  beginReviewExecution,
  cancelReview,
  closeReview,
  createPlanningPhasePolicy,
  createReviewExchange,
  createReviewExchangeStore,
  createReviewHandoff,
  evaluatePlanningAction,
  renderReviewDiff,
  requestReview,
  requestReviewRevision,
  resolveAnnotation,
  reviseReviewArtifact,
  reviewIntegrityDigest,
  reviewReceipt,
} from './review-exchange/index.mjs';

function agentActor(id = 'pi:agent') {
  return { kind: 'agent', id };
}

function userActor(id = 'pi:user') {
  return { kind: 'user', id };
}

function repositoryFor(ctx, options) {
  return path.resolve(String(options.repo || ctx?.cwd || ''));
}

function recordLine(record) {
  return `${record.reviewId} · ${record.status} · r${record.artifact.revision} · ${record.artifact.digest.slice(0, 20)} · ${record.title}`;
}

export function renderPiReview(record) {
  if (!record) return 'No review exchange is selected.';
  const receipt = reviewReceipt(record);
  const annotations = record.annotations.length
    ? record.annotations.map((annotation) => {
      const anchor = annotation.anchor.kind === 'line' || annotation.anchor.kind === 'file'
        ? `lines ${annotation.anchor.startLine}-${annotation.anchor.endLine}`
        : `text ${annotation.anchor.startOffset}-${annotation.anchor.endOffset}`;
      const stale = annotation.anchorState.stale ? ` stale:${annotation.anchorState.reason}` : ' current';
      return `- ${annotation.annotationId} [${annotation.severity}/${annotation.disposition}] ${anchor};${stale}\n  ${annotation.comment}`;
    }).join('\n')
    : '- none';
  const handoff = record.handoff ? [
    `Handoff: ${record.handoff.handoffId}`,
    `Handoff digest: ${record.handoff.digest}`,
    `Execution owner: ${record.handoff.executionOwner.kind}:${record.handoff.executionOwner.id}`,
    `Review receipt digest: ${record.handoff.reviewReceiptDigest}`,
  ].join('\n') : 'Handoff: none';
  return [
    `Review: ${record.reviewId}`,
    `Title: ${record.title}`,
    `Status: ${record.status}`,
    `Approval: ${record.approvalPolicy.mode}${record.approvalPolicy.reasons.length ? ` (${record.approvalPolicy.reasons.join(', ')})` : ''}`,
    `Repository: ${record.repository.cwd}`,
    `Artifact: ${record.artifact.ref}`,
    `Artifact digest: ${record.artifact.digest}`,
    `Revision: ${record.artifact.revision}`,
    `Receipt: ${receipt.digest}`,
    '',
    '## Artifact',
    '',
    record.artifact.content,
    '',
    '## Annotations',
    '',
    annotations,
    '',
    '## Latest diff',
    '',
    renderReviewDiff(record.diffs.at(-1)),
    '',
    '## Handoff',
    '',
    handoff,
  ].join('\n');
}

export function renderPiReviewHandoff(record) {
  if (!record?.handoff) throw new Error('review has no handoff payload');
  return JSON.stringify({
    reviewId: record.reviewId,
    handoffId: record.handoff.handoffId,
    handoffDigest: record.handoff.digest,
    artifactDigest: record.handoff.artifact.digest,
    cwd: record.handoff.cwd,
    reviewReceiptDigest: record.handoff.reviewReceiptDigest,
    executionOwner: record.handoff.executionOwner,
  }, null, 2);
}

export function createPiReviewExchangeController(pi, options = {}) {
  const stores = new Map();
  const selected = new Map();

  function storeFor(ctx) {
    const repo = repositoryFor(ctx, options);
    let store = stores.get(repo);
    if (!store) {
      store = (options.storeFactory || createReviewExchangeStore)({
        repo,
        dataRoot: options.dataRoot || process.env.DEVRULES_REVIEW_DATA_ROOT,
        homeDir: options.homeDir,
      });
      stores.set(repo, store);
    }
    return store;
  }

  async function selectRecord(ctx, reviewId = '') {
    const store = storeFor(ctx);
    const id = String(reviewId || selected.get(store.repo) || '');
    let record = id ? await store.get(id) : null;
    if (!record) record = await store.findActive();
    if (record) selected.set(store.repo, record.reviewId);
    return record;
  }

  async function requireRecord(ctx, reviewId = '') {
    const record = await selectRecord(ctx, reviewId);
    if (!record) throw new Error(`review exchange is missing${reviewId ? `: ${reviewId}` : ''}`);
    return record;
  }

  async function mutate(ctx, reviewId, operation) {
    const store = storeFor(ctx);
    const current = await requireRecord(ctx, reviewId);
    const next = await store.update(current.reviewId, operation, {
      integrityDigest: reviewIntegrityDigest(current),
      artifactDigest: current.artifact.digest,
    });
    selected.set(store.repo, next.reviewId);
    return next;
  }

  async function create(ctx, input = {}) {
    const store = storeFor(ctx);
    const active = await store.findActive();
    if (active) throw new Error(`active planning review already exists: ${active.reviewId}`);
    const record = createReviewExchange({
      reviewId: input.reviewId,
      title: input.title,
      cwd: store.repo,
      ownerAdapter: 'pi/review-exchange',
      allowArtifactWrite: false,
      artifact: {
        kind: input.kind || 'plan',
        ref: input.ref,
        content: input.content,
        repoRelativePath: input.repoRelativePath || null,
        source: input.repoRelativePath ? 'file' : 'inline',
      },
      decisionClasses: input.decisionClasses || ['routine-quality'],
      explicitUserApproval: input.explicitUserApproval === true,
      actor: input.actor || agentActor(),
    });
    const persisted = await store.create(record);
    selected.set(store.repo, persisted.reviewId);
    return persisted;
  }

  async function list(ctx) {
    return storeFor(ctx).list();
  }

  async function recover(ctx, reviewId = '') {
    const store = storeFor(ctx);
    let id = String(reviewId || selected.get(store.repo) || '');
    if (!id) {
      id = (await store.findActive())?.reviewId || '';
      if (!id) {
        const pending = (await store.list()).filter((record) => !['closed', 'cancelled'].includes(record.status));
        if (pending.length > 1) throw new Error('multiple pending reviews exist; recover by exact review id');
        id = pending[0]?.reviewId || '';
      }
    }
    if (!id) return { state: 'missing', reviewId: '' };
    const result = await store.recover(id);
    if (result.state !== 'missing') selected.set(store.repo, id);
    return result;
  }

  async function request(ctx, reviewId = '') {
    return mutate(ctx, reviewId, (record) => requestReview(record, { actor: agentActor() }));
  }

  async function annotate(ctx, reviewId, input) {
    return mutate(ctx, reviewId, (record) => addReviewAnnotation(record, {
      ...input,
      author: input.author || { kind: 'reviewer', id: 'pi:reviewer' },
    }));
  }

  async function requestRevision(ctx, reviewId = '') {
    return mutate(ctx, reviewId, (record) => requestReviewRevision(record, {
      actor: { kind: 'reviewer', id: 'pi:reviewer' },
    }));
  }

  async function revise(ctx, reviewId, content) {
    return mutate(ctx, reviewId, (record) => reviseReviewArtifact(record, {
      content,
      actor: agentActor(),
    }));
  }

  async function resolve(ctx, reviewId, input) {
    return mutate(ctx, reviewId, (record) => resolveAnnotation(record, {
      ...input,
      actor: input.actor || agentActor(),
    }));
  }

  async function accept(ctx, reviewId, input = {}) {
    return mutate(ctx, reviewId, (record) => acceptReview(record, {
      actor: input.asUser ? userActor(input.userId) : agentActor(input.agentId),
    }));
  }

  async function handoff(ctx, reviewId, input = {}) {
    return mutate(ctx, reviewId, (record) => createReviewHandoff(record, {
      executionOwner: input.executionOwner,
      actor: input.actor || agentActor(),
    }));
  }

  async function claim(ctx, reviewId, input = {}) {
    return mutate(ctx, reviewId, (record) => {
      if (!record.handoff || input.handoffDigest !== record.handoff.digest) {
        const error = new Error('claim requires the exact digest-bound handoff payload, not only a path or review id');
        error.code = 'REVIEW_HANDOFF_MISMATCH';
        throw error;
      }
      return acceptReviewHandoff(record, {
        handoffId: record.handoff.handoffId,
        handoffDigest: input.handoffDigest,
        artifactDigest: record.handoff.artifact.digest,
        cwd: record.handoff.cwd,
        reviewReceiptDigest: record.handoff.reviewReceiptDigest,
        actor: input.actor,
      });
    });
  }

  async function execute(ctx, reviewId = '') {
    return mutate(ctx, reviewId, (record) => beginReviewExecution(record, { actor: agentActor('pi:executor') }));
  }

  async function close(ctx, reviewId = '') {
    return mutate(ctx, reviewId, (record) => closeReview(record, { actor: agentActor() }));
  }

  async function cancel(ctx, reviewId = '', reason = '') {
    return mutate(ctx, reviewId, (record) => cancelReview(record, { actor: agentActor(), reason }));
  }

  async function gateToolCall(event, ctx) {
    const store = storeFor(ctx);
    const action = normalizeHostAction(String(event?.toolName || ''), event?.input || {}, {
      repoRoot: store.repo, cwd: ctx?.cwd || store.repo,
    });
    const diagnosis = evaluatePlanningAction({ active: true, reviewId: '', digest: '', allowedEffects: ['read'], artifact: {} }, action);
    const unavailable = (record, reasonCode, detail) => ({ record, action,
      decision: { ...diagnosis, status: diagnosis.allowed ? 'pass' : 'block',
        reasonCode: diagnosis.allowed ? 'review-recovery-diagnosis' : reasonCode,
        detail: diagnosis.allowed ? 'Review state needs repair; repository diagnosis remains available.' : detail },
    });
    let record;
    try {
      record = await store.findActive();
    } catch (error) {
      return unavailable(null, 'active-review-ambiguous', 'Review state is unreadable; diagnose and recover the exact review before its dependent mutation.');
    }
    if (!record) return null;
    selected.set(store.repo, record.reviewId);
    let recovery;
    try { recovery = await store.recover(record.reviewId); }
    catch { return unavailable(record, 'review-recovery-unavailable', 'Recover the exact review before its dependent mutation.'); }
    if (recovery.state === 'stale' || recovery.state === 'missing') {
      return unavailable(record, `review-${recovery.state}`, recovery.reason || 'review state is unavailable');
    }
    const policy = createPlanningPhasePolicy(record, { repoRoot: store.repo });
    return { record, action, decision: evaluatePlanningAction(policy, action) };
  }

  return Object.freeze({
    create,
    list,
    get: requireRecord,
    recover,
    request,
    annotate,
    requestRevision,
    revise,
    resolve,
    accept,
    handoff,
    claim,
    execute,
    close,
    cancel,
    gateToolCall,
    render: renderPiReview,
    renderHandoff: renderPiReviewHandoff,
    summary: async (ctx) => {
      const records = await list(ctx);
      return records.length ? records.map(recordLine).join('\n') : 'No durable review exchanges exist for this repository.';
    },
  });
}
