import fs from 'node:fs/promises';
import path from 'node:path';

export const CHANGE_EFFECTIVENESS_SCHEMA_VERSION = 1;
export const CHANGE_EFFECTIVENESS_STATES = new Set([
  'accepted', 'research-disposition', 'superseded', 'rejected',
  'pending-integration', 'partially-integrated',
]);

const PRIVATE_PATTERN = /(?:https?:\/\/chatgpt\.com\/c\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\/Users\/|\\Users\\)/iu;

export function defaultChangeEffectivenessLedger(root) {
  return path.join(path.resolve(root), 'registry', 'change-effectiveness-ledger.json');
}

function oneLine(value, field, max = 4_000) {
  const text = String(value || '').trim();
  if (!text || text.length > max || /[\r\n]/u.test(text)) throw new Error(`${field} must be one non-empty line (max ${max})`);
  return text;
}

function validRef(value) {
  return /^[a-z][a-z0-9-]*:[^\s]+$/u.test(String(value || ''));
}

export function auditChangeEffectivenessLedger(value) {
  const issues = [];
  if (value?.schemaVersion !== CHANGE_EFFECTIVENESS_SCHEMA_VERSION) issues.push('ledger-schema');
  if (value?.recordType !== 'devrules-change-effectiveness-ledger') issues.push('ledger-record-type');
  if (!Array.isArray(value?.changes)) return [...issues, 'ledger-changes'];
  const ids = new Set();
  for (const [index, entry] of value.changes.entries()) {
    const label = `changes[${index}]`;
    if (!/^[a-z0-9][a-z0-9._-]*$/u.test(String(entry?.id || ''))) issues.push(`${label}:id`);
    if (ids.has(entry?.id)) issues.push(`${label}:duplicate-id`);
    ids.add(entry?.id);
    for (const field of ['title', 'initialNeed', 'analysis', 'declaredAt']) {
      try { oneLine(entry?.[field], `${label}.${field}`); } catch { issues.push(`${label}:${field}`); }
    }
    if (!CHANGE_EFFECTIVENESS_STATES.has(entry?.disposition)) issues.push(`${label}:disposition`);
    if (!['chatgpt-web', 'direct-user-request', 'repository-history', 'external-research'].includes(entry?.source?.kind)) issues.push(`${label}:source-kind`);
    if (entry?.source?.locatorStorage !== 'device-private') issues.push(`${label}:source-locator-boundary`);
    if (!Array.isArray(entry?.implementationRefs) || !entry.implementationRefs.every(validRef)) issues.push(`${label}:implementation-refs`);
    if (!Array.isArray(entry?.acceptanceRefs) || !entry.acceptanceRefs.every(validRef)) issues.push(`${label}:acceptance-refs`);
    if (['pending-integration', 'partially-integrated'].includes(entry?.disposition)
      && (!Array.isArray(entry?.integrationGaps) || !entry.integrationGaps.length
        || entry.integrationGaps.some((gap) => typeof gap !== 'string' || !gap.trim()))) {
      issues.push(`${label}:integration-gaps`);
    }
    if (!entry?.effectiveness || !['not-applicable', 'awaiting-baseline', 'observing', 'improved', 'regressed', 'inconclusive'].includes(entry.effectiveness.state)) issues.push(`${label}:effectiveness-state`);
    if (PRIVATE_PATTERN.test(JSON.stringify(entry))) issues.push(`${label}:private-origin-leak`);
  }
  return issues;
}

export async function readChangeEffectivenessLedger(filePath) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('change-effectiveness ledger must be a regular file');
  const value = JSON.parse(await fs.readFile(filePath, 'utf8'));
  const issues = auditChangeEffectivenessLedger(value);
  if (issues.length) throw new Error(`change-effectiveness ledger is invalid: ${issues.join(', ')}`);
  return value;
}

function metricSnapshot(metrics = {}) {
  const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const considered = count(metrics.receiptsConsidered);
  const chains = count(metrics.executionChainCount);
  const rate = (value, total) => {
    const numerator = count(value);
    return numerator !== null && total !== null && total > 0 && numerator <= total
      ? numerator / total : null;
  };
  return {
    sampleCount: considered,
    executionChainSampleCount: chains,
    firstPassRate: rate(metrics.firstPassReceipts, considered),
    reworkRate: rate(metrics.reworkReceipts, considered),
    blockedRate: rate(metrics.blockedReceipts, considered),
    failureRate: rate(metrics.failedReceipts, considered),
    completeExecutionChainRate: rate(metrics.completeExecutionChainCount, chains),
  };
}

