#!/usr/bin/env node
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { residentPaths, sessionKey } from './devrules-lib/resident/contract.mjs';
import { runOperatorCheck } from './devrules-lib/resident/check-runner.mjs';
import { directiveFilePath, receiptFilePath } from './devrules-lib/resident/directive.mjs';
import { inspectGoalRunnerLease } from './devrules-lib/goal-runner-lease.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-check-runner-selftest-')));
const paths = residentPaths({ homeDir: path.join(root, 'home'), dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
const sessionFile = path.join(root, 'sessions', 'check.jsonl');
await fs.mkdir(path.dirname(sessionFile), { recursive: true });
await fs.writeFile(sessionFile, `${JSON.stringify({ type: 'session', version: 3, id: 'check-session', timestamp: new Date(0).toISOString(), cwd: root })}\n`);

function fakePi({ mode = 'consume', close = true, immediateClose = false } = {}) {
  const calls = [];
  const spawnProcess = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.stdin = { end: () => {} };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.exitCode = null;
    child.signalCode = null;
    queueMicrotask(async () => {
      if (mode === 'consume' || mode === 'decline' || mode === 'wrong-ticket') {
        const directive = JSON.parse(await fs.readFile(directiveFilePath(paths, sessionFile), 'utf8'));
        await fs.writeFile(receiptFilePath(paths, sessionFile), `${JSON.stringify({
          ticket: mode === 'wrong-ticket' ? `${directive.ticket}-other` : directive.ticket,
          status: mode === 'decline' ? 'declined' : 'consumed',
          reason: mode === 'consume' ? 'operator-check' : 'session-busy',
        })}\n`);
        try {
          await fs.unlink(directiveFilePath(paths, sessionFile));
        } catch {
          // already consumed
        }
      }
      child.stdout.emit('data', Buffer.from(`${JSON.stringify({ type: 'agent_settled' })}\n`));
      if (close) {
        const exit = () => {
          child.exitCode = 0;
          child.emit('close', 0, null);
        };
        if (immediateClose) exit();
        else setTimeout(exit, 5);
      }
    });
    return child;
  };
  return { calls, spawnProcess };
}

// -- consumed: directive written, RPC launched, lease released ----------------
{
  const fake = fakePi({ mode: 'consume' });
  const result = await runOperatorCheck({
    paths,
    sessionFile,
    sessionId: 'check-session',
    cwd: root,
    piCommand: 'pi',
    timeoutMs: 5000,
    spawnProcess: fake.spawnProcess,
  });
  assert.equal(result.status, 'consumed', JSON.stringify(result));
  assert.equal(result.receipt?.status, 'consumed');
  assert.equal(fake.calls.length, 1);
  assert.deepEqual(fake.calls[0].args, ['--mode', 'rpc', '--session', sessionFile]);
  assert.equal(fake.calls[0].args.includes('--approve'), false, 'the runner never passes --approve');
  const lease = await inspectGoalRunnerLease({ sessionFile });
  assert.equal(lease.active, false, 'the check lease is released');
}

// -- close before the asynchronous receipt read must not lose its outcome ------
for (const [mode, expected] of [['consume', 'consumed'], ['decline', 'declined'], ['wrong-ticket', 'exited']]) {
  const fake = fakePi({ mode, immediateClose: true });
  const result = await runOperatorCheck({
    paths, sessionFile, sessionId: 'check-session', cwd: root,
    timeoutMs: 5000, spawnProcess: fake.spawnProcess,
  });
  assert.equal(result.status, expected, `immediate close: ${mode}: ${JSON.stringify(result)}`);
  if (mode === 'wrong-ticket') assert.equal(result.receipt, null, 'another ticket cannot settle this check');
  else assert.equal(result.receipt?.status, expected);
  assert.equal((await inspectGoalRunnerLease({ sessionFile })).active, false);
}

// -- declined: reported with its reason ----------------------------------------
{
  const fake = fakePi({ mode: 'decline' });
  const result = await runOperatorCheck({
    paths,
    sessionFile,
    sessionId: 'check-session',
    cwd: root,
    timeoutMs: 5000,
    spawnProcess: fake.spawnProcess,
  });
  assert.equal(result.status, 'declined');
  assert.equal(result.reason, 'session-busy');
}

// -- silent session: the bounded timeout aborts and releases the lease ---------
{
  const fake = fakePi({ mode: 'silent', close: false });
  const started = Date.now();
  const result = await runOperatorCheck({
    paths,
    sessionFile,
    sessionId: 'check-session',
    cwd: root,
    timeoutMs: 1000,
    spawnProcess: fake.spawnProcess,
  });
  assert.equal(result.status, 'aborted');
  assert.ok(Date.now() - started < 12_000, 'the run is bounded');
  const lease = await inspectGoalRunnerLease({ sessionFile });
  assert.equal(lease.active, false, 'an aborted run releases its lease');
}

// -- a concurrent runner is fenced by the lease --------------------------------
{
  const { acquireGoalRunnerLease, releaseGoalRunnerLease } = await import('./devrules-lib/goal-runner-lease.mjs');
  const held = await acquireGoalRunnerLease({ sessionFile, goalId: 'resident-operator-check' });
  await assert.rejects(
    runOperatorCheck({ paths, sessionFile, sessionId: 'check-session', cwd: root, timeoutMs: 5000 }),
    /already has an active runner lease/,
  );
  await releaseGoalRunnerLease(held);
}

// -- the directive is keyed by the exact session -------------------------------
assert.equal(directiveFilePath(paths, sessionFile), path.join(paths.mailboxDir, `${sessionKey(sessionFile)}.json`));

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-check-runner-selftest: pass');
