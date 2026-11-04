#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  captureWindowsResourceSnapshot,
  inspectWindowsResourcePressure,
  parseWindowsResourceCapture,
  stableWindowsResourceJson,
  summarizeWindowsResourceSamples,
  WINDOWS_RESOURCE_PRESSURE_POWERSHELL,
} from './devrules-lib/windows-resource-pressure.mjs';

const GIB = 1024 ** 3;

function fixture({
  freePhysicalMemory = 8 * 1024 * 1024,
  committedBytes = 20 * GIB,
  commitLimit = 32 * GIB,
  cActive = 35,
  cQueue = 0.2,
  cLatencySeconds = 0.005,
  dActive = 20,
  dQueue = 0.1,
  dLatencySeconds = 0.004,
  includeMetrics = true,
  includePhysical = true,
} = {}) {
  return {
    schemaVersion: 1,
    operatingSystem: [{
      TotalVisibleMemorySize: 32 * 1024 * 1024,
      FreePhysicalMemory: freePhysicalMemory,
    }],
    memory: [{ CommittedBytes: committedBytes, CommitLimit: commitLimit }],
    logicalDisks: [
      { DeviceID: 'C:', Name: 'C:', Size: 400 * GIB, FreeSpace: 200 * GIB },
      { DeviceID: 'D:', Name: 'D:', Size: 800 * GIB, FreeSpace: 400 * GIB },
    ],
    volumes: [
      { DeviceID: 'Volume-C', DriveLetter: 'C:', Name: 'C:\\' },
      { DeviceID: 'Volume-D', DriveLetter: 'D:', Name: 'D:\\' },
    ],
    partitions: [
      { DeviceID: 'Disk #0, Partition #1', Index: 1, DiskIndex: 0, PartitionNumber: 1 },
      { DeviceID: 'Disk #1, Partition #1', Index: 1, DiskIndex: 1, PartitionNumber: 1 },
    ],
    logicalToPartition: [
      {
        Antecedent: '\\\\.\\root\\cimv2:Win32_DiskPartition.DeviceID="Disk #0, Partition #1"',
        Dependent: '\\\\.\\root\\cimv2:Win32_LogicalDisk.DeviceID="C:"',
      },
      {
        Antecedent: '\\\\.\\root\\cimv2:Win32_DiskPartition.DeviceID="Disk #1, Partition #1"',
        Dependent: '\\\\.\\root\\cimv2:Win32_LogicalDisk.DeviceID="D:"',
      },
    ],
    physicalDisks: includePhysical
      ? [{ Index: 0, Model: 'System SSD', MediaType: 'SSD' }, { Index: 1, Model: 'External HDD', MediaType: 'HDD' }]
      : [],
    diskMetrics: includeMetrics ? [
      {
        Name: 'C:',
        PercentDiskTime: cActive,
        AvgDiskQueueLength: cQueue,
        AvgDiskSecPerTransfer: cLatencySeconds,
        DiskBytesPerSec: 8 * 1024 * 1024,
        DiskTransfersPerSec: 120,
      },
      {
        Name: 'D:',
        PercentDiskTime: dActive,
        AvgDiskQueueLength: dQueue,
        AvgDiskSecPerTransfer: dLatencySeconds,
        DiskBytesPerSec: 2 * 1024 * 1024,
        DiskTransfersPerSec: 40,
      },
    ] : [],
  };
}

const healthyJson = JSON.stringify(fixture());
const healthy = parseWindowsResourceCapture(healthyJson, { paths: ['C:\\Projects\\App', 'D:/Android/cache'] });
assert.equal(healthy.available, true, 'complete memory, mapping, and volume metrics should be available');
assert.deepEqual(healthy.pathVolumes.map((entry) => entry.volume), ['C:', 'D:']);
assert.deepEqual(healthy.pathVolumes.map((entry) => entry.physicalDiskIds), [['0'], ['1']]);
assert.equal(healthy.memory.totalBytes, 32 * GIB);
assert.equal(healthy.memory.availableBytes, 8 * GIB);
assert.equal(healthy.memory.availablePercent, 25);
assert.equal(healthy.memory.commitPercent, 62.5);
assert.equal(healthy.volumes.find((entry) => entry.volume === 'D:').latencyMs, 4);

const originalHealthy = structuredClone(healthy);
const wrongScope = summarizeWindowsResourceSamples([healthy], { paths: ['E:/Unobserved'] });
assert.equal(wrongScope.available, false, 'observations cannot authorize an unobserved requested path');
assert.equal(wrongScope.startAllowed, false);
assert.equal(wrongScope.pathVolumes[0].mapped, false);
assert.deepEqual(healthy, originalHealthy, 'scope rejection must not mutate captured samples');
const remapped = summarizeWindowsResourceSamples([
  parseWindowsResourceCapture(fixture({ dActive: 98 }), { paths: ['C:/Projects'] }),
], { paths: ['D:/New'], requestedSamples: 1 });
assert.equal(remapped.available, true, 'a captured complete volume can resolve a different requested path');
assert.equal(remapped.pressure, true, 'pressure must be evaluated for the new requested volume');
assert.equal(remapped.startAllowed, false);
assert.equal(remapped.pathVolumes[0].volume, 'D:');
const megabytes = fixture();
delete megabytes.operatingSystem[0].FreePhysicalMemory;
megabytes.memory[0].AvailableMBytes = 8192;
assert.equal(parseWindowsResourceCapture(megabytes).memory.availableBytes, 8 * GIB, 'AvailableMBytes is MiB, not KiB');
for (const invalid of [false, true, [], [12], {}]) {
  const malformed = fixture();
  for (const metric of malformed.diskMetrics) metric.PercentDiskTime = invalid;
  const parsed = parseWindowsResourceCapture(malformed);
  assert.equal(parsed.available, false, `malformed metric is unavailable: ${JSON.stringify(invalid)}`);
  assert.equal(summarizeWindowsResourceSamples([parsed]).startAllowed, false);
}
const numericStrings = fixture();
for (const metric of numericStrings.diskMetrics) metric.PercentDiskTime = String(metric.PercentDiskTime);
assert.equal(parseWindowsResourceCapture(numericStrings).available, true, 'CIM numeric strings remain supported');

