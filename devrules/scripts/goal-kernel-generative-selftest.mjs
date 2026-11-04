#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  applyGoalEvent,
  createContinuationScheduledEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  createGoalStatusEvent,
  emptyGoalRuntimeState,
  usageEventForTurn,
} from './devrules-lib/goal/index.mjs';

const BASE_SEED = 0x5a17c0de;

function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

for (let caseIndex = 0; caseIndex < 128; caseIndex += 1) {
  const random = generator(BASE_SEED + caseIndex);
  const budget = 20 + Math.floor(random() * 500);
  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: `goal-${caseIndex}`, objective: `Generated accounting case ${caseIndex}`,
    acceptanceCriteria: ['Accounting remains monotonic'], tokenBudget: budget, at: 1,
  }));
  let expectedTokens = 0;
  for (let turn = 0; turn < 40 && state.goal.status === 'active'; turn += 1) {
    const input = Math.floor(random() * 25);
    const output = Math.floor(random() * 12);
    const event = usageEventForTurn(state, { usage: { input, output, cacheRead: 10_000 }, elapsedSeconds: random() * 5, at: 2 + turn });
    if (!event) continue;
    expectedTokens += input + output;
    const previous = state.goal.tokensUsed;
    state = applyGoalEvent(state, event);
    assert.ok(state.goal.tokensUsed >= previous, `seed ${BASE_SEED + caseIndex}: tokens rewound`);
    assert.equal(state.goal.tokensUsed, expectedTokens, `seed ${BASE_SEED + caseIndex}: cached input leaked into budget`);
  }
  assert.equal(state.goal.status === 'budget_limited', state.goal.tokensUsed >= budget);
  const planned = createContinuationScheduledEvent(state, { sessionId: `session-${caseIndex}`, at: 100 });
  assert.equal(Boolean(planned.event), state.goal.status === 'active');
  if (planned.event) {
    state = applyGoalEvent(state, planned.event);
    assert.equal(createContinuationScheduledEvent(state, { sessionId: `session-${caseIndex}`, at: 101 }).event, null);
  }
}

for (let caseIndex = 0; caseIndex < 32; caseIndex += 1) {
  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: `external-${caseIndex}`, objective: 'Continue useful work without terminally blocking on unchanged external state.',
    acceptanceCriteria: ['The goal remains recoverable'], tokenBudget: null, at: 1,
  }));
  for (let observation = 1; observation <= 3; observation += 1) {
    state = applyGoalEvent(state, createGoalCheckpointEvent(state, {
      turnId: `turn-${caseIndex}-${observation}`,
      phase: 'external-state', summary: `Distinct external observation ${observation}`, acceptanceEvidence: [],
      attempt: {
        key: `external-${caseIndex}-${observation}`, outcome: 'blocked', blockerKind: 'external-state',
        blockerKey: `unchanged-provider-${caseIndex}`, reason: 'Provider state has not changed', runnableIndependentWork: false,
      },
      at: 1 + observation,
    }));
  }
  assert.equal(state.blocker.observations, 3);
  assert.equal(state.autonomyDecision.disposition, 'await-external-change');
  assert.equal(state.autonomyDecision.terminalEligible, false);
  assert.throws(() => createGoalStatusEvent(state, {
    status: 'blocked', source: 'model', reason: 'Provider state remains unchanged',
    blockerAudit: { independentWorkExhausted: true, alternativesExhausted: true }, at: 10,
  }), /deterministic terminal blocker decision/);
  assert.equal(state.goal.status, 'active');
}

for (let caseIndex = 0; caseIndex < 32; caseIndex += 1) {
  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: `inferred-${caseIndex}`, objective: 'Reject invented completion conditions.',
    acceptanceCriteria: [
      { id: 'outcome', text: 'The requested outcome is achieved.', source: 'user' },
      { id: 'invented', text: `Every imagined stakeholder ${caseIndex} signs off.`, source: 'agent-inferred', blocking: true },
    ], tokenBudget: null, at: 1,
  }));
  assert.deepEqual(state.goal.acceptanceCriteria.map(({ id }) => id), ['outcome']);
  assert.equal(state.goal.constraintPolicy.considerations[0].id, 'invented');
  assert.equal(state.goal.constraintPolicy.considerations[0].blocking, false);
}

for (let caseIndex = 0; caseIndex < 16; caseIndex += 1) {
  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: `unresolved-${caseIndex}`, objective: 'Require closed evidence before terminal blocking.',
    acceptanceCriteria: ['The exact outcome is achieved.'], tokenBudget: null, at: 1,
  }));
  state = applyGoalEvent(state, createGoalCheckpointEvent(state, {
    turnId: `unresolved-turn-${caseIndex}`,
    phase: 'diagnosis', summary: 'An unproven unresolved obstacle was proposed.', acceptanceEvidence: [],
    attempt: {
      key: `unresolved-${caseIndex}`, outcome: 'blocked', blockerKind: 'unresolved',
      blockerKey: `unresolved-${caseIndex}`, reason: 'No solution was found immediately', runnableIndependentWork: false,
    },
    at: 2,
  }));
  assert.equal(state.autonomyDecision.disposition, 'reject-blocker');
  assert.equal(state.blocker, null);
  assert.equal(state.goal.status, 'active');
}

process.stdout.write(`Goal kernel generative selftest: PASS (seed=${BASE_SEED}, accounting=128, external=32, inferred=32, unresolved=16)\n`);
