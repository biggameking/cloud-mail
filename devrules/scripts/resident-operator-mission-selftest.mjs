#!/usr/bin/env node
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { inspectGoalRunnerLease } from './devrules-lib/goal-runner-lease.mjs';
import { defaultResidentPolicy, residentPaths } from './devrules-lib/resident/contract.mjs';
import { buildMissionPrompt, classifyMissionText, missionAdmission, modelAllowed, runMissionAdvance } from './devrules-lib/resident/mission-runner.mjs';
import { chooseMissionModel, maybeAdvanceMissions } from './devrules-lib/resident/supervisor.mjs';
import { loadResidentState, saveResidentState } from './devrules-lib/resident/store.mjs';
import { loadEscalations, openEscalations } from './devrules-lib/resident/escalations.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-mission-selftest-')));
const paths = residentPaths({ homeDir: path.join(root, 'home'), dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
const repoPath = path.join(root, 'workspace', 'alpha');
await fs.mkdir(repoPath, { recursive: true });
await fs.mkdir(path.join(root, 'leases'), { recursive: true });
const leasePath = path.join(root, 'leases', 'mission.lease.json');

const mission = { repo: 'alpha', path: repoPath, evidence: ['dirty:2', 'prs:7', 'plans:docs/plan.md'] };
const defaults = defaultResidentPolicy();
const policy = {
  ...defaults,
  missions: { ...defaults.missions, enabled: true },
  repos: { ...defaults.repos, assisted: ['alpha'], readOnly: ['beta'] },
};

// -- the device model allowlist is enforced, not advisory -----------------------
assert.equal(modelAllowed('openai-codex/gpt-6-luna', ['openai-codex/*']), true);
assert.equal(modelAllowed('opencode-go/muse-spark-1.3-contributor', ['opencode-go/muse-spark-*']), true);
assert.equal(modelAllowed('opencode-go/glm-5.3-flash', ['openai-codex/*', 'opencode-go/deepseek-v4.1-flash']), false, 'a provider is limited to the models it may serve');
assert.equal(modelAllowed('zai-coding-cn/glm-5.3-flash', []), true, 'an empty allowlist means no restriction');
{
  const base = defaultResidentPolicy();
  const policy = {
    ...base,
    missions: { ...base.missions, enabled: true, provider: 'opencode-go', model: 'glm-5.3-flash', fallbackProvider: 'openai-codex', fallbackModel: 'gpt-6-luna', allowedModels: ['openai-codex/*'] },
    repos: { ...base.repos, assisted: ['guard-repo'], readOnly: [] },
  };
  const guardDir = path.join(root, 'workspace', 'guard-repo');
  await fs.mkdir(guardDir, { recursive: true });
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [{ repo: 'guard-repo', path: guardDir, evidence: ['dirty:1'] }] };
  const state = { missions: {}, usageLimit: { at: '', until: '' }, decisions: {} };
  let ran = 0;
  const fakeRun = async () => { ran += 1; return { spawned: true, status: 'completed', summary: 'ok' }; };
  const blocked = await maybeAdvanceMissions({ paths, policy, state, understanding, runMission: fakeRun, apply: true, now: new Date() });
  assert.equal(ran, 0, 'a disallowed model never runs');
  assert.equal(blocked.planned[0].reason, 'model-not-allowed');
  const escalations = openEscalations((await loadEscalations(paths, { now: new Date() })).record);
  assert.ok(escalations.some((entry) => entry.source === 'resident-model-policy'));
}

// -- the prompt carries a recorded owner decision as a constraint --------------
{
  const prompt = buildMissionPrompt({ mission, decisionNote: '采纳②：用 pi 作为认知调用通道' });
  assert.match(prompt, /已经做出的决定/);
  assert.match(prompt, /采纳②/);
}

// -- classification: quota exhaustion and named decisions are distinct ---------
assert.deepEqual(classifyMissionText('Codex error: The usage limit has been reached'), { usageLimited: true, authFailed: false, decisionNeeded: false, noProgress: false });
assert.deepEqual(classifyMissionText('No API key found for zai.'), { usageLimited: false, authFailed: true, decisionNeeded: false, noProgress: false });
assert.deepEqual(classifyMissionText('provider returned 401 unauthorized'), { usageLimited: false, authFailed: true, decisionNeeded: false, noProgress: false });
assert.deepEqual(classifyMissionText('下一步：请决定选 ① Router 密钥还是 ② pi 调用'), { usageLimited: false, authFailed: false, decisionNeeded: true, noProgress: false });
assert.deepEqual(classifyMissionText('做了什么：更新文档；证据：git diff --check 通过。'), { usageLimited: false, authFailed: false, decisionNeeded: false, noProgress: false });
assert.equal(classifyMissionText('判断：agent 侧无可推进项').noProgress, true, 'a report that advanced nothing is recognised');
assert.equal(classifyMissionText('这项工作已停在「决策等待点」').noProgress, true);
assert.equal(classifyMissionText('做了什么：完成一步。').noProgress, false);
assert.deepEqual(classifyMissionText('下一步：若要恢复开发，需由你决定是否解除冻结。'), { usageLimited: false, authFailed: false, decisionNeeded: true, noProgress: false });
assert.deepEqual(classifyMissionText('下一步：涉及代理 Secret 时由用户决定是否部署。'), { usageLimited: false, authFailed: false, decisionNeeded: true, noProgress: false });
assert.deepEqual(classifyMissionText('下一步：先在持有 IPA 的设备上核对提交；再取得一次性 TestFlight 上传确认。'), { usageLimited: false, authFailed: false, decisionNeeded: true, noProgress: false });
assert.deepEqual(classifyMissionText('下一步：在可用的 macOS/iOS 设备上完成运行时验收。'), { usageLimited: false, authFailed: false, decisionNeeded: true, noProgress: false });

// -- a quota-limited run burns no budget, backs off and escalates once ---------
{
  const quotaRepo = path.join(root, 'workspace', 'quota-repo');
  await fs.mkdir(quotaRepo, { recursive: true });
  const base = defaultResidentPolicy();
  const policy = { ...base, missions: { ...base.missions, enabled: true }, repos: { ...base.repos, assisted: ['quota-repo'], readOnly: [] } };
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [{ repo: 'quota-repo', path: quotaRepo, evidence: ['dirty:1'] }] };
  let state = { missions: {}, usageLimit: { at: '', until: '' } };
  await saveResidentState(paths, state);
  const fakeRun = async () => ({ spawned: true, status: 'failed', reason: 'exit-1', summary: 'Codex error: The usage limit has been reached', usageLimited: true, decisionNeeded: false });

  const first = await maybeAdvanceMissions({ paths, policy, state, understanding, runMission: fakeRun, apply: true, now: new Date() });
  assert.equal(first.results.length, 1);
  const quotaRecord = (await loadResidentState(paths, { now: new Date() })).state;
  assert.ok(!quotaRecord.missions['quota-repo'].runs, 'a quota-limited run does not consume the daily budget');
  assert.ok(!quotaRecord.missions['quota-repo'].lastRunAt, 'and does not start the cooldown');
  assert.equal(quotaRecord.missions['quota-repo'].lastStatus, 'usage-limited');
  assert.ok(Date.parse(quotaRecord.usageLimit.until) > Date.now(), 'a device-level backoff is recorded');
  const escalations = openEscalations((await loadEscalations(paths, { now: new Date() })).record);
  const quotaEscalations = escalations.filter((entry) => entry.source === 'resident-mission-quota');
  assert.equal(quotaEscalations.length, 1, JSON.stringify(escalations.map((entry) => entry.source)));

  const backoffState = (await loadResidentState(paths, { now: new Date() })).state;
  const second = await maybeAdvanceMissions({ paths, policy, state: backoffState, understanding, runMission: fakeRun, apply: false, now: new Date() });
  assert.equal(second.planned.find((item) => item.repo === 'quota-repo').reason, 'usage-limit-backoff');
}

