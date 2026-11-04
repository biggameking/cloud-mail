import crypto from 'node:crypto';

export const DEFAULT_AGENT_THREAD_AUDIT_DETAIL_LIMIT = 20;
export const MAX_AGENT_THREAD_AUDIT_DETAIL_LIMIT = 100;
export const MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS = 1000;

const HASH = /^sha256:[a-f0-9]{64}$/u;
const TERMINAL_DEPENDENCY_STATES = new Set(['cancelled', 'rejected']);
const REVIEW_STATES = new Set(['completed-pending-review', 'blocked-pending-review']);

function digest(domain, values) {
  const hash = crypto.createHash('sha256');
  hash.update(domain);
  for (const value of values) {
    hash.update('\0');
    hash.update(String(value));
  }
  return `sha256:${hash.digest('hex')}`;
}

function countStates(values, field = 'state') {
  const counts = {};
  for (const value of values) {
    const state = String(value?.[field] || 'unknown');
    counts[state] = (counts[state] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)));
}

function safeAgeSeconds(observedAt, timestamp) {
  const observed = Date.parse(observedAt);
  const source = Date.parse(timestamp || '');
  if (!Number.isFinite(observed) || !Number.isFinite(source)) return null;
  return Math.max(0, Math.round((observed - source) / 1000));
}

function dependencyCycleMembers(items) {
  const byId = new Map();
  const duplicates = new Set();
  for (const item of items) {
    if (byId.has(item.id)) duplicates.add(item.id);
    else byId.set(item.id, item);
  }
  const state = new Map();
  const stack = [];
  const cycleMembers = new Set();

  function visit(id) {
    const marker = state.get(id) || 0;
    if (marker === 2) return;
    if (marker === 1) {
      const start = stack.lastIndexOf(id);
      for (const member of stack.slice(Math.max(0, start))) cycleMembers.add(member);
      cycleMembers.add(id);
      return;
    }
    const item = byId.get(id);
    if (!item) return;
    state.set(id, 1);
    stack.push(id);
    for (const dependency of item.dependencies || []) visit(dependency);
    stack.pop();
    state.set(id, 2);
  }

  for (const id of byId.keys()) visit(id);
  for (const id of duplicates) cycleMembers.add(id);
  return { cycleMembers, duplicateIds: duplicates };
}

