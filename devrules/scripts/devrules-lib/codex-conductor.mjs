import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { goalPathKind } from './goal/product-delta.mjs';

// A planner (Claude Opus) owns direction, slicing and acceptance; Codex runs
// one bounded work package per `codex exec` and then exits. No Goal mode, so an
// executor cannot keep itself alive with receipts or re-checks. The planner
// accepts a package only after running its acceptance commands itself.

export const CONDUCTOR_TIERS = Object.freeze({
  routine: Object.freeze({ model: 'gpt-6.1-sol', effort: 'medium' }),
  hard: Object.freeze({ model: 'gpt-6-luna', effort: 'max' }),
});

const CODEX_CANDIDATES = [
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
  '/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex',
];
const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RUN_ID = /^[0-9]{8}T[0-9]{6}-[a-z0-9-]{1,40}-[0-9a-f]{6}$/;

export const EXECUTOR_RESULT_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['status', 'summary', 'changed_files', 'acceptance', 'blocked_by', 'follow_ups'],
  properties: {
    status: { type: 'string', enum: ['done', 'partial', 'blocked'] },
    summary: { type: 'string' },
    changed_files: { type: 'array', items: { type: 'string' } },
    acceptance: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['command', 'exit_code', 'note'],
        properties: {
          command: { type: 'string' },
          exit_code: { type: 'integer' },
          note: { type: 'string' },
        },
      },
    },
    blocked_by: { type: 'array', items: { type: 'string' } },
    follow_ups: { type: 'array', items: { type: 'string' } },
  },
});

export const EXECUTOR_PREAMBLE = `You are the executor for one bounded work package. A planner owns product direction, the plan and acceptance; you implement this package and stop.

- Do exactly the package below. Do not start other work, and do not create, continue or update any Goal.
- Do not commit, push, merge, rebase or create branches. Leave every change in the working tree; the planner reviews, accepts and commits.
- Do not write receipts, evidence notes, ledgers, status or progress documents. Do not run devrules governance commands (session snapshot, workflow, audit, publish-readiness, idle, routing, skills) unless the package asks for them; the planner handles governance for this package. The project's normal build, run and test commands are expected.
- Re-checking an outside state (login, device, account, signing, store) is not progress. If something outside the package blocks you, stop and list it in blocked_by instead of working around it.
- Run every acceptance command in the package and report its real exit code. Do not claim a result you did not observe.
- Your final reply must match the provided JSON schema.`;

export function resolveCodexBinary(env = process.env) {
  if (env.DEVRULES_CODEX_BIN) return env.DEVRULES_CODEX_BIN;
  for (const dir of String(env.PATH || '').split(path.delimiter)) {
    if (dir && existsSync(path.join(dir, 'codex'))) return path.join(dir, 'codex');
  }
  return CODEX_CANDIDATES.find((candidate) => existsSync(candidate)) || '';
}

export function conductorHome(env = process.env) {
  return env.DEVRULES_CONDUCTOR_HOME || path.join(os.homedir(), '.local', 'share', 'devrules', 'codex-conductor');
}

export function selectTier({ tier = 'routine', model, effort } = {}) {
  const base = CONDUCTOR_TIERS[tier];
  if (!base) throw new Error(`unknown tier: ${tier} (use routine or hard)`);
  return { tier, model: model || base.model, effort: effort || base.effort };
}

export function buildExecutorPrompt(packageText) {
  const body = String(packageText || '').trim();
  if (!body) throw new Error('the work package is empty');
  return `${EXECUTOR_PREAMBLE}\n\n# Work package\n\n${body}\n`;
}

export function buildExecArgs({ cwd, model, effort, schemaPath, lastMessagePath, prompt }) {
  return [
    'exec', '--json',
    '-m', model,
    '-c', `model_reasoning_effort="${effort}"`,
    '-c', 'approval_policy="never"',
    '-s', 'danger-full-access',
    '-C', cwd,
    '--output-schema', schemaPath,
    '-o', lastMessagePath,
    prompt,
  ];
}

export function buildResumeArgs({ threadId, lastMessagePath, schemaPath, message }) {
  if (!THREAD_ID.test(threadId)) throw new Error(`invalid thread id: ${threadId}`);
  return [
    'exec', 'resume', '--json',
    '-c', 'approval_policy="never"',
    '-c', 'sandbox_mode="danger-full-access"',
    '--output-schema', schemaPath,
    '-o', lastMessagePath,
    threadId, message,
  ];
}

