#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runAgentBridgeCommand, readAgentBridgeState } from './devrules-lib/agent-bridge-orchestration.mjs';

const BASE_SHA = 'a'.repeat(40);
const START = new Date('2026-08-02T00:00:00.000Z');

function registration(extra = {}) {
  return {
    agentId: 'claude-detail',
    surface: 'claude-code',
    semanticRole: 'bounded-executor',
    repo: '/workspace/product',
    worktree: '/workspace/worktrees/claude-detail',
    baseSha: BASE_SHA,
    threadRef: 'claude-session-1',
    capabilities: { pull: true, push: false, acknowledge: true, report: true, heartbeat: true },
    ...extra,
  };
}

function delivery(extra = {}) {
  return {
    actionId: 'dispatch-1',
    attemptKey: 'initiative-1:ui-detail:work-1:anchor-1:plan-1',
    initiativeId: 'initiative-1',
    laneId: 'ui-detail',
    workItemId: 'work-1',
    targetAgentId: 'claude-detail',
    repo: '/workspace/product',
    worktree: '/workspace/worktrees/claude-detail',
    baseSha: BASE_SHA,
    maxEffect: 'local-repository-write',
    ownedPaths: ['Sources/Detail'],
    forbiddenPaths: ['Sources/Core'],
    payload: { goal: 'Polish the bounded product detail', doneCriteria: ['Focused test passes'] },
    ...extra,
  };
}

async function apply(filePath, command, input, extra = {}) {
  return runAgentBridgeCommand({ command, input, apply: true, filePath, now: extra.now || START, governanceAuthorized: extra.governanceAuthorized === true });
}

