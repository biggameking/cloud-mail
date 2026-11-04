#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

import { validateSeoExecutionRecord } from './seo-execution-audit.mjs';
import { validateSeoPaidReadAction } from './devrules-lib/seo-paid-read-audit.mjs';

const evidenceById = new Map([['paid-rank-evidence', {}]]);

function paidAction(overrides = {}) {
  return {
    id: 'paid-rank-read',
    capabilityId: 'paid-rank-research',
    effect: 'paid_read',
    target: 'normalized example.invalid host scope in US/en',
    status: 'executed',
    authorityStatus: 'approved',
    estimatedCost: 8,
    costEstimateCheckedAt: '2026-08-16T00:06:00.000Z',
    approvedCostCeiling: 10,
    actualCost: 7,
    costReconciliation: 'within_ceiling',
    costReconciledAt: '2026-08-16T00:08:00.000Z',
    currency: 'credits',
    idempotencyKey: 'example.invalid|US|en|rank-read|2026-08-16',
    evidenceRef: 'paid-rank-evidence',
    performedAt: '2026-08-16T00:07:00.000Z',
    ...overrides,
  };
}

function findings(action) {
  return validateSeoPaidReadAction(action, { field: 'externalActions[0]', evidenceById });
}

function assertCode(action, code) {
  const errors = findings(action);
  assert(errors.some((error) => error.code === code), `${code} missing:\n${JSON.stringify(errors, null, 2)}`);
}

function paidRecordFromExample(example) {
  const record = structuredClone(example);
  const capability = record.capabilities.find(({ id }) => id === 'directory-submission');
  Object.assign(capability, {
    kind: 'query_rank_backlink',
    provider: 'project-selected paid research provider',
    effect: 'read',
    annotations: { readOnly: true, destructive: false, openWorld: true, paid: true },
    outputRef: 'artifacts/actions/paid-rank-read.json',
    limitations: ['Third-party rank observations remain estimates.'],
  });
  const action = record.externalActions.at(-1);
  for (const key of [
    'authorizationReceiptId', 'attemptId', 'outcomeStatus', 'placementQuality',
    'reconciliation', 'publicPlacement',
  ]) delete action[key];
  Object.assign(action, {
    effect: 'paid_read',
    target: 'normalized example.invalid host scope in US/en',
    estimatedCost: 8,
    costEstimateCheckedAt: '2026-08-16T00:06:00.000Z',
    approvedCostCeiling: 10,
    actualCost: 7,
    costReconciliation: 'within_ceiling',
    costReconciledAt: '2026-08-16T00:08:00.000Z',
    currency: 'credits',
    idempotencyKey: 'example.invalid|US|en|rank-read|2026-08-16',
    performedAt: '2026-08-16T00:07:00.000Z',
  });
  return record;
}

assert.deepEqual(findings(paidAction()), []);
assert.deepEqual(findings(paidAction({ status: 'failed', actualCost: 3 })), []);
assert.deepEqual(findings(paidAction({ actualCost: null, costReconciliation: 'pending' })), []);
assert.deepEqual(findings(paidAction({
  status: 'planned',
  authorityStatus: 'pending',
  costEstimateCheckedAt: undefined,
  approvedCostCeiling: undefined,
  actualCost: undefined,
  costReconciliation: undefined,
  costReconciledAt: undefined,
  performedAt: undefined,
})), []);

assertCode(paidAction({ approvedCostCeiling: undefined }), 'PAID_COST_CEILING');
assertCode(paidAction({ estimatedCost: 11 }), 'PAID_COST_ESTIMATE_EXCEEDS_CEILING');
assertCode(paidAction({ costEstimateCheckedAt: '2026-08-16T00:07:30.000Z' }), 'PAID_COST_ESTIMATE_ORDER');
assertCode(paidAction({ actualCost: 12, costReconciliation: 'over_ceiling' }), 'PAID_COST_CEILING_BREACH');
assertCode(paidAction({ actualCost: 3, costReconciliation: 'not_incurred' }), 'PAID_COST_RECONCILIATION');
assertCode(paidAction({ evidenceRef: 'missing' }), 'UNKNOWN_EVIDENCE');

const example = JSON.parse(await fs.readFile(
  new URL('../templates/seo/examples/seo-execution-record.example.json', import.meta.url),
  'utf8',
));
const integrated = paidRecordFromExample(example);
assert.equal(validateSeoExecutionRecord(integrated).valid, true);
integrated.status = 'running';
integrated.externalActions.at(-1).actualCost = null;
integrated.externalActions.at(-1).costReconciliation = 'pending';
assert.equal(validateSeoExecutionRecord(integrated).valid, true);
integrated.status = 'complete';
assert(
  validateSeoExecutionRecord(integrated).errors.some(({ code }) => code === 'COMPLETE_WITH_UNRECONCILED_COST'),
  'a complete record must reconcile paid-read cost',
);

console.log('seo paid read audit selftest: PASS');
