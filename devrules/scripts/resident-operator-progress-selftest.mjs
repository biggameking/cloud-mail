#!/usr/bin/env node
// Oracle: continuation follows unchanged user intent and actual review evidence,
// not daily counts or process exit. Complete/blocked/unknown/current no-progress
// stays quiet; new requests/branches reopen; duplicate save is idempotent.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { residentPaths, normalizeResidentPolicy, emptyResidentState, sessionKey } from './devrules-lib/resident/contract.mjs';
import { saveResidentState, loadResidentState, saveOperatorReview, budgetSnapshot, sessionBudget } from './devrules-lib/resident/store.mjs';
import { discoverSession } from './devrules-lib/resident/discovery.mjs';
import { evaluateSession } from './devrules-lib/resident/policy.mjs';
import { missionAdmission, missionSignalHash } from './devrules-lib/resident/mission-runner.mjs';
import { operatorReviewFromBranch, buildOperatorCheckDirective, writeDirective, writeReceipt } from './devrules-lib/resident/directive.mjs';
import { runSessionCheck, residentPlan } from './devrules-lib/resident/supervisor.mjs';
import registerBridge from '../hooks/pi-resident-settled-extension.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-progress-')));
const paths = residentPaths({ homeDir: root, configRoot: root, dataRoot: root });
const now = new Date();
const policy = normalizeResidentPolicy({ checks: { homeSessions: true }, missions: { enabled: true }, repos: { assisted: ['alpha'] } });
assert.equal(policy.budget.dailyRounds, null);
assert.equal(policy.budget.perSessionDailyRounds, null);
assert.equal(policy.checks.maxPerDay, null);
assert.equal(policy.checks.cooldownMinutes, 0);
assert.equal(policy.missions.maxPerDay, null);
assert.equal(policy.missions.cooldownMinutes, 0);
const state = emptyResidentState(now);
state.budget.rounds = 1000;
const file = path.join(root, 'sessions', 'home', 'target.jsonl');
await fs.mkdir(path.dirname(file), { recursive: true });
const key = sessionKey(file);
state.sessions[key] = { day: state.budget.day, rounds: 1000, checksDay: state.budget.day, checks: 1000, lastCheckAt: now.toISOString() };
assert.equal(budgetSnapshot(state, policy, now).remaining, null);
assert.equal(sessionBudget(state, policy, key, now).remaining, null);
await saveResidentState(paths, state, now);
await fs.mkdir(paths.configRoot, { recursive: true });
await fs.writeFile(paths.policyPath, JSON.stringify(policy));
const header = { type: 'session', version: 3, id: 'progress', cwd: root };
const ticket = `dir-${'c'.repeat(24)}`;
let branch = [];
async function fixture(status, { user = 'u1', assistant = 'a2', evidence = ['fixture result'], toolText = 'stable bytes', includeMarker = true } = {}) {
 branch = [
  { type: 'message', id: user, parentId: null, timestamp: new Date(now.getTime() - 3600000).toISOString(), message: { role: 'user', content: 'synthetic request' } },
  { type: 'custom_message', id: 'check', parentId: user, timestamp: new Date().toISOString(), customType: 'devrules-resident-check', details: { ticket } },
  { type: 'message', id: 'tool', parentId: 'check', message: { role: 'toolResult', toolName: 'read', content: [{ type: 'text', text: toolText }] } },
  { type: 'message', id: assistant, parentId: 'tool', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: includeMarker ? `<resident-review>${JSON.stringify({ ticket, status, evidence })}</resident-review>` : '阶段已完成，但原任务尚未完成' }] } },
 ];
 await fs.writeFile(file, [header, ...branch].map(e => JSON.stringify(e)).join('\n')+'\n');
}
async function decision() {
 return evaluateSession({ session: await discoverSession(file), presence: { state: 'closed' }, policy, state: (await loadResidentState(paths)).state, now });
}
await fixture('continue');
const directive = buildOperatorCheckDirective({ sessionFile: file, sessionId: 'progress', now });
state.sessions[key].lastCheckTicket = directive.ticket;
await saveResidentState(paths, state, now);
await writeDirective(paths, file, directive);
const pendingPlan = await residentPlan({ paths, sessionsRoot: path.join(root, 'sessions'), now });
assert.equal(pendingPlan.inventory[0].reason, 'check-pending', 'an unconsumed mailbox cannot be replaced by another check');
await writeReceipt(paths, file, { ticket: directive.ticket, status: 'consumed' });
assert.equal((await residentPlan({ paths, sessionsRoot: path.join(root, 'sessions'), now })).inventory[0].eligible, true);
const running = branch.slice(0, -1);
await fs.writeFile(file, [header, ...running].map(e => JSON.stringify(e)).join('\n')+'\n');
assert.equal((await decision()).reason, 'check-running', 'delivery is not completion: a composing review is not launched again');
await fixture('continue');
assert.equal((await decision()).eligible, true, '1000 successful/check rounds cannot block default progress');
await saveOperatorReview(paths, file, ticket);
assert.equal((await decision()).eligible, true);
await saveOperatorReview(paths, file, ticket);
assert.equal((await decision()).eligible, true, 'host and runner saving the same final answer is not another attempt');
await fixture('continue', { assistant: 'a3', evidence: ['same result reworded'] });
await saveOperatorReview(paths, file, ticket);
assert.equal((await decision()).reason, 'review-no-progress', 'new assistant IDs with identical evidence do not make progress');
await fixture('continue', { assistant: 'a4', toolText: 'new observed bytes' });
await saveOperatorReview(paths, file, ticket);
assert.equal((await decision()).eligible, true, 'actual changed observations reopen progress');
await fixture('complete', { assistant: 'a5' });
await saveOperatorReview(paths, file, ticket);
assert.equal((await decision()).reason, 'request-complete');
assert.equal((await decision()).reason, 'request-complete', 'repeat timer sees the durable terminal marker');
const requested = await runSessionCheck({ paths, sessionsRoot: path.join(root, 'sessions'), policy, session: 'progress', now });
assert.equal(requested.reason, 'request-complete', 'manual checks do not silently reopen a completed request');
const alias = path.join(root, 'alias.jsonl');
await fs.symlink(file, alias);
assert.equal((await discoverSession(alias)).sessionFile, file, 'logical workspace aliases share the same completion identity');
assert.equal((await runSessionCheck({ paths, sessionsRoot: path.join(root, 'sessions'), policy, session: alias, now })).reason, 'request-complete');
await fixture('continue', { user: 'u2', assistant: 'a6' });
assert.equal((await decision()).eligible, true, 'new real user request is not permanently suppressed');
await fixture('continue', { assistant: 'fork-answer' });
assert.equal((await decision()).eligible, true, 'a different current branch does not inherit another answer completion');
assert.equal(operatorReviewFromBranch(branch).status, 'continue');
await fixture('complete', { assistant: 'malformed', evidence: [] });
assert.equal(operatorReviewFromBranch(branch).status, 'unknown', 'an unsupported completion assertion is never completed');
await fixture('complete', { assistant: 'no-marker', includeMarker: false });
await saveOperatorReview(paths, file, ticket);
assert.equal((await decision()).reason, 'review-unknown', 'missing judgment fails visibly without recurring blind checks');
await fixture('blocked', { user: 'u3', assistant: 'blocked', evidence: ['specific protected action remains'] });
await saveOperatorReview(paths, file, ticket);
assert.equal((await decision()).reason, 'review-blocked');
await fixture('continue', { assistant: 'words-only' });
branch.splice(2, 1); branch.at(-1).parentId = 'check';
assert.equal(operatorReviewFromBranch(branch).status, 'no-progress', 'model claims without any independent observation cannot continue');
const handlers = new Map();
registerBridge({ on: (name, fn) => handlers.set(name, fn), getActiveTools: () => ['read'], sendMessage: () => {} }, { paths });
const ctx = { sessionManager: { getBranch: () => branch, getSessionFile: () => file } };
await fixture('continue', { user: 'u4', assistant: 'step-one', toolText: 'one new proof' });
// Custom-message/RPC continuation can arrive without before_agent_start.
const system = { role: 'system', content: 'existing authority rules', toolsAdded: [{ name: 'read' }], timestamp: 1 };
const input = { role: 'user', content: 'original request' };
const context = await handlers.get('context_with_system')({ messages: [system, input] }, ctx);
assert.ok(context.messages[0].content.includes('<resident-review>'));
assert.equal(context.messages[0].toolsAdded, system.toolsAdded, 'protocol cannot broaden tool declarations');
assert.equal(system.content, 'existing authority rules', 'provider context projection does not mutate original state');
assert.equal(context.messages[1], input);
assert.equal(await handlers.get('context_with_system')({ messages: context.messages }, ctx), undefined, 'protocol is not duplicated');
const continued = await handlers.get('agent_before_settle')({ outcome: 'completed' }, ctx);
assert.equal(continued.continue, true, 'real progress uses the current native owner instead of a second wake-up');
assert.equal(continued.entries[0].customType, 'devrules-resident-progress');
assert.equal(await handlers.get('agent_before_settle')({ outcome: 'completed' }, ctx), undefined, 'the same final entry cannot continue twice');
await fixture('continue', { user: 'u4', assistant: 'step-two', toolText: 'one new proof' });
assert.equal(await handlers.get('agent_before_settle')({ outcome: 'completed' }, ctx), undefined, 'rewording without new proof stops');
await fixture('complete', { user: 'u4', assistant: 'finished' });
assert.equal(await handlers.get('agent_before_settle')({ outcome: 'completed' }, ctx), undefined, 'whole-request completion never continues');
const mission = { repo: 'alpha', path: root, evidence: ['intent cue'] };
const signalHash = missionSignalHash(mission);
assert.equal(missionAdmission({ mission, policy, state: { missions: { alpha: { day: state.budget.day, runs: 1000, lastRunAt: now.toISOString() } } }, signalHash, now }).eligible, true);
assert.equal(missionAdmission({ mission, policy, state: { missions: { alpha: { lastOutcome: 'completed', signalHash } } }, signalHash, now }).reason, 'mission-complete');
assert.equal(missionAdmission({ mission, policy, state: { missions: { alpha: { lastOutcome: 'completed', signalHash: 'old' } } }, signalHash, now }).eligible, true);
assert.equal(missionAdmission({ mission, policy, state: {}, signalHash, busyRepos: new Set(['alpha']), now }).reason, 'mission-running');
assert.equal((await loadResidentState(paths)).state.budget.rounds, 1000, 'removing caps never resets accounting');
await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-progress-selftest: pass');
