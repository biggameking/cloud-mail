import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { emptyAgentThreadRegistry } from './devrules-lib/agent-thread-contract.mjs';
import { emptyAgentBridgeState, hashAgentHandle } from './devrules-lib/agent-bridge-contract.mjs';
import { planAgentThreadMutation } from './devrules-lib/agent-thread-state-machine.mjs';
import { planAgentBridgeMutation } from './devrules-lib/agent-bridge-state-machine.mjs';
import { runAgentThreadCommand } from './devrules-lib/agent-thread-orchestration.mjs';
import { runAgentBridgeCommand } from './devrules-lib/agent-bridge-orchestration.mjs';
import { runAgentThreadCliCommand, renderAgentThreadCommandResult } from './devrules-lib/agent-thread-command.mjs';
import { buildAgentThreadAdvice } from './devrules-lib/agent-thread-advice.mjs';

// These are synthetic registered agents, not installed tools, live models or device evidence.
const NOW = new Date('2026-09-22T00:00:00.000Z');
const BASE = 'a'.repeat(40);
const HANDLE = 'synthetic-test-handle-never-a-real-credential';
const iso = (n) => new Date(n).toISOString();
const owner = { actorRole: 'main', actorThreadId: 'main-thread', initiativeId: 'example' };
const revision = { anchorRevision: 'anchor-1', planRevision: 'plan-1', baseSha: BASE };
const caps = { create: false, resume: true, send: true, wait: true, inspect: true, interrupt: false };
const bridgeCaps = { pull: true, push: false, acknowledge: true, report: true, heartbeat: true };
function init(repo) {
  return { ...owner, ...revision, repo, maxExecutors: 3, mainThreadId: 'main-thread', mainHost: 'original-host', mainCoreResponsibilities: ['Direction and acceptance'] };
}
function register(laneId, repo, clock) {
  return { ...owner, laneId, theme: laneId === 'review' ? 'Review evidence' : 'Test evidence', host: 'existing-host',
    threadId: `${laneId}-thread`, modelRole: 'read-only-second-opinion', hostCapabilities: caps,
    modelBinding: { provider: 'original-provider', model: 'original-model', effort: 'high',
      observedAt: iso(clock - 5000), fallbackPolicy: 'explicit-only' },
    bridgeAgentId: `${laneId}-agent`, worktree: repo };
}
function bridgeRegister(laneId, repo) {
  return { agentId: `${laneId}-agent`, surface: 'existing-host', semanticRole: 'read-only-verifier',
    repo, worktree: repo, baseSha: BASE, threadRef: `${laneId}-thread`, capabilities: bridgeCaps };
}
function request(clock) {
  return { requestId: 'advice-1', ...owner, ...revision, goal: 'Review this bounded change without editing files',
    maxEffect: 'local-read', allowedLaneIds: ['review', 'tests'], excludedLaneIds: [],
    requestedAt: iso(clock - 1000), expiresAt: iso(clock + 60000), heartbeatMaxAgeMs: 10000,
    decisionPolicy: { provider: 'fixture-provider', model: 'fixture-version', metric: 'fixture-confidence', minConfidence: 0.8 } };
}
function fixture(clock = NOW.getTime(), repo = path.resolve('fixture-repository')) {
  let registry = planAgentThreadMutation(emptyAgentThreadRegistry(), 'init', init(repo), new Date(clock - 5000)).registry;
  let bridge = emptyAgentBridgeState();
  for (const lane of ['review', 'tests']) {
    registry = planAgentThreadMutation(registry, 'register', register(lane, repo, clock), new Date(clock - 4000)).registry;
    bridge = planAgentBridgeMutation(bridge, 'register', bridgeRegister(lane, repo),
      { now: new Date(clock - 4000), registrationHandleHash: hashAgentHandle(HANDLE) }).state;
    bridge = planAgentBridgeMutation(bridge, 'heartbeat', { agentId: `${lane}-agent`, agentHandle: HANDLE },
      { now: new Date(clock - 2000) }).state;
  }
  return { registry, bridge, input: request(clock), now: new Date(clock) };
}
function answer(f, overrides = {}) {
  return { requestId: f.input.requestId, snapshotDigest: buildAgentThreadAdvice(f).snapshotDigest,
    laneId: 'review', confidence: 0.9, provider: 'fixture-provider', model: 'fixture-version',
    metric: 'fixture-confidence', evidenceRef: 'fixture-only-not-live-model', ...overrides };
}
function noEffects(r) {
  assert.equal(r.applied, false); assert.equal(r.hostAction, null);
  assert.equal(r.executionAuthorized, false); assert.equal(r.modelCalls, 0);
}
function work(laneId = 'review') {
  return { ...owner, ...revision, laneId, workItemId: 'job-1', goal: 'Original job', inScope: ['Read source'],
    nonGoals: ['Do not edit'], ownedPaths: ['src'], forbiddenPaths: ['secrets'], dependencies: [],
    doneCriteria: ['Independent evidence'], verification: ['Read source'], maxEffect: 'local-read', stopConditions: ['Cancellation'] };
}

