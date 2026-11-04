import crypto from 'node:crypto';
import path from 'node:path';

import { IDENTIFIER, REPORT_STATUSES, isText, validAgentThreadRegistry } from './agent-thread-contract.mjs';

function requireText(input, key, maxLength = 512) {
  if (!isText(input?.[key])) throw new Error(`${key} is required`);
  const value = input[key].trim();
  if (value.includes('\n') || value.includes('\r')) throw new Error(`${key} must be one line`);
  if (value.length > maxLength) throw new Error(`${key} must be at most ${maxLength} characters`);
  return value;
}

function requireId(input, key) {
  const value = requireText(input, key, 128);
  if (!IDENTIFIER.test(value)) throw new Error(`${key} must use 1-128 letters, numbers, dots, underscores, or hyphens`);
  return value;
}

function textList(input, key, { required = false, maxItems = 50 } = {}) {
  const values = input?.[key] ?? [];
  if (!Array.isArray(values)) throw new Error(`${key} must be an array`);
  if (required && values.length === 0) throw new Error(`${key} must contain at least one item`);
  if (values.length > maxItems) throw new Error(`${key} must contain at most ${maxItems} items`);
  return values.map((value, index) => {
    if (!isText(value)) throw new Error(`${key}[${index}] must be non-empty text`);
    const normalized = value.trim();
    if (normalized.includes('\n') || normalized.includes('\r')) throw new Error(`${key}[${index}] must be one line`);
    if (normalized.length > 512) throw new Error(`${key}[${index}] must be at most 512 characters`);
    return normalized;
  });
}

function pathList(input, key, options = {}) {
  return textList(input, key, options).map((value) => {
    const normalized = value.replaceAll('\\', '/');
    if (path.posix.isAbsolute(normalized) || normalized.split('/').includes('..')) {
      throw new Error(`${key} entries must be repo-relative and cannot traverse parents`);
    }
    return normalized;
  });
}

function requireMain(input, initiative = null) {
  if (input?.actorRole !== 'main') throw new Error('actorRole must be main for this command');
  if (initiative && requireText(input, 'actorThreadId', 256) !== initiative.main.threadId) {
    throw new Error('actorThreadId does not own the main task');
  }
}

function requireExecutor(input, lane) {
  if (input?.actorRole !== 'executor') throw new Error('actorRole must be executor for this command');
  if (requireText(input, 'actorThreadId', 256) !== lane.threadId) {
    throw new Error('executor threadId does not own this lane');
  }
}

function pathWithin(candidate, boundary) {
  return candidate === boundary || candidate.startsWith(`${boundary}/`);
}

function requireHostCapabilities(input, { bridgeBound = false } = {}) {
  const value = input?.hostCapabilities;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('hostCapabilities is required');
  const capabilities = {};
  for (const key of ['create', 'resume', 'send', 'wait', 'inspect', 'interrupt']) {
    if (typeof value[key] !== 'boolean') throw new Error(`hostCapabilities.${key} must be boolean`);
    capabilities[key] = value[key];
  }
  const missing = (bridgeBound ? [] : ['resume', 'send', 'wait', 'inspect']).filter((key) => !capabilities[key]);
  if (missing.length > 0) throw new Error(`resident executor host is missing capabilities: ${missing.join(', ')}`);
  return capabilities;
}

function requireModelBinding(input) {
  const value = input?.modelBinding;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('modelBinding is required');
  const observedAt = requireText(value, 'observedAt', 128);
  if (Number.isNaN(Date.parse(observedAt))) throw new Error('modelBinding.observedAt must be an ISO-compatible timestamp');
  if (value.fallbackPolicy !== 'explicit-only') throw new Error('modelBinding.fallbackPolicy must be explicit-only');
  return {
    provider: requireText(value, 'provider', 128),
    model: requireText(value, 'model', 256),
    effort: requireText(value, 'effort', 128),
    observedAt,
    fallbackPolicy: 'explicit-only',
  };
}

function bridgeBinding(input, initiative) {
  if (!isText(input.bridgeAgentId)) return { bridgeAgentId: '', worktree: '' };
  const bridgeAgentId = input.bridgeAgentId.trim();
  if (!/^[a-z0-9][a-z0-9._:-]{0,127}$/u.test(bridgeAgentId)) {
    throw new Error('bridgeAgentId must use lowercase path-safe identifier characters');
  }
  const worktree = path.resolve(requireText(input, 'worktree', 2048));
  return { bridgeAgentId, worktree: worktree || initiative.repo };
}

