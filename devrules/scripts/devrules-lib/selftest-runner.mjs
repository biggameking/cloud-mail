import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { createProcessSlotInspector } from './process-slot-capacity.mjs';
import { normalizeGenerativeSeed, seededShuffle } from './generative-test-contract.mjs';
import {
  ADDITIONAL_SELFTEST_ENTRIES,
  auditSelftestCatalog,
  selectAffectedSelftests,
  selectProjectSelftests,
  selftestProfile,
} from './selftest-catalog.mjs';

const OUTPUT_LIMIT = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const MEASURED_LONG_TEST_TIMEOUTS_MS = Object.freeze({
  'scripts/devrules-sync-selftest.mjs': 15 * 60 * 1000,
});
const GROUP_TERM_GRACE_MS = 250;
const GROUP_KILL_GRACE_MS = 500;

async function walk(directory, root, files) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.isSymbolicLink()) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await walk(absolute, root, files);
    } else if (entry.isFile() && (entry.name.endsWith('-selftest.mjs') || entry.name === 'selftest.mjs')) {
      files.push(path.relative(root, absolute).replaceAll(path.sep, '/'));
    }
  }
}

export async function discoverSelftests(options = {}) {
  const root = path.resolve(String(options.root || process.cwd()));
  const scriptsRoot = path.resolve(root, String(options.scriptsRoot || 'scripts'));
  const files = [];
  await walk(scriptsRoot, root, files);
  if (scriptsRoot === path.join(root, 'scripts')) {
    for (const file of ADDITIONAL_SELFTEST_ENTRIES) {
      const stat = await fs.lstat(path.join(root, file)).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (stat?.isFile()) files.push(file);
    }
  }
  const match = String(options.match || '').trim().toLowerCase();
  const uniqueFiles = [...new Set(files)].sort();
  return {
    root,
    scriptsRoot,
    files: match ? uniqueFiles.filter((file) => file.toLowerCase().includes(match)) : uniqueFiles,
  };
}

function appendBounded(state, chunk) {
  state.value += String(chunk);
  if (state.value.length > OUTPUT_LIMIT) {
    state.value = state.value.slice(-OUTPUT_LIMIT);
    state.truncated = true;
  }
}

function ownedGroupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return error?.code !== 'ESRCH';
  }
}

function ownedGroupProcessSnapshot(groupId) {
  if (process.platform === 'win32' || !groupId) return [];
  try {
    return execFileSync('ps', ['-axo', 'pid=,ppid=,pgid=,state=,command='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).split('\n').map((line) => line.trim()).filter(Boolean).flatMap((line) => {
      const match = line.match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/);
      if (!match || Number(match[3]) !== groupId || Number(match[1]) === groupId) return [];
      return [{ pid: Number(match[1]), parentPid: Number(match[2]), state: match[4], command: match[5] }];
    });
  } catch {
    return [];
  }
}

function signalOwnedProcess(child, signal, groupIsolated) {
  try {
    if (groupIsolated && child.pid) process.kill(-child.pid, signal);
    else child.kill(signal);
    return true;
  } catch (error) {
    return error?.code === 'ESRCH';
  }
}

async function waitForOwnedGroupExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (ownedGroupAlive(pid) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return !ownedGroupAlive(pid);
}

async function cleanupOwnedGroup(child, groupIsolated) {
  if (!groupIsolated || !child.pid || !ownedGroupAlive(child.pid)) {
    return { attempted: false, cleaned: true, escalated: false };
  }
  signalOwnedProcess(child, 'SIGTERM', true);
  if (await waitForOwnedGroupExit(child.pid, GROUP_TERM_GRACE_MS)) {
    return { attempted: true, cleaned: true, escalated: false };
  }
  signalOwnedProcess(child, 'SIGKILL', true);
  const cleaned = await waitForOwnedGroupExit(child.pid, GROUP_KILL_GRACE_MS);
  return { attempted: true, cleaned, escalated: true };
}

