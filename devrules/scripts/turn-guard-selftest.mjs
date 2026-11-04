#!/usr/bin/env node
// Turn-guard selftest: regression guard for the 2026-10-02 idle-spin failure
// (Pi session 01a0e894: a 17h never-settling turn with zero assistant text,
// 211 auto-compactions at 0.7-7.8 min gaps, the same roadmap re-read 150+
// times, and a 414MB session file growing ~1MB/min — keep-alive ticks could
// not re-enter because the followUp lane only delivers between turns).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  alertPayload,
  createGuardState,
  evaluateCompactions,
  evaluateTurn,
  observeAssistantText,
  observeCompaction,
  observeToolCall,
  pruneGuardState,
  readResultDigest,
  shouldSteer,
  wrapUpMessage,
  GUARD_DEFAULTS,
} from '../scripts/devrules-lib/guard/turn-guard.mjs';
import registerTurnGuard from '../hooks/pi-turn-guard.mjs';

const MIN = 60_000;
let now = 1_700_000_000_000;
const tick = (ms) => { now += ms; return now; };

// --- Layer 1: compaction storm breaker -------------------------------------
{
  const s = createGuardState(tick(0));
  // Healthy cadence: 2 compactions in 10 minutes stay silent.
  assert.equal(observeCompaction(s, tick(1 * MIN)), 'ok');
  assert.equal(observeCompaction(s, tick(2 * MIN)), 'ok');
  assert.deepEqual(evaluateCompactions(s, now), { verdict: 'ok', count: 2 });
  // Third within the window crosses the warn threshold.
  assert.equal(observeCompaction(s, tick(2 * MIN)), 'warn');
  assert.equal(evaluateCompactions(s, now).verdict, 'warn');
  // Old events age out of the rolling window.
  assert.equal(observeCompaction(s, tick(12 * MIN)), 'ok'); // first three aged out
  assert.equal(evaluateCompactions(s, now).verdict, 'ok');
  // Storm: 6 within the window is critical.
  for (let i = 0; i < 5; i++) observeCompaction(s, tick(MIN));
  assert.equal(evaluateCompactions(s, now).verdict, 'critical');
}

// --- Layer 2: turn budget breaker ------------------------------------------
{
  const s = createGuardState(tick(0));
  for (let i = 0; i < GUARD_DEFAULTS.turnToolBudget; i++) observeToolCall(s, { now: tick(1000), tool: 'bash' });
  assert.equal(evaluateTurn(s, now).verdict, 'wrap-up');
  // Visible assistant text resets the budget.
  observeAssistantText(s, tick(MIN));
  assert.equal(evaluateTurn(s, now).verdict, 'none');
  // Long idle stretch without text also trips the breaker.
  assert.equal(evaluateTurn(s, tick(GUARD_DEFAULTS.turnIdleMs + MIN)).verdict, 'wrap-up');
}

// --- Layer 3: re-read dedup -------------------------------------------------
{
  const s = createGuardState(tick(0));
  const path = '/repo/docs/roadmap.md';
  const digest = 'same';
  const r1 = observeToolCall(s, { now: tick(0), tool: 'read', path, digest, targetId: 'e1' });
  const r2 = observeToolCall(s, { now: tick(MIN), tool: 'read', path, digest, targetId: 'e2' });
  assert.deepEqual(r1.evictTargetIds, []);
  assert.deepEqual(r2.evictTargetIds, []); // below rereadLimit
  const r3 = observeToolCall(s, { now: tick(2 * MIN), tool: 'read', path, digest, targetId: 'e3' });
  assert.deepEqual(r3.evictTargetIds.sort(), ['e1', 'e2']); // older copies evictable, newest kept
  // A changed digest means the file changed: nothing is evictable.
  const s2 = createGuardState(tick(0));
  observeToolCall(s2, { now: tick(0), tool: 'read', path, digest: 'v1', targetId: 'a' });
  observeToolCall(s2, { now: tick(MIN), tool: 'read', path, digest: 'v1', targetId: 'b' });
  const r = observeToolCall(s2, { now: tick(2 * MIN), tool: 'read', path, digest: 'v2', targetId: 'c' });
  assert.deepEqual(r.evictTargetIds, []);
  // Non-read tools never evict.
  const s3 = createGuardState(tick(0));
  for (let i = 0; i < 5; i++) {
    const res = observeToolCall(s3, { now: tick(MIN), tool: 'bash', path, digest, targetId: `x${i}` });
    assert.deepEqual(res.evictTargetIds, []);
  }
  assert.equal(readResultDigest('abc'), readResultDigest('abc'));
  assert.notEqual(readResultDigest('abc'), readResultDigest('abd'));
}

