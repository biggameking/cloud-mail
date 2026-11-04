import os from 'node:os';
import { validateSamplingIntervalMs } from './sampling-interval.mjs';

import {
  parseMemoryPressureFreePercent,
  summarizeMemoryPressure,
} from './simulator-resource-policy.mjs';

const SIMULATOR_OWNER_UUID_PATTERN = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SIMULATOR_CONTROL_ACTION_PATTERN = /\b(?:boot|shutdown|erase|install|launch|terminate|openurl|push|io|spawn|clone|create|delete|rename|upgrade|status_bar|privacy|addmedia|diagnose|pair)\b/i;
const SIMULATOR_SYSTEM_HELPER_PATTERN = /(?:^|[\/\s])(?:SimulatorTrampoline|CoreSimulatorService|SimAudioProcessorService)(?:[\/\s]|$)/;
const SIMULATOR_DEVICE_PATH_PATTERN = /\/CoreSimulator\/Devices\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/gi;
const SIMULATOR_APP_CONTAINER_PATTERN = /\/CoreSimulator\/Devices\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/data\/Containers\/Bundle\/Application\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/gi;
const SIMULATOR_APP_PROCESS_PATTERN = /^[^\s]*\/CoreSimulator\/Devices\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/data\/Containers\/Bundle\/Application\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^\/\n]+\.app\/[^\/\n]+/i;
const SIMULATOR_CONTROLLER_EXECUTABLES = new Set(['xcodebuild', 'xctest', 'appium', 'maestro', 'idb', 'flutter', 'react-native']);

function uniqueStrings(values) {
  return [...new Set(values.filter((value) => typeof value === 'string' && value.length > 0))];
}

function executableName(value) {
  const first = String(value || '').trim().match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/);
  const token = first?.[1] || first?.[2] || first?.[3] || '';
  return token.replace(/^.*[\\/]/, '').replace(/\.(?:exe|cmd|bat)$/i, '').toLowerCase();
}

function leadingExecutableNames(value) {
  return String(value || '').trim().split(/\s+/).slice(0, 2).map(executableName);
}

export function simulatorDeviceFamily(device = {}) {
  const identifier = String(device.deviceTypeIdentifier || '');
  const name = String(device.name || '');
  if (/\.iPhone(?:-|$)/i.test(identifier) || /^iPhone(?:\s|$)/i.test(name)) return 'iphone';
  if (/\.iPad(?:-|$)/i.test(identifier) || /^iPad(?:\s|$)/i.test(name)) return 'ipad';
  return 'unknown';
}

function simulatorOwnerUdids(text, leases, { devicePathOnly = false } = {}) {
  const source = String(text || '');
  const knownUdids = Array.isArray(leases)
    ? leases.map((lease) => String(lease?.udid || '')).filter(Boolean)
    : [];
  const devicePathUdids = [...source.matchAll(SIMULATOR_DEVICE_PATH_PATTERN)].map(([, udid]) => udid.toUpperCase());
  const appContainerUdids = new Set([...source.matchAll(SIMULATOR_APP_CONTAINER_PATTERN)]
    .map(([, udid]) => udid.toUpperCase()));
  if (devicePathOnly) return uniqueStrings(devicePathUdids);
  const exactMatches = source.match(SIMULATOR_OWNER_UUID_PATTERN) || [];
  return uniqueStrings([
    ...devicePathUdids,
    ...exactMatches
      .map((value) => value.toUpperCase())
      .filter((value) => !appContainerUdids.has(value)),
    ...knownUdids
      .filter((udid) => source.toUpperCase().includes(udid.toUpperCase()))
      .map((udid) => udid.toUpperCase()),
  ]);
}

function simulatorOwnerMatches(command, args) {
  const text = `${command} ${args}`;
  if (SIMULATOR_SYSTEM_HELPER_PATTERN.test(text)) return false;
  // macOS `ps -axo comm=,args=` may truncate `comm` to the executable-name
  // column width while leaving the full executable path in `args`. Inspect
  // both fields independently so a live app under CoreSimulator is not lost
  // merely because its `comm` value is shortened (for example `/Users/.../L`).
  if (SIMULATOR_APP_PROCESS_PATTERN.test(command) || SIMULATOR_APP_PROCESS_PATTERN.test(args)) return true;
  const commandName = executableName(command);
  const argNames = leadingExecutableNames(args);
  if (SIMULATOR_CONTROLLER_EXECUTABLES.has(commandName)
    || SIMULATOR_CONTROLLER_EXECUTABLES.has(argNames[0])) return true;
  const directSimctl = commandName === 'simctl'
    || (commandName === 'xcrun' && argNames[0] === 'simctl')
    || (commandName === 'xcrun' && argNames[0] === 'xcrun' && argNames[1] === 'simctl');
  return directSimctl && SIMULATOR_CONTROL_ACTION_PATTERN.test(args);
}

