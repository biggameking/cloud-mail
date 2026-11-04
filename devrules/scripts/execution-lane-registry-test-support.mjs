// Deterministic lane test identities, timestamps and pure mutation helpers.
import { planExecutionLaneMutation } from './devrules-lib/execution-lane-registry.mjs';

export function at(minute) {
  return new Date(`2026-07-30T08:${String(minute).padStart(2, '0')}:00.000Z`);
}

export function mutate(registry, command, input, minute) {
  const result = planExecutionLaneMutation(registry, command, input, at(minute));
  return [result.registry, result];
}

export function identity(projectId, taskId, attemptKey, capacity) {
  const result = { lane: 'ios-heavy', projectId, taskId, attemptKey };
  if (capacity !== undefined) result.capacity = capacity;
  return result;
}

export function priority(score, { lifecycle = 'development' } = {}) {
  const band = score === 10 ? 'critical' : score === 9 ? 'high' : lifecycle === 'launched' ? 'launched' : 'standard';
  const bandRank = score === 10 ? 40 : score === 9 ? 30 : lifecycle === 'launched' ? 20 : 10;
  return {
    score, baseScore: Math.min(score, 8), manualScore: score >= 9 ? score : null,
    source: score >= 9 ? 'manual' : 'activity', lifecycle, launched: lifecycle === 'launched',
    band, bandRank, activityStatus: 'active', active: true,
    recentSubstantiveInteraction: true, lastInteractionAt: at(0).toISOString(),
    evaluatedAt: at(0).toISOString(),
  };
}

export function wakeIdentity(projectId, taskId, attemptKey, capacity) {
  return {
    ...identity(projectId, taskId, attemptKey, capacity),
    wakeSessionId: '019fe078-bfdb-7b42-9765-84e42e921a75',
    wakeCwd: '/workspace/project',
    wakeCommandPath: '/usr/local/bin/codex',
  };
}

