import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { runExecutionLaneCommand } from './execution-lane-registry.mjs';
import { normalizeResourceWeight, resourceWeightForWorkload } from './resource-weight.mjs';
import { ARTIFACT_RESOURCE_DEFERRED_EXIT, officialArtifactRun, artifactResourceDeferralReceipt } from './execution-resource-deferral.mjs';

export const HEAVY_WORKLOAD_WEIGHTS = Object.freeze({
  'xcode-build': 1.8,
  'xcode-test': 1.9,
  'simulator-boot': 1.3,
  'android-build': 1.5,
  'xcode-ui-test': 2.4,
  'xcode-archive': 2.7,
  'android-instrumentation': 2.2,
  'android-emulator-boot': 1.3,
});

export function heavyWorkloadWeight(kind, override) {
  const explicit = Number(override);
  if (Number.isFinite(explicit) && explicit > 0) return normalizeResourceWeight(explicit);
  return resourceWeightForWorkload(kind, HEAVY_WORKLOAD_WEIGHTS[kind] || 1);
}

// Devices whose memory-derived live capacity stays at or below this many units
// are the small hosts where one admitted build can still exhaust memory through
// its own internal compiler-job parallelism. See the quiet host-tuning guidance
// bullet in rules/device-resource-safety.md.
export const QUIET_HOST_TUNING_UNIT_CEILING = 2;

export function quietHostTuningHint(admission) {
  const capacity = Number(admission?.capacity);
  if (!Number.isFinite(capacity) || capacity > QUIET_HOST_TUNING_UNIT_CEILING) return '';
  const units = Number.isInteger(capacity) ? String(capacity) : capacity.toFixed(1);
  return `this device admits ${units} heavy units; lane admission bounds concurrent heavy lanes, not the parallelism inside one admitted build — consider deriving an evidence-based compiler-jobs cap (for example \`xcodebuild -jobs\`) from host memory for small-memory hosts`;
}

function outcomeForExit(code, signal) {
  if (signal) return 'cancelled';
  return code === 0 ? 'passed' : 'failed';
}

export function waitForRegistryChange(filePath, fallbackMs, signal) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    let watcher;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      watcher?.close();
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, fallbackMs);
    try {
      watcher = fs.watch(path.dirname(filePath), { persistent: false }, (event, name) => {
        if (!name || path.resolve(path.dirname(filePath), String(name)) === path.resolve(filePath)) finish();
      });
    } catch {
      // The bounded fallback still revalidates admission when watching is unavailable.
    }
    signal?.addEventListener('abort', finish, { once: true });
  });
}

