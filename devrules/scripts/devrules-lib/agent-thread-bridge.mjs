import crypto from 'node:crypto';

import {
  defaultAgentBridgeStateFile,
  readAgentBridgeState,
  runAgentBridgeCommand,
} from './agent-bridge-orchestration.mjs';
import {
  defaultAgentThreadStateFile,
  readAgentThreadRegistry,
  runAgentThreadCommand,
} from './agent-thread-orchestration.mjs';

function failure(operation, error) {
  return { operation, status: 'fail', applied: false, error: error.message || String(error) };
}

function threadContext(registry, input) {
  const initiative = registry.initiatives.find((candidate) => candidate.id === input.initiativeId);
  if (!initiative) throw new Error(`initiative not found: ${input.initiativeId}`);
  const lane = initiative.lanes.find((candidate) => candidate.id === input.laneId);
  if (!lane) throw new Error(`lane not found: ${input.laneId}`);
  const workItem = initiative.workItems.find((candidate) => candidate.id === input.workItemId);
  if (!workItem || workItem.laneId !== lane.id) throw new Error(`work item not found in lane: ${input.workItemId}`);
  return { initiative, lane, workItem };
}

async function loadThread(filePath) {
  const current = await readAgentThreadRegistry({ filePath });
  if (!current.available) throw new Error(current.error);
  return current.registry;
}

async function loadBridge(filePath) {
  const current = await readAgentBridgeState({ filePath });
  if (!current.available) throw new Error(current.error);
  return current.state;
}

function sourceReceipt(workItem, actionId, reportId) {
  return workItem.receipts.find((receipt) => receipt.sourceActionId === actionId && receipt.sourceReportId === reportId);
}

function continuationId(actionId, receipt) {
  const digest = crypto.createHash('sha256')
    .update(`${actionId}\u0000${receipt.at}\u0000${receipt.decision}`)
    .digest('hex')
    .slice(0, 32);
  return `decision-${digest}`;
}

export async function syncAgentThreadDispatch({
  initiativeId,
  laneId,
  workItemId,
  apply = false,
  threadStateFile = defaultAgentThreadStateFile(),
  bridgeStateFile = defaultAgentBridgeStateFile(),
  now = new Date(),
} = {}) {
  const operation = 'sync-dispatch';
  try {
    const { initiative, lane, workItem } = threadContext(
      await loadThread(threadStateFile),
      { initiativeId, laneId, workItemId },
    );
    if (lane.state !== 'active' || lane.activeWorkItemId !== workItem.id || workItem.state !== 'active') {
      throw new Error('only the active lane work item can sync to the bridge');
    }
    if (!lane.bridgeAgentId || !lane.worktree) throw new Error('lane has no agent bridge binding');
    if (!workItem.dispatchActionId || !workItem.dispatchAttemptKey) throw new Error('work item has no durable dispatch identity');
    const result = await runAgentBridgeCommand({
      command: 'enqueue',
      apply,
      filePath: bridgeStateFile,
      governanceAuthorized: true,
      now,
      input: {
        actionId: workItem.dispatchActionId,
        attemptKey: workItem.dispatchAttemptKey,
        initiativeId: initiative.id,
        laneId: lane.id,
        workItemId: workItem.id,
        targetAgentId: lane.bridgeAgentId,
        repo: initiative.repo,
        worktree: lane.worktree,
        baseSha: workItem.baseSha,
        maxEffect: workItem.maxEffect,
        ownedPaths: workItem.ownedPaths,
        forbiddenPaths: workItem.forbiddenPaths,
        payload: {
          schemaVersion: 1,
          recordType: 'devrules-agent-thread-work-item',
          goal: workItem.goal,
          inScope: workItem.inScope,
          nonGoals: workItem.nonGoals,
          dependencies: workItem.dependencies,
          doneCriteria: workItem.doneCriteria,
          verification: workItem.verification,
          stopConditions: workItem.stopConditions,
          anchorRevision: workItem.anchorRevision,
          planRevision: workItem.planRevision,
        },
      },
    });
    return { operation, ...result };
  } catch (error) {
    return failure(operation, error);
  }
}

