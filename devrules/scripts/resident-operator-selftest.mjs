#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { renderTick } from './devrules-lib/resident/command.mjs';
import { residentPaths, classifyPresence, normalizeResidentPolicy, sessionKey } from './devrules-lib/resident/contract.mjs';
import { discoverSessions } from './devrules-lib/resident/discovery.mjs';
import { presenceFilePath } from './devrules-lib/resident/contract.mjs';
import {
  loadPortfolio,
  portfolioDue,
  portfolioSummary,
  savePortfolio,
  scanPortfolio,
} from './devrules-lib/resident/portfolio.mjs';
import { briefDue, renderBrief } from './devrules-lib/resident/brief.mjs';
import { directiveFilePath, writeReceipt } from './devrules-lib/resident/directive.mjs';
import { resolveRepoPolicy } from './devrules-lib/resident/policy.mjs';
import {
  loadResidentPolicy,
  residentPlan,
  residentScan,
  residentTick as productionResidentTick,
  saveResidentPolicy,
  setResidentAllow,
  setResidentPaused,
  runSessionCheck,
} from './devrules-lib/resident/supervisor.mjs';
import { loadResidentState } from './devrules-lib/resident/store.mjs';
import {
  applyGoalEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  createGoalSessionGenerationEvent,
  createGoalStatusEvent,
  createGoalWaitStartedEvent,
  createProofObservedEvent,
  emptyGoalRuntimeState,
} from './devrules-lib/goal/index.mjs';

// Session discovery and the Pi heartbeat extension key sessions by their real
// path; create the fixture at its real path (macOS temp sits behind the
// /var -> /private/var symlink) so fixture paths match what they resolve to.
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-selftest-')));
// Keep this local regression independent of the signed-in GitHub account and
// its repositories. Real Git operations below still use the system binary.
const fixtureBin = path.join(root, 'bin');
await fs.mkdir(fixtureBin);
await fs.writeFile(path.join(fixtureBin, 'gh'), `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === 'api' && args[1] === 'user') console.log(JSON.stringify({login: 'selftest'}));
else if (args[0] === 'repo' && args[1] === 'list') console.log('[]');
else if (args[0] === 'pr' && args[1] === 'list') console.log('[]');
else if (args[0] === 'auth' && args[1] === 'status') process.exit(0);
else process.exit(1);
`, { mode: 0o700 });
process.env.PATH = `${fixtureBin}${path.delimiter}${process.env.PATH || ''}`;
const home = path.join(root, 'home');
const fixtureWorkspace = path.join(root, 'workspace');
await fs.mkdir(fixtureWorkspace);
const residentTick = (options) => productionResidentTick({
  homeDir: home, workspaceRoots: [fixtureWorkspace], ...options,
});
const dataRoot = path.join(root, 'data');
const configRoot = path.join(root, 'config');
const sessionsRoot = path.join(home, '.pi', 'agent', 'sessions');
const projectDir = path.join(sessionsRoot, '--demo--');
const paths = residentPaths({ homeDir: home, dataRoot, configRoot });
const FIXED_NOW = new Date('2026-09-28T12:00:00.000Z');

