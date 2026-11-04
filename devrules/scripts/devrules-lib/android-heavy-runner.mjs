import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { defaultExecutionLaneFile } from './execution-lane-registry.mjs';
import { waitForRegistryChange } from './heavy-process-runner.mjs';
import { ANDROID_HEAVY_OPERATIONS, ANDROID_HEAVY_QUEUED_EXIT, DEFAULT_ANDROID_HEAVY_HEARTBEAT_SECONDS, androidWorkload, nonEmpty, positiveInteger, safeString, basename, errorText, genericError, boundedError, laneResultSafe, leaseResultSafe, childResultSafe, outputResult } from './android-heavy-contract.mjs';
import { executeAndroidHeavyChild } from './android-heavy-process.mjs';
import { prepareAndroidLease, runLaneCommand, runLeaseCommand, releaseLane, safeReleaseLease } from './android-heavy-adapters.mjs';
export { ANDROID_HEAVY_OPERATIONS, ANDROID_HEAVY_LANE, ANDROID_HEAVY_QUEUED_EXIT, DEFAULT_ANDROID_HEAVY_HEARTBEAT_SECONDS } from './android-heavy-contract.mjs';
export { executeAndroidHeavyChild } from './android-heavy-process.mjs';

/**
 * Claim the shared legacy ios-heavy lane, optionally claim an exact Android
 * Emulator lease, run one project command, and release all claims in a
 * finally-equivalent path. Dependencies are injectable for deterministic tests.
 */
