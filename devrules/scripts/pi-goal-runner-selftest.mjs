#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import {
  acquireGoalRunnerLease,
  inspectGoalRunnerLease,
  releaseGoalRunnerLease,
  renewGoalRunnerLease,
} from './devrules-lib/goal-runner-lease.mjs';
import { piGoalRunnerStatus, runPiGoalRunner } from './devrules-lib/pi-goal-runner.mjs';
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

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function writeSession(filePath, goalStatus = 'active') {
  let state = emptyGoalRuntimeState();
  const created = createGoalCreatedEvent(emptyGoalRuntimeState(), {
    id: 'runner-goal', objective: 'Exercise the runner', acceptanceCriteria: ['Runner exits safely'], tokenBudget: null, at: 1,
  });
  const events = [created];
  state = applyGoalEvent(state, created);
  if (goalStatus === 'waiting') {
    const session = createGoalSessionGenerationEvent(state, {
      sessionId: 'runner-session', reason: 'runner test claim', at: 2,
    });
    events.push(session);
    state = applyGoalEvent(state, session);
    events.push(createGoalWaitStartedEvent(state, {
      waitId: 'runner-wait', reason: 'external runner dependency', deadlineAt: 100,
      ownerId: 'runner-owner', sessionId: 'runner-session', at: 3,
    }));
  } else if (goalStatus === 'complete') {
    const proof = createProofObservedEvent(state, {
      receiptId: 'runner-proof', kind: 'test', summary: 'runner finished', success: true, at: 2,
    });
    events.push(proof);
    state = applyGoalEvent(state, proof);
    const checkpoint = createGoalCheckpointEvent(state, {
      turnId: 'runner-turn', phase: 'runner', summary: 'Runner exits safely',
      acceptanceEvidence: [{
        criterionId: 'criterion-1', receiptId: 'runner-proof', summary: 'runner finished', verifier: 'runner selftest',
      }],
      at: 3,
    });
    events.push(checkpoint);
    state = applyGoalEvent(state, checkpoint);
    events.push(createGoalStatusEvent(state, { status: 'complete', source: 'model', at: 4 }));
  } else if (goalStatus !== 'active') {
    throw new Error(`unsupported test goal status: ${goalStatus}`);
  }
  const header = { type: 'session', version: 3, id: 'runner-session', timestamp: new Date(0).toISOString(), cwd: path.dirname(filePath) };
  const entries = events.map((event, index) => ({
    type: 'custom', id: `entry-${index + 1}`, parentId: index === 0 ? null : `entry-${index}`,
    timestamp: new Date(index * 1000).toISOString(), customType: 'devrules-goal', data: event,
  }));
  await fs.writeFile(filePath, `${[header, ...entries].map((entry) => JSON.stringify(entry)).join('\n')}\n`);
}

function fakeSpawnCompleting(sessionFile) {
  return (_command, args) => {
    assert.deepEqual(args.slice(0, 3), ['--mode', 'rpc', '--session']);
    assert.equal(args[3], sessionFile);
    assert.equal(args.includes('--approve'), false);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stdin = new PassThrough();
    const processHandle = setInterval(() => {}, 1000);
    child.stdin.on('finish', () => {
      clearInterval(processHandle);
      setImmediate(() => child.emit('close', 0, null));
    });
    setImmediate(async () => {
      await writeSession(sessionFile, 'complete');
      child.stdout.write(`${JSON.stringify({ type: 'agent_settled' })}\n`);
    });
    return child;
  };
}

function fakeSpawnCrashing(sessionFile) {
  let launch = 0;
  return () => {
    launch += 1;
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stdin = new PassThrough();
    setImmediate(async () => {
      const lines = (await fs.readFile(sessionFile, 'utf8')).trimEnd().split('\n');
      const parentId = JSON.parse(lines.at(-1)).id;
      lines.push(JSON.stringify({
        type: 'model_change', id: `irrelevant-${launch}`, parentId,
        timestamp: new Date(launch * 1000).toISOString(), provider: 'test', modelId: `crash-${launch}`,
      }));
      await fs.writeFile(sessionFile, `${lines.join('\n')}\n`);
      child.emit('close', 7, null);
    });
    return child;
  };
}

