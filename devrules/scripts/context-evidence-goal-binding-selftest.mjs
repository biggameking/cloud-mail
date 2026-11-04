#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  applyGoalEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  createProofObservedEvent,
  emptyGoalRuntimeState,
  evaluateGoalCompletion,
} from './devrules-lib/goal/index.mjs';

function createState() {
  const initial = emptyGoalRuntimeState();
  return applyGoalEvent(initial, createGoalCreatedEvent(initial, {
    id: 'context-evidence-goal',
    objective: 'Verify that context evidence remains a reference, not proof authority.',
    acceptanceCriteria: ['Canonical verification passes'],
    at: 1,
  }));
}

const reference = {
  evidenceId: 'ctx-evidence-0123456789abcdef01234567',
  sourceDigest: `sha256:${'a'.repeat(64)}`,
};

let state = createState();
const failed = createProofObservedEvent(state, {
  receiptId: 'failed-proof',
  kind: 'test-command',
  summary: 'A referenced observation still failed.',
  success: false,
  contextEvidenceRefs: [reference, reference],
  at: 2,
});
assert.equal(failed.receipt.success, false);
assert.deepEqual(failed.receipt.contextEvidenceRefs, [reference]);
state = applyGoalEvent(state, failed);
assert.equal(state.proofReceipts['failed-proof'].success, false);
assert.throws(() => createGoalCheckpointEvent(state, {
  turnId: 'turn-failed',
  phase: 'verification',
  summary: 'Bind the failed receipt to prove it cannot satisfy the gate.',
  acceptanceEvidence: [{
    criterionId: 'criterion-1',
    receiptId: 'failed-proof',
    summary: 'Referenced but failed',
    verifier: 'node scripts/context-evidence-goal-binding-selftest.mjs',
    artifact: 'selftest',
  }],
  at: 3,
}), /requires an observed successful proof receipt/);
assert.equal(evaluateGoalCompletion(state).ok, false);

const legacyState = createState();
const legacyEvent = createProofObservedEvent(legacyState, {
  receiptId: 'legacy-proof',
  kind: 'test-command',
  summary: 'Legacy receipt without context evidence.',
  success: true,
  at: 2,
});
assert.deepEqual(legacyEvent.receipt.contextEvidenceRefs, []);
assert.deepEqual(applyGoalEvent(legacyState, legacyEvent).proofReceipts['legacy-proof'].contextEvidenceRefs, []);

assert.throws(() => createProofObservedEvent(createState(), {
  receiptId: 'bad-proof',
  kind: 'test-command',
  summary: 'Invalid reference identity.',
  success: true,
  contextEvidenceRefs: [{ evidenceId: 'bad', sourceDigest: reference.sourceDigest }],
  at: 2,
}), /evidenceId is invalid/);

const replayedLegacyEvent = structuredClone(legacyEvent);
delete replayedLegacyEvent.receipt.contextEvidenceRefs;
assert.deepEqual(
  applyGoalEvent(createState(), replayedLegacyEvent).proofReceipts['legacy-proof'].contextEvidenceRefs,
  [],
);

process.stdout.write('Context evidence Goal binding selftest: PASS\n');
