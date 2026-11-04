import { runContextRotationCycle } from './lifecycle-phase-handoff-orchestration.mjs';

// Embedding SDK hosts attach this to their owned live session. The canonical
// work contract is supplied at each settled boundary; raw history is never
// treated as an implicit summary, authority grant or replacement Goal.
export function attachPiContextRotationSupervisor({ sourceSession, host, getInput, enabled = false, apply = false,
  filePath, onResult = () => {} } = {}) {
  if (!sourceSession?.subscribe || typeof getInput !== 'function') throw new Error('Pi rotation supervision requires its live session and a canonical work-contract reader');
  let pending = Promise.resolve(null);
  let stopped = false;
  let running = false;
  const evaluate = () => {
    if (stopped || running || !enabled || !apply) return pending;
    running = true;
    pending = (async () => {
      try {
        if (sourceSession.isStreaming || sourceSession.isCompacting || sourceSession.isRetrying
          || sourceSession.isBashRunning || sourceSession.hasPendingBashMessages || sourceSession.pendingMessageCount) return null;
        const input = await getInput();
        if (!input || input.state?.sourceTaskId !== sourceSession.sessionManager.getSessionId()) throw new Error('Pi settled boundary has no exact canonical work contract');
        const usage = sourceSession.getContextUsage();
        const capacity = { ...input.capacity, effectiveTokens: usage?.tokens ?? null,
          windowTokens: usage?.contextWindow ?? sourceSession.model?.contextWindow ?? null, safeBoundary: true };
        const result = await runContextRotationCycle({ input: { ...input, capacity }, host, enabled, apply, filePath,
          repo: sourceSession.sessionManager.getCwd() });
        // A paused Goal without any transfer effect is a held source, not a
        // retired subscription. A later human resume must still be observed.
        if (result.currentTaskAction === 'complete' || (result.currentTaskAction === 'suspend' && result.handoffId)) stopped = true;
        await onResult(result);
        return result;
      } catch (error) {
        stopped = true;
        const result = { schemaVersion: 1, outcome: 'fail', currentTaskAction: 'suspend', reason: error.message };
        await onResult(result);
        return result;
      } finally { running = false; }
    })();
    return pending;
  };
  const unsubscribe = sourceSession.subscribe(event => { if (event.type === 'agent_settled') evaluate(); });
  return Object.freeze({ evaluateBoundary: evaluate, drain: () => pending, dispose: () => { stopped = true; unsubscribe(); } });
}