export async function runHeavyProcess(options, dependencies = {}) {
  const runLane = dependencies.runLane || runExecutionLaneCommand;
  const inspectAdmission = dependencies.inspectAdmission;
  const spawnProcess = dependencies.spawnProcess || spawn;
  const waitForChange = dependencies.waitForChange || waitForRegistryChange;
  const now = dependencies.now || (() => new Date());
  const command = Array.isArray(options.command) ? options.command : [];
  if (command.length === 0) throw new Error('heavy-run requires an executable after --');
  if (typeof inspectAdmission !== 'function') throw new Error('heavy-run requires a live resource admission inspector');
  const heartbeatValue = options.heartbeatMs ?? 30_000;
  const heartbeatDelay = typeof heartbeatValue === 'number' || typeof heartbeatValue === 'string' ? Number(heartbeatValue) : NaN;
  if (!Number.isSafeInteger(heartbeatDelay) || heartbeatDelay < 1 || heartbeatDelay > 2_147_483_647) {
    throw new Error('heartbeatMs must be a positive integer within the supported timer range');
  }
  const heartbeatMs = Math.max(5_000, heartbeatDelay);
  const weight = heavyWorkloadWeight(options.workloadKind, options.resourceWeight);
  const identity = {
    lane: options.lane || 'ios-heavy', projectId: options.projectId, projectRoot: options.projectRoot,
    taskId: options.taskId, attemptKey: options.attemptKey,
    retryScope: options.retryScope, retryReason: options.retryReason,
    resourceWeight: weight,
    workloadKind: options.workloadKind || 'custom-heavy',
    waiterPid: process.pid,
    waiterProcessGroupId: 0,
    waiterExecutable: process.execPath,
  };
  const abort = new AbortController();
  let child = null;
  let childExit = null;
  let childExited = false;
  let spawnObserved = false;
  let terminationRequested = false;
  let terminationError = null;
  let interruptedSignal = '';
  const forwardSignal = (signalName) => {
    interruptedSignal = signalName;
    abort.abort();
    if (child && !child.killed) child.kill(signalName);
  };
  const signalHandlers = new Map(['SIGINT', 'SIGTERM'].map((signalName) => {
    const handler = () => forwardSignal(signalName);
    process.once(signalName, handler);
    return [signalName, handler];
  }));
  let claimed = false;
  let admissionAtStart = null;
  let registered = false;
  let heartbeatTimer = null;
  let heartbeatPromise = Promise.resolve();
  let heartbeatRunning = false;
  let executionFailure = null;
  let release = null;
  let releaseAttempted = false;
  const stopOwnedChild = () => {
    if (!child || !spawnObserved || childExited || child.killed || terminationRequested) return;
    terminationRequested = true;
    try { child.kill('SIGTERM'); } catch (error) { terminationError = error; }
  };
  const attachHints = (result) => {
    const hint = quietHostTuningHint(admissionAtStart);
    if (hint) result.hints = [hint];
    return result;
  };
  const releaseRegisteredAttempt = async (outcome, resourceDeferralReceipt) => {
    if (!registered || releaseAttempted) return release;
    releaseAttempted = true;
    try {
      release = await runLane({
        command: 'lane-release', apply: true, filePath: options.filePath, priorityFile: options.priorityFile,
        ...identity, outcome, resourceDeferralReceipt, now: now(),
      });
      if (release?.applied === true) { registered = false; claimed = false; }
    } catch (error) {
      // A write may have committed before its response failed. Preserve that
      // uncertainty and never retry the release from the outer error path.
      release = { status: 'fail', applied: false, error: error.message || String(error) };
    }
    return release;
  };
  try {
    while (!abort.signal.aborted) {
      const resourceAdmission = await inspectAdmission();
      const claim = await runLane({
        command: 'lane-claim', apply: true, filePath: options.filePath, priorityFile: options.priorityFile,
        ...identity,
        waitMode: 'local',
        capacity: resourceAdmission.capacity,
        resourceAdmission,
        liveWaiterIdentities: resourceAdmission.liveWaiterIdentities,
        liveWaiterInventoryAvailable: resourceAdmission.liveWaiterInventoryAvailable,
        now: now(),
      });
      if (claim.entry?.attemptKey === identity.attemptKey
        && ['active', 'queued', 'ready', 'waiting'].includes(claim.entry.state)) registered = true;
      if (claim.applied === true && claim.startAllowed === true) {
        claimed = true;
        admissionAtStart = resourceAdmission;
        break;
      }
      if (!['queued', 'waiting'].includes(claim.status) && claim.state !== 'queued-resource') {
        return { command: 'heavy-run', status: 'blocked', started: false, exitCode: 75, claim, resourceWeight: weight };
      }
      await waitForChange(options.filePath, options.recheckMs || resourceAdmission.recheckMs || 60_000, abort.signal);
    }
    if (!claimed) {
      release = await releaseRegisteredAttempt('cancelled');
      return { command: 'heavy-run', status: 'cancelled', started: false, exitCode: 130, resourceWeight: weight, release };
    }
    child = spawnProcess(command[0], command.slice(1), {
      cwd: options.cwd || process.cwd(), env: options.env || process.env, stdio: 'inherit',
      detached: process.platform !== 'win32', windowsHide: false,
    });
    childExit = new Promise((resolve) => {
      child.once('exit', (code, signal) => { childExited = true; resolve({ code, signal }); });
      child.once('error', error => {
        if (!spawnObserved) { childExited = true; resolve({ code: null, signal: '', error }); }
        else { executionFailure ||= error; stopOwnedChild(); }
      });
    });
    const spawned = await new Promise((resolve, reject) => {
      child.once('spawn', () => { spawnObserved = true; resolve(); });
      child.once('error', reject);
    });
    void spawned;
    const bind = await runLane({
      command: 'lane-bind', apply: true, filePath: options.filePath, priorityFile: options.priorityFile,
      ...identity, pid: child.pid, processGroupId: process.platform === 'win32' ? 0 : child.pid,
      executable: path.resolve(options.cwd || process.cwd(), command[0]),
      controllerPid: process.pid, controllerExecutable: process.execPath, now: now(),
    });
    if (bind.applied !== true) throw new Error(bind.reason || bind.error || 'heavy process lease binding failed');
    heartbeatTimer = setInterval(() => {
      if (heartbeatRunning || childExited) return;
      heartbeatRunning = true;
      heartbeatPromise = Promise.resolve().then(() => runLane({ command: 'lane-heartbeat', apply: true, filePath: options.filePath, priorityFile: options.priorityFile, ...identity }))
        .then(result => { if (result?.applied !== true) throw new Error(result?.reason || result?.error || 'heavy lane heartbeat failed'); })
        .catch(error => { executionFailure ||= error; stopOwnedChild(); })
        .finally(() => { heartbeatRunning = false; });
    }, heartbeatMs);
    heartbeatTimer.unref?.();
    const childResult = await childExit;
    clearInterval(heartbeatTimer);
    await heartbeatPromise;
    if (executionFailure) throw executionFailure;
    const deferred = !childResult.signal && !interruptedSignal && childResult.code === ARTIFACT_RESOURCE_DEFERRED_EXIT
      && await officialArtifactRun(command, identity, options.cwd, options.env);
    const outcome = outcomeForExit(childResult.code, childResult.signal || interruptedSignal);
    release = await releaseRegisteredAttempt(outcome, deferred ? await artifactResourceDeferralReceipt(command, identity, options.cwd, options.env) : undefined);
    if (release?.applied !== true) throw new Error(release?.error || release?.reason || 'heavy lane release was not applied');
    const exitCode = Number.isInteger(childResult.code) ? childResult.code : (outcome === 'cancelled' ? 130 : 1);
    return attachHints({ command: 'heavy-run', status: deferred ? 'resource-deferred' : outcome === 'passed' ? 'pass' : outcome, started: true, exitCode, signal: childResult.signal || '', resourceWeight: weight, release });
  } catch (error) {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (spawnObserved && !childExited) { stopOwnedChild(); await childExit; }
    await heartbeatPromise;
    release = await releaseRegisteredAttempt(interruptedSignal ? 'cancelled' : 'failed');
    const message = error.message || String(error);
    return attachHints({ command: 'heavy-run', status: interruptedSignal ? 'cancelled' : 'fail', started: spawnObserved, exitCode: interruptedSignal ? 130 : 1, error: terminationError ? `${message}; child termination also failed: ${terminationError.message || String(terminationError)}` : message, resourceWeight: weight, release });
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    for (const [signalName, handler] of signalHandlers) process.removeListener(signalName, handler);
  }
}
