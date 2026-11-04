import {
  AGENT_BRIDGE_CLAIM_LEASE_MS,
  AGENT_BRIDGE_LEASE_MS,
  agentHandleMatches,
  bridgeAbsolutePath,
  bridgeActualEffects,
  bridgeCapabilities,
  bridgeFingerprint,
  bridgeGitSha,
  bridgeIdentifier,
  bridgeRepoPaths,
  bridgeReportStatus,
  bridgeSemanticRole,
  bridgeStringList,
  bridgeText,
  deliveryIdentity,
  normalizeBridgeMaxEffect,
  validAgentBridgeState,
} from './agent-bridge-contract.mjs';

function timestampAfter(now, milliseconds) {
  return new Date(now.getTime() + milliseconds).toISOString();
}

function event(command, at, fields = {}) {
  return { command, at, ...fields };
}

function result(state, fields = {}) {
  return { status: 'planned', mutates: true, state, ...fields };
}

function agentById(state, value) {
  const agentId = bridgeIdentifier(value, 'agentId');
  const agent = state.agents.find((candidate) => candidate.id === agentId);
  if (!agent) throw new Error(`agent not found: ${agentId}`);
  return agent;
}

function deliveryById(state, value) {
  const actionId = bridgeIdentifier(value, 'actionId');
  const delivery = state.deliveries.find((candidate) => candidate.actionId === actionId);
  if (!delivery) throw new Error(`delivery not found: ${actionId}`);
  return delivery;
}

function authenticatedAgent(state, input, now, { allowExpired = false } = {}) {
  const agent = agentById(state, input.agentId);
  if (agent.state !== 'active') throw new Error(`agent is ${agent.state}`);
  if (!agentHandleMatches(input.agentHandle, agent.handleHash)) throw new Error('agent handle is invalid');
  if (!allowExpired && Date.parse(agent.leaseExpiresAt) <= now.getTime()) throw new Error('agent lease has expired; heartbeat is required');
  return agent;
}

function replaceAgent(state, agent, at, command) {
  return {
    ...state,
    updatedAt: at,
    agents: state.agents.map((candidate) => candidate.id === agent.id ? agent : candidate),
    history: [...state.history, event(command, at, { agentId: agent.id })],
  };
}

function replaceDelivery(state, delivery, at, command, fields = {}) {
  return {
    ...state,
    updatedAt: at,
    deliveries: state.deliveries.map((candidate) => candidate.actionId === delivery.actionId ? delivery : candidate),
    history: [...state.history, event(command, at, { actionId: delivery.actionId, ...fields })],
  };
}

function recoverExpiredClaims(state, now) {
  const at = now.toISOString();
  const recovered = [];
  const deliveries = state.deliveries.map((delivery) => {
    if (delivery.state !== 'claimed' || Date.parse(delivery.claimExpiresAt) > now.getTime()) return delivery;
    recovered.push(delivery.actionId);
    return { ...delivery, state: 'pending', claimedAt: '', claimExpiresAt: '' };
  });
  if (recovered.length === 0) return { state, recovered };
  return {
    state: {
      ...state,
      updatedAt: at,
      deliveries,
      history: [...state.history, ...recovered.map((actionId) => event('recover', at, { actionId, reason: 'claim lease expired' }))],
    },
    recovered,
  };
}

function identityMatches(agent, delivery) {
  return agent.repo === delivery.repo
    && agent.worktree === delivery.worktree
    && agent.baseSha === delivery.baseSha;
}

function pathWithin(candidate, boundary) {
  return candidate === boundary || candidate.startsWith(`${boundary}/`);
}

