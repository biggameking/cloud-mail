#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  readAgentThreadRegistry,
  runAgentThreadCommand,
} from './devrules-lib/agent-thread-orchestration.mjs';

const WHEN = new Date('2026-08-01T00:00:00.000Z');

function baseInput(extra = {}) {
  return {
    initiativeId: 'initiative-1',
    actorRole: 'main',
    actorThreadId: 'main-task',
    ...extra,
  };
}

function workInput(workItemId, extra = {}) {
  return baseInput({
    laneId: 'docs-lane',
    workItemId,
    goal: `Deliver ${workItemId}`,
    inScope: ['Implement the bounded supporting outcome'],
    nonGoals: ['Do not change core architecture'],
    ownedPaths: [`support/${workItemId}`],
    forbiddenPaths: ['core'],
    dependencies: [],
    doneCriteria: ['Declared behavior is observable'],
    verification: ['node focused-test.mjs'],
    anchorRevision: 'anchor-1',
    planRevision: 'plan-1',
    baseSha: 'a'.repeat(40),
    maxEffect: 'local-repository-write',
    stopConditions: ['Stop on scope expansion or stale base'],
    ...extra,
  });
}

function laneInput(extra = {}) {
  return baseInput({
    host: 'portable-host',
    modelRole: 'bounded-executor',
    hostCapabilities: { create: true, resume: true, send: true, wait: true, inspect: true, interrupt: false },
    modelBinding: { provider: 'test-provider', model: 'current-test-model', effort: 'highest-supported', observedAt: WHEN.toISOString(), fallbackPolicy: 'explicit-only' },
    ...extra,
  });
}

async function apply(filePath, command, input) {
  return runAgentThreadCommand({ command, input, apply: true, filePath, now: WHEN });
}