// -- a quota-limited primary retries once on the fallback inside the tick -------
{
  const fallbackRepo = path.join(root, 'workspace', 'fallback-repo');
  await fs.mkdir(fallbackRepo, { recursive: true });
  const base = defaultResidentPolicy();
  const policy = {
    ...base,
    missions: { ...base.missions, enabled: true, provider: 'opencode-go', model: 'glm-5.3-flash', fallbackProvider: 'opencode-go', fallbackModel: 'gpt-6-luna' },
    repos: { ...base.repos, assisted: ['fallback-repo'], readOnly: [] },
  };
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [{ repo: 'fallback-repo', path: fallbackRepo, evidence: ['dirty:2'] }] };
  const state = { missions: {}, usageLimit: { at: '', until: '' }, decisions: { 'fallback-repo': { note: '按 pi 通道推进', at: '' } } };
  await saveResidentState(paths, state);
  const seen = [];
  const fakeRun = async ({ model, decisionNote }) => {
    seen.push({ model, decisionNote });
    if (model === 'glm-5.3-flash') return { spawned: true, status: 'failed', reason: 'exit-1', summary: 'Codex error: The usage limit has been reached', usageLimited: true, decisionNeeded: false };
    return { spawned: true, status: 'completed', reason: 'exit-0', summary: '做了什么：完成一步。', usageLimited: false, decisionNeeded: false };
  };
  const result = await maybeAdvanceMissions({ paths, policy, state, understanding, runMission: fakeRun, apply: true, now: new Date() });
  assert.equal(seen.length, 2, JSON.stringify(seen));
  assert.equal(seen[0].model, 'glm-5.3-flash');
  assert.equal(seen[1].model, 'gpt-6-luna');
  assert.equal(seen[1].decisionNote, '按 pi 通道推进', 'the recorded decision reaches the fallback run too');
  assert.equal(result.results[0].status, 'completed');
  assert.equal(result.results[0].fellBackTo, 'gpt-6-luna');
  const fallbackRecord = (await loadResidentState(paths, { now: new Date() })).state;
  assert.equal(fallbackRecord.usageLimit.until, '', 'a successful fallback does not leave a device backoff');
  assert.equal(fallbackRecord.missions['fallback-repo'].runs, 1, 'the fallback run consumes its budget normally');
}

