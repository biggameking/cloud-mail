#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  applyGoalEvent,
  continuationDisposition,
  createContinuationScheduledEvent,
  createGoalCreatedEvent,
  createGoalSessionGenerationEvent,
  createGoalStatusEvent,
  createGoalWaitStartedEvent,
  createGoalWakeEvent,
  createManagedRunCancelledEvent,
  createManagedRunErrorEvent,
  createManagedRunPolicyEvent,
  createManagedRunStartedEvent,
  createManagedRunStateEvent,
  createOwnedToolVisibilityAdapter,
  currentGoalWaitTicket,
  emptyGoalProgressGuard,
  emptyGoalRuntimeState,
  reconcileGoalProgressGuard,
  replayGoalEvents,
  usageEventForTurn,
  waitTicketIsCurrent,
} from './devrules-lib/goal/index.mjs';

function apply(state, event) {
  return applyGoalEvent(state, event);
}

function createActiveGoal(id = 'goal-d1') {
  let state = emptyGoalRuntimeState();
  const events = [createGoalCreatedEvent(state, {
    id,
    objective: 'Exercise durable waiting and managed-run without weakening proof.',
    acceptanceCriteria: ['A current successful receipt proves completion'],
    tokenBudget: 100,
    at: 10,
  })];
  state = apply(state, events[0]);
  events.push(createGoalSessionGenerationEvent(state, {
    sessionId: 'session-a', reason: 'initial session claim', at: 10,
  }));
  state = apply(state, events[1]);
  return { state, events };
}

function startWait(state, overrides = {}) {
  const event = createGoalWaitStartedEvent(state, {
    waitId: 'wait-1', reason: 'provider job is pending', deadlineAt: 100,
    ownerId: 'provider-job-7', sessionId: 'session-a', at: 12, ...overrides,
  });
  return { event, state: apply(state, event) };
}

function testAbsoluteDeadlineAndSingleFlight() {
  let { state, events } = createActiveGoal();
  const scheduled = createContinuationScheduledEvent(state, { sessionId: 'session-a', leafId: 'leaf-a', at: 12 });
  state = apply(state, scheduled.event);
  events.push(scheduled.event);
  const waiting = startWait(state);
  state = waiting.state;
  events.push(waiting.event);
  assert.equal(state.continuation, null, 'waiting cancels automatic continuation');
  assert.equal(continuationDisposition(state).reason, 'goal-waiting');
  const originalTicket = currentGoalWaitTicket(state);
  assert.equal(waitTicketIsCurrent(state, originalTicket), true);

  const usage = usageEventForTurn(state, {
    usage: { input: 3, output: 2 }, elapsedSeconds: 20, turnStartedAt: 10, at: 13,
  });
  state = apply(state, usage);
  events.push(usage);
  assert.equal(state.goal.tokensUsed, 5, 'tokens actually spent before/while entering wait remain accounted');
  assert.equal(state.goal.timeUsedSeconds, 2, 'active elapsed stops at the wait start');
  assert.equal(usageEventForTurn(state, { elapsedSeconds: 3_600, turnStartedAt: 13, at: 14 }), null, 'offline waiting accrues no active elapsed');

  const restored = replayGoalEvents(events, { strict: true }).state;
  assert.deepEqual(currentGoalWaitTicket(restored), originalTicket, 'absolute wait ownership survives replay');
  assert.throws(() => createGoalWakeEvent(restored, {
    observed: originalTicket, source: 'deadline', ownerId: 'provider-job-7',
    sessionId: 'session-a', at: 99,
  }), /not due/);
  const due = createGoalWakeEvent(restored, {
    observed: originalTicket, source: 'deadline', ownerId: 'provider-job-7',
    sessionId: 'session-a', leafId: 'leaf-due', at: 100,
  });
  const awake = apply(restored, due);
  assert.equal(awake.waiting, null);
  assert.equal(awake.continuation.sequence, 2, 'wake atomically creates exactly one next continuation ticket');
  assert.throws(() => createGoalWakeEvent(awake, {
    observed: originalTicket, source: 'deadline', ownerId: 'provider-job-7', sessionId: 'session-a', at: 101,
  }), /stale or unknown/);
  assert.equal(replayGoalEvents([...events, due, due]).state.corrupt, true, 'a duplicate due timer cannot replay a second wake');
}

