#!/usr/bin/env node
// Oracle: changing the executor cannot change the Goal contract, accumulated
// cost, pause state, evidence or failure fuse, and the old executor loses writes.
import assert from 'node:assert/strict';
import * as source from './devrules-lib/goal/index.mjs';
import * as bundle from '../integrations/deepseek-harness/package/lib/goal/index.mjs';
let checks = 0;
for (const kernel of [source, bundle]) {
  let state = kernel.applyGoalEvent(kernel.emptyGoalRuntimeState(), kernel.createGoalCreatedEvent(kernel.emptyGoalRuntimeState(), {
    id: 'existing-goal', objective: 'Finish the existing contract.', acceptanceCriteria: [{ id: 'verify', text: 'Existing check passes.' }], tokenBudget: 1000, at: 10,
  }));
  state = kernel.applyGoalEvent(state, kernel.createGoalSessionGenerationEvent(state, { sessionId: 'old', reason: 'original owner', at: 11 }));
  state.goal.tokensUsed = 321;
  state.goal.timeUsedSeconds = 17;
  state.continuationProgressGuard.noProgressTurnCount = 2;
  state.evidenceByCriterion.verify = { receiptIds: ['proof'], current: true };
  const fields = { attemptKey: 'rotation-1', sourceSessionId: 'old', successorSessionId: 'fresh', receiptRef: 'host-receipt:goal-rotation-1' };
  for (const status of ['active', 'paused', 'budget_limited', 'blocked']) {
    const before = structuredClone({ ...state, goal: { ...state.goal, status } });
    const release = kernel.createGoalExecutionReleaseEvent(before, fields);
    const retired = kernel.applyGoalEvent(before, release);
    const imported = kernel.createGoalExecutionImportEvent(retired, fields);
    const next = kernel.replayGoalEvents([imported], { strict: true }).state;
    assert.deepEqual(next.goal, before.goal);
    assert.deepEqual(next.continuationProgressGuard, before.continuationProgressGuard);
    assert.deepEqual(next.evidenceByCriterion, before.evidenceByCriterion);
    assert.equal(next.sessionId, 'fresh');
    assert.equal(next.sessionGeneration, before.sessionGeneration + 1);
    assert.equal(next.executionTransfer.status, 'adopted');
    assert.equal(kernel.continuationDisposition(retired).runnable, false);
    assert.throws(() => kernel.applyGoalEvent(retired, { schemaVersion: 1, kind: 'goal_cleared', at: 12 }), /released/);
    assert.throws(() => kernel.createGoalExecutionReleaseEvent(retired, fields), /already/);
    assert.throws(() => kernel.applyGoalEvent(next, imported), /empty/);
    const tampered = structuredClone(imported); tampered.snapshot.goal.tokensUsed = 0;
    assert.throws(() => kernel.applyGoalEvent(kernel.emptyGoalRuntimeState(), tampered), /digest/);
    assert.throws(() => kernel.createGoalExecutionImportEvent(retired, { ...fields, successorSessionId: 'other' }), /exact/);
    checks += 12;
  }
  for (const unsafe of [{ waiting: { id: 'wait' } }, { continuation: { id: 'pending' } }, { managedRun: { status: 'running' } }, { corrupt: true }]) {
    assert.throws(() => kernel.createGoalExecutionReleaseEvent({ ...state, ...unsafe }, fields)); checks++;
  }
  assert.throws(() => kernel.createGoalExecutionReleaseEvent(state, { ...fields, sourceSessionId: 'foreign' }), /source/); checks++;
}
console.log(JSON.stringify({ status: 'pass', checks, owners: ['source', 'generated-dsh'] }));