// -- the priority list decides which mission runs first -------------------------
{
  const base = defaultResidentPolicy();
  const policy = { ...base, missions: { ...base.missions, enabled: true, priority: ['second-repo'] }, repos: { ...base.repos, assisted: ['first-repo', 'second-repo'], readOnly: [] } };
  const firstDir = path.join(root, 'workspace', 'first-repo');
  const secondDir = path.join(root, 'workspace', 'second-repo');
  await fs.mkdir(firstDir, { recursive: true });
  await fs.mkdir(secondDir, { recursive: true });
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [
    { repo: 'first-repo', path: firstDir, evidence: ['dirty:1'] },
    { repo: 'second-repo', path: secondDir, evidence: ['dirty:1'] },
  ] };
  const state = { missions: {}, usageLimit: { at: '', until: '' }, decisions: {} };
  const ran = [];
  const fakeRun = async ({ mission }) => { ran.push(mission.repo); return { spawned: true, status: 'completed', reason: 'exit-0', summary: 'ok', usageLimited: false, decisionNeeded: false }; };
  await maybeAdvanceMissions({ paths, policy, state, understanding, runMission: fakeRun, apply: true, now: new Date() });
  assert.deepEqual(ran, ['second-repo'], JSON.stringify(ran));
}

// -- an auth failure is treated like quota: no budget, backoff, escalation ------
{
  const authRepo = path.join(root, 'workspace', 'auth-repo');
  await fs.mkdir(authRepo, { recursive: true });
  const base = defaultResidentPolicy();
  const policy = { ...base, missions: { ...base.missions, enabled: true }, repos: { ...base.repos, assisted: ['auth-repo'], readOnly: [] } };
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [{ repo: 'auth-repo', path: authRepo, evidence: ['dirty:1'] }] };
  const state = { missions: {}, usageLimit: { at: '', until: '' }, decisions: {} };
  await saveResidentState(paths, state);
  const fakeRun = async () => ({ spawned: true, status: 'failed', reason: 'exit-1', summary: 'No API key found for zai.', usageLimited: false, authFailed: true, decisionNeeded: false });
  await maybeAdvanceMissions({ paths, policy, state, understanding, runMission: fakeRun, apply: true, now: new Date() });
  const escalations = openEscalations((await loadEscalations(paths, { now: new Date() })).record);
  assert.ok(escalations.some((entry) => entry.source === 'resident-mission-auth'), JSON.stringify(escalations.map((e) => e.source)));
  const record = (await loadResidentState(paths, { now: new Date() })).state;
  assert.equal(record.missions['auth-repo'].runs, 0, 'an auth failure does not consume the daily budget');
  assert.equal(record.missions['auth-repo'].lastStatus, 'auth-failed');
  assert.ok(Date.parse(record.usageLimit.until) > Date.now(), 'the backoff applies to credentials too');
}

