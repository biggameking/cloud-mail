#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { readWatcherRegistry } from './devrules-lib/watcher-store.mjs';
import { fixture, legacyFixture } from './watcher-test-support.mjs';

async function scenario(t, options = {}) { const f = await fixture(options); t.after(f.dispose); return f; }

test('dry-run is filesystem and verifier inert; explicit contract gates start', async (t) => {
  const f = await scenario(t, { criteria: [] });
  const before = await fs.readFile(f.stateFile);
  await assert.rejects(f.call('start'), /criteria/);
  await f.call('configure', { criteria: ['actual criterion'], apply: false });
  let calls = 0;
  const result = await f.call('complete', { apply: false }, { verifyEvidence: () => { calls++; } });
  assert.equal(result.status, 'dry-run'); assert.equal(calls, 0);
  assert((await fs.readFile(f.stateFile)).equals(before));
});

test('dependency priority, independent acceptance, waiting readback and completion', async (t) => {
  const f = await scenario(t);
  await f.call('enqueue', { item: 'verify', title: 'Verify artifact', priority: 20 });
  await f.call('enqueue', { item: 'publish', title: 'Prepare publication', priority: 90, dependsOn: ['verify'] });
  await f.call('start');
  const first = (await f.call('tick')).dispatch;
  assert.equal(first.item.id, 'verify');
  await assert.rejects(f.call('accept', { item: 'verify', lease: 'wrong', evidence: f.artifact }, f.services), /stale/);
  await assert.rejects(f.call('accept', { item: 'verify', lease: first.lease.token, evidence: 'fake' }, f.services), /unknown evidence/);
  await f.call('accept', { item: 'verify', lease: first.lease.token, evidence: f.artifact }, f.services);
  const second = (await f.call('tick')).dispatch;
  assert.equal(second.item.id, 'publish');
  await f.call('wait', { item: 'publish', lease: second.lease.token, until: new Date(+f.now() + 60_000).toISOString(), reason: 'wait for resource' });
  f.advance(61_000);
  const before = await fs.readFile(f.stateFile);
  assert.equal((await f.call('status')).summary.counts.waiting, 1);
  assert((await fs.readFile(f.stateFile)).equals(before), 'status may not persist or simulate a wake');
  assert.equal((await f.call('tick')).status, 'reconciliation-required');
  await f.call('reconcile', { item: 'publish' }, f.services);
  const retry = (await f.call('claim')).dispatch;
  await f.call('accept', { item: 'publish', lease: retry.lease.token, evidence: f.artifact }, f.services);
  await f.call('complete', { evidence: f.artifact }, f.services);
  assert.equal((await f.call('status')).mission.status, 'completed');
  assert.equal((await f.call('doctor')).status, 'pass');
  assert.equal((await fs.stat(f.stateFile)).mode & 0o777, 0o600);
  assert((await readWatcherRegistry(f.stateFile)).missions[0].events.length > 10);
});

test('all criteria, current evidence, independent context and candidate revision required', async (t) => {
  const f = await scenario(t, { criteria: ['artifact', 'second criterion'] });
  const dispatch = await f.start();
  const accept = (overrides) => f.call('accept', { item: 'work', lease: dispatch.lease.token, evidence: f.artifact }, {
    verifyEvidence: async (...args) => ({ ...await f.services.verifyEvidence(...args), ...overrides }) });
  await assert.rejects(accept({ criterionIds: ['c2'] }), /criteria/);
  await assert.rejects(accept({ verifierContextId: dispatch.lease.contextId }), /executor/);
  await assert.rejects(accept({ observedAt: undefined }), /timestamp/);
  await assert.rejects(accept({ expiresAt: f.now().toISOString() }), /stale/);
  await assert.rejects(accept({ subjectRevision: '' }), /subjectRevision/);
  await assert.rejects(accept({ subjectDigest: 'foreign' }), /subject/);
  await accept({});
  await assert.rejects(f.call('complete', { evidence: f.artifact }, {
    verifyEvidence: async (...args) => ({ ...await f.services.verifyEvidence(...args), criterionIds: ['c1'] }) }), /criteria/);
  await f.call('complete', { evidence: f.artifact }, f.services);
});

test('pause during verification invalidates the proof without blocking control writes', async (t) => {
  const f = await scenario(t); const dispatch = await f.start();
  let release; let entered;
  const ready = new Promise((resolve) => { entered = resolve; });
  const waiting = new Promise((resolve) => { release = resolve; });
  const accepting = f.call('accept', { item: 'work', lease: dispatch.lease.token, evidence: f.artifact }, {
    verifyEvidence: async (...args) => { entered(); await waiting; return f.services.verifyEvidence(...args); } });
  await ready; await f.call('pause'); release();
  await assert.rejects(accepting, /changed during verification/);
  const state = (await f.call('status')).mission;
  assert.equal(state.status, 'paused'); assert.equal(state.workItems[0].status, 'uncertain'); assert.equal(state.lease, null);
  await f.call('resume'); assert.equal((await f.call('tick')).status, 'reconciliation-required');
});