export function selftestTimeoutMs(file, fallbackMs = DEFAULT_TIMEOUT_MS) {
  const value = Number(fallbackMs);
  const fallback = Number.isFinite(value) ? Math.max(100, value) : DEFAULT_TIMEOUT_MS;
  return Math.max(fallback, MEASURED_LONG_TEST_TIMEOUTS_MS[file] || 0);
}

function runOne(root, file, options) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const output = { value: '', truncated: false };
    const groupIsolated = process.platform !== 'win32';
    const spawnChild = options.spawnChild || spawn;
    const child = spawnChild(process.execPath, [file], {
      cwd: root,
      env: {
        ...process.env,
        DEVRULES_TEST_SEED: options.testSeed,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: groupIsolated,
    });
    child.stdout?.on('data', (chunk) => appendBounded(output, chunk));
    child.stderr?.on('data', (chunk) => appendBounded(output, chunk));
    let timedOut = false;
    let interrupted = false;
    let interruptionSignal = '';
    let timeout;
    let killTimer;
    let stopRequested = false;
    let finalization;
    const removeSignalListeners = () => {
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
      process.removeListener('SIGHUP', onSighup);
    };
    const interrupt = (signal) => {
      if (finalization || stopRequested) return;
      stopRequested = true;
      interrupted = true;
      interruptionSignal = signal;
      clearTimeout(timeout);
      signalOwnedProcess(child, 'SIGTERM', groupIsolated);
      killTimer = setTimeout(() => signalOwnedProcess(child, 'SIGKILL', groupIsolated), 2000);
    };
    const onSigint = () => interrupt('SIGINT');
    const onSigterm = () => interrupt('SIGTERM');
    const onSighup = () => interrupt('SIGHUP');
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigterm);
    process.once('SIGHUP', onSighup);
    timeout = setTimeout(() => {
      if (finalization || stopRequested) return;
      stopRequested = true;
      timedOut = true;
      signalOwnedProcess(child, 'SIGTERM', groupIsolated);
      killTimer = setTimeout(() => signalOwnedProcess(child, 'SIGKILL', groupIsolated), 2000);
    }, options.timeoutMs);
    const finalize = ({ code = null, signal = null, spawnError = null } = {}) => {
      if (finalization) return finalization;
      finalization = (async () => {
        clearTimeout(timeout);
        clearTimeout(killTimer);
        removeSignalListeners();
        const mayHaveDescendants = Boolean(
          groupIsolated && child.pid && !spawnError && !timedOut && !interrupted
        );
        const naturallySettled = !mayHaveDescendants
          || !ownedGroupAlive(child.pid)
          || await waitForOwnedGroupExit(child.pid, GROUP_TERM_GRACE_MS);
        const descendantLeakDetected = mayHaveDescendants && !naturallySettled;
        const descendantProcesses = descendantLeakDetected
          ? ownedGroupProcessSnapshot(child.pid)
          : [];
        const groupCleanup = await cleanupOwnedGroup(child, groupIsolated);
        const passed = (
          !spawnError
          && code === 0
          && !timedOut
          && !interrupted
          && !descendantLeakDetected
          && groupCleanup.cleaned
        );
        const cleanupMessage = descendantLeakDetected
          ? `selftest left descendant processes in its owned process group; cleanup=${groupCleanup.cleaned ? 'complete' : 'incomplete'}`
          : interrupted
            ? `selftest interrupted by ${interruptionSignal}; owned process group cleanup=${groupCleanup.cleaned ? 'complete' : 'incomplete'}`
            : (!groupCleanup.cleaned ? 'selftest owned process group could not be fully cleaned' : '');
        resolve({
          file,
          timeoutMs: options.timeoutMs,
          status: passed ? 'pass' : 'fail',
          exitCode: code,
          signal,
          timedOut,
          interrupted,
          interruptionSignal,
          spawnErrorCode: spawnError?.code || '',
          processGroupIsolated: groupIsolated,
          descendantLeakDetected,
          descendantProcesses,
          groupCleanup,
          durationMs: Date.now() - startedAt,
          output: passed
            ? ''
            : [output.value.trim(), spawnError?.message, cleanupMessage].filter(Boolean).join('\n'),
          outputTruncated: output.truncated,
        });
      })();
      return finalization;
    };
    child.once('error', (error) => void finalize({ spawnError: error }));
    child.once('close', (code, signal) => void finalize({ code, signal }));
  });
}