test('AC-D01 native records prepare real bounded choices, no mutations or credential output', () => {
  const f = fixture(); const before = structuredClone(f); const r = buildAgentThreadAdvice(f);
  assert.equal(r.status, 'prepared'); assert.deepEqual(r.question.choices.map((c) => c.id), ['review', 'tests', '__devrules_abstain__']);
  assert.equal(r.laneId, null); noEffects(r); assert.deepEqual(f, before);
  for (const forbidden of ['handleHash', HANDLE, f.registry.initiatives[0].repo, 'launch', 'agentHandle']) assert.ok(!JSON.stringify(r).includes(forbidden));
});
test('AC-D03 valid supplied answer selects an existing lane without attesting a model call', () => {
  const f = fixture(); f.input.decision = answer(f); const r = buildAgentThreadAdvice(f);
  assert.equal(r.status, 'advised'); assert.equal(r.laneId, 'review'); noEffects(r);
  assert.equal(r.decisionEvidence.provenance, 'caller-supplied-not-service-attested');
});
test('AC-D02 explicit original choice wins over conflicting model suggestion', () => {
  const f = fixture(); f.input.preferredLaneId = 'tests'; f.input.decision = answer(f);
  const r = buildAgentThreadAdvice(f); assert.equal(r.laneId, 'tests'); assert.equal(r.reason, 'explicit-choice'); noEffects(r);
});
test('AC-D02 excluded explicit choice does not silently switch to another lane', () => {
  const f = fixture(); f.input.preferredLaneId = 'review'; f.input.excludedLaneIds = ['review'];
  const r = buildAgentThreadAdvice(f); assert.equal(r.status, 'abstained'); assert.equal(r.laneId, null);
  assert.equal(r.reason, 'explicit-choice-unavailable');
});
test('AC-D01 empty or unknown allow-list never creates agents', () => {
  for (const allowed of [[], ['missing'], ['PATH-tool-not-registered']]) {
    const f = fixture(); f.input.allowedLaneIds = allowed;
    const r = buildAgentThreadAdvice(f); assert.equal(r.status, 'abstained'); assert.equal(r.candidates.length, 0); noEffects(r);
  }
});
const excludedCases = [
  ['idle state lost', f => { f.registry.initiatives[0].lanes[0].state = 'paused'; }, 'lane-not-idle'],
  ['active work id retained', f => { f.registry.initiatives[0].lanes[0].activeWorkItemId = 'another-job'; }, 'lane-not-idle'],
  ['native host lacks fresh evidence', f => { f.registry.initiatives[0].lanes[0].bridgeAgentId = ''; }, 'native-host-not-observed'],
  ['agent removed', f => { f.bridge.agents.shift(); }, 'bridge-agent-missing'],
  ['agent retired', f => { f.bridge.agents[0].state = 'retired'; }, 'agent-not-active'],
  ['main-role agent', f => { f.bridge.agents[0].semanticRole = 'direction-owner'; }, 'agent-role-not-bounded'],
  ['main thread', f => { f.registry.initiatives[0].lanes[0].threadId = 'main-thread'; }, 'main-thread-excluded'],
  ...['repo', 'worktree', 'baseSha', 'threadRef', 'surface'].map(key => [`changed ${key}`, f => {
    f.bridge.agents[0][key] = key === 'baseSha' ? 'b'.repeat(40) : key === 'repo' || key === 'worktree' ? path.resolve('other-repo') : 'other-value';
  }, 'agent-binding-mismatch']),
  ['registration only', f => { f.bridge.agents[0].lastHeartbeatAt = f.bridge.agents[0].registeredAt; }, 'agent-heartbeat-not-current'],
  ['stale heartbeat', f => { f.input.heartbeatMaxAgeMs = 1000; }, 'agent-heartbeat-not-current'],
  ['future heartbeat', f => { f.bridge.agents[0].lastHeartbeatAt = iso(NOW.getTime() + 1000); }, 'agent-heartbeat-not-current'],
  ['expired lease', f => { f.bridge.agents[0].leaseExpiresAt = NOW.toISOString(); }, 'agent-heartbeat-not-current'],
  ['impossible extended lease', f => { f.bridge.agents[0].leaseExpiresAt = iso(NOW.getTime() + 86400000 * 2); }, 'agent-heartbeat-not-current'],
  ['future model evidence', f => { f.registry.initiatives[0].lanes[0].modelBinding.observedAt = iso(NOW.getTime() + 1); }, 'model-binding-not-observed'],
  ['same bridge on another lane', f => { f.registry.initiatives[0].lanes[1].bridgeAgentId = 'review-agent'; }, 'ambiguous-agent-binding'],
];
for (const [name, change, reason] of excludedCases) test(`AC-D01 ${name} is excluded`, () => {
  const f = fixture(); change(f); const r = buildAgentThreadAdvice(f);
  assert.ok(r.status !== 'fail', r.error); assert.equal(r.excluded.find(e => e.laneId === 'review')?.reason, reason);
  assert.ok(!r.candidates.some(e => e.laneId === 'review')); noEffects(r);
});
test('AC-D01 native enqueue makes idle lane unavailable to advice', () => {
  const f = fixture(); f.registry = planAgentThreadMutation(f.registry, 'enqueue', work(), NOW).registry;
  const r = buildAgentThreadAdvice(f); assert.equal(r.excluded[0].reason, 'lane-has-unfinished-work');
});
test('AC-D01 native unreviewed bridge delivery excludes its agent', () => {
  const f = fixture(); const agent = f.bridge.agents[0];
  f.bridge = planAgentBridgeMutation(f.bridge, 'enqueue', { actionId: 'delivery-1', attemptKey: 'attempt-1',
    ...work(), targetAgentId: agent.id, repo: agent.repo, worktree: agent.worktree, payload: { goal: 'existing job' } },
    { now: NOW, governanceAuthorized: true }).state;
  const r = buildAgentThreadAdvice(f); assert.equal(r.excluded[0].reason, 'agent-has-unfinished-delivery');
});
const invalidAnswers = [
  ['unknown lane', { laneId: 'imaginary' }, 'decision-lane-unknown'],
  ['missing confidence', { confidence: undefined }, 'decision-policy-or-confidence-missing'],
  ['null confidence', { confidence: null }, 'decision-policy-or-confidence-missing'],
  ['string confidence', { confidence: '0.99' }, 'decision-policy-or-confidence-missing'],
  ['NaN confidence', { confidence: NaN }, 'decision-policy-or-confidence-missing'],
  ['infinite confidence', { confidence: Infinity }, 'decision-policy-or-confidence-missing'],
  ['out of range', { confidence: 1.1 }, 'decision-policy-or-confidence-missing'],
  ['below explicit policy', { confidence: 0.79 }, 'decision-below-request-policy'],
  ['wrong request', { requestId: 'other-request' }, 'decision-snapshot-mismatch'],
  ['wrong snapshot', { snapshotDigest: 'sha256:' + 'b'.repeat(64) }, 'decision-snapshot-mismatch'],
  ['changed provider', { provider: 'other-provider' }, 'decision-model-policy-mismatch'],
  ['changed model', { model: 'other-model' }, 'decision-model-policy-mismatch'],
  ['different metric', { metric: 'top-probability' }, 'decision-model-policy-mismatch'],
  ['empty evidence', { evidenceRef: '' }, 'decision-invalid'],
  ['launch injection', { launch: 'do-not-execute-anything' }, 'decision-invalid'],
  ['null lane is abstention', { laneId: null }, 'decision-abstained'],
];
for (const [name, patch, reason] of invalidAnswers) test(`AC-D03 ${name} never dispatches`, () => {
  const f = fixture(); f.input.decision = answer(f, patch); const before = structuredClone(f);
  const r = buildAgentThreadAdvice(f); assert.equal(r.reason, reason); assert.equal(r.status, 'abstained'); assert.equal(r.laneId, null);
  noEffects(r); assert.deepEqual(f, before);
});
for (const [name, mutate] of [
  ['changed goal', f => { f.input.goal = 'A different task'; }],
  ['changed exclusions', f => { f.input.excludedLaneIds = ['tests']; }],
  ['changed model binding', f => { f.registry.initiatives[0].lanes[0].modelBinding.model = 'different-executor-model'; }],
  ['new main responsibility', f => { f.registry.initiatives[0].main.coreResponsibilities.push('new requirement'); }],
]) test(`AC-D03 old answer cannot cross ${name}`, () => {
  const f = fixture(); f.input.decision = answer(f); mutate(f); const r = buildAgentThreadAdvice(f);
  assert.equal(r.status, 'abstained'); assert.equal(r.reason, 'decision-snapshot-mismatch'); noEffects(r);
});
test('ordinary fresh heartbeat renewal does not invalidate unchanged candidates', () => {
  const f = fixture(); f.input.decision = answer(f);
  f.bridge = planAgentBridgeMutation(f.bridge, 'heartbeat', { agentId: 'review-agent', agentHandle: HANDLE }, { now: new Date(NOW.getTime() - 1000) }).state;
  assert.equal(buildAgentThreadAdvice(f).status, 'advised');
});
for (const [name, modify, reason] of [
  ['cancelled', f => { f.input.cancelled = true; }, 'request-cancelled'],
  ['expired', f => { f.now = new Date(Date.parse(f.input.expiresAt)); }, 'request-not-current'],
  ['not yet valid', f => { f.now = new Date(Date.parse(f.input.requestedAt) - 1); }, 'request-not-current'],
  ['stale task anchor', f => { f.registry.initiatives[0].anchorRevision = 'anchor-2'; }, 'task-revision-changed'],
]) test(`AC-D04 ${name} rejects late valid answer`, () => {
  const f = fixture(); f.input.decision = answer(f); modify(f); const r = buildAgentThreadAdvice(f);
  assert.equal(r.status, 'abstained'); assert.equal(r.reason, reason); assert.equal(r.laneId, null); noEffects(r);
});
for (const [name, change] of [
  ['duplicate lanes', f => f.registry.initiatives[0].lanes.push(structuredClone(f.registry.initiatives[0].lanes[0]))],
  ['duplicate initiatives', f => f.registry.initiatives.push(structuredClone(f.registry.initiatives[0]))],
  ['wrong owner', f => { f.input.actorThreadId = 'other-main'; }],
  ['write scope', f => { f.input.maxEffect = 'task-scoped-local-write'; }],
  ['nonboolean cancel', f => { f.input.cancelled = 'false'; }],
  ['duplicate allow-list', f => { f.input.allowedLaneIds = ['review', 'review']; }],
  ['invalid deadline', f => { f.input.expiresAt = '2026-02-30T00:00:00.000Z'; }],
  ['missing allow-list', f => { delete f.input.allowedLaneIds; }],
  ['unknown top-level fields', f => { f.input.mainModel = 'cheap'; }],
]) test(`input boundary rejects ${name}`, () => {
  const f = fixture(); change(f); const r = buildAgentThreadAdvice(f); assert.equal(r.status, 'fail'); noEffects(r);
});