function queueAnalysis(registry, observedAt, limit) {
  const invalidated = [];
  const blockedHeads = [];
  const waiting = [];
  const consistencyIssues = [];
  const allItems = [];
  const allLanes = [];

  for (const initiative of registry.initiatives || []) {
    const lanes = initiative.lanes || [];
    const items = initiative.workItems || [];
    allItems.push(...items);
    allLanes.push(...lanes);
    const laneById = new Map();
    const duplicateLaneIds = new Set();
    for (const lane of lanes) {
      if (laneById.has(lane.id)) duplicateLaneIds.add(lane.id);
      else laneById.set(lane.id, lane);
    }
    const itemById = new Map();
    for (const item of items) if (!itemById.has(item.id)) itemById.set(item.id, item);
    const { cycleMembers, duplicateIds } = dependencyCycleMembers(items);

    for (const laneId of duplicateLaneIds) {
      consistencyIssues.push({ initiativeId: initiative.id, laneId, code: 'duplicate_lane_id' });
    }
    for (const workItemId of duplicateIds) {
      consistencyIssues.push({ initiativeId: initiative.id, workItemId, code: 'duplicate_work_item_id' });
    }

    const queuedByLane = new Map();
    for (const item of items.filter((candidate) => candidate.state === 'queued')) {
      const list = queuedByLane.get(item.laneId) || [];
      list.push(item);
      queuedByLane.set(item.laneId, list);
    }
    for (const list of queuedByLane.values()) {
      list.sort((left, right) => left.sequence - right.sequence || left.id.localeCompare(right.id));
    }

    for (const lane of lanes) {
      const active = itemById.get(lane.activeWorkItemId);
      if (lane.state === 'idle' && lane.activeWorkItemId) {
        consistencyIssues.push({ initiativeId: initiative.id, laneId: lane.id, workItemId: lane.activeWorkItemId, code: 'idle_lane_retains_active_item' });
      }
      if (lane.state !== 'idle' && !active) {
        consistencyIssues.push({ initiativeId: initiative.id, laneId: lane.id, workItemId: lane.activeWorkItemId, code: 'lane_active_item_missing' });
      }
      if (lane.state === 'awaiting-review' && active && !REVIEW_STATES.has(active.state)) {
        consistencyIssues.push({ initiativeId: initiative.id, laneId: lane.id, workItemId: active.id, code: 'lane_review_state_mismatch' });
      }
      if (lane.state === 'awaiting-decision' && active?.state !== 'awaiting-decision') {
        consistencyIssues.push({ initiativeId: initiative.id, laneId: lane.id, workItemId: active?.id || '', code: 'lane_decision_state_mismatch' });
      }
    }

    for (const item of items.filter((candidate) => candidate.state === 'queued')) {
      const lane = laneById.get(item.laneId);
      const permanentReasons = [];
      const waitingReasons = [];
      if (item.anchorRevision !== initiative.anchorRevision) permanentReasons.push('stale_anchor_revision');
      if (item.planRevision !== initiative.planRevision) permanentReasons.push('stale_plan_revision');
      if (!lane) permanentReasons.push('missing_lane');
      if (duplicateIds.has(item.id)) permanentReasons.push('duplicate_work_item_id');
      if (duplicateLaneIds.has(item.laneId)) permanentReasons.push('duplicate_lane_id');
      if (cycleMembers.has(item.id)) permanentReasons.push('dependency_cycle');
      for (const dependencyId of item.dependencies || []) {
        const dependency = itemById.get(dependencyId);
        if (!dependency) permanentReasons.push('missing_dependency');
        else if (TERMINAL_DEPENDENCY_STATES.has(dependency.state)) permanentReasons.push(`terminal_dependency_${dependency.state}`);
        else if (dependency.state !== 'accepted') waitingReasons.push(`waiting_dependency_${dependency.state}`);
      }
      const head = queuedByLane.get(item.laneId)?.[0];
      const identity = {
        initiativeId: initiative.id,
        laneId: item.laneId,
        workItemId: item.id,
        sequence: item.sequence,
        queuedAgeSeconds: safeAgeSeconds(observedAt, item.queuedAt),
        permanentReasons: [...new Set(permanentReasons)].sort(),
        waitingReasons: [...new Set(waitingReasons)].sort(),
        isQueueHead: head?.id === item.id,
        laneState: lane?.state || 'missing',
      };
      if (identity.permanentReasons.length > 0) {
        invalidated.push(identity);
        if (identity.isQueueHead && (!lane || lane.state === 'idle')) blockedHeads.push(identity);
      } else if (identity.waitingReasons.length > 0) {
        waiting.push(identity);
      }
    }
  }

  const invalidationKeys = invalidated.map((item) => digest('devrules.agent-thread.queue-invalidation.v1', [
    item.initiativeId,
    item.laneId,
    item.workItemId,
    item.permanentReasons.join(','),
  ])).sort();
  const blockedHeadKeys = blockedHeads.map((item) => digest('devrules.agent-thread.blocked-queue-head.v1', [
    item.initiativeId,
    item.laneId,
    item.workItemId,
    item.permanentReasons.join(','),
  ])).sort();

  return {
    sample: {
      initiatives: registry.initiatives?.length || 0,
      lanes: allLanes.length,
      workItems: allItems.length,
      workItemStates: countStates(allItems),
      laneStates: countStates(allLanes),
    },
    queued: allItems.filter((item) => item.state === 'queued').length,
    invalidatedCount: invalidated.length,
    invalidatedInitiatives: new Set(invalidated.map((item) => item.initiativeId)).size,
    blockedQueueHeadCount: blockedHeads.length,
    waitingDependencyCount: waiting.length,
    consistencyIssueCount: consistencyIssues.length,
    invalidatedItems: invalidated.slice(0, limit),
    blockedQueueHeads: blockedHeads.slice(0, limit),
    consistencyIssues: consistencyIssues.slice(0, limit),
    omittedDetails: {
      invalidatedItems: Math.max(0, invalidated.length - limit),
      blockedQueueHeads: Math.max(0, blockedHeads.length - limit),
      consistencyIssues: Math.max(0, consistencyIssues.length - limit),
    },
    evidenceKeys: {
      invalidations: invalidationKeys.slice(0, MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS),
      invalidationsOmitted: Math.max(0, invalidationKeys.length - MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS),
      blockedQueueHeads: blockedHeadKeys.slice(0, MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS),
      blockedQueueHeadsOmitted: Math.max(0, blockedHeadKeys.length - MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS),
    },
  };
}

