#!/usr/bin/env node
// Claim/oracle: a real final settlement wakes the existing resident exactly
// once without a model-callable tool; interruption, stale branches, protected
// scope and resident-generated replies never create another execution.
// Observe persisted events, reservations, directives and host sendMessage.
// Challenges: concurrent dispatch, fresh-user idle denial, stale branch,
// disabled/read-only policy and forged reservation. No provider is mocked as
// proof of actual task completion; the separate real-Pi probe owns that claim.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { residentPaths, defaultResidentPolicy, sessionKey } from './devrules-lib/resident/contract.mjs';
import { enqueueSettledEvent, makeSettledEvent, settledAnchor, readSettledEvent, updateSettledEvent, settledDirectivePath } from './devrules-lib/resident/settled-inbox.mjs';
import { dispatchSettled, drainSettled } from './devrules-lib/resident/settled-supervisor.mjs';
import { evaluateSession } from './devrules-lib/resident/policy.mjs';
import { discoverSession } from './devrules-lib/resident/discovery.mjs';
import { loadResidentState, updateResidentState } from './devrules-lib/resident/store.mjs';
import registerBridge from '../hooks/pi-resident-settled-extension.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-settled-')));
const paths = residentPaths({ homeDir: root, configRoot: path.join(root, 'config'), dataRoot: path.join(root, 'data') });
const now = new Date();
const policy = defaultResidentPolicy();
policy.checks.homeSessions = true;
policy.runtimeEntry = path.join(root, 'scripts', 'devrules.mjs');
await fs.mkdir(paths.configRoot, { recursive: true });
await fs.writeFile(paths.policyPath, JSON.stringify(policy));
const makeBranch = () => [
  { type: 'message', id: 'u1', parentId: null, timestamp: now.toISOString(), message: { role: 'user', content: 'synthetic request' } },
  { type: 'message', id: 'a1', parentId: 'u1', timestamp: now.toISOString(), message: { role: 'assistant', content: [], stopReason: 'stop' } },
];
const presenceRecord = (name, state) => ({ schemaVersion: 1, recordType: 'devrules-resident-presence', state, sessionId: name, pid: process.pid, startedAt: now.toISOString(), heartbeatAt: now.toISOString() });
async function fixture(name) {
  const file = path.join(root, `${name}.jsonl`);
  const branch = makeBranch();
  await fs.writeFile(file, [JSON.stringify({ type: 'session', id: name, cwd: root, version: 3 }), ...branch.map((e) => JSON.stringify(e)), ''].join('\n'));
  const event = makeSettledEvent({ sessionFile: file, sessionId: name, anchor: settledAnchor(branch), tools: ['read'], now });
  await enqueueSettledEvent(paths, event);
  return { file, branch, event };
}
let calls = 0;
const runner = async (opts) => { calls++; assert.deepEqual(opts.tools, ['read']); await new Promise((r) => setTimeout(r, 30)); return { status: 'consumed', reason: 'settled-operator-check', ticket: opts.directive.ticket }; };

const f = await fixture('fresh');
const session = await discoverSession(f.file);
const empty = (await loadResidentState(paths, { now })).state;
assert.equal(evaluateSession({ session, policy, state: empty, presence: { state: 'closed' }, now }).reason, 'recent-user-activity');
const results = await Promise.all([dispatchSettled({ paths, sessionFile: f.file, policy, runner, now }), dispatchSettled({ paths, sessionFile: f.file, policy, runner, now })]);
assert.equal(calls, 1, 'concurrent notifications launch exactly one review');
assert.ok(results.some((r) => r.status === 'consumed'));
assert.equal((await loadResidentState(paths)).state.budget.rounds, 1);
await enqueueSettledEvent(paths, f.event);
assert.equal((await readSettledEvent(paths, f.file)).status, 'consumed', 'repeat final/shutdown preserves the receipt');
assert.equal((await dispatchSettled({ paths, sessionFile: f.file, policy, runner, now })).status, 'unchanged');

for (const reason of ['repo-read-only', 'policy-disabled', 'paused']) {
  const ff = await fixture(reason);
  const p = structuredClone(policy);
  if (reason === 'repo-read-only') p.repos.readOnly = [path.basename(root)];
  if (reason === 'policy-disabled') p.enabled = false;
  if (reason === 'paused') await updateResidentState(paths, (s) => { s.paused = true; });
  const before = calls;
  for (const requested of [false, true]) {
    assert.equal((await dispatchSettled({ paths, sessionFile: ff.file, policy: p, runner, now, requested })).reason, reason);
    assert.equal(calls, before, 'on-demand quota exceptions do not override protected admission');
  }
  await updateResidentState(paths, (s) => { s.paused = false; });
}

const stale = await fixture('stale');
await fs.appendFile(stale.file, `${JSON.stringify({ type: 'message', id: 'u2', parentId: 'a1', timestamp: now.toISOString(), message: { role: 'user', content: 'changed request' } })}\n`);
assert.equal((await dispatchSettled({ paths, sessionFile: stale.file, policy, runner, now })).status, 'superseded');

