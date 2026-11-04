#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { goalFixture } from './watcher-goal-test-support.mjs';


test('registered native service runs exact Goal and reads actual strict-gate proof', async (t) => {
  const f = await goalFixture(t); const binding = await f.service.describe(f.ctx);
  assert.equal((await f.service.readProof(f.ctx, binding.goalRef)).ok, false);
  assert.equal((await f.execute()).status, 'completed');
  assert.equal(f.calls(), 1); assert.equal(f.state.managedRun.status, 'succeeded');
  assert.equal(f.state.continuation, null);
  const proof = await f.service.readProof(f.ctx, binding.goalRef);
  assert.equal(proof.ok, true); assert.equal(proof.verifierId, 'devrules-goal-gate-v2');
  assert.match(proof.subjectRevision, /^sha256:[a-f0-9]{64}$/);
  assert.equal(proof.evidence[0].ref, 'goal-proof:native-goal:receipt-criterion-1');
});

test('paused native Goal resumes only through explicit linked execution', async (t) => {
  const f = await goalFixture(t, { status: 'paused' });
  assert.equal((await f.service.describe(f.ctx)).goalId, f.state.goal.id);
  await f.execute(); assert.equal(f.state.goal.status, 'active'); assert.equal(f.calls(), 1);
});

test('unchanged accepted native Goal needs no repeated implementation', async (t) => {
  const f = await goalFixture(t); await f.execute();
  await f.execute({ attemptId: 'next-attempt' }); assert.equal(f.calls(), 1);
});

test('source changes invalidate actual native proof instead of echoing an earlier pass', async (t) => {
  const f = await goalFixture(t); await f.execute(); const b = await f.service.describe(f.ctx);
  await fs.writeFile(f.filename, 'regression');
  assert.equal((await f.service.readProof(f.ctx, b.goalRef)).ok, false);
});

test('native counterevidence, missing receipt, wrong bindings and role alias remain rejected', async (t) => {
  const variations = [
    (s) => { s.strict.receiptsById.negative = { ...s.strict.receiptsById['receipt-criterion-1'], receiptId: 'negative', status: 'fail' }; },
    (s) => { delete s.strict.receiptsById['receipt-criterion-1']; },
    (s) => { s.strict.receiptsById['receipt-criterion-1'].bindings = { ...s.strict.receiptsById['receipt-criterion-1'].bindings, candidate: 'foreign' }; },
    (s) => { s.strict.verdictsByCriterion['criterion-1'].evaluator = { role: 'evaluator', actorId: 'source-observer', contextId: 'observer-criterion-1' }; },
    (s) => { s.strict.pendingCandidate = { identity: 'not-promoted' }; },
  ];
  for (const mutate of variations) {
    const f = await goalFixture(t); await f.execute(); const b = await f.service.describe(f.ctx); mutate(f.state);
    assert.equal((await f.service.readProof(f.ctx, b.goalRef)).ok, false);
  }
});

test('contract, generation, host session, repository and objective changes invalidate the link', async (t) => {
  for (const mutate of [
    (f) => { f.state.goal.objective = 'different'; },
    (f) => { f.state.sessionGeneration++; },
    (f) => { f.state.branchEpoch++; },
    (f) => { f.state.strict.contractRegisteredAt++; },
    (f) => { f.setSession('foreign-session'); },
    (f) => { f.ctx.cwd = f.temp; },
  ]) {
    const f = await goalFixture(t); const b = await f.service.describe(f.ctx); mutate(f);
    await assert.rejects(f.service.readProof(f.ctx, b.goalRef), /changed|session/);
  }
});

test('unsupported test/runtime/UI modalities fail before any native write', async (t) => {
  for (const modality of ['test', 'runtime-observation', 'provider-readback', 'visual-diff']) {
    const f = await goalFixture(t); f.state.strict.contractsByCriterion['criterion-1'].requiredModalities = [modality];
    await assert.rejects(f.execute(), /static-analysis/);
    assert.equal(f.calls(), 0); assert.equal(await fs.readFile(f.filename, 'utf8'), 'pending');
  }
});

