import {
  applyGoalEvent,
  createGoalStatusEvent,
  emptyGoalRuntimeState,
} from '../lib/goal/index.mjs';

export const GOAL_CHANGE_EVENT = 'devrules-goal/change';

export function foldGoalSession(session) {
  let state = emptyGoalRuntimeState();
  for (const entry of session?.events || []) {
    if (entry?.type !== GOAL_CHANGE_EVENT) continue;
    state = applyGoalEvent(state, entry.data.event);
  }
  return state;
}

export function nextGoalTimestamp(state) {
  return Math.max(Date.now(), (state.goal?.updatedAt || 0) + 1);
}

export function goalGuardReason(exec) {
  if (exec.name !== 'update_goal') return undefined;
  const action = exec.arguments?.action;
  if (action !== 'complete' && action !== 'blocked') return undefined;
  if (!exec.agent?.session) return 'devrules Goal policy cannot verify this session';
  const state = foldGoalSession(exec.agent.session);
  if (!state.goal) return 'devrules Goal acceptance contract is missing; record it before completion';
  try {
    createGoalStatusEvent(state, {
      status: action,
      source: 'model',
      reason: exec.arguments?.blocked_reason?.message || exec.arguments?.blocked_reason || '',
      blockerAudit: exec.arguments?.devrules_blocker_audit,
      at: nextGoalTimestamp(state),
    });
    return undefined;
  } catch (error) {
    return `devrules Goal gate rejected ${action}: ${error.message}`;
  }
}