async function diskFixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'thread-advice-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const clock = Date.now(); const repo = path.join(root, 'repo'); await fs.mkdir(repo);
  const state = path.join(root, 'thread.json'), bridgeState = path.join(root, 'bridge', 'state.json');
  assert.equal((await runAgentThreadCommand({ command: 'init', input: init(repo), apply: true, filePath: state, now: new Date(clock - 5000) })).status, 'pass');
  for (const lane of ['review', 'tests']) {
    assert.equal((await runAgentThreadCommand({ command: 'register', input: register(lane, repo, clock), apply: true,
      filePath: state, now: new Date(clock - 4000) })).status, 'pass');
    assert.equal((await runAgentBridgeCommand({ command: 'register', input: bridgeRegister(lane, repo), apply: true,
      registrationHandle: HANDLE, filePath: bridgeState, now: new Date(clock - 4000) })).status, 'pass');
    assert.equal((await runAgentBridgeCommand({ command: 'heartbeat', input: { agentId: `${lane}-agent`, agentHandle: HANDLE },
      apply: true, filePath: bridgeState, now: new Date(clock - 2000) })).status, 'pass');
  }
  const inputFile = path.join(root, 'request.json'); const input = request(clock);
  const put = value => fs.writeFile(inputFile, JSON.stringify(value), { mode: 0o600 }); await put(input);
  const options = { state, 'bridge-state': bridgeState, input: inputFile, json: true, apply: false };
  return { root, state, bridgeState, inputFile, input, put, options,
    run: () => runAgentThreadCliCommand('advise', options),
    bytes: () => Promise.all([state, bridgeState].map(p => fs.readFile(p, 'utf8'))) };
}
test('CLI actual prepare-consume-readback round trip never writes either native state', async t => {
  const f = await diskFixture(t); const before = await f.bytes(); const prepared = await f.run();
  assert.equal(prepared.status, 'prepared');
  f.input.decision = { requestId: f.input.requestId, snapshotDigest: prepared.snapshotDigest, laneId: 'tests', confidence: 0.9,
    ...Object.fromEntries(['provider', 'model', 'metric'].map(k => [k, f.input.decisionPolicy[k]])), evidenceRef: 'fixture-only' };
  await f.put(f.input); const r = await f.run(); assert.equal(r.status, 'advised'); assert.equal(r.laneId, 'tests'); noEffects(r);
  assert.deepEqual(await f.bytes(), before); assert.deepEqual(await f.run(), r);
  assert.match(renderAgentThreadCommandResult(r), /Suggested lane: tests/);
  const status = await runAgentThreadCliCommand('status', { state: f.state }); assert.equal(status.status, 'report');
  assert.equal(status.initiatives[0].workItems.length, 0);
});
test('CLI native enqueue invalidates previously prepared advice; no extra dispatch', async t => {
  const f = await diskFixture(t); const p = await f.run();
  assert.equal((await runAgentThreadCommand({ command: 'enqueue', input: work(), filePath: f.state, apply: true })).status, 'pass');
  f.input.decision = { requestId: f.input.requestId, snapshotDigest: p.snapshotDigest, laneId: 'review', confidence: 0.9,
    provider: 'fixture-provider', model: 'fixture-version', metric: 'fixture-confidence', evidenceRef: 'fixture-only' };
  await f.put(f.input); const before = await f.bytes(); const r = await f.run();
  assert.equal(r.status, 'abstained'); assert.equal(r.reason, 'decision-snapshot-mismatch'); assert.deepEqual(await f.bytes(), before);
  const status = JSON.parse(before[0]); assert.equal(status.initiatives[0].workItems[0].state, 'queued');
});
test('CLI cancellation and expired late answers clear selection', async t => {
  const f = await diskFixture(t); f.input.preferredLaneId = 'review'; f.input.cancelled = true; await f.put(f.input);
  assert.equal((await f.run()).reason, 'request-cancelled');
  f.input.cancelled = false; f.input.requestedAt = iso(Date.now() - 100000); f.input.expiresAt = iso(Date.now() - 1000);
  await f.put(f.input); assert.equal((await f.run()).reason, 'request-not-current');
});
test('CLI rejects apply, malformed/oversized/symlink requests, missing or corrupt state', async t => {
  const f = await diskFixture(t); const before = await f.bytes();
  assert.equal((await runAgentThreadCliCommand('advise', { ...f.options, apply: true })).reason, 'apply-not-supported');
  assert.equal((await runAgentThreadCliCommand('advise', { ...f.options, command: 'launch' })).status, 'fail');
  await fs.writeFile(f.inputFile, '{broken'); assert.equal((await f.run()).status, 'fail');
  await fs.writeFile(f.inputFile, ' '.repeat(65537)); assert.equal((await f.run()).status, 'fail');
  await f.put(f.input); const alias = path.join(f.root, 'alias.json'); await fs.symlink(f.inputFile, alias);
  assert.equal((await runAgentThreadCliCommand('advise', { ...f.options, input: alias })).status, 'fail');
  assert.deepEqual(await f.bytes(), before);
  await fs.writeFile(f.bridgeState, '{}'); assert.equal((await f.run()).status, 'fail');
  await fs.rm(f.bridgeState); assert.equal((await f.run()).status, 'abstained');
});
test('CLI advice never consumes or changes the original main model configuration', async t => {
  const f = await diskFixture(t); const modelFile = path.join(f.root, 'original-model.json');
  const original = '{"provider":"original","model":"keep-the-original-main-model"}\n'; await fs.writeFile(modelFile, original);
  await f.run(); assert.equal(await fs.readFile(modelFile, 'utf8'), original);
  assert.deepEqual((await fs.readdir(f.root)).sort(), ['bridge', 'original-model.json', 'repo', 'request.json', 'thread.json']);
});

