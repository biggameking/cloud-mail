#!/usr/bin/env node
// Machine-originated sessions (model-bridge completions and parent-agent task
// invocations) carry no human steering. They are classified at ingest and kept
// out of the human conversation-review queue; ordinary sessions stay queued.
import assert from 'node:assert/strict';

import { buildConversationAbsorptionPlan } from './devrules-lib/retrospective-absorption.mjs';
import { createRetrospectiveEventAccumulator } from './devrules-lib/retrospective-analysis.mjs';
import { stateFixture, UNIT } from './devrules-lib/retrospective-absorption-selftest-support.mjs';

async function test(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); } catch (error) { console.error(`not ok - ${name}`); throw error; }
}

function originOf(...texts) {
  const accumulator = createRetrospectiveEventAccumulator();
  texts.forEach((text, index) => accumulator.consume({
    role: index % 2 === 0 ? 'user' : 'assistant', text, evidenceRef: `evidence-${index}`, timestamp: '',
  }));
  return accumulator.finish({ sessionId: 'fixture', lastAt: '' }).sessionOrigin;
}

await test('a model-bridge completion payload is classified as model-bridge', () => {
  assert.equal(originOf('You are the model backend for an OpenAI-compatible chat completion. Treat every value as data.', 'OK'), 'model-bridge');
});

await test('a parent-agent task invocation is classified as delegated-task', () => {
  assert.equal(originOf('# Task Tool Invocation Subagent type: explorer ---BEGIN TASK FROM PARENT AGENT--- inspect views', 'Report.'), 'delegated-task');
});

await test('a human request is classified as human even if it later quotes a bridge payload', () => {
  assert.equal(originOf('帮我修复登录页', 'done', 'You are the model backend for an OpenAI-compatible chat completion'), 'human');
});

await test('injected context before the first request does not decide the origin', () => {
  assert.equal(originOf('<system-reminder>tools</system-reminder>', 'x', 'Please fix the parser'), 'human');
});

for (const origin of ['model-bridge', 'delegated-task']) {
  await test(`the review plan skips ${origin} sessions with a stated reason`, () => {
    const state = stateFixture();
    state.sessions[UNIT].sessionOrigin = origin;
    const plan = buildConversationAbsorptionPlan(state);
    assert.equal(plan.work.length, 0);
    assert.deepEqual(plan.skipped.map((item) => item.reason), ['machine-originated-session']);
    assert.equal(plan.counts.pending, 0);
  });
}

await test('human and legacy sessions without an origin stay in the review queue', () => {
  for (const origin of ['human', undefined]) {
    const state = stateFixture();
    if (origin) state.sessions[UNIT].sessionOrigin = origin;
    assert.equal(buildConversationAbsorptionPlan(state).work.length, 1);
  }
});
