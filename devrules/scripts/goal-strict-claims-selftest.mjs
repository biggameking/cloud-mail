#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  STRICT_GATE_ACTOR_ID,
  applyGoalEvent,
  createGoalCreatedEvent,
  createGoalCheckpointEvent,
  createGoalStatusEvent,
  createProofObservedEvent,
  createStrictClaimsRegisteredEvent,
  createStrictEvidenceStaleEvent,
  createStrictReceiptObservedEvent,
  createStrictVerdictRecordedEvent,
  emptyGoalRuntimeState,
  evaluateGoalCompletion,
  strictInvalidatedCriterionIds,
} from './devrules-lib/goal/index.mjs';

function apply(state, event, journal) {
  journal?.push(structuredClone(event));
  return applyGoalEvent(state, event);
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

const bindings = {
  project: 'project:goal-v2-fixture',
  revision: 'git:fixture-revision',
  candidate: 'candidate:fixture-1',
  environment: 'node:selftest',
  externalState: '',
};

function claim(criterionId, statement, dependency, modality) {
  return {
    criterionId,
    statement,
    criticality: 'critical',
    requiredModalities: [modality],
    dependencies: [dependency],
    bindings,
    freshness: { mode: 'revision-bound', maxAgeSeconds: null },
  };
}

function receipt(receiptId, criterionId, status, modality, producerId, contextId, suffix = '') {
  return {
    receiptId,
    criterionId,
    status,
    modality,
    summary: `${status} observation ${suffix}`.trim(),
    bindings,
    artifact: {
      kind: 'command-output',
      locator: `selftest://${receiptId}`,
      digest: digest(`${receiptId}:${status}:${suffix}`),
    },
    producer: { role: 'producer', actorId: producerId, contextId },
  };
}

function verdict(criterionId, receiptIds, evaluatorId, contextId, options = {}) {
  return {
    criterionId,
    status: options.status || 'pass',
    summary: options.summary || 'independent structured evaluation',
    receiptIds,
    counterevidenceReceiptIds: options.counterevidenceReceiptIds || [],
    evaluator: { role: 'evaluator', actorId: evaluatorId, contextId },
  };
}

const journal = [];
let state = emptyGoalRuntimeState();
state = apply(state, createGoalCreatedEvent(state, {
  id: 'goal-strict-fixture',
  objective: 'Prove strict claim separation and scoped invalidation',
  acceptanceCriteria: ['Runtime behavior passes', 'Documentation contract passes'],
  tokenBudget: null,
  at: 1,
}), journal);

const claims = [
  claim('criterion-1', 'Runtime behavior passes', { kind: 'path', value: 'src/runtime', match: 'prefix' }, 'test'),
  claim('criterion-2', 'Documentation contract passes', { kind: 'path', value: 'docs/contract.md', match: 'exact' }, 'static-analysis'),
];
const gateActor = { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'gate-context-1' };
state = apply(state, createStrictClaimsRegisteredEvent(state, { claims, gateActor, at: 2 }), journal);
assert.equal(state.strict.contractsByCriterion['criterion-1'].digest.startsWith('sha256:'), true);

// Legacy free-text verifier evidence remains replayable but has no completion
// authority after strict claims are explicitly registered.
state = apply(state, createProofObservedEvent(state, {
  receiptId: 'legacy-self-proof', kind: 'test', summary: 'executor says complete', artifact: 'free text', success: true, at: 3,
}), journal);
state = apply(state, createGoalCheckpointEvent(state, {
  turnId: 'legacy-turn', phase: 'legacy-proof', summary: 'self-authored evidence',
  acceptanceEvidence: [{
    criterionId: 'criterion-1', receiptId: 'legacy-self-proof', summary: 'claimed complete',
    verifier: 'executor-self-verifier', artifact: 'free text',
  }],
  at: 4,
}), journal);
assert.equal(state.evidenceByCriterion['criterion-1'].verifier, 'executor-self-verifier');
assert.throws(() => createGoalStatusEvent(state, { status: 'complete', source: 'model', at: 5 }), /strict completion rejected/);

// Exact bindings and role separation are admission checks, not prompt advice.
assert.throws(() => createStrictReceiptObservedEvent(state, {
  receipt: { ...receipt('wrong-binding', 'criterion-1', 'pass', 'test', 'executor-a', 'executor-context-a'), bindings: { ...bindings, candidate: 'candidate:other' } },
  at: 5,
}), /bindings do not match/);

state = apply(state, createStrictReceiptObservedEvent(state, {
  receipt: receipt('runtime-pass-1', 'criterion-1', 'pass', 'test', 'executor-a', 'executor-context-a'),
  at: 5,
}), journal);
assert.throws(() => createStrictVerdictRecordedEvent(state, {
  verdict: verdict('criterion-1', ['runtime-pass-1'], 'executor-a', 'evaluator-context-a'),
  at: 6,
}), /evaluator cannot alias a receipt producer/);
state = apply(state, createStrictVerdictRecordedEvent(state, {
  verdict: verdict('criterion-1', ['runtime-pass-1'], 'evaluator-a', 'evaluator-context-a'),
  at: 6,
}), journal);

state = apply(state, createStrictReceiptObservedEvent(state, {
  receipt: receipt('docs-pass-1', 'criterion-2', 'pass', 'static-analysis', 'executor-b', 'executor-context-b'),
  at: 7,
}), journal);
state = apply(state, createStrictVerdictRecordedEvent(state, {
  verdict: verdict('criterion-2', ['docs-pass-1'], 'evaluator-b', 'evaluator-context-b'),
  at: 8,
}), journal);
assert.equal(evaluateGoalCompletion(state, { at: 9 }).ok, true);

// Fresh contradictory raw evidence invalidates the prior verdict and blocks a
// false-complete claim even if the evaluator omits that receipt.
state = apply(state, createStrictReceiptObservedEvent(state, {
  receipt: receipt('runtime-fail-1', 'criterion-1', 'fail', 'test', 'probe-a', 'probe-context-a', 'regression'),
  at: 9,
}), journal);
let completion = evaluateGoalCompletion(state, { at: 10 });
assert.equal(completion.ok, false);
assert.ok(completion.details['criterion-1'].issues.includes('unresolved-counterevidence'));
assert.throws(() => createGoalStatusEvent(state, { status: 'complete', source: 'model', at: 10 }), /strict completion rejected/);

// A known runtime change invalidates only the runtime claim. Documentation
// evidence remains current and the stale negative receipt no longer poisons a
// changed candidate scope.
const runtimeImpact = { mode: 'known', paths: ['src/runtime/worker.mjs'], identities: [] };
const runtimeStale = createStrictEvidenceStaleEvent(state, { reason: 'runtime implementation changed', impact: runtimeImpact, at: 10 });
assert.deepEqual(runtimeStale.invalidatedCriterionIds, ['criterion-1']);
state = apply(state, runtimeStale, journal);
completion = evaluateGoalCompletion(state, { at: 11 });
assert.deepEqual(completion.stale, ['criterion-1']);
assert.deepEqual(completion.details['criterion-2'].issues, []);

state = apply(state, createStrictReceiptObservedEvent(state, {
  receipt: receipt('runtime-pass-2', 'criterion-1', 'pass', 'test', 'executor-c', 'executor-context-c', 'after repair'),
  at: 11,
}), journal);
state = apply(state, createStrictVerdictRecordedEvent(state, {
  verdict: verdict('criterion-1', ['runtime-pass-2'], 'evaluator-c', 'evaluator-context-c'),
  at: 12,
}), journal);
assert.equal(evaluateGoalCompletion(state, { at: 13 }).ok, true);

// An unrelated known change has an empty invalidation set; an unknown impact
// remains fail-closed and invalidates every claim.
const unrelated = createStrictEvidenceStaleEvent(state, {
  reason: 'unrelated source changed',
  impact: { mode: 'known', paths: ['src/unrelated.mjs'], identities: [] },
  at: 13,
});
assert.deepEqual(unrelated.invalidatedCriterionIds, []);
state = apply(state, unrelated, journal);
assert.equal(evaluateGoalCompletion(state, { at: 14 }).ok, true);
const unknown = createStrictEvidenceStaleEvent(state, {
  reason: 'mutation impact could not be resolved',
  impact: { mode: 'unknown', paths: [], identities: [] },
  at: 14,
});
assert.deepEqual(unknown.invalidatedCriterionIds, ['criterion-1', 'criterion-2']);
const beforeUnknown = state;
state = apply(state, unknown, journal);
assert.deepEqual(evaluateGoalCompletion(state, { at: 15 }).stale, ['criterion-1', 'criterion-2']);

const tampered = structuredClone(unknown);
tampered.invalidatedCriterionIds = ['criterion-1'];
assert.throws(() => applyGoalEvent(beforeUnknown, tampered), /not canonical/);

// The event journal remains replayable without relying on in-memory objects.
let replayed = emptyGoalRuntimeState();
for (const event of journal) replayed = applyGoalEvent(replayed, structuredClone(event));
assert.deepEqual(replayed, state);

// Generated dependency probes preserve the exact/prefix and unknown-impact
// invariants without invalidating non-intersecting claims by coincidence.
for (let index = 0; index < 128; index += 1) {
  const selected = strictInvalidatedCriterionIds(state.strict, {
    mode: 'known',
    paths: [index % 2 === 0 ? `src/runtime/generated-${index}.mjs` : `docs/generated-${index}.md`],
    identities: [],
  });
  assert.deepEqual(selected, index % 2 === 0 ? ['criterion-1'] : []);
}

console.log('Goal strict claims selftest: PASS (dependency probes=128)');
