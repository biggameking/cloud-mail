// One bounded failure receipt per lane and error message.
//
// Automation paths that catch, notify the terminal, and return leave the device
// unable to answer "did this run, defer, or throw?" once the banner scrolls away.
// This writer persists a small, redaction-safe record instead. It is shared by the
// context-management and project-memory adapters so every caller emits one shape.
//
// Dedupe is by lane plus message, not by plan id: each round recomputes a fresh
// plan id, so a persistent fault would otherwise append a receipt every round.
// The error text is host text and is capped; message bodies are never stored.
export const FAILURE_RECEIPT_SCHEMA_VERSION = 1;

export function createBoundedFailureReceiptWriter({
  appendEntry, entryType, host = '', maxErrorChars = 400, now = () => new Date().toISOString(),
} = {}) {
  if (typeof appendEntry !== 'function') throw new Error('failure receipt writer requires appendEntry');
  if (typeof entryType !== 'string' || !entryType) throw new Error('failure receipt writer requires entryType');
  const lastFailedByKey = new Map();
  return function appendFailureReceipt(identity, plan, error, lane) {
    const message = String(error?.message || error || 'unknown error').slice(0, Math.max(1, Number(maxErrorChars) || 400));
    const key = `${lane}\0${message}`;
    if (lastFailedByKey.get(identity) === key) return null;
    lastFailedByKey.set(identity, key);
    try {
      return appendEntry(entryType, {
        schemaVersion: FAILURE_RECEIPT_SCHEMA_VERSION,
        status: 'failed',
        lane,
        planId: plan?.planId || null,
        host,
        reasons: Array.isArray(plan?.reasons) ? plan.reasons : [],
        error: message,
        usagePercent: Number.isFinite(plan?.usagePercent) ? plan.usagePercent : null,
        createdAt: now(),
      });
    } catch {
      // A receipt must never break the path it is reporting on.
      return null;
    }
  };
}
