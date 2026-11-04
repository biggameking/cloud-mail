#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fixture } from './watcher-test-support.mjs';
import { runWatcherSupervisor } from './devrules-lib/watcher-supervisor.mjs';

async function setup(t) {
  const f = await fixture(); t.after(f.dispose); await f.call('start');
  const adapter = { id: 'liveness-fixture', ...f.services,
    execute: async () => ({ status: 'completed', evidenceCandidate: f.artifact }),
    plan: async (mission) => mission.workItems.length
      ? { finish: true, evidenceCandidate: f.artifact }
      : { items: [{ item: 'work', title: 'Observe fixture artifact', criterionIds: ['c1'] }] } };
  // Deadlines here are real timers. Defaults are generous so a loaded suite
  // cannot turn a completing callback into a timeout; every test that asserts
  // a timeout sets its own short deadline against a callback that never settles.
  const options = { ...f.base, maxTicks: 20, pollMs: 5, heartbeatMs: 5, leaseSeconds: 30,
    timeoutMs: 10_000, callbackTimeoutMs: 10_000, maxRunMs: 30_000 };
  const run = (overrides = {}, settings = {}, env = {}) => runWatcherSupervisor(
    { ...options, ...settings }, { ...adapter, ...overrides }, { now: f.now, ...env });
  return { ...f, adapter, options, run };
}
async function eventually(read, predicate, deadlineMs = 10_000) {
  const until = Date.now() + deadlineMs;
  for (;;) { const value = await read(); if (predicate(value) || Date.now() > until) return value; await sleep(5); }
}
function deferred() { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; }

test('one invocation waits to the persisted deadline, reconciles and resumes', async (t) => {
  const f = await setup(t); let executes = 0; let readbacks = 0;
  const result = await f.run({
    execute: async () => ++executes === 1
      ? { status: 'waiting', until: new Date(+f.now() + 25).toISOString(), reason: 'fixture resource temporarily unavailable' }
      : f.adapter.execute(),
    reconcileEffects: async (...args) => { readbacks++; return f.services.reconcileEffects(...args); },
  }, {}, { sleep: async (ms) => { f.advance(ms); await sleep(1); } });
  assert.equal(result.status, 'completed'); assert.equal(executes, 2); assert.equal(readbacks, 1);
  assert.equal((await f.call('status')).mission.workItems[0].attempts, 2);
});

test('blocked planner has a real deadline and its late proposal cannot write', async (t) => {
  const f = await setup(t); const gate = deferred(); const controller = new AbortController();
  const pending = f.run({ plan: async () => gate.promise }, { callbackTimeoutMs: 20 }, { signal: controller.signal });
  const probe = new AbortController();
  const result = await Promise.race([pending, sleep(10_000, undefined, { signal: probe.signal })
    .then(() => ({ status: 'probe-expired' }), () => ({ status: 'probe-cancelled' }))]);
  probe.abort();
  controller.abort(); gate.resolve({ items: [{ item: 'late', title: 'Late plan', criterionIds: ['c1'] }] });
  await pending.catch(() => {});
  assert.equal(result.status, 'callback-timeout');
  assert.equal((await f.call('status')).mission.workItems.length, 0);
});

test('pause then resume cannot resurrect a final verdict started before pause', async (t) => {
  const f = await setup(t);
  await assert.rejects(f.call('complete', { evidence: f.artifact }, {
    verifyEvidence: async (...args) => {
      const proof = await f.services.verifyEvidence(...args);
      await f.call('pause'); await f.call('resume'); return proof;
    },
  }), /changed|stale|epoch/);
  assert.equal((await f.call('status')).mission.status, 'active');
});

test('metadata waits do not spend the work tick budget or invoke a planner', async (t) => {
  const f = await setup(t); await f.call('enqueue', { item: 'work', title: 'Waited task' });
  const d = (await f.call('tick')).dispatch;
  await f.call('wait', { item: 'work', lease: d.lease.token, until: new Date(+f.now() + 30).toISOString(), reason: 'pending readback' });
  let sleeps = 0; let plans = 0;
  const out = await f.run({
    plan: async (m) => { plans++; return f.adapter.plan(m); },
    reconcileEffects: async (...args) => ({ ...await f.services.reconcileEffects(...args), outcome: 'applied' }),
  }, { maxTicks: 3 }, { sleep: async (ms) => { sleeps++; f.advance(ms); await sleep(1); } });
  assert.equal(out.status, 'completed'); assert(sleeps >= 4); assert.equal(plans, 1);
  assert.equal(out.dispatched, 0); assert.equal(out.accepted, 1);
});