export function mayDegradeImplicitAdmission(capacity) {
  return capacity?.supported === true
    && capacity.available === false
    && capacity.reason === 'process-inventory-unavailable'
    && ['EPERM', 'EACCES'].includes(String(capacity.errorCode || ''));
}

export async function runSelftests(options = {}) {
  if (options.suite && !['fast', 'full'].includes(options.suite)) throw new Error('selftest suite must be fast or full');
  if (options.scope && !['auto', 'source', 'project'].includes(options.scope)) throw new Error('selftest scope must be auto, source or project');
  const parsedConcurrency = Number(options.concurrency ?? 4);
  if (!Number.isInteger(parsedConcurrency) || parsedConcurrency < 1 || parsedConcurrency > 16) {
    throw new Error('selftest concurrency must be an integer from 1 to 16');
  }
  const concurrency = parsedConcurrency;
  const discovered = await discoverSelftests(options);
  const catalog = auditSelftestCatalog(discovered.files);
  let selectedFiles = discovered.files;
  let projectScope = options.scope || 'auto';
  if (projectScope === 'auto') {
    const manifest = await fs.readFile(path.join(discovered.root, 'manifest.json'), 'utf8')
      .then((value) => JSON.parse(value))
      .catch(() => null);
    projectScope = manifest?.system === 'devrules' ? 'project' : 'source';
  }
  let preflightSkipped = [];
  if (projectScope === 'project') {
    const projectSelection = await selectProjectSelftests(discovered.root, selectedFiles);
    selectedFiles = projectSelection.selected;
    preflightSkipped = projectSelection.skipped;
  }
  if (Array.isArray(options.files)) {
    // An explicit list (for example the release smoke set) must name tests
    // that exist; a silently shorter selection would overstate the evidence.
    const available = new Set(selectedFiles);
    const missing = options.files.filter((file) => !available.has(file));
    if (missing.length) throw new Error(`selftest files not found: ${missing.join(', ')}`);
    selectedFiles = [...new Set(options.files)].sort();
  }
  let affected = null;
  if (Array.isArray(options.changedFiles)) {
    affected = await selectAffectedSelftests(discovered.root, selectedFiles, options.changedFiles);
    selectedFiles = affected.files;
  }
  if (options.suite === 'fast') {
    selectedFiles = selectedFiles.filter((file) => selftestProfile(file).suite === 'fast');
  }
  const noExecutionRequired = discovered.files.length > 0 && affected?.requiresExecution === false;
  const selection = {
    status: selectedFiles.length > 0 || preflightSkipped.length > 0 ? 'selected' : noExecutionRequired ? 'not-required' : 'not-verified',
    reason: selectedFiles.length > 0 || preflightSkipped.length > 0 ? (affected?.reason || 'discovered-tests')
      : noExecutionRequired ? affected.reason : 'no-tests-selected',
  };
  const generativeSeed = normalizeGenerativeSeed(options.seed);
  const explicitTimeout = Number.isFinite(Number(options.timeoutMs));
  const timeoutMs = explicitTimeout
    ? Math.max(100, Number(options.timeoutMs))
    : DEFAULT_TIMEOUT_MS;
  if (options.list === true) {
    return {
      schemaVersion: 1,
      command: 'run-selftests',
      status: selection.status === 'not-verified' ? 'fail' : 'pass',
      mode: 'list',
      root: discovered.root,
      scope: projectScope,
      catalog,
      affected,
      selection,
      summary: { selected: selectedFiles.length + preflightSkipped.length, passed: 0, failed: 0, skipped: preflightSkipped.length, durationMs: 0 },
      tests: [
        ...preflightSkipped,
        ...selectedFiles.map((file) => ({ file, status: 'selected', profile: selftestProfile(file) })),
      ],
    };
  }
  const startedAt = Date.now();
  const executionFiles = seededShuffle(selectedFiles, generativeSeed.value);
  const tests = [...preflightSkipped];

  // Heavy-resource lanes are admitted with reservation by default.
  //
  // A test that claims more than one slot (a heavy suite reserves 2, a
  // benchmark or full-capacity suite reserves 4) can only start safely when the
  // device actually has process slots to spare. Requiring an operator to
  // remember a flag for that is a gate that is armed after the damage: the
  // recorded consequence was batches of false failures under load, and a
  // full-suite run that dragged down everything else in the same session. So
  // the check now runs by itself whenever the selection contains a heavy lane,
  // and a fast run of ordinary hermetic tests still pays nothing.
  //
  // The implicit gate permits one known sandbox limitation: the process
  // inventory command can be denied with EPERM/EACCES while the process limits
  // are readable. Other inspection failures remain blocking, as do measured
  // pressure and every failed explicit admission.
  const heavyLaneFiles = executionFiles.filter((file) => selftestProfile(file).weight > 1);
  const explicitCapacityRequest = options.checkProcessCapacity === true
    || typeof options.inspectProcessCapacity === 'function';
  const implicitCapacityRequest = !explicitCapacityRequest && heavyLaneFiles.length > 0;
  const processCapacityRequested = explicitCapacityRequest || implicitCapacityRequest;
  const capacityMode = explicitCapacityRequest
    ? 'explicit'
    : (implicitCapacityRequest ? 'implicit-heavy-lane' : 'not-requested');
  const capacityPolicy = explicitCapacityRequest ? 'fail-closed' : 'permission-limited';
  const inspectProcessCapacity = processCapacityRequested
    ? options.inspectProcessCapacity || createProcessSlotInspector({
      processSlotReserve: options.processSlotReserve,
      processSlotWarnPercent: options.processSlotWarnPercent,
    })
    : null;
  let processCapacity = {
    checked: false,
    supported: true,
    available: true,
    startAllowed: true,
    pressure: false,
    mode: capacityMode,
    policy: capacityPolicy,
    heavyLaneCount: heavyLaneFiles.length,
    degraded: false,
    reason: implicitCapacityRequest ? 'heavy-lane-admission-not-run' : 'not-requested',
  };
  let admissionBlocked = false;
  let processCapacityChecks = 0;
  if (executionFiles.length > 0 && inspectProcessCapacity) {
    processCapacityChecks += 1;
    try {
      processCapacity = { ...processCapacity, checked: true, ...await inspectProcessCapacity() };
    } catch {
      processCapacity = {
        ...processCapacity,
        checked: true,
        supported: true,
        available: false,
        startAllowed: false,
        pressure: true,
        reason: 'process-capacity-inspection-failed',
      };
    }
    const measuredPressure = processCapacity.available === true && processCapacity.startAllowed !== true;
    const couldNotMeasure = processCapacity.available !== true;
    if (measuredPressure) {
      admissionBlocked = true;
    } else if (explicitCapacityRequest && processCapacity.startAllowed !== true) {
      admissionBlocked = true;
    } else if (implicitCapacityRequest && couldNotMeasure) {
      if (mayDegradeImplicitAdmission(processCapacity)) {
        processCapacity = {
          ...processCapacity,
          degraded: true,
          startAllowed: true,
          pressure: false,
          reason: 'heavy-lane admission degraded (process inventory denied by host); running without reservation',
        };
      } else admissionBlocked = true;
    }
  }
  // Announce the decision before anything executes, so an operator reading a
  // stalled or blocked run learns why without having to reproduce it. This is
  // emitted through a callback rather than written here, so a library caller
  // chooses its own channel and tests can assert the decision directly.
  options.onDecision?.({
    selection: {
      reason: selection.reason,
      status: selection.status,
      selected: executionFiles.length,
    },
    admission: {
      mode: processCapacity.mode,
      policy: processCapacity.policy,
      heavyLaneCount: processCapacity.heavyLaneCount,
      checked: processCapacity.checked,
      startAllowed: processCapacity.startAllowed,
      degraded: processCapacity.degraded === true,
      reason: processCapacity.reason,
    },
    blocked: admissionBlocked,
  });
  if (!admissionBlocked) {
    const pending = [...executionFiles];
    const running = new Map();
    const activeKeys = new Set();
    let activeWeight = 0;
    let halted = false;
    const effectiveWeight = (profile) => Math.min(profile.weight, concurrency);
    const startEligible = () => {
      let started = false;
      while (!halted && running.size < concurrency) {
        const index = pending.findIndex((file) => {
          const profile = selftestProfile(file);
          return activeWeight + effectiveWeight(profile) <= concurrency
            && profile.exclusiveKeys.every((key) => !activeKeys.has(key));
        });
        if (index === -1) break;
        const [file] = pending.splice(index, 1);
        const profile = selftestProfile(file);
        const weight = effectiveWeight(profile);
        for (const key of profile.exclusiveKeys) activeKeys.add(key);
        activeWeight += weight;
        const token = Symbol(file);
        const promise = runOne(discovered.root, file, {
          timeoutMs: explicitTimeout ? timeoutMs : profile.timeoutMs,
          spawnChild: options.spawnChild,
          testSeed: `${generativeSeed.value}:${file}`,
        }).then((result) => ({ token, result: { ...result, profile } }));
        running.set(token, { promise, profile, weight });
        started = true;
      }
      return started;
    };
    startEligible();
    while (running.size) {
      const { token, result } = await Promise.race([...running.values()].map(({ promise }) => promise));
      const completed = running.get(token);
      running.delete(token);
      activeWeight -= completed.weight;
      for (const key of completed.profile.exclusiveKeys) activeKeys.delete(key);
      tests.push(result);
      options.onResult?.(result, tests.length, executionFiles.length + preflightSkipped.length);
      if (result.interrupted || result.groupCleanup?.cleaned === false || (result.status === 'fail' && options.failFast === true)) halted = true;
      startEligible();
    }
  }
  const failed = tests.filter((test) => test.status === 'fail').length;
  const executedCount = tests.filter((test) => test.status !== 'skipped').length;
  return {
    schemaVersion: 1,
    command: 'run-selftests',
    status: admissionBlocked ? 'blocked' : (failed > 0 || selection.status === 'not-verified' ? 'fail' : 'pass'),
    mode: 'run',
    root: discovered.root,
    scope: projectScope,
    suite: options.suite || 'full',
    concurrency,
    catalog,
    affected,
    selection,
    generative: {
      seed: generativeSeed,
      randomizedOrder: true,
      replayArguments: ['--seed', generativeSeed.value],
    },
    processCapacity,
    summary: {
      selected: executionFiles.length + preflightSkipped.length,
      executed: executedCount,
      passed: tests.filter((test) => test.status === 'pass').length,
      failed,
      skipped: tests.filter((test) => test.status === 'skipped').length,
      processCapacityChecks,
      heavyLaneCount: heavyLaneFiles.length,
      capacityDegraded: processCapacity.degraded === true,
      blockedBeforeSpawn: admissionBlocked ? 1 : 0,
      skippedAfterFailure: executionFiles.length - executedCount,
      durationMs: Date.now() - startedAt,
    },
    tests,
  };
}