function bridgeSyncAnalysis(threadRegistry, bridgeState, limit) {
  const itemByComposite = new Map();
  const receiptsBySource = new Map();
  for (const initiative of threadRegistry.initiatives || []) {
    for (const item of initiative.workItems || []) {
      const composite = `${initiative.id}\0${item.laneId}\0${item.id}`;
      if (!itemByComposite.has(composite)) itemByComposite.set(composite, item);
      for (const receipt of item.receipts || []) {
        if (!receipt.sourceActionId || !receipt.sourceReportId) continue;
        const source = `${receipt.sourceActionId}\0${receipt.sourceReportId}`;
        const list = receiptsBySource.get(source) || [];
        list.push({ initiativeId: initiative.id, laneId: item.laneId, workItemId: item.id });
        receiptsBySource.set(source, list);
      }
    }
  }

  const pending = [];
  const duplicates = [];
  const orphans = [];
  let reportCount = 0;
  let synchronizedCount = 0;
  for (const delivery of bridgeState.deliveries || []) {
    const targetComposite = `${delivery.initiativeId}\0${delivery.laneId}\0${delivery.workItemId}`;
    const target = itemByComposite.get(targetComposite);
    for (const report of delivery.reports || []) {
      reportCount += 1;
      const source = `${delivery.actionId}\0${report.id}`;
      const matches = receiptsBySource.get(source) || [];
      const targetMatches = matches.filter((match) => (
        match.initiativeId === delivery.initiativeId
        && match.laneId === delivery.laneId
        && match.workItemId === delivery.workItemId
      ));
      const detail = {
        initiativeId: delivery.initiativeId,
        laneId: delivery.laneId,
        workItemId: delivery.workItemId,
        actionId: delivery.actionId,
        reportId: report.id,
        reportStatus: report.status,
        deliveryState: delivery.state,
      };
      if (!target) orphans.push({ ...detail, reason: 'thread_work_item_missing' });
      if (targetMatches.length === 0) pending.push({ ...detail, misplacedReceiptCount: matches.length });
      else synchronizedCount += 1;
      if (targetMatches.length > 1) duplicates.push({ ...detail, receiptCount: targetMatches.length });
    }
  }

  const pendingKeys = pending.map((item) => digest('devrules.agent-thread.pending-bridge-report.v1', [item.actionId, item.reportId])).sort();
  const duplicateKeys = duplicates.map((item) => digest('devrules.agent-thread.duplicate-bridge-report.v1', [item.actionId, item.reportId])).sort();
  return {
    deliveries: bridgeState.deliveries?.length || 0,
    deliveryStates: countStates(bridgeState.deliveries || []),
    reports: reportCount,
    synchronizedReports: synchronizedCount,
    pendingReports: pending.length,
    pendingInitiatives: new Set(pending.map((item) => item.initiativeId)).size,
    duplicateReceipts: duplicates.length,
    orphanReports: orphans.length,
    pendingReportDetails: pending.slice(0, limit),
    duplicateReceiptDetails: duplicates.slice(0, limit),
    orphanReportDetails: orphans.slice(0, limit),
    omittedDetails: {
      pendingReports: Math.max(0, pending.length - limit),
      duplicateReceipts: Math.max(0, duplicates.length - limit),
      orphanReports: Math.max(0, orphans.length - limit),
    },
    evidenceKeys: {
      pendingReports: pendingKeys.slice(0, MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS),
      pendingReportsOmitted: Math.max(0, pendingKeys.length - MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS),
      duplicateReceipts: duplicateKeys.slice(0, MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS),
      duplicateReceiptsOmitted: Math.max(0, duplicateKeys.length - MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS),
    },
  };
}

function validEvidenceKeys(value) {
  return Array.isArray(value)
    && value.length <= MAX_AGENT_THREAD_AUDIT_EVIDENCE_KEYS
    && value.every((item) => HASH.test(item));
}

export function validatePreviousAgentThreadEvidenceAudit(value) {
  if (
    !value
    || value.schemaVersion !== 1
    || value.kind !== 'agent_thread_evidence_audit'
    || !value.evidenceKeys
    || !validEvidenceKeys(value.evidenceKeys.queueInvalidations || [])
    || !validEvidenceKeys(value.evidenceKeys.blockedQueueHeads || [])
    || !validEvidenceKeys(value.evidenceKeys.pendingBridgeReports || [])
  ) {
    throw new Error('Previous Agent thread evidence audit is invalid');
  }
  return value;
}

function recurring(current, previous) {
  if (!previous) return 0;
  const previousSet = new Set(previous);
  return current.filter((item) => previousSet.has(item)).length;
}