// -- an idle device prefers the local model -------------------------------------
{
  const base = defaultResidentPolicy();
  const policy = { ...base, missions: { ...base.missions, provider: 'zai-coding-cn', model: 'glm-5.3-flash', localProvider: 'local-qwen', localModel: 'qwen3.8-27b', idleMaxLoad: 4, allowedModels: ['zai-coding-cn/*', 'local-qwen/*'] } };
  assert.equal(chooseMissionModel(policy, { loadavg: 1 }).tier, 'local', 'an idle device runs local');
  assert.equal(chooseMissionModel(policy, { loadavg: 12 }).tier, 'daily', 'a loaded device keeps the paid daily model');
  const denied = { ...policy, missions: { ...policy.missions, allowedModels: ['zai-coding-cn/*'] } };
  assert.equal(chooseMissionModel(denied, { loadavg: 0 }).tier, 'daily', 'a local model outside the allowlist is not used');
  const unset = { ...policy, missions: { ...policy.missions, localModel: '' } };
  assert.equal(chooseMissionModel(unset, { loadavg: 0 }).tier, 'daily');
}

// -- a settled question is not asked again --------------------------------------
{
  const settledRepo = path.join(root, 'workspace', 'settled-repo');
  await fs.mkdir(settledRepo, { recursive: true });
  const base = defaultResidentPolicy();
  const policy = { ...base, missions: { ...base.missions, enabled: true, cooldownMinutes: 1 }, repos: { ...base.repos, assisted: ['settled-repo'], readOnly: [] } };
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [{ repo: 'settled-repo', path: settledRepo, evidence: ['plans:docs/plan.md'] }] };
  const state = { missions: {}, usageLimit: { at: '', until: '' }, decisions: { 'settled-repo': { note: '已决定：按方案 A 走', at: '' } } };
  const fakeRun = async () => ({ spawned: true, status: 'completed', reason: 'exit-0', summary: '下一步：请决定是否继续。', usageLimited: false, decisionNeeded: true, noProgress: false });
  const before = openEscalations((await loadEscalations(paths, { now: new Date() })).record).length;
  await maybeAdvanceMissions({ paths, policy, state, understanding, runMission: fakeRun, apply: true, now: new Date() });
  const after = openEscalations((await loadEscalations(paths, { now: new Date() })).record);
  assert.equal(after.length, before, 'an already-answered repository does not refill the queue');
  assert.ok(!after.some((entry) => entry.source === 'resident-mission:settled-repo'));
}