test('same native thread behind two registered agent IDs is not two candidates', () => {
  const f = fixture(); f.registry.initiatives[0].lanes[1].threadId = 'review-thread';
  f.bridge.agents[1].threadRef = 'review-thread';
  const r = buildAgentThreadAdvice(f); assert.equal(r.status, 'abstained');
  assert.ok(r.excluded.every(e => e.reason === 'ambiguous-thread-binding'));
});
for (const [name, mutate] of [
  ['new registration instance', f => { f.bridge.agents[0].registeredAt = iso(NOW.getTime() - 3000); }],
  ['different semantic role', f => { f.bridge.agents[0].semanticRole = 'bounded-executor'; }],
  ['different delivery capability', f => { f.bridge.agents[0].capabilities.push = true; }],
]) test(`old advice cannot cross ${name}`, () => {
  const f = fixture(); f.input.decision = answer(f); mutate(f); const r = buildAgentThreadAdvice(f);
  assert.equal(r.status, 'abstained'); assert.equal(r.reason, 'decision-snapshot-mismatch'); noEffects(r);
});
test('no-model explicit baseline needs no service policy and leaves model binding untouched', () => {
  const f = fixture(); delete f.input.decisionPolicy; f.input.preferredLaneId = 'tests';
  const before = structuredClone(f.registry); const r = buildAgentThreadAdvice(f);
  assert.equal(r.laneId, 'tests'); assert.equal(r.decisionEvidence, null); assert.deepEqual(f.registry, before);
});
for (const [name, target] of [['state change', 'state'], ['input change', 'input'], ['cancellation', 'cancel']]) {
  test(`CLI double read observes real file ${name} before returning`, async t => {
    const f = await diskFixture(t); f.input.preferredLaneId = 'review'; await f.put(f.input);
    const original = fs.readFile.bind(fs); let intercepted = false;
    // Timing interposition only: the native reader still receives the exact real bytes.
    // Mutate a temporary on-disk fixture after its first read, not an internal module.
    t.mock.method(fs, 'readFile', async (...args) => {
      const bytes = await original(...args);
      if (args[0] === f.bridgeState && !intercepted) {
        intercepted = true;
        if (target === 'state') {
          const value = JSON.parse(await original(f.state, 'utf8'));
          value.initiatives[0].lanes[0].state = 'paused';
          await fs.writeFile(f.state, JSON.stringify(value));
        } else {
          const value = { ...f.input, ...(target === 'cancel' ? { cancelled: true } : { goal: 'Changed during read' }) };
          await f.put(value);
        }
      }
      return bytes;
    });
    const r = await f.run(); assert.ok(intercepted); assert.equal(r.status, 'abstained'); assert.equal(r.laneId, null);
    assert.equal(r.reason, target === 'state' ? 'agent-state-changed-during-read'
      : target === 'cancel' ? 'request-cancelled' : 'request-changed-during-read'); noEffects(r);
  });
}
test('advice projects only known model fields from an existing extended record', () => {
  const f = fixture(); f.registry.initiatives[0].lanes[0].modelBinding.privateExtra = 'do-not-copy-private-extra';
  const r = buildAgentThreadAdvice(f); assert.equal(r.status, 'prepared');
  assert.ok(!JSON.stringify(r).includes('do-not-copy-private-extra'));
  assert.ok(!('privateExtra' in r.candidates[0].modelBinding));
});

