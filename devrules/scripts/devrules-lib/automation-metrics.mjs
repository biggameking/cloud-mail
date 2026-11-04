// Automation north-star metrics: compute the system's first honest answer to
// "how automated are we?" from existing runtime evidence (retrospective state,
// change-effectiveness ledger, pending-decision backlog). Read-only: this
// module never writes to the runtime root. Every metric carries an explicit
// status (measured | stale | unavailable | unmeasurable) with provenance, so
// missing or frozen telemetry is reported as a contract gap instead of
// silently zeroed or presented as current.
import fs from 'node:fs';
import path from 'node:path';

export const AUTOMATION_METRICS_CONTRACT_VERSION = 2;

// First-pass and rework outcomes come only from work receipts
// (retrospective-execution-chain.mjs). When no receipt is newer than this
// bound, those rates describe old work and are reported as stale.
export const RECEIPT_FRESHNESS_BOUND_DAYS = 7;

// Metrics the system currently has no telemetry source for. They are part of
// the contract precisely so their absence is visible; each names the
// instrumentation required to make it measurable.
export const UNMEASURABLE_NORTH_STARS = Object.freeze([
  {
    id: 'northstar.time-to-launch',
    definition: 'Elapsed time from approved PRD to live release per product.',
    status: 'unmeasurable',
    reason: 'no lifecycle telemetry records PRD-approval and live-release timestamps per project',
    requiredInstrumentation: 'per-project lifecycle state machine with timestamped phase transitions',
  },
  {
    id: 'northstar.human-interventions-per-product',
    definition: 'Count of human interventions (approvals, corrections, rescues) per product from PRD to launch.',
    status: 'unmeasurable',
    reason: 'interventions are not recorded as typed events attributable to a product lifecycle',
    requiredInstrumentation: 'typed intervention receipts linked to the per-project lifecycle state',
  },
]);

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function listJsonFiles(dirPath) {
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true, recursive: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => path.join(entry.parentPath || entry.path || dirPath, entry.name));
}

function ratio(numerator, denominator) {
  if (!denominator) return null;
  return Math.round((numerator / denominator) * 1e6) / 1e6;
}

function measured(id, definition, value, unit, provenance, extra = {}) {
  return { id, definition, status: 'measured', value, unit, provenance, ...extra };
}

function unavailable(id, definition, reason) {
  return { id, definition, status: 'unavailable', reason };
}

export function receiptInputFreshness(runtimeRoot, now = Date.now()) {
  let newest = 0;
  for (const file of listJsonFiles(path.join(runtimeRoot, 'work-receipts'))) {
    const completedAt = Date.parse(String(readJsonSafe(file)?.completedAt || ''));
    if (Number.isFinite(completedAt) && completedAt > newest) newest = completedAt;
  }
  const ageDays = newest ? Math.round(((now - newest) / 86_400_000) * 10) / 10 : null;
  return {
    source: 'work-receipts',
    newestCompletedAt: newest ? new Date(newest).toISOString() : null,
    ageDays,
    boundDays: RECEIPT_FRESHNESS_BOUND_DAYS,
    stale: ageDays === null || ageDays > RECEIPT_FRESHNESS_BOUND_DAYS,
  };
}

function receiptBacked(metric, freshness) {
  if (!freshness) return metric;
  return { ...metric, status: freshness.stale ? 'stale' : metric.status, inputFreshness: freshness };
}

export function computeExecutionChainMetrics(state, provenance, receiptFreshness = null) {
  if (!state || !Array.isArray(state.executionChains)) {
    return [unavailable(
      'automation.execution-chain.rates',
      'Completion and outcome rates across recorded execution chains.',
      'retrospective state missing or has no executionChains array',
    )];
  }
  const chains = state.executionChains;
  const coverage = { complete: 0, partial: 0 };
  const outcome = {};
  for (const chain of chains) {
    if (!chain || typeof chain !== 'object') continue;
    if (chain.coverage === 'complete') coverage.complete += 1;
    else if (chain.coverage === 'partial') coverage.partial += 1;
    const key = typeof chain.outcome === 'string' ? chain.outcome : 'unknown';
    outcome[key] = (outcome[key] || 0) + 1;
  }
  const total = chains.length;
  const firstPass = outcome['verified-first-pass'] || 0;
  const reworked = outcome.reworked || 0;
  const verifiedTranscript = outcome['verified-transcript'] || 0;
  const verifiedTotal = firstPass + reworked + verifiedTranscript;
  return [
    measured(
      'automation.execution-chain.complete-rate',
      'Share of execution chains whose recorded stage coverage is complete (direction:run to done without stalls or missing links).',
      ratio(coverage.complete, total),
      'ratio',
      provenance,
      { counts: { complete: coverage.complete, partial: coverage.partial, total } },
    ),
    receiptBacked(measured(
      'automation.execution-chain.first-pass-rate',
      'Share of verified execution chains that passed on the first attempt without rework.',
      ratio(firstPass, verifiedTotal),
      'ratio',
      provenance,
      { counts: { verifiedFirstPass: firstPass, reworked, verifiedTranscript, verifiedTotal, unverified: outcome.unverified || 0 } },
    ), receiptFreshness),
    receiptBacked(measured(
      'automation.execution-chain.rework-rate',
      'Share of verified execution chains that required rework.',
      ratio(reworked, verifiedTotal),
      'ratio',
      provenance,
      { counts: { verifiedFirstPass: firstPass, reworked, verifiedTotal } },
    ), receiptFreshness),
  ];
}