function dispatchIdentity(initiative, lane, workItem) {
  const attemptKey = [
    initiative.id,
    lane.id,
    workItem.id,
    workItem.anchorRevision,
    workItem.planRevision,
    workItem.baseSha,
  ].join(':');
  const digest = crypto.createHash('sha256').update(attemptKey).digest('hex').slice(0, 32);
  return { actionId: `agent-thread-${digest}`, attemptKey };
}

function initiativeById(registry, input) {
  const initiativeId = requireId(input, 'initiativeId');
  const initiative = registry.initiatives.find((candidate) => candidate.id === initiativeId);
  if (!initiative) throw new Error(`initiative not found: ${initiativeId}`);
  return initiative;
}

function laneById(initiative, input) {
  const laneId = requireId(input, 'laneId');
  const lane = initiative.lanes.find((candidate) => candidate.id === laneId);
  if (!lane) throw new Error(`lane not found: ${laneId}`);
  return lane;
}

function workItemById(initiative, input) {
  const workItemId = requireId(input, 'workItemId');
  const workItem = initiative.workItems.find((candidate) => candidate.id === workItemId);
  if (!workItem) throw new Error(`work item not found: ${workItemId}`);
  return workItem;
}

function assertRevision(input, initiative, workItem) {
  const anchorRevision = requireText(input, 'anchorRevision', 128);
  const planRevision = requireText(input, 'planRevision', 128);
  const baseSha = requireText(input, 'baseSha', 128);
  if (anchorRevision !== initiative.anchorRevision || anchorRevision !== workItem.anchorRevision) {
    throw new Error('stale anchorRevision; rebase or enqueue a replacement work item');
  }
  if (planRevision !== initiative.planRevision || planRevision !== workItem.planRevision) {
    throw new Error('stale planRevision; rebase or enqueue a replacement work item');
  }
  if (baseSha !== workItem.baseSha) throw new Error('stale baseSha; rebase or enqueue a replacement work item');
}

function event(command, timestamp, fields = {}) {
  return { command, at: timestamp, ...fields };
}

function replaceInitiative(registry, initiative, timestamp) {
  return {
    ...registry,
    updatedAt: timestamp,
    initiatives: registry.initiatives.map((candidate) => candidate.id === initiative.id ? initiative : candidate),
  };
}

function plan(registry, fields = {}) {
  return { status: 'planned', mutates: true, hostAction: null, registry, ...fields };
}

