import { finiteNumber, rounded, asArray, normalizeWindowsPath, unavailableSnapshot, mapPathToVolume, parseWindowsResourceCapture } from './windows-resource-capture-parser.mjs';
export { parseWindowsResourceCapture } from './windows-resource-capture-parser.mjs';
import { validateSamplingIntervalMs } from './sampling-interval.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const POWERSHELL = 'powershell.exe';
const DEFAULT_SAMPLE_COUNT = 5;
const DEFAULT_SAMPLE_INTERVAL_MS = 1_000;

/**
 * Windows resource pressure policy.
 *
 * These values are observation/admission defaults, not universal hardware
 * limits. Callers may provide a device-local policy after collecting a healthy
 * baseline. A single healthy sample may take the cheap path; a pressure
 * candidate is always corroborated by the requested sustained window.
 */
export const DEFAULT_WINDOWS_RESOURCE_PRESSURE_POLICY = Object.freeze({
  sampleCount: DEFAULT_SAMPLE_COUNT,
  sampleIntervalMs: DEFAULT_SAMPLE_INTERVAL_MS,
  memoryAvailableWarnPercent: 15,
  memoryCommitWarnPercent: 90,
  volumeActiveTimeWarnPercent: 90,
  volumeQueueWarnLength: 2,
  volumeLatencyWarnMs: 100,
});

const POWERSHELL_CAPTURE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
function Read-CimRows([string]$ClassName, [string]$Namespace = 'root/cimv2') {
  try { @(Get-CimInstance -ClassName $ClassName -Namespace $Namespace -ErrorAction Stop) } catch { @() }
}
function Select-Fields($Rows, [string[]]$Names) {
  @($Rows | ForEach-Object {
    $row = [ordered]@{}
    foreach ($name in $Names) { $row[$name] = $_.$name }
    [pscustomobject]$row
  })
}

$osRows = Read-CimRows 'Win32_OperatingSystem'
$memoryRows = Read-CimRows 'Win32_PerfFormattedData_PerfOS_Memory'
$logicalRows = Read-CimRows 'Win32_LogicalDisk'
$volumeRows = Read-CimRows 'Win32_Volume'
$partitionRows = Read-CimRows 'Win32_DiskPartition'
$logicalToPartitionRows = Read-CimRows 'Win32_LogicalDiskToPartition'
$physicalRows = Read-CimRows 'Win32_DiskDrive'
$metricRows = Read-CimRows 'Win32_PerfFormattedData_PerfDisk_LogicalDisk'