// --- Layer 4: steer discipline ----------------------------------------------
{
  const s = createGuardState(tick(0));
  assert.deepEqual(shouldSteer(s, 'wrap-up', tick(0)), { steer: true, escalate: false, reason: '' });
  assert.equal(shouldSteer(s, 'wrap-up', tick(MIN)).steer, false); // cooldown
  assert.equal(shouldSteer(s, 'wrap-up', tick(GUARD_DEFAULTS.steerCooldownMs + MIN)).steer, true); // after cooldown: steer #2
  const third = shouldSteer(s, 'wrap-up', tick(GUARD_DEFAULTS.steerCooldownMs + MIN));
  assert.deepEqual(third, { steer: false, escalate: true, reason: 'steers-exhausted' });
  assert.equal(s.escalated, true);
  // Escalation fires exactly once.
  const fourth = shouldSteer(s, 'wrap-up', tick(GUARD_DEFAULTS.steerCooldownMs + MIN));
  assert.deepEqual(fourth, { steer: false, escalate: false, reason: 'steers-exhausted' });
}

// --- Messages and payloads ---------------------------------------------------
{
  const msg = wrapUpMessage('过去 10 分钟发生 3 次上下文压缩（压缩风暴）');
  assert.match(msg, /收尾令/);
  assert.match(msg, /停点报告/);
  assert.match(msg, /结束本回合/);
  const s = createGuardState(tick(0));
  observeAssistantText(s, tick(MIN));
  for (let i = 0; i < 3; i++) observeToolCall(s, { now: tick(MIN), tool: 'bash' });
  const payload = alertPayload(s, now, 'test');
  assert.equal(payload.reason, 'test');
  assert.equal(payload.stats.toolCallsSinceText, 3);
  assert.ok(payload.stats.lastTextAt);
}

// --- State pruning keeps memory bounded --------------------------------------
{
  const s = createGuardState(tick(0));
  for (let i = 0; i < GUARD_DEFAULTS.readPathsMax + 20; i++) {
    observeToolCall(s, { now: tick(1000), tool: 'read', path: `/p/${i}`, digest: `d${i}` });
  }
  pruneGuardState(s, now);
  assert.ok(s.reads.size <= GUARD_DEFAULTS.readPathsMax);
}

// --- Hook adapter wiring (fake pi) --------------------------------------------
{
  const handlers = new Map();
  const fakePi = { on: (event, handler) => { handlers.set(event, handler); }, sendMessage: async () => {} };
  const api = registerTurnGuard(fakePi, { limits: {} });
  assert.equal(api.enabled, true);
  for (const event of ['session_start', 'agent_before_settle']) {
    assert.equal(typeof handlers.get(event), 'function', `missing handler: ${event}`);
  }
  const fakeCtx = {
    sessionManager: {
      getBranch: () => [],
      getSessionFile: async () => '/tmp/fake-session.jsonl',
    },
  };
  const result = await handlers.get('agent_before_settle')({ contextEntries: [] }, fakeCtx);
  assert.ok(result && typeof result === 'object');
}