export async function syncAgentBridgeReport({
  initiativeId,
  laneId,
  workItemId,
  apply = false,
  threadStateFile = defaultAgentThreadStateFile(),
  bridgeStateFile = defaultAgentBridgeStateFile(),
  now = new Date(),
} = {}) {
  const operation = 'sync-report';
  try {
    const threadRegistry = await loadThread(threadStateFile);
    const { lane, workItem } = threadContext(threadRegistry, { initiativeId, laneId, workItemId });
    const bridgeState = await loadBridge(bridgeStateFile);
    const delivery = bridgeState.deliveries.find((candidate) => candidate.actionId === workItem.dispatchActionId);
    if (!delivery || delivery.state !== 'reported') throw new Error('bridge has no reported delivery for the work item');
    const report = delivery.reports.at(-1);
    if (!report) throw new Error('bridge delivery report is missing');
    if (sourceReceipt(workItem, delivery.actionId, report.id)) {
      return { operation, status: 'current', applied: false, actionId: delivery.actionId, reportId: report.id, reason: 'bridge report already synchronized' };
    }
    const result = await runAgentThreadCommand({
      command: 'report',
      apply,
      filePath: threadStateFile,
      now,
      input: {
        initiativeId,
        laneId,
        workItemId,
        actorRole: 'executor',
        actorThreadId: lane.threadId,
        anchorRevision: workItem.anchorRevision,
        planRevision: workItem.planRevision,
        baseSha: workItem.baseSha,
        reportStatus: report.status,
        summary: report.summary,
        changedPaths: report.changedPaths,
        evidence: report.evidence,
        risks: report.risks,
        decisionNeeded: report.decisionNeeded,
        sourceActionId: delivery.actionId,
        sourceReportId: report.id,
      },
    });
    return { operation, ...result, actionId: delivery.actionId, reportId: report.id };
  } catch (error) {
    return failure(operation, error);
  }
}

export async function syncAgentThreadDecision({
  initiativeId,
  laneId,
  workItemId,
  apply = false,
  threadStateFile = defaultAgentThreadStateFile(),
  bridgeStateFile = defaultAgentBridgeStateFile(),
  now = new Date(),
} = {}) {
  const operation = 'sync-decision';
  try {
    const { workItem } = threadContext(await loadThread(threadStateFile), { initiativeId, laneId, workItemId });
    if (workItem.state !== 'active') throw new Error('work item is not active after a main-thread decision');
    const receipt = [...workItem.receipts].reverse().find((candidate) => candidate.status === 'decision');
    if (!receipt) throw new Error('work item has no main-thread decision receipt');
    const result = await runAgentBridgeCommand({
      command: 'resume',
      apply,
      filePath: bridgeStateFile,
      governanceAuthorized: true,
      now,
      input: {
        actionId: workItem.dispatchActionId,
        continuationId: continuationId(workItem.dispatchActionId, receipt),
        decision: receipt.decision,
      },
    });
    return { operation, ...result };
  } catch (error) {
    return failure(operation, error);
  }
}

export async function syncAgentThreadReview({
  initiativeId,
  laneId,
  workItemId,
  apply = false,
  threadStateFile = defaultAgentThreadStateFile(),
  bridgeStateFile = defaultAgentBridgeStateFile(),
  now = new Date(),
} = {}) {
  const operation = 'sync-review';
  try {
    const { workItem } = threadContext(await loadThread(threadStateFile), { initiativeId, laneId, workItemId });
    if (!['accepted', 'rejected'].includes(workItem.state)) throw new Error('work item has no final main-thread review');
    const receipt = [...workItem.receipts].reverse().find((candidate) => candidate.status === workItem.state);
    if (!receipt) throw new Error('work item final review receipt is missing');
    const result = await runAgentBridgeCommand({
      command: 'review',
      apply,
      filePath: bridgeStateFile,
      governanceAuthorized: true,
      now,
      input: {
        actionId: workItem.dispatchActionId,
        outcome: workItem.state,
        summary: receipt.review,
        evidence: receipt.evidence?.length > 0 ? receipt.evidence : ['main task recorded rejection'],
      },
    });
    return { operation, ...result };
  } catch (error) {
    return failure(operation, error);
  }
}
