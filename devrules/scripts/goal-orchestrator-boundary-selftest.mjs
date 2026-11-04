#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { applyGoalEvent, createGoalCreatedEvent, createStrictClaimsRegisteredEvent, emptyGoalRuntimeState, STRICT_GATE_ACTOR_ID } from './devrules-lib/goal/index.mjs';
import { createGoalOrchestrator } from './devrules-lib/goal/orchestrator.mjs';
import { createGoalOrchestrator as createDshOrchestrator } from '../integrations/deepseek-harness/package/lib/goal/orchestrator.mjs';

const repository = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-goal-claim-scope-'));
const digest = `sha256:${crypto.createHash('sha256').update('fixture').digest('hex')}`;
function fixtureState() {
  let state = emptyGoalRuntimeState();
  state = applyGoalEvent(state, createGoalCreatedEvent(state, {
    id: 'goal-claim-scope', objective: 'Observe two independent criteria', acceptanceCriteria: ['First criterion', 'Second criterion'], tokenBudget: null, at: 1,
  }));
  return applyGoalEvent(state, createStrictClaimsRegisteredEvent(state, {
    claims: state.goal.acceptanceCriteria.map(({ id, text }) => ({
      criterionId: id, statement: text, criticality: 'required', requiredModalities: ['runtime-observation'],
      dependencies: [{ kind: 'path', value: 'fixture.txt', match: 'exact' }],
      bindings: { project: 'project:fixture', revision: 'git:fixture', candidate: 'candidate:fixture', environment: 'node:fixture', externalState: '' },
      freshness: { mode: 'revision-bound', maxAgeSeconds: null },
    })),
    gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'gate-fixture' }, at: 2,
  }));
}
async function run(create, scenario, state) {
  const verdict = (criterionId) => ({ criterionId, status: 'pass', summary: 'observed fixture', receiptIds: [`receipt-${criterionId}`], counterevidenceReceiptIds: [] });
  const receipt = (criterionId) => ({
    receiptId: `receipt-${criterionId}`, criterionId, status: 'pass', modality: 'runtime-observation', summary: 'fixture observation',
    bindings: state.strict.contractsByCriterion[criterionId].bindings,
    artifact: { kind: 'runtime-readback', locator: 'fixture://readback', digest },
    producer: { role: 'producer', actorId: 'probe-fixture', contextId: 'probe-context' },
  });
  return create({ invokeRole: async ({ role, payload }) => {
    if (role === 'manager') return { actorId: 'manager-fixture', contextId: 'manager-context', output: {
      action: 'evaluate-only', phase: 'fixture', instruction: 'Observe only the selected first criterion.', claimIds: ['criterion-1'],
    } };
    assert.equal(role, 'evaluator');
    assert.deepEqual(payload.claims.map(({ criterionId }) => criterionId), ['criterion-1']);
    const verdicts = scenario === 'outside-verdict' ? [verdict('criterion-2')]
      : scenario === 'duplicate-verdict' ? [verdict('criterion-1'), verdict('criterion-1')] : [verdict('criterion-1')];
    const observations = scenario === 'outside-verdict' ? [receipt('criterion-2')]
      : scenario === 'outside-receipt' ? [receipt('criterion-1'), receipt('criterion-2')] : [receipt('criterion-1')];
    return { actorId: 'evaluator-fixture', contextId: 'evaluator-context', observations,
      output: { status: 'pass', summary: 'fixture evaluation', verdicts } };
  } }).runRound({ state, repository, taskId: `fixture-${scenario}`, allowedPaths: ['fixture.txt'] });
}
try {
  for (const create of [createGoalOrchestrator, createDshOrchestrator]) {
    for (const scenario of ['outside-verdict', 'outside-receipt', 'duplicate-verdict']) {
      const state = fixtureState(), before = structuredClone(state);
      await assert.rejects(run(create, scenario, state), (error) => error.code === 'GOAL_EVALUATOR_CLAIMS_INVALID');
      assert.deepEqual(state, before, 'rejected evaluator output must not mutate caller state');
    }
    const result = await run(create, 'selected-only', fixtureState());
    assert.deepEqual(Object.keys(result.state.strict.verdictsByCriterion), ['criterion-1']);
    assert.deepEqual(Object.keys(result.state.strict.receiptsById), ['receipt-criterion-1']);
    assert.equal(result.completion.ok, false, 'unselected required criteria remain unproven');
  }
} finally {
  await fs.rm(repository, { recursive: true, force: true });
}
console.log('Goal orchestrator boundary selftest: PASS');
