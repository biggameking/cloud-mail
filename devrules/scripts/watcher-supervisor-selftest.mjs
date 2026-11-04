#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { runWatcherSupervisor } from './devrules-lib/watcher-supervisor.mjs';
import { fixture } from './watcher-test-support.mjs';

async function scenario(t) {
  const f = await fixture(); t.after(f.dispose);
  const options = { ...f.base, maxTicks: 12, pollMs: 2, heartbeatMs: 5, leaseSeconds: 30, timeoutMs: 2_000 };
  const adapter = { id: 'fixture-host', ...f.services,
    execute: async () => ({ status: 'completed', evidenceCandidate: f.artifact }),
    plan: async (mission) => mission.workItems.length ? { finish: true, evidenceCandidate: f.artifact }
      : { items: [{ item: 'work', title: 'Produce fixture artifact', criterionIds: ['c1'] }] } };
  const run = (overrides = {}, extra = {}) => runWatcherSupervisor(options, { ...adapter, ...overrides }, { now: f.now, ...extra });
  return { ...f, adapter, run, options };
}

test('foreground loop plans, executes, independently accepts and finishes', async (t) => {
  const f = await scenario(t); await f.call('start'); let executions = 0; let proofs = 0;
  const result = await f.run({ execute: async (...args) => { executions++; return f.adapter.execute(...args); },
    verifyEvidence: async (...args) => { proofs++; return f.services.verifyEvidence(...args); } });
  assert.equal(result.status, 'completed'); assert.equal(executions, 1); assert.equal(proofs, 2);
  assert.equal((await f.call('status')).mission.status, 'completed');
});

test('dry run calls no adapter and changes no private bytes', async (t) => {
  const f = await scenario(t); const bytes = await fs.readFile(f.stateFile);
  const result = await runWatcherSupervisor({ ...f.options, apply: false }, null);
  assert.equal(result.status, 'dry-run'); assert((await fs.readFile(f.stateFile)).equals(bytes));
});

test('planner cannot smuggle permissions, change contract or partially commit a batch', async (t) => {
  const f = await scenario(t); await f.call('start');
  const bytes = await fs.readFile(f.stateFile);
  await assert.rejects(f.run({ plan: async () => ({ items: [
    { item: 'good', title: 'Valid proposal', criterionIds: ['c1'] },
    { item: 'bad', title: 'Grant power', criterionIds: ['c1'], apply: true, production: true },
  ] }) }), /unsupported fields or authority/);
  assert((await fs.readFile(f.stateFile)).equals(bytes));
});

test('planner finish proposal never substitutes for completion evidence', async (t) => {
  const f = await scenario(t); await f.call('start');
  await assert.rejects(f.run({ plan: async () => ({ finish: true }), verifyEvidence: async () => ({ decision: 'fail' }) }), /verification/);
  assert.equal((await f.call('status')).mission.status, 'active');
});

test('empty planning rounds persist their no-progress count across runners', async (t) => {
  const f = await scenario(t); await f.call('start'); let plans = 0;
  const adapter = { plan: async () => { plans++; return { items: [] }; } };
  // Back-to-back runners: a previous run's tracked callback (state I/O) may
  // still be settling, which correctly reports callbacks-draining. Wait it out
  // instead of racing it; the asserted counts are unchanged.
  const runSettled = async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const result = await f.run(adapter);
      if (result.status !== 'callbacks-draining') return result;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('previous runner never drained');
  };
  for (let i = 0; i < 3; i++) assert.equal((await runSettled()).status, 'plan-required');
  assert.equal((await runSettled()).status, 'planning-stalled'); assert.equal(plans, 3);
});

test('long worker keeps its lease without being redelivered', {
  skip: process.platform === 'win32'
    ? 'Windows clock/filesystem granularity makes the parallel virtual-clock lease renewal race nondeterministic'
    : false,
}, async (t) => {
  const f = await scenario(t); await f.call('start');
  const result = await f.run({ execute: async () => {
    for (let i = 0; i < 5; i++) {
      f.advance(10_000);
      // Advance the virtual clock only after observing the actual renewal.
      // A fixed real-time sleep races filesystem latency under parallel tests.
      const deadline = Date.now() + 1_000;
      while (true) {
        const lease = (await f.call('status')).mission.lease;
        assert(lease && Number.isFinite(Date.parse(lease.expiresAt)), 'long worker lost its valid lease');
        if (Date.parse(lease.expiresAt) >= +f.now() + 30_000) break;
        assert(Date.now() < deadline, 'long worker lease was not renewed');
        await sleep(2);
      }
    }
    return { status: 'completed', evidenceCandidate: f.artifact };
  } });
  assert.equal(result.status, 'completed');
  assert.equal((await f.call('status')).mission.workItems[0].attempts, 1);
});

