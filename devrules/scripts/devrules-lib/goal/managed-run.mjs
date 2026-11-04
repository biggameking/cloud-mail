import {
  GOAL_SCHEMA_VERSION,
  nonNegativeInteger,
  optionalGoalText,
  requiredGoalText,
} from './contract.mjs';

const ACTIVE_RUN_STATUSES = new Set(['running', 'cancelling']);
const RUN_STATES = new Set(['running', 'cancelling', 'succeeded']);

function requireGoal(state) {
  if (!state.goal) throw new Error('no goal exists');
  return state.goal;
}

function eventAt(state, value, kind, { allowCompleted = false } = {}) {
  const goal = requireGoal(state);
  if (!allowCompleted && goal.status !== 'active') throw new Error(`cannot ${kind} while goal is ${goal.status}`);
  const requested = nonNegativeInteger(value, 'at');
  const at = Math.max(requested, goal.updatedAt + 1);
  if (!Number.isSafeInteger(at)) throw new Error(`${kind} timestamp overflowed`);
  return at;
}

function currentRun(state, runId, sessionGeneration) {
  const run = state.managedRun;
  if (!run || run.id !== runId) throw new Error('stale or unknown managed run');
  if (run.sessionGeneration !== sessionGeneration || sessionGeneration !== state.sessionGeneration) {
    throw new Error('managed run session generation is stale');
  }
  return run;
}

export function managedRunIsActive(state) {
  return Boolean(state.managedRun && ACTIVE_RUN_STATUSES.has(state.managedRun.status));
}

export function createManagedRunPolicyEvent(state, { enabled, source = 'user', at }) {
  const goal = requireGoal(state);
  if (goal.status === 'complete') throw new Error('a completed goal cannot change managed-run policy');
  if (source !== 'user') throw new Error('only the user may change managed-run policy');
  if (!enabled && managedRunIsActive(state)) throw new Error('cancel the active managed run before disabling managed-run');
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    kind: 'managed_run_policy_changed',
    goalId: goal.id,
    enabled: Boolean(enabled),
    source,
    at: eventAt(state, at, 'change managed-run policy'),
  };
}

export function createManagedRunStartedEvent(state, { runId, adapterId, sessionGeneration, at }) {
  const goal = requireGoal(state);
  if (!state.managedRunEnabled) throw new Error('managed-run is disabled; the user must enable it first');
  if (managedRunIsActive(state)) throw new Error(`managed run collision with ${state.managedRun.id}`);
  if (state.waiting) throw new Error('cannot start a managed run while the goal is waiting');
  if (sessionGeneration !== state.sessionGeneration) throw new Error('managed run session generation is stale');
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    kind: 'managed_run_started',
    goalId: goal.id,
    run: {
      id: requiredGoalText(runId, 'runId', 300),
      adapterId: requiredGoalText(adapterId, 'adapterId', 300),
      sessionGeneration,
      status: 'running',
      summary: '',
      error: '',
    },
    at: eventAt(state, at, 'start a managed run'),
  };
}

export function createManagedRunStateEvent(state, { runId, sessionGeneration, status, summary = '', at }) {
  const run = currentRun(state, runId, sessionGeneration);
  if (!ACTIVE_RUN_STATUSES.has(run.status)) throw new Error(`managed run is already ${run.status}`);
  if (!RUN_STATES.has(status)) throw new Error(`unsupported managed run state: ${status}`);
  if (run.status === 'cancelling' && status === 'running') throw new Error('a cancelling managed run cannot return to running');
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    kind: 'managed_run_state',
    goalId: state.goal.id,
    runId: run.id,
    sessionGeneration,
    status,
    summary: optionalGoalText(summary, 'summary', 1000),
    at: eventAt(state, at, 'update a managed run', { allowCompleted: status === 'succeeded' }),
  };
}

