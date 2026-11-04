// Selftest for the declare-baseline action of devrules change-timeline.
// Run: node scripts/change-effectiveness-baseline-selftest.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  aggregateOutcomeMetrics,
  auditChangeEffectivenessLedger,
  declareBaselines,
  evaluateChangeEffectivenessLedger,
} from './devrules-lib/change-effectiveness-ledger.mjs';
import { runChangeEffectivenessCli } from './devrules-lib/change-effectiveness-command.mjs';
import { withFileLock } from './devrules-lib/safe-files.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-baseline-'));

function makeLedger() {
  return {
    schemaVersion: 1,
    recordType: 'devrules-change-effectiveness-ledger',
    updatedAt: '2026-09-20T00:00:00Z',
    changes: [
      {
        id: 'change-alpha',
        title: 'Alpha change',
        initialNeed: 'Need alpha',
        analysis: 'Analysis alpha',
        declaredAt: '2026-09-01T00:00:00Z',
        source: { kind: 'direct-user-request', locatorStorage: 'device-private' },
        disposition: 'accepted',
        implementationRefs: ['commit:aaaaaaaaaaaa'],
        acceptanceRefs: [],
        effectiveness: { state: 'awaiting-baseline', primaryMetric: 'firstPassRate', minimumSamples: 3 },
      },
      {
        id: 'change-beta',
        title: 'Beta change',
        initialNeed: 'Need beta',
        analysis: 'Analysis beta',
        declaredAt: '2026-09-02T00:00:00Z',
        source: { kind: 'direct-user-request', locatorStorage: 'device-private' },
        disposition: 'accepted',
        implementationRefs: ['commit:bbbbbbbbbbbb'],
        acceptanceRefs: [],
        effectiveness: {
          state: 'observing',
          primaryMetric: 'reworkRate',
          minimumSamples: 3,
          baseline: { reworkRate: 0.5, kind: 'pre-change', declaredAt: '2026-09-02T00:00:00Z' },
        },
      },
      {
        id: 'change-gamma',
        title: 'Gamma change',
        initialNeed: 'Need gamma',
        analysis: 'Analysis gamma',
        declaredAt: '2026-09-03T00:00:00Z',
        source: { kind: 'repository-history', locatorStorage: 'device-private' },
        disposition: 'research-disposition',
        implementationRefs: ['commit:cccccccccccc'],
        acceptanceRefs: [],
        effectiveness: { state: 'not-applicable', primaryMetric: '', minimumSamples: 0 },
      },
    ],
  };
}

const METRICS = {
  receiptsConsidered: 100,
  firstPassReceipts: 20,
  reworkReceipts: 30,
  blockedReceipts: 5,
  failedReceipts: 10,
  executionChainCount: 50,
  completeExecutionChainCount: 10,
};

// --- library: declares for accepted-missing-baseline, skips the rest ---
const ledger = makeLedger();
const { next, declared, skipped } = declareBaselines(ledger, METRICS, {
  declaredAt: '2026-09-24T00:00:00Z',
});
assert.deepEqual(declared, [
  { id: 'change-alpha', primaryMetric: 'firstPassRate', baseline: 0.2, kind: 'post-change-reference' },
]);
assert.deepEqual(
  skipped.map((s) => [s.id, s.reason]),
  [
    ['change-beta', 'baseline-already-declared'],
    ['change-gamma', 'disposition:research-disposition'],
  ],
);
const alpha = next.changes.find((c) => c.id === 'change-alpha');
assert.equal(alpha.effectiveness.state, 'observing');
assert.equal(alpha.effectiveness.baseline.kind, 'post-change-reference');
assert.equal(alpha.effectiveness.baseline.firstPassRate, 0.2);
assert.equal(alpha.effectiveness.baseline.reworkRate, 0.3);
assert.equal(alpha.effectiveness.baseline.completeExecutionChainRate, 0.2);
assert.equal(alpha.effectiveness.baseline.declaredAt, '2026-09-24T00:00:00Z');
// original ledger untouched (pure function)
assert.equal(ledger.changes[0].effectiveness.state, 'awaiting-baseline');
// declared ledger still passes the audit
assert.deepEqual(auditChangeEffectivenessLedger(next), []);

// --- declared baseline resolves awaiting-baseline in evaluation ---
const evaluation = evaluateChangeEffectivenessLedger(next, METRICS);
const evalAlpha = evaluation.evaluations.find((e) => e.id === 'change-alpha');
assert.notEqual(evalAlpha.state, 'awaiting-baseline');
assert.equal(evalAlpha.primaryMetric, 'firstPassRate');
assert.equal(evalAlpha.baseline, 0.2);
assert.equal(evalAlpha.baselineKind, 'post-change-reference');
assert.match(evalAlpha.reason, /no causal attribution/);

