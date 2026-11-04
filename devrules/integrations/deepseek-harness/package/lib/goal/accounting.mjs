import { nonNegativeInteger } from './contract.mjs';

export function goalTokenDelta(usage = {}) {
  const input = Number.isFinite(usage.input) ? Math.max(0, Math.trunc(usage.input)) : 0;
  const output = Number.isFinite(usage.output) ? Math.max(0, Math.trunc(usage.output)) : 0;
  return input + output;
}

export function usageEventForTurn(state, { usage = {}, elapsedSeconds = 0, turnStartedAt = null, at }) {
  if (!state.goal || state.goal.status !== 'active') return null;
  const tokenDelta = goalTokenDelta(usage);
  let activeElapsed = Math.max(0, elapsedSeconds);
  if (state.waiting) {
    activeElapsed = Number.isFinite(turnStartedAt)
      ? Math.min(activeElapsed, Math.max(0, state.waiting.startedAt - turnStartedAt))
      : 0;
  }
  const secondsDelta = Math.max(0, Math.trunc(activeElapsed));
  if (tokenDelta === 0 && secondsDelta === 0) return null;
  nonNegativeInteger(at, 'at');
  return {
    schemaVersion: 1,
    kind: 'goal_usage',
    goalId: state.goal.id,
    tokenDelta,
    secondsDelta,
    at,
  };
}
