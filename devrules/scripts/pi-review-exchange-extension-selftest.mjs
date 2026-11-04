#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  reviewExchangeHarness,
  stageReviewExchangeExtension,
} from './pi-review-exchange-test-harness.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-review-exchange-'));
try {
  const staged = path.join(root, 'extension');
  const repo = path.join(root, 'repo');
  const dataRoot = path.join(root, 'state');
  await fs.mkdir(repo, { recursive: true });
  await stageReviewExchangeExtension(staged);
  const module = await import(`${pathToFileURL(path.join(staged, 'pi-review-exchange-extension.ts')).href}?v=${Date.now()}`);

  const h = reviewExchangeHarness({
    cwd: repo,
    editorResponses: [
      '# Plan\n\n1. Inspect\n2. Verify',
      '# Plan\n\n1. Inspect\n2. Implement\n3. Verify positive and negative cases',
    ],
  });
  const controller = module.default(h.pi, { dataRoot });
  assert.ok(h.commands.has('devrules-review'));
  assert.ok(h.handlers.has('tool_call'));
  assert.ok(h.handlers.has('session_start'));

  await h.commands.get('devrules-review').handler('create Routine plan', h.ctx);
  let [record] = await controller.list(h.ctx);
  assert.equal(record.status, 'drafting');
  assert.equal(record.approvalPolicy.mode, 'agent-review');
  assert.equal(h.confirmations.length, 0);

  const readDecision = (await h.emit('tool_call', { toolName: 'read', input: { path: path.join(repo, 'README.md') } })).at(-1);
  assert.equal(readDecision, undefined);
  const writeDecision = (await h.emit('tool_call', { toolName: 'write', input: { path: path.join(repo, 'src.ts'), content: 'x' } })).at(-1);
  assert.equal(writeDecision.block, true);
  assert.match(writeDecision.reason, /filesystem-write-forbidden/);
  assert.equal(h.appendedEntries.at(-1).type, 'devrules-review-gate-audit');
  const bashWriteDecision = (await h.emit('tool_call', { toolName: 'bash', input: { cmd: 'touch generated.txt' } })).at(-1);
  assert.equal(bashWriteDecision.block, true);

  await h.commands.get('devrules-review').handler('request', h.ctx);
  await h.commands.get('devrules-review').handler('annotate 4 4 error Add a negative verification case', h.ctx);
  record = await controller.get(h.ctx);
  const annotationId = record.annotations[0].annotationId;
  await h.commands.get('devrules-review').handler('request-revision', h.ctx);
  await h.commands.get('devrules-review').handler('revise', h.ctx);
  record = await controller.get(h.ctx);
  assert.equal(record.diffs.length, 1);
  assert.equal(record.annotations[0].anchorState.stale, true);
  await h.commands.get('devrules-review').handler(`resolve ${annotationId} superseded Addressed in revision 2`, h.ctx);
  await h.commands.get('devrules-review').handler('request', h.ctx);
  await h.commands.get('devrules-review').handler('accept', h.ctx);
  record = await controller.get(h.ctx);
  assert.equal(record.status, 'accepted');
  assert.equal(h.confirmations.length, 0, 'routine quality acceptance must not ask the user for authority');

  await h.commands.get('devrules-review').handler('handoff external-executor pi:executor', h.ctx);
  record = await controller.get(h.ctx);
  assert.equal(record.status, 'handed_off');
  assert.match(h.editorPreviews.at(-1).value, new RegExp(record.handoff.digest.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await h.commands.get('devrules-review').handler(`${'claim'} ${record.reviewId} sha256:wrong external-executor pi:executor`, h.ctx);
  assert.ok(h.notifications.some(({ level, message }) => level === 'error' && /exact digest-bound handoff/.test(message)));
  await h.commands.get('devrules-review').handler(`claim ${record.reviewId} ${record.handoff.digest} external-executor pi:executor`, h.ctx);
  record = await controller.get(h.ctx);
  assert.equal(record.status, 'executing');

  const restartedHarness = reviewExchangeHarness({ cwd: repo });
  const restarted = module.default(restartedHarness.pi, { dataRoot });
  await restartedHarness.emit('session_start', { type: 'session_start', reason: 'reload' });
  assert.equal(restartedHarness.notifications.length, 0, 'routine recovery stays out of the conversation UI');
  assert.ok(restartedHarness.appendedEntries.some(({ type }) => type === 'devrules-review-recovery'));
  assert.equal((await restarted.get(restartedHarness.ctx, record.reviewId)).status, 'executing');
  await restarted.close(restartedHarness.ctx, record.reviewId);
  assert.equal((await restarted.recover(restartedHarness.ctx, record.reviewId)).state, 'completed');

  const protectedHarness = reviewExchangeHarness({
    cwd: repo,
    editorResponses: ['# Product direction\n\nChoose rollout A.'],
    confirmResult: false,
  });
  const protectedController = module.default(protectedHarness.pi, { dataRoot });
  await protectedHarness.commands.get('devrules-review').handler('create --class product-direction Protected plan', protectedHarness.ctx);
  await protectedHarness.commands.get('devrules-review').handler('request', protectedHarness.ctx);
  await protectedHarness.commands.get('devrules-review').handler('accept', protectedHarness.ctx);
  let protectedRecord = await protectedController.get(protectedHarness.ctx);
  assert.equal(protectedRecord.status, 'review_requested');
  assert.ok(protectedHarness.notifications.some(({ level, message }) => level === 'error' && /cancelled/.test(message)));
  protectedHarness.setConfirmResult(true);
  await protectedHarness.commands.get('devrules-review').handler('accept', protectedHarness.ctx);
  protectedRecord = await protectedController.get(protectedHarness.ctx);
  assert.equal(protectedRecord.status, 'accepted');
  assert.equal(protectedRecord.history.at(-1).actor.kind, 'user');

  console.log('Pi review exchange extension selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
