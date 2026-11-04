#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runAgentBridgeCommand } from './devrules-lib/agent-bridge-orchestration.mjs';
import {
  syncAgentBridgeReport,
  syncAgentThreadDecision,
  syncAgentThreadDispatch,
  syncAgentThreadReview,
} from './devrules-lib/agent-thread-bridge.mjs';
import { readAgentThreadRegistry, runAgentThreadCommand } from './devrules-lib/agent-thread-orchestration.mjs';

const WHEN = new Date('2026-08-02T00:00:00.000Z');
const BASE_SHA = 'b'.repeat(40);

async function thread(filePath, command, input, now = WHEN) {
  return runAgentThreadCommand({ command, input, filePath, now, apply: true });
}

async function bridge(filePath, command, input, extra = {}) {
  return runAgentBridgeCommand({ command, input, filePath, now: extra.now || WHEN, apply: true, governanceAuthorized: extra.governanceAuthorized === true });
}

function main(extra = {}) {
  return { initiativeId: 'initiative-1', actorRole: 'main', actorThreadId: 'main-task', ...extra };
}

function work(extra = {}) {
  return main({
    laneId: 'ui-detail',
    workItemId: 'work-1',
    goal: 'Polish one bounded UI detail',
    inScope: ['Update the detail component'],
    nonGoals: ['Do not change core architecture'],
    ownedPaths: ['Sources/Detail'],
    forbiddenPaths: ['Sources/Core'],
    dependencies: [],
    doneCriteria: ['Focused behavior is observable'],
    verification: ['node focused-test.mjs'],
    anchorRevision: 'anchor-1',
    planRevision: 'plan-1',
    baseSha: BASE_SHA,
    maxEffect: 'local-repository-write',
    stopConditions: ['Stop on stale base or scope expansion'],
    ...extra,
  });
}

