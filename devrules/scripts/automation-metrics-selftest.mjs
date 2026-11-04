#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  AUTOMATION_METRICS_CONTRACT_VERSION,
  UNMEASURABLE_NORTH_STARS,
  computeAutomationMetrics,
  computeEffectivenessMetrics,
  computeEvolutionFlowMetrics,
  computeExecutionChainMetrics,
  computePendingDecisionMetrics,
  receiptInputFreshness,
} from './devrules-lib/automation-metrics.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-automation-metrics-'));

function writeJson(relativePath, value) {
  const target = path.join(tmp, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(value)}\n`);
  return target;
}

// --- fixture: representative runtime state --------------------------------
const fixtureState = {
  schemaVersion: 3,
  executionChains: [
    { coverage: 'complete', outcome: 'verified-first-pass' },
    { coverage: 'complete', outcome: 'verified-transcript' },
    { coverage: 'partial', outcome: 'reworked' },
    { coverage: 'partial', outcome: 'unverified' },
    { coverage: 'partial' },
  ],
  candidates: [
    { lifecycle: 'observed' },
    { lifecycle: 'corroborated', decisionAt: '2026-09-01', decisionActor: 'user' },
    { lifecycle: 'reviewed', decisionAt: '2026-09-02', decisionActor: 'agent', promotedAt: '2026-09-03' },
    { lifecycle: 'corroborated' },
  ],
};
const fixtureLedger = {
  schemaVersion: 1,
  metrics: { sampleCount: 3, completeExecutionChainRate: 0.5 },
  summary: { 'awaiting-baseline': 2, observing: 1, improved: 1, regressed: 0, inconclusive: 0 },
  evaluations: [],
};
writeJson('retrospective/state.json', fixtureState);
writeJson('retrospective/change-effectiveness/latest.json', fixtureLedger);
writeJson('pending-decisions/dec-a.json', { schemaVersion: 1, status: 'pending', kind: 'capability' });
writeJson('pending-decisions/dec-b.json', { schemaVersion: 1, status: 'pending', kind: 'release' });
writeJson('pending-decisions/nested/dec-c.json', { schemaVersion: 1, status: 'resolved', kind: 'capability' });
const NOW = Date.parse('2026-09-26T00:00:00.000Z');
writeJson('work-receipts/repo-a/receipt-1.json', { completedAt: '2026-09-25T00:00:00.000Z' });

// --- full computation against the fixture root -----------------------------
const result = computeAutomationMetrics({ runtimeRoot: tmp, now: NOW });
assert.equal(result.schemaVersion, AUTOMATION_METRICS_CONTRACT_VERSION);
assert.equal(result.recordType, 'automation-metrics-baseline');
assert.ok(Array.isArray(result.metrics));
assert.ok(result.unmeasurableNorthStars.length >= 2);

const byId = Object.fromEntries(result.metrics.map((metric) => [metric.id, metric]));

const completeRate = byId['automation.execution-chain.complete-rate'];
assert.equal(completeRate.status, 'measured');
assert.equal(completeRate.counts.complete, 2);
assert.equal(completeRate.counts.total, 5);
assert.equal(completeRate.value, 0.4);

const firstPass = byId['automation.execution-chain.first-pass-rate'];
assert.equal(firstPass.status, 'measured');
assert.equal(firstPass.counts.verifiedTotal, 3); // first-pass + transcript + reworked
assert.ok(Math.abs(firstPass.value - 1 / 3) < 1e-6);

assert.equal(firstPass.inputFreshness.newestCompletedAt, '2026-09-25T00:00:00.000Z');
assert.equal(firstPass.inputFreshness.stale, false);

const rework = byId['automation.execution-chain.rework-rate'];
assert.equal(rework.status, 'measured');
assert.ok(Math.abs(rework.value - 1 / 3) < 1e-6);

const flow = byId['automation.evolution.candidate-flow'];
assert.equal(flow.status, 'measured');
assert.equal(flow.value.total, 4);
assert.equal(flow.value.decided, 2);
assert.deepEqual(flow.value.decisionActors, { user: 1, agent: 1 });
assert.equal(flow.value.promoted, 1);
assert.equal(flow.value.promotionRate, 0.25);

const effectiveness = byId['automation.evolution.effectiveness'];
assert.equal(effectiveness.status, 'measured');
assert.equal(effectiveness.value.sampleCount, 3);
assert.equal(effectiveness.value.summary.improved, 1);

const backlog = byId['human-intervention.pending-decision-backlog'];
assert.equal(backlog.status, 'measured');
assert.equal(backlog.value.total, 3);
assert.equal(backlog.value.readable, 3);
assert.deepEqual(backlog.value.byStatus, { pending: 2, resolved: 1 });

// --- frozen receipt input is stale, not measured ------------------------------
const staleResult = computeAutomationMetrics({ runtimeRoot: tmp, now: Date.parse('2026-10-25T00:00:00.000Z') });
const staleById = Object.fromEntries(staleResult.metrics.map((metric) => [metric.id, metric]));
assert.equal(staleById['automation.execution-chain.first-pass-rate'].status, 'stale');
assert.equal(staleById['automation.execution-chain.rework-rate'].status, 'stale');
assert.equal(staleById['automation.execution-chain.first-pass-rate'].inputFreshness.ageDays, 30);
assert.equal(staleById['automation.execution-chain.complete-rate'].status, 'measured', 'coverage does not depend on receipts');
const noReceipts = receiptInputFreshness(fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-automation-metrics-noreceipt-')), NOW);
assert.equal(noReceipts.newestCompletedAt, null);
assert.equal(noReceipts.stale, true);

// --- unmeasurable north-stars are honest contract gaps ----------------------
for (const gap of result.unmeasurableNorthStars) {
  assert.equal(gap.status, 'unmeasurable');
  assert.ok(gap.requiredInstrumentation, `gap ${gap.id} must name its required instrumentation`);
}
assert.ok(UNMEASURABLE_NORTH_STARS.some((gap) => gap.id === 'northstar.time-to-launch'));

// --- degradation: missing runtime data reports unavailable, never throws ----
const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-automation-metrics-empty-'));
const degraded = computeAutomationMetrics({ runtimeRoot: emptyRoot });
const degradedById = Object.fromEntries(degraded.metrics.map((metric) => [metric.id, metric]));
assert.equal(degradedById['automation.execution-chain.rates'].status, 'unavailable');
assert.equal(degradedById['automation.evolution.candidate-flow'].status, 'unavailable');
assert.equal(degradedById['automation.evolution.effectiveness'].status, 'unavailable');
assert.equal(degradedById['human-intervention.pending-decision-backlog'].status, 'unavailable');

// --- unit-level: injected state/ledger bypass the filesystem ----------------
const injected = computeExecutionChainMetrics({ executionChains: [] }, 'fixture');
assert.equal(injected[0].value, null); // zero chains -> null ratio, still measured
const noChains = computeExecutionChainMetrics({}, 'fixture');
assert.equal(noChains[0].status, 'unavailable');
const noLedger = computeEffectivenessMetrics(null, 'fixture');
assert.equal(noLedger[0].status, 'unavailable');
const emptyPending = computePendingDecisionMetrics(fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-am-pd-')));
assert.equal(emptyPending[0].status, 'unavailable');
const noFlow = computeEvolutionFlowMetrics(null, 'fixture');
assert.equal(noFlow[0].status, 'unavailable');

console.log('automation metrics selftest: PASS');
