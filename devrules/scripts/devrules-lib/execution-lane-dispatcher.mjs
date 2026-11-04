import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';

import { runExecutionLaneCommand } from './execution-lane-registry.mjs';
import {
  defaultExecutionLaneTrustFile,
  ensureExecutionLaneTrust,
  executionLaneTrustedCommand,
} from './execution-lane-trust.mjs';

function dispatchId(candidate, now) {
  return crypto.createHash('sha256')
    .update(`${candidate.reservationId}\0${now.toISOString()}`)
    .digest('hex')
    .slice(0, 24);
}

function wakePrompt(candidate) {
  return [
    'A device-local devrules resource-ready reservation is available.',
    `Resume only the suspended attempt ${candidate.lane}/${candidate.projectId}/${candidate.taskId}.`,
    `Use attempt key ${candidate.attemptKey} and reservation ${candidate.reservationId}.`,
    ...(candidate.attemptId ? [`Include --attempt-id ${candidate.attemptId}.`] : []),
    ...(candidate.dependencyDigest ? [`Include --dependency-digest ${candidate.dependencyDigest}.`] : []),
    'Re-run the exact lane-claim once; continue the existing Goal only when startAllowed is true.',
    'Do not poll, create a parallel attempt, or bypass current ownership and safety checks.',
  ].join(' ');
}

async function structurallyValidWakeTarget(target) {
  if (!target || target.surface !== 'codex') return { ok: false, reason: 'unsupported or missing wake target' };
  try {
    const [cwd, command] = await Promise.all([
      fs.stat(target.cwd),
      fs.stat(target.commandPath),
    ]);
    if (!cwd.isDirectory()) return { ok: false, reason: 'wake cwd is not a directory' };
    if (!command.isFile()) return { ok: false, reason: 'wake command is not a regular file' };
    await fs.access(target.commandPath, fs.constants.X_OK);
    return { ok: true, reason: '' };
  } catch (error) {
    return { ok: false, reason: error.message || String(error) };
  }
}

async function validWakeTarget(target, trustedCommandPath, trustFile) {
  const structural = await structurallyValidWakeTarget(target);
  if (!structural.ok) return structural;
  try {
    const targetCommand = await fs.realpath(target.commandPath);
    if (trustedCommandPath) {
      const trustedCommand = await fs.realpath(trustedCommandPath);
      if (targetCommand !== trustedCommand) return { ok: false, reason: 'wake command is not the current trusted Codex executable' };
    } else {
      const trusted = await executionLaneTrustedCommand({ filePath: trustFile, commandPath: target.commandPath });
      if (!trusted.ok) return { ok: false, reason: trusted.reason };
    }
    return { ok: true, reason: '' };
  } catch (error) {
    return { ok: false, reason: error.message || String(error) };
  }
}

function startCodex(target, candidate, spawnProcess = spawn) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnProcess(target.commandPath, [
        'exec', 'resume', candidate.wakeTarget.sessionId, wakePrompt(candidate),
      ], {
        cwd: target.cwd,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch (error) {
      reject(error);
      return;
    }
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref?.();
      resolve(child);
    });
  });
}

export async function dispatchReadyCandidates({
  filePath,
  priorityFile,
  candidates = [],
  now = new Date(),
  spawnProcess = spawn,
  trustedCommandPath = '',
  trustFile = defaultExecutionLaneTrustFile(),
  initializeTrust = false,
} = {}) {
  const dispatches = [];
  let trustInitialization = null;
  if (!trustedCommandPath && initializeTrust && candidates.length > 0) {
    const structurallyValidCandidates = [];
    for (const candidate of candidates) {
      if ((await structurallyValidWakeTarget(candidate.wakeTarget)).ok) structurallyValidCandidates.push(candidate);
    }
    trustInitialization = await ensureExecutionLaneTrust({
      filePath: trustFile,
      commandPaths: structurallyValidCandidates.map((candidate) => candidate.wakeTarget.commandPath),
      apply: true,
      now,
      requireSingleRealpath: true,
    });
  }
  for (const candidate of candidates) {
    const targetCheck = await validWakeTarget(candidate.wakeTarget, trustedCommandPath, trustFile);
    if (!targetCheck.ok) {
      const attemptId = dispatchId(candidate, now);
      await runExecutionLaneCommand({
        command: 'lane-wake-failed', apply: true, filePath, priorityFile,
        lane: candidate.lane, projectId: candidate.projectId, taskId: candidate.taskId,
        attemptKey: candidate.attemptKey, reservationId: candidate.reservationId,
        attemptId: candidate.attemptId, dependencyDigest: candidate.dependencyDigest,
        dispatchAttemptId: attemptId, wakeError: targetCheck.reason, now,
      });
      dispatches.push({ ...candidate, status: 'not-dispatched', reason: targetCheck.reason });
      continue;
    }
    const attemptId = dispatchId(candidate, now);
    const claimed = await runExecutionLaneCommand({
      command: 'lane-wake-dispatch', apply: true, filePath, priorityFile,
      lane: candidate.lane, projectId: candidate.projectId, taskId: candidate.taskId,
      attemptKey: candidate.attemptKey, reservationId: candidate.reservationId,
      attemptId: candidate.attemptId, dependencyDigest: candidate.dependencyDigest,
      dispatchAttemptId: attemptId, now,
    });
    if (!claimed.applied) {
      const duplicate = ['dispatching', 'dispatched'].includes(claimed.entry?.wakeState);
      dispatches.push({ ...candidate, status: duplicate ? 'already-dispatched' : 'not-dispatched', reason: claimed.reason || claimed.error || claimed.status });
      continue;
    }
    try {
      await startCodex(candidate.wakeTarget, candidate, spawnProcess);
      const recorded = await runExecutionLaneCommand({
        command: 'lane-wake-dispatched', apply: true, filePath, priorityFile,
        lane: candidate.lane, projectId: candidate.projectId, taskId: candidate.taskId,
        attemptKey: candidate.attemptKey, reservationId: candidate.reservationId,
        attemptId: candidate.attemptId, dependencyDigest: candidate.dependencyDigest,
        dispatchAttemptId: attemptId, now,
      });
      const consumedDuringSpawn = recorded.state === 'active'
        && recorded.entry?.attemptKey === candidate.attemptKey;
      dispatches.push({
        ...candidate,
        dispatchAttemptId: attemptId,
        status: recorded.applied || consumedDuringSpawn ? 'dispatched' : 'indeterminate',
        reason: consumedDuringSpawn ? 'reservation was consumed by the resumed task before dispatch acknowledgement' : (recorded.reason || ''),
      });
    } catch (error) {
      await runExecutionLaneCommand({
        command: 'lane-wake-failed', apply: true, filePath, priorityFile,
        lane: candidate.lane, projectId: candidate.projectId, taskId: candidate.taskId,
        attemptKey: candidate.attemptKey, reservationId: candidate.reservationId,
        attemptId: candidate.attemptId, dependencyDigest: candidate.dependencyDigest,
        dispatchAttemptId: attemptId, wakeError: error.message || String(error), now,
      });
      dispatches.push({ ...candidate, dispatchAttemptId: attemptId, status: 'failed', reason: error.message || String(error) });
    }
  }
  return {
    status: dispatches.some((entry) => ['failed', 'indeterminate', 'not-dispatched'].includes(entry.status)) ? 'partial' : 'pass',
    attempted: candidates.length,
    dispatched: dispatches.filter((entry) => entry.status === 'dispatched').length,
    trustInitialization,
    dispatches,
  };
}