// -- a report that advanced nothing holds its repository ------------------------
{
  const spinRepo = path.join(root, 'workspace', 'spin-repo');
  await fs.mkdir(spinRepo, { recursive: true });
  const base = defaultResidentPolicy();
  const policy = { ...base, missions: { ...base.missions, enabled: true, cooldownMinutes: 1 }, repos: { ...base.repos, assisted: ['spin-repo'], readOnly: [] } };
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [{ repo: 'spin-repo', path: spinRepo, evidence: ['plans:docs/plan.md'] }] };
  const state = { missions: {}, usageLimit: { at: '', until: '' }, decisions: {} };
  const fakeRun = async () => ({ spawned: true, status: 'completed', reason: 'exit-0', summary: '判断：agent 侧无可推进项，停在决策等待点。', usageLimited: false, decisionNeeded: false, noProgress: true });
  await maybeAdvanceMissions({ paths, policy, state, understanding, runMission: fakeRun, apply: true, now: new Date() });
  const spinRecord = (await loadResidentState(paths, { now: new Date() })).state;
  assert.equal(spinRecord.missions['spin-repo'].lastOutcome, 'no-progress', 'the outcome is recorded');
  assert.ok(Date.parse(spinRecord.missions['spin-repo'].holdUntil) > Date.now(), 'the repository is held');
  const next = await maybeAdvanceMissions({ paths, policy, state: spinRecord, understanding, runMission: fakeRun, apply: false, now: new Date(Date.now() + 120_000) });
  assert.equal(next.planned.find((item) => item.repo === 'spin-repo').reason, 'no-op-backoff', 'and is not advanced again while the hold lasts');
}

// -- a later tick step must not erase the run record ----------------------------
// Regression: the tick loaded one state snapshot and wrote it back wholesale at
// the end, so portfolio/brief/understanding writes wiped the runs/lastRunAt a
// mission had just recorded — the cooldown never stuck and the same repository
// was advanced again minutes later.
{
  const cooldownRepo = path.join(root, 'workspace', 'cooldown-repo');
  await fs.mkdir(cooldownRepo, { recursive: true });
  const base = defaultResidentPolicy();
  const policy = { ...base, missions: { ...base.missions, enabled: true, cooldownMinutes: 240 }, repos: { ...base.repos, assisted: ['cooldown-repo'], readOnly: [] } };
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [{ repo: 'cooldown-repo', path: cooldownRepo, evidence: ['dirty:1'] }] };
  const seeded = { missions: {}, usageLimit: { at: '', until: '' }, decisions: {} };
  await saveResidentState(paths, seeded);
  const snapshot = (await loadResidentState(paths, { now: new Date() })).state;
  const fakeRun = async () => ({ spawned: true, status: 'completed', reason: 'exit-0', summary: 'ok', usageLimited: false, decisionNeeded: false });
  await maybeAdvanceMissions({ paths, policy, state: snapshot, understanding, runMission: fakeRun, apply: true, now: new Date() });

  const { maybeScanPortfolio } = await import('./devrules-lib/resident/supervisor.mjs');
  const bare = path.join(root, 'workspace', 'empty-root');
  await fs.mkdir(bare, { recursive: true });
  await maybeScanPortfolio({ paths, policy, state: snapshot, workspaceRoots: [bare], apply: true, now: new Date() });

  const record = (await loadResidentState(paths, { now: new Date() })).state;
  assert.equal(record.missions['cooldown-repo'].runs, 1, 'a later tick step must not erase the run record');
  assert.ok(record.missions['cooldown-repo'].lastRunAt, 'the cooldown timestamp survives');
  const later = await maybeAdvanceMissions({ paths, policy, state: record, understanding, runMission: fakeRun, apply: false, now: new Date(Date.now() + 60_000) });
  assert.equal(later.planned.find((item) => item.repo === 'cooldown-repo').reason, 'cooldown', 'the cooldown actually applies');
}

