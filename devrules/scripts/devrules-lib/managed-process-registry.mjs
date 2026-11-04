import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { nativeProcessStartMs } from './native-process-time.mjs';
import { nonEmpty, validManagedRegistry, sameManagedProcessIdentity, validManagedAction,
  managedTimingError, classifyManagedProcess } from './managed-process-identity.mjs';
import { inspectManagedProcesses, admitManagedInventory } from './managed-process-inventory.mjs';
export { MANAGED_PROCESS_STATES, classifyManagedProcess } from './managed-process-identity.mjs';
export { inspectManagedProcesses, createManagedProcessInventoryReader } from './managed-process-inventory.mjs';
const SCHEMA_VERSION = 1;
const DEFAULT_HEARTBEAT_TTL_MINUTES = 60;
const DEFAULT_ORPHAN_GRACE_MINUTES = 120;
const DAY_MS = 24 * 60 * 60 * 1000;

export function defaultManagedProcessFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'managed-processes.json');
}

function emptyRegistry() {
  return { schemaVersion: SCHEMA_VERSION, updatedAt: '', processes: [] };
}

export async function readManagedProcessRegistry({ filePath = defaultManagedProcessFile() } = {}) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { available: false, filePath, registry: emptyRegistry(), error: 'managed process registry must be a regular file' };
    }
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (!validManagedRegistry(parsed)) {
      return { available: false, filePath, registry: emptyRegistry(), error: 'managed process registry schema is invalid' };
    }
    return { available: true, filePath, registry: parsed, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') return { available: true, filePath, registry: emptyRegistry(), error: '' };
    return { available: false, filePath, registry: emptyRegistry(), error: error.message || String(error) };
  }
}

function requireRecordIdentity(input) {
  for (const key of ['projectId', 'taskId']) {
    if (!nonEmpty(input[key])) throw new Error(`${key} is required`);
  }
  if (!Number.isSafeInteger(Number(input.pid)) || Number(input.pid) < 2) throw new Error('pid must be a valid process id');
}

function requireClaimIdentity(input) {
  requireRecordIdentity(input);
  for (const key of ['processGroupId', 'parentPid']) {
    if (!Number.isSafeInteger(Number(input[key])) || Number(input[key]) < (key === 'parentPid' ? 0 : 2)) {
      throw new Error(`${key} must be a valid process id`);
    }
  }
  for (const key of ['name', 'commandKind']) {
    if (!nonEmpty(input[key])) throw new Error(`${key} is required`);
  }
  if (Number(input.parentPid) === Number(input.pid)) throw new Error('parentPid cannot equal pid');
  if (!Number.isFinite(nativeProcessStartMs(input.processStartTime))) throw new Error('native process start identity is required');
}

function recordForIdentity(registry, input) {
  return registry.processes.find((record) => (
    record.projectId === input.projectId
      && record.taskId === input.taskId
      && record.pid === Number(input.pid)
  ));
}

export function planManagedProcessMutation(registry, command, input, now = new Date()) {
  if (!validManagedRegistry(registry)) throw new Error('managed process registry schema is invalid');
  requireRecordIdentity(input);
  const timestamp = now.toISOString();
  const current = recordForIdentity(registry, input);
  if (command === 'process-claim') {
    requireClaimIdentity(input);
    const next = {
      schemaVersion: SCHEMA_VERSION,
      projectId: input.projectId,
      taskId: input.taskId,
      pid: Number(input.pid),
      processGroupId: Number(input.processGroupId),
      parentPid: Number(input.parentPid),
      name: path.win32.basename(String(input.name)),
      cwd: nonEmpty(input.cwd) ? path.resolve(input.cwd) : '',
      startTime: nonEmpty(input.processStartTime) ? input.processStartTime : '',
      commandKind: input.commandKind,
      orphanPolicy: ['release-only', 'parent-exit'].includes(input.orphanPolicy) ? input.orphanPolicy : 'release-only',
      claimedAt: current?.claimedAt || timestamp,
      lastHeartbeatAt: timestamp,
      releasedAt: '',
    };
    const conflicts = registry.processes.find((record) => (
      record.pid === next.pid && (record.projectId !== next.projectId || record.taskId !== next.taskId)
    ));
    if (conflicts) return { status: 'blocked', reason: `PID ${next.pid} is already registered by another task`, registry };
    return {
      status: 'planned',
      reason: current ? 'managed process heartbeat refreshed during claim' : 'new exact process registration',
      registry: { ...registry, updatedAt: timestamp, processes: [...registry.processes.filter((record) => record !== current), next] },
      process: next,
    };
  }
  if (!current) return { status: 'blocked', reason: 'no exact managed process registration exists', registry };
  if (command === 'process-heartbeat') {
    const next = { ...current, lastHeartbeatAt: timestamp, releasedAt: '' };
    return {
      status: 'planned',
      reason: 'managed process heartbeat refreshed',
      registry: { ...registry, updatedAt: timestamp, processes: registry.processes.map((record) => record === current ? next : record) },
      process: next,
    };
  }
  if (command === 'process-release') {
    const next = { ...current, lastHeartbeatAt: timestamp, releasedAt: timestamp };
    return {
      status: 'planned',
      reason: 'managed process explicitly released; orphan grace starts now',
      registry: { ...registry, updatedAt: timestamp, processes: registry.processes.map((record) => record === current ? next : record) },
      process: next,
    };
  }
  throw new Error(`unsupported managed process command: ${command}`);
}