function queuedCancelDecision(queue, comparison, evidenceAvailable) {
  if (!evidenceAvailable) {
    return { decision: 'INSUFFICIENT_EVIDENCE', reason: 'The Agent thread registry or previous evidence was not safely readable.' };
  }
  if (queue.invalidatedCount === 0) {
    return { decision: 'NO_CHANGE', reason: 'No structurally undispatchable queued work item was observed.' };
  }
  const repeatedBlockedHead = comparison.recurringBlockedQueueHeads > 0;
  const sufficientlyBroadSample = queue.sample.workItems >= 30 && queue.invalidatedCount >= 3;
  const repeatedBroadInvalidation = comparison.recurringQueueInvalidations >= 3 && queue.invalidatedInitiatives >= 2;
  if (repeatedBlockedHead || sufficientlyBroadSample || repeatedBroadInvalidation) {
    return {
      decision: 'PILOT',
      reason: repeatedBlockedHead
        ? 'A structurally blocked FIFO head persisted across two exact audits.'
        : sufficientlyBroadSample
          ? 'At least three invalidated queued items were observed in a sample of at least thirty work items.'
          : 'At least three invalidations persisted across two audits and span at least two initiatives.',
    };
  }
  return {
    decision: 'DEFER',
    reason: 'A structural queue problem exists, but recurrence or sample breadth is not yet sufficient for a state-machine change.',
  };
}

function batchFanInDecision(sync, comparison, evidenceAvailable, previousProvided) {
  if (!evidenceAvailable) {
    return { decision: 'INSUFFICIENT_EVIDENCE', reason: 'Thread, Bridge, or previous evidence was not safely readable.' };
  }
  if (sync.pendingReports === 0 && sync.duplicateReceipts === 0 && sync.orphanReports === 0) {
    return { decision: 'NO_CHANGE', reason: 'No report synchronization backlog, duplicate receipt, or orphan report was observed.' };
  }
  const repeatedBroadBacklog = previousProvided
    && comparison.recurringPendingBridgeReports >= 3
    && sync.pendingInitiatives >= 2
    && sync.reports >= 10;
  if (repeatedBroadBacklog) {
    return {
      decision: 'PILOT',
      reason: 'At least three pending Bridge reports persisted across two audits, span at least two initiatives, and occur in a sample of at least ten reports.',
    };
  }
  return {
    decision: 'DEFER',
    reason: previousProvided
      ? 'Synchronization friction exists but does not meet the repeated cross-initiative pilot threshold.'
      : 'Synchronization friction exists, but one snapshot cannot establish recurrence; compare a later audit with --previous.',
  };
}