// -- a run that names a decision files it in the ask-once queue -----------------
{
  const decisionRepo = path.join(root, 'workspace', 'decision-repo');
  await fs.mkdir(decisionRepo, { recursive: true });
  const base = defaultResidentPolicy();
  const policy = { ...base, missions: { ...base.missions, enabled: true }, repos: { ...base.repos, assisted: ['decision-repo'], readOnly: [] } };
  const understanding = { schemaVersion: 1, recordType: 'devrules-resident-understanding', generatedAt: new Date().toISOString(), missions: [{ repo: 'decision-repo', path: decisionRepo, evidence: ['plans:docs/plan.md'] }] };
  const state = { missions: {}, usageLimit: { at: '', until: '' } };
  const fakeRun = async () => ({ spawned: true, status: 'completed', reason: 'exit-0', summary: '做了什么：核对。\n下一步：请决定选 ① 还是 ②，凭据不能由我代选。', usageLimited: false, decisionNeeded: true });
  await maybeAdvanceMissions({ paths, policy, state, understanding, runMission: fakeRun, apply: true, now: new Date() });
  const escalations = openEscalations((await loadEscalations(paths, { now: new Date() })).record);
  assert.ok(escalations.some((entry) => entry.source === 'resident-mission:decision-repo'), JSON.stringify(escalations.map((e) => e.source)));
}

// -- prompt carries the mission context ----------------------------------------
{
  const prompt = buildMissionPrompt({ mission, profileExcerpt: 'prefers small reviewable steps' });
  assert.match(prompt, /alpha/);
  assert.match(prompt, /dirty:2/);
  assert.match(prompt, /prefers small reviewable steps/);
}

// -- admission gates ------------------------------------------------------------
{
  const eligible = missionAdmission({ mission, policy, state: { missions: {} }, now: new Date() });
  assert.equal(eligible.eligible, true, JSON.stringify(eligible));

  const disabled = missionAdmission({
    mission,
    policy: { ...policy, missions: { ...policy.missions, enabled: false } },
    state: { missions: {} },
  });
  assert.equal(disabled.reason, 'missions-disabled');

  const notAssisted = missionAdmission({ mission: { ...mission, repo: 'beta' }, policy, state: { missions: {} } });
  assert.equal(notAssisted.reason, 'repo-not-assisted');

  const live = missionAdmission({ mission, policy, state: { missions: {} }, liveRepos: new Set(['alpha']) });
  assert.equal(live.reason, 'live-session');

  const busy = missionAdmission({ mission, policy, state: { missions: {} }, busyRepos: new Set(['alpha']) });
  assert.equal(busy.reason, 'mission-running');

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const cooling = missionAdmission({
    mission,
    policy,
    state: { missions: { alpha: { day: today, runs: 1, lastRunAt: now.toISOString() } } },
    now,
  });
  assert.equal(cooling.eligible, true, 'default successful-run cooldown is removed');
  assert.equal(missionAdmission({ mission, policy: { ...policy, missions: { ...policy.missions, cooldownMinutes: 240 } }, state: { missions: { alpha: { lastRunAt: now.toISOString() } } }, now }).reason, 'cooldown');

  const exhausted = missionAdmission({
    mission,
    policy,
    state: { missions: { alpha: { day: today, runs: 1000, lastRunAt: new Date(now.getTime() - 3 * 86_400_000).toISOString() } } },
    now,
  });
  assert.equal(exhausted.eligible, true, 'default daily successful-run gate is removed');
  assert.equal(missionAdmission({ mission, policy: { ...policy, missions: { ...policy.missions, maxPerDay: 2 } }, state: { missions: { alpha: { day: today, runs: 2 } } }, now }).reason, 'daily-budget-exhausted');
}

function fakePi({ close = true, exitCode = 0, output = 'did the next step', stderr = '' } = {}) {
  const calls = [];
  const spawnProcess = (command, args, options) => {
    const child = new EventEmitter();
    const stdin = { written: '', write(value) { this.written += value; }, end() {}, destroy() { return Promise.resolve(); } };
    child.stdin = stdin;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    child.exitCode = null;
    child.signalCode = null;
    calls.push({ command, args, options, stdin });
    queueMicrotask(() => {
      child.stdout.emit('data', Buffer.from(`${output}\n`));
      if (stderr) child.stderr.emit('data', Buffer.from(`${stderr}\n`));
      if (close) setTimeout(() => { child.exitCode = exitCode; child.emit('close', exitCode, null); }, 5);
    });
    return child;
  };
  return { calls, spawnProcess };
}

