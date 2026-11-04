#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  applyGoalEvent,
  continuationDisposition,
  continuationMarker,
  createBranchEpochEvent,
  createContinuationConsumedEvent,
  createContinuationScheduledEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  createGoalEditedEvent,
  createGoalProgressObservedEvent,
  createGoalStatusEvent,
  createEvidenceStaleEvent,
  createProofObservedEvent,
  currentGoalEvidenceCount,
  emptyGoalRuntimeState,
  evaluateGoalCompletion,
  usableGoalProofReceipts,
  parseContinuationMarker,
  replayGoalEvents,
  ticketIsCurrent,
  usageEventForTurn,
} from './devrules-lib/goal/index.mjs';

function apply(state, event) {
  return applyGoalEvent(state, event);
}

function createState(extra = {}) {
  const initial = emptyGoalRuntimeState();
  return apply(initial, createGoalCreatedEvent(initial, {
    id: 'goal-1',
    objective: 'Ship the verified Goal harness without broadening authority.',
    acceptanceCriteria: ['Kernel behavior passes', 'Recovery behavior passes'],
    tokenBudget: 100,
    at: 10,
    ...extra,
  }));
}

function evidence(criterionId, receiptId, suffix = '') {
  return { criterionId, receiptId, summary: `fresh proof ${suffix}`.trim(), verifier: 'node focused-selftest.mjs', artifact: 'test-output' };
}

function observe(state, receiptId, at, success = true) {
  return apply(state, createProofObservedEvent(state, {
    receiptId, kind: 'test-command', summary: `${receiptId} result`, artifact: 'test-output', success, at,
  }));
}

function testCreationAndCompletionGate() {
  let state = createState();
  assert.equal(state.goal.status, 'active');
  assert.deepEqual(evaluateGoalCompletion(state).missing, ['criterion-1', 'criterion-2']);
  assert.throws(() => createGoalStatusEvent(state, { status: 'complete', source: 'model', at: 11 }), /missing current evidence/);

  state = observe(state, 'proof-1', 11);
  state = apply(state, createGoalCheckpointEvent(state, {
    turnId: 'turn-evidence-1', phase: 'P1', summary: 'Kernel verified', acceptanceEvidence: [evidence('criterion-1', 'proof-1')], at: 12,
  }));
  assert.equal(evaluateGoalCompletion(state).ok, false);
  state = observe(state, 'proof-2', 13);
  state = apply(state, createGoalCheckpointEvent(state, {
    turnId: 'turn-evidence-2', phase: 'P4', summary: 'Recovery verified', acceptanceEvidence: [evidence('criterion-2', 'proof-2')], at: 14,
  }));
  assert.equal(evaluateGoalCompletion(state).ok, true);
  state = apply(state, createGoalStatusEvent(state, { status: 'complete', source: 'model', at: 15 }));
  assert.equal(state.goal.status, 'complete');
  assert.equal(continuationDisposition(state).runnable, false);
  assert.throws(() => createGoalEditedEvent(state, { objective: 'Rewrite completed goal', at: 16 }), /completed goal cannot be edited/);
}

function testEditInvalidatesEvidence() {
  let state = createState();
  state = observe(state, 'proof-1', 11);
  state = observe(state, 'proof-2', 12);
  state = apply(state, createGoalCheckpointEvent(state, {
    turnId: 'turn-evidence-all', phase: 'P1', summary: 'All checks passed', acceptanceEvidence: [evidence('criterion-1', 'proof-1'), evidence('criterion-2', 'proof-2')], at: 13,
  }));
  assert.equal(evaluateGoalCompletion(state).ok, true);
  state = apply(state, createGoalEditedEvent(state, {
    objective: 'Ship the revised verified Goal harness.',
    acceptanceCriteria: ['Revised behavior passes'],
    at: 14,
  }));
  assert.equal(state.goal.status, 'active');
  assert.equal(evaluateGoalCompletion(state).ok, false);
  assert.deepEqual(Object.keys(state.evidenceByCriterion), []);

  const acceptanceUpdatedAt = state.goal.acceptanceUpdatedAt;
  const noOpCriteriaEdit = createGoalEditedEvent(state, {
    acceptanceCriteria: ['Revised behavior passes'],
    at: 15,
  });
  assert.equal(noOpCriteriaEdit.acceptanceChanged, false);
  state = apply(state, noOpCriteriaEdit);
  assert.equal(state.goal.acceptanceUpdatedAt, acceptanceUpdatedAt, 'identical criteria must replay without invalidating the acceptance contract');
}