export function buildAgentThreadEvidenceAudit({
  threadRegistry,
  bridgeState,
  observedAt,
  detailLimit = DEFAULT_AGENT_THREAD_AUDIT_DETAIL_LIMIT,
  threadSource,
  bridgeSource,
  previousSource,
}) {
  const queue = queueAnalysis(threadRegistry, observedAt, detailLimit);
  const bridgeSync = bridgeSyncAnalysis(threadRegistry, bridgeState, detailLimit);
  const previous = previousSource.audit;
  const comparison = {
    previousObservationUsed: Boolean(previous),
    recurringQueueInvalidations: recurring(queue.evidenceKeys.invalidations, previous?.evidenceKeys?.queueInvalidations),
    recurringBlockedQueueHeads: recurring(queue.evidenceKeys.blockedQueueHeads, previous?.evidenceKeys?.blockedQueueHeads),
    recurringPendingBridgeReports: recurring(bridgeSync.evidenceKeys.pendingReports, previous?.evidenceKeys?.pendingBridgeReports),
  };
  const evidenceAvailable = threadSource.available && bridgeSource.available && previousSource.available;
  const candidateDecisions = {
    queuedCancel: queuedCancelDecision(queue, comparison, threadSource.available && previousSource.available),
    batchFanIn: batchFanInDecision(
      bridgeSync,
      comparison,
      evidenceAvailable,
      previousSource.provided && previousSource.available,
    ),
  };
  const evidenceKeys = {
    queueInvalidations: queue.evidenceKeys.invalidations,
    blockedQueueHeads: queue.evidenceKeys.blockedQueueHeads,
    pendingBridgeReports: bridgeSync.evidenceKeys.pendingReports,
    duplicateBridgeReports: bridgeSync.evidenceKeys.duplicateReceipts,
  };
  const observationId = digest('devrules.agent-thread.evidence-audit.v1', [JSON.stringify({
    evidenceKeys,
    sourceAvailability: {
      thread: threadSource.available,
      bridge: bridgeSource.available,
      previous: previousSource.available,
    },
  })]);
  return {
    schemaVersion: 1,
    kind: 'agent_thread_evidence_audit',
    status: evidenceAvailable ? 'report' : 'insufficient-evidence',
    observedAt,
    observationId,
    writeIntent: false,
    deviceFileReads: Number(threadSource.exists) + Number(bridgeSource.exists) + Number(previousSource.provided),
    registryWrites: 0,
    repositoryReads: 0,
    repositoryWrites: 0,
    hostActions: 0,
    externalActions: 0,
    detailLimit,
    sources: {
      thread: {
        available: threadSource.available,
        exists: threadSource.exists,
        privatePermissions: threadSource.privatePermissions,
        mode: threadSource.mode,
        issue: threadSource.issue,
      },
      bridge: {
        available: bridgeSource.available,
        exists: bridgeSource.exists,
        privatePermissions: bridgeSource.privatePermissions,
        mode: bridgeSource.mode,
        issue: bridgeSource.issue,
      },
      previous: {
        provided: previousSource.provided,
        available: previousSource.available,
        issue: previousSource.issue,
      },
    },
    sample: {
      ...queue.sample,
      bridgeDeliveries: bridgeSync.deliveries,
      bridgeReports: bridgeSync.reports,
    },
    queue: {
      queued: queue.queued,
      invalidatedCount: queue.invalidatedCount,
      invalidatedInitiatives: queue.invalidatedInitiatives,
      blockedQueueHeadCount: queue.blockedQueueHeadCount,
      waitingDependencyCount: queue.waitingDependencyCount,
      consistencyIssueCount: queue.consistencyIssueCount,
      invalidatedItems: queue.invalidatedItems,
      blockedQueueHeads: queue.blockedQueueHeads,
      consistencyIssues: queue.consistencyIssues,
      omittedDetails: queue.omittedDetails,
    },
    bridgeSync: {
      deliveries: bridgeSync.deliveries,
      deliveryStates: bridgeSync.deliveryStates,
      reports: bridgeSync.reports,
      synchronizedReports: bridgeSync.synchronizedReports,
      pendingReports: bridgeSync.pendingReports,
      pendingInitiatives: bridgeSync.pendingInitiatives,
      duplicateReceipts: bridgeSync.duplicateReceipts,
      orphanReports: bridgeSync.orphanReports,
      pendingReportDetails: bridgeSync.pendingReportDetails,
      duplicateReceiptDetails: bridgeSync.duplicateReceiptDetails,
      orphanReportDetails: bridgeSync.orphanReportDetails,
      omittedDetails: bridgeSync.omittedDetails,
    },
    comparison,
    candidateDecisions,
    evidenceKeys,
    evidenceKeyOmissions: {
      queueInvalidations: queue.evidenceKeys.invalidationsOmitted,
      blockedQueueHeads: queue.evidenceKeys.blockedQueueHeadsOmitted,
      pendingBridgeReports: bridgeSync.evidenceKeys.pendingReportsOmitted,
      duplicateBridgeReports: bridgeSync.evidenceKeys.duplicateReceiptsOmitted,
    },
  };
}

export function renderAgentThreadEvidenceAudit(result) {
  const lines = [
    `Agent thread evidence audit: ${result.status}`,
    `Observed: ${result.observedAt}`,
    `Sample: initiatives=${result.sample.initiatives}, lanes=${result.sample.lanes}, workItems=${result.sample.workItems}, bridgeReports=${result.sample.bridgeReports}`,
    `Queue: queued=${result.queue.queued}, invalidated=${result.queue.invalidatedCount}, blockedHeads=${result.queue.blockedQueueHeadCount}`,
    `Bridge sync: synchronized=${result.bridgeSync.synchronizedReports}, pending=${result.bridgeSync.pendingReports}, duplicates=${result.bridgeSync.duplicateReceipts}, orphans=${result.bridgeSync.orphanReports}`,
    `Queued-only cancel: ${result.candidateDecisions.queuedCancel.decision} — ${result.candidateDecisions.queuedCancel.reason}`,
    `Batch fan-in: ${result.candidateDecisions.batchFanIn.decision} — ${result.candidateDecisions.batchFanIn.reason}`,
    `Observation: ${result.observationId}`,
  ];
  for (const [name, source] of Object.entries(result.sources)) {
    if (source.issue) lines.push(`Source ${name}: ${source.issue}`);
  }
  return lines.join('\n');
}
