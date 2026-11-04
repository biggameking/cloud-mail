#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildAgentThreadEvidenceAudit,
  validatePreviousAgentThreadEvidenceAudit,
} from './devrules-lib/agent-thread-evidence-audit.mjs';
import {
  bridgeFingerprint,
  deliveryIdentity,
} from './devrules-lib/agent-bridge-contract.mjs';
import {
  parseAgentThreadEvidenceAuditArguments,
  runAgentThreadEvidenceAudit,
} from './agent-thread-evidence-audit.mjs';

const AT = '2026-08-25T08:00:00.000Z';
const BASE_SHA = 'a'.repeat(40);

function lane(id, activeWorkItemId = '') {
  return {
    id,
    theme: `${id} theme`,
    host: 'fixture-host',
    threadId: `${id}-thread`,
    modelRole: 'bounded-executor',
    hostCapabilities: { create: true, resume: true, send: true, wait: true, inspect: true, interrupt: false },
    modelBinding: {
      provider: 'fixture-provider',
      model: 'fixture-model',
      effort: 'fixture-effort',
      observedAt: AT,
      fallbackPolicy: 'explicit-only',
    },
    state: activeWorkItemId ? 'awaiting-review' : 'idle',
    activeWorkItemId,
  };
}

function workItem(id, laneId, sequence, additions = {}) {
  return {
    id,
    laneId,
    sequence,
    state: 'queued',
    goal: `Deliver ${id}`,
    inScope: ['bounded outcome'],
    nonGoals: [],
    ownedPaths: [`support/${id}`],
    forbiddenPaths: ['core'],
    dependencies: [],
    doneCriteria: ['observable result'],
    verification: ['node focused-test.mjs'],
    anchorRevision: 'anchor-old',
    planRevision: 'plan-old',
    baseSha: BASE_SHA,
    maxEffect: 'local-repository-write',
    stopConditions: ['stop on scope expansion'],
    queuedAt: '2026-08-24T08:00:00.000Z',
    dispatchedAt: '',
    finishedAt: '',
    receipts: [],
    dispatchActionId: '',
    dispatchAttemptKey: '',
    ...additions,
  };
}

function initiative(id, items, laneId = 'docs') {
  return {
    id,
    repo: '/private/workspace/project',
    main: {
      threadId: `${id}-main-thread`,
      host: 'fixture-main-host',
      role: 'direction-owner-core-implementer-acceptance-owner',
      coreResponsibilities: ['own acceptance'],
    },
    maxExecutors: 1,
    anchorRevision: 'anchor-current',
    planRevision: 'plan-current',
    nextSequence: items.length + 1,
    lanes: [lane(laneId)],
    workItems: items,
    history: [],
  };
}

function bridgeDelivery(actionId, initiativeId, workItemId, reportId, sequence) {
  const delivery = {
    actionId,
    attemptKey: `${initiativeId}:${workItemId}:attempt`,
    sequence,
    initiativeId,
    laneId: 'docs',
    workItemId,
    targetAgentId: 'fixture-agent',
    repo: '/private/workspace/project',
    worktree: '/private/workspace/project',
    baseSha: BASE_SHA,
    maxEffect: 'task-scoped-local-write',
    ownedPaths: [`support/${workItemId}`],
    forbiddenPaths: ['core'],
    payload: { schemaVersion: 1 },
    fingerprint: '',
    state: 'reported',
    deliveryAttempts: 1,
    createdAt: '2026-08-24T08:00:00.000Z',
    claimedAt: '2026-08-24T08:01:00.000Z',
    claimExpiresAt: '',
    ackedAt: '2026-08-24T08:02:00.000Z',
    reportedAt: '2026-08-24T08:03:00.000Z',
    reviewedAt: '',
    report: { id: reportId, status: 'completed' },
    reports: [{ id: reportId, status: 'completed' }],
    continuations: [],
    review: null,
  };
  delivery.fingerprint = bridgeFingerprint(deliveryIdentity(delivery));
  return delivery;
}