function simulatorOwnerProject(udids, leases) {
  const normalizedUdids = new Set(udids.map((udid) => String(udid || '').toUpperCase()));
  const matches = (Array.isArray(leases) ? leases : []).filter((lease) => normalizedUdids.has(String(lease?.udid || '').toUpperCase()));
  const projectIds = uniqueStrings(matches.map((lease) => String(lease.projectId || '')));
  const taskIds = uniqueStrings(matches.map((lease) => String(lease.taskId || '')));
  return {
    projectId: projectIds.length === 1 ? projectIds[0] : '',
    projectIds,
    taskIds,
    scope: udids.length === 0 ? 'unknown' : projectIds.length === 1 ? 'project' : 'ambiguous',
  };
}

function parseWindowsMemorySamples(windowsSnapshot) {
  const availablePercent = Number(windowsSnapshot?.memory?.availablePercent);
  const commitPercent = Number(windowsSnapshot?.memory?.commitPercent);
  if (!Number.isFinite(availablePercent)) return null;
  // Windows 以可用内存百分比作为 free 样本; commit 超过 90% 视为同一采样周期的压力信号。
  return {
    freePercent: availablePercent,
    commitPercent: Number.isFinite(commitPercent) ? commitPercent : null,
  };
}

const SWAP_SIZE_UNIT_BYTES = { B: 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4, P: 1024 ** 5 };

export function parseSwapUsage(output) {
  const text = String(output || '');
  const fields = {};
  for (const key of ['total', 'used', 'free']) {
    const pattern = `(?:^|[ ,	,:])${key}[ ,	]*=[ ,	]*([0-9]+(?:[.][0-9]+)?)[ ,	]*([BKMGTP])?`;
    const match = text.match(new RegExp(pattern, 'i'));
    if (!match) continue;
    fields[key] = Number(match[1]) * (SWAP_SIZE_UNIT_BYTES[(match[2] || 'B').toUpperCase()] || 1);
  }
  if (!Number.isFinite(fields.total) || fields.total <= 0 || !Number.isFinite(fields.used) || fields.used < 0) return null;
  return {
    totalBytes: fields.total,
    usedBytes: fields.used,
    freeBytes: Math.max(0, fields.total - fields.used),
    usedPercent: Number(((fields.used / fields.total) * 100).toFixed(1)),
  };
}