// -- one bounded run carries the prompt and never approves ----------------------
{
  const fake = fakePi();
  const result = await runMissionAdvance({
    paths,
    mission,
    profileExcerpt: 'prefers small reviewable steps',
    piCommand: 'pi',
    provider: 'openai-codex',
    model: 'gpt-6-sol',
    thinking: 'medium',
    timeoutMs: 5000,
    spawnProcess: fake.spawnProcess,
    leaseOptions: { leasePath },
  });
  assert.equal(result.status, 'completed', JSON.stringify(result));
  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].options.cwd, repoPath, 'the run happens inside the mission repository');
  assert.deepEqual(fake.calls[0].args, ['--no-session', '--provider', 'openai-codex', '--model', 'gpt-6-sol', '--thinking', 'medium']);
  assert.equal(fake.calls[0].args.includes('--approve'), false, 'the runner never passes --approve');
  assert.match(fake.calls[0].stdin.written, /dirty:2/);
  assert.match(fake.calls[0].stdin.written, /prefers small reviewable steps/);
  assert.match(result.summary, /did the next step/);
  const lease = await inspectGoalRunnerLease({ sessionFile: repoPath, leasePath });
  assert.equal(lease.active, false, 'the mission lease is released');
}

// -- host diagnostics never leak into the summary -------------------------------
{
  const fake = fakePi({ output: 'step done', stderr: '(node:1) [UNDICI-EHPA] Warning: EnvHttpProxyAgent is experimental\n(Use `node --trace-warnings ...` to show where the warning was created)' });
  const result = await runMissionAdvance({ paths, mission, timeoutMs: 5000, spawnProcess: fake.spawnProcess, leaseOptions: { leasePath } });
  assert.match(result.summary, /step done/);
  assert.doesNotMatch(result.summary, /UNDICI|trace-warnings/);
}

// -- a failing run reports its status -------------------------------------------
{
  const fake = fakePi({ exitCode: 3, output: 'blocked on a decision' });
  const result = await runMissionAdvance({ paths, mission, timeoutMs: 5000, spawnProcess: fake.spawnProcess, leaseOptions: { leasePath } });
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'exit-3');
  assert.match(result.summary, /blocked on a decision/);
}

// -- a silent run is bounded and releases the lease -----------------------------
{
  const fake = fakePi({ close: false });
  const started = Date.now();
  const result = await runMissionAdvance({ paths, mission, timeoutMs: 1000, spawnProcess: fake.spawnProcess, leaseOptions: { leasePath } });
  assert.equal(result.status, 'aborted');
  assert.equal(result.reason, 'timeout');
  assert.ok(Date.now() - started < 12_000, 'the run is bounded');
  const lease = await inspectGoalRunnerLease({ sessionFile: repoPath, leasePath });
  assert.equal(lease.active, false, 'an aborted run releases its lease');
}

// -- the lease fences a concurrent mission run ----------------------------------
{
  const { acquireGoalRunnerLease, releaseGoalRunnerLease } = await import('./devrules-lib/goal-runner-lease.mjs');
  const held = await acquireGoalRunnerLease({ sessionFile: repoPath, leasePath, goalId: 'resident-operator-mission' });
  const fake = fakePi();
  const result = await runMissionAdvance({ paths, mission, timeoutMs: 2000, spawnProcess: fake.spawnProcess, leaseOptions: { leasePath, retries: 0 } });
  assert.equal(result.status, 'failed', 'a held mission lease blocks the run');
  assert.equal(fake.calls.length, 0);
  await releaseGoalRunnerLease(held);
}

// -- a spawn failure is reported without counting as a run ----------------------
{
  const result = await runMissionAdvance({
    paths,
    mission,
    timeoutMs: 2000,
    spawnProcess: () => { throw new Error('spawn pi ENOENT'); },
  });
  assert.equal(result.status, 'failed');
  assert.equal(result.spawned, false, 'a run that never started is not counted');
  assert.match(result.reason, /ENOENT/);
}

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-mission-selftest: pass');