async function setup(threadStateFile, bridgeStateFile) {
  await thread(threadStateFile, 'init', {
    initiativeId: 'initiative-1', actorRole: 'main', repo: '/workspace/product', mainThreadId: 'main-task', mainHost: 'codex', mainCoreResponsibilities: ['Own core implementation and final acceptance'], maxExecutors: 1, anchorRevision: 'anchor-1', planRevision: 'plan-1',
  });
  await thread(threadStateFile, 'register', main({
    laneId: 'ui-detail', theme: 'bounded product details', host: 'agent-bridge', threadId: 'claude-detail-thread', modelRole: 'bounded-executor', bridgeAgentId: 'claude-detail', worktree: '/workspace/worktrees/claude-detail', hostCapabilities: { create: false, resume: false, send: false, wait: false, inspect: false, interrupt: false }, modelBinding: { provider: 'anthropic', model: 'observed-claude', effort: 'host-default', observedAt: WHEN.toISOString(), fallbackPolicy: 'explicit-only' },
  }));
  const registered = await bridge(bridgeStateFile, 'register', {
    agentId: 'claude-detail', surface: 'claude-code', semanticRole: 'bounded-executor', repo: '/workspace/product', worktree: '/workspace/worktrees/claude-detail', baseSha: BASE_SHA, threadRef: 'claude-detail-thread', capabilities: { pull: true, push: false, acknowledge: true, report: true, heartbeat: true },
  });
  await thread(threadStateFile, 'enqueue', work());
  const dispatched = await thread(threadStateFile, 'dispatch', main({ laneId: 'ui-detail', workItemId: 'work-1', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: BASE_SHA }));
  assert.equal(dispatched.hostAction.kind, 'sync-agent-bridge-delivery');
  return registered.issuedAgentHandle;
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-thread-bridge-'));
try {
  const threadStateFile = path.join(root, 'threads.json');
  const bridgeStateFile = path.join(root, 'bridge', 'state.json');
  const agentHandle = await setup(threadStateFile, bridgeStateFile);
  const syncInput = { initiativeId: 'initiative-1', laneId: 'ui-detail', workItemId: 'work-1', threadStateFile, bridgeStateFile };

  const dispatched = await syncAgentThreadDispatch({ ...syncInput, apply: true, now: WHEN });
  assert.equal(dispatched.status, 'pass');
  const duplicateDispatch = await syncAgentThreadDispatch({ ...syncInput, apply: true, now: WHEN });
  assert.equal(duplicateDispatch.status, 'current');

  const claimed = await bridge(bridgeStateFile, 'claim', { agentId: 'claude-detail', agentHandle });
  assert.equal(claimed.delivery.payload.recordType, 'devrules-agent-thread-work-item');
  await bridge(bridgeStateFile, 'ack', { agentId: 'claude-detail', agentHandle, actionId: claimed.actionId });
  await bridge(bridgeStateFile, 'report', {
    agentId: 'claude-detail', agentHandle, actionId: claimed.actionId, reportId: 'question-1', reportStatus: 'needs-decision', summary: 'Need a bounded UI choice', changedPaths: [], actualEffects: ['local-read'], evidence: [], risks: [], decisionNeeded: 'Use compact or spacious layout?',
  });

  const question = await syncAgentBridgeReport({ ...syncInput, apply: true, now: WHEN });
  assert.equal(question.state, 'awaiting-decision');
  const duplicateQuestion = await syncAgentBridgeReport({ ...syncInput, apply: true, now: WHEN });
  assert.equal(duplicateQuestion.status, 'current');

  await thread(threadStateFile, 'decide', main({ laneId: 'ui-detail', workItemId: 'work-1', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: BASE_SHA, decision: 'Use compact layout and preserve the existing hierarchy' }));
  const resumed = await syncAgentThreadDecision({ ...syncInput, apply: true, now: new Date('2026-08-02T00:01:00.000Z') });
  assert.equal(resumed.delivery.state, 'pending');
  const decisionClaim = await bridge(bridgeStateFile, 'claim', { agentId: 'claude-detail', agentHandle }, { now: new Date('2026-08-02T00:01:01.000Z') });
  assert.match(decisionClaim.delivery.continuations[0].decision, /compact layout/);
  await bridge(bridgeStateFile, 'ack', { agentId: 'claude-detail', agentHandle, actionId: decisionClaim.actionId }, { now: new Date('2026-08-02T00:01:02.000Z') });
  await bridge(bridgeStateFile, 'report', {
    agentId: 'claude-detail', agentHandle, actionId: decisionClaim.actionId, reportId: 'completion-1', reportStatus: 'completed', summary: 'Applied compact layout', changedPaths: ['Sources/Detail/View.swift'], actualEffects: ['local-read', 'local-write'], evidence: ['focused test passed'], risks: [],
  }, { now: new Date('2026-08-02T00:02:00.000Z') });

  const completion = await syncAgentBridgeReport({ ...syncInput, apply: true, now: new Date('2026-08-02T00:02:01.000Z') });
  assert.equal(completion.state, 'completed-pending-review');
  const current = await readAgentThreadRegistry({ filePath: threadStateFile });
  const receipts = current.registry.initiatives[0].workItems[0].receipts;
  assert.deepEqual(receipts.filter(({ sourceActionId }) => sourceActionId).map(({ sourceReportId }) => sourceReportId), ['question-1', 'completion-1']);

  await thread(threadStateFile, 'accept', main({ laneId: 'ui-detail', workItemId: 'work-1', anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: BASE_SHA, review: 'Main task reviewed the diff and reran the focused gate', evidence: ['main focused test passed'] }), new Date('2026-08-02T00:03:00.000Z'));
  const reviewed = await syncAgentThreadReview({ ...syncInput, apply: true, now: new Date('2026-08-02T00:03:01.000Z') });
  assert.equal(reviewed.delivery.state, 'accepted');
  const duplicateReview = await syncAgentThreadReview({ ...syncInput, apply: true, now: new Date('2026-08-02T00:03:01.000Z') });
  assert.equal(duplicateReview.status, 'current');
  console.log('agent thread bridge selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
