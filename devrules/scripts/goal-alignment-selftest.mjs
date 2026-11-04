#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  alignedGoalCheckpointCount,
  applyGoalEvent,
  createContinuationScheduledEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  continuationPrompt,
  emptyGoalRuntimeState,
  goalContractDigest,
  replayGoalEvents,
} from './devrules-lib/goal/index.mjs';

let state = emptyGoalRuntimeState();
const created = createGoalCreatedEvent(state, {
  id: 'alignment-goal', objective: 'Complete a bounded long-horizon initiative',
  acceptanceCriteria: ['Migration passes', 'Audit passes'], at: 1,
});
state = applyGoalEvent(state, created);
const digest = goalContractDigest(state.goal);

const legacy = createGoalCheckpointEvent(state, {
  phase: 'legacy', summary: 'A historical checkpoint without alignment', turnId: 'turn-1', at: 2,
});
state = applyGoalEvent(state, legacy);
assert.equal(alignedGoalCheckpointCount(state), 0, 'legacy checkpoints replay but do not reset the aligned progress guard');

assert.throws(() => createGoalCheckpointEvent(state, {
  phase: 'P1', summary: 'stale', turnId: 'turn-2', requireAlignment: true,
  alignment: {
    objectiveDigest: '0'.repeat(64), phaseId: 'P1', criterionIds: ['criterion-1'],
    plannedAction: 'Migrate the first module', scopeDelta: 'none',
  }, at: 3,
}), /objective digest is stale/);

assert.throws(() => createGoalCheckpointEvent(state, {
  phase: 'P1', summary: 'unknown criterion', turnId: 'turn-2', requireAlignment: true,
  alignment: {
    objectiveDigest: digest, phaseId: 'P1', criterionIds: ['criterion-999'],
    plannedAction: 'Migrate the first module', scopeDelta: 'none',
  }, at: 3,
}), /unknown criterion/);

const aligned = createGoalCheckpointEvent(state, {
  phase: 'migration', summary: 'Migration tranche aligned', turnId: 'turn-2', requireAlignment: true,
  alignment: {
    objectiveDigest: digest, phaseId: 'migration', criterionIds: ['criterion-1'],
    plannedAction: 'Run the migration verification', scopeDelta: 'none',
  }, at: 3,
});
state = applyGoalEvent(state, aligned);
assert.equal(alignedGoalCheckpointCount(state), 1);
assert.deepEqual(state.checkpoints.at(-1).alignment.criterionIds, ['criterion-1']);

const scopeChange = createGoalCheckpointEvent(state, {
  phase: 'migration', summary: 'A scope decision is required', turnId: 'turn-3', requireAlignment: true,
  alignment: {
    objectiveDigest: digest, phaseId: 'migration', criterionIds: ['criterion-1'],
    plannedAction: 'Replace the target data model', scopeDelta: 'requires-user',
  }, at: 4,
});
state = applyGoalEvent(state, scopeChange);
assert.equal(alignedGoalCheckpointCount(state), 1, 'a scope change awaiting user authority is not eligible progress');

const scheduled = createContinuationScheduledEvent(state, { sessionId: 'session-1', at: 5 });
assert(scheduled.event);
const prompt = continuationPrompt(state, scheduled.event.ticket);
assert.match(prompt, new RegExp(digest));
assert.match(prompt, /Latest progress alignment: phase=migration/);
assert.match(prompt, /scopeDelta=requires-user/);
assert.match(prompt, /Do not spend a turn producing checkpoint-only progress/i);

const replayed = replayGoalEvents([created, legacy, aligned, scopeChange]);
assert.equal(replayed.issues.length, 0);
assert.equal(alignedGoalCheckpointCount(replayed.state), 1);
assert.equal(replayed.state.checkpoints[0].alignment, null, 'legacy checkpoint events remain replayable');

console.log('goal alignment selftest: PASS');