function testEvidenceStaleAfterMutation() {
  let state = createState({ tokenBudget: null });
  state = observe(state, 'proof-1', 11);
  state = apply(state, createGoalCheckpointEvent(state, {
    turnId: 'turn-stable', phase: 'P1', summary: 'Both criteria verified',
    acceptanceEvidence: [evidence('criterion-1', 'proof-1'), evidence('criterion-2', 'proof-1')], at: 12,
  }));
  assert.equal(evaluateGoalCompletion(state).ok, true, 'fresh evidence completes');
  state = apply(state, createEvidenceStaleEvent(state, { reason: 'edit mutated the artifact', at: 13 }));
  assert.equal(state.evidenceStaleAt, 13);
  assert.equal(currentGoalEvidenceCount(state), 0, 'stale evidence must not be presented as current');
  assert.deepEqual(usableGoalProofReceipts(state), [], 'receipts predating invalidation must not be presented as usable');
  const afterMutation = evaluateGoalCompletion(state);
  assert.equal(afterMutation.ok, false, 'a mutation must invalidate completion');
  assert.deepEqual([...afterMutation.stale].sort(), ['criterion-1', 'criterion-2']);
  assert.throws(() => createGoalCheckpointEvent(state, {
    turnId: 'turn-recite-old', phase: 'P2', summary: 're-cite stale receipt',
    acceptanceEvidence: [evidence('criterion-1', 'proof-1')], at: 14,
  }), /predates the last evidence invalidation/);
  state = observe(state, 'proof-fresh', 14);
  state = apply(state, createGoalCheckpointEvent(state, {
    turnId: 'turn-reverify', phase: 'P3', summary: 're-verified after mutation',
    acceptanceEvidence: [evidence('criterion-1', 'proof-fresh'), evidence('criterion-2', 'proof-fresh')], at: 15,
  }));
  assert.equal(currentGoalEvidenceCount(state), 2, 'fresh post-mutation evidence restores the current count');
  assert.deepEqual(usableGoalProofReceipts(state).map((receipt) => receipt.id), ['proof-fresh']);
  assert.equal(evaluateGoalCompletion(state).ok, true, 'a fresh post-mutation receipt restores completion');
}