function fixtureRegistries() {
  const first = initiative('initiative-a', [
    workItem('work-a1', 'docs', 1),
    workItem('work-a2', 'docs', 2),
  ]);
  const second = initiative('initiative-b', [
    workItem('work-b1', 'docs', 1),
    workItem('work-b2', 'docs', 2, {
      anchorRevision: 'anchor-current',
      planRevision: 'plan-current',
      receipts: [{
        status: 'completed',
        at: '2026-08-24T08:04:00.000Z',
        summary: 'synced',
        changedPaths: [],
        evidence: ['fixture'],
        risks: [],
        decisionNeeded: '',
        sourceActionId: 'action-b2',
        sourceReportId: 'report-b2',
      }],
    }),
  ]);
  const threadRegistry = {
    schemaVersion: 1,
    updatedAt: '2026-08-24T08:05:00.000Z',
    initiatives: [first, second],
  };
  const bridgeState = {
    schemaVersion: 1,
    updatedAt: '2026-08-24T08:05:00.000Z',
    nextSequence: 5,
    agents: [],
    deliveries: [
      bridgeDelivery('action-a1', 'initiative-a', 'work-a1', 'report-a1', 1),
      bridgeDelivery('action-a2', 'initiative-a', 'work-a2', 'report-a2', 2),
      bridgeDelivery('action-b1', 'initiative-b', 'work-b1', 'report-b1', 3),
      bridgeDelivery('action-b2', 'initiative-b', 'work-b2', 'report-b2', 4),
    ],
    history: [],
  };
  return { threadRegistry, bridgeState };
}

function buildOnce(previousSource = { provided: false, available: true, issue: '', audit: null }) {
  const { threadRegistry, bridgeState } = fixtureRegistries();
  return buildAgentThreadEvidenceAudit({
    threadRegistry,
    bridgeState,
    observedAt: AT,
    detailLimit: 20,
    threadSource: { available: true, exists: true, privatePermissions: true, mode: '0600', issue: '' },
    bridgeSource: { available: true, exists: true, privatePermissions: true, mode: '0600', issue: '' },
    previousSource,
  });
}

async function testPureAudit() {
  const first = buildOnce();
  assert.equal(first.status, 'report');
  assert.equal(first.writeIntent, false);
  assert.equal(first.registryWrites, 0);
  assert.equal(first.queue.invalidatedCount, 3);
  assert.equal(first.queue.invalidatedInitiatives, 2);
  assert.equal(first.queue.blockedQueueHeadCount, 2);
  assert.equal(first.bridgeSync.reports, 4);
  assert.equal(first.bridgeSync.synchronizedReports, 1);
  assert.equal(first.bridgeSync.pendingReports, 3);
  assert.equal(first.candidateDecisions.queuedCancel.decision, 'DEFER');
  assert.equal(first.candidateDecisions.batchFanIn.decision, 'DEFER');
  validatePreviousAgentThreadEvidenceAudit(first);

  const second = buildOnce({ provided: true, available: true, issue: '', audit: first });
  assert.equal(second.comparison.recurringQueueInvalidations, 3);
  assert.equal(second.comparison.recurringBlockedQueueHeads, 2);
  assert.equal(second.comparison.recurringPendingBridgeReports, 3);
  assert.equal(second.candidateDecisions.queuedCancel.decision, 'PILOT');
  assert.equal(second.candidateDecisions.batchFanIn.decision, 'DEFER', 'fewer than ten reports must remain below the fan-in pilot gate');

  const large = fixtureRegistries();
  const target = large.threadRegistry.initiatives[1].workItems[1];
  for (let index = 0; index < 6; index += 1) {
    const actionId = `action-extra-${index}`;
    const reportId = `report-extra-${index}`;
    large.bridgeState.deliveries.push(bridgeDelivery(
      actionId,
      'initiative-b',
      'work-b2',
      reportId,
      5 + index,
    ));
    target.receipts.push({
      status: 'completed',
      at: '2026-08-24T08:04:00.000Z',
      summary: 'synced extra',
      changedPaths: [],
      evidence: ['fixture'],
      risks: [],
      decisionNeeded: '',
      sourceActionId: actionId,
      sourceReportId: reportId,
    });
  }
  large.bridgeState.nextSequence = 11;
  const largeFirst = buildAgentThreadEvidenceAudit({
    ...large,
    observedAt: AT,
    detailLimit: 20,
    threadSource: { available: true, exists: true, privatePermissions: true, mode: '0600', issue: '' },
    bridgeSource: { available: true, exists: true, privatePermissions: true, mode: '0600', issue: '' },
    previousSource: { provided: false, available: true, issue: '', audit: null },
  });
  const largeSecond = buildAgentThreadEvidenceAudit({
    ...large,
    observedAt: AT,
    detailLimit: 20,
    threadSource: { available: true, exists: true, privatePermissions: true, mode: '0600', issue: '' },
    bridgeSource: { available: true, exists: true, privatePermissions: true, mode: '0600', issue: '' },
    previousSource: { provided: true, available: true, issue: '', audit: largeFirst },
  });
  assert.equal(largeSecond.sample.bridgeReports, 10);
  assert.equal(largeSecond.candidateDecisions.batchFanIn.decision, 'PILOT');

  const serialized = JSON.stringify(second);
  for (const forbidden of ['/private/workspace/project', 'fixture-model', 'main-thread']) {
    assert.equal(serialized.includes(forbidden), false, `audit output leaked ${forbidden}`);
  }
}

