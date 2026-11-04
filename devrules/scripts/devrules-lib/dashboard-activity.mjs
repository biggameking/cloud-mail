import { priorityForExecutionEntry } from './project-priority-registry.mjs';
import { DASHBOARD_TUNING, attemptKeyPrefix, timestampMs, waitingSeconds, expiresInSeconds, heartbeatFresh } from './dashboard-contract.mjs';

const THREAD_REVIEW_STATES = new Set(['completed-pending-review', 'blocked-pending-review']);
const THREAD_DECISION_STATES = new Set(['awaiting-decision']);

function entryIdentityKey(entry) {
  return `${entry.lane}|${entry.projectId}|${entry.taskId}|${entry.attemptKey}`;
}

function entryPrioritySummary(entry, priorities, now) {
  if (entry.priority) {
    return {
      score: entry.priority.score,
      band: entry.priority.band,
      lifecycle: entry.priority.lifecycle,
      source: entry.priority.source,
    };
  }
  if (priorities?.available) {
    const resolved = priorityForExecutionEntry(entry, priorities.registry, {
      projectRoot: entry.projectRoot || '',
      now,
    });
    return { score: resolved.score, band: resolved.band, lifecycle: resolved.lifecycle, source: resolved.source };
  }
  return { score: null, band: 'unknown', lifecycle: 'development', source: 'unknown' };
}

export function executionLanesSection(lanesResult, priorities, thresholds, now) {
  const degraded = {
    available: false,
    error: lanesResult.error,
    capacities: {},
    lanes: [],
    recentTerminal: [],
  };
  if (!lanesResult.available) return degraded;
  const registry = lanesResult.registry;
  const laneHeartbeatTtlMinutes = thresholds.values.executionLaneWatchdogIntervalMinutes
    * DASHBOARD_TUNING.laneHeartbeatStaleMultiplier;
  const laneNames = [...new Set([
    ...Object.keys(registry.capacities || {}),
    ...registry.entries.map((entry) => entry.lane),
  ])].sort();
  const lanes = laneNames.map((lane) => {
    const entries = registry.entries
      .filter((entry) => entry.lane === lane)
      .sort((left, right) => left.sequence - right.sequence);
    const queued = entries.filter((entry) => entry.state === 'queued');
    const positions = new Map(queued.map((entry, index) => [entryIdentityKey(entry), index + 1]));
    return {
      lane,
      active: entries
        .filter((entry) => entry.state === 'active')
        .map((entry) => ({
          projectId: entry.projectId,
          projectRoot: entry.projectRoot || '',
          taskId: entry.taskId,
          attemptKeyPrefix: attemptKeyPrefix(entry.attemptKey),
          requestedAt: entry.requestedAt || '',
          since: entry.activatedAt || '',
          lastHeartbeatAt: entry.lastHeartbeatAt || '',
          heartbeatFresh: heartbeatFresh(entry.lastHeartbeatAt, laneHeartbeatTtlMinutes, now),
          heartbeatAgeSeconds: waitingSeconds(now, entry.lastHeartbeatAt),
          resourceWeight: entry.resourceWeight || 1,
          workloadKind: entry.workloadKind || 'legacy-heavy',
          processIdentity: entry.processIdentity || null,
          priority: entryPrioritySummary(entry, priorities, now),
          yieldRequested: Boolean(entry.yieldRequest),
        })),
      ready: entries
        .filter((entry) => entry.state === 'ready')
        .map((entry) => ({
          projectId: entry.projectId,
          projectRoot: entry.projectRoot || '',
          taskId: entry.taskId,
          attemptKeyPrefix: attemptKeyPrefix(entry.attemptKey),
          requestedAt: entry.requestedAt || '',
          readyAt: entry.readyAt || '',
          reservationId: entry.reservationId || '',
          reservationExpiresAt: entry.reservationExpiresAt || '',
          expiresInSeconds: expiresInSeconds(now, entry.reservationExpiresAt),
          wakeState: entry.wakeState || '',
          resourceWeight: entry.resourceWeight || 1,
          workloadKind: entry.workloadKind || 'legacy-heavy',
        })),
      queued: queued.map((entry) => ({
        position: positions.get(entryIdentityKey(entry)) || 0,
        projectId: entry.projectId,
        projectRoot: entry.projectRoot || '',
        taskId: entry.taskId,
        attemptKeyPrefix: attemptKeyPrefix(entry.attemptKey),
        requestedAt: entry.requestedAt || '',
        waitingSeconds: waitingSeconds(now, entry.requestedAt),
        resourceWeight: entry.resourceWeight || 1,
        workloadKind: entry.workloadKind || 'legacy-heavy',
        priority: entryPrioritySummary(entry, priorities, now),
        lastWakeFailure: entry.lastWakeFailure
          ? { failedAt: entry.lastWakeFailure.failedAt, reason: entry.lastWakeFailure.reason }
          : null,
      })),
      parked: entries
        .filter((entry) => entry.state === 'parked')
        .map((entry) => ({
          projectId: entry.projectId,
          projectRoot: entry.projectRoot || '',
          taskId: entry.taskId,
          attemptKeyPrefix: attemptKeyPrefix(entry.attemptKey),
          requestedAt: entry.requestedAt || '',
          resourceWeight: entry.resourceWeight || 1,
          workloadKind: entry.workloadKind || 'legacy-heavy',
          parkedReason: entry.parkedReason || '',
          lastWakeFailure: entry.lastWakeFailure
            ? { failedAt: entry.lastWakeFailure.failedAt, reason: entry.lastWakeFailure.reason }
            : null,
        })),
    };
  });
  const recentTerminal = [...registry.terminalAttempts]
    .sort((left, right) => Date.parse(right.finishedAt) - Date.parse(left.finishedAt))
    .slice(0, DASHBOARD_TUNING.recentTerminalLimit)
    .map((attempt) => ({
      lane: attempt.lane,
      projectId: attempt.projectId,
      taskId: attempt.taskId,
      attemptKeyPrefix: attemptKeyPrefix(attempt.attemptKey),
      outcome: attempt.outcome,
      finishedAt: attempt.finishedAt,
    }));
  return {
    available: true,
    error: '',
    capacities: registry.capacities || {},
    lanes,
    recentTerminal,
  };
}