export async function collectMemoryPressure({
  warningPercent = 15,
  sampleCount = 5,
  sampleIntervalMs = 30_000,
  criticalSwapUsagePercent = 90,
  explicitLagObserved = false,
  platform = process.platform,
  runCapture,
  inspectWindows = null,
  wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
} = {}) {
  validateSamplingIntervalMs(sampleIntervalMs);
  const totalBytes = os.totalmem();
  // On macOS, os.freemem() is the kernel's immediately-unused page count. It
  // excludes reclaimable/compressed memory and is therefore not the same thing
  // as the effective headroom reported by memory_pressure(1). Keep it as a
  // diagnostic, but never let it override a valid memory-pressure sample.
  const rawFreeBytes = os.freemem();
  const rawFreePercent = totalBytes > 0 ? (rawFreeBytes / totalBytes) * 100 : 0;
  const requestedSamples = Math.max(1, Math.floor(Number(sampleCount) || 1));
  const samples = [];
  const commitSamples = [];
  const swapUsedPercentSamples = [];
  let latestSwap = null;
  let samplingMode = 'unavailable';
  const observeSwap = async () => {
    if (platform !== 'darwin' || typeof runCapture !== 'function') return null;
    const result = await runCapture('/usr/sbin/sysctl', ['-n', 'vm.swapusage']);
    const parsed = result.ok ? parseSwapUsage(result.stdout) : null;
    if (parsed) {
      latestSwap = parsed;
      swapUsedPercentSamples.push(parsed.usedPercent);
    }
    return parsed;
  };
  if (platform === 'darwin' && typeof runCapture === 'function') {
    samplingMode = 'full';
    for (let index = 0; index < requestedSamples; index += 1) {
      const result = await runCapture('/usr/bin/memory_pressure', ['-Q']);
      const sample = result.ok ? parseMemoryPressureFreePercent(result.stdout) : null;
      samples.push(sample);
      const swap = await observeSwap();
      const swapCritical = swap !== null && swap.usedPercent >= criticalSwapUsagePercent;
      if (
        index === 0
        && Number.isFinite(sample)
        && sample > warningPercent
        && swapCritical !== true
        && explicitLagObserved !== true
      ) {
        samplingMode = 'healthy-fast-path';
        break;
      }
      if (index < requestedSamples - 1 && sampleIntervalMs > 0) await wait(sampleIntervalMs);
    }
  } else if (platform === 'win32') {
    // Windows: Node 的 os.freemem() 对应 GlobalMemoryStatusEx, 采样序列本身可靠;
    // PowerShell/CIM 快照仅作为 commit 百分比佐证, 磁盘映射缺失不应连坐内存数据。
    samplingMode = 'windows-native';
    for (let index = 0; index < requestedSamples; index += 1) {
      const freePercent = totalBytes > 0 ? (os.freemem() / totalBytes) * 100 : 0;
      samples.push(Number(freePercent.toFixed(2)));
      let commitPercent = null;
      if (typeof inspectWindows === 'function') {
        try {
          const snapshot = await inspectWindows({ platform, sampleCount: 1, sampleIntervalMs: 0, explicitLagObserved });
          const parsed = parseWindowsMemorySamples(snapshot);
          if (parsed !== null) commitPercent = parsed.commitPercent;
        } catch { /* commit 佐证失败不影响 free% 采样 */ }
      }
      if (commitPercent !== null) commitSamples.push(commitPercent);
      if (
        index === 0
        && freePercent > warningPercent
        && (commitPercent === null || commitPercent < 90)
        && explicitLagObserved !== true
      ) {
        samplingMode = 'healthy-fast-path';
        break;
      }
      if (index < requestedSamples - 1 && sampleIntervalMs > 0) await wait(sampleIntervalMs);
    }
  }
  const requiredSamples = samplingMode === 'healthy-fast-path' ? 1 : requestedSamples;
  const summary = summarizeMemoryPressure({
    samples,
    warningPercent,
    requiredSamples,
    explicitLagObserved,
    source: platform === 'darwin' ? 'memory_pressure -Q' : platform === 'win32' ? 'windows-cim' : 'unavailable',
  });
  // Windows commit 压力作为附加佐证: 即使 free% 采样不足, commit >= 90% 也确认压力。
  const commitPressure = platform === 'win32'
    && commitSamples.length >= Math.ceil(requestedSamples / 2)
    && commitSamples.every((value) => value >= 90);
  // Swap usage is historical allocation, not current pressure or current
  // launch headroom. Retain a sustained saturation observation for reports,
  // but never promote it to the hard pressure circuit breaker by itself.
  const swapSaturation = platform === 'darwin'
    && swapUsedPercentSamples.length >= Math.ceil(requestedSamples / 2)
    && swapUsedPercentSamples.every((value) => value >= criticalSwapUsagePercent);
  const pressure = summary.pressure || commitPressure;
  const validSamples = samples.filter((value) => Number.isFinite(value));
  const effectiveFreePercent = validSamples.length > 0
    ? validSamples[validSamples.length - 1]
    : rawFreePercent;
  const effectiveFreeBytes = totalBytes > 0
    ? totalBytes * effectiveFreePercent / 100
    : rawFreeBytes;
  const swapDiagnostic = swapSaturation
    ? `macOS swap saturation observed (${Math.round(Math.max(...swapUsedPercentSamples))}% swap used across ${swapUsedPercentSamples.length} samples); swap usage is diagnostic only and does not represent current memory pressure`
    : '';
  const reason = commitPressure
    ? `Windows commit pressure confirmed (${Math.round(Math.min(...commitSamples))}% commit, ${Math.round(Math.min(...samples))}% free)`
    : samplingMode === 'healthy-fast-path'
      ? `first memory-pressure sample is above ${warningPercent}%; sustained sampling was not triggered`
      : summary.reason;
  const cores = os.cpus().length;
  const load = os.loadavg();
  return {
    totalBytes,
    // `freeBytes`/`hostFreePercent` remain the effective values consumed by
    // callers. The raw os.freemem() observation is exposed separately so a
    // low raw page count cannot be mistaken for low allocatable headroom.
    freeBytes: Number(effectiveFreeBytes.toFixed(0)),
    hostFreePercent: Number(effectiveFreePercent.toFixed(1)),
    availableBytes: Number(effectiveFreeBytes.toFixed(0)),
    availablePercent: Number(effectiveFreePercent.toFixed(1)),
    rawFreeBytes,
    rawFreePercent: Number(rawFreePercent.toFixed(1)),
    ...summary,
    pressure,
    commitSamples,
    swap: {
      observed: latestSwap !== null,
      ...(latestSwap || { totalBytes: null, usedBytes: null, freeBytes: null, usedPercent: null }),
      usedPercentSamples: swapUsedPercentSamples,
      criticalThresholdPercent: criticalSwapUsagePercent,
      saturationConfirmed: swapSaturation,
    },
    diagnostics: {
      loadAverage: {
        oneMinute: Number(load[0].toFixed(2)),
        fiveMinute: Number(load[1].toFixed(2)),
        fifteenMinute: Number(load[2].toFixed(2)),
        coreCount: cores,
        oneMinutePerCore: cores > 0 ? Number((load[0] / cores).toFixed(2)) : null,
      },
      uptimeSeconds: os.uptime(),
    },
    requestedSamples,
    collectedSamples: samples.length,
    samplingMode,
    reason: swapDiagnostic ? `${reason}; ${swapDiagnostic}` : reason,
  };
}