test('renewal does not invalidate a current proof or consume an attempt', async (t) => {
  const f = await scenario(t); const dispatch = await f.start();
  await f.call('accept', { item: 'work', lease: dispatch.lease.token, evidence: f.artifact }, {
    verifyEvidence: async (...args) => { f.advance(1_000); await f.call('renew', { item: 'work', lease: dispatch.lease.token }); return f.services.verifyEvidence(...args); } });
  assert.equal((await f.call('status')).mission.workItems[0].attempts, 1);
});

test('expiry during a slow verifier rejects proof at the commit boundary', async (t) => {
  const f = await scenario(t); await f.start();
  const state = (await f.call('status')).mission;
  await assert.rejects(f.call('accept', { item: 'work', lease: state.lease.token, evidence: f.artifact }, {
    verifyEvidence: async (...args) => { f.advance(901_000); return f.services.verifyEvidence(...args); } }), /stale/);
});

test('wait/requeue cannot bypass total or causally unchanged dispatch budgets', async (t) => {
  const f = await scenario(t, { maxAttempts: 2 }); let dispatch = await f.start();
  for (let attempt = 1; attempt <= 2; attempt++) {
    assert.equal(dispatch.item.attempts, attempt);
    await f.call('wait', { item: 'work', lease: dispatch.lease.token, reason: 'same unavailable resource', until: new Date(+f.now() + 60_000).toISOString() });
    f.advance(61_000); await f.call('tick');
    await f.call('reconcile', { item: 'work' }, f.services);
    dispatch = (await f.call('tick')).dispatch;
  }
  assert.equal(dispatch, undefined);
  await assert.rejects(f.call('requeue', { item: 'work' }), /budget/);
  assert.equal((await f.call('status')).mission.workItems[0].attempts, 2);
});

test('model/owner change and failure wording do not reset no-progress count', async (t) => {
  const f = await scenario(t, { maxAttempts: 20 }); let dispatch = await f.start();
  for (let i = 0; i < 3; i++) {
    await f.call('fail', { item: 'work', lease: dispatch.lease.token, reason: `model-${i} failed` });
    await f.call('reconcile', { item: 'work' }, f.services);
    dispatch = (await f.call('tick', { owner: `provider-${i + 1}` })).dispatch;
  }
  assert.equal(dispatch, undefined); assert.equal((await f.call('status')).mission.workItems[0].attempts, 3);
});

test('applied effects go to verification only, including interrupted verification', async (t) => {
  const f = await scenario(t); await f.start(); f.advance(901_000); await f.call('tick');
  const applied = { reconcileEffects: async (...args) => ({ ...await f.services.reconcileEffects(...args), outcome: 'applied' }) };
  await f.call('reconcile', { item: 'work' }, applied);
  const verify = (await f.call('tick')).dispatch;
  assert.equal(verify.mode, 'verify'); assert.equal(verify.item.attempts, 1);
  const originalContext = verify.item.lastAttempt.executionContextId;
  await assert.rejects(f.call('accept', { item: 'work', lease: verify.lease.token, evidence: f.artifact }, {
    verifyEvidence: async (...args) => ({ ...await f.services.verifyEvidence(...args), verifierContextId: originalContext }) }), /executor/);
  await f.call('fail', { item: 'work', lease: verify.lease.token, reason: 'verification transport failed' });
  await f.call('reconcile', { item: 'work' }, f.services);
  const second = (await f.call('tick')).dispatch;
  assert.equal(second.mode, 'verify'); assert.equal(second.item.attempts, 1);
});

test('unknown, unquiesced, stale or self-authored readback cannot release uncertain work', async (t) => {
  const f = await scenario(t); const dispatch = await f.start(); f.advance(901_000); await f.call('tick');
  for (const override of [{ quiesced: false }, { subjectDigest: 'wrong' }, { observedAt: '2020-01-01T00:00:00Z' }, { verifierContextId: dispatch.lease.contextId }]) {
    await assert.rejects(f.call('reconcile', { item: 'work' }, { reconcileEffects: async (...args) => ({ ...await f.services.reconcileEffects(...args), ...override }) }));
  }
  await f.call('reconcile', { item: 'work' }, { reconcileEffects: async (...args) => ({ ...await f.services.reconcileEffects(...args), outcome: 'unknown' }) });
  assert.equal((await f.call('tick')).status, 'reconciliation-required');
});