async function testLifecycle(root) {
  const filePath = path.join(root, 'agent-threads.json');
  const initialized = await apply(filePath, 'init', {
    initiativeId: 'initiative-1',
    actorRole: 'main',
    repo: '/workspace/project',
    mainThreadId: 'main-task',
    mainHost: 'codex',
    mainCoreResponsibilities: ['Own the state machine and integration gate'],
    maxExecutors: 3,
    anchorRevision: 'anchor-1',
    planRevision: 'plan-1',
  });
  assert.equal(initialized.status, 'pass');
  assert.equal(initialized.hostAction, null);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600, 'state must be private');
  }

  const status = await runAgentThreadCommand({
    command: 'status',
    input: { initiativeId: 'initiative-1' },
    filePath,
  });
  assert.equal(status.status, 'report');
  assert.deepEqual(status.initiatives.map((initiative) => initiative.id), ['initiative-1']);

  const incapable = await apply(filePath, 'register', laneInput({
    laneId: 'incapable',
    theme: 'cannot resume',
    threadId: 'executor-incapable',
    hostCapabilities: { create: true, resume: false, send: true, wait: true, inspect: true, interrupt: false },
  }));
  assert.equal(incapable.status, 'fail');
  assert.match(incapable.error, /missing capabilities: resume/);

  for (const [laneId, theme, threadId] of [
    ['docs-lane', 'docs and adapters', 'executor-docs'],
    ['tests-lane', 'verification', 'executor-tests'],
    ['integration-lane', 'integration evidence', 'executor-integration'],
  ]) {
    const registered = await apply(filePath, 'register', laneInput({ laneId, theme, threadId }));
    assert.equal(registered.status, 'pass');
  }
  const fourth = await apply(filePath, 'register', laneInput({ laneId: 'fourth', theme: 'overflow', threadId: 'executor-fourth' }));
  assert.equal(fourth.status, 'fail');
  assert.match(fourth.error, /limit reached/);

  const first = await apply(filePath, 'enqueue', workInput('work-1'));
  assert.equal(first.state, 'queued');
  assert.equal(first.hostAction, null, 'enqueue must never send to a host');
  const second = await apply(filePath, 'enqueue', workInput('work-2', { dependencies: ['work-1'] }));
  assert.equal(second.hostAction, null);

  const skip = await apply(filePath, 'dispatch', baseInput({
    laneId: 'docs-lane', workItemId: 'work-2', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: 'a'.repeat(40),
  }));
  assert.equal(skip.status, 'fail');
  assert.match(skip.error, /FIFO head is work-1/);

  const dispatched = await apply(filePath, 'dispatch', baseInput({
    laneId: 'docs-lane', workItemId: 'work-1', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: 'a'.repeat(40),
  }));
  assert.equal(dispatched.hostAction.kind, 'send-work-item');
  assert.equal(dispatched.hostAction.interrupt, false);

  const queuedWhileActive = await apply(filePath, 'enqueue', workInput('work-3'));
  assert.equal(queuedWhileActive.hostAction, null);
  assert.match(queuedWhileActive.reason, /without interrupting/);
  const interruptAttempt = await apply(filePath, 'dispatch', baseInput({
    laneId: 'docs-lane', workItemId: 'work-2', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: 'a'.repeat(40),
  }));
  assert.equal(interruptAttempt.status, 'fail');
  assert.match(interruptAttempt.error, /cannot interrupt/);

  const wrongExecutor = await apply(filePath, 'report', {
    ...workInput('work-1'), actorRole: 'executor', actorThreadId: 'executor-wrong', reportStatus: 'completed', summary: 'done', changedPaths: ['support/work-1/a.md'], evidence: ['test pass'], risks: [],
  });
  assert.equal(wrongExecutor.status, 'fail');
  const outOfScope = await apply(filePath, 'report', {
    ...workInput('work-1'), actorRole: 'executor', actorThreadId: 'executor-docs', reportStatus: 'completed', summary: 'done', changedPaths: ['core/main.mjs'], evidence: ['test pass'], risks: [],
  });
  assert.equal(outOfScope.status, 'fail');
  assert.match(outOfScope.error, /exceed ownedPaths/);

  const decisionRequest = await apply(filePath, 'report', {
    ...workInput('work-1'), actorRole: 'executor', actorThreadId: 'executor-docs', reportStatus: 'needs-decision', summary: 'Need an interface choice', changedPaths: [], evidence: [], risks: [], decisionNeeded: 'Choose A or B',
  });
  assert.equal(decisionRequest.state, 'awaiting-decision');
  assert.equal(decisionRequest.hostAction.kind, 'request-main-decision');
  const decision = await apply(filePath, 'decide', baseInput({
    laneId: 'docs-lane', workItemId: 'work-1', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: 'a'.repeat(40), decision: 'Use A because it preserves the public boundary',
  }));
  assert.equal(decision.state, 'active');
  assert.equal(decision.hostAction.interrupt, false);

  const completed = await apply(filePath, 'report', {
    ...workInput('work-1'), actorRole: 'executor', actorThreadId: 'executor-docs', reportStatus: 'completed', summary: 'Implemented A', changedPaths: ['support/work-1/result.md'], evidence: ['focused test passed'], risks: [],
  });
  assert.equal(completed.state, 'completed-pending-review');
  const blockedByReview = await apply(filePath, 'dispatch', baseInput({
    laneId: 'docs-lane', workItemId: 'work-2', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: 'a'.repeat(40),
  }));
  assert.equal(blockedByReview.status, 'fail');
  assert.match(blockedByReview.error, /awaiting-review/);

  const selfAccept = await apply(filePath, 'accept', {
    ...workInput('work-1'), actorRole: 'executor', actorThreadId: 'executor-docs', review: 'looks good', evidence: ['self'],
  });
  assert.equal(selfAccept.status, 'fail');
  const staleAccept = await apply(filePath, 'accept', baseInput({
    laneId: 'docs-lane', workItemId: 'work-1', anchorRevision: 'anchor-stale', planRevision: 'plan-1', baseSha: 'a'.repeat(40), review: 'reviewed', evidence: ['main reran test'],
  }));
  assert.equal(staleAccept.status, 'fail');
  assert.match(staleAccept.error, /stale anchorRevision/);
  const accepted = await apply(filePath, 'accept', baseInput({
    laneId: 'docs-lane', workItemId: 'work-1', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: 'a'.repeat(40), review: 'Diff reviewed and focused gate rerun', evidence: ['main focused test passed'],
  }));
  assert.equal(accepted.state, 'accepted');
  assert.equal(accepted.hostAction.kind, 'send-review-result');

  const next = await apply(filePath, 'dispatch', baseInput({
    laneId: 'docs-lane', workItemId: 'work-2', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: 'a'.repeat(40),
  }));
  assert.equal(next.workItemId, 'work-2');
  assert.equal(next.hostAction.interrupt, false);
  const registry = await readAgentThreadRegistry({ filePath });
  assert.equal(registry.registry.initiatives[0].main.role, 'direction-owner-core-implementer-acceptance-owner');
  assert.deepEqual(registry.registry.initiatives[0].main.coreResponsibilities, ['Own the state machine and integration gate']);
}

async function testDryRunAndLock(root) {
  const dryRunFile = path.join(root, 'dry-run.json');
  const dryRun = await runAgentThreadCommand({
    command: 'init',
    filePath: dryRunFile,
    input: {
      initiativeId: 'dry-run', actorRole: 'main', repo: '/workspace/project', mainThreadId: 'main', mainHost: 'host', mainCoreResponsibilities: ['Own core'], maxExecutors: 1, anchorRevision: 'a1', planRevision: 'p1',
    },
    now: WHEN,
  });
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.stat(dryRunFile), /ENOENT/);

  const lockedFile = path.join(root, 'locked.json');
  await fs.writeFile(`${lockedFile}.lock`, '{}');
  const locked = await apply(lockedFile, 'init', {
    initiativeId: 'locked', actorRole: 'main', repo: '/workspace/project', mainThreadId: 'main', mainHost: 'host', mainCoreResponsibilities: ['Own core'], maxExecutors: 1, anchorRevision: 'a1', planRevision: 'p1',
  });
  assert.equal(locked.status, 'fail');
  assert.match(locked.error, /holds lock/);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-agent-thread-'));
try {
  await testLifecycle(root);
  await testDryRunAndLock(root);
  console.log('agent thread orchestration selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