function fakeSpawnLosingLease(leasePath, launches) {
  return () => {
    launches.count += 1;
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stdin = new PassThrough();
    const processHandle = setInterval(() => {}, 1000);
    child.stdin.on('finish', () => {
      clearInterval(processHandle);
      setImmediate(() => child.emit('close', 0, null));
    });
    setTimeout(async () => {
      const current = JSON.parse(await fs.readFile(leasePath, 'utf8'));
      await fs.writeFile(leasePath, `${JSON.stringify({ ...current, token: 'replacement-owner' }, null, 2)}\n`, { mode: 0o600 });
    }, 50);
    return child;
  };
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-runner-'));
try {
  const sessionFile = path.join(root, 'session.jsonl');
  const leasePath = path.join(root, 'runner.lease.json');
  await writeSession(sessionFile);
  const cliStatus = JSON.parse(execFileSync(process.execPath, [
    path.join(templateRoot, 'scripts', 'devrules.mjs'),
    'goal', 'runner', 'status', '--session', sessionFile, '--json',
  ], { cwd: templateRoot, encoding: 'utf8', env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } }));
  assert.equal(cliStatus.status, 'active');
  const standaloneStatus = JSON.parse(execFileSync(process.execPath, [
    path.join(templateRoot, 'scripts', 'pi-goal-runner.mjs'),
    'status', '--session', sessionFile, '--json',
  ], { cwd: templateRoot, encoding: 'utf8' }));
  assert.equal(standaloneStatus.status, 'active');
  await writeSession(sessionFile, 'waiting');
  assert.equal((await piGoalRunnerStatus(sessionFile)).status, 'waiting');
  const waitingRun = await runPiGoalRunner({
    sessionFile, leaseOptions: { leasePath },
    spawnProcess: () => { throw new Error('waiting goal must not launch Pi'); },
  });
  assert.equal(waitingRun.status, 'waiting');
  assert.equal(waitingRun.launches, 0);
  await writeSession(sessionFile);
  const first = await acquireGoalRunnerLease({ sessionFile, goalId: 'runner-goal', leasePath, pid: 111, pidAlive: (pid) => pid === 111 });
  const leaseMode = (await fs.stat(leasePath)).mode & 0o777;
  if (process.platform === 'win32') assert.ok([0o600, 0o666].includes(leaseMode), `unexpected Windows lease mode: ${leaseMode}`);
  else assert.equal(leaseMode, 0o600);
  await assert.rejects(
    acquireGoalRunnerLease({ sessionFile, goalId: 'runner-goal', leasePath, pid: 222, pidAlive: (pid) => pid === 111 }),
    /active runner lease/,
  );
  const otherSessionFile = path.join(root, 'other-session.jsonl');
  await writeSession(otherSessionFile);
  await assert.rejects(
    acquireGoalRunnerLease({ sessionFile: otherSessionFile, goalId: 'runner-goal', leasePath, pid: 222, pidAlive: () => false }),
    /belongs to another session/,
  );
  await renewGoalRunnerLease(first, new Date('2026-08-13T00:01:00Z'));
  assert.equal((await inspectGoalRunnerLease({ sessionFile, leasePath, pidAlive: () => true })).active, true);
  const staleLease = first;
  const recovered = await acquireGoalRunnerLease({ sessionFile, goalId: 'runner-goal', leasePath, pid: 222, pidAlive: () => false });
  assert.equal(recovered.recovered, true, 'a dead runner lease must be recovered under the reconcile lock');
  await assert.rejects(releaseGoalRunnerLease(staleLease), /owned by another process/);
  await releaseGoalRunnerLease(recovered);

  await writeSession(sessionFile);
  const sessionAlias = path.join(root, 'session-alias.jsonl');
  const runnerInput = process.platform === 'win32' ? sessionFile : sessionAlias;
  if (process.platform !== 'win32') await fs.symlink(sessionFile, sessionAlias);
  const canonicalSession = await fs.realpath(sessionFile);
  const run = await runPiGoalRunner({
    sessionFile: runnerInput,
    cwd: root,
    spawnProcess: fakeSpawnCompleting(canonicalSession),
    heartbeatMs: 60_000,
    leaseOptions: { leasePath, pidAlive: () => false },
  });
  assert.equal(run.status, 'complete');
  assert.equal(run.sessionFile, canonicalSession, 'runner must canonicalize aliases before acquiring its single-owner lease');
  assert.equal(run.launches, 1);
  await assert.rejects(fs.stat(leasePath), /ENOENT/, 'runner lease must be released after terminal state');

  await writeSession(sessionFile);
  await assert.rejects(runPiGoalRunner({
    sessionFile,
    cwd: root,
    spawnProcess: fakeSpawnCrashing(sessionFile),
    heartbeatMs: 60_000,
    leaseOptions: { leasePath, pidAlive: () => false },
  }), /refused an unchanged crash restart/);
  await assert.rejects(fs.stat(leasePath), /ENOENT/, 'failed crash convergence must still release the lease');

  await writeSession(sessionFile);
  const leaseLossLaunches = { count: 0 };
  await assert.rejects(runPiGoalRunner({
    sessionFile,
    cwd: root,
    spawnProcess: fakeSpawnLosingLease(leasePath, leaseLossLaunches),
    heartbeatMs: 1000,
    leaseOptions: { leasePath, pidAlive: () => false },
  }), /lost its lease/);
  assert.equal(leaseLossLaunches.count, 1, 'a runner that lost ownership must never relaunch Pi');
  const replacement = JSON.parse(await fs.readFile(leasePath, 'utf8'));
  assert.equal(replacement.token, 'replacement-owner', 'runner cleanup must preserve the replacement owner lease');
  await fs.rm(leasePath);
  process.stdout.write('Pi Goal runner selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