const missingMetric = parseWindowsResourceCapture(JSON.stringify(fixture({ includeMetrics: false })), { paths: ['D:\\'] });
assert.equal(missingMetric.available, false, 'missing disk metrics must fail closed');
assert.equal(missingMetric.startAllowed, false);
assert(missingMetric.limitingSignals.includes('volume-metrics-unavailable'));

const missingMapping = parseWindowsResourceCapture(JSON.stringify(fixture({ includePhysical: false })), { paths: ['C:\\'] });
assert.equal(missingMapping.available, false, 'missing logical-to-physical evidence must fail closed');
assert(missingMapping.limitingSignals.includes('volume-physical-mapping-unavailable'));

const unsupported = await captureWindowsResourceSnapshot({ platform: 'darwin', paths: ['C:\\'] });
assert.equal(unsupported.available, false);
assert.equal(unsupported.startAllowed, false);
assert.equal(unsupported.reason, 'windows-resource-unsupported-platform');

let healthyCaptureCount = 0;
let healthyWaitCount = 0;
let healthyCall;
const healthyObservation = await inspectWindowsResourcePressure({
  platform: 'win32',
  paths: ['D:\\Android\\cache'],
  sampleCount: 5,
  sampleIntervalMs: 10_000,
  runCapture: async (command, args, options) => {
    healthyCaptureCount += 1;
    healthyCall = { command, args, options };
    return { ok: true, stdout: healthyJson };
  },
  wait: async () => { healthyWaitCount += 1; },
});
assert.equal(healthyCaptureCount, 1, 'a complete healthy sample must avoid unnecessary diagnostic captures');
assert.equal(healthyWaitCount, 0);
assert.equal(healthyObservation.available, true);
assert.equal(healthyObservation.startAllowed, true);
assert.equal(healthyObservation.samples.mode, 'healthy-fast-path');
assert.equal(healthyCall.command, 'powershell.exe');
assert.equal(healthyCall.options.windowsHide, true, 'PowerShell capture must hide non-interactive windows');
assert(healthyCall.args.includes('-NoProfile'));
assert(healthyCall.args.includes(WINDOWS_RESOURCE_PRESSURE_POWERSHELL));
assert.match(WINDOWS_RESOURCE_PRESSURE_POWERSHELL, /Win32_PerfFormattedData_PerfOS_Memory/);
assert.match(WINDOWS_RESOURCE_PRESSURE_POWERSHELL, /Win32_PerfFormattedData_PerfDisk_LogicalDisk/);

const pressureJson = JSON.stringify(fixture({
  freePhysicalMemory: 2 * 1024 * 1024,
  committedBytes: 31 * GIB,
  cActive: 98,
  cQueue: 4,
  cLatencySeconds: 0.2,
}));
let pressureCaptureCount = 0;
let pressureWaitCount = 0;
const pressureObservation = await inspectWindowsResourcePressure({
  platform: 'win32',
  paths: ['C:\\Projects\\App'],
  sampleCount: 3,
  sampleIntervalMs: 1,
  runCapture: async () => {
    pressureCaptureCount += 1;
    return { ok: true, stdout: pressureJson };
  },
  wait: async () => { pressureWaitCount += 1; },
});
assert.equal(pressureCaptureCount, 3, 'pressure candidates require sustained corroboration');
assert.equal(pressureWaitCount, 2);
assert.equal(pressureObservation.available, true);
assert.equal(pressureObservation.startAllowed, false);
assert.equal(pressureObservation.pressure, true);
assert.equal(pressureObservation.samples.mode, 'sustained');
assert(pressureObservation.limitingSignals.includes('sustained-windows-resource-pressure'));
assert(pressureObservation.limitingSignals.some((signal) => signal.startsWith('volume-')));

const unstable = summarizeWindowsResourceSamples([
  parseWindowsResourceCapture(pressureJson, { paths: ['C:\\'] }),
  healthy,
  healthy,
], { paths: ['C:\\'], requestedSamples: 3, sampleIntervalMs: 0 });
assert.equal(unstable.available, true);
assert.equal(unstable.pressure, false, 'one pressure sample is not sustained pressure');
assert.equal(unstable.startAllowed, false, 'unstable pressure evidence fails closed for admission');
assert.equal(unstable.reason, 'resource-pressure-not-sustained');

const unavailable = await inspectWindowsResourcePressure({
  platform: 'win32',
  paths: ['C:\\'],
  sampleCount: 2,
  sampleIntervalMs: 0,
  runCapture: async () => ({ ok: false, stderr: 'private details must not escape the adapter' }),
});
assert.equal(unavailable.available, false);
assert.equal(unavailable.startAllowed, false);
assert.equal(unavailable.reason, 'resource-evidence-unavailable');
assert(!JSON.stringify(unavailable).includes('private details'));

const stableA = stableWindowsResourceJson({ z: 1, a: { y: 2, x: 3 } });
const stableB = stableWindowsResourceJson({ a: { x: 3, y: 2 }, z: 1 });
assert.equal(stableA, stableB, 'stable JSON should canonicalize object key order');

process.stdout.write('windows resource pressure selftest: PASS\n');
