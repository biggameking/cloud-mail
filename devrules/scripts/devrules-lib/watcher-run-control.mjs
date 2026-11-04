import { integer } from './watcher-contract.mjs';

// Process-local single flight is deliberately additional to persisted work
// leases. It cannot certify another process or remote worker as quiescent.
const owners = new Map();
export class WatcherRunBoundary extends Error {
  constructor(code, phase = '') {
    super(`Super Watcher ${code}${phase ? ` (${phase})` : ''}`);
    this.name = 'WatcherRunBoundary'; this.code = code; this.phase = phase;
  }
}
export function acquireWatcherRun(key, { signal, maxRunMs }) {
  const previous = owners.get(key);
  if (previous) return { busy: previous.closed ? 'callbacks-draining' : 'runner-busy' };
  const controller = new AbortController();
  const record = { closed: false, pending: new Set() };
  owners.set(key, record);
  const externalAbort = () => controller.abort(new WatcherRunBoundary('user-aborted'));
  signal?.addEventListener('abort', externalAbort, { once: true });
  if (signal?.aborted) externalAbort();
  const deadline = setTimeout(() => controller.abort(new WatcherRunBoundary('run-budget-reached')), maxRunMs);
  const releaseWhenDrained = () => {
    if (record.closed && !record.pending.size && owners.get(key) === record) owners.delete(key);
  };
  function track(promise) {
    record.pending.add(promise);
    const settled = () => { record.pending.delete(promise); releaseWhenDrained(); };
    // Attach both handlers: late failures are observed even after a deadline.
    promise.then(settled, settled);
    return promise;
  }
  async function invoke(phase, operation, timeoutMs, parent = controller.signal) {
    integer(timeoutMs, 'callback timeout', 1, 86_400_000);
    if (record.closed) throw new WatcherRunBoundary('run-closed', phase);
    const abort = new AbortController();
    const combined = AbortSignal.any([controller.signal, parent, abort.signal]);
    combined.throwIfAborted();
    const timer = setTimeout(() => abort.abort(new WatcherRunBoundary('callback-timeout', phase)), timeoutMs);
    let listener;
    const cancelled = new Promise((_, reject) => {
      listener = () => reject(combined.reason);
      combined.addEventListener('abort', listener, { once: true });
      if (combined.aborted) listener();
    });
    const actual = track(Promise.resolve().then(() => {
      combined.throwIfAborted(); return operation(combined);
    }));
    try {
      const result = await Promise.race([actual, cancelled]);
      combined.throwIfAborted(); return result;
    } finally {
      clearTimeout(timer); combined.removeEventListener('abort', listener);
    }
  }
  return {
    signal: controller.signal, invoke, track,
    abort: (code) => controller.abort(new WatcherRunBoundary(code)),
    pending: () => record.pending.size,
    finish: () => {
      clearTimeout(deadline); signal?.removeEventListener('abort', externalAbort);
      record.closed = true;
      controller.abort(new WatcherRunBoundary('run-closed'));
      releaseWhenDrained();
    },
  };
}

// Host-normalized machine fields only. Never infer retry eligibility or print
// credentials/URLs from an error message. This applies ONLY to read-only calls.
export function watcherReadRetryDelay(error, attempt, pollMs) {
  const status = error?.status ?? error?.statusCode;
  // An explicit HTTP status is authoritative. In particular, a denied request
  // is not retried just because an outer wrapper also contains a socket code.
  const transient = status !== undefined ? [429, 502, 503, 504].includes(status)
    : ['EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENETUNREACH'].includes(error?.code);
  if (!transient) return null;
  const backoff = Math.min(60_000, Math.max(250, pollMs) * (2 ** attempt));
  if (error.retryAfterMs === undefined) return backoff;
  // Respect a valid provider floor, never replace a long Retry-After by a cap.
  return Math.max(backoff, integer(error.retryAfterMs, 'retryAfterMs', 0, 86_400_000));
}