export async function planManagedProcessCleanup({
  filePath = defaultManagedProcessFile(),
  inventory,
  getInventory,
  nowMs = Date.now(),
  orphanGraceMinutes = DEFAULT_ORPHAN_GRACE_MINUTES,
  heartbeatTtlMinutes = DEFAULT_HEARTBEAT_TTL_MINUTES,
} = {}) {
  const timingError = managedTimingError({ nowMs, orphanGraceMinutes, heartbeatTtlMinutes });
  if (timingError) return { available: false, filePath, error: timingError, actions: [], states: {} };
  const loaded = await readManagedProcessRegistry({ filePath });
  if (!loaded.available) return { available: false, filePath, error: loaded.error, actions: [], states: {} };
  if (loaded.registry.processes.length === 0) {
    return { available: true, filePath, error: '', registryCount: 0, states: {}, actions: [] };
  }
  const currentInventory = inventory || await (getInventory ? getInventory() : inspectManagedProcesses());
  const admission = admitManagedInventory(currentInventory);
  if (!admission.safe) return { available: false, filePath, error: admission.error, actions: [], states: {} };
  const byPid = admission.byPid;
  const states = {};
  const actions = [];
  for (const record of loaded.registry.processes) {
    const process = byPid.get(record.pid);
    const parentAlive = byPid.has(record.parentPid) || (process?.parentPid > 1 && byPid.has(process.parentPid));
    const classification = classifyManagedProcess(record, process, {
      nowMs,
      orphanGraceMinutes,
      heartbeatTtlMinutes,
      parentAlive,
    });
    states[record.pid] = { projectId: record.projectId, taskId: record.taskId, state: classification.state, reason: classification.reason };
    if (classification.state !== 'PROVEN_ORPHAN') continue;
    if (record.processGroupId !== record.pid || process.processGroupId !== process.pid) {
      states[record.pid].state = 'UNKNOWN';
      states[record.pid].reason = 'process is not the exact process-group leader; termination is blocked';
      continue;
    }
    actions.push({
      kind: 'managedProcess.terminate',
      pid: record.pid,
      processGroupId: record.processGroupId,
      projectId: record.projectId,
      taskId: record.taskId,
      commandKind: record.commandKind,
      observedProcess: process,
      reason: classification.reason,
    });
  }
  return {
    available: true,
    filePath,
    error: '',
    registryCount: loaded.registry.processes.length,
    states,
    actions,
  };
}

export async function applyManagedProcessTermination(action, {
  filePath = defaultManagedProcessFile(),
  inventory,
  getInventory = inspectManagedProcesses,
  nowMs = Date.now(),
  orphanGraceMinutes = DEFAULT_ORPHAN_GRACE_MINUTES,
  heartbeatTtlMinutes = DEFAULT_HEARTBEAT_TTL_MINUTES,
  terminate = (pid) => process.kill(pid, 'SIGTERM'),
} = {}) {
  if (!validManagedAction(action)) return { ...action, applied: false, deferred: true, detail: 'invalid managed-process action or missing planned native identity' };
  const timingError = managedTimingError({ nowMs, orphanGraceMinutes, heartbeatTtlMinutes });
  if (timingError) return { ...action, applied: false, deferred: true, detail: timingError };
  const current = await planManagedProcessCleanup({
    filePath,
    // Capture first, then read the registry so a heartbeat during capture protects the process.
    inventory: inventory || await getInventory(),
    nowMs,
    orphanGraceMinutes,
    heartbeatTtlMinutes,
  });
  const match = current.actions.find((item) => item.pid === action.pid && item.projectId === action.projectId && item.taskId === action.taskId
    && item.processGroupId === action.processGroupId && sameManagedProcessIdentity(action.observedProcess, item.observedProcess));
  if (!match) return { ...action, applied: false, deferred: true, detail: 'apply-time exact managed-process safety check failed' };
  try {
    await terminate(match.pid);
    return { ...action, applied: true, detail: 'SIGTERM sent to exact managed process-group leader; next pass verifies exit' };
  } catch (error) {
    if (error?.code === 'ESRCH') return { ...action, applied: true, detail: 'managed process already exited' };
    return { ...action, applied: false, detail: error.message || String(error) };
  }
}