test('terminal states cannot resume, complete again, enqueue or accept', async (t) => {
  const f = await scenario(t); await f.start(); await f.call('stop');
  for (const command of ['resume', 'complete', 'enqueue', 'tick', 'configure', 'wake']) await assert.rejects(f.call(command, { item: 'work', title: 'extra', criteria: ['changed'] }, f.services));
  assert.equal((await f.call('status')).mission.status, 'stopped');
});

test('state, event, lease and checksum changes are detected, never repaired on read', async (t) => {
  const f = await scenario(t); await f.start();
  const bytes = await fs.readFile(f.stateFile);
  for (const mutate of [
    (v) => { v.missions[0].objective = 'changed'; },
    (v) => { v.missions[0].workItems[0].status = 'completed'; },
    (v) => { v.missions[0].lease.fence += 1; },
    (v) => { v.missions[0].events[0].payload = {}; },
    (v) => { v.missions = []; },
  ]) {
    const value = JSON.parse(bytes); mutate(value); await fs.writeFile(f.stateFile, JSON.stringify(value));
    await assert.rejects(f.call('doctor'), /integrity|checkpoint|chain/);
  }
  await fs.writeFile(f.stateFile, bytes);
  assert.equal((await f.call('doctor')).status, 'pass');
});

test('legacy migration is explicit, byte-preserving and revalidation-only', async (t) => {
  const f = await scenario(t);
  const bytes = Buffer.from(JSON.stringify(legacyFixture(), null, 2) + '\n');
  await fs.writeFile(f.stateFile, bytes);
  assert.equal((await f.call('doctor')).status, 'migration-required');
  await assert.rejects(f.call('start', { mission: 'legacy' }), /migration|migrate/);
  const preview = await f.call('migrate', { apply: false });
  assert((await fs.readFile(f.stateFile)).equals(bytes));
  await assert.rejects(fs.stat(preview.backupPath), /ENOENT/);
  const migrated = await f.call('migrate');
  assert((await fs.readFile(migrated.backupPath)).equals(bytes));
  const mission = (await f.call('status', { mission: 'legacy' })).mission;
  assert.equal(mission.status, 'paused'); assert.equal(mission.workItems[0].status, 'verifying');
  assert.equal(mission.workItems[0].acceptance, null); assert.deepEqual(mission.workItems[0].criterionIds, []);
  await f.call('bind', { mission: 'legacy', item: 'work', criterionIds: ['c1'] });
  await f.call('resume', { mission: 'legacy' });
  assert.equal((await f.call('tick', { mission: 'legacy' })).dispatch.mode, 'verify');
  assert.equal((await f.call('migrate')).status, 'not-required');
});

test('input boundaries reject malformed priority, attempt limit, booleans and duplicate work', async (t) => {
  const f = await scenario(t);
  for (const priority of [NaN, -1, 101, 'hello', true, 1.2]) await assert.rejects(f.call('enqueue', { item: 'bad', title: 'task', priority }));
  for (const maxAttempts of [0, 21, NaN, false]) await assert.rejects(f.call('enqueue', { item: 'bad', title: 'task', maxAttempts }));
  await assert.rejects(f.call('start', { apply: 'true' }), /boolean/);
  await f.call('enqueue', { item: 'first', title: 'identical task' });
  await assert.rejects(f.call('enqueue', { item: 'second', title: 'identical task' }), /duplicate work/);
});


test('final acceptance and recovered readback reject original executor contexts', async (t) => {
  const f = await scenario(t); const first = await f.start();
  await f.call('accept', { item: 'work', lease: first.lease.token, evidence: f.artifact }, f.services);
  await assert.rejects(f.call('complete', { evidence: f.artifact }, {
    verifyEvidence: async (...args) => ({ ...await f.services.verifyEvidence(...args), verifierContextId: first.lease.contextId }),
  }), /executor/);
  const g = await scenario(t); const initial = await g.start();
  g.advance(901_000); await g.call('tick');
  await g.call('reconcile', { item: 'work' }, { reconcileEffects: async (...args) => ({ ...await g.services.reconcileEffects(...args), outcome: 'applied' }) });
  const review = (await g.call('tick')).dispatch;
  await g.call('fail', { item: 'work', lease: review.lease.token, reason: 'verification interrupted' });
  await assert.rejects(g.call('reconcile', { item: 'work' }, {
    reconcileEffects: async (...args) => ({ ...await g.services.reconcileEffects(...args), verifierContextId: initial.lease.contextId }),
  }), /executor/);
});