function validateReport(delivery, input) {
  const changedPaths = bridgeRepoPaths(input.changedPaths || [], 'changedPaths');
  const outside = changedPaths.filter((changedPath) => !delivery.ownedPaths.some((ownedPath) => pathWithin(changedPath, ownedPath)));
  if (outside.length > 0) throw new Error(`changedPaths exceed ownedPaths: ${outside.join(', ')}`);
  const forbidden = changedPaths.filter((changedPath) => delivery.forbiddenPaths.some((blocked) => pathWithin(changedPath, blocked)));
  if (forbidden.length > 0) throw new Error(`changedPaths include forbiddenPaths: ${forbidden.join(', ')}`);
  const actualEffects = bridgeActualEffects(input.actualEffects);
  const allowedEffects = delivery.maxEffect === 'local-read'
    ? new Set(['local-read'])
    : delivery.maxEffect === 'provider-read'
      ? new Set(['local-read', 'provider-read'])
      : new Set(['local-read', 'local-write']);
  const disallowedEffects = actualEffects.filter((effect) => !allowedEffects.has(effect));
  if (disallowedEffects.length > 0) throw new Error(`actualEffects exceed maxEffect: ${disallowedEffects.join(', ')}`);
  if (delivery.maxEffect !== 'task-scoped-local-write' && changedPaths.length > 0) {
    throw new Error(`${delivery.maxEffect} delivery cannot report changed paths`);
  }
  return {
    id: bridgeIdentifier(input.reportId, 'reportId'),
    status: bridgeReportStatus(input.reportStatus),
    summary: bridgeText(input.summary, 'summary', 2048),
    changedPaths,
    actualEffects,
    evidence: bridgeStringList(input.evidence || [], 'evidence', { required: input.reportStatus === 'completed' }),
    risks: bridgeStringList(input.risks || [], 'risks'),
    decisionNeeded: input.reportStatus === 'needs-decision' ? bridgeText(input.decisionNeeded, 'decisionNeeded', 2048) : '',
  };
}