// --- Adapter scenario A: re-read churn + no-output budget steers and evicts ---
{
  const sent = [];
  const handlers = new Map();
  const fakePi = {
    on: (event, handler) => { handlers.set(event, handler); },
    sendMessage: async (message, opts) => { sent.push({ message, opts }); },
  };
  registerTurnGuard(fakePi, { limits: { turnToolBudget: 3 } });
  const call = (id, path) => ({
    type: 'message', id: `a-${id}`,
    message: { role: 'assistant', content: [{ type: 'toolCall', id, name: 'read', arguments: { path } }] },
  });
  const read = (entryId, callId, text) => ({
    type: 'message', id: entryId,
    message: { role: 'toolResult', toolName: 'read', toolCallId: callId, content: [{ type: 'text', text }] },
  });
  const branch = [
    call('c1', '/r/roadmap.md'),
    read('e1', 'c1', 'ROADMAP-v1'),
    call('c2', '/r/roadmap.md'),
    read('e2', 'c2', 'ROADMAP-v1'),
    call('c3', '/r/roadmap.md'),
    read('e3', 'c3', 'ROADMAP-v1'),
  ];
  const fakeCtx = { sessionManager: { getBranch: () => branch, getSessionFile: async () => '/tmp/fake-session.jsonl' } };
  const result = await handlers.get('agent_before_settle')({ contextEntries: branch }, fakeCtx);
  assert.equal(sent.length, 1, 'wrap-up steer should fire at the no-output tool budget');
  assert.match(sent[0].message.content, /收尾令/);
  assert.equal(sent[0].opts.deliverAs, 'steer');
  assert.equal(result.continue, true, 'one next model request must carry the steer');
  const evictions = (result.entries ?? []).filter((e) => e.type === 'context_edit');
  assert.deepEqual(evictions.map((e) => e.targetId).sort(), ['e1', 'e2'], 'older duplicate read results should be evicted, newest kept');
  assert.ok(evictions.every((e) => e.replacement === null));
}

// --- Adapter scenario B: compaction storm steers, then escalates once -----------
{
  const sent = [];
  const handlers = new Map();
  const fakePi = {
    on: (event, handler) => { handlers.set(event, handler); },
    sendMessage: async (message, opts) => { sent.push({ message, opts }); },
  };
  let clock = 1_700_000_000_000;
  const now = () => (clock += 60_000); // every observation is a minute later
  const alertDir = await mkdtemp(path.join(os.tmpdir(), 'turn-guard-alert-'));
  registerTurnGuard(fakePi, {
    now,
    alertDir,
    limits: { compactionWarn: 2, compactionCritical: 3, steerCooldownMs: 60_000, maxSteersPerKind: 1 },
  });
  const comp = (id) => ({ type: 'compaction', id, timestamp: new Date(now()).toISOString(), summary: 'x', firstKeptEntryId: 'e0' });
  const fakeCtx = { sessionManager: { getBranch: () => [], getSessionFile: async () => '/tmp/fake-session.jsonl' } };
  const settle = handlers.get('agent_before_settle');
  let r = await settle({ contextEntries: [] }, fakeCtx);
  assert.equal(sent.length, 0); // empty branch: nothing observed
  const one = [comp('k1')];
  r = await settle({ contextEntries: [] }, { sessionManager: { getBranch: () => one, getSessionFile: async () => '/tmp/fake-session.jsonl' } });
  assert.equal(sent.length, 0); // 1 compaction: below warn
  const two = [...one, comp('k2')];
  r = await settle({ contextEntries: [] }, { sessionManager: { getBranch: () => two, getSessionFile: async () => '/tmp/fake-session.jsonl' } });
  assert.equal(sent.length, 1); // 2 in window: warn -> steer
  assert.equal(r.continue, true);
  const three = [...two, comp('k3')];
  r = await settle({ contextEntries: [] }, { sessionManager: { getBranch: () => three, getSessionFile: async () => '/tmp/fake-session.jsonl' } });
  assert.equal(sent.length, 1); // steer cap reached: no second steer
  const escalated = (r.entries ?? []).some((e) => e.type === 'custom' && e.customType === 'devrules-turn-guard-alert');
  assert.equal(escalated, true, 'critical after steer cap must escalate exactly once');
  assert.ok((r.entries ?? []).some((e) => e.type === 'context_edit') === false);
  const four = [...three, comp('k4')];
  r = await settle({ contextEntries: [] }, { sessionManager: { getBranch: () => four, getSessionFile: async () => '/tmp/fake-session.jsonl' } });
  assert.equal((r.entries ?? []).some((e) => e.type === 'custom' && e.customType === 'devrules-turn-guard-alert'), false, 'escalation must not repeat');
  await rm(alertDir, { recursive: true, force: true });
}

// --- Off switch -----------------------------------------------------------------
{
  const previous = process.env.DEVRULES_TURN_GUARD;
  process.env.DEVRULES_TURN_GUARD = 'off';
  try {
    const api = registerTurnGuard({ on: () => {} }, {});
    assert.deepEqual(api, { enabled: false });
  } finally {
    if (previous === undefined) delete process.env.DEVRULES_TURN_GUARD;
    else process.env.DEVRULES_TURN_GUARD = previous;
  }
}

console.log('turn-guard selftest: all assertions passed');
