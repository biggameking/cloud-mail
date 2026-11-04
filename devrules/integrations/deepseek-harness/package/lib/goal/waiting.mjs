import {
  GOAL_SCHEMA_VERSION,
  nonNegativeInteger,
  optionalGoalText,
  requiredGoalText,
} from './contract.mjs';

const WAKE_SOURCES = new Set(['user', 'external', 'deadline']);

function requireGoal(state) {
  if (!state.goal) throw new Error('no goal exists');
  return state.goal;
}

function eventAt(state, value, kind) {
  const goal = requireGoal(state);
  const requested = nonNegativeInteger(value, 'at');
  const at = Math.max(requested, goal.updatedAt + 1);
  if (!Number.isSafeInteger(at)) throw new Error(`${kind} timestamp overflowed`);
  return at;
}

function waitTicket(waiting) {
  return waiting ? {
    goalId: waiting.goalId,
    waitId: waiting.waitId,
    sequence: waiting.sequence,
    branchEpoch: waiting.branchEpoch,
    sessionGeneration: waiting.sessionGeneration,
    sessionId: waiting.sessionId,
    ownerId: waiting.ownerId,
  } : null;
}

function canonicalWaitTicket(value, name = 'waitTicket') {
  return {
    goalId: requiredGoalText(value?.goalId, `${name}.goalId`, 200),
    waitId: requiredGoalText(value?.waitId, `${name}.waitId`, 300),
    sequence: nonNegativeInteger(value?.sequence, `${name}.sequence`),
    branchEpoch: nonNegativeInteger(value?.branchEpoch, `${name}.branchEpoch`),
    sessionGeneration: nonNegativeInteger(value?.sessionGeneration, `${name}.sessionGeneration`),
    sessionId: requiredGoalText(value?.sessionId, `${name}.sessionId`, 300),
    ownerId: requiredGoalText(value?.ownerId, `${name}.ownerId`, 300),
  };
}

export function currentGoalWaitTicket(state) {
  return waitTicket(state.waiting);
}

export function waitTicketIsCurrent(state, observed) {
  if (!state.waiting || !observed || state.goal?.status !== 'active') return false;
  let canonical;
  try {
    canonical = canonicalWaitTicket(observed, 'observed');
  } catch {
    return false;
  }
  return JSON.stringify(canonical) === JSON.stringify(waitTicket(state.waiting))
    && canonical.branchEpoch === state.branchEpoch
    && canonical.sessionGeneration === state.sessionGeneration
    && canonical.sessionId === state.sessionId;
}

export function createGoalSessionGenerationEvent(state, { sessionId, reason, at }) {
  const goal = requireGoal(state);
  if (goal.status !== 'active') throw new Error(`cannot bind a session while goal is ${goal.status}`);
  const normalizedSessionId = requiredGoalText(sessionId, 'sessionId', 300);
  const replaced = Boolean(state.sessionId && state.sessionId !== normalizedSessionId);
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    kind: 'goal_session_generation_changed',
    goalId: goal.id,
    previousSessionId: state.sessionId,
    sessionId: normalizedSessionId,
    sessionGeneration: state.sessionGeneration + 1,
    replaced,
    reason: requiredGoalText(reason, 'reason', 300),
    at: eventAt(state, at, 'goal_session_generation_changed'),
  };
}

export function createGoalWaitStartedEvent(state, {
  waitId,
  reason,
  deadlineAt,
  ownerId,
  sessionId,
  at,
}) {
  const goal = requireGoal(state);
  if (goal.status !== 'active') throw new Error(`cannot wait while goal is ${goal.status}`);
  if (state.waiting) throw new Error('goal already has an active external wait');
  if (state.managedRun && ['running', 'cancelling'].includes(state.managedRun.status)) {
    throw new Error('cannot start an external wait while a managed run is active');
  }
  if (!state.sessionId || state.sessionId !== sessionId) throw new Error('external wait requires the current bound session');
  const startedAt = nonNegativeInteger(at, 'at');
  const eventTimestamp = eventAt(state, at, 'goal_wait_started');
  const absoluteDeadline = nonNegativeInteger(deadlineAt, 'deadlineAt');
  if (absoluteDeadline < startedAt) throw new Error('deadlineAt must be an absolute timestamp at or after the wait start');
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    kind: 'goal_wait_started',
    goalId: goal.id,
    waiting: {
      goalId: goal.id,
      waitId: requiredGoalText(waitId, 'waitId', 300),
      sequence: state.nextWaitSequence,
      reason: requiredGoalText(reason, 'reason', 1000),
      deadlineAt: absoluteDeadline,
      ownerId: requiredGoalText(ownerId, 'ownerId', 300),
      sessionId: state.sessionId,
      sessionGeneration: state.sessionGeneration,
      branchEpoch: state.branchEpoch,
      startedAt,
    },
    at: eventTimestamp,
  };
}

export function createGoalWakeEvent(state, {
  observed,
  source,
  ownerId = '',
  sessionId,
  leafId = '',
  at,
}) {
  const goal = requireGoal(state);
  if (goal.status !== 'active') throw new Error(`cannot wake while goal is ${goal.status}`);
  if (!WAKE_SOURCES.has(source)) throw new Error(`unsupported goal wake source: ${source}`);
  if (!waitTicketIsCurrent(state, observed)) throw new Error('stale or unknown goal wait ticket');
  if (source !== 'user' && ownerId !== state.waiting.ownerId) throw new Error('goal wake ownership mismatch');
  if (sessionId !== state.sessionId) throw new Error('goal wake session mismatch');
  const observedAt = nonNegativeInteger(at, 'at');
  const wakeAt = eventAt(state, at, 'goal_wait_woken');
  if (source === 'deadline' && observedAt < state.waiting.deadlineAt) throw new Error('goal wait deadline is not due');
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    kind: 'goal_wait_woken',
    goalId: goal.id,
    waitTicket: waitTicket(state.waiting),
    source,
    ownerId: source === 'user' ? '' : state.waiting.ownerId,
    observedAt,
    ticket: {
      goalId: goal.id,
      branchEpoch: state.branchEpoch,
      sessionGeneration: state.sessionGeneration,
      sequence: state.nextContinuationSequence,
      sessionId: state.sessionId,
      leafId: optionalGoalText(leafId, 'leafId', 300),
    },
    at: wakeAt,
  };
}

