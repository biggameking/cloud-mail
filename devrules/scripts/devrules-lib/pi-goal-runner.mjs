import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { replayGoalFromSessionJsonl } from './goal/replay.mjs';
import { currentGoalEvidenceCount } from './goal/evidence-gate.mjs';
import {
  acquireGoalRunnerLease,
  releaseGoalRunnerLease,
  renewGoalRunnerLease,
} from './goal-runner-lease.mjs';

function executionStatus(state) {
  if (state.corrupt) return 'corrupt';
  if (!state.goal) return 'none';
  if (state.goal.status !== 'active') return state.goal.status;
  if (state.waiting) return 'waiting';
  if (state.managedRun && ['running', 'cancelling'].includes(state.managedRun.status)) return 'managed-run';
  return 'active';
}

export async function readPiSessionGoal(sessionFile) {
  const text = await fs.readFile(sessionFile, 'utf8');
  return replayGoalFromSessionJsonl(text).state;
}

export async function piGoalRunnerStatus(sessionFile) {
  const resolvedSession = await fs.realpath(path.resolve(sessionFile));
  const state = await readPiSessionGoal(resolvedSession);
  return {
    sessionFile: resolvedSession,
    status: executionStatus(state),
    goal: state.goal,
    waiting: state.waiting,
    managedRun: state.managedRun,
    evidence: state.goal ? `${currentGoalEvidenceCount(state)}/${state.goal.acceptanceCriteria.length}` : '0/0',
  };
}

function goalProgressFingerprint(state) {
  const evidence = Object.entries(state.evidenceByCriterion || {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([criterionId, item]) => [criterionId, item.receiptId, item.current]);
  const progress = {
    goal: state.goal ? {
      id: state.goal.id,
      status: state.goal.status,
      objective: state.goal.objective,
      acceptanceCriteria: state.goal.acceptanceCriteria,
      tokenBudget: state.goal.tokenBudget,
    } : null,
    evidence,
    attemptKey: state.attempt?.attemptKey || '',
    blocker: state.blocker ? {
      key: state.blocker.key,
      observations: state.blocker.observations,
      lastTurnId: state.blocker.lastTurnId,
    } : null,
  };
  return crypto.createHash('sha256').update(JSON.stringify(progress)).digest('hex').slice(0, 24);
}

function crashAttemptKey(result, state) {
  return `${result.code ?? 'null'}:${result.signal ?? 'none'}:${goalProgressFingerprint(state)}`;
}

function spawnRpcProcess(spawnProcess, piCommand, sessionFile, cwd) {
  return spawnProcess(piCommand, ['--mode', 'rpc', '--session', sessionFile], {
    cwd,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: process.env,
  });
}

function observeJsonl(stream, onEvent) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    while (true) {
      const newline = buffer.indexOf('\n');
      if (newline < 0) break;
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      try { onEvent(JSON.parse(line)); } catch { /* Pi diagnostics may write non-protocol text only on broken hosts. */ }
    }
  });
}

async function waitForChild(child, sessionFile, onEvent) {
  let closing = false;
  observeJsonl(child.stdout, async (event) => {
    onEvent?.(event);
    if (event.type !== 'agent_settled' || closing) return;
    const state = await readPiSessionGoal(sessionFile);
    if (executionStatus(state) !== 'active') {
      closing = true;
      child.stdin.end();
    }
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
}

export async function runPiGoalRunner({
  sessionFile,
  cwd = process.cwd(),
  piCommand = 'pi',
  spawnProcess = spawn,
  heartbeatMs = 15_000,
  signal,
  onEvent,
  leaseOptions = {},
} = {}) {
  if (!sessionFile) throw new Error('sessionFile is required');
  const resolvedSession = await fs.realpath(path.resolve(sessionFile));
  let state = await readPiSessionGoal(resolvedSession);
  if (state.corrupt) throw new Error('Pi Goal session state is corrupt');
  if (!state.goal) return { status: 'no-goal', sessionFile: resolvedSession, launches: 0 };
  const initialStatus = executionStatus(state);
  if (initialStatus !== 'active') return {
    status: initialStatus, sessionFile: resolvedSession, launches: 0, goal: state.goal,
    waiting: state.waiting, managedRun: state.managedRun,
  };

  const lease = await acquireGoalRunnerLease({
    ...leaseOptions,
    sessionFile: resolvedSession,
    goalId: state.goal.id,
  });
  const crashKeys = new Set();
  let launches = 0;
  let child = null;
  let leaseError = null;
  const abort = () => child?.stdin?.end();
  signal?.addEventListener('abort', abort, { once: true });
  let heartbeatWork = Promise.resolve();
  const heartbeat = setInterval(() => {
    heartbeatWork = heartbeatWork
      .then(() => renewGoalRunnerLease(lease))
      .catch((error) => {
        leaseError = error;
        child?.stdin?.end();
      });
  }, Math.max(1000, heartbeatMs));
  heartbeat.unref?.();
  try {
    while (!signal?.aborted) {
      state = await readPiSessionGoal(resolvedSession);
      if (state.corrupt) throw new Error('Pi Goal session became corrupt');
      const beforeLaunchStatus = executionStatus(state);
      if (beforeLaunchStatus !== 'active') {
        return { status: beforeLaunchStatus === 'none' ? 'cleared' : beforeLaunchStatus, sessionFile: resolvedSession, launches, goal: state.goal };
      }
      child = spawnRpcProcess(spawnProcess, piCommand, resolvedSession, cwd);
      launches += 1;
      const result = await waitForChild(child, resolvedSession, onEvent);
      child = null;
      if (leaseError) throw new Error(`Pi Goal runner lost its lease: ${leaseError.message || String(leaseError)}`);
      state = await readPiSessionGoal(resolvedSession);
      const afterLaunchStatus = executionStatus(state);
      if (afterLaunchStatus !== 'active') {
        return { status: afterLaunchStatus === 'none' ? 'cleared' : afterLaunchStatus, sessionFile: resolvedSession, launches, goal: state.goal };
      }
      const attemptKey = crashAttemptKey(result, state);
      if (crashKeys.has(attemptKey)) {
        throw new Error(`Pi Goal runner refused an unchanged crash restart: ${attemptKey}`);
      }
      crashKeys.add(attemptKey);
      onEvent?.({ type: 'runner_restart', attemptKey, launches });
    }
    return { status: 'aborted', sessionFile: resolvedSession, launches, goal: state.goal };
  } finally {
    clearInterval(heartbeat);
    signal?.removeEventListener('abort', abort);
    child?.stdin?.end();
    await heartbeatWork;
    try {
      await releaseGoalRunnerLease(lease);
    } catch (error) {
      if (!leaseError) throw error;
    }
  }
}