async function testLifecycle(root) {
  const filePath = path.join(root, 'private', 'state.json');
  const dryRun = await runAgentBridgeCommand({ command: 'register', input: registration(), filePath, now: START });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(dryRun.wouldIssueAgentHandle, true);
  await assert.rejects(fs.stat(filePath), /ENOENT/);

  const registered = await apply(filePath, 'register', registration());
  assert.equal(registered.status, 'pass');
  assert.ok(registered.issuedAgentHandle);
  assert.equal(Object.hasOwn(registered.bridge.agents[0], 'handleHash'), false);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(path.dirname(filePath))).mode & 0o777, 0o700);
    assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
  }

  const duplicateAgent = await apply(filePath, 'register', registration());
  assert.equal(duplicateAgent.status, 'fail');
  assert.match(duplicateAgent.error, /already exists/);

  const unauthorized = await apply(filePath, 'enqueue', delivery());
  assert.equal(unauthorized.status, 'fail');
  assert.match(unauthorized.error, /governance authority/);

  const queued = await apply(filePath, 'enqueue', delivery(), { governanceAuthorized: true });
  assert.equal(queued.delivery.state, 'pending');
  assert.equal(queued.bridge.deliveries[0].maxEffect, 'task-scoped-local-write');
  assert.equal(Object.hasOwn(queued.bridge.deliveries[0], 'payload'), false);

  const duplicate = await apply(filePath, 'enqueue', delivery(), { governanceAuthorized: true });
  assert.equal(duplicate.status, 'current');
  assert.equal(duplicate.applied, false);
  const conflict = await apply(filePath, 'enqueue', delivery({ payload: { goal: 'Different bytes' } }), { governanceAuthorized: true });
  assert.equal(conflict.status, 'fail');
  assert.match(conflict.error, /conflicts/);

  const wrongHandle = await apply(filePath, 'claim', { agentId: 'claude-detail', agentHandle: 'wrong' });
  assert.equal(wrongHandle.status, 'fail');
  const claimed = await apply(filePath, 'claim', { agentId: 'claude-detail', agentHandle: registered.issuedAgentHandle });
  assert.equal(claimed.delivery.state, 'claimed');
  assert.equal(claimed.delivery.payload.goal, 'Polish the bounded product detail');

  const reportBeforeAck = await apply(filePath, 'report', {
    agentId: 'claude-detail', agentHandle: registered.issuedAgentHandle, actionId: 'dispatch-1', reportId: 'report-1', reportStatus: 'completed', summary: 'done', changedPaths: ['Sources/Detail/View.swift'], actualEffects: ['local-write'], evidence: ['focused test passed'], risks: [],
  });
  assert.equal(reportBeforeAck.status, 'fail');
  assert.match(reportBeforeAck.error, /acknowledge/);

  const acked = await apply(filePath, 'ack', { agentId: 'claude-detail', agentHandle: registered.issuedAgentHandle, actionId: 'dispatch-1' });
  assert.equal(acked.delivery.state, 'acked');
  const duplicateAck = await apply(filePath, 'ack', { agentId: 'claude-detail', agentHandle: registered.issuedAgentHandle, actionId: 'dispatch-1' });
  assert.equal(duplicateAck.status, 'current');

  const outOfScope = await apply(filePath, 'report', {
    agentId: 'claude-detail', agentHandle: registered.issuedAgentHandle, actionId: 'dispatch-1', reportId: 'report-1', reportStatus: 'completed', summary: 'done', changedPaths: ['Sources/Core/Model.swift'], actualEffects: ['local-write'], evidence: ['focused test passed'], risks: [],
  });
  assert.equal(outOfScope.status, 'fail');
  assert.match(outOfScope.error, /exceed ownedPaths/);

  const reported = await apply(filePath, 'report', {
    agentId: 'claude-detail', agentHandle: registered.issuedAgentHandle, actionId: 'dispatch-1', reportId: 'report-1', reportStatus: 'completed', summary: 'Polished the detail', changedPaths: ['Sources/Detail/View.swift'], actualEffects: ['local-read', 'local-write'], evidence: ['focused test passed'], risks: [],
  });
  assert.equal(reported.delivery.state, 'reported');
  const duplicateReport = await apply(filePath, 'report', {
    agentId: 'claude-detail', agentHandle: registered.issuedAgentHandle, actionId: 'dispatch-1', reportId: 'report-1', reportStatus: 'completed', summary: 'Polished the detail', changedPaths: ['Sources/Detail/View.swift'], actualEffects: ['local-read', 'local-write'], evidence: ['focused test passed'], risks: [],
  });
  assert.equal(duplicateReport.status, 'current');

  const selfReview = await apply(filePath, 'review', { actionId: 'dispatch-1', outcome: 'accepted', summary: 'looks good', evidence: ['test'] });
  assert.equal(selfReview.status, 'fail');
  const reviewed = await apply(filePath, 'review', { actionId: 'dispatch-1', outcome: 'accepted', summary: 'Main task reviewed the diff', evidence: ['main reran focused test'] }, { governanceAuthorized: true });
  assert.equal(reviewed.delivery.state, 'accepted');

  const heartbeat = await apply(filePath, 'heartbeat', { agentId: 'claude-detail', agentHandle: registered.issuedAgentHandle }, { now: new Date('2026-08-03T00:00:01.000Z') });
  assert.equal(heartbeat.status, 'pass');
  const restarted = await readAgentBridgeState({ filePath });
  assert.equal(restarted.available, true);
  assert.equal(restarted.state.deliveries[0].state, 'accepted');
}

async function testRecovery(root) {
  const filePath = path.join(root, 'recovery', 'state.json');
  const registered = await apply(filePath, 'register', registration({ agentId: 'cursor-detail', surface: 'cursor', threadRef: 'cursor-window-1' }));
  await apply(filePath, 'enqueue', delivery({ actionId: 'dispatch-recovery', targetAgentId: 'cursor-detail' }), { governanceAuthorized: true });
  const claim = await apply(filePath, 'claim', { agentId: 'cursor-detail', agentHandle: registered.issuedAgentHandle });
  assert.equal(claim.delivery.deliveryAttempts, 1);
  const reclaimed = await apply(filePath, 'claim', { agentId: 'cursor-detail', agentHandle: registered.issuedAgentHandle }, { now: new Date('2026-08-02T00:05:01.000Z') });
  assert.equal(reclaimed.delivery.actionId, 'dispatch-recovery');
  assert.equal(reclaimed.delivery.deliveryAttempts, 2);
  assert.deepEqual(reclaimed.recovered, ['dispatch-recovery']);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-agent-bridge-'));
try {
  await testLifecycle(root);
  await testRecovery(root);
  console.log('agent bridge selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
