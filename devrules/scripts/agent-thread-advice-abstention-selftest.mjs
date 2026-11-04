import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as advice from './devrules-lib/agent-thread-advice.mjs';
import { IDENTIFIER, emptyAgentThreadRegistry } from './devrules-lib/agent-thread-contract.mjs';
import { emptyAgentBridgeState, hashAgentHandle } from './devrules-lib/agent-bridge-contract.mjs';
import { planAgentThreadMutation } from './devrules-lib/agent-thread-state-machine.mjs';
import { planAgentBridgeMutation } from './devrules-lib/agent-bridge-state-machine.mjs';

const ABSTAIN = '__devrules_abstain__';
const now = new Date('2026-09-22T03:00:00.000Z');
const earlier = n => new Date(now.getTime() - n);
const project = path.resolve('synthetic-abstention-project');
const handle = 'synthetic-abstention-test-handle';
function fixture(laneId = 'review') {
  const owner = { initiativeId: 'abstention', actorRole: 'main', actorThreadId: 'main' };
  const revisions = { anchorRevision: 'a1', planRevision: 'p1', baseSha: 'a'.repeat(40) };
  let registry = planAgentThreadMutation(emptyAgentThreadRegistry(), 'init', {
    ...owner, ...revisions, repo: project, mainHost: 'host', mainThreadId: 'main',
    mainCoreResponsibilities: ['Direction and acceptance'], maxExecutors: 1,
  }, earlier(4000)).registry;
  registry = planAgentThreadMutation(registry, 'register', {
    ...owner, laneId, theme: 'Read-only evidence review', host: 'host', threadId: 'review-thread',
    modelRole: 'read-only-second-opinion', hostCapabilities: { create: false, resume: true, send: true, wait: true, inspect: true, interrupt: false },
    modelBinding: { provider: 'original', model: 'unchanged', effort: 'high', observedAt: earlier(3000).toISOString(), fallbackPolicy: 'explicit-only' },
    bridgeAgentId: 'review-agent', worktree: project,
  }, earlier(3000)).registry;
  let bridge = planAgentBridgeMutation(emptyAgentBridgeState(), 'register', {
    agentId: 'review-agent', surface: 'host', semanticRole: 'read-only-verifier', repo: project, worktree: project,
    baseSha: revisions.baseSha, threadRef: 'review-thread', capabilities: { pull: true, push: false, acknowledge: true, report: true, heartbeat: true },
  }, { now: earlier(3000), registrationHandleHash: hashAgentHandle(handle) }).state;
  bridge = planAgentBridgeMutation(bridge, 'heartbeat', { agentId: 'review-agent', agentHandle: handle }, { now: earlier(1000) }).state;
  return { registry, bridge, now, input: { ...owner, ...revisions, requestId: 'q1', goal: 'Choose a reviewer for a bounded read-only task',
    maxEffect: 'local-read', allowedLaneIds: [laneId], excludedLaneIds: [], requestedAt: earlier(500).toISOString(),
    expiresAt: new Date(now.getTime() + 60000).toISOString(), heartbeatMaxAgeMs: 10000,
    decisionPolicy: { provider: 'fixture', model: 'fixture-v1', metric: 'fixture-confidence', minConfidence: 0.8 },
  } };
}
const prepare = f => advice.buildAgentThreadAdvice(f);
function decide(f, laneId) {
  const p = prepare(f);
  f.input.decision = { requestId: f.input.requestId, snapshotDigest: p.snapshotDigest, laneId,
    provider: 'fixture', model: 'fixture-v1', metric: 'fixture-confidence', confidence: 0.95, evidenceRef: 'synthetic-only' };
  return prepare(f);
}
function assertNoEffects(result) {
  assert.equal(result.applied, false); assert.equal(result.hostAction, null);
  assert.equal(result.modelCalls, 0); assert.equal(result.executionAuthorized, false);
}

test('prepared Choice explicitly offers abstention even when one eligible lane exists', () => {
  const r = prepare(fixture());
  assert.equal(r.status, 'prepared');
  assert.deepEqual(r.question.choices.map(c => c.id), ['review', ABSTAIN]);
  assert.equal(r.candidates.length, 1, 'abstention is not a registered candidate');
  assert.match(r.question.prompt, /insufficient|not suitable|none/i);
  assertNoEffects(r);
});
test('abstention id cannot collide with a valid registered lane', () => {
  assert.equal(advice.AGENT_THREAD_ABSTAIN_CHOICE, ABSTAIN);
  assert.equal(IDENTIFIER.test(ABSTAIN), false);
});
test('provider can return the offered abstention option without fake lane mapping', () => {
  const f = fixture(); const before = structuredClone({ registry: f.registry, bridge: f.bridge });
  const r = decide(f, ABSTAIN);
  assert.equal(r.status, 'abstained'); assert.equal(r.reason, 'decision-abstained'); assert.equal(r.laneId, null);
  assert.deepEqual({ registry: f.registry, bridge: f.bridge }, before); assertNoEffects(r);
});
test('TypeSafe criteria projection retains the explicit abstention option', () => {
  const r = prepare(fixture());
  const criteria = Object.fromEntries(r.question.choices.map(c => [c.id, c.description]));
  assert.ok(Object.hasOwn(criteria, ABSTAIN));
  assert.match(criteria[ABSTAIN], /insufficient|not suitable|none/i);
});
test('legacy null abstention remains supported without a fabricated confidence', () => {
  const f = fixture(); const p = prepare(f);
  f.input.decision = { requestId: 'q1', snapshotDigest: p.snapshotDigest, laneId: null };
  assert.equal(prepare(f).reason, 'decision-abstained');
});
test('abstention still must match the current request and snapshot', () => {
  for (const key of ['requestId', 'snapshotDigest']) {
    const f = fixture(); decide(f, ABSTAIN); f.input.decision[key] = 'old';
    assert.equal(prepare(f).reason, 'decision-snapshot-mismatch');
  }
});
test('actual lanes named none or abstain remain actual candidates', () => {
  for (const laneId of ['none', 'abstain']) {
    const f = fixture(laneId); const r = decide(f, laneId);
    assert.equal(r.status, 'advised'); assert.equal(r.laneId, laneId); assertNoEffects(r);
  }
});
test('unknown near-abstention identifiers cannot become exit aliases or candidates', () => {
  const f = fixture(); const r = decide(f, ABSTAIN + '-different');
  assert.equal(r.status, 'abstained'); assert.equal(r.reason, 'decision-lane-unknown');
});
test('explicit original choice stays authoritative and no-model', () => {
  const f = fixture(); f.input.preferredLaneId = 'review';
  const r = decide(f, ABSTAIN);
  assert.equal(r.reason, 'explicit-choice'); assert.equal(r.laneId, 'review'); assertNoEffects(r);
});
test('no eligible candidates do not require a model to select abstention', () => {
  const f = fixture(); f.input.excludedLaneIds = ['review'];
  const r = prepare(f); assert.equal(r.status, 'abstained'); assert.equal(r.question, undefined); assertNoEffects(r);
});