export function computeEvolutionFlowMetrics(state, provenance) {
  if (!state || !Array.isArray(state.candidates)) {
    return [unavailable(
      'automation.evolution.candidate-flow',
      'Funnel of evolution candidates from observation to promotion.',
      'retrospective state missing or has no candidates array',
    )];
  }
  const candidates = state.candidates;
  const lifecycle = {};
  let decided = 0;
  const decisionActors = {};
  let promoted = 0;
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const stateName = typeof candidate.lifecycle === 'string'
      ? candidate.lifecycle
      : (candidate.lifecycle && candidate.lifecycle.state) || 'unknown';
    lifecycle[stateName] = (lifecycle[stateName] || 0) + 1;
    if (candidate.decisionAt) {
      decided += 1;
      const actor = candidate.decisionActor || 'unknown';
      decisionActors[actor] = (decisionActors[actor] || 0) + 1;
    }
    if (candidate.promotedAt || (candidate.promotion && candidate.promotion.promotedAt)) {
      promoted += 1;
    }
  }
  const total = candidates.length;
  return [
    measured(
      'automation.evolution.candidate-flow',
      'Evolution candidate funnel: total, lifecycle distribution, decisions by actor, promotions.',
      {
        total,
        lifecycle,
        decided,
        decisionActors,
        promoted,
        decisionRate: ratio(decided, total),
        promotionRate: ratio(promoted, total),
      },
      'object',
      provenance,
    ),
  ];
}

export function computeEffectivenessMetrics(ledger, provenance) {
  if (!ledger || typeof ledger !== 'object' || !ledger.summary || !ledger.metrics) {
    return [unavailable(
      'automation.evolution.effectiveness',
      'Change-effectiveness ledger: how many shipped changes have a measured improved/regressed verdict.',
      'change-effectiveness ledger missing or malformed',
    )];
  }
  return [
    measured(
      'automation.evolution.effectiveness',
      'Device-private change-effectiveness evaluation (retrospective/change-effectiveness/latest.json): recomputed verdict distribution and global sample count. This differs from the declared lifecycle states in the shared registry that `devrules change-timeline audit` reports. A learning system must show improved/regressed verdicts with samples; all zeros mean the loop has never closed.',
      {
        summary: ledger.summary,
        sampleCount: ledger.metrics.sampleCount,
        completeExecutionChainRate: ledger.metrics.completeExecutionChainRate ?? null,
      },
      'object',
      provenance,
    ),
  ];
}

export function computePendingDecisionMetrics(runtimeRoot) {
  const dir = path.join(runtimeRoot, 'pending-decisions');
  const files = listJsonFiles(dir);
  if (!files.length) {
    const exists = fs.existsSync(dir);
    return [exists
      ? measured(
        'human-intervention.pending-decision-backlog',
        'Open decisions waiting on a human (or explicitly delegated) across all projects. A rising backlog means the human is the bottleneck.',
        { total: 0, byStatus: {}, byKind: {} },
        'object',
        'pending-decisions/ (empty)',
      )
      : unavailable(
        'human-intervention.pending-decision-backlog',
        'Open decisions waiting on a human (or explicitly delegated) across all projects. A rising backlog means the human is the bottleneck.',
        'pending-decisions directory not found under runtime root',
      )];
  }
  const byStatus = {};
  const byKind = {};
  let readable = 0;
  for (const file of files) {
    const record = readJsonSafe(file);
    if (!record) continue;
    readable += 1;
    const status = record.status || 'unknown';
    const kind = record.kind || 'unknown';
    byStatus[status] = (byStatus[status] || 0) + 1;
    byKind[kind] = (byKind[kind] || 0) + 1;
  }
  return [
    measured(
      'human-intervention.pending-decision-backlog',
      'Open decisions waiting on a human (or explicitly delegated) across all projects. A rising backlog means the human is the bottleneck.',
      { total: files.length, readable, byStatus, byKind },
      'object',
      'pending-decisions/*.json',
    ),
  ];
}

export function computeAutomationMetrics({ runtimeRoot, state = null, ledger = null, now = Date.now() } = {}) {
  if (!runtimeRoot) throw new Error('runtimeRoot is required');
  const statePath = path.join(runtimeRoot, 'retrospective', 'state.json');
  const ledgerPath = path.join(runtimeRoot, 'retrospective', 'change-effectiveness', 'latest.json');
  const resolvedState = state ?? readJsonSafe(statePath);
  const resolvedLedger = ledger ?? readJsonSafe(ledgerPath);
  const metrics = [
    ...computeExecutionChainMetrics(
      resolvedState,
      'retrospective/state.json executionChains',
      receiptInputFreshness(runtimeRoot, now),
    ),
    ...computeEvolutionFlowMetrics(resolvedState, 'retrospective/state.json candidates'),
    ...computeEffectivenessMetrics(resolvedLedger, 'retrospective/change-effectiveness/latest.json'),
    ...computePendingDecisionMetrics(runtimeRoot),
  ];
  return {
    schemaVersion: AUTOMATION_METRICS_CONTRACT_VERSION,
    recordType: 'automation-metrics-baseline',
    runtimeRoot: path.resolve(runtimeRoot),
    computedAt: new Date().toISOString(),
    metrics,
    unmeasurableNorthStars: UNMEASURABLE_NORTH_STARS,
    interpretation: {
      automationGoal: 'Minimize human intervention from PRD to launch.',
      readingGuide: [
        'execution-chain.complete-rate and first-pass-rate should rise over time; rework-rate should fall.',
        'A stale first-pass or rework rate describes old work: no work receipt is newer than inputFreshness.boundDays.',
        'evolution candidate-flow promotionRate > 0 and effectiveness verdicts with sampleCount > 0 are the signal that the learning loop actually closes.',
        'pending-decision-backlog should trend toward zero; a growing backlog means the human remains the bottleneck.',
        'unmeasurableNorthStars are contract gaps: the system cannot claim progress on them until the named instrumentation lands.',
      ],
    },
  };
}
