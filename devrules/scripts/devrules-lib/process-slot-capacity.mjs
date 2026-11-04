import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DEFAULT_PROCESS_SLOT_RESERVE = 128;
export const DEFAULT_PROCESS_SLOT_WARN_PERCENT = 15;

async function defaultRunCapture(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      maxBuffer: 4 * 1024 * 1024,
      timeout: 10_000,
      windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error.stdout || ''),
      stderr: String(error.stderr || ''),
      code: String(error.code || ''),
    };
  }
}

function positiveInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

function processInventory(stdout, uid) {
  let total = 0;
  let user = 0;
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const match = line.trim().match(/^(\d+)\s+(\d+)$/);
    if (!match) continue;
    total += 1;
    if (Number(match[1]) === uid) user += 1;
  }
  return { total, user };
}

function launchctlSoftLimit(stdout) {
  const fields = String(stdout || '').trim().split(/\s+/);
  if (fields[0] !== 'maxproc') return 0;
  return positiveInteger(fields[1]);
}

export function evaluateProcessSlotCapacity({
  totalProcessCount,
  userProcessCount,
  globalLimit,
  userLimit,
  processSlotReserve = DEFAULT_PROCESS_SLOT_RESERVE,
  processSlotWarnPercent = DEFAULT_PROCESS_SLOT_WARN_PERCENT,
}) {
  const globalRemaining = globalLimit - totalProcessCount;
  const userRemaining = userLimit - userProcessCount;
  const globalReserve = Math.max(processSlotReserve, Math.ceil(globalLimit * processSlotWarnPercent / 100));
  const userReserve = Math.max(processSlotReserve, Math.ceil(userLimit * processSlotWarnPercent / 100));
  const globalStartAllowed = globalRemaining > globalReserve;
  const userStartAllowed = userRemaining > userReserve;
  const startAllowed = globalStartAllowed && userStartAllowed;
  const limitingScope = (userRemaining / userLimit) <= (globalRemaining / globalLimit) ? 'user' : 'global';
  return {
    supported: true,
    available: true,
    startAllowed,
    pressure: !startAllowed,
    reason: startAllowed ? 'capacity-available' : `${limitingScope}-process-slot-reserve-reached`,
    limitingScope,
    totalProcessCount,
    userProcessCount,
    globalLimit,
    userLimit,
    globalRemaining,
    userRemaining,
    globalReserve,
    userReserve,
    processSlotReserve,
    processSlotWarnPercent,
  };
}

export async function inspectProcessSlotCapacity(options = {}) {
  const platform = options.platform || process.platform;
  if (platform !== 'darwin') {
    return {
      supported: false,
      available: true,
      startAllowed: true,
      pressure: false,
      reason: 'unsupported-platform',
      platform,
    };
  }

  const uid = Number.isInteger(options.uid) ? options.uid : process.getuid?.();
  if (!Number.isInteger(uid)) {
    return {
      supported: true,
      available: false,
      startAllowed: false,
      pressure: true,
      reason: 'user-identity-unavailable',
      platform,
    };
  }

  const runCapture = options.runCapture || defaultRunCapture;
  let limits = options.limits;
  if (!limits) {
    const sysctl = await runCapture('/usr/sbin/sysctl', ['-n', 'kern.maxproc', 'kern.maxprocperuid']);
    if (!sysctl.ok) {
      return {
        supported: true,
        available: false,
        startAllowed: false,
        pressure: true,
        reason: 'process-limits-unavailable',
        errorCode: String(sysctl.code || ''),
        platform,
      };
    }
    const values = String(sysctl.stdout || '').trim().split(/\s+/).map(positiveInteger);
    const globalLimit = values[0] || 0;
    const configuredUserLimit = values[1] || 0;
    if (!globalLimit || !configuredUserLimit) {
      return {
        supported: true,
        available: false,
        startAllowed: false,
        pressure: true,
        reason: 'invalid-process-limits',
        platform,
      };
    }
    const launchctl = await runCapture('/bin/launchctl', ['limit', 'maxproc']);
    const softUserLimit = launchctl.ok ? launchctlSoftLimit(launchctl.stdout) : 0;
    limits = {
      globalLimit,
      configuredUserLimit,
      userLimit: softUserLimit ? Math.min(configuredUserLimit, softUserLimit) : configuredUserLimit,
      launchctlSoftUserLimit: softUserLimit || null,
    };
  }

  let counts;
  if (options.inventory?.available === true
    && Number.isInteger(options.inventory.totalProcessCount)
    && Number.isInteger(options.inventory.userProcessCounts?.[uid])) {
    counts = { total: options.inventory.totalProcessCount, user: options.inventory.userProcessCounts[uid] };
  } else if (options.inventory?.available === true && Array.isArray(options.inventory.processes) && options.inventory.processes.every(p => Number.isInteger(p.uid))) {
    counts = { total: options.inventory.processes.length, user: options.inventory.processes.filter(p => p.uid === uid).length };
  } else {
    const inventory = await runCapture('/bin/ps', ['-A', '-o', 'uid=', '-o', 'pid=']);
    if (!inventory.ok) {
      return {
        supported: true,
        available: false,
        startAllowed: false,
        pressure: true,
        reason: 'process-inventory-unavailable',
        errorCode: String(inventory.code || ''),
        platform,
        ...limits,
      };
    }
    counts = processInventory(inventory.stdout, uid);
  }
  return {
    platform,
    configuredUserLimit: limits.configuredUserLimit,
    launchctlSoftUserLimit: limits.launchctlSoftUserLimit,
    ...evaluateProcessSlotCapacity({
      totalProcessCount: counts.total,
      userProcessCount: counts.user,
      globalLimit: limits.globalLimit,
      userLimit: limits.userLimit,
      processSlotReserve: options.processSlotReserve,
      processSlotWarnPercent: options.processSlotWarnPercent,
    }),
  };
}

export function createProcessSlotInspector(options = {}) {
  let cachedLimits = options.limits || null;
  return async () => {
    const result = await inspectProcessSlotCapacity({ ...options, limits: cachedLimits });
    if (result.available && result.supported && !cachedLimits) {
      cachedLimits = {
        globalLimit: result.globalLimit,
        configuredUserLimit: result.configuredUserLimit,
        userLimit: result.userLimit,
        launchctlSoftUserLimit: result.launchctlSoftUserLimit,
      };
    }
    return result;
  };
}