async function testReadOnlyFiles(root) {
  const { threadRegistry, bridgeState } = fixtureRegistries();
  const threadStateFile = path.join(root, 'thread.json');
  const bridgeStateFile = path.join(root, 'bridge.json');
  await fs.writeFile(threadStateFile, `${JSON.stringify(threadRegistry, null, 2)}\n`, { mode: 0o600 });
  await fs.writeFile(bridgeStateFile, `${JSON.stringify(bridgeState, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== 'win32') {
    await fs.chmod(threadStateFile, 0o600);
    await fs.chmod(bridgeStateFile, 0o600);
  }
  const beforeThread = await fs.readFile(threadStateFile, 'utf8');
  const beforeBridge = await fs.readFile(bridgeStateFile, 'utf8');
  const result = await runAgentThreadEvidenceAudit({
    threadStateFile,
    bridgeStateFile,
    observedAt: AT,
    maximumDetails: 1,
  });
  assert.equal(result.status, 'report');
  assert.equal(result.queue.invalidatedItems.length, 1);
  assert.equal(result.queue.omittedDetails.invalidatedItems, 2);
  const previousAuditFile = path.join(root, 'previous-audit.json');
  await fs.writeFile(previousAuditFile, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== 'win32') await fs.chmod(previousAuditFile, 0o600);
  const repeated = await runAgentThreadEvidenceAudit({
    threadStateFile,
    bridgeStateFile,
    previousAuditFile,
    observedAt: AT,
  });
  assert.equal(repeated.comparison.recurringQueueInvalidations, 3);
  assert.equal(repeated.candidateDecisions.queuedCancel.decision, 'PILOT');
  assert.equal(await fs.readFile(threadStateFile, 'utf8'), beforeThread);
  assert.equal(await fs.readFile(bridgeStateFile, 'utf8'), beforeBridge);
}

async function testEmptyAndUnsafe(root) {
  const missing = await runAgentThreadEvidenceAudit({
    threadStateFile: path.join(root, 'missing-thread.json'),
    bridgeStateFile: path.join(root, 'missing-bridge.json'),
    observedAt: AT,
  });
  assert.equal(missing.status, 'report');
  assert.equal(missing.sample.workItems, 0);
  assert.equal(missing.candidateDecisions.queuedCancel.decision, 'NO_CHANGE');

  if (process.platform !== 'win32') {
    const unsafeThread = path.join(root, 'unsafe-thread.json');
    await fs.writeFile(unsafeThread, `${JSON.stringify({ schemaVersion: 1, updatedAt: '', initiatives: [] })}\n`, { mode: 0o644 });
    await fs.chmod(unsafeThread, 0o644);
    const unsafe = await runAgentThreadEvidenceAudit({
      threadStateFile: unsafeThread,
      bridgeStateFile: path.join(root, 'missing-bridge-2.json'),
      observedAt: AT,
    });
    assert.equal(unsafe.status, 'insufficient-evidence');
    assert.equal(unsafe.sources.thread.issue, 'unsafe_permissions');
    assert.equal(unsafe.candidateDecisions.queuedCancel.decision, 'INSUFFICIENT_EVIDENCE');
  }
}

function testArguments() {
  assert.deepEqual(parseAgentThreadEvidenceAuditArguments(['--json', '--detail-limit', '5']), { json: true, 'detail-limit': '5' });
  assert.throws(() => parseAgentThreadEvidenceAuditArguments(['--apply']), /Unsupported option/);
  assert.throws(() => parseAgentThreadEvidenceAuditArguments(['unexpected']), /Unexpected positional/);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-agent-thread-audit-'));
try {
  testArguments();
  await testPureAudit();
  await testReadOnlyFiles(root);
  await testEmptyAndUnsafe(root);
  console.log('agent thread evidence audit selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