function sameCanonical(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function applyGoalWaitingEvent(state, event) {
  if (!['goal_session_generation_changed', 'goal_wait_started', 'goal_wait_woken'].includes(event.kind)) return false;
  const goal = requireGoal(state);
  if (goal.id !== event.goalId) throw new Error(`${event.kind} goal id mismatch`);
  if (event.at <= goal.updatedAt) throw new Error(`${event.kind} timestamp must advance goal.updatedAt`);

  if (event.kind === 'goal_session_generation_changed') {
    const sessionId = requiredGoalText(event.sessionId, 'event.sessionId', 300);
    const reason = requiredGoalText(event.reason, 'event.reason', 300);
    const replaced = Boolean(state.sessionId && state.sessionId !== sessionId);
    if (
      event.previousSessionId !== state.sessionId
      || event.sessionGeneration !== state.sessionGeneration + 1
      || event.replaced !== replaced
    ) throw new Error('session generation event is stale or non-canonical');
    state.sessionId = sessionId;
    state.sessionGeneration = nonNegativeInteger(event.sessionGeneration, 'event.sessionGeneration');
    state.continuation = null;
    if (replaced) {
      goal.status = 'paused';
      state.waiting = null;
    } else if (state.waiting) {
      state.waiting.sessionId = sessionId;
      state.waiting.sessionGeneration = state.sessionGeneration;
    }
    if (state.managedRun && ['running', 'cancelling'].includes(state.managedRun.status)) {
      state.managedRun = {
        ...state.managedRun,
        status: 'error',
        error: `session generation changed: ${reason}`,
        updatedAt: event.at,
      };
    }
    goal.updatedAt = event.at;
    return true;
  }

  if (event.kind === 'goal_wait_started') {
    if (goal.status !== 'active' || state.waiting) throw new Error('cannot replay an external wait in current goal state');
    const waiting = event.waiting;
    const canonical = {
      goalId: goal.id,
      waitId: requiredGoalText(waiting?.waitId, 'event.waiting.waitId', 300),
      sequence: state.nextWaitSequence,
      reason: requiredGoalText(waiting?.reason, 'event.waiting.reason', 1000),
      deadlineAt: nonNegativeInteger(waiting?.deadlineAt, 'event.waiting.deadlineAt'),
      ownerId: requiredGoalText(waiting?.ownerId, 'event.waiting.ownerId', 300),
      sessionId: requiredGoalText(waiting?.sessionId, 'event.waiting.sessionId', 300),
      sessionGeneration: state.sessionGeneration,
      branchEpoch: state.branchEpoch,
      startedAt: nonNegativeInteger(waiting?.startedAt, 'event.waiting.startedAt'),
    };
    if (canonical.sessionId !== state.sessionId) throw new Error('external wait session is stale');
    if (canonical.startedAt > event.at || canonical.deadlineAt < canonical.startedAt) {
      throw new Error('external wait absolute timestamps are non-canonical');
    }
    if (!sameCanonical(waiting, canonical)) throw new Error('external wait event is non-canonical');
    state.waiting = canonical;
    state.nextWaitSequence += 1;
    state.continuation = null;
    goal.updatedAt = event.at;
    return true;
  }

  if (!waitTicketIsCurrent(state, event.waitTicket)) throw new Error('cannot replay a stale goal wake');
  if (!WAKE_SOURCES.has(event.source)) throw new Error('goal wake source is invalid');
  if (event.source !== 'user' && event.ownerId !== state.waiting.ownerId) throw new Error('goal wake ownership mismatch');
  if (event.source === 'user' && event.ownerId !== '') throw new Error('user wake must not persist an owner credential');
  const observedAt = nonNegativeInteger(event.observedAt, 'event.observedAt');
  if (observedAt > event.at) throw new Error('goal wake observedAt exceeds event ordering time');
  if (event.source === 'deadline' && observedAt < state.waiting.deadlineAt) throw new Error('goal wait deadline is not due');
  const ticket = {
    goalId: requiredGoalText(event.ticket?.goalId, 'event.ticket.goalId', 200),
    branchEpoch: nonNegativeInteger(event.ticket?.branchEpoch, 'event.ticket.branchEpoch'),
    sessionGeneration: nonNegativeInteger(event.ticket?.sessionGeneration, 'event.ticket.sessionGeneration'),
    sequence: nonNegativeInteger(event.ticket?.sequence, 'event.ticket.sequence'),
    sessionId: requiredGoalText(event.ticket?.sessionId, 'event.ticket.sessionId', 300),
    leafId: optionalGoalText(event.ticket?.leafId, 'event.ticket.leafId', 300),
  };
  if (
    ticket.goalId !== goal.id
    || ticket.branchEpoch !== state.branchEpoch
    || ticket.sessionGeneration !== state.sessionGeneration
    || ticket.sequence !== state.nextContinuationSequence
    || ticket.sessionId !== state.sessionId
    || state.continuation
  ) throw new Error('goal wake continuation ticket is stale or non-canonical');
  state.waiting = null;
  state.continuation = ticket;
  state.nextContinuationSequence += 1;
  goal.updatedAt = event.at;
  return true;
}