export function planAgentBridgeMutation(state, command, input = {}, {
  now = new Date(),
  governanceAuthorized = false,
  registrationHandleHash = '',
} = {}) {
  if (!validAgentBridgeState(state)) throw new Error('agent bridge state schema is invalid');
  const at = now.toISOString();

  if (command === 'register') {
    const agentId = bridgeIdentifier(input.agentId, 'agentId');
    if (state.agents.some((agent) => agent.id === agentId)) throw new Error(`agent already exists: ${agentId}`);
    if (!/^[a-f0-9]{64}$/u.test(registrationHandleHash)) throw new Error('registration handle hash is required');
    const agent = {
      id: agentId,
      surface: bridgeText(input.surface, 'surface', 128),
      semanticRole: bridgeSemanticRole(input.semanticRole),
      repo: bridgeAbsolutePath(input.repo, 'repo'),
      worktree: bridgeAbsolutePath(input.worktree, 'worktree'),
      baseSha: bridgeGitSha(input.baseSha),
      threadRef: bridgeText(input.threadRef, 'threadRef', 256),
      capabilities: bridgeCapabilities(input.capabilities),
      handleHash: registrationHandleHash,
      state: 'active',
      registeredAt: at,
      lastHeartbeatAt: at,
      leaseExpiresAt: timestampAfter(now, AGENT_BRIDGE_LEASE_MS),
    };
    return result({
      ...state,
      updatedAt: at,
      agents: [...state.agents, agent],
      history: [...state.history, event(command, at, { agentId })],
    }, { agentId, reason: 'agent registered with a private handle and renewable lease' });
  }

  if (command === 'heartbeat') {
    const agent = authenticatedAgent(state, input, now, { allowExpired: true });
    if (!agent.capabilities.heartbeat) throw new Error('agent does not expose heartbeat capability');
    const refreshed = { ...agent, lastHeartbeatAt: at, leaseExpiresAt: timestampAfter(now, AGENT_BRIDGE_LEASE_MS) };
    return result(replaceAgent(state, refreshed, at, command), { agentId: agent.id, reason: 'agent lease refreshed' });
  }

  if (command === 'unregister') {
    const agent = authenticatedAgent(state, input, now, { allowExpired: true });
    const open = state.deliveries.filter((delivery) => delivery.targetAgentId === agent.id && !['accepted', 'rejected'].includes(delivery.state));
    if (open.length > 0) throw new Error(`agent has ${open.length} unfinished deliveries`);
    return result(replaceAgent(state, { ...agent, state: 'retired' }, at, command), { agentId: agent.id, reason: 'agent retired' });
  }

  if (command === 'enqueue') {
    if (!governanceAuthorized) throw new Error('enqueue requires agent-thread governance authority');
    const target = agentById(state, input.targetAgentId);
    if (target.state !== 'active') throw new Error(`target agent is ${target.state}`);
    const immutable = {
      actionId: bridgeIdentifier(input.actionId, 'actionId'),
      attemptKey: bridgeText(input.attemptKey, 'attemptKey', 256),
      initiativeId: bridgeIdentifier(input.initiativeId, 'initiativeId'),
      laneId: bridgeIdentifier(input.laneId, 'laneId'),
      workItemId: bridgeIdentifier(input.workItemId, 'workItemId'),
      targetAgentId: target.id,
      repo: bridgeAbsolutePath(input.repo, 'repo'),
      worktree: bridgeAbsolutePath(input.worktree, 'worktree'),
      baseSha: bridgeGitSha(input.baseSha),
      maxEffect: normalizeBridgeMaxEffect(input.maxEffect),
      ownedPaths: bridgeRepoPaths(input.ownedPaths, 'ownedPaths', { required: true }),
      forbiddenPaths: bridgeRepoPaths(input.forbiddenPaths || [], 'forbiddenPaths'),
      payload: structuredClone(input.payload || {}),
    };
    if (!identityMatches(target, immutable)) throw new Error('delivery repo/worktree/baseSha do not match target agent binding');
    const fingerprint = bridgeFingerprint(immutable);
    const existing = state.deliveries.find((delivery) => delivery.actionId === immutable.actionId);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new Error(`actionId conflicts with an existing delivery: ${immutable.actionId}`);
      return result(state, { status: 'current', mutates: false, actionId: immutable.actionId, delivery: existing, reason: 'idempotent delivery already exists' });
    }
    const delivery = {
      ...immutable,
      sequence: state.nextSequence,
      fingerprint,
      state: 'pending',
      deliveryAttempts: 0,
      createdAt: at,
      claimedAt: '',
      claimExpiresAt: '',
      ackedAt: '',
      reportedAt: '',
      reviewedAt: '',
      report: null,
      reports: [],
      continuations: [],
      review: null,
    };
    return result({
      ...state,
      updatedAt: at,
      nextSequence: state.nextSequence + 1,
      deliveries: [...state.deliveries, delivery],
      history: [...state.history, event(command, at, { actionId: delivery.actionId, targetAgentId: target.id })],
    }, { actionId: delivery.actionId, delivery, reason: 'delivery queued; target must explicitly claim it' });
  }

  if (command === 'recover') {
    if (!governanceAuthorized) throw new Error('recover requires agent-thread governance authority');
    const recovered = recoverExpiredClaims(state, now);
    return result(recovered.state, {
      mutates: recovered.recovered.length > 0,
      status: recovered.recovered.length > 0 ? 'planned' : 'current',
      recovered: recovered.recovered,
      reason: recovered.recovered.length > 0 ? 'expired claims returned to pending' : 'no expired claims',
    });
  }

  if (command === 'claim') {
    const agent = authenticatedAgent(state, input, now);
    if (!agent.capabilities.pull) throw new Error('agent does not expose pull delivery');
    const recovered = recoverExpiredClaims(state, now);
    const pending = recovered.state.deliveries
      .filter((delivery) => delivery.targetAgentId === agent.id && delivery.state === 'pending')
      .sort((left, right) => left.sequence - right.sequence);
    const delivery = input.actionId
      ? pending.find((candidate) => candidate.actionId === bridgeIdentifier(input.actionId, 'actionId'))
      : pending[0];
    if (!delivery) {
      return result(recovered.state, {
        status: recovered.recovered.length > 0 ? 'planned' : 'waiting',
        mutates: recovered.recovered.length > 0,
        agentId: agent.id,
        recovered: recovered.recovered,
        reason: 'no pending delivery is available',
      });
    }
    if (!identityMatches(agent, delivery)) throw new Error('agent binding changed since delivery was queued');
    const claimed = {
      ...delivery,
      state: 'claimed',
      deliveryAttempts: delivery.deliveryAttempts + 1,
      claimedAt: at,
      claimExpiresAt: timestampAfter(now, AGENT_BRIDGE_CLAIM_LEASE_MS),
    };
    return result(replaceDelivery(recovered.state, claimed, at, command, { agentId: agent.id }), {
      agentId: agent.id,
      actionId: claimed.actionId,
      delivery: claimed,
      recovered: recovered.recovered,
      reason: 'delivery claimed; acknowledgement is still required',
    });
  }

  if (command === 'ack') {
    const agent = authenticatedAgent(state, input, now);
    if (!agent.capabilities.acknowledge) throw new Error('agent does not expose acknowledgement');
    const delivery = deliveryById(state, input.actionId);
    if (delivery.targetAgentId !== agent.id) throw new Error('agent does not own this delivery');
    if (['acked', 'reported', 'accepted', 'rejected'].includes(delivery.state)) {
      return result(state, { status: 'current', mutates: false, agentId: agent.id, actionId: delivery.actionId, delivery, reason: 'delivery already acknowledged' });
    }
    if (delivery.state !== 'claimed') throw new Error(`delivery is ${delivery.state}; claim it before acknowledgement`);
    const acked = { ...delivery, state: 'acked', ackedAt: at, claimExpiresAt: '' };
    return result(replaceDelivery(state, acked, at, command, { agentId: agent.id }), {
      agentId: agent.id,
      actionId: acked.actionId,
      delivery: acked,
      reason: 'delivery acknowledged; completion report remains separate',
    });
  }

  if (command === 'report') {
    const agent = authenticatedAgent(state, input, now);
    if (!agent.capabilities.report) throw new Error('agent does not expose completion reports');
    const delivery = deliveryById(state, input.actionId);
    if (delivery.targetAgentId !== agent.id) throw new Error('agent does not own this delivery');
    const report = validateReport(delivery, input);
    const reportFingerprint = bridgeFingerprint(report);
    const existingReport = delivery.reports.find((candidate) => candidate.id === report.id);
    if (existingReport) {
      if (existingReport.fingerprint !== reportFingerprint) throw new Error(`reportId conflicts with the existing report for ${delivery.actionId}`);
      return result(state, { status: 'current', mutates: false, actionId: delivery.actionId, delivery, report: existingReport, reason: 'idempotent report already recorded' });
    }
    if (delivery.state !== 'acked') throw new Error(`delivery is ${delivery.state}; acknowledge it before reporting completion`);
    const recordedReport = { ...report, fingerprint: reportFingerprint };
    const reported = {
      ...delivery,
      state: 'reported',
      reportedAt: at,
      report: recordedReport,
      reports: [...delivery.reports, recordedReport],
    };
    return result(replaceDelivery(state, reported, at, command, { agentId: agent.id, reportId: report.id }), {
      agentId: agent.id,
      actionId: reported.actionId,
      delivery: reported,
      report: recordedReport,
      reason: 'completion report recorded; only governance may review it',
    });
  }

  if (command === 'resume') {
    if (!governanceAuthorized) throw new Error('resume requires agent-thread governance authority');
    const delivery = deliveryById(state, input.actionId);
    const latestReport = delivery.reports.at(-1);
    if (delivery.state !== 'reported' || latestReport?.status !== 'needs-decision') {
      throw new Error('resume requires the latest report to need a decision');
    }
    const continuation = {
      id: bridgeIdentifier(input.continuationId, 'continuationId'),
      kind: 'decision',
      decision: bridgeText(input.decision, 'decision', 2048),
      createdAt: at,
    };
    const existing = delivery.continuations.find((candidate) => candidate.id === continuation.id);
    if (existing) {
      if (bridgeFingerprint(existing) !== bridgeFingerprint(continuation)) throw new Error(`continuationId conflicts: ${continuation.id}`);
      return result(state, { status: 'current', mutates: false, actionId: delivery.actionId, delivery, reason: 'idempotent continuation already recorded' });
    }
    const resumed = {
      ...delivery,
      state: 'pending',
      claimedAt: '',
      claimExpiresAt: '',
      ackedAt: '',
      continuations: [...delivery.continuations, continuation],
    };
    return result(replaceDelivery(state, resumed, at, command, { continuationId: continuation.id }), {
      actionId: resumed.actionId,
      delivery: resumed,
      reason: 'main decision queued for the same work item; target must claim and acknowledge it',
    });
  }

  if (command === 'review') {
    if (!governanceAuthorized) throw new Error('review requires agent-thread governance authority');
    const delivery = deliveryById(state, input.actionId);
    const outcome = bridgeText(input.outcome, 'outcome', 32);
    if (!['accepted', 'rejected'].includes(outcome)) throw new Error('outcome must be accepted or rejected');
    const review = {
      outcome,
      summary: bridgeText(input.summary, 'summary', 2048),
      evidence: bridgeStringList(input.evidence || [], 'evidence', { required: true }),
    };
    const fingerprint = bridgeFingerprint(review);
    if (['accepted', 'rejected'].includes(delivery.state)) {
      if (delivery.review?.fingerprint !== fingerprint) throw new Error(`review conflicts with finalized delivery: ${delivery.actionId}`);
      return result(state, { status: 'current', mutates: false, actionId: delivery.actionId, delivery, reason: 'idempotent review already recorded' });
    }
    const latestReport = delivery.reports.at(-1);
    if (delivery.state !== 'reported' || !['completed', 'blocked'].includes(latestReport?.status)) {
      throw new Error('a completed or blocked report is required before review');
    }
    const reviewed = { ...delivery, state: outcome, reviewedAt: at, review: { ...review, fingerprint } };
    return result(replaceDelivery(state, reviewed, at, command, { outcome }), {
      actionId: reviewed.actionId,
      delivery: reviewed,
      reason: `governance ${outcome} the delivery`,
    });
  }

  throw new Error(`unsupported agent bridge command: ${command}`);
}

export function bridgeDeliveryFingerprint(input) {
  return bridgeFingerprint(deliveryIdentity(input));
}