function testReloadExternalWakeForkAndReplacement() {
  let { state } = createActiveGoal('goal-reload');
  state = startWait(state).state;
  const staleTimer = currentGoalWaitTicket(state);
  state = apply(state, createGoalSessionGenerationEvent(state, {
    sessionId: 'session-a', reason: 'session reload', at: 13,
  }));
  const reloadedTicket = currentGoalWaitTicket(state);
  assert.equal(reloadedTicket.sessionGeneration, staleTimer.sessionGeneration + 1);
  assert.equal(waitTicketIsCurrent(state, staleTimer), false, 'a timer captured before reload is stale');
  assert.throws(() => createGoalWakeEvent(state, {
    observed: staleTimer, source: 'external', ownerId: 'provider-job-7', sessionId: 'session-a', at: 14,
  }), /stale or unknown/);
  assert.throws(() => createGoalWakeEvent(state, {
    observed: reloadedTicket, source: 'external', ownerId: 'wrong-owner', sessionId: 'session-a', at: 14,
  }), /ownership mismatch/);
  state = apply(state, createGoalWakeEvent(state, {
    observed: reloadedTicket, source: 'external', ownerId: 'provider-job-7',
    sessionId: 'session-a', leafId: 'leaf-external', at: 14,
  }));
  assert.equal(state.continuation.sequence, 1, 'an exact external event performs one wake');

  let replacement = createActiveGoal('goal-replacement').state;
  replacement = startWait(replacement).state;
  replacement = apply(replacement, createGoalSessionGenerationEvent(replacement, {
    sessionId: 'session-b', reason: 'session replacement', at: 13,
  }));
  assert.equal(replacement.goal.status, 'paused');
  assert.equal(replacement.waiting, null, 'session replacement cannot transfer wake ownership to a new lineage');

  let forked = createActiveGoal('goal-fork').state;
  forked = startWait(forked).state;
  forked = apply(forked, createGoalStatusEvent(forked, {
    status: 'paused', source: 'runtime', reason: 'paused before fork', at: 13,
  }));
  assert.equal(forked.waiting, null, 'fork pause invalidates the inherited timer');
  assert.equal(forked.blocker, null, 'waiting is not represented as a blocker');
}

function testManagedRunContractAndProofIsolation() {
  let { state } = createActiveGoal('goal-run');
  assert.throws(() => createManagedRunStartedEvent(state, {
    runId: 'run-1', adapterId: 'adapter:test', sessionGeneration: state.sessionGeneration, at: 12,
  }), /disabled/);
  state = apply(state, createManagedRunPolicyEvent(state, { enabled: true, source: 'user', at: 12 }));
  state = apply(state, createManagedRunStartedEvent(state, {
    runId: 'run-1', adapterId: 'adapter:test', sessionGeneration: state.sessionGeneration, at: 13,
  }));
  assert.equal(continuationDisposition(state).reason, 'managed-run-active');
  assert.throws(() => createManagedRunStartedEvent(state, {
    runId: 'run-collision', adapterId: 'adapter:test', sessionGeneration: state.sessionGeneration, at: 14,
  }), /collision/);
  state = apply(state, createManagedRunStateEvent(state, {
    runId: 'run-1', sessionGeneration: state.sessionGeneration, status: 'succeeded',
    summary: 'upstream summary says everything passed', at: 14,
  }));
  assert.equal(continuationDisposition(state).runnable, true);
  assert.throws(() => createGoalStatusEvent(state, {
    status: 'complete', source: 'model', at: 15,
  }), /missing current evidence/, 'managed-run success summaries never satisfy the receipt gate');

  state = apply(state, createManagedRunStartedEvent(state, {
    runId: 'run-2', adapterId: 'adapter:test', sessionGeneration: state.sessionGeneration, at: 15,
  }));
  state = apply(state, createManagedRunCancelledEvent(state, {
    runId: 'run-2', sessionGeneration: state.sessionGeneration, source: 'user', reason: 'user stopped it', at: 16,
  }));
  assert.equal(state.managedRun.status, 'cancelled');
  state = apply(state, createManagedRunStartedEvent(state, {
    runId: 'run-3', adapterId: 'adapter:test', sessionGeneration: state.sessionGeneration, at: 17,
  }));
  state = apply(state, createManagedRunErrorEvent(state, {
    runId: 'run-3', sessionGeneration: state.sessionGeneration, error: 'adapter disconnected', at: 18,
  }));
  assert.equal(state.managedRun.status, 'error');
  assert.throws(() => createManagedRunStateEvent(state, {
    runId: 'run-3', sessionGeneration: state.sessionGeneration - 1, status: 'succeeded', at: 19,
  }), /stale|generation/);
}

