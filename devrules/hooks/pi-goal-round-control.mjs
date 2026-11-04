// One in-process Goal round owns its initial state. The adapter's lease guard
// is rechecked at effect boundaries; cancellation is not evidence of quiescence.
export function createGoalRoundControl({ getState, digest, signal, beforeEffect, sessionCurrent }) {
  let expected = digest(getState());
  const pending = new Set();
  const assertCurrent = () => {
    signal?.throwIfAborted();
    if (sessionCurrent && !sessionCurrent()) throw new Error('Goal round session changed');
    if (digest(getState()) !== expected) throw new Error('Goal round state changed during execution');
  };
  const check = async () => {
    assertCurrent();
    await beforeEffect?.();
    assertCurrent();
  };
  const track = (operation) => {
    const work = Promise.resolve().then(operation);
    pending.add(work);
    work.then(() => pending.delete(work), () => pending.delete(work));
    return work;
  };
  const wrapTool = (tool) => ({ ...tool, execute: (...args) => track(async () => {
    await check();
    // The caller-supplied AbortSignal is combined at the role boundary. An
    // already-started write may finish after cancellation; it remains tracked.
    const result = await tool.execute(...args);
    assertCurrent();
    return result;
  }) });
  const commit = (operation) => {
    assertCurrent();
    const result = operation();
    if (result && typeof result.then === 'function') throw new Error('Goal state commits must be synchronous');
    expected = digest(getState());
    return result;
  };
  const drain = async () => {
    while (pending.size) await Promise.allSettled([...pending]);
  };
  return Object.freeze({ assertCurrent, check, track, wrapTool, commit, drain });
}