function runProcess(command, args, { cwd, timeoutMs, stdoutPath, stderrPath, env = process.env }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    // Stream to disk so a planner can watch a long run while it is in progress.
    const outFile = stdoutPath ? createWriteStream(stdoutPath) : null;
    const errFile = stderrPath ? createWriteStream(stderrPath) : null;
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => { out.push(chunk); outFile?.write(chunk); });
    child.stderr.on('data', (chunk) => { err.push(chunk); errFile?.write(chunk); });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); }, timeoutMs);
    const close = () => Promise.all([outFile, errFile].filter(Boolean).map((file) => new Promise((done) => file.end(done))));
    child.on('close', async (code, signal) => {
      clearTimeout(timer);
      await close();
      resolve({ code, signal, timedOut, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
    child.on('error', async (error) => {
      clearTimeout(timer);
      await close();
      resolve({ code: -1, signal: null, timedOut: false, stdout: '', stderr: String(error.message) });
    });
  });
}

function git(cwd, args) {
  return new Promise((resolve) => {
    execFile('git', ['-C', cwd, ...args], { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

// Summarize what `codex exec --json` reported: thread, commands, usage.
export function parseExecEvents(text) {
  const summary = { threadId: '', commands: [], usage: null, messages: [] };
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === 'thread.started' && event.thread_id) summary.threadId = event.thread_id;
    if (event.type === 'turn.completed' && event.usage) summary.usage = event.usage;
    const item = event.item;
    if (event.type === 'item.completed' && item?.type === 'command_execution') {
      summary.commands.push({ command: String(item.command || '').slice(0, 400), exitCode: item.exit_code });
    }
    if (event.type === 'item.completed' && item?.type === 'agent_message') summary.messages.push(String(item.text || '').slice(0, 2000));
  }
  return summary;
}

async function dirtyPaths(cwd) {
  const paths = [];
  const status = await git(cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  const records = status.stdout.split('\0');
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (record.length < 4) continue;
    paths.push(record.slice(3));
    if (record[0] === 'R' || record[0] === 'C') index += 1;
  }
  return paths;
}

// What actually changed in the lane, independent of what the executor claims.
// Paths already dirty when the run started are marked preexisting; a further
// edit to such a file cannot be told apart and stays marked preexisting.
export async function observeLaneChanges(cwd, baseSha, preexisting = []) {
  const changed = new Set(await dirtyPaths(cwd));
  const head = (await git(cwd, ['rev-parse', 'HEAD'])).stdout.trim();
  const committed = head && baseSha && head !== baseSha;
  if (committed) {
    const diff = await git(cwd, ['diff', '--name-only', '-z', `${baseSha}..${head}`]);
    for (const file of diff.stdout.split('\0')) if (file) changed.add(file);
  }
  const before = new Set(preexisting);
  const files = [...changed].sort().map((file) => ({ file, kind: goalPathKind(file), ...(before.has(file) ? { preexisting: true } : {}) }));
  return {
    head,
    executorCommitted: Boolean(committed),
    files,
    productChanged: files.some((entry) => entry.kind === 'product' && !entry.preexisting),
  };
}

function slug(text) {
  return String(text || 'package').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'package';
}

export function newRunId(label, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '');
  return `${stamp}-${slug(label)}-${crypto.randomBytes(3).toString('hex')}`;
}

async function writeJson(file, value) {
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

export async function prepareLane({ repo, isolate, runId, home }) {
  const top = (await git(repo, ['rev-parse', '--show-toplevel'])).stdout.trim();
  if (!top) throw new Error(`not a Git work tree: ${repo}`);
  const base = (await git(top, ['rev-parse', 'HEAD'])).stdout.trim();
  if (!isolate) return { mode: 'primary', cwd: top, repo: top, base, branch: '', dirtyAtStart: await dirtyPaths(top) };
  const branch = `codex/${runId}`;
  const lanePath = path.join(home, 'lanes', path.basename(top), runId);
  await fs.mkdir(path.dirname(lanePath), { recursive: true });
  const added = await git(top, ['worktree', 'add', '-b', branch, lanePath, base]);
  if (added.code !== 0) throw new Error(`git worktree add failed: ${added.stderr.trim()}`);
  return { mode: 'isolated', cwd: lanePath, repo: top, base, branch, dirtyAtStart: [] };
}

// Run one package. Returns the run record; it never commits or merges.
export async function dispatchPackage({
  repo, packageText, label = 'package', tier, model, effort, isolate = false,
  timeoutMs = 60 * 60 * 1000, env = process.env, now = new Date(),
}) {
  const codex = resolveCodexBinary(env);
  if (!codex) throw new Error('codex CLI not found; set DEVRULES_CODEX_BIN');
  const home = conductorHome(env);
  const runId = newRunId(label, now);
  const runDir = path.join(home, 'runs', runId);
  await fs.mkdir(runDir, { recursive: true });
  const choice = selectTier({ tier, model, effort });
  const lane = await prepareLane({ repo: path.resolve(repo), isolate, runId, home });
  const prompt = buildExecutorPrompt(packageText);
  const schemaPath = path.join(runDir, 'result-schema.json');
  const lastMessagePath = path.join(runDir, 'result.json');
  await fs.writeFile(path.join(runDir, 'package.md'), String(packageText));
  await writeJson(schemaPath, EXECUTOR_RESULT_SCHEMA);
  const args = buildExecArgs({ cwd: lane.cwd, model: choice.model, effort: choice.effort, schemaPath, lastMessagePath, prompt });
  const record = {
    schemaVersion: 1, runId, label, repo: lane.repo, lane, ...choice,
    codex, startedAt: now.toISOString(), status: 'running',
  };
  await writeJson(path.join(runDir, 'run.json'), record);
  const started = Date.now();
  const exec = await runProcess(codex, args, {
    cwd: lane.cwd, timeoutMs, env,
    stdoutPath: path.join(runDir, 'events.jsonl'), stderrPath: path.join(runDir, 'stderr.txt'),
  });
  return finishRecord({ record, runDir, exec, started, lastMessagePath });
}

async function finishRecord({ record, runDir, exec, started, lastMessagePath, attempt = 'dispatch' }) {
  const events = parseExecEvents(exec.stdout);
  let result = null;
  try { result = JSON.parse(await fs.readFile(lastMessagePath, 'utf8')); } catch { result = null; }
  const changes = await observeLaneChanges(record.lane.cwd, record.lane.base, record.lane.dirtyAtStart);
  const next = {
    ...record,
    threadId: record.threadId || events.threadId,
    status: exec.timedOut ? 'timed-out' : exec.code === 0 && result ? 'finished' : 'failed',
    exitCode: exec.code,
    durationSeconds: Math.round((Date.now() - started) / 1000),
    usage: events.usage,
    commandCount: events.commands.length,
    failedCommands: events.commands.filter((entry) => typeof entry.exitCode === 'number' && entry.exitCode !== 0).slice(-10),
    result,
    observed: changes,
    claimMismatch: result
      ? result.changed_files.filter((file) => !changes.files.some((entry) => entry.file === file))
      : [],
    attempts: [...(record.attempts || []), { attempt, at: new Date().toISOString(), exitCode: exec.code }],
    acceptedBy: record.acceptedBy || null,
  };
  await writeJson(path.join(runDir, 'run.json'), next);
  return next;
}

export async function loadRun(runId, env = process.env) {
  if (!RUN_ID.test(runId)) throw new Error(`invalid run id: ${runId}`);
  const runDir = path.join(conductorHome(env), 'runs', runId);
  return { runDir, record: await readJson(path.join(runDir, 'run.json')) };
}

// Rework inside the same Codex session and lane after a failed acceptance.
export async function followUpRun({ runId, message, timeoutMs = 60 * 60 * 1000, env = process.env }) {
  const { runDir, record } = await loadRun(runId, env);
  if (!record.threadId) throw new Error('this run has no Codex thread id to resume');
  const codex = resolveCodexBinary(env);
  const schemaPath = path.join(runDir, 'result-schema.json');
  const lastMessagePath = path.join(runDir, 'result.json');
  const text = `${EXECUTOR_PREAMBLE}\n\n# Planner follow-up\n\n${String(message).trim()}\n`;
  const args = buildResumeArgs({ threadId: record.threadId, lastMessagePath, schemaPath, message: text });
  const started = Date.now();
  const exec = await runProcess(codex, args, {
    cwd: record.lane.cwd, timeoutMs, env,
    stdoutPath: path.join(runDir, `events-followup-${record.attempts?.length || 1}.jsonl`),
    stderrPath: path.join(runDir, `stderr-followup-${record.attempts?.length || 1}.txt`),
  });
  return finishRecord({ record, runDir, exec, started, lastMessagePath, attempt: 'followup' });
}

// Live view of a run: what the executor has done so far and what changed.
export async function runProgress({ runId, env = process.env }) {
  const { runDir, record } = await loadRun(runId, env);
  const events = parseExecEvents(await fs.readFile(path.join(runDir, 'events.jsonl'), 'utf8').catch(() => ''));
  const changes = await observeLaneChanges(record.lane.cwd, record.lane.base, record.lane.dirtyAtStart);
  return {
    runId, status: record.status, threadId: record.threadId || events.threadId,
    startedAt: record.startedAt,
    commandCount: events.commands.length,
    recentCommands: events.commands.slice(-5),
    failedCommands: events.commands.filter((entry) => typeof entry.exitCode === 'number' && entry.exitCode !== 0).length,
    latestMessage: events.messages.at(-1) || '',
    changedFiles: changes.files,
    productChanged: changes.productChanged,
  };
}

export async function markAccepted({ runId, by = 'planner', note = '', env = process.env }) {
  const { runDir, record } = await loadRun(runId, env);
  const next = { ...record, acceptedBy: { by, note, at: new Date().toISOString() } };
  await writeJson(path.join(runDir, 'run.json'), next);
  return next;
}

export async function listRuns({ repo, limit = 20, env = process.env } = {}) {
  const dir = path.join(conductorHome(env), 'runs');
  const names = (await fs.readdir(dir).catch(() => [])).filter((name) => RUN_ID.test(name)).sort().reverse();
  // Run records store Git's real top-level path; /var vs /private/var must match.
  const repoPath = repo ? await fs.realpath(path.resolve(repo)).catch(() => path.resolve(repo)) : '';
  const out = [];
  for (const name of names) {
    const record = await readJson(path.join(dir, name, 'run.json')).catch(() => null);
    if (!record || (repoPath && record.repo !== repoPath)) continue;
    out.push({
      runId: record.runId, label: record.label, repo: record.repo, model: record.model, effort: record.effort,
      status: record.status, result: record.result?.status || null, productChanged: record.observed?.productChanged ?? null,
      accepted: Boolean(record.acceptedBy),
    });
    if (out.length >= limit) break;
  }
  return out;
}

// Queue a planner message into an existing Codex session (Desktop or CLI).
export async function sendToThread({ threadId, message, env = process.env }) {
  if (!THREAD_ID.test(threadId)) throw new Error(`invalid thread id: ${threadId}`);
  const codex = resolveCodexBinary(env);
  if (!codex) throw new Error('codex CLI not found; set DEVRULES_CODEX_BIN');
  const result = await runProcess(codex, ['queue', '--thread', threadId, '--message', String(message)], { timeoutMs: 60_000, env });
  return { threadId, queued: result.code === 0, exitCode: result.code, detail: (result.stderr || result.stdout).trim().slice(-500) };
}

async function findRollout(threadId, codexHome) {
  for (const root of ['sessions', 'archived_sessions']) {
    const stack = [path.join(codexHome, root)];
    while (stack.length) {
      const dir = stack.pop();
      for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.name.endsWith(`${threadId}.jsonl`)) return full;
      }
    }
  }
  return '';
}

async function readTail(file, bytes) {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    await handle.read(buffer, 0, buffer.length, start);
    return { text: buffer.toString('utf8'), size };
  } finally { await handle.close(); }
}

// Read-only view of an existing thread: native Goal row and latest turn.
export async function threadStatus({ threadId, env = process.env }) {
  if (!THREAD_ID.test(threadId)) throw new Error(`invalid thread id: ${threadId}`);
  const codexHome = env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const goal = await new Promise((resolve) => {
    execFile('sqlite3', ['-readonly', '-json', path.join(codexHome, 'goals_1.sqlite'),
      `select status, tokens_used as tokensUsed, time_used_seconds as timeUsedSeconds, updated_at_ms as updatedAtMs, objective from thread_goals where thread_id='${threadId}'`],
    { encoding: 'utf8' }, (error, stdout) => {
      if (error) return resolve(null);
      try { resolve(JSON.parse(stdout || '[]')[0] || null); } catch { resolve(null); }
    });
  });
  const rollout = await findRollout(threadId, codexHome);
  let latest = null;
  let turn = null;
  if (rollout) {
    // One Goal turn can fill tens of megabytes, so read the last assistant
    // message and turn boundary from the tail, mid-turn included.
    const { text, size } = await readTail(rollout, 8 * 1024 * 1024);
    for (const line of text.split('\n')) {
      if (!line.includes('"task_') && !line.includes('"role":"assistant"') && !line.includes('"turn_aborted"')) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      const payload = row.payload || {};
      if (payload.type === 'task_started') turn = { startedAt: row.timestamp, finished: false };
      if (['task_complete', 'turn_aborted'].includes(payload.type) && turn) turn = { ...turn, finished: true, endedAt: row.timestamp, ended: payload.type };
      if (payload.type === 'task_complete' && payload.last_agent_message) latest = { at: row.timestamp, message: String(payload.last_agent_message).slice(0, 1500) };
      if (payload.type === 'message' && payload.role === 'assistant') {
        const message = (payload.content || []).map((part) => part.text || '').join('').trim();
        if (message) latest = { at: row.timestamp, message: message.slice(0, 1500) };
      }
    }
    turn = turn ? { ...turn, rolloutBytes: size } : { rolloutBytes: size, startedAt: null, finished: null };
  }
  return {
    threadId,
    goal: goal ? { ...goal, objective: String(goal.objective || '').slice(0, 300), updatedAt: new Date(goal.updatedAtMs).toISOString() } : null,
    rollout: rollout || null,
    currentTurn: turn,
    latest,
  };
}