// Explicit full-checkout lane. Not enabled or counted by the isolated-subset run.
if (process.env.DEVRULES_ADVICE_FULL_CLI === '1') {
  test('FULL-CLI actual top-level dispatch, answer consumption and --apply rejection', async t => {
    const { execFileSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const f = await diskFixture(t);
    f.input.expiresAt = iso(Date.now() + 120000); f.input.heartbeatMaxAgeMs = 120000; await f.put(f.input);
    const command = fileURLToPath(new URL('./devrules.mjs', import.meta.url));
    const args = [command, 'agent', 'thread', 'advise', '--state', f.state, '--bridge-state', f.bridgeState, '--input', f.inputFile, '--json'];
    const invoke = () => JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8', timeout: 30000 }));
    const before = await f.bytes(); const prepared = invoke(); assert.equal(prepared.status, 'prepared');
    f.input.decision = { requestId: f.input.requestId, snapshotDigest: prepared.snapshotDigest, laneId: 'tests', confidence: 0.9,
      provider: 'fixture-provider', model: 'fixture-version', metric: 'fixture-confidence', evidenceRef: 'fixture-only-not-live' };
    await f.put(f.input); const result = invoke(); assert.equal(result.status, 'advised'); noEffects(result);
    assert.throws(() => execFileSync(process.execPath, [...args, '--apply'], { encoding: 'utf8', timeout: 30000 }), error => {
      assert.equal(error.status, 1); assert.equal(JSON.parse(error.stdout).status, 'fail'); return true;
    });
    assert.deepEqual(await f.bytes(), before);
  });
}
