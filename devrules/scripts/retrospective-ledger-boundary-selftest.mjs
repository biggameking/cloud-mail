#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  observeRetrospectiveConversation,
  recordRetrospectiveReviewPass,
  retrospectiveReviewQueues,
} from './devrules-lib/retrospective-ledger.mjs';

const input = {
  unitRef: 'unit-fixture', contentFingerprint: 'sha256:fixture', pipelineSchemaVersion: 15,
  session: { sourceId: 'fixture', sessionId: 'same-session', completion: { state: 'terminal', finality: 'explicit-terminal' } },
  observedAt: '2026-09-01T00:00:00.000Z',
};
const initial = observeRetrospectiveConversation(null, input);
const reviewed = recordRetrospectiveReviewPass(initial, {
  perspectiveId: 'first', reviewedAt: input.observedAt, novelty: 'no-new-gap',
});
const saturated = recordRetrospectiveReviewPass(reviewed, {
  perspectiveId: 'second', reviewedAt: '2026-09-11T00:00:00.000Z', novelty: 'no-new-gap',
});
for (const [entry, now, queue, state] of [
  [initial, '2026-09-02T00:00:00.000Z', 'initial', 'eligible'],
  [reviewed, '2026-09-02T00:00:00.000Z', 'cooldown', 'reviewed'],
  [reviewed, '2026-09-12T00:00:00.000Z', 'revisit', 'reviewed'],
  [saturated, '2026-09-12T00:00:00.000Z', 'saturated', 'saturated'],
]) {
  const missing = { ...entry, sourcePresent: false };
  const before = structuredClone(missing);
  const restored = observeRetrospectiveConversation(missing, { ...input, observedAt: now });
  assert.equal(restored.sourcePresent, true);
  assert.equal(restored.queueState, queue, `restored ${queue} must not retain source-absent state`);
  assert.equal(restored.state, state);
  assert.equal(retrospectiveReviewQueues({ restored }, { now }).queues[queue].length, 1);
  assert.deepEqual(restored.epochs, entry.epochs, 'restoration must preserve review history');
  assert.deepEqual(missing, before, 'observation must not mutate the prior ledger');
}
const ongoing = observeRetrospectiveConversation({ ...reviewed, sourcePresent: false }, {
  ...input, session: { ...input.session, completion: { state: 'ongoing' } },
  observedAt: '2026-09-12T00:00:00.000Z',
});
assert.equal(ongoing.queueState, 'observing');
assert.equal(ongoing.activeEpochId, '');
assert.equal(ongoing.epochs[0].state, 'reopened');
console.log('Retrospective ledger boundary selftest: PASS');