export function createManagedRunCancelledEvent(state, { runId, sessionGeneration, source, reason, at }) {
  const run = currentRun(state, runId, sessionGeneration);
  if (!ACTIVE_RUN_STATUSES.has(run.status)) throw new Error(`managed run is already ${run.status}`);
  if (!['user', 'runtime'].includes(source)) throw new Error('managed run cancellation source must be user or runtime');
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    kind: 'managed_run_cancelled',
    goalId: state.goal.id,
    runId: run.id,
    sessionGeneration,
    source,
    reason: requiredGoalText(reason, 'reason', 1000),
    at: eventAt(state, at, 'cancel a managed run', { allowCompleted: true }),
  };
}

export function createManagedRunErrorEvent(state, { runId, sessionGeneration, error, at }) {
  const run = currentRun(state, runId, sessionGeneration);
  if (!ACTIVE_RUN_STATUSES.has(run.status)) throw new Error(`managed run is already ${run.status}`);
  return {
    schemaVersion: GOAL_SCHEMA_VERSION,
    kind: 'managed_run_error',
    goalId: state.goal.id,
    runId: run.id,
    sessionGeneration,
    error: requiredGoalText(error, 'error', 1000),
    at: eventAt(state, at, 'record a managed run error', { allowCompleted: true }),
  };
}

export function applyManagedRunEvent(state, event) {
  if (!['managed_run_policy_changed', 'managed_run_started', 'managed_run_state', 'managed_run_cancelled', 'managed_run_error'].includes(event.kind)) return false;
  const goal = requireGoal(state);
  if (goal.id !== event.goalId) throw new Error(`${event.kind} goal id mismatch`);
  if (event.at <= goal.updatedAt) throw new Error(`${event.kind} timestamp must advance goal.updatedAt`);

  if (event.kind === 'managed_run_policy_changed') {
    if (event.source !== 'user' || typeof event.enabled !== 'boolean') throw new Error('managed-run policy event is non-canonical');
    if (!event.enabled && managedRunIsActive(state)) throw new Error('cannot disable managed-run while a run is active');
    state.managedRunEnabled = event.enabled;
    goal.updatedAt = event.at;
    return true;
  }

  if (event.kind === 'managed_run_started') {
    if (goal.status !== 'active' || !state.managedRunEnabled || managedRunIsActive(state)) {
      throw new Error('cannot replay managed run start in current goal state');
    }
    const run = {
      id: requiredGoalText(event.run?.id, 'event.run.id', 300),
      adapterId: requiredGoalText(event.run?.adapterId, 'event.run.adapterId', 300),
      sessionGeneration: nonNegativeInteger(event.run?.sessionGeneration, 'event.run.sessionGeneration'),
      status: event.run?.status,
      summary: optionalGoalText(event.run?.summary, 'event.run.summary', 1000),
      error: optionalGoalText(event.run?.error, 'event.run.error', 1000),
      startedAt: event.at,
      updatedAt: event.at,
    };
    if (run.sessionGeneration !== state.sessionGeneration || run.status !== 'running' || run.summary || run.error) {
      throw new Error('managed run start is stale or non-canonical');
    }
    state.managedRun = run;
    state.continuation = null;
    goal.updatedAt = event.at;
    return true;
  }

  const run = currentRun(state, event.runId, event.sessionGeneration);
  if (!ACTIVE_RUN_STATUSES.has(run.status)) throw new Error(`managed run is already ${run.status}`);
  if (event.kind === 'managed_run_state') {
    if (!RUN_STATES.has(event.status)) throw new Error(`unsupported managed run state: ${event.status}`);
    if (run.status === 'cancelling' && event.status === 'running') throw new Error('a cancelling managed run cannot return to running');
    run.status = event.status;
    run.summary = optionalGoalText(event.summary, 'event.summary', 1000);
  } else if (event.kind === 'managed_run_cancelled') {
    if (!['user', 'runtime'].includes(event.source)) throw new Error('managed run cancellation source is invalid');
    run.status = 'cancelled';
    run.summary = requiredGoalText(event.reason, 'event.reason', 1000);
  } else {
    run.status = 'error';
    run.error = requiredGoalText(event.error, 'event.error', 1000);
  }
  run.updatedAt = event.at;
  goal.updatedAt = event.at;
  return true;
}
