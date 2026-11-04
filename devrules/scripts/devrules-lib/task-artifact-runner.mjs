import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { inspectTaskArtifactCapacity } from './task-artifact-capacity.mjs';
import {
  inspectExactTaskArtifactDirectory,
  isPathWithinRoot,
  runTaskArtifactCommand,
} from './task-artifact-registry.mjs';

const DEFAULT_HEARTBEAT_SECONDS = 300;

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function positiveInteger(value, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${name} must be a positive integer`);
  return parsed;
}

async function ensureArtifactDirectory(root, target) {
  const exactRoot = path.resolve(root);
  const exactTarget = path.resolve(target);
  if (!isPathWithinRoot(exactRoot, exactTarget)) {
    throw new Error('artifact path must be a strict descendant of artifact root');
  }
  const rootStat = await fs.lstat(exactRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('artifact root must be a real directory');
  }
  const relative = path.relative(exactRoot, exactTarget);
  const segments = relative.split(path.sep).filter(Boolean);
  let currentPath = exactRoot;
  let createdTarget = false;
  for (const segment of segments) {
    currentPath = path.join(currentPath, segment);
    if (!isPathWithinRoot(exactRoot, currentPath)) {
      throw new Error('artifact path must remain beneath its declared root');
    }
    let created = false;
    let currentStat;
    try {
      currentStat = await fs.lstat(currentPath);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      try {
        await fs.mkdir(currentPath);
        created = true;
      } catch (mkdirError) {
        if (mkdirError?.code !== 'EEXIST') throw mkdirError;
      }
      currentStat = await fs.lstat(currentPath);
    }
    if (!currentStat.isDirectory() || currentStat.isSymbolicLink()) {
      throw new Error('artifact path components must be real directories');
    }
    if (currentPath === exactTarget) createdTarget = created;
  }
  await inspectExactTaskArtifactDirectory(exactRoot, exactTarget);
  return { root: exactRoot, path: exactTarget, created: createdTarget };
}

function executeChild(command, {
  cwd,
  env,
  spawnProcess = spawn,
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let child;
    try {
      child = spawnProcess(command[0], command.slice(1), {
        cwd,
        env,
        stdio: 'inherit',
        windowsHide: true,
        shell: false,
      });
    } catch (error) {
      resolve({ exitCode: null, signal: '', error: error.message || String(error) });
      return;
    }
    const finish = (result) => {
      if (settled) return;
      settled = true;
      process.off('SIGINT', forwardInterrupt);
      process.off('SIGTERM', forwardTerminate);
      resolve(result);
    };
    const forward = (signal) => {
      try {
        if (child?.pid) child.kill(signal);
      } catch {
        // The child may already have exited; the close/error event remains authoritative.
      }
    };
    const forwardInterrupt = () => forward('SIGINT');
    const forwardTerminate = () => forward('SIGTERM');
    process.on('SIGINT', forwardInterrupt);
    process.on('SIGTERM', forwardTerminate);
    child.once('error', (error) => finish({
      exitCode: null,
      signal: '',
      error: error.message || String(error),
    }));
    child.once('close', (code, signal) => finish({
      exitCode: Number.isInteger(code) ? code : null,
      signal: signal || '',
      error: '',
    }));
  });
}

function registryInput(options, command) {
  return {
    command,
    apply: true,
    filePath: options.artifactFile,
    projectId: options.projectId,
    taskId: options.taskId,
    artifactId: options.artifactId,
    artifactPath: options.artifactPath,
    artifactRoot: options.artifactRoot,
    artifactKind: options.artifactKind,
    artifactLifecycle: options.artifactLifecycle,
    projectRoot: options.projectRoot,
    requiredBytes: options.requiredBytes,
    reserveBytes: options.reserveBytes,
    ownerPid: process.pid,
    ownerName: path.basename(process.execPath),
    orphanPolicy: 'release-only',
    heartbeatTtlMinutes: options.heartbeatTtlMinutes,
    orphanGraceMinutes: options.orphanGraceMinutes,
  };
}

export async function runTaskArtifactProcess(options = {}, dependencies = {}) {
  const {
    artifactFile,
    projectId,
    taskId,
    artifactId,
    artifactRoot,
    artifactPath,
    artifactKind = 'build',
    artifactLifecycle = 'ephemeral',
    projectRoot = '',
    requiredBytes,
    reserveBytes,
    apply = false,
    runCommand = [],
    runCwd = process.cwd(),
    heartbeatSeconds = DEFAULT_HEARTBEAT_SECONDS,
    heartbeatTtlMinutes = 60,
    orphanGraceMinutes = 240,
  } = options;
  for (const [name, value] of Object.entries({ projectId, taskId, artifactId, artifactRoot, artifactPath })) {
    if (!nonEmpty(value)) throw new Error(`${name} is required`);
  }
  if (!Array.isArray(runCommand) || !nonEmpty(runCommand[0])) {
    throw new Error('artifact-run requires an executable after --');
  }
  const heartbeatIntervalMs = positiveInteger(heartbeatSeconds, 'artifactHeartbeatSeconds') * 1000;
  const heartbeatTtlMs = positiveInteger(heartbeatTtlMinutes, 'artifactHeartbeatTtlMinutes') * 60_000;
  if (heartbeatIntervalMs >= heartbeatTtlMs) {
    throw new Error('artifactHeartbeatSeconds must be shorter than the configured heartbeat TTL');
  }
  const capacity = await (dependencies.preflight || inspectTaskArtifactCapacity)({
    artifactRoot,
    requiredBytes,
    reserveBytes,
  });
  if (capacity.status !== 'pass') {
    return {
      command: 'artifact-run',
      status: 'fail',
      applied: false,
      executed: false,
      artifactPath: path.resolve(artifactPath),
      capacity,
      resourceDeferred: capacity.reason === 'artifact root lacks the declared build budget plus recovery reserve; hold the new material lane and run a triggered read-only audit',
      error: capacity.reason,
    };
  }
  if (!apply) {
    return {
      command: 'artifact-run',
      status: 'dry-run',
      applied: false,
      executed: false,
      artifactPath: path.resolve(artifactPath),
      capacity,
      executable: path.basename(runCommand[0]),
      argumentCount: runCommand.length - 1,
      reason: 'preflight passed; --apply is required to create/claim the artifact and execute the command',
    };
  }

  const exact = await (dependencies.ensureArtifactDirectory || ensureArtifactDirectory)(artifactRoot, artifactPath);
  const registryCommand = dependencies.registryCommand || runTaskArtifactCommand;
  const claim = await registryCommand(registryInput({
    artifactFile,
    projectId,
    taskId,
    artifactId,
    artifactRoot: exact.root,
    artifactPath: exact.path,
    artifactKind,
    artifactLifecycle,
    projectRoot,
    requiredBytes,
    reserveBytes,
    heartbeatTtlMinutes,
    orphanGraceMinutes,
  }, 'artifact-claim'));
  if (claim.status !== 'pass') {
    if (exact.created) await fs.rmdir(exact.path).catch(() => {});
    return {
      command: 'artifact-run',
      status: 'fail',
      applied: true,
      executed: false,
      artifactPath: exact.path,
      capacity,
      claim,
      error: claim.error || 'artifact claim failed',
    };
  }

  const heartbeatFailures = [];
  let heartbeatRunning = false;
  let heartbeatPromise = Promise.resolve();
  const heartbeat = () => {
    if (heartbeatRunning) return;
    heartbeatRunning = true;
    heartbeatPromise = registryCommand(registryInput({
      artifactFile,
      projectId,
      taskId,
      artifactId,
      artifactRoot: exact.root,
      artifactPath: exact.path,
      artifactKind,
      artifactLifecycle,
      projectRoot,
      requiredBytes,
      reserveBytes,
      heartbeatTtlMinutes,
      orphanGraceMinutes,
    }, 'artifact-heartbeat')).then((result) => {
      if (result.status !== 'pass') heartbeatFailures.push(result.error || 'artifact heartbeat failed');
    }).catch((error) => {
      heartbeatFailures.push(error.message || String(error));
    }).finally(() => {
      heartbeatRunning = false;
    });
  };
  const timer = setInterval(heartbeat, heartbeatIntervalMs);
  timer.unref?.();
  let child;
  let release;
  try {
    child = await (dependencies.execute || executeChild)(runCommand, {
      cwd: path.resolve(runCwd),
      env: {
        ...process.env,
        DEVRULES_ARTIFACT_ROOT: exact.root,
        DEVRULES_ARTIFACT_PATH: exact.path,
        DEVRULES_PROJECT_ID: projectId,
        DEVRULES_TASK_ID: taskId,
        DEVRULES_ARTIFACT_ID: artifactId,
      },
    });
  } finally {
    clearInterval(timer);
    await heartbeatPromise;
    release = await registryCommand(registryInput({
      artifactFile,
      projectId,
      taskId,
      artifactId,
      artifactRoot: exact.root,
      artifactPath: exact.path,
      artifactKind,
      artifactLifecycle,
      projectRoot,
      requiredBytes,
      reserveBytes,
      heartbeatTtlMinutes,
      orphanGraceMinutes,
    }, 'artifact-release')).catch((error) => ({
      status: 'fail',
      applied: false,
      error: error.message || String(error),
    }));
  }

  const childPassed = child?.exitCode === 0 && !child?.signal && !child?.error;
  const releasePassed = release?.status === 'pass';
  const status = childPassed && releasePassed && heartbeatFailures.length === 0
    ? 'pass'
    : (releasePassed ? 'partial' : 'fail');
  return {
    command: 'artifact-run',
    status,
    applied: true,
    executed: true,
    artifactPath: exact.path,
    executable: path.basename(runCommand[0]),
    argumentCount: runCommand.length - 1,
    child: {
      exitCode: child?.exitCode ?? null,
      signal: child?.signal || '',
      error: child?.error || '',
    },
    heartbeatFailures,
    claim: { status: claim.status, applied: claim.applied },
    release: {
      status: release?.status || 'fail',
      applied: release?.applied === true,
      error: release?.error || '',
    },
    reason: childPassed
      ? (releasePassed ? 'command completed and the exact artifact was released' : 'command completed but artifact release failed')
      : 'command failed or was interrupted; the exact artifact release finalizer still ran',
  };
}

export { DEFAULT_HEARTBEAT_SECONDS };