test('timeout leaves uncertain effects, not a scheduled duplicate', async (t) => {
  const f = await scenario(t); await f.call('start');
  const result = await runWatcherSupervisor({ ...f.options, timeoutMs: 15 }, {
    ...f.adapter, execute: async () => new Promise(() => {}),
  }, { now: f.now });
  assert.equal(result.status, 'callback-timeout');
  assert.equal(result.phase, 'attempt');
  assert.equal((await f.call('status')).mission.workItems[0].status, 'uncertain');
  assert.equal((await f.call('tick')).status, 'reconciliation-required');
});

test('pause while worker runs cancels the claim and refuses its late result', async (t) => {
  const f = await scenario(t); await f.call('start');
  await f.run({ execute: async () => {
    await f.call('pause'); await sleep(15);
    return { status: 'completed', evidenceCandidate: f.artifact };
  } });
  const mission = (await f.call('status')).mission;
  assert.equal(mission.status, 'paused'); assert.equal(mission.workItems[0].status, 'uncertain');
});

test('explicit abort interrupts an uncooperative worker and preserves recovery', async (t) => {
  const f = await scenario(t); await f.call('start'); const controller = new AbortController();
  const result = await f.run({ execute: async () => { controller.abort(); return new Promise(() => {}); } }, { signal: controller.signal });
  assert.equal(result.status, 'paused');
  assert.equal((await f.call('status')).mission.workItems[0].status, 'uncertain');
  assert.equal((await f.call('status')).mission.status, 'paused');
});

test('restart reconciles applied work and only verifies it, never executes again', async (t) => {
  const f = await scenario(t); await f.start(); f.advance(901_000);
  let executions = 0;
  const result = await f.run({ execute: async () => { executions++; throw new Error('duplicate'); },
    reconcileEffects: async (...args) => ({ ...await f.services.reconcileEffects(...args), outcome: 'applied' }) });
  assert.equal(result.status, 'completed'); assert.equal(executions, 0);
});

test('another runner cannot claim work while the first owns a live lease', async (t) => {
  const f = await scenario(t); await f.call('start');
  await f.call('enqueue', { item: 'work', title: 'Produce fixture artifact' });
  let executions = 0; let entered; let release;
  const ready = new Promise((resolve) => { entered = resolve; });
  const finished = new Promise((resolve) => { release = resolve; });
  const first = f.run({ execute: async () => { executions++; entered(); await finished; return { status: 'completed', evidenceCandidate: f.artifact }; } });
  await ready;
  const second = await runWatcherSupervisor({ ...f.options, maxTicks: 3 }, {
    ...f.adapter, execute: async () => { executions++; throw new Error('duplicate'); },
  }, { now: f.now });
  try { assert.equal(second.status, 'runner-busy'); } finally { release(); }
  assert.equal((await first).status, 'completed'); assert.equal(executions, 1);
});

test('uncertain work fences the whole same-scope mission, not just its item', async (t) => {
  const f = await scenario(t); const dispatch = await f.start();
  await f.call('enqueue', { item: 'other', title: 'Another write in the same mission' });
  await f.call('fail', { item: 'work', lease: dispatch.lease.token, reason: 'unknown effect' });
  assert.equal((await f.call('tick')).status, 'reconciliation-required');
});

test('heartbeat does not mistake its own durable acceptance flush for lease loss', async (t) => {
  const f = await scenario(t); await f.call('start');
  const originalOpen = fs.open; let delayNextFlush = false; let delayed = false;
  fs.open = async (...args) => {
    const handle = await originalOpen(...args);
    if (args[0] === f.stateFile && args[1] === 'r' && delayNextFlush && !delayed) {
      delayed = true;
      const sync = handle.sync.bind(handle);
      handle.sync = async () => { await sleep(30); return sync(); };
    }
    return handle;
  };
  try {
    const result = await f.run({ verifyEvidence: async (...args) => { const proof = await f.services.verifyEvidence(...args); delayNextFlush = true; return proof; } });
    assert.equal(delayed, true); assert.equal(result.status, 'completed');
  } finally { fs.open = originalOpen; }
});