export async function runAndroidHeavyProcess(options = {}, dependencies = {}) {
  const operation = safeString(options.operation || options.command);
  if (!ANDROID_HEAVY_OPERATIONS.includes(operation)) throw new Error(`operation must be one of: ${ANDROID_HEAVY_OPERATIONS.join(', ')}`);
  const projectId = safeString(options.projectId);
  const taskId = safeString(options.taskId);
  const attemptKey = safeString(options.attemptKey);
  const projectRoot = path.resolve(options.projectRoot || process.cwd());
  for (const [name, value] of [['projectId', projectId], ['taskId', taskId], ['attemptKey', attemptKey]]) {
    if (!nonEmpty(value)) throw new Error(`${name} is required`);
  }
  const runCommand = options.runCommand || options.childCommand || [];
  for (const [name, limit] of [['retryScope', 256], ['retryReason', 500]]) {
    const value = options[name];
    if (value !== undefined && (typeof value !== 'string' || !value.trim() || value.length > limit || /[\r\n]/.test(value))) {
      throw new Error(`${name} must be a nonempty one-line string of at most ${limit} characters`);
    }
  }
  if (!Array.isArray(runCommand) || !nonEmpty(runCommand[0])) throw new Error('an executable is required after --');
  const hasProfile = options.profile !== undefined || nonEmpty(options.profilePath);
  const hasSerial = nonEmpty(options.serial);
  if (hasProfile !== hasSerial) throw new Error('--profile and --serial must be provided together');
  if (['install', 'ui-test'].includes(operation) && (!hasProfile || !hasSerial)) {
    throw new Error(`${operation} requires --profile and --serial for exact project AVD targeting`);
  }

  const normalized = {
    ...options,
    operation,
    projectId,
    taskId,
    attemptKey,
    projectRoot,
    profilePath: nonEmpty(options.profilePath) ? path.resolve(options.profilePath) : options.profilePath,
    serial: safeString(options.serial),
    nodePath: options.nodePath || process.execPath,
    heartbeatSeconds: options.heartbeatSeconds ?? DEFAULT_ANDROID_HEAVY_HEARTBEAT_SECONDS,
    ...androidWorkload(operation),
  };
  const heartbeatMs = options.heartbeatIntervalMs === undefined
    ? positiveInteger(normalized.heartbeatSeconds, 'heartbeatSeconds') * 1000
    : positiveInteger(options.heartbeatIntervalMs, 'heartbeatIntervalMs');
  if (!Number.isSafeInteger(heartbeatMs) || heartbeatMs > 2_147_483_647) {
    throw new Error('heartbeat interval must fit the supported timer range of 1–2147483647 milliseconds');
  }

  let laneClaim;
  const waiting = new AbortController();
  const cancelWait = () => waiting.abort();
  const signalHost = dependencies.signalProcess || process;
  signalHost.once('SIGINT', cancelWait); signalHost.once('SIGTERM', cancelWait);
  try {
    do {
      laneClaim = laneResultSafe(await runLaneCommand('lane-claim', normalized, dependencies));
      const value = laneClaim.value;
      if (!laneClaim.ok || (value.applied && value.startAllowed) || !['queued-resource', 'queued', 'waiting'].some(s => value.state === s || value.status === s) || options.waitForResources === false) break;
      await (dependencies.waitForChange || waitForRegistryChange)(options.executionLaneFile || defaultExecutionLaneFile(options.homeDir || os.homedir()), value.resourceCapacity?.recheckMs || 60_000, waiting.signal);
    } while (!waiting.signal.aborted);
    if (waiting.signal.aborted) {
      await releaseLane(normalized, 'cancelled', dependencies);
      return outputResult({ operation, status: 'cancelled', started: false, executed: false, exitCode: 130 });
    }
  } catch (error) {
    return outputResult({ operation, status: 'fail', applied: false, started: false, executed: false, exitCode: 1, error: genericError('lane admission'), reason: boundedError(errorText(error), genericError('lane admission')), executable: basename(runCommand[0]), argumentCount: runCommand.length - 1 });
  } finally { signalHost.removeListener('SIGINT', cancelWait); signalHost.removeListener('SIGTERM', cancelWait); }
  if (!laneClaim.ok) {
    return outputResult({ operation, status: 'fail', applied: false, started: false, executed: false, exitCode: 1, laneClaim: laneClaim.value, error: laneClaim.error, reason: laneClaim.error, executable: basename(runCommand[0]), argumentCount: runCommand.length - 1 });
  }
  const laneClaimValue = laneClaim.value;
  const admitted = laneClaimValue.applied === true && laneClaimValue.startAllowed === true;
  if (!admitted) {
    // A queued claim intentionally remains queued for a future exact retry. Do
    // not start a child, and use the conventional resource-queued exit code.
    const queued = laneClaimValue.state === 'queued-resource' || laneClaimValue.status === 'waiting' || laneClaimValue.status === 'queued';
    return outputResult({
      operation,
      status: queued ? 'queued' : 'blocked',
      applied: laneClaimValue.applied,
      started: false,
      executed: false,
      exitCode: queued ? ANDROID_HEAVY_QUEUED_EXIT : 1,
      laneClaim: laneClaimValue,
      executable: basename(runCommand[0]),
      argumentCount: runCommand.length - 1,
      reason: laneClaimValue.reason || 'shared ios-heavy lane did not admit this attempt',
      error: laneClaimValue.error || '',
    });
  }

  let lease = null;
  let leaseClaim = null;
  let child = { exitCode: null, signal: '', error: '' };
  let laneRelease = null;
  let leaseRelease = null;
  let heartbeatFailures = [];
  let heartbeatCount = 0;
  let heartbeatRunning = false;
  let heartbeatPromise = Promise.resolve();
  let preflightError = '';
  const invokeHeartbeat = () => {
    if (heartbeatRunning) return;
    heartbeatRunning = true;
    heartbeatCount += 1;
    heartbeatPromise = (async () => {
      try {
        const laneResponse = laneResultSafe(await runLaneCommand('lane-heartbeat', normalized, dependencies));
        if (!laneResponse.ok || laneResponse.value.status !== 'pass' || laneResponse.value.applied !== true) {
          heartbeatFailures.push(laneResponse.ok ? boundedError(laneResponse.value.reason, 'lane heartbeat failed') : laneResponse.error);
        }
      } catch {
        heartbeatFailures.push(genericError('lane heartbeat'));
      }
      if (lease) {
        try {
          const leaseResponse = leaseResultSafe(await runLeaseCommand(lease, 'lease-heartbeat', dependencies), 'lease-heartbeat');
          if (!leaseResponse.ok || leaseResponse.value.status !== 'pass' || leaseResponse.value.applied !== true) {
            heartbeatFailures.push(leaseResponse.ok ? boundedError(leaseResponse.value.reason, 'Android lease heartbeat failed') : leaseResponse.error);
          }
        } catch {
          heartbeatFailures.push(genericError('Android lease heartbeat'));
        }
      }
    })().catch((error) => {
      heartbeatFailures.push(genericError('heartbeat'));
    }).finally(() => {
      heartbeatRunning = false;
    });
  };

  let timer;
  try {
    if (hasProfile) {
      try {
        lease = await prepareAndroidLease(normalized, dependencies);
        leaseClaim = lease.claim;
      } catch (error) {
        preflightError = boundedError(errorText(error), 'Android Emulator profile or lease preflight failed');
      }
    }
    if (!preflightError) {
      timer = setInterval(invokeHeartbeat, heartbeatMs);
      timer.unref?.();
      child = await (dependencies.execute || executeAndroidHeavyChild)(runCommand, {
        cwd: projectRoot,
        env: { ...process.env, ...(normalized.env || {}) },
        platform: normalized.platform || process.platform,
        spawnProcess: dependencies.spawnProcess,
        signalProcess: dependencies.signalProcess || process,
        onSpawn: async (spawnedChild) => {
          const bound = laneResultSafe(await runLaneCommand('lane-bind', {
            ...normalized,
            pid: spawnedChild.pid,
            processGroupId: normalized.platform === 'win32' ? 0 : spawnedChild.pid,
            executable: path.resolve(projectRoot, runCommand[0]),
          }, dependencies));
          if (!bound.ok || bound.value.status !== 'pass' || bound.value.applied !== true) {
            throw new Error(bound.ok ? boundedError(bound.value.reason, 'heavy process lease binding failed') : bound.error);
          }
        },
      });
    }
  } catch (error) {
    child = { exitCode: null, signal: '', error: boundedError(errorText(error), 'child execution failed') };
  } finally {
    if (timer) clearInterval(timer);
    await heartbeatPromise;
    const outcome = child?.signal ? 'cancelled' : (child?.exitCode === 0 && !child?.error ? 'passed' : 'failed');
    laneRelease = await releaseLane(normalized, outcome, dependencies);
    if (lease) {
      const released = await safeReleaseLease(lease, dependencies);
      leaseRelease = released.value || released;
    }
  }

  const childSafe = childResultSafe(child);
  if (preflightError) {
    return outputResult({
      operation,
      status: 'blocked',
      applied: true,
      started: false,
      executed: false,
      exitCode: 1,
      child: childSafe,
      laneClaim: laneClaimValue,
      laneRelease,
      leaseClaim: null,
      leaseRelease: null,
      executable: basename(runCommand[0]),
      argumentCount: runCommand.length - 1,
      reason: preflightError,
      error: preflightError,
    });
  }
  const releaseOk = laneRelease?.status === 'pass' && laneRelease?.applied === true
    && (!lease || (leaseRelease?.status === 'pass' && leaseRelease?.applied === true));
  const childPassed = childSafe.exitCode === 0 && !childSafe.signal && !childSafe.error;
  const status = childPassed && releaseOk && heartbeatFailures.length === 0 ? 'pass' : (childPassed ? 'partial' : 'fail');
  return outputResult({
    operation,
    status,
    applied: true,
    started: true,
    executed: true,
    exitCode: childSafe.exitCode === null || (childSafe.exitCode === 0 && !childPassed) ? 1 : childSafe.exitCode,
    child: childSafe,
    laneClaim: laneClaimValue,
    laneRelease,
    leaseClaim,
    leaseRelease,
    heartbeatFailures,
    heartbeatCount,
    profile: lease?.profileSummary,
    executable: basename(runCommand[0]),
    argumentCount: runCommand.length - 1,
    reason: childPassed ? (releaseOk ? 'Android heavy command completed and claims were released' : 'Android heavy command completed but a finalizer failed') : 'Android heavy command failed or was cancelled; finalizers still ran',
    error: childSafe.error,
  });
}

export const runAndroidHeavyRunner = runAndroidHeavyProcess;
export const runAndroidHeavyCommand = runAndroidHeavyProcess;