test('future notBefore is a wake condition, not a request for another plan', async (t) => {
  const f = await setup(t); await f.call('enqueue', { item: 'work', title: 'Retry after cooldown' });
  const d = (await f.call('tick')).dispatch;
  await f.call('fail', { item: 'work', lease: d.lease.token, reason: 'readback first', notBefore: new Date(+f.now() + 20).toISOString() });
  let plannedAt;
  const out = await f.run({ plan: async (m) => { plannedAt = +f.now(); return f.adapter.plan(m); } }, {},
    { sleep: async (ms) => { f.advance(ms); await sleep(1); } });
  assert.equal(out.status, 'completed'); assert(plannedAt >= Date.parse('2026-09-22T00:00:00.020Z'));
  assert.equal(out.dispatched, 1);
});

test('cancel is prompt during a long metadata wait and remains paused', async (t) => {
  const f = await setup(t); const controller = new AbortController();
  const out = await f.run({ execute: async () => {
    setTimeout(() => controller.abort(), 20);
    return { status: 'waiting', until: new Date(+f.now() + 60_000).toISOString(), reason: 'long resource wait' };
  } }, {}, { signal: controller.signal });
  assert.equal(out.status, 'paused'); assert.equal((await f.call('status')).mission.status, 'paused');
});

test('stop during planner cancels it without queueing or completing work', async (t) => {
  const f = await setup(t); const started = deferred(); const gate = deferred();
  const run = f.run({ plan: async () => { started.resolve(); return gate.promise; } });
  await started.promise; await f.call('stop');
  const out = await run;
  gate.resolve({ finish: true, evidenceCandidate: f.artifact });
  await sleep(10);
  assert.equal(out.status, 'control-withdrawn');
  const m = (await f.call('status')).mission; assert.equal(m.status, 'stopped'); assert.equal(m.workItems.length, 0);
});

test('resolver and final verifier are bounded, not just the worker', async (t) => {
  const f = await setup(t); const resolver = deferred();
  const first = await runWatcherSupervisor({ ...f.options, callbackTimeoutMs: 20 }, async () => resolver.promise, { now: f.now });
  assert.equal(first.status, 'callback-timeout'); assert.equal(first.phase, 'resolve-adapter');
  resolver.resolve(f.adapter); await sleep(10);
  const verify = deferred();
  const second = await f.run({ plan: async () => ({ finish: true }), verifyEvidence: async () => verify.promise }, { callbackTimeoutMs: 20 });
  assert.equal(second.status, 'callback-timeout'); assert.equal(second.phase, 'verification');
  verify.resolve({ decision: 'pass' }); await sleep(10);
  assert.equal((await f.call('status')).mission.status, 'active');
});

test('a new adapter instance cannot overtake an unresolved old callback', async (t) => {
  const f = await setup(t); const gate = deferred(); let executions = 0;
  const first = await f.run({ execute: async () => { executions++; return gate.promise; } }, { timeoutMs: 20 });
  assert.equal(first.status, 'callback-timeout');
  const second = await f.run({ execute: async () => { executions++; return f.adapter.execute(); } });
  assert.equal(second.status, 'callbacks-draining'); assert.equal(executions, 1);
  gate.resolve({ status: 'completed', evidenceCandidate: f.artifact });
  const settled = await eventually(() => f.call('status'), (st) => st.mission.workItems[0].status === 'uncertain');
  assert.equal(settled.mission.workItems[0].status, 'uncertain');
  const last = await f.run({
    execute: async () => { executions++; return f.adapter.execute(); },
    reconcileEffects: async (...args) => ({ ...await f.services.reconcileEffects(...args), outcome: 'applied' }),
  });
  assert.equal(last.status, 'completed'); assert.equal(executions, 1);
});

test('unknown effect readback is never converted into a retry or success', async (t) => {
  const f = await setup(t); let executes = 0; let reads = 0;
  const out = await f.run({ execute: async () => { executes++; throw new Error('unknown effect'); },
    reconcileEffects: async (...args) => { reads++; return { ...await f.services.reconcileEffects(...args), outcome: 'unknown' }; } });
  assert.equal(out.status, 'reconciliation-required'); assert.equal(executes, 1); assert.equal(reads, 1);
});