function testBlockerConvergence() {
  let state = createState({ tokenBudget: null });
  for (let observation = 1; observation <= 3; observation += 1) {
    state = apply(state, createGoalCheckpointEvent(state, {
      turnId: `turn-blocker-${observation}`,
      phase: 'provider-write',
      summary: `Authority blocker observation ${observation}`,
      attempt: {
        key: `authority-audit-${observation}`,
        outcome: 'blocked',
        blockerKind: 'authority',
        blockerKey: 'missing-release-authority',
        authorityClass: 'public-release',
        reason: 'Publishing requires authority not present in the goal.',
        runnableIndependentWork: false,
      },
      at: 10 + observation,
    }));
    assert.equal(state.blocker.observations, observation);
    assert.equal(state.attempt.executeBlockedAction, false);
  }
  assert.throws(() => createGoalCheckpointEvent(state, {
    turnId: 'turn-blocker-4', phase: 'provider-write', summary: 'duplicate', acceptanceEvidence: [],
    attempt: {
      key: 'authority-audit-3', outcome: 'blocked', blockerKind: 'authority',
      authorityClass: 'public-release',
      blockerKey: 'missing-release-authority', reason: 'Still missing authority', runnableIndependentWork: false,
    },
    at: 19,
  }), /unchanged attempt key cannot execute again/);
  assert.throws(() => createGoalCheckpointEvent(state, {
    turnId: 'turn-blocker-3', phase: 'provider-write', summary: 'same-turn duplicate', acceptanceEvidence: [],
    attempt: {
      key: 'authority-audit-4', outcome: 'blocked', blockerKind: 'authority',
      authorityClass: 'public-release',
      blockerKey: 'missing-release-authority', reason: 'Still missing authority', runnableIndependentWork: false,
    },
    at: 19,
  }), /at most once per goal turn/);
  assert.throws(() => createGoalStatusEvent(state, {
    status: 'blocked', source: 'model', reason: 'Missing authority', at: 20,
    blockerAudit: { independentWorkExhausted: true, alternativesExhausted: false },
  }), /alternatives audits/);
  state = apply(state, createGoalProgressObservedEvent(state, {
    guard: {
      noProgressTurnCount: 3,
      lastVisibleSignature: 'sha256:stalled',
      checkpointCount: 0,
      acceptanceEvidenceCount: 0,
      acceptanceEvidenceIds: [],
    },
    reason: 'different-visible-output-without-acceptance-progress',
    at: 20,
  }));
  state = apply(state, createGoalStatusEvent(state, {
    status: 'blocked', source: 'model', reason: 'Missing authority', at: 21,
    blockerAudit: { independentWorkExhausted: true, alternativesExhausted: true },
  }));
  assert.equal(state.goal.status, 'blocked');
  state = apply(state, createGoalStatusEvent(state, { status: 'active', source: 'user', at: 22 }));
  assert.equal(state.blocker, null, 'resume starts a fresh blocker audit');
  assert.equal(state.continuationProgressGuard.noProgressTurnCount, 3, 'resume preserves the acceptance no-progress budget');
}

function testAccountingAndBudget() {
  let state = createState();
  const event = usageEventForTurn(state, { usage: { input: 70, output: 31, cacheRead: 900 }, elapsedSeconds: 4.9, at: 11 });
  state = apply(state, event);
  assert.equal(state.goal.tokensUsed, 101, 'cached input must not count toward the operational budget');
  assert.equal(state.goal.timeUsedSeconds, 4);
  assert.equal(state.goal.status, 'budget_limited');
  assert.throws(() => createGoalStatusEvent(state, { status: 'active', source: 'user', at: 12 }), /tokenBudget is raised/);
  state = apply(state, createGoalEditedEvent(state, { tokenBudget: 200, at: 12 }));
  assert.equal(state.goal.status, 'paused');
  state = apply(state, createGoalStatusEvent(state, { status: 'active', source: 'user', at: 13 }));
  assert.equal(state.goal.status, 'active');
}

