#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { normalizeHostAction } from '../hooks/action-envelope.mjs';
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
  requestReview,
  requestReviewRevision,
  resolveAnnotation,
  reviseReviewArtifact,
  reviewDigest,
  reviewIntegrityDigest,
  validateReviewExchangeRecord,
} from './devrules-lib/review-exchange/index.mjs';

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-review-exchange-'));
const repo = path.join(temp, 'repo');
const dataRoot = path.join(temp, 'private-state');
await fs.mkdir(repo, { recursive: true });
const store = createReviewExchangeStore({ repo, dataRoot });

const routine = createReviewExchange({
  reviewId: 'review-routine-001',
  title: 'Routine implementation plan',
  cwd: repo,
  artifact: { kind: 'plan', content: '# Plan\n\n1. Inspect\n2. Verify', ref: 'review://routine' },
  actor: { kind: 'agent', id: 'agent:planner' },
});
assert.equal(routine.status, 'drafting');
assert.equal(routine.approvalPolicy.mode, 'agent-review', 'ordinary quality planning must not create a user gate');
assert.deepEqual(validateReviewExchangeRecord(routine, { repo }), []);
await store.create(routine);
assert.equal((await store.get(routine.reviewId)).artifact.digest, routine.artifact.digest);
if (process.platform !== 'win32') {
  assert.equal((await fs.stat(path.join(dataRoot, store.repoRef))).mode & 0o777, 0o700);
  assert.equal((await fs.stat(path.join(dataRoot, store.repoRef, `${routine.reviewId}.json`))).mode & 0o777, 0o600);
}

let record = await store.update(routine.reviewId, (current) => requestReview(current, {
  actor: { kind: 'agent', id: 'agent:planner' },
}), { integrityDigest: reviewIntegrityDigest(routine) });
record = await store.update(record.reviewId, (current) => addReviewAnnotation(current, {
  anchor: { kind: 'line', startLine: 4, endLine: 4, fileRef: 'PLAN.md' },
  comment: 'Verification needs an explicit negative case.',
  severity: 'error',
  author: { kind: 'reviewer', id: 'reviewer:quality' },
}), { artifactDigest: record.artifact.digest });
const annotationId = record.annotations[0].annotationId;
record = await store.update(record.reviewId, (current) => requestReviewRevision(current, {
  actor: { kind: 'reviewer', id: 'reviewer:quality' },
}));
record = await store.update(record.reviewId, (current) => reviseReviewArtifact(current, {
  content: '# Plan\n\n1. Inspect\n2. Implement\n3. Verify positive and negative cases',
  actor: { kind: 'agent', id: 'agent:planner' },
}));
assert.equal(record.status, 'drafting');
assert.equal(record.diffs.length, 1);
assert.equal(record.diffs[0].before.digest, routine.artifact.digest);
assert.equal(record.diffs[0].after.digest, record.artifact.digest);
assert.equal(record.annotations[0].anchorState.stale, true);
record = await store.update(record.reviewId, (current) => resolveAnnotation(current, {
  annotationId,
  disposition: 'superseded',
  comment: 'Addressed in the rewritten verification step.',
  actor: { kind: 'agent', id: 'agent:planner' },
}));
record = await store.update(record.reviewId, (current) => requestReview(current));
record = await store.update(record.reviewId, (current) => acceptReview(current, {
  actor: { kind: 'agent', id: 'agent:reviewer' },
}));
assert.equal(record.status, 'accepted');

const policy = createPlanningPhasePolicy(record, { repoRoot: repo });
function gate(tool, input, cwd = repo) {
  return evaluatePlanningAction(policy, normalizeHostAction(tool, input, { cwd, repoRoot: repo }));
}
assert.equal(gate('bash', { cmd: 'rg -n TODO .' }).status, 'pass');
assert.equal(gate('bash', { cmd: 'touch output.txt' }).reasonCode, 'command-not-proven-read-only');
assert.equal(gate('bash', { cmd: 'pwd', cwd: path.join(temp, 'outside') }).reasonCode, 'path-escape-forbidden');
assert.equal(gate('bash', { cmd: 'cat .env' }).reasonCode, 'credential-use-forbidden');
assert.equal(gate('bash', { cmd: 'curl https://example.com' }).reasonCode, 'external-effect-forbidden');
assert.equal(gate('bash', { cmd: 'rm -rf generated' }).reasonCode, 'destructive-effect-forbidden');
assert.equal(gate('bash', { cmd: 'node build.mjs' }).reasonCode, 'command-not-proven-read-only');
assert.equal(gate('apply_patch', { path: path.join(repo, 'PLAN.md') }).reasonCode, 'filesystem-write-forbidden');
assert.equal(gate('read', { path: path.join(repo, 'README.md') }).status, 'pass');
assert.equal(gate('read', { path: '/etc/passwd' }).reasonCode, 'path-escape-forbidden');