test('a settled no-effect failure can recover in the same invocation', async (t) => {
  const f = await setup(t); let executes = 0;
  const out = await f.run({ execute: async () => { if (++executes === 1) throw new Error('before effect'); return f.adapter.execute(); } });
  assert.equal(out.status, 'completed'); assert.equal(executes, 2);
});

test('429 read-only retry is persisted, honors Retry-After and spends no task attempt', async (t) => {
  const f = await setup(t); let plans = 0; let retriedAt;
  const out = await f.run({ plan: async (m) => {
    if (++plans === 1) throw Object.assign(new Error('private token must not be logged'), { status: 429, retryAfterMs: 350 });
    retriedAt = +f.now(); return f.adapter.plan(m);
  } }, { pollMs: 100 }, { sleep: async (ms) => { f.advance(ms); await sleep(1); } });
  assert.equal(out.status, 'completed'); assert(retriedAt >= Date.parse('2026-09-22T00:00:00.350Z'));
  const m = (await f.call('status')).mission;
  assert.equal(m.workItems[0].attempts, 1); assert.equal(m.resourceWait, null);
  assert(m.events.some((e) => e.type === 'command-resource-backoff'));
  assert(!(await fs.readFile(f.stateFile, 'utf8')).includes('private token'));
});

test('transport-shaped worker error still reconciles effects before replay', async (t) => {
  const f = await setup(t); let attempts = 0; let reads = 0;
  const out = await f.run({ execute: async () => { attempts++; throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); },
    reconcileEffects: async (...args) => { reads++; return { ...await f.services.reconcileEffects(...args), outcome: 'unknown' }; } });
  assert.equal(out.status, 'reconciliation-required'); assert.equal(attempts, 1); assert.equal(reads, 1);
});

test('authentication and unknown errors never enter transport backoff', async (t) => {
  for (const attributes of [{ status: 401 }, { status: 403 }, {}]) {
    const f = await setup(t); let calls = 0;
    await assert.rejects(f.run({ plan: async () => { calls++; throw Object.assign(new Error('not retryable'), attributes); } }), /not retryable/);
    assert.equal(calls, 1);
    assert.equal((await f.call('status')).mission.resourceWait, undefined);
  }
});

test('expired run returns without dropping a long resource deadline on a new invocation', async (t) => {
  const f = await setup(t); let plans = 0;
  const out = await f.run({ plan: async () => { plans++; throw Object.assign(new Error('limited'), { status: 429, retryAfterMs: 10_000 }); } }, { maxRunMs: 2_000 });
  assert.equal(out.status, 'run-budget-reached');
  const m = (await f.call('status')).mission;
  assert.equal(m.status, 'active'); assert(m.resourceWait);
  await sleep(10);
  const second = await f.run({ plan: async () => { plans++; return { items: [] }; } }, { maxRunMs: 30 });
  assert.equal(second.status, 'run-budget-reached'); assert.equal(plans, 1);
  assert.equal((await f.call('status')).mission.workItems.length, 0);
});

test('planner cannot commit a proposal computed before queue mutation', async (t) => {
  const f = await setup(t);
  await assert.rejects(f.run({ plan: async () => {
    await f.call('enqueue', { item: 'new', title: 'New direct user task' });
    return { items: [{ item: 'stale', title: 'Based on stale empty queue', criterionIds: ['c1'] }] };
  } }), /plan state changed/);
  assert.deepEqual((await f.call('status')).mission.workItems.map((i) => i.id), ['new']);
});

test('pause-resume invalidates an in-flight plan without pausing the newer epoch', async (t) => {
  const f = await setup(t); const started = deferred(); const gate = deferred();
  const work = f.run({ plan: async () => { started.resolve(); return gate.promise; } });
  await started.promise; await f.call('pause'); await f.call('resume');
  gate.resolve({ items: [{ item: 'old', title: 'Old request', criterionIds: ['c1'] }] });
  const out = await work;
  assert(['control-changed', 'control-withdrawn'].includes(out.status));
  const m = (await f.call('status')).mission; assert.equal(m.status, 'active'); assert.equal(m.workItems.length, 0);
});