[pscustomobject]@{
  schemaVersion = 1
  operatingSystem = @(Select-Fields ($osRows | Where-Object { $_.PSObject.Properties['TotalVisibleMemorySize'] }) @(
    'TotalVisibleMemorySize', 'FreePhysicalMemory', 'TotalVirtualMemorySize', 'FreeVirtualMemory'))
  memory = @(Select-Fields $memoryRows @(
    'CommittedBytes', 'CommitLimit', 'PercentCommittedBytesInUse', 'AvailableBytes', 'CacheBytes'))
  logicalDisks = @(Select-Fields ($logicalRows | Where-Object { $_.DriveType -eq 3 -or $_.DriveType -eq $null }) @(
    'DeviceID', 'Name', 'Size', 'FreeSpace'))
  volumes = @(Select-Fields ($volumeRows | Where-Object { $_.DriveType -eq 3 -or $_.DriveType -eq $null }) @(
    'DeviceID', 'Name', 'DriveLetter', 'Capacity', 'FreeSpace'))
  partitions = @(Select-Fields $partitionRows @(
    'DeviceID', 'Name', 'Index', 'DiskIndex', 'PartitionNumber', 'Size'))
  logicalToPartition = @($logicalToPartitionRows | ForEach-Object {
    [pscustomobject]@{
      Antecedent = [string]$_.Antecedent
      Dependent = [string]$_.Dependent
      LogicalDisk = [string]$_.LogicalDisk
      Partition = [string]$_.Partition
      DeviceID = [string]$_.DeviceID
      DiskIndex = $_.DiskIndex
      PartitionNumber = $_.PartitionNumber
    }
  })
  physicalDisks = @(Select-Fields $physicalRows @(
    'Index', 'DeviceID', 'Model', 'MediaType', 'InterfaceType', 'Size'))
  diskMetrics = @(Select-Fields ($metricRows | Where-Object { $_.Name -ne '_Total' }) @(
    'Name', 'InstanceName', 'PercentDiskTime', 'AvgDiskQueueLength', 'CurrentDiskQueueLength',
    'AvgDiskSecPerTransfer', 'DiskBytesPerSec', 'DiskTransfersPerSec'))
} | ConvertTo-Json -Compress -Depth 8
`;

const DEFAULT_RUN_OPTIONS = Object.freeze({
  windowsHide: true,
  timeout: 30_000,
  maxBuffer: 8 * 1024 * 1024,
  killSignal: 'SIGTERM',
});

async function defaultRunCapture(command, args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      ...DEFAULT_RUN_OPTIONS,
      ...options,
      windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error?.stdout || ''),
      stderr: String(error?.stderr || error?.message || ''),
    };
  }
}

/** Capture one Windows memory, volume, physical mapping, and disk sample. */
export async function captureWindowsResourceSnapshot({
  paths = [],
  platform = process.platform,
  runCapture = defaultRunCapture,
} = {}) {
  if (platform !== 'win32') return unavailableSnapshot('windows-resource-unsupported-platform');
  if (typeof runCapture !== 'function') return unavailableSnapshot('windows-resource-capture-unavailable');
  let result;
  try {
    result = await runCapture(POWERSHELL, [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      POWERSHELL_CAPTURE_SCRIPT,
    ], { windowsHide: true, timeout: 30_000, maxBuffer: 8 * 1024 * 1024 });
  } catch {
    return unavailableSnapshot('resource-capture-command-failed');
  }
  if (!result || result.ok !== true) return unavailableSnapshot('resource-capture-command-failed');
  return parseWindowsResourceCapture(result.stdout, { paths });
}

function normalizedPolicy(options = {}) {
  const number = (value, fallback, minimum = 0) => {
    const parsed = finiteNumber(value);
    return parsed !== null && parsed >= minimum ? parsed : fallback;
  };
  return {
    sampleCount: Math.max(1, Math.floor(number(options.sampleCount, DEFAULT_SAMPLE_COUNT, 1))),
    sampleIntervalMs: Math.floor(validateSamplingIntervalMs(options.sampleIntervalMs ?? DEFAULT_SAMPLE_INTERVAL_MS)),
    memoryAvailableWarnPercent: Math.min(100, number(options.memoryAvailableWarnPercent, DEFAULT_WINDOWS_RESOURCE_PRESSURE_POLICY.memoryAvailableWarnPercent)),
    memoryCommitWarnPercent: Math.min(100, number(options.memoryCommitWarnPercent, DEFAULT_WINDOWS_RESOURCE_PRESSURE_POLICY.memoryCommitWarnPercent)),
    volumeActiveTimeWarnPercent: Math.min(100, number(options.volumeActiveTimeWarnPercent, DEFAULT_WINDOWS_RESOURCE_PRESSURE_POLICY.volumeActiveTimeWarnPercent)),
    volumeQueueWarnLength: number(options.volumeQueueWarnLength, DEFAULT_WINDOWS_RESOURCE_PRESSURE_POLICY.volumeQueueWarnLength),
    volumeLatencyWarnMs: number(options.volumeLatencyWarnMs, DEFAULT_WINDOWS_RESOURCE_PRESSURE_POLICY.volumeLatencyWarnMs),
  };
}

function evaluateSamplePressure(sample, policy) {
  const limitingSignals = [];
  if (!sample?.available) return { pressure: false, limitingSignals: ['resource-evidence-unavailable'] };
  if (sample.memory.availablePercent !== null && sample.memory.availablePercent <= policy.memoryAvailableWarnPercent) {
    limitingSignals.push('memory-available-pressure');
  }
  if (sample.memory.commitPercent !== null && sample.memory.commitPercent >= policy.memoryCommitWarnPercent) {
    limitingSignals.push('memory-commit-pressure');
  }
  const scopedVolumes = sample.pathVolumes.length > 0
    ? [...new Set(sample.pathVolumes.map((entry) => entry.volume).filter(Boolean))]
      .map((volume) => sample.volumes.find((entry) => entry.volume === volume))
      .filter(Boolean)
    : sample.volumes;
  for (const volume of scopedVolumes) {
    if (volume.activeTimePercent >= policy.volumeActiveTimeWarnPercent) limitingSignals.push(`volume-active-time:${volume.volume}`);
    if (volume.queueLength >= policy.volumeQueueWarnLength) limitingSignals.push(`volume-queue:${volume.volume}`);
    if (volume.latencyMs >= policy.volumeLatencyWarnMs) limitingSignals.push(`volume-latency:${volume.volume}`);
  }
  return { pressure: limitingSignals.length > 0, limitingSignals };
}

function aggregateMemory(samples) {
  const values = (key, mode = 'min') => {
    const numbers = samples.map((sample) => finiteNumber(sample.memory?.[key])).filter((value) => value !== null);
    if (numbers.length === 0) return null;
    return rounded(mode === 'max' ? Math.max(...numbers) : Math.min(...numbers), 2);
  };
  const latest = samples[samples.length - 1]?.memory || {};
  return {
    available: samples.length > 0 && samples.every((sample) => sample.memory?.available === true),
    totalBytes: latest.totalBytes ?? null,
    availableBytes: values('availableBytes', 'min'),
    availablePercent: values('availablePercent', 'min'),
    commitBytes: values('commitBytes', 'max'),
    commitLimitBytes: values('commitLimitBytes', 'min'),
    commitPercent: values('commitPercent', 'max'),
    source: 'windows-cim-sustained',
  };
}

function aggregateVolumes(samples) {
  const allVolumes = new Set(samples.flatMap((sample) => sample.volumes.map((volume) => volume.volume)));
  return [...allVolumes].sort().map((volumeName) => {
    const rows = samples.map((sample) => sample.volumes.find((entry) => entry.volume === volumeName)).filter(Boolean);
    const max = (key) => {
      const values = rows.map((row) => finiteNumber(row[key])).filter((value) => value !== null);
      return values.length > 0 ? rounded(Math.max(...values), key === 'queueLength' ? 3 : 2) : null;
    };
    const latest = rows[rows.length - 1] || {};
    return {
      volume: volumeName,
      physicalDiskIds: latest.physicalDiskIds || [],
      activeTimePercent: max('activeTimePercent'),
      queueLength: max('queueLength'),
      latencyMs: max('latencyMs'),
      throughputBytesPerSec: max('throughputBytesPerSec'),
      iops: max('iops'),
      metricsAvailable: rows.length === samples.length && rows.every((row) => row.metricsAvailable === true),
      mappingAvailable: rows.length === samples.length && rows.every((row) => row.mappingAvailable === true),
      available: rows.length === samples.length && rows.every((row) => row.available === true),
    };
  });
}

/** Summarize snapshots; admission remains closed until evidence is complete. */
export function summarizeWindowsResourceSamples(samples = [], options = {}) {
  const policy = normalizedPolicy(options);
  const requestedPaths = [...new Set(asArray(options.paths).map(normalizeWindowsPath).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  // Re-evaluate requested paths against the captured volume evidence. A new
  // path needs a verified mapping, and its volume pressure must be considered.
  if (requestedPaths.length) samples = samples.map((sample) => {
    if (sample?.available !== true) return sample;
    const pathVolumes = requestedPaths.map((requestedPath) => mapPathToVolume(requestedPath, sample.volumes));
    const available = pathVolumes.every((entry) => entry?.mapped === true && entry.available === true);
    return { ...sample, available, pathVolumes };
  });
  const requestedSamples = Math.max(1, Math.floor(finiteNumber(options.requestedSamples) || policy.sampleCount));
  const validSamples = samples.filter((sample) => sample?.available === true);
  const enoughSamples = validSamples.length >= requestedSamples;
  const latest = validSamples[validSamples.length - 1] || samples[samples.length - 1] || unavailableSnapshot('resource-evidence-unavailable');
  const samplePressure = samples.map((sample) => evaluateSamplePressure(sample, policy));
  const pressureEvidence = samplePressure.filter((entry) => entry.pressure);
  const allComplete = enoughSamples && samples.slice(-requestedSamples).every((sample) => sample?.available === true);
  const sustainedPressure = allComplete && samplePressure.slice(-requestedSamples).every((entry) => entry.pressure === true);
  const unstablePressure = allComplete && !sustainedPressure && samplePressure.slice(-requestedSamples).some((entry) => entry.pressure === true);
  const explicitLagObserved = options.explicitLagObserved === true;
  const fastPath = samples.length === 1
    && latest.available === true
    && !samplePressure[0]?.pressure
    && explicitLagObserved !== true;
  const reliable = fastPath ? true : allComplete;
  const pressure = sustainedPressure;
  const limitingSignals = [];
  if (!reliable) limitingSignals.push('resource-evidence-unavailable');
  if (pressure) {
    limitingSignals.push('sustained-windows-resource-pressure');
    limitingSignals.push(...samplePressure.slice(-requestedSamples).flatMap((entry) => entry.limitingSignals));
  }
  if (unstablePressure) limitingSignals.push('resource-pressure-not-sustained');
  if (explicitLagObserved) limitingSignals.push('explicit-lag-observed');
  const uniqueSignals = [...new Set(limitingSignals)];
  let reason = 'resource-capacity-available';
  if (!reliable) reason = uniqueSignals[0] || 'resource-evidence-unavailable';
  else if (pressure) reason = 'sustained-windows-resource-pressure';
  else if (unstablePressure) reason = 'resource-pressure-not-sustained';
  else if (explicitLagObserved) reason = 'explicit-lag-observed';
  const pathVolumes = requestedPaths.map((requestedPath) => {
    const source = latest.pathVolumes.find((entry) => entry.path === requestedPath);
    return source || { path: requestedPath, volume: '', physicalDiskIds: [], mapped: false, available: false };
  });
  const output = {
    available: reliable,
    startAllowed: reliable && !pressure && !unstablePressure && !explicitLagObserved,
    pressure,
    reason,
    limitingSignals: uniqueSignals,
    memory: aggregateMemory(validSamples),
    volumes: aggregateVolumes(validSamples),
    pathVolumes,
    samples: {
      requested: requestedSamples,
      collected: samples.length,
      valid: validSamples.length,
      required: requestedSamples,
      reliable,
      sustained: allComplete,
      mode: fastPath ? 'healthy-fast-path' : 'sustained',
      pressureSamples: pressureEvidence.length,
    },
    policy,
  };
  return output;
}

/** Collect one or a sustained sequence of Windows resource samples. */
export async function inspectWindowsResourcePressure({
  paths = [],
  sampleCount,
  sampleIntervalMs,
  explicitLagObserved = false,
  platform = process.platform,
  runCapture = defaultRunCapture,
  wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  ...policyOptions
} = {}) {
  const policy = normalizedPolicy({ ...policyOptions, sampleCount, sampleIntervalMs });
  const samples = [];
  for (let index = 0; index < policy.sampleCount; index += 1) {
    const sample = await captureWindowsResourceSnapshot({ paths, platform, runCapture });
    samples.push(sample);
    const pressure = evaluateSamplePressure(sample, policy);
    if (index === 0 && sample.available === true && !pressure.pressure && explicitLagObserved !== true) break;
    if (index < policy.sampleCount - 1 && policy.sampleIntervalMs > 0) await wait(policy.sampleIntervalMs);
  }
  return summarizeWindowsResourceSamples(samples, {
    ...policy,
    paths,
    requestedSamples: policy.sampleCount,
    explicitLagObserved,
  });
}

/** Stable JSON for callers that persist or compare observations. */
export function stableWindowsResourceJson(value) {
  const sortValue = (input) => {
    if (Array.isArray(input)) return input.map(sortValue);
    if (!input || typeof input !== 'object') return input;
    return Object.fromEntries(Object.keys(input).sort().map((key) => [key, sortValue(input[key])]));
  };
  return JSON.stringify(sortValue(value));
}

export { POWERSHELL_CAPTURE_SCRIPT as WINDOWS_RESOURCE_PRESSURE_POWERSHELL };
