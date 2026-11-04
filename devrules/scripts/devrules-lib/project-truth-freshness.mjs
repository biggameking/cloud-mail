import { positiveTruthMaxAge, validTruthTimestamp } from './project-truth-ledger.mjs';

export async function auditProjectTruthFreshness(entries, options = {}) {
  const issues = [];
  const warnings = [];
  const freshness = [];
  const nowValue = options.now ?? new Date().toISOString();
  const now = validTruthTimestamp(nowValue) ? Date.parse(nowValue) : NaN;
  for (const entry of entries) {
    if (entry.state === 'active' && entry.freshness === 'verify-before-use') {
      warnings.push(`${entry.id}: verify current state before relying on this active claim`);
    }
    if (entry.state === 'active' && entry.freshness === 'snapshot') {
      warnings.push(`${entry.id}: snapshot claim is historical context, not current-state proof`);
    }
    if (entry.state !== 'active' || !['external-fact', 'observed-fact'].includes(entry.kind) || entry.freshness === 'durable') continue;
    const resolver = entry.resolver && options.resolvers?.[entry.resolver];
    let observation = entry;
    if (typeof resolver === 'function') {
      // A resolver receipt is one observation; never combine partial live data
      // with cached fields to manufacture current evidence.
      observation = null;
      try {
        observation = await resolver(entry);
      } catch (error) {
        issues.push(`${entry.id}: resolver ${entry.resolver} failed: ${error.message}`);
      }
    }
    const validReceipt = observation !== null && typeof observation === 'object' && !Array.isArray(observation);
    const observedAt = validReceipt && typeof observation.observedAt === 'string' ? observation.observedAt : '';
    const sourceRef = validReceipt && typeof observation.sourceRef === 'string' ? observation.sourceRef.trim() : '';
    const maxAgeHours = validReceipt ? positiveTruthMaxAge(observation.freshnessMaxAgeHours) : null;
    const observed = validTruthTimestamp(observedAt) ? Date.parse(observedAt) : NaN;
    const ageHours = Number.isFinite(now) && Number.isFinite(observed) ? (now - observed) / 3_600_000 : null;
    const receiptStatus = validReceipt && (observation.status === undefined || ['pass', 'current', 'ok', 'success'].includes(observation.status));
    const state = receiptStatus && ageHours !== null && ageHours >= 0 && sourceRef && maxAgeHours !== null && ageHours <= maxAgeHours
      ? 'current' : 'stale';
    freshness.push({ id: entry.id, state, observedAt, sourceRef, maxAgeHours, ageHours });
    if (state === 'stale') issues.push(`${entry.id}: active volatile fact is stale or lacks current resolver evidence`);
  }
  return { issues, warnings, freshness };
}