export function evaluateChangeEffectivenessLedger(ledger, outcomeMetrics = {}, options = {}) {
  const observedAt = options.observedAt || new Date().toISOString();
  const current = metricSnapshot(outcomeMetrics);
  const evaluations = ledger.changes.map((entry) => {
    if (entry.disposition !== 'accepted') return { id: entry.id, state: 'not-applicable', reason: `disposition:${entry.disposition}` };
    const contract = entry.effectiveness || {};
    if (!contract.baseline || typeof contract.baseline !== 'object') {
      return { id: entry.id, state: 'awaiting-baseline', sampleCount: current.sampleCount, reason: 'no declared baseline' };
    }
    const primary = String(contract.primaryMetric || 'firstPassRate');
    const sampleCount = primary === 'completeExecutionChainRate' ? current.executionChainSampleCount : current.sampleCount;
    if (sampleCount === null) {
      return { id: entry.id, state: 'inconclusive', sampleCount, reason: 'sample count unavailable' };
    }
    if (sampleCount < Number(contract.minimumSamples || 3)) {
      return { id: entry.id, state: 'observing', sampleCount, reason: 'minimum sample count not reached' };
    }
    const baseline = contract.baseline[primary];
    const observed = current[primary];
    if (!Number.isFinite(baseline) || baseline < 0 || baseline > 1 || !Number.isFinite(observed)) {
      return { id: entry.id, state: 'inconclusive', sampleCount, reason: `metric unavailable:${primary}` };
    }
    const lowerIsBetter = ['reworkRate', 'blockedRate', 'failureRate'].includes(primary);
    const delta = observed - baseline;
    const threshold = Number(contract.minimumDelta || 0.05);
    const improved = lowerIsBetter ? delta <= -threshold : delta >= threshold;
    const regressed = lowerIsBetter ? delta >= threshold : delta <= -threshold;
    return {
      id: entry.id,
      state: improved ? 'improved' : regressed ? 'regressed' : 'inconclusive',
      primaryMetric: primary,
      baseline,
      baselineKind: contract.baseline.kind || 'unclassified',
      observed,
      delta,
      sampleCount,
      reason: contract.baseline.kind === 'post-change-reference'
        ? 'aggregate metric compared with post-change reference; no causal attribution to the historical change'
        : improved ? 'primary metric improved beyond threshold' : regressed ? 'primary metric regressed beyond threshold' : 'change is inside the inconclusive band',
    };
  });
  return {
    schemaVersion: CHANGE_EFFECTIVENESS_SCHEMA_VERSION,
    recordType: 'devrules-change-effectiveness-evaluation',
    observedAt,
    interpretation: 'aggregate-observation-not-causal-attribution',
    metrics: current,
    evaluations,
    summary: Object.fromEntries(['not-applicable', 'awaiting-baseline', 'observing', 'improved', 'regressed', 'inconclusive'].map((state) => [
      state, evaluations.filter((entry) => entry.state === state).length,
    ])),
  };
}

export const BASELINE_KINDS = new Set(['post-change-reference']);

/**
 * Aggregate outcomeMetrics across retrospective runs by summing count fields.
 * Weekly runs are time-windowed — the latest run alone may have zero receipts
 * considered, which makes every rate unavailable. Summing counts across runs
 * and letting metricSnapshot recompute rates yields an honest all-time (or
 * N-run) snapshot. Non-integer/non-count fields are ignored.
 *
 * @param {Array} runs  retrospective state runs (each may carry outcomeMetrics)
 * @returns {object} merged count map suitable for metricSnapshot consumers
 */
export function aggregateOutcomeMetrics(runs = []) {
  const merged = {};
  for (const run of runs) {
    const metrics = run?.outcomeMetrics;
    if (!metrics || typeof metrics !== 'object') continue;
    for (const [key, value] of Object.entries(metrics)) {
      if (key === 'schemaVersion') continue;
      if (Number.isSafeInteger(value) && value >= 0) merged[key] = (merged[key] || 0) + value;
    }
  }
  return merged;
}

/**
 * Declare effectiveness baselines for accepted ledger entries that lack one.
 *
 * Historical changes were applied before the effectiveness contract existed,
 * so their pre-change metrics are unrecoverable; leaving them
 * `awaiting-baseline` forever means measurement never starts. For those, the
 * earliest available post-change snapshot is declared with
 * `kind: 'post-change-reference'` — it cannot prove the historical change
 * helped, but it anchors future drift detection. New changes should declare
 * `kind: 'pre-change'` baselines at record time from actual earlier evidence;
 * this retrospective command cannot manufacture them from current metrics.
 *
 * Pure: returns { next, declared, skipped } without touching disk.
 *
 * @param {object} ledger  parsed ledger (already audited)
 * @param {object} outcomeMetrics  retrospective outcomeMetrics snapshot
 * @param {object} [options]
 * @param {string} [options.id]  restrict to one change id
 * @param {string} [options.kind]  baseline kind (default post-change-reference)
 * @param {string} [options.declaredAt]  ISO timestamp (default now)
 */
export function declareBaselines(ledger, outcomeMetrics = {}, options = {}) {
  const kind = options.kind || 'post-change-reference';
  if (!BASELINE_KINDS.has(kind)) throw new Error(`unknown baseline kind: ${kind}`);
  const declaredAt = options.declaredAt || new Date().toISOString();
  const snapshot = metricSnapshot(outcomeMetrics);
  const rates = Object.fromEntries(
    Object.entries(snapshot).filter(([key, value]) => key.endsWith('Rate') && Number.isFinite(value)),
  );
  const declared = [];
  const skipped = [];
  const next = {
    ...ledger,
    updatedAt: declaredAt,
    changes: ledger.changes.map((entry) => {
      if (options.id && entry.id !== options.id) return entry;
      if (entry.disposition !== 'accepted') {
        if (!options.id || entry.id === options.id) skipped.push({ id: entry.id, reason: `disposition:${entry.disposition}` });
        return entry;
      }
      const contract = entry.effectiveness || {};
      if (contract.baseline && typeof contract.baseline === 'object') {
        skipped.push({ id: entry.id, reason: 'baseline-already-declared' });
        return entry;
      }
      const primary = String(contract.primaryMetric || 'firstPassRate');
      if (!Number.isFinite(rates[primary])) {
        skipped.push({ id: entry.id, reason: `primary-metric-unavailable:${primary}` });
        return entry;
      }
      declared.push({ id: entry.id, primaryMetric: primary, baseline: rates[primary], kind });
      return {
        ...entry,
        effectiveness: {
          ...contract,
          state: 'observing',
          baseline: { ...rates, kind, declaredAt },
        },
      };
    }),
  };
  return { next, declared, skipped };
}