const LOCK_STALE_MS = 5 * 60 * 1000;

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

async function tryReclaimStaleLock(lockPath) {
  let content;
  try {
    content = await fs.readFile(lockPath, 'utf8');
  } catch {
    return false;
  }
  const lockPid = Number.parseInt(content.trim(), 10);
  if (Number.isInteger(lockPid) && lockPid > 1) {
    if (isProcessAlive(lockPid)) return false;
  } else {
    const stat = await fs.stat(lockPath).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs < LOCK_STALE_MS) return false;
  }
  await fs.rm(lockPath, { force: true }).catch(() => {});
  return true;
}

async function withRegistryLock(filePath, operation) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const lockPath = `${filePath}.lock`;
  try {
    await fs.writeFile(lockPath, `${process.pid}\n`, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    const reclaimed = await tryReclaimStaleLock(lockPath);
    if (!reclaimed) throw new Error(`managed process registry is locked: ${lockPath}`);
    await fs.writeFile(lockPath, `${process.pid}\n`, { flag: 'wx', mode: 0o600 });
  }
  try {
    return await operation();
  } finally {
    await fs.rm(lockPath, { force: true }).catch(() => {});
  }
}

async function writeRegistryUnlocked(filePath, registry) {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(registry, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tempPath, filePath);
  } finally {
    await fs.rm(tempPath, { force: true }).catch(() => {});
  }
}

export async function runManagedProcessCommand({
  command,
  apply = false,
  filePath = defaultManagedProcessFile(),
  projectId = '',
  taskId = '',
  pid = 0,
  processGroupId = 0,
  parentPid = 0,
  name = '',
  cwd = '',
  commandKind = '',
  orphanPolicy = 'release-only',
  processStartTime = '',
  now = new Date(),
} = {}) {
  const current = await readManagedProcessRegistry({ filePath });
  if (!current.available) return { command, status: 'fail', applied: false, filePath, error: current.error, processes: [] };
  if (command === 'process-status') {
    return { command, status: 'report', applied: false, filePath, processes: current.registry.processes };
  }
  let planned;
  if (command === 'process-claim' && !nonEmpty(processStartTime)) {
    const inventory = await inspectManagedProcesses();
    const observed = inventory.available ? inventory.processes.find((item) => item.pid === Number(pid)) : null;
    if (!observed) return { command, status: 'fail', applied: false, filePath, error: 'exact process identity is unavailable; claim was not recorded', processes: current.registry.processes };
    processStartTime = observed.startTime || '';
  }
  try {
    planned = planManagedProcessMutation(current.registry, command, {
      projectId, taskId, pid, processGroupId, parentPid, name, cwd, commandKind, orphanPolicy, processStartTime,
    }, now);
  } catch (error) {
    return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), processes: current.registry.processes };
  }
  if (planned.status === 'blocked') return { command, status: 'fail', applied: false, filePath, error: planned.reason, processes: current.registry.processes };
  if (!apply) return { command, status: 'dry-run', applied: false, filePath, reason: planned.reason, process: planned.process, processes: current.registry.processes };
  try {
    return await withRegistryLock(filePath, async () => {
      const fresh = await readManagedProcessRegistry({ filePath });
      if (!fresh.available) throw new Error(fresh.error);
      const freshPlan = planManagedProcessMutation(fresh.registry, command, {
        projectId, taskId, pid, processGroupId, parentPid, name, cwd, commandKind, orphanPolicy, processStartTime,
      }, now);
      if (freshPlan.status === 'blocked') throw new Error(freshPlan.reason);
      await writeRegistryUnlocked(filePath, freshPlan.registry);
      return { command, status: 'pass', applied: true, filePath, reason: freshPlan.reason, process: freshPlan.process, processes: freshPlan.registry.processes };
    });
  } catch (error) {
    return { command, status: 'fail', applied: false, filePath, error: error.message || String(error), processes: current.registry.processes };
  }
}

export function renderManagedProcessResult(result) {
  const lines = [
    `Managed process ${result.command}: ${(result.status || 'report').toUpperCase()}`,
    `Registry: ${result.filePath || 'unknown'}`,
    `Processes: ${(result.processes || []).length}`,
  ];
  if (result.reason) lines.push(result.reason);
  if (result.error) lines.push(`Error: ${result.error}`);
  if (!result.applied && result.status === 'dry-run') lines.push('Dry-run only; pass --apply to mutate the device-local process registry.');
  return lines.join('\n');
}

export const MANAGED_PROCESS_DEFAULTS = Object.freeze({
  heartbeatTtlMinutes: DEFAULT_HEARTBEAT_TTL_MINUTES,
  orphanGraceMinutes: DEFAULT_ORPHAN_GRACE_MINUTES,
  maxAgeDaysForRegistryReporting: 30,
  dayMs: DAY_MS,
});