function threadPendingSets(initiative) {
  const items = initiative.workItems || [];
  const review = new Set();
  const decisions = new Set();
  for (const item of items) {
    if (THREAD_REVIEW_STATES.has(item.state)) review.add(`workitem:${item.id}`);
    if (THREAD_DECISION_STATES.has(item.state)) decisions.add(`workitem:${item.id}`);
  }
  for (const lane of initiative.lanes || []) {
    const active = items.find((item) => item.id === lane.activeWorkItemId);
    if (lane.state === 'awaiting-review' && !(active && THREAD_REVIEW_STATES.has(active.state))) {
      review.add(`lane:${lane.id}`);
    }
    if (lane.state === 'awaiting-decision' && !(active && THREAD_DECISION_STATES.has(active.state))) {
      decisions.add(`lane:${lane.id}`);
    }
  }
  return { review, decisions };
}

function threadItemSummary(item, now) {
  return {
    workItemId: item.id,
    state: item.state,
    queuedAt: item.queuedAt || '',
    waitingSeconds: waitingSeconds(now, item.queuedAt),
  };
}

export function agentThreadsSection(threadsResult, now) {
  const degraded = { available: false, error: threadsResult.error, initiatives: [], pendingReviews: 0, pendingDecisions: 0 };
  if (!threadsResult.available) return degraded;
  const registry = threadsResult.registry;
  const initiatives = registry.initiatives.map((initiative) => {
    const items = initiative.workItems || [];
    const lanes = (initiative.lanes || []).map((lane) => {
      const laneItems = items
        .filter((item) => item.laneId === lane.id)
        .sort((left, right) => left.sequence - right.sequence);
      const queued = laneItems.filter((item) => item.state === 'queued');
      const active = laneItems.find((item) => item.id === lane.activeWorkItemId) || null;
      return {
        id: lane.id,
        theme: lane.theme,
        state: lane.state,
        bridgeAgentId: lane.bridgeAgentId || '',
        queueDepth: queued.length,
        current: active ? threadItemSummary(active, now) : null,
        queued: queued
          .slice(0, DASHBOARD_TUNING.queuedPreviewLimit)
          .map((item, index) => ({ position: index + 1, ...threadItemSummary(item, now) })),
      };
    });
    const { review, decisions } = threadPendingSets(initiative);
    return {
      id: initiative.id,
      anchorRevision: initiative.anchorRevision,
      maxExecutors: initiative.maxExecutors,
      lanes,
      pendingReviews: review.size,
      pendingDecisions: decisions.size,
    };
  });
  return {
    available: true,
    error: '',
    initiatives,
    pendingReviews: initiatives.reduce((sum, item) => sum + item.pendingReviews, 0),
    pendingDecisions: initiatives.reduce((sum, item) => sum + item.pendingDecisions, 0),
  };
}

function publicBridgeAgent(agent, now) {
  return {
    id: agent.id,
    surface: agent.surface,
    semanticRole: agent.semanticRole,
    state: agent.state,
    registeredAt: agent.registeredAt,
    lastHeartbeatAt: agent.lastHeartbeatAt,
    leaseExpiresAt: agent.leaseExpiresAt,
    heartbeatFresh: now.getTime() < timestampMs(agent.leaseExpiresAt),
  };
}

function publicBridgeDelivery(delivery, now) {
  return {
    actionId: delivery.actionId,
    attemptKeyPrefix: attemptKeyPrefix(delivery.attemptKey),
    sequence: delivery.sequence,
    initiativeId: delivery.initiativeId,
    laneId: delivery.laneId,
    workItemId: delivery.workItemId,
    targetAgentId: delivery.targetAgentId,
    state: delivery.state,
    deliveryAttempts: delivery.deliveryAttempts,
    createdAt: delivery.createdAt,
    claimedAt: delivery.claimedAt || '',
    claimExpiresAt: delivery.claimExpiresAt || '',
    ackedAt: delivery.ackedAt || '',
    reportedAt: delivery.reportedAt || '',
    reviewedAt: delivery.reviewedAt || '',
    ageSeconds: waitingSeconds(now, delivery.createdAt),
    report: delivery.report
      ? {
          id: delivery.report.id,
          status: delivery.report.status,
          decisionNeeded: delivery.report.decisionNeeded || '',
        }
      : null,
  };
}

export function agentBridgeSection(bridgeResult, now) {
  const degraded = { available: false, error: bridgeResult.error, agents: [], deliveries: [], pendingCount: 0 };
  if (!bridgeResult.available) return degraded;
  const state = bridgeResult.state;
  const deliveries = state.deliveries.map((delivery) => publicBridgeDelivery(delivery, now));
  return {
    available: true,
    error: '',
    agents: state.agents.map((agent) => publicBridgeAgent(agent, now)),
    deliveries,
    pendingCount: deliveries.filter((delivery) => delivery.state === 'pending').length,
  };
}