function testProgressAndToolVisibilityGuards() {
  let guard = emptyGoalProgressGuard();
  let result = reconcileGoalProgressGuard(guard, {
    visibleOutput: 'still working', checkpointCount: 0, acceptanceEvidenceCount: 0, acceptanceEvidenceIds: [], attemptedTool: false,
  });
  guard = result.state;
  assert.equal(result.pause, false);
  result = reconcileGoalProgressGuard(guard, {
    visibleOutput: 'different wording', checkpointCount: 0, acceptanceEvidenceCount: 0, acceptanceEvidenceIds: [], attemptedTool: false,
  });
  guard = result.state;
  assert.equal(result.state.noProgressTurnCount, 2, 'different prose does not count as Goal progress');
  assert.equal(result.pause, false);
  result = reconcileGoalProgressGuard(guard, {
    visibleOutput: '', checkpointCount: 0, acceptanceEvidenceCount: 0, acceptanceEvidenceIds: [], attemptedTool: true,
  });
  guard = result.state;
  assert.equal(result.state.noProgressTurnCount, 3, 'an attempted tool does not reset the no-progress guard');
  assert.equal(result.pause, false, 'no-progress selects recovery without pausing the Goal');
  assert.equal(result.requiresAdaptation, true);
  result = reconcileGoalProgressGuard(result.state, {
    visibleOutput: '', checkpointCount: 1, acceptanceEvidenceCount: 0, acceptanceEvidenceIds: [], attemptedTool: false,
  });
  assert.equal(result.state.noProgressTurnCount, 4, 'a caller that observes after pausing cannot make bookkeeping look like progress');
  assert.equal(result.pause, false);
  result = reconcileGoalProgressGuard(result.state, {
    visibleOutput: '', checkpointCount: 1, acceptanceEvidenceCount: 1,
    acceptanceEvidenceIds: ['criterion:criterion-1:receipt:proof-new'], attemptedTool: false,
  });
  assert.equal(result.state.noProgressTurnCount, 0, 'new current criterion evidence resets the no-progress guard');
  assert.equal(result.pause, false);

  let activeTools = ['read', 'bash', 'record_goal_checkpoint', 'update_goal'];
  const visibility = createOwnedToolVisibilityAdapter({
    getActiveTools: () => activeTools,
    setActiveTools: (next) => { activeTools = next; },
  });
  visibility.hide(['bash', 'read']);
  assert.deepEqual(visibility.hiddenByAdapter(), ['bash', 'read']);
  activeTools = activeTools.filter((name) => name !== 'update_goal');
  visibility.restore();
  assert.deepEqual(activeTools.sort(), ['bash', 'read', 'record_goal_checkpoint'], 'restore adds only tools this adapter hid');
  assert.deepEqual(visibility.missingRequired(['record_goal_checkpoint', 'update_goal']), ['update_goal']);
}

testAbsoluteDeadlineAndSingleFlight();
testReloadExternalWakeForkAndReplacement();
testManagedRunContractAndProofIsolation();
testProgressAndToolVisibilityGuards();
process.stdout.write('Goal wait/managed-run selftest: PASS\n');