async function writeGoalSession(filePath, { goalStatus = 'active', deadlineAt = 0, cwd, sessionId = 'resident-test' } = {}) {
  let state = emptyGoalRuntimeState();
  const created = createGoalCreatedEvent(state, {
    id: `goal-${sessionId}`,
    objective: 'Exercise the resident operator',
    acceptanceCriteria: ['Resident adopts ownerless goals'],
    tokenBudget: null,
    at: 1,
  });
  const events = [created];
  state = applyGoalEvent(state, created);
  if (goalStatus === 'waiting') {
    const generation = createGoalSessionGenerationEvent(state, {
      sessionId, reason: 'resident selftest claim', at: 2,
    });
    events.push(generation);
    state = applyGoalEvent(state, generation);
    const waiting = createGoalWaitStartedEvent(state, {
      waitId: 'wait-1',
      ownerId: 'owner-1',
      reason: 'external dependency',
      deadlineAt,
      sessionId,
      at: 3,
    });
    events.push(waiting);
    state = applyGoalEvent(state, waiting);
  } else if (goalStatus === 'complete') {
    const proof = createProofObservedEvent(state, {
      receiptId: 'resident-proof', kind: 'test', summary: 'resident finished', success: true, at: 2,
    });
    events.push(proof);
    state = applyGoalEvent(state, proof);
    const checkpoint = createGoalCheckpointEvent(state, {
      turnId: 'resident-turn', phase: 'resident', summary: 'Resident adopts ownerless goals',
      acceptanceEvidence: [{
        criterionId: 'criterion-1', receiptId: 'resident-proof', summary: 'resident finished', verifier: 'resident selftest',
      }],
      at: 3,
    });
    events.push(checkpoint);
    state = applyGoalEvent(state, checkpoint);
    const done = createGoalStatusEvent(state, { status: 'complete', source: 'model', at: 4 });
    events.push(done);
    state = applyGoalEvent(state, done);
  } else if (goalStatus === 'paused') {
    const paused = createGoalStatusEvent(state, { status: 'paused', source: 'user', at: 3 });
    events.push(paused);
    state = applyGoalEvent(state, paused);
  }
  const header = { type: 'session', version: 3, id: sessionId, timestamp: new Date(0).toISOString(), cwd };
  const entries = events.map((event, index) => ({
    type: 'custom',
    id: `entry-${index + 1}`,
    parentId: index === 0 ? null : `entry-${index}`,
    timestamp: new Date(index * 1000).toISOString(),
    customType: 'devrules-goal',
    data: event,
  }));
  await fs.writeFile(filePath, `${[header, ...entries].map((value) => JSON.stringify(value)).join('\n')}\n`);
}

async function fakeRepo(name) {
  const repoPath = path.join(root, 'repos', name);
  await fs.mkdir(path.join(repoPath, '.git'), { recursive: true });
  return repoPath;
}