const live = await fixture('live');
await fs.mkdir(paths.presenceDir, { recursive: true });
const presenceFile = path.join(paths.presenceDir, `${sessionKey(live.file)}.json`);
await fs.writeFile(presenceFile, JSON.stringify(presenceRecord('live', 'open')));
const issued = await dispatchSettled({ paths, sessionFile: live.file, policy, runner, now });
assert.equal(issued.status, 'issued');
const beforeClose = (await loadResidentState(paths)).state.budget.rounds;
await fs.writeFile(presenceFile, JSON.stringify(presenceRecord('live', 'closed')));
assert.equal((await dispatchSettled({ paths, sessionFile: live.file, policy, runner, now })).status, 'consumed');
assert.equal((await loadResidentState(paths)).state.budget.rounds, beforeClose, 'shutdown reuses one reservation');

// Exercise the actual host projection without registering ANY tools.
const h = await fixture('host');
const handlers = new Map();
const launches = [];
const messages = [];
const pi = { on: (name, fn) => handlers.set(name, fn), getActiveTools: () => ['read'], sendMessage: (...args) => messages.push(args) };
const ctx = { isIdle: () => true, hasPendingMessages: () => false, sessionManager: { getBranch: () => h.branch, getSessionFile: () => h.file, getSessionId: () => 'host' } };
const bridge = registerBridge(pi, { paths, pollMs: 60_000, launch: (cmd, args) => { launches.push([cmd, args]); const child = new EventEmitter(); child.unref = () => {}; return child; }, warn: (e) => { throw e; } });
await handlers.get('agent_before_settle')({ outcome: 'completed' }, ctx);
await handlers.get('agent_settled')({}, ctx);
assert.equal(launches.length, 1, 'notification is automatic, not a signal_jax_resume tool call');
assert.equal(launches[0][1].includes('--apply'), true);
await dispatchSettled({ paths, sessionFile: h.file, policy, runner: async () => ({ status: 'issued' }), now });
// Reissue through the live lane so the real projection consumes its protocol.
await fs.writeFile(path.join(paths.presenceDir, `${sessionKey(h.file)}.json`), JSON.stringify(presenceRecord('host', 'open')));
await dispatchSettled({ paths, sessionFile: h.file, policy, runner, now });
assert.equal(await fs.stat(settledDirectivePath(paths, h.file)).then(() => true, () => false), true);
await bridge.pump(ctx);
assert.equal(messages.length, 1);
assert.equal(messages[0][0].customType, 'devrules-resident-check');
assert.equal(messages[0][1].triggerTurn, true);
await bridge.pump(ctx);
assert.equal(messages.length, 1, 'directive is single use');
h.branch.push({ type: 'custom_message', id: 'check', parentId: 'a1', customType: 'devrules-resident-check' });
assert.equal(settledAnchor(h.branch), null, 'resident reply cannot notify itself forever');
await handlers.get('agent_settled')({}, ctx);
assert.equal(launches.length, 1);
await handlers.get('before_agent_start')({}, ctx);
await handlers.get('agent_before_settle')({ outcome: 'aborted' }, ctx);
h.branch = makeBranch();
await handlers.get('agent_settled')({}, ctx);
assert.equal(launches.length, 1, 'abort is not an automatic retry');
await handlers.get('session_shutdown')({}, ctx);

const failure = await fixture('failure');
const launchFailure = await dispatchSettled({ paths, sessionFile: failure.file, policy, now, runner: async () => { throw new Error('simulated launch failure'); } });
assert.equal(launchFailure.status, 'failed');
assert.equal(launchFailure.reason, 'check-launch-failed');
assert.equal((await readSettledEvent(paths, failure.file)).dispatchPid, 0, 'failed launch cannot retain a live dispatcher');
const beforeRetry = calls;
assert.equal((await dispatchSettled({ paths, sessionFile: failure.file, policy, runner, now })).status, 'unchanged', 'an uncertain failed launch is not blindly repeated');
assert.equal(calls, beforeRetry);

const quota = await fixture('quota');
const capped = structuredClone(policy);
capped.budget.dailyRounds = 0;
const beforeQuota = calls;
assert.equal((await dispatchSettled({ paths, sessionFile: quota.file, policy: capped, runner, now })).reason, 'budget-daily-exhausted');
assert.equal(calls, beforeQuota, 'automatic wake-up does not override quota');
await updateSettledEvent(paths, quota.file, (e) => ({ ...e, ticket: `dir-${'a'.repeat(24)}`, status: 'issued' }));
assert.equal((await dispatchSettled({ paths, sessionFile: quota.file, policy: capped, runner, now })).reason, 'budget-daily-exhausted', 'a file cannot claim an unobserved reservation');
assert.equal((await dispatchSettled({ paths, sessionFile: quota.file, policy: capped, runner, now, requested: true })).status, 'consumed', 'an explicit on-demand check retains its existing numeric-budget override');

const q1 = await fixture('queued1');
const q2 = await fixture('queued2');
const drained = await drainSettled({ paths, policy, runner, now, maxActions: 20 });
assert.equal((await readSettledEvent(paths, q1.file)).status, 'consumed');
assert.equal((await readSettledEvent(paths, q2.file)).status, 'consumed');
assert.ok(drained.length >= 2, 'existing timer drains missed wake-ups for distinct sessions');
await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-settled-selftest: pass');