// --- id restriction ---
const only = declareBaselines(ledger, METRICS, { id: 'change-alpha' });
assert.equal(only.declared.length, 1);
assert.equal(only.next.changes.find((c) => c.id === 'change-beta').effectiveness.state, 'observing');
const missing = declareBaselines(ledger, METRICS, { id: 'change-beta' });
assert.equal(missing.declared.length, 0);
assert.deepEqual(missing.skipped, [{ id: 'change-beta', reason: 'baseline-already-declared' }]);

// --- invalid kind rejected ---
assert.throws(() => declareBaselines(ledger, METRICS, { kind: 'guessed' }), /unknown baseline kind/);
assert.throws(() => declareBaselines(ledger, METRICS, { kind: 'pre-change' }), /unknown baseline kind/);

// --- primary metric unavailable → skip, not crash ---
const zeroMetrics = { receiptsConsidered: 0, executionChainCount: 0 };
const none = declareBaselines(ledger, zeroMetrics, {});
assert.equal(none.declared.length, 0);
assert.match(none.skipped.find((s) => s.id === 'change-alpha').reason, /primary-metric-unavailable/);

// --- aggregation across runs: latest-empty windows still yield baselines ---
const emptyRun = { outcomeMetrics: { schemaVersion: 1, receiptsConsidered: 0, executionChainCount: 0 } };
const fullRun = { outcomeMetrics: METRICS };
const merged = aggregateOutcomeMetrics([emptyRun, fullRun, { /* no outcomeMetrics */ }]);
assert.equal(merged.receiptsConsidered, 100);
assert.equal(merged.firstPassReceipts, 20);
assert.equal(merged.executionChainCount, 50);
assert.equal(merged.schemaVersion, undefined);
const mergedDecl = declareBaselines(ledger, merged, {});
assert.equal(mergedDecl.declared.length, 1, 'aggregated metrics must unblock declaration');
assert.deepEqual(aggregateOutcomeMetrics([]), {});
assert.deepEqual(aggregateOutcomeMetrics([{ outcomeMetrics: 'garbage' }]), {});

// --- CLI: dry-run writes nothing, --apply writes a valid ledger ---
const repoDir = path.join(tmp, 'repo');
fs.mkdirSync(path.join(repoDir, 'registry'), { recursive: true });
const ledgerPath = path.join(repoDir, 'registry', 'change-effectiveness-ledger.json');
fs.writeFileSync(ledgerPath, JSON.stringify(makeLedger(), null, 2));
const statePath = path.join(tmp, 'state.json');
fs.writeFileSync(
  statePath,
  JSON.stringify({
    runs: [{ outcomeMetrics: { receiptsConsidered: 0, executionChainCount: 0 } }, { outcomeMetrics: METRICS }],
    lastCompletedRunAt: '2026-09-24T00:00:00Z',
  }),
);

let out = '';
const dryResult = await runChangeEffectivenessCli(
  ['declare-baseline', '--repo', repoDir, '--retrospective-state', statePath],
  { stdout: (t) => { out += t; } },
);
assert.equal(dryResult.status, 'dry-run');
assert.match(out, /Baselines declared: 1/);
assert.equal(
  JSON.parse(fs.readFileSync(ledgerPath, 'utf8')).changes[0].effectiveness.state,
  'awaiting-baseline',
  'dry-run must not write',
);

const applyResult = await runChangeEffectivenessCli(
  ['declare-baseline', '--repo', repoDir, '--retrospective-state', statePath, '--apply', '--json'],
  { stdout: () => {} },
);
assert.equal(applyResult.status, 'pass');
const written = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
assert.equal(written.changes[0].effectiveness.state, 'observing');
assert.deepEqual(auditChangeEffectivenessLedger(written), []);

// A competing ledger writer cannot be overwritten by a stale apply read.
await withFileLock(`${ledgerPath}.lock`, async () => {
  await assert.rejects(
    runChangeEffectivenessCli(['declare-baseline', '--repo', repoDir, '--retrospective-state', statePath, '--apply']),
    /another devrules operation holds lock/,
  );
});

// --- CLI: unknown id fails loudly ---
await assert.rejects(
  runChangeEffectivenessCli(
    ['declare-baseline', '--repo', repoDir, '--retrospective-state', statePath, '--id', 'nope'],
    { stdout: () => {} },
  ),
  /change not found: nope/,
);

// --- CLI: unknown action still rejected ---
await assert.rejects(
  runChangeEffectivenessCli(['declare-baselines', '--repo', repoDir], { stdout: () => {} }),
  /unknown change-timeline action/,
);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('change-effectiveness-baseline-selftest: all assertions passed');