function testContinuationTicketsAndReplay() {
  let state = createState({ tokenBudget: null });
  const scheduled = createContinuationScheduledEvent(state, { sessionId: 'session-1', leafId: 'leaf-1', at: 11 });
  assert.equal(scheduled.disposition.runnable, true);
  state = apply(state, scheduled.event);
  const ticket = structuredClone(state.continuation);
  assert.equal(ticketIsCurrent(state, ticket), true);
  const parsedTicket = parseContinuationMarker(continuationMarker(ticket));
  assert.deepEqual(parsedTicket, ticket, 'continuation marker must preserve every ownership field');
  assert.equal(ticketIsCurrent(state, { ...parsedTicket, leafId: 'other-leaf' }), false);
  assert.equal(createContinuationScheduledEvent(state, { sessionId: 'session-1', at: 12 }).event, null);

  const events = [
    createGoalCreatedEvent(emptyGoalRuntimeState(), {
      id: 'goal-replay', objective: 'Replay safely', acceptanceCriteria: ['Replay passes'], tokenBudget: null, at: 1,
    }),
  ];
  const replayed = replayGoalEvents(events, { strict: true });
  assert.equal(replayed.state.goal.id, 'goal-replay');
  const corrupted = replayGoalEvents([...events, { schemaVersion: 99, kind: 'unknown' }]);
  assert.equal(corrupted.state.corrupt, true);
  assert.equal(corrupted.issues.length, 1);
  const forgedStatus = replayGoalEvents([...events, {
    schemaVersion: 1, kind: 'goal_status_changed', goalId: 'goal-replay', source: 'model', status: 'complete', reason: '', at: 2,
  }]);
  assert.equal(forgedStatus.state.corrupt, true, 'replay must reject a forged completion without evidence');
  const forgedEdit = replayGoalEvents([...events, {
    schemaVersion: 1, kind: 'goal_edited', goalId: 'goal-replay', objective: 'Tampered objective',
    acceptanceCriteria: [{ id: 'criterion-1', text: 'Replay passes' }], tokenBudget: null,
    acceptanceChanged: false, at: 2,
  }]);
  assert.equal(forgedEdit.state.corrupt, true, 'replay must reject an edit that hides acceptance invalidation');
  const active = replayGoalEvents(events, { strict: true }).state;
  const pausedEvent = createGoalStatusEvent(active, { status: 'paused', source: 'user', at: 2 });
  const forgedPausedProof = replayGoalEvents([...events, pausedEvent, {
    schemaVersion: 1, kind: 'proof_observed', goalId: 'goal-replay', at: 3,
    receipt: { id: 'forged-proof', kind: 'test', summary: 'forged while paused', artifact: '', success: true, observedAt: 3 },
  }]);
  assert.equal(forgedPausedProof.state.corrupt, true, 'replay must reject proof injected while a goal is paused');

  state = apply(state, createBranchEpochEvent(state, { reason: 'tree navigation', at: 12 }));
  assert.equal(ticketIsCurrent(state, ticket), false);
  assert.throws(() => createContinuationConsumedEvent(state, { observed: ticket, at: 13 }), /stale or unknown/);
  const next = createContinuationScheduledEvent(state, { sessionId: 'session-1', leafId: 'leaf-2', at: 13 });
  state = apply(state, next.event);
  state = apply(state, createContinuationConsumedEvent(state, { observed: state.continuation, at: 14 }));
  assert.equal(state.continuation, null);
}

function testContextPressureStop() {
  const state = createState({ tokenBudget: null });
  assert.equal(continuationDisposition(state).runnable, true, 'an active goal schedules normally without pressure');
  assert.equal(
    continuationDisposition(state, { contextPressure: { critical: false } }).runnable,
    true,
    'non-critical pressure must not hold the continuation',
  );
  const held = continuationDisposition(state, { contextPressure: { critical: true } });
  assert.equal(held.runnable, false, 'critical context pressure must hold the continuation');
  assert.equal(held.reason, 'context-critical');
  const heldSchedule = createContinuationScheduledEvent(state, {
    sessionId: 'session-1', leafId: 'leaf-1', at: 11, contextPressure: { critical: true },
  });
  assert.equal(heldSchedule.event, null, 'no continuation ticket may be scheduled into a critically full window');
  assert.equal(heldSchedule.disposition.reason, 'context-critical');
  // The hold is a transient operational stop, not a pause: usage recovering
  // below the threshold immediately re-enables scheduling.
  assert.equal(
    createContinuationScheduledEvent(state, {
      sessionId: 'session-1', leafId: 'leaf-1', at: 12, contextPressure: { critical: false },
    }).disposition.runnable,
    true,
    'dropping below the threshold must re-enable scheduling without user action',
  );
}

testCreationAndCompletionGate();
testEditInvalidatesEvidence();
testEvidenceStaleAfterMutation();
testBlockerConvergence();
testAccountingAndBudget();
testContinuationTicketsAndReplay();
testContextPressureStop();
process.stdout.write('Goal kernel selftest: PASS\n');