export function planAgentThreadMutation(registry, command, input = {}, now = new Date()) {
  if (!validAgentThreadRegistry(registry)) throw new Error('agent thread state schema is invalid');
  const timestamp = now.toISOString();

  if (command === 'init') {
    requireMain(input);
    const initiativeId = requireId(input, 'initiativeId');
    if (registry.initiatives.some((candidate) => candidate.id === initiativeId)) {
      return plan(registry, { status: 'current', mutates: false, initiativeId, reason: 'initiative already exists' });
    }
    const maxExecutors = Number(input.maxExecutors);
    if (!Number.isInteger(maxExecutors) || maxExecutors < 1 || maxExecutors > 3) {
      throw new Error('maxExecutors must be an integer from 1 to 3');
    }
    const initiative = {
      id: initiativeId,
      repo: requireText(input, 'repo', 2048),
      main: {
        threadId: requireText(input, 'mainThreadId', 256),
        host: requireText(input, 'mainHost', 128),
        role: 'direction-owner-core-implementer-acceptance-owner',
        coreResponsibilities: textList(input, 'mainCoreResponsibilities', { required: true }),
      },
      maxExecutors,
      anchorRevision: requireText(input, 'anchorRevision', 128),
      planRevision: requireText(input, 'planRevision', 128),
      nextSequence: 1,
      lanes: [],
      workItems: [],
      history: [event(command, timestamp, { actorRole: 'main' })],
    };
    return plan({ ...registry, updatedAt: timestamp, initiatives: [...registry.initiatives, initiative] }, {
      initiativeId,
      reason: 'initiative initialized with main-thread core ownership',
    });
  }

  const initiative = initiativeById(registry, input);

  if (command === 'register') {
    requireMain(input, initiative);
    const laneId = requireId(input, 'laneId');
    if (initiative.lanes.some((candidate) => candidate.id === laneId)) {
      return plan(registry, { status: 'current', mutates: false, initiativeId: initiative.id, laneId, reason: 'lane already registered' });
    }
    if (initiative.lanes.length >= initiative.maxExecutors) {
      throw new Error(`executor lane limit reached (${initiative.maxExecutors}); reuse or retire a themed lane`);
    }
    const binding = bridgeBinding(input, initiative);
    const lane = {
      id: laneId,
      theme: requireText(input, 'theme', 256),
      host: requireText(input, 'host', 128),
      threadId: requireText(input, 'threadId', 256),
      modelRole: requireText(input, 'modelRole', 128),
      hostCapabilities: requireHostCapabilities(input, { bridgeBound: Boolean(binding.bridgeAgentId) }),
      modelBinding: requireModelBinding(input),
      ...binding,
      state: 'idle',
      activeWorkItemId: '',
    };
    const next = {
      ...initiative,
      lanes: [...initiative.lanes, lane],
      history: [...initiative.history, event(command, timestamp, { actorRole: 'main', laneId })],
    };
    return plan(replaceInitiative(registry, next, timestamp), {
      initiativeId: initiative.id,
      laneId,
      reason: 'themed executor lane registered',
    });
  }

  const lane = laneById(initiative, input);

  if (command === 'enqueue') {
    requireMain(input, initiative);
    const workItemId = requireId(input, 'workItemId');
    if (initiative.workItems.some((candidate) => candidate.id === workItemId)) {
      return plan(registry, { status: 'current', mutates: false, initiativeId: initiative.id, laneId: lane.id, workItemId, reason: 'work item already exists' });
    }
    const dependencies = textList(input, 'dependencies').map((dependency) => {
      if (!IDENTIFIER.test(dependency)) throw new Error('dependencies must contain valid work item ids');
      if (!initiative.workItems.some((candidate) => candidate.id === dependency)) {
        throw new Error(`dependency not found: ${dependency}`);
      }
      return dependency;
    });
    const workItem = {
      id: workItemId,
      laneId: lane.id,
      sequence: initiative.nextSequence,
      state: 'queued',
      goal: requireText(input, 'goal', 512),
      inScope: textList(input, 'inScope', { required: true }),
      nonGoals: textList(input, 'nonGoals'),
      ownedPaths: pathList(input, 'ownedPaths', { required: true }),
      forbiddenPaths: pathList(input, 'forbiddenPaths'),
      dependencies,
      doneCriteria: textList(input, 'doneCriteria', { required: true }),
      verification: textList(input, 'verification', { required: true }),
      anchorRevision: requireText(input, 'anchorRevision', 128),
      planRevision: requireText(input, 'planRevision', 128),
      baseSha: requireText(input, 'baseSha', 128),
      maxEffect: requireText(input, 'maxEffect', 128),
      stopConditions: textList(input, 'stopConditions', { required: true }),
      queuedAt: timestamp,
      dispatchedAt: '',
      finishedAt: '',
      receipts: [],
      dispatchActionId: '',
      dispatchAttemptKey: '',
    };
    if (workItem.anchorRevision !== initiative.anchorRevision || workItem.planRevision !== initiative.planRevision) {
      throw new Error('work item revisions must match the current initiative anchor and plan');
    }
    const next = {
      ...initiative,
      nextSequence: initiative.nextSequence + 1,
      workItems: [...initiative.workItems, workItem],
      history: [...initiative.history, event(command, timestamp, { actorRole: 'main', laneId: lane.id, workItemId })],
    };
    return plan(replaceInitiative(registry, next, timestamp), {
      initiativeId: initiative.id,
      laneId: lane.id,
      workItemId,
      state: 'queued',
      reason: lane.state === 'idle' ? 'work item queued; explicit dispatch is required' : 'work item queued without interrupting the active executor thread',
    });
  }

  if (command === 'dispatch') {
    requireMain(input, initiative);
    if (lane.state !== 'idle') throw new Error(`lane is ${lane.state}; dispatch cannot interrupt it`);
    const queue = initiative.workItems
      .filter((item) => item.laneId === lane.id && item.state === 'queued')
      .sort((left, right) => left.sequence - right.sequence);
    if (queue.length === 0) return plan(registry, { status: 'waiting', mutates: false, initiativeId: initiative.id, laneId: lane.id, reason: 'lane queue is empty' });
    const workItem = queue[0];
    if (isText(input.workItemId) && input.workItemId.trim() !== workItem.id) {
      throw new Error(`FIFO head is ${workItem.id}; dispatch cannot skip queued work`);
    }
    assertRevision(input, initiative, workItem);
    const incomplete = workItem.dependencies.filter((dependency) => initiative.workItems.find((item) => item.id === dependency)?.state !== 'accepted');
    if (incomplete.length > 0) {
      return plan(registry, { status: 'waiting', mutates: false, initiativeId: initiative.id, laneId: lane.id, workItemId: workItem.id, reason: `dependencies are not accepted: ${incomplete.join(', ')}` });
    }
    const dispatch = dispatchIdentity(initiative, lane, workItem);
    const activeItem = {
      ...workItem,
      state: 'active',
      dispatchedAt: timestamp,
      dispatchActionId: dispatch.actionId,
      dispatchAttemptKey: dispatch.attemptKey,
    };
    const activeLane = { ...lane, state: 'active', activeWorkItemId: workItem.id };
    const next = {
      ...initiative,
      lanes: initiative.lanes.map((candidate) => candidate.id === lane.id ? activeLane : candidate),
      workItems: initiative.workItems.map((candidate) => candidate.id === workItem.id ? activeItem : candidate),
      history: [...initiative.history, event(command, timestamp, { actorRole: 'main', laneId: lane.id, workItemId: workItem.id })],
    };
    return plan(replaceInitiative(registry, next, timestamp), {
      initiativeId: initiative.id,
      laneId: lane.id,
      workItemId: workItem.id,
      state: 'active',
      hostAction: {
        kind: lane.bridgeAgentId ? 'sync-agent-bridge-delivery' : 'send-work-item',
        host: lane.host,
        threadId: lane.threadId,
        hostCapabilities: lane.hostCapabilities,
        modelBinding: lane.modelBinding,
        bridgeAgentId: lane.bridgeAgentId,
        worktree: lane.worktree,
        actionId: dispatch.actionId,
        attemptKey: dispatch.attemptKey,
        interrupt: false,
        workItem: activeItem,
      },
      reason: 'FIFO head admitted; host adapter may send it to the idle executor thread',
    });
  }

  if (command === 'report') {
    requireExecutor(input, lane);
    const workItem = workItemById(initiative, input);
    if (lane.activeWorkItemId !== workItem.id || !['active', 'awaiting-decision'].includes(lane.state)) {
      throw new Error('executor may report only the lane active work item');
    }
    assertRevision(input, initiative, workItem);
    const reportStatus = requireText(input, 'reportStatus', 64);
    if (!REPORT_STATUSES.has(reportStatus)) throw new Error(`reportStatus must be one of: ${[...REPORT_STATUSES].join(', ')}`);
    const changedPaths = pathList(input, 'changedPaths');
    const outsideOwnership = changedPaths.filter((changedPath) => !workItem.ownedPaths.some((ownedPath) => pathWithin(changedPath, ownedPath)));
    if (outsideOwnership.length > 0) throw new Error(`changedPaths exceed ownedPaths: ${outsideOwnership.join(', ')}`);
    const forbidden = changedPaths.filter((changedPath) => workItem.forbiddenPaths.some((forbiddenPath) => pathWithin(changedPath, forbiddenPath)));
    if (forbidden.length > 0) throw new Error(`changedPaths include forbiddenPaths: ${forbidden.join(', ')}`);
    const receipt = {
      status: reportStatus,
      at: timestamp,
      summary: requireText(input, 'summary', 1024),
      changedPaths,
      evidence: textList(input, 'evidence', { required: reportStatus === 'completed' }),
      risks: textList(input, 'risks'),
      decisionNeeded: reportStatus === 'needs-decision' ? requireText(input, 'decisionNeeded', 1024) : '',
      ...(isText(input.sourceActionId) ? { sourceActionId: requireText(input, 'sourceActionId', 128) } : {}),
      ...(isText(input.sourceReportId) ? { sourceReportId: requireText(input, 'sourceReportId', 128) } : {}),
    };
    const state = reportStatus === 'completed'
      ? 'completed-pending-review'
      : reportStatus === 'blocked' ? 'blocked-pending-review' : 'awaiting-decision';
    const laneState = reportStatus === 'needs-decision' ? 'awaiting-decision' : 'awaiting-review';
    const reportedItem = {
      ...workItem,
      state,
      finishedAt: reportStatus === 'needs-decision' ? '' : timestamp,
      receipts: [...workItem.receipts, receipt],
    };
    const reportedLane = { ...lane, state: laneState };
    const next = {
      ...initiative,
      lanes: initiative.lanes.map((candidate) => candidate.id === lane.id ? reportedLane : candidate),
      workItems: initiative.workItems.map((candidate) => candidate.id === workItem.id ? reportedItem : candidate),
      history: [...initiative.history, event(command, timestamp, { actorRole: 'executor', laneId: lane.id, workItemId: workItem.id, reportStatus })],
    };
    return plan(replaceInitiative(registry, next, timestamp), {
      initiativeId: initiative.id,
      laneId: lane.id,
      workItemId: workItem.id,
      state,
      hostAction: {
        kind: reportStatus === 'needs-decision' ? 'request-main-decision' : 'request-main-review',
        host: initiative.main.host,
        threadId: initiative.main.threadId,
        interrupt: false,
        receipt,
      },
      reason: reportStatus === 'needs-decision' ? 'executor paused for a main-thread decision' : 'executor result recorded; lane remains closed until main-thread review',
    });
  }

  if (command === 'decide') {
    requireMain(input, initiative);
    const workItem = workItemById(initiative, input);
    if (lane.state !== 'awaiting-decision' || lane.activeWorkItemId !== workItem.id || workItem.state !== 'awaiting-decision') {
      throw new Error('decision applies only to the lane awaiting-decision work item');
    }
    assertRevision(input, initiative, workItem);
    const decision = requireText(input, 'decision', 1024);
    const resumedItem = { ...workItem, state: 'active', receipts: [...workItem.receipts, { status: 'decision', at: timestamp, decision }] };
    const resumedLane = { ...lane, state: 'active' };
    const next = {
      ...initiative,
      lanes: initiative.lanes.map((candidate) => candidate.id === lane.id ? resumedLane : candidate),
      workItems: initiative.workItems.map((candidate) => candidate.id === workItem.id ? resumedItem : candidate),
      history: [...initiative.history, event(command, timestamp, { actorRole: 'main', laneId: lane.id, workItemId: workItem.id })],
    };
    return plan(replaceInitiative(registry, next, timestamp), {
      initiativeId: initiative.id,
      laneId: lane.id,
      workItemId: workItem.id,
      state: 'active',
      hostAction: { kind: lane.bridgeAgentId ? 'sync-agent-bridge-decision' : 'send-decision', host: lane.host, threadId: lane.threadId, interrupt: false, decision },
      reason: 'main-thread decision recorded; executor may resume the same active work item',
    });
  }

  if (command === 'accept' || command === 'reject') {
    requireMain(input, initiative);
    const workItem = workItemById(initiative, input);
    if (lane.state !== 'awaiting-review' || lane.activeWorkItemId !== workItem.id) {
      throw new Error(`${command} applies only to the lane awaiting-review work item`);
    }
    assertRevision(input, initiative, workItem);
    if (command === 'accept' && workItem.state !== 'completed-pending-review') {
      throw new Error('only a completed-pending-review work item can be accepted');
    }
    if (!['completed-pending-review', 'blocked-pending-review'].includes(workItem.state)) {
      throw new Error(`work item state ${workItem.state} cannot be reviewed`);
    }
    const review = requireText(input, 'review', 1024);
    const finalState = command === 'accept' ? 'accepted' : 'rejected';
    const reviewedItem = {
      ...workItem,
      state: finalState,
      receipts: [...workItem.receipts, { status: finalState, at: timestamp, review, evidence: textList(input, 'evidence', { required: command === 'accept' }) }],
    };
    const idleLane = { ...lane, state: 'idle', activeWorkItemId: '' };
    const next = {
      ...initiative,
      lanes: initiative.lanes.map((candidate) => candidate.id === lane.id ? idleLane : candidate),
      workItems: initiative.workItems.map((candidate) => candidate.id === workItem.id ? reviewedItem : candidate),
      history: [...initiative.history, event(command, timestamp, { actorRole: 'main', laneId: lane.id, workItemId: workItem.id })],
    };
    return plan(replaceInitiative(registry, next, timestamp), {
      initiativeId: initiative.id,
      laneId: lane.id,
      workItemId: workItem.id,
      state: finalState,
      hostAction: { kind: lane.bridgeAgentId ? 'sync-agent-bridge-review' : 'send-review-result', host: lane.host, threadId: lane.threadId, interrupt: false, outcome: finalState, review },
      reason: `${finalState}; lane is idle and the next queued item still requires explicit dispatch`,
    });
  }

  throw new Error(`unsupported agent thread command: ${command}`);
}
