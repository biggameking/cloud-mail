#!/usr/bin/env node
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  codexResumeArgv,
  codexStatus,
  discoverCodexSessions,
  readCodexSession,
  resumeCodexOperatorCheck,
} from './devrules-lib/resident/codex-host.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-codex-selftest-')));
const home = path.join(root, 'home');
const sessionsRoot = path.join(home, '.codex', 'sessions', '2026', '09', '29');
await fs.mkdir(sessionsRoot, { recursive: true });
const sessionFile = path.join(sessionsRoot, 'rollout-2026-09-29T01-00-00-codex-session-1.jsonl');
const rows = [
  { timestamp: '2026-09-29T01:00:00.000Z', type: 'session_meta', payload: { id: 'codex-session-1', cwd: '/tmp/project', timestamp: '2026-09-29T01:00:00.000Z' } },
  { timestamp: '2026-09-29T01:01:00.000Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '把这个任务做完' }] } },
  { timestamp: '2026-09-29T01:02:00.000Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '第一步完成' }] } },
];
await fs.writeFile(sessionFile, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);

// -- discovery ---------------------------------------------------------------
const sessions = await discoverCodexSessions({ homeDir: home });
assert.equal(sessions.length, 1);
assert.equal(sessions[0].sessionId, 'codex-session-1');
assert.equal(sessions[0].cwd, '/tmp/project');
assert.equal(sessions[0].lastUserAt, '2026-09-29T01:01:00.000Z');
assert.equal(sessions[0].lastAssistantAt, '2026-09-29T01:02:00.000Z');
const single = await readCodexSession(sessionFile);
assert.equal(single.messageCount, 2);

// -- availability: missing CLI, missing login, ready ---------------------------
let status = await codexStatus({ homeDir: home, probe: () => '' });
assert.equal(status.ready, false);
assert.equal(status.reason, 'codex-cli-not-installed');
status = await codexStatus({ homeDir: home, probe: () => '/usr/bin/codex' });
assert.equal(status.available, true);
assert.equal(status.loggedIn, false);
assert.equal(status.reason, 'codex-not-logged-in');
await fs.writeFile(path.join(home, '.codex', 'auth.json'), '{}\n');
status = await codexStatus({ homeDir: home, probe: () => '/usr/bin/codex' });
assert.equal(status.ready, true);
assert.equal(status.reason, '');
assert.equal(status.sessions, 1);

// -- the resume command never carries the prompt or an approval flag ------------
const [command, args] = codexResumeArgv({ binary: '/usr/bin/codex', sessionId: 'codex-session-1' });
assert.equal(command, '/usr/bin/codex');
assert.deepEqual(args, ['exec', 'resume', 'codex-session-1', '-']);
assert.equal(args.includes('--approve'), false);
assert.equal(args.some((value) => value.includes('把这个任务做完')), false, 'the prompt travels on stdin only');

// -- bounded resume: success, failure, timeout ---------------------------------
function fakeCodex({ mode = 'ok', close = true } = {}) {
  const calls = [];
  const spawnProcess = (cmd, argv, options) => {
    calls.push({ cmd, argv, options, stdin: '' });
    const child = new EventEmitter();
    child.stdin = { end: (input) => { calls.at(-1).stdin += String(input ?? ''); } };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    queueMicrotask(() => {
      if (!close) return;
      child.stdout.emit('data', Buffer.from(mode === 'ok' ? 'operator check done\n' : ''));
      child.stderr.emit('data', Buffer.from(mode === 'fail' ? 'auth missing\n' : ''));
      setTimeout(() => child.emit('close', mode === 'ok' ? 0 : 2), 5);
    });
    return child;
  };
  return { calls, spawnProcess };
}

{
  const fake = fakeCodex({ mode: 'ok' });
  const result = await resumeCodexOperatorCheck({
    binary: '/usr/bin/codex',
    sessionId: 'codex-session-1',
    cwd: root,
    prompt: 'PROMPT-BODY',
    timeoutMs: 5000,
    spawnProcess: fake.spawnProcess,
  });
  assert.equal(result.status, 'ok');
  assert.equal(fake.calls[0].stdin, 'PROMPT-BODY');
  assert.equal(fake.calls[0].argv.includes('PROMPT-BODY'), false);
}
{
  const fake = fakeCodex({ mode: 'fail' });
  const result = await resumeCodexOperatorCheck({
    binary: '/usr/bin/codex',
    sessionId: 'codex-session-1',
    cwd: root,
    prompt: 'x',
    timeoutMs: 5000,
    spawnProcess: fake.spawnProcess,
  });
  assert.equal(result.status, 'failed');
  assert.match(result.reason, /exit-2/);
}
{
  const fake = fakeCodex({ mode: 'ok', close: false });
  const started = Date.now();
  const result = await resumeCodexOperatorCheck({
    binary: '/usr/bin/codex',
    sessionId: 'codex-session-1',
    cwd: root,
    prompt: 'x',
    timeoutMs: 1000,
    spawnProcess: fake.spawnProcess,
  });
  assert.equal(result.status, 'aborted');
  assert.ok(Date.now() - started < 4000, 'the resume is bounded');
}

// -- an unrelated file without session_meta is ignored --------------------------
const junk = path.join(sessionsRoot, 'notes.jsonl');
await fs.writeFile(junk, '{"type":"response_item","payload":{"role":"user"}}\n');
assert.equal((await discoverCodexSessions({ homeDir: home })).length, 1);

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-codex-selftest: pass');