test('explicit scopes, idle host, waiting Goal and foreign managed run are enforced', async (t) => {
  const f = await goalFixture(t);
  for (const allowedPaths of [[], ['.'], ['../outside'], ['/root'], ['source.txt', 'source.txt'], ['.git/config']]) await assert.rejects(f.execute({ allowedPaths }));
  f.ctx.isIdle = () => false; await assert.rejects(f.execute(), /host turn/); f.ctx.isIdle = () => true;
  f.ctx.hasPendingMessages = () => true; await assert.rejects(f.execute(), /host turn/); f.ctx.hasPendingMessages = () => false;
  f.state.waiting = {}; await assert.rejects(f.execute(), /not runnable/); f.state.waiting = null;
  f.state.managedRun = { id: 'foreign', status: 'running' }; await assert.rejects(f.execute(), /existing Goal/);
  assert.equal(f.calls(), 0);
});

test('pre-dispatch cancellation grants no native managed run or writes', async (t) => {
  const f = await goalFixture(t); const c = new AbortController(); c.abort();
  await assert.rejects(f.execute({ signal: c.signal })); assert.equal(f.calls(), 0); assert.equal(f.state.managedRun, null);
});

test('failure retains the exact uncertain attempt while independent Goal work stays active', async (t) => {
  const f = await goalFixture(t); f.setRound(async () => { throw new Error('provider interrupted'); });
  await assert.rejects(f.execute(), /provider interrupted/);
  assert.equal(f.state.managedRun.status, 'cancelled'); assert.equal(f.state.goal.status, 'active');
});

test('partial progress uses native acceptance; no-progress round stops without hidden retries', async (t) => {
  const f = await goalFixture(t, { count: 2 });
  f.setRound(async () => {
    if (f.calls() === 1) { await fs.writeFile(f.filename, 'criterion-1'); await f.observeAccepted(0); }
    f.state.strict.nextRoundSequence++;
  });
  await assert.rejects(f.execute(), /no new accepted criterion/);
  assert.equal(f.calls(), 2); assert.equal(f.state.goal.status, 'active');
});

test('uncooperative native execution remains owned until it actually settles', async (t) => {
  const f = await goalFixture(t); let release; let entered;
  const ready = new Promise((resolve) => { entered = resolve; }); const finish = new Promise((resolve) => { release = resolve; });
  f.setRound(async () => { entered(); await finish; throw new Error('cancelled after real settle'); });
  const b = await f.service.describe(f.ctx); const first = f.execute(); first.catch(() => {});
  await ready; f.service.cancel(); await sleep(5);
  await assert.rejects(f.execute({ attemptId: 'second' }), /owns this Goal/);
  assert.equal((await f.service.reconcile(f.ctx, b.goalRef, 'attempt-1')).outcome, 'unknown');
  release(); await assert.rejects(first, /real settle/);
  assert.equal(f.state.managedRun.status, 'cancelled');
});

test('restart reconciliation requires exact durable native success and fresh gate', async (t) => {
  const f = await goalFixture(t); const b = await f.service.describe(f.ctx); await f.execute();
  const restarted = f.freshService();
  assert.equal((await restarted.reconcile(f.ctx, b.goalRef, 'attempt-1')).outcome, 'applied');
  assert.equal((await restarted.reconcile(f.ctx, b.goalRef, 'foreign')).outcome, 'unknown');
  f.state.managedRun.status = 'cancelled'; assert.equal((await restarted.reconcile(f.ctx, b.goalRef, 'attempt-1')).outcome, 'unknown');
});

test('disabled/non-Git/bad fingerprint workspace never creates trusted proof', async (t) => {
  for (const observation of [{ ready: false }, { ready: true, observation: { mode: 'non-git' } }, { ready: true, observation: { mode: 'git', fingerprint: 'fake' } }]) {
    const f = await goalFixture(t); await f.execute(); const b = await f.service.describe(f.ctx); f.setObservation(observation);
    await assert.rejects(f.service.readProof(f.ctx, b.goalRef), /workspace evidence/);
  }
});


test('actual native event profile is accepted while a handwritten strict profile is rejected', async (t) => {
  const f = await goalFixture(t);
  assert.equal(f.state.strict.acceptanceProfile.kind, 'generic');
  assert.equal((await f.execute()).status, 'completed');
  assert.equal(f.calls(), 1);
  const g = await goalFixture(t);
  g.state.strict.acceptanceProfile.kind = 'strict';
  await assert.rejects(g.execute(), /static-analysis/);
  assert.equal(g.calls(), 0);
  assert.throws(() => g.nativeEvents.createGoalStatusEvent(g.state, {
    status: 'complete', source: 'runtime', at: Math.trunc(g.now() / 1000),
  }), /unsupported runtime status/);
});
