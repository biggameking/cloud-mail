import { emptyGoalRuntimeState, GOAL_EVENT_TYPE } from './contract.mjs';
import { applyGoalEvent } from './autonomy-events.mjs';

export function goalEventsFromBranch(entries) {
  return (entries || [])
    .filter((entry) => entry?.type === 'custom' && entry.customType === GOAL_EVENT_TYPE)
    .map((entry) => entry.data);
}

export function replayGoalEvents(events, { strict = false } = {}) {
  let state = emptyGoalRuntimeState();
  const issues = [];
  let applied = 0;
  for (const [index, event] of (events || []).entries()) {
    try {
      state = applyGoalEvent(state, event);
      applied += 1;
    } catch (error) {
      const issue = { index, error: error instanceof Error ? error.message : String(error) };
      issues.push(issue);
      state.corrupt = true;
      if (strict) throw new Error(`goal event ${index} is invalid: ${issue.error}`);
      break;
    }
  }
  return { state, applied, issues };
}

export function branchEntriesFromSessionJsonl(text) {
  const entries = String(text || '').split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((entry) => entry.type !== 'session');
  if (entries.length === 0) return [];
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const branch = [];
  let current = entries.at(-1);
  const seen = new Set();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    branch.push(current);
    current = current.parentId ? byId.get(current.parentId) : null;
  }
  return branch.reverse();
}

export function replayGoalFromSessionJsonl(text, options) {
  return replayGoalEvents(goalEventsFromBranch(branchEntriesFromSessionJsonl(text)), options);
}