test('a fresh run waits for durable resolver backoff before contacting the host', async (t) => {
  const f = await setup(t); let resolutions = 0;
  await f.call('resource-backoff', { until: new Date(+f.now()+60_000).toISOString(), phase:'resolve-adapter', adapterId:'host', reasonCode:'429' });
  const out = await runWatcherSupervisor({...f.options, maxRunMs:30}, async()=>{ resolutions++; return f.adapter; }, {now:f.now});
  assert.equal(out.status,'run-budget-reached'); assert.equal(resolutions,0);
  assert.equal((await f.call('status')).mission.workItems.length,0);
});

test('exhausted read retries preserve the final provider floor for another invocation', async(t)=>{
  const f=await setup(t); let calls=0;
  const out=await f.run({plan:async()=>{calls++;throw Object.assign(new Error('limited'),{status:429,retryAfterMs:20_000});}},
    {pollMs:60_000}, {sleep:async(ms)=>{f.advance(ms);await sleep(1);}});
  assert.equal(out.status,'resource-unavailable'); assert.equal(calls,4);
  const m=(await f.call('status')).mission;
  assert(Date.parse(m.resourceWait.until)>+f.now()); assert.equal(m.workItems.length,0);
});

test('HTTP denial takes precedence over a retry-shaped wrapper code',async(t)=>{
  const f=await setup(t);let calls=0;
  await assert.rejects(f.run({plan:async()=>{calls++;throw Object.assign(new Error('denied'),{status:403,code:'ECONNRESET'});}}),/denied/);
  assert.equal(calls,1);assert.equal((await f.call('status')).mission.resourceWait,undefined);
});

test('a late reconciliation response cannot release uncertain work after its deadline',async(t)=>{
  const f=await setup(t);await f.call('enqueue',{item:'work',title:'Interrupted effect'});
  const dispatch=(await f.call('tick')).dispatch;
  await f.call('fail',{item:'work',lease:dispatch.lease.token,reason:'unknown'});
  const gate=deferred();let subject;
  const out=await f.run({reconcileEffects:async(s)=>{subject=s;return gate.promise;}},{callbackTimeoutMs:20});
  assert.equal(out.status,'callback-timeout');assert.equal(out.phase,'reconciliation');
  gate.resolve(await f.services.reconcileEffects(subject));await sleep(10);
  assert.equal((await f.call('status')).mission.workItems[0].status,'uncertain');
});

test('a later longer resource floor is not ignored by the current retry loop',async(t)=>{
  const f=await setup(t);let calls=0;let extended=false;let retryAt;
  const out=await f.run({plan:async(m)=>{
    if(++calls===1)throw Object.assign(new Error('limited'),{status:429,retryAfterMs:300});
    retryAt=+f.now();return f.adapter.plan(m);
  }},{pollMs:100},{sleep:async(ms)=>{
    if(!extended){extended=true;await f.call('resource-backoff',{until:new Date(+f.now()+800).toISOString(),phase:'planning',adapterId:'host',reasonCode:'429'});}
    f.advance(ms);await sleep(1);
  }});
  assert.equal(out.status,'completed');assert(retryAt>=Date.parse('2026-09-22T00:00:00.800Z'));
});

test('old schema-v2 records without controlEpoch stay readable; malformed new control data is rejected',async(t)=>{
  const f=await setup(t);
  const {sealRegistry}=await import('./devrules-lib/watcher-journal.mjs');
  const original=JSON.parse(await fs.readFile(f.stateFile,'utf8'));
  delete original.missions[0].controlEpoch;
  await fs.writeFile(f.stateFile,JSON.stringify(sealRegistry(original,f.now())));
  assert.equal((await f.call('status')).mission.controlEpoch,undefined);
  await f.call('pause');assert.equal((await f.call('status')).mission.controlEpoch,1);
  const valid=JSON.parse(await fs.readFile(f.stateFile,'utf8'));
  for(const change of [m=>{m.controlEpoch=-1;},m=>{m.resourceWait={schemaVersion:1,phase:'planning',adapterId:'host',reasonCode:'429',observedAt:f.now().toISOString(),until:'invalid'};}]){
    const bad=structuredClone(valid);change(bad.missions[0]);
    await fs.writeFile(f.stateFile,JSON.stringify(sealRegistry(bad,f.now())));
    await assert.rejects(f.call('doctor'));
  }
});
