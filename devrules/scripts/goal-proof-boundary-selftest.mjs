#!/usr/bin/env node
import assert from 'node:assert/strict';
import * as canonical from './devrules-lib/goal/index.mjs';
import * as projected from '../integrations/deepseek-harness/package/lib/goal/index.mjs';

for (const [label, api] of [['canonical', canonical], ['DSH projection', projected]]) {
  let initial = api.emptyGoalRuntimeState();
  initial = api.applyGoalEvent(initial, api.createGoalCreatedEvent(initial, {
    id: 'isolated-proof-fixture', objective: 'Verify fixture behavior', acceptanceCriteria: ['Test passes'], at: 1,
  }));
  const proof = { receiptId: 'p1', kind: 'test', summary: 'fixture result', at: 2 };
  const snapshot = structuredClone(initial);
  for (const success of ['false', 'true', 1, 0, {}, [], null, undefined]) {
    assert.throws(() => api.createProofObservedEvent(initial, { ...proof, success }), /success must be a boolean/, `${label}: ${JSON.stringify(success)}`);
    assert.deepEqual(initial, snapshot, 'rejected input must not mutate current state');
  }
  const failed = api.applyGoalEvent(initial, api.createProofObservedEvent(initial, { ...proof, success: false }));
  assert.equal(failed.proofReceipts.p1.success, false);
  assert.equal(api.evaluateGoalCompletion(failed).ok, false);
  const passed = api.applyGoalEvent(initial, api.createProofObservedEvent(initial, { ...proof, success: true }));
  const complete = api.applyGoalEvent(passed, api.createGoalCheckpointEvent(passed, {
    turnId: 't', phase: 'verify', summary: 'fixture', at: 3,
    acceptanceEvidence: [{ criterionId: 'criterion-1', receiptId: 'p1', summary: 'fixture', verifier: 'node fixture', artifact: 'output' }],
  }));
  assert.equal(api.evaluateGoalCompletion(complete).ok, true, 'real successful proof remains usable');
}
console.log('goal proof boundary selftest: PASS');