record = await store.update(record.reviewId, (current) => createReviewHandoff(current, {
  actor: { kind: 'agent', id: 'agent:planner' },
  executionOwner: { kind: 'external-executor', id: 'agent:executor' },
}));
assert.equal(record.phase.active, false);
await assert.rejects(
  () => store.update(record.reviewId, (current) => acceptReviewHandoff(current, {
    handoffId: current.handoff.handoffId,
    handoffDigest: current.handoff.digest,
    artifactDigest: current.handoff.artifact.digest,
    cwd: current.handoff.cwd,
    reviewReceiptDigest: 'sha256:wrong',
    actor: current.handoff.executionOwner,
  })),
  (error) => error.code === 'REVIEW_HANDOFF_MISMATCH',
);
record = await store.update(record.reviewId, (current) => acceptReviewHandoff(current, {
  handoffId: current.handoff.handoffId,
  handoffDigest: current.handoff.digest,
  artifactDigest: current.handoff.artifact.digest,
  cwd: current.handoff.cwd,
  reviewReceiptDigest: current.handoff.reviewReceiptDigest,
  actor: current.handoff.executionOwner,
}));
assert.equal(record.status, 'executing');
record = await store.update(record.reviewId, (current) => closeReview(current, {
  actor: { kind: 'external-executor', id: 'agent:executor' },
}));
assert.equal((await store.recover(record.reviewId)).state, 'completed');
assert.equal((await store.recover('review-does-not-exist')).state, 'missing');

const protectedReview = createReviewExchange({
  reviewId: 'review-protected-001',
  cwd: repo,
  content: 'Deploy the selected product direction.',
  decisionClasses: ['product-direction'],
});
assert.equal(protectedReview.approvalPolicy.mode, 'user-gate');
const protectedRequested = requestReview(protectedReview);
assert.throws(
  () => acceptReview(protectedRequested, { actor: { kind: 'agent', id: 'agent:reviewer' } }),
  (error) => error.code === 'REVIEW_USER_GATE_REQUIRED',
);
const protectedAccepted = acceptReview(protectedRequested, { actor: { kind: 'user', id: 'user:owner' } });
assert.equal(beginReviewExecution(protectedAccepted, { actor: { kind: 'agent', id: 'agent:executor' } }).status, 'executing');

const cancelled = cancelReview(createReviewExchange({ reviewId: 'review-cancel-001', cwd: repo, content: 'Draft' }));
assert.equal(cancelled.status, 'cancelled');

await assert.rejects(
  () => store.update(routine.reviewId, (current) => current, { integrityDigest: 'sha256:stale' }),
  (error) => error.code === 'REVIEW_CONCURRENT_CHANGE',
);
assert.throws(
  () => createReviewExchange({ reviewId: 'review-secret-001', cwd: repo, content: 'api_key=supersecretvalue123' }),
  (error) => error.code === 'REVIEW_SECRET_REJECTED',
);

const fileContent = '# Durable file plan\n';
await fs.writeFile(path.join(repo, 'PLAN.md'), fileContent);
const fileReview = createReviewExchange({
  reviewId: 'review-file-001',
  cwd: repo,
  artifact: { kind: 'plan', source: 'file', repoRelativePath: 'PLAN.md', ref: 'file://PLAN.md', content: fileContent },
});
await store.create(fileReview);
assert.equal((await store.recover(fileReview.reviewId)).state, 'pending');
await fs.writeFile(path.join(repo, 'PLAN.md'), '# Changed outside review\n');
assert.deepEqual(
  { state: (await store.recover(fileReview.reviewId)).state, reason: (await store.recover(fileReview.reviewId)).reason },
  { state: 'stale', reason: 'artifact-digest-changed' },
);

const linkRoot = path.join(temp, 'linked-state');
await fs.symlink(dataRoot, linkRoot);
const unsafeStore = createReviewExchangeStore({ repo, dataRoot: linkRoot });
await assert.rejects(() => unsafeStore.list(), /may not be a symlink|unsafe review exchange directory/);

assert.equal(reviewDigest(record.artifact.content), record.artifact.digest);
console.log('review exchange kernel selftest: PASS');