async function writePresence(sessionFile, { pid = process.pid, heartbeatAt = new Date().toISOString(), state = 'open' } = {}) {
  const filePath = presenceFilePath(paths, sessionFile);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify({
    schemaVersion: 1,
    recordType: 'devrules-resident-presence',
    state,
    sessionId: 'demo-session',
    pid,
    cwd: '',
    mode: 'tui',
    model: '',
    startedAt: new Date().toISOString(),
    heartbeatAt,
  })}\n`);
}

async function basePolicy(overrides = {}) {
  await fs.mkdir(paths.configRoot, { recursive: true });
  return saveResidentPolicy(paths, normalizeResidentPolicy({
    repos: { default: 'goal-only', readOnly: ['restricted-repo'] },
    ...overrides,
  }));
}

// -- policy validation ------------------------------------------------------
assert.throws(() => normalizeResidentPolicy({ mode: 'assisted' }), /mode must be one of/);
assert.throws(() => normalizeResidentPolicy({ quietHours: { start: '23:00', end: '' } }), /quietHours/);
assert.equal(normalizeResidentPolicy({}).mode, 'goal-only');
assert.equal(normalizeResidentPolicy({}).schemaVersion, 1);
assert.equal(normalizeResidentPolicy({ repos: { default: 'off' } }).repos.default, 'off');

// -- presence classification ------------------------------------------------
assert.equal(classifyPresence(null), 'none');
assert.equal(classifyPresence({ heartbeatAt: new Date().toISOString(), pid: process.pid, startedAt: new Date().toISOString() }), 'live');
assert.equal(classifyPresence({
  heartbeatAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  pid: process.pid,
  startedAt: new Date().toISOString(),
}), 'live', 'a suspended owner with an old heartbeat still owns its session');
assert.equal(classifyPresence({
  heartbeatAt: new Date().toISOString(),
  pid: 999_999,
  startedAt: new Date().toISOString(),
}, FIXED_NOW, 90_000), 'stale');
assert.equal(classifyPresence({
  heartbeatAt: new Date().toISOString(),
  pid: process.pid,
  startedAt: new Date().toISOString(),
  state: 'closed',
}), 'closed');

// -- discovery --------------------------------------------------------------
await fs.mkdir(projectDir, { recursive: true });
const demoRepo = await fakeRepo('demo-repo');
const activeFile = path.join(projectDir, 'active.jsonl');
await writeGoalSession(activeFile, { cwd: demoRepo });
const sessions = await discoverSessions({ sessionsRoot });
assert.equal(sessions.length, 1);
assert.equal(sessions[0].goalStatus, 'active');
assert.equal(sessions[0].repoKey, 'demo-repo');

// -- eligibility: unknown presence requires the allowlist -------------------
await basePolicy();
let plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW });
assert.equal(plan.actions.length, 0);
assert.equal(plan.inventory[0].reason, 'presence-unknown');

await setResidentAllow({ paths, entry: path.basename(activeFile, '.jsonl') });
await setResidentAllow({ paths, entry: sessions[0].sessionId });
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW });
assert.equal(plan.actions.length, 1, 'allowlisted session is eligible');
assert.equal(plan.actions[0].reason, 'goal-active');

// -- a live heartbeat blocks adoption ---------------------------------------
await writePresence(activeFile);
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(plan.actions.length, 0);
assert.equal(plan.inventory[0].reason, 'presence-live');

// -- a stale heartbeat (owner exit) unblocks adoption ------------------------
await writePresence(activeFile, { pid: 999_999 });
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(plan.actions.length, 1);
assert.equal(plan.inventory[0].presence, 'stale');

// -- a suspended owner (old heartbeat, pid alive) still blocks adoption -------
await writePresence(activeFile, { heartbeatAt: new Date(Date.now() - 30 * 60_000).toISOString() });
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(plan.actions.length, 0, 'a stopped or suspended Pi must never lose ownership');
assert.equal(plan.inventory.find((item) => item.sessionId === sessions[0].sessionId).reason, 'presence-live');
await writePresence(activeFile, { pid: 999_999 });

// -- a closed heartbeat is ownerless without an allowlist ---------------------
await writePresence(activeFile, { pid: process.pid, state: 'closed' });
await saveResidentPolicy(paths, normalizeResidentPolicy({ repos: { default: 'goal-only', readOnly: ['restricted-repo'] } }));
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(plan.actions.length, 1, 'a cleanly closed session is adoptable without the allowlist');
assert.equal(plan.inventory[0].presence, 'closed');
await setResidentAllow({ paths, entry: sessions[0].sessionId });

// -- read-only repositories are reported, never adopted ----------------------
const tradeRepo = await fakeRepo('restricted-repo');
const tradeFile = path.join(projectDir, 'trade.jsonl');
await writeGoalSession(tradeFile, { cwd: tradeRepo, sessionId: 'trade-session' });
await writePresence(tradeFile, { pid: 999_999 });
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(plan.actions.length, 1, 'only the writable repo is adoptable');
assert.equal(plan.inventory.find((item) => item.repoKey === 'restricted-repo').reason, 'repo-read-only');

// -- waiting goals -----------------------------------------------------------
const waitingFile = path.join(projectDir, 'waiting.jsonl');
await writeGoalSession(waitingFile, { goalStatus: 'waiting', deadlineAt: Math.floor(FIXED_NOW.getTime() / 1000) + 3600, cwd: demoRepo, sessionId: 'waiting-session' });
await writePresence(waitingFile, { pid: 999_999 });
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(plan.inventory.find((item) => item.sessionId === 'waiting-session').reason, 'waiting-not-due');

await writeGoalSession(waitingFile, { goalStatus: 'waiting', deadlineAt: Math.floor(FIXED_NOW.getTime() / 1000) - 60, cwd: demoRepo, sessionId: 'waiting-session' });
await writePresence(waitingFile, { pid: 999_999 });
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(plan.inventory.find((item) => item.sessionId === 'waiting-session').reason, 'goal-waiting-expired');

// -- pause blocks everything -------------------------------------------------
await setResidentPaused({ paths, paused: true, reason: 'selftest' });
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(plan.actions.length, 0);
assert.ok(plan.inventory.every((item) => item.reason === 'paused'));
await setResidentPaused({ paths, paused: false });

// -- tick dry run performs no state change -----------------------------------
const dry = await residentTick({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(dry.applied, false);
assert.equal(dry.executed.length, 0);
const stateAfterDry = await loadResidentState(paths, { now: FIXED_NOW });
assert.equal(stateAfterDry.state.budget.rounds, 0);

// -- tick apply adopts an ownerless allowed session ---------------------------
let runnerCalls = 0;
const completingRunner = async ({ sessionFile }) => {
  runnerCalls += 1;
  await writeGoalSession(sessionFile, { goalStatus: 'complete', cwd: demoRepo, sessionId: 'resident-test' });
  return { status: 'complete', launches: 1 };
};
await basePolicy({ budget: { dailyRounds: 5, perSessionDailyRounds: 3 } });
await setResidentAllow({ paths, entry: sessions[0].sessionId });
const applied = await residentTick({
  paths,
  sessionsRoot,
  now: FIXED_NOW,
  pidProbe: (pid) => pid === process.pid,
  runner: completingRunner,
  maxActions: 1,
  apply: true,
});
assert.equal(applied.applied, true);
assert.equal(runnerCalls, 1);
assert.equal(applied.executed.length, 1);
assert.equal(applied.executed[0].status, 'completed');
assert.equal(applied.executed[0].goalStatusAfter, 'complete');
const stateAfterApply = await loadResidentState(paths, { now: FIXED_NOW });
assert.equal(stateAfterApply.state.budget.rounds, 1);
assert.equal(await fs.readFile(paths.logPath, 'utf8').then((text) => text.trim().split('\n').length >= 1), true);

// -- repeated runner failures create a cooldown -------------------------------
const failingRunner = async () => {
  throw new Error('simulated runner crash');
};
await basePolicy({ budget: { dailyRounds: 5, perSessionDailyRounds: 3 } });
await setResidentAllow({ paths, entry: sessions[0].sessionId });
await writeGoalSession(activeFile, { cwd: demoRepo });
await writePresence(activeFile, { pid: 999_999 });
const first = await residentTick({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid, runner: failingRunner, maxActions: 1, apply: true });
assert.equal(first.executed[0].status, 'failed');
const second = await residentTick({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid, runner: failingRunner, maxActions: 1, apply: true });
assert.equal(second.executed[0].status, 'failed');
const stateAfterFailures = await loadResidentState(paths, { now: FIXED_NOW });
const cooldown = Object.values(stateAfterFailures.state.sessions).find((entry) => entry.cooldownUntil);
assert.ok(cooldown && Date.parse(cooldown.cooldownUntil) > FIXED_NOW.getTime(), 'cooldown is set after two failures');
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.ok(plan.inventory.some((item) => item.reason === 'cooldown'));

// -- budget exhaustion --------------------------------------------------------
await basePolicy({ budget: { dailyRounds: 0, perSessionDailyRounds: 0 } });
await setResidentAllow({ paths, entry: sessions[0].sessionId });
await writeGoalSession(activeFile, { cwd: demoRepo });
await writePresence(activeFile, { pid: 999_999 });
plan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
const activeItem = plan.inventory.find((item) => item.sessionId === sessions[0].sessionId);
assert.equal(activeItem.reason, 'budget-daily-exhausted');

// -- portfolio scan (read-only analysis) --------------------------------------
async function initRepo(dir, message) {
  await fs.mkdir(dir, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['-c', 'user.email=selftest@example.com', '-c', 'user.name=selftest', 'commit', '-q', '--allow-empty', '-m', message], { cwd: dir });
}

const workspaceRoot = path.join(root, 'portfolio-ws');
await initRepo(path.join(workspaceRoot, 'repo-alpha'), 'alpha init');
await fs.writeFile(path.join(workspaceRoot, 'repo-alpha', 'dirty.txt'), 'x\n');
await initRepo(path.join(workspaceRoot, 'restricted-repo'), 'trade init');
const policyNow = (await loadResidentPolicy(paths)).policy;
const portfolio = await scanPortfolio({ workspaceRoots: [workspaceRoot], policy: policyNow, now: FIXED_NOW });
assert.equal(portfolio.repoCount, 2);
const alphaEntry = portfolio.repos.find((repo) => repo.name === 'repo-alpha');
assert.ok(Date.parse(alphaEntry.lastCommitAt), 'real git metadata is captured');
assert.equal(alphaEntry.dirtyFiles, 1);
assert.equal(alphaEntry.policy, 'goal-only');
assert.equal(portfolio.repos.find((repo) => repo.name === 'restricted-repo').readOnly, true);
await savePortfolio(paths, portfolio);
const loadedPortfolio = await loadPortfolio(paths);
assert.equal(loadedPortfolio.repoCount, 2);
const summary = portfolioSummary(loadedPortfolio);
assert.equal(summary.readOnlyCount, 1);
assert.equal(summary.dirtyCount, 1);
assert.equal(await portfolioDue({ portfolio: { scannedAt: '' } }, policyNow, FIXED_NOW), true);
assert.equal(await portfolioDue({ portfolio: { scannedAt: new Date(FIXED_NOW.getTime() - 3600_000).toISOString() } }, policyNow, FIXED_NOW), false);
assert.equal(await portfolioDue({ portfolio: { scannedAt: new Date(FIXED_NOW.getTime() - 25 * 3600_000).toISOString() } }, policyNow, FIXED_NOW), true);

// -- tick refreshes the portfolio when due -----------------------------------
await basePolicy();
const scanTick = await residentTick({
  paths,
  sessionsRoot,
  now: FIXED_NOW,
  workspaceRoots: [workspaceRoot],
  apply: true,
  maxActions: 0,
  pidProbe: (pid) => pid === process.pid,
});
assert.equal(scanTick.applied, true);
const stateAfterScan = await loadResidentState(paths, { now: FIXED_NOW });
assert.ok(Date.parse(stateAfterScan.state.portfolio.scannedAt) > 0, 'the daily scan is recorded');
assert.equal((await loadPortfolio(paths)).repoCount, 2);

// -- the daily brief is written with the scan and carries the profile ---------
assert.ok(Date.parse(stateAfterScan.state.brief.writtenAt) > 0, 'the daily brief is recorded');
const briefText = await fs.readFile(paths.briefPath, 'utf8');
assert.match(briefText, /常驻代理简报/);
assert.match(briefText, /## 仓库组合/);
assert.equal(briefDue({ brief: { writtenAt: '' } }, FIXED_NOW), true);
assert.equal(briefDue({ brief: { writtenAt: new Date(FIXED_NOW.getTime() - 3600_000).toISOString() } }, FIXED_NOW), false);
const rendered = renderBrief({
  now: FIXED_NOW,
  status: { enabled: true, mode: 'goal-only', paused: false, budget: { rounds: 1, dailyRounds: 20 }, lastTick: { at: 'x', actions: 0 } },
  plan: { inventory: [{ eligible: true, reason: 'goal-active' }], actions: [] },
  portfolio: null,
  profileExcerpt: '画像摘要',
  logs: [],
});
assert.match(rendered, /可推进:goal-active/);
assert.match(rendered, /画像摘要/);

// -- assisted operator checks (opt-in per repository) ------------------------
assert.equal(
  resolveRepoPolicy({ repos: { default: 'goal-only', readOnly: ['both-lists'], assisted: ['both-lists'] } }, 'both-lists'),
  'assisted',
  'an explicit assisted entry overrides the blanket read-only default',
);
assert.equal(
  resolveRepoPolicy({ repos: { default: 'goal-only', readOnly: ['both-lists'], assisted: [] } }, 'both-lists'),
  'read-only',
);
async function writePlainSession(filePath, { cwd, sessionId, lastUserAt }) {
  const header = { type: 'session', version: 3, id: sessionId, timestamp: new Date(0).toISOString(), cwd };
  const entry = {
    type: 'message', id: 'entry-1', parentId: null, timestamp: new Date(lastUserAt).toISOString(),
    message: { role: 'user', content: [{ type: 'text', text: '请把这件事做完' }] },
  };
  await fs.writeFile(filePath, `${[header, entry].map((value) => JSON.stringify(value)).join('\n')}\n`);
}

const assistedRepo = await fakeRepo('assisted-repo');
const assistedFile = path.join(projectDir, 'assisted.jsonl');
await basePolicy({
  repos: { default: 'goal-only', readOnly: ['restricted-repo'], assisted: ['assisted-repo'] },
  budget: { dailyRounds: 10, perSessionDailyRounds: 3 },
  checks: { maxPerDay: 2, cooldownMinutes: 240 }, // explicit compatibility policy, not a default
});
await writePlainSession(assistedFile, { cwd: assistedRepo, sessionId: 'assisted-session', lastUserAt: FIXED_NOW.getTime() - 30 * 60_000 });
await writePresence(assistedFile);
let assistedPlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
const assistedItem = assistedPlan.inventory.find((item) => item.sessionId === 'assisted-session');
assert.equal(assistedItem.reason, 'assisted-check', JSON.stringify(assistedItem));
assert.ok(assistedPlan.actions.some((action) => action.kind === 'check'), 'an idle live session in an assisted repository is checkable');

await writePlainSession(assistedFile, { cwd: assistedRepo, sessionId: 'assisted-session', lastUserAt: FIXED_NOW.getTime() - 60_000 });
assistedPlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(assistedPlan.inventory.find((item) => item.sessionId === 'assisted-session').reason, 'recent-user-activity');
await writePlainSession(assistedFile, { cwd: assistedRepo, sessionId: 'assisted-session', lastUserAt: FIXED_NOW.getTime() - 30 * 60_000 });

const checkDry = await residentTick({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid, apply: false, maxActions: 3 });
assert.equal(checkDry.executed.length, 0);
const checkIssued = await residentTick({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid, apply: true, maxActions: 3 });
const checkRecord = checkIssued.executed.find((record) => record.action === 'check');
assert.ok(checkRecord, JSON.stringify(checkIssued.executed));
const mailbox = JSON.parse(await fs.readFile(directiveFilePath(paths, assistedFile), 'utf8'));
assert.equal(mailbox.ticket, checkRecord.ticket);
assert.equal(mailbox.kind, 'operator-check');
const stateAfterCheck = await loadResidentState(paths, { now: FIXED_NOW });
const checkEntry = stateAfterCheck.state.sessions[sessionKey(assistedFile)];
assert.equal(checkEntry.lastCheckTicket, checkRecord.ticket);
assert.equal(checkEntry.checks, 1);

assistedPlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(assistedPlan.inventory.find((item) => item.sessionId === 'assisted-session').reason, 'check-cooldown');

await writeReceipt(paths, assistedFile, { ticket: checkRecord.ticket, status: 'consumed', reason: 'operator-check' });
await residentTick({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid, apply: true, maxActions: 3 });
const checkLogs = await fs.readFile(paths.logPath, 'utf8');
assert.match(checkLogs, /"action":"check-result"/);
const stateAfterReceipt = await loadResidentState(paths, { now: FIXED_NOW });
assert.equal(stateAfterReceipt.state.sessions[sessionKey(assistedFile)].lastCheckTicket, '');

// -- ownerless assisted sessions are eligible for the offline lane ------------
const assistedOfflineFile = path.join(projectDir, 'assisted-offline.jsonl');
await writePlainSession(assistedOfflineFile, { cwd: assistedRepo, sessionId: 'assisted-offline', lastUserAt: FIXED_NOW.getTime() - 30 * 60_000 });
await writePresence(assistedOfflineFile, { pid: 999_999 });
assistedPlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
const offlineItem = assistedPlan.inventory.find((item) => item.sessionId === 'assisted-offline');
assert.equal(offlineItem.reason, 'assisted-check', JSON.stringify(offlineItem));
assert.equal(offlineItem.presence, 'stale', 'a dead owner routes the check to the offline lane');
await fs.rm(presenceFilePath(paths, assistedOfflineFile), { force: true });
assistedPlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(assistedPlan.inventory.find((item) => item.sessionId === 'assisted-offline').reason, 'assisted-check', 'a recent session without a heartbeat record is still live work');
// An old conversation that never had a heartbeat is history, not a task.
await writePlainSession(assistedOfflineFile, { cwd: assistedRepo, sessionId: 'assisted-offline', lastUserAt: FIXED_NOW.getTime() - 10 * 86_400_000 });
assistedPlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(assistedPlan.inventory.find((item) => item.sessionId === 'assisted-offline').reason, 'stale-no-heartbeat');
await writePlainSession(assistedOfflineFile, { cwd: assistedRepo, sessionId: 'assisted-offline', lastUserAt: FIXED_NOW.getTime() - 30 * 60_000 });
await setResidentAllow({ paths, entry: 'assisted-offline' });
assistedPlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(assistedPlan.inventory.find((item) => item.sessionId === 'assisted-offline').reason, 'assisted-check');
await setResidentAllow({ paths, entry: 'assisted-offline', remove: true });

// -- scan exposes inventory without actions -----------------------------------
const scan = await residentScan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.ok(Array.isArray(scan.inventory) && scan.inventory.length >= 2);
assert.equal(scan.inventory.find((item) => item.repoKey === 'restricted-repo').repoKey, 'restricted-repo');

// -- home-directory conversations follow the same judge-then-continue lane ----
const homeSessionFile = path.join(projectDir, 'home-session.jsonl');
await writePlainSession(homeSessionFile, { cwd: home, sessionId: 'home-session', lastUserAt: FIXED_NOW.getTime() - 30 * 60_000 });
await writePresence(homeSessionFile);
let homePlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(homePlan.inventory.find((item) => item.sessionId === 'home-session').reason, 'no-goal', 'home sessions stay out unless the policy opts in');
await basePolicy({ checks: { homeSessions: true }, repos: { default: 'goal-only', readOnly: ['restricted-repo'] } });
homePlan = await residentPlan({ paths, sessionsRoot, now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
const homeItem = homePlan.inventory.find((item) => item.sessionId === 'home-session');
assert.equal(homeItem.reason, 'assisted-check', JSON.stringify(homeItem));
assert.equal(homeItem.inRepo, false, 'the session is known not to be inside a repository');
await basePolicy({ checks: { homeSessions: false }, repos: { default: 'goal-only', readOnly: ['restricted-repo'] } });

// -- an explicit check serves one session on request ----------------------------
await basePolicy({ checks: { homeSessions: true }, repos: { default: 'goal-only', readOnly: ['restricted-repo'] } });
const requestedFile = path.join(projectDir, 'requested.jsonl');
await writePlainSession(requestedFile, { cwd: home, sessionId: 'requested-session', lastUserAt: FIXED_NOW.getTime() - 60_000 });
await writePresence(requestedFile);
const requested = await runSessionCheck({ paths, sessionsRoot, homeDir: home, workspaceRoots: [fixtureWorkspace], session: 'requested', now: FIXED_NOW, pidProbe: (pid) => pid === process.pid });
assert.equal(requested.status, 'issued', JSON.stringify(requested));
assert.equal(requested.lane, 'live');
assert.equal(await fs.stat(directiveFilePath(paths, requestedFile)).then(() => true, () => false), true, 'the live lane writes a mailbox directive');
await fs.rm(directiveFilePath(paths, requestedFile), { force: true });

// -- a re-engaged completed goal is live work again ----------------------------
{
  const { evaluateSession } = await import('./devrules-lib/resident/policy.mjs');
  const { normalizeResidentPolicy, emptyResidentState } = await import('./devrules-lib/resident/contract.mjs');
  const policy = normalizeResidentPolicy({ checks: { homeSessions: true }, repos: { default: 'goal-only', readOnly: [] } });
  const state = emptyResidentState(FIXED_NOW);
  const base = {
    sessionFile: '/tmp/reengaged.jsonl', readable: true, sessionId: 'reengaged', cwd: home, repoKey: 'olares', inRepo: false,
    lastUserAt: new Date(FIXED_NOW.getTime() - 30 * 60_000).toISOString(),
    goalStatus: 'complete', goalUpdatedAt: Math.floor((FIXED_NOW.getTime() - 3 * 3600_000) / 1000),
  };
  const decided = evaluateSession({ session: base, presence: { state: 'live' }, policy, state, now: FIXED_NOW });
  assert.equal(decided.reason, 'assisted-check', 'the owner spoke after the goal completed');
  const untouched = evaluateSession({
    session: { ...base, lastUserAt: new Date(FIXED_NOW.getTime() - 5 * 3600_000).toISOString() },
    presence: { state: 'live' }, policy, state, now: FIXED_NOW,
  });
  assert.equal(untouched.reason, 'goal-complete', 'a finished conversation nobody re-opened stays untouched');
}

// -- tick rendering: check actions read as checks, never as NaN adoptions ------
const renderedCheck = renderTick({
  applied: true,
  executed: [{ action: 'check', status: 'consumed', lane: 'offline', repoKey: 'olares', sessionId: 'demo-1', reason: 'operator-check', ticket: 'dir-1' }],
});
assert.match(renderedCheck, /consumed check \(offline lane\)/);
assert.doesNotMatch(renderedCheck, /undefined|NaN/);
const renderedAdoption = renderTick({
  applied: true,
  executed: [{ status: 'completed', repoKey: 'demo-repo', sessionId: 'demo-2', goalStatusBefore: 'active', goalStatusAfter: 'waiting', attempts: 1, durationMs: 4200 }],
});
assert.match(renderedAdoption, /completed demo-repo demo-2: active -> waiting \(1 launch\(es\), 4s\)/);

// -- concurrent state updates merge instead of losing one ----------------------
{
  const { updateResidentState, loadResidentState } = await import('./devrules-lib/resident/store.mjs');
  await Promise.all(['alpha', 'beta', 'gamma'].map((repo) => updateResidentState(paths, (state) => {
    state.feedback = { ...(state.feedback || {}), [repo]: { key: repo, at: '' } };
  })));
  const record = (await loadResidentState(paths)).state;
  assert.deepEqual(Object.keys(record.feedback).sort(), ['alpha', 'beta', 'gamma'], 'no concurrent state update is lost');
}

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-selftest: pass');
