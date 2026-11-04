#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  auditChangeEffectivenessLedger,
  evaluateChangeEffectivenessLedger,
  readChangeEffectivenessLedger,
} from './devrules-lib/change-effectiveness-ledger.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-change-effectiveness-'));
const filePath = path.join(root, 'ledger.json');

const entry = {
  id: 'fixture-change',
  title: 'Fixture change',
  initialNeed: 'Reduce rework without weakening verification.',
  analysis: 'Compare a declared baseline with content-free retrospective metrics.',
  declaredAt: '2026-09-05',
  source: { kind: 'direct-user-request', locatorStorage: 'device-private', locatorRef: 'fixture:origin' },
  disposition: 'accepted',
  implementationRefs: ['commit:abc123'],
  acceptanceRefs: ['test:fixture'],
  effectiveness: {
    state: 'observing',
    primaryMetric: 'reworkRate',
    minimumSamples: 5,
    minimumDelta: 0.05,
    baseline: { reworkRate: 0.4 },
  },
};

try {
  const ledger = {
    schemaVersion: 1,
    recordType: 'devrules-change-effectiveness-ledger',
    updatedAt: '2026-09-05T00:00:00.000Z',
    changes: [entry, {
      ...entry,
      id: 'awaiting-change',
      effectiveness: { state: 'awaiting-baseline', primaryMetric: 'firstPassRate', minimumSamples: 3 },
    }],
  };
  await fs.writeFile(filePath, `${JSON.stringify(ledger, null, 2)}\n`);
  assert.equal((await readChangeEffectivenessLedger(filePath)).changes.length, 2);
  assert.deepEqual(auditChangeEffectivenessLedger(ledger), []);

  const evaluation = evaluateChangeEffectivenessLedger(ledger, {
    receiptsConsidered: 10,
    firstPassReceipts: 8,
    reworkReceipts: 2,
    blockedReceipts: 0,
    failedReceipts: 0,
    executionChainCount: 4,
    completeExecutionChainCount: 4,
  }, { observedAt: '2026-09-05T01:00:00.000Z' });
  assert.equal(evaluation.evaluations[0].state, 'improved');
  assert.equal(evaluation.evaluations[1].state, 'awaiting-baseline');
  assert.equal(evaluation.interpretation, 'aggregate-observation-not-causal-attribution');
  for (const metrics of [{}, { receiptsConsidered: 10 },
    { receiptsConsidered: 10, reworkReceipts: null },
    { receiptsConsidered: 10, reworkReceipts: -1 },
    { receiptsConsidered: 10, reworkReceipts: 11 },
    { receiptsConsidered: '10', reworkReceipts: 0 }]) {
    const result = evaluateChangeEffectivenessLedger(ledger, metrics);
    assert.equal(result.evaluations[0].state, 'inconclusive', JSON.stringify(metrics));
    assert.equal(result.metrics.reworkRate, null);
  }
  assert.equal(evaluateChangeEffectivenessLedger(ledger, { receiptsConsidered: 10, reworkReceipts: 0 }).evaluations[0].state, 'improved', 'observed zero remains valid');
  assert.equal(evaluateChangeEffectivenessLedger(ledger, { receiptsConsidered: 0, reworkReceipts: 0 }).evaluations[0].state, 'observing');
  const chainLedger = { ...ledger, changes: [{ ...entry, effectiveness: {
    ...entry.effectiveness, primaryMetric: 'completeExecutionChainRate', baseline: { completeExecutionChainRate: 0.5 },
  } }] };
  assert.equal(evaluateChangeEffectivenessLedger(chainLedger, {
    receiptsConsidered: 100, executionChainCount: 1, completeExecutionChainCount: 1,
  }).evaluations[0].state, 'observing', 'receipt volume cannot substitute for chain samples');
  const unknownBaseline = structuredClone(ledger);
  unknownBaseline.changes[0].effectiveness.baseline.reworkRate = null;
  assert.equal(evaluateChangeEffectivenessLedger(unknownBaseline, {
    receiptsConsidered: 10, reworkReceipts: 0,
  }).evaluations[0].state, 'inconclusive');

  // Retained but unfinished needs must survive intake without being accepted
  // or being counted as an improvement just because unrelated metrics improve.
  for (const disposition of ['pending-integration', 'partially-integrated']) {
    const pending = { ...entry, disposition, integrationGaps: ['Actual host execution is not yet verified.'] };
    const pendingLedger = { ...ledger, changes: [pending] };
    assert.deepEqual(auditChangeEffectivenessLedger(pendingLedger), []);
    assert.equal(evaluateChangeEffectivenessLedger(pendingLedger, {
      receiptsConsidered: 10, reworkReceipts: 0,
    }).evaluations[0].state, 'not-applicable');
    delete pending.integrationGaps;
    assert(auditChangeEffectivenessLedger(pendingLedger).includes('changes[0]:integration-gaps'));
  }

  const leaked = structuredClone(ledger);
  leaked.changes[0].source.locatorRef = 'https://chatgpt.com/c/private-session';
  assert(auditChangeEffectivenessLedger(leaked).some((issue) => issue.endsWith(':private-origin-leak')));

  const tampered = structuredClone(ledger);
  tampered.changes[1].id = tampered.changes[0].id;
  assert(auditChangeEffectivenessLedger(tampered).some((issue) => issue.endsWith(':duplicate-id')));
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

process.stdout.write('change effectiveness ledger selftest: PASS\n');