export async function inspectSimulatorOwners({
  platform = process.platform,
  runCapture,
  currentPid = process.pid,
  inventory,
  leases = [],
} = {}) {
  const owners = [];
  if (platform !== 'darwin') return { available: true, owners, error: '' };
  let processes = inventory?.processes;
  if (inventory && inventory.available !== true) {
    return { available: false, owners, error: inventory.error || 'process inventory unavailable' };
  }
  if (!Array.isArray(processes)) {
    const result = await runCapture('pgrep', ['-alf', '.*']);
    if (!result.ok) return { available: false, owners, error: result.stderr || 'process inventory unavailable' };
    processes = [];
    const rawProcessLines = String(result.stdout || '').split('\n').filter((line) => line.trim().length > 0);
    if (rawProcessLines.length === 0) {
      return { available: false, owners, error: 'process inventory unavailable: empty pgrep response' };
    }
    for (const line of rawProcessLines) {
      const match = line.trim().match(/^(\d+)\s+(\S+)\s*(.*)$/);
      const pid = Number(match?.[1]);
      if (!match || !Number.isSafeInteger(pid) || pid <= 0) {
        return { available: false, owners: [], error: 'process inventory parse incomplete: malformed pgrep row' };
      }
      processes.push({ pid, name: match[2], args: match[3] });
    }
  }
  for (const processInfo of processes) {
    const pid = Number(processInfo.pid || 0);
    const command = String(processInfo.name || processInfo.command || '');
    const args = String(processInfo.args || processInfo.commandLine || '');
    const text = `${command} ${args}`;
    if (!pid || pid === currentPid || !simulatorOwnerMatches(command, args)) continue;
    if (text.includes('idle-resource-maintenance')) continue;
    const appProcess = SIMULATOR_APP_PROCESS_PATTERN.test(command) || SIMULATOR_APP_PROCESS_PATTERN.test(args);
    const udids = simulatorOwnerUdids(text, leases, { devicePathOnly: appProcess });
    owners.push({
      pid,
      command,
      args,
      udids,
      ...simulatorOwnerProject(udids, leases),
    });
  }
  return { available: true, owners, error: '' };
}

export async function listSimulators({ devDir, runCapture, homeDir = os.homedir() } = {}) {
  if (!devDir) return { available: false, devices: [], unavailable: 0 };
  const result = await runCapture('xcrun', ['simctl', 'list', 'devices', '-j'], { DEVELOPER_DIR: devDir });
  if (!result.ok) return { available: false, devices: [], unavailable: 0, error: result.stderr };
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    return { available: false, devices: [], unavailable: 0, error: 'failed to parse simctl JSON' };
  }
  const devices = [];
  let unavailable = 0;
  for (const [runtime, list] of Object.entries(parsed.devices || {})) {
    for (const device of list || []) {
      if (device.isAvailable === false) unavailable += 1;
      devices.push({
        udid: device.udid,
        name: device.name,
        deviceTypeIdentifier: device.deviceTypeIdentifier || '',
        deviceFamily: simulatorDeviceFamily(device),
        state: device.state,
        runtime,
        isAvailable: device.isAvailable !== false,
        dataPath: `${homeDir}/Library/Developer/CoreSimulator/Devices/${device.udid}`,
      });
    }
  }
  return { available: true, devices, unavailable };
}
