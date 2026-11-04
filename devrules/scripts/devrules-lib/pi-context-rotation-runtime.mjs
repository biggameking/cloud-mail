import { attachPiContextRotationSupervisor } from './pi-context-rotation-supervisor.mjs';

// The embedding host owns this one live session pointer. Replacement waits for
// the existing transaction's continuation acknowledgement before evaluating
// the new executor, preventing overlapping rotations or a second Goal loop.
export function createPiContextRotationRuntime({ sourceSession, createHost, getInput, filePath,
  enabled = false, apply = false, onSessionChanged = () => {}, onResult = () => {} } = {}) {
  if (!sourceSession || typeof createHost !== 'function' || typeof getInput !== 'function') throw new Error('Pi rotation runtime needs its live session, host factory and canonical contract reader');
  let current = sourceSession;
  let supervisor;
  let lastResult = null;
  let heldOwner = null;
  let disposed = false;
  let pending = Promise.resolve(null);
  const attach = () => {
    const host = createHost(current);
    if (host?.capabilities?.liveSuccessorSession !== true) throw new Error('Pi continuous rotation requires an SDK host retaining its live successor');
    const owned = current;
    supervisor = attachPiContextRotationSupervisor({ sourceSession: owned, host, filePath, enabled, apply,
      getInput: () => getInput({ session: owned, previousResult: lastResult }),
      onResult: async result => {
        lastResult = result;
        await onResult(result);
        if (disposed) return;
        if (result.outcome !== 'continued') {
          if (result.currentTaskAction === 'suspend' && result.handoffId) {
            const held = await host.readHeldSuccessor?.(result);
            if (held?.session && held.session.sessionManager.getSessionId() === held.successorTaskId) {
              supervisor.dispose(); current = held.session;
              heldOwner = { successorTaskId: held.successorTaskId, receiptRef: held.receiptRef };
              await onSessionChanged(current, { ...result, heldOwner });
            }
          }
          return;
        }
        let next = host.getSuccessorSession?.();
        const recovered = !next;
        if (recovered) next = await host.restoreAcceptedSuccessor?.(result);
        if (!next || next.sessionManager.getSessionId() !== result.successorTaskId) throw new Error('Pi runtime has no accepted live successor to own further work');
        supervisor.dispose();
        current = next;
        await onSessionChanged(next, result);
        attach();
        if (recovered) await next.bindExtensions({ mode: 'json' });
        // The new executor can have reached a pressure boundary while its
        // first continuation was being acknowledged. Recheck only afterward.
        pending = supervisor.evaluateBoundary();
        await pending;
      },
    });
  };
  attach();
  return Object.freeze({
    getSession: () => current,
    getHeldOwner: () => heldOwner,
    evaluateBoundary: () => { pending = supervisor.evaluateBoundary(); return pending; },
    drain: async () => {
      let observed;
      do { observed = supervisor; await observed.drain(); } while (observed !== supervisor && !disposed);
      await pending;
      return lastResult;
    },
    dispose: () => { disposed = true; supervisor.dispose(); current.dispose(); },
  });
}
