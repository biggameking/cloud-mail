#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  classifySimulatorDevices,
  evaluateSimulatorAppIdleGrace,
  parseMemoryPressureFreePercent,
  selectSimulatorCoordinationRequest,
  selectSimulatorShutdowns,
  summarizeMemoryPressure,
  validateSimulatorShutdown,
} from './devrules-lib/simulator-resource-policy.mjs';
import { collectMemoryPressure, inspectSimulatorOwners } from './devrules-lib/simulator-runtime.mjs';
import { revalidateSimulatorQuit } from './devrules-lib/simulator-maintenance.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOUR_MS = 60 * 60 * 1000;
const NOW_MS = 24 * HOUR_MS;

function devices(count) {
  return Array.from({ length: count }, (_, index) => ({
    udid: `UDID-${index + 1}`,
    name: `Project ${index + 1}`,
    state: 'Booted',
    isAvailable: true,
    dataMtime: (index + 1) * 1000,
  }));
}

function options(overrides = {}) {
  const leases = Array.from({ length: 5 }, (_, index) => ({
    projectId: `project-${index + 1}`,
    taskId: `task-${index + 1}`,
    udid: `UDID-${index + 1}`,
    claimedAt: new Date(index * HOUR_MS).toISOString(),
    lastHeartbeatAt: new Date(NOW_MS - 10 * HOUR_MS).toISOString(),
    releasedAt: new Date(NOW_MS - (index + 5) * HOUR_MS).toISOString(),
  }));
  return {
    softBootedTarget: 3,
    pressureConfirmed: true,
    owners: [],
    ownerInventoryAvailable: true,
    leases,
    leaseRegistryAvailable: true,
    reuseGraceMinutes: 60,
    leaseHeartbeatTtlMinutes: 60,
    nowMs: NOW_MS,
    ...overrides,
  };
}

assert.equal(parseMemoryPressureFreePercent('System-wide memory free percentage: 47%'), 47);
assert.equal(parseMemoryPressureFreePercent('unrecognized output'), null);
assert.equal(summarizeMemoryPressure({ samples: [12, 11, 10, 9, 8], warningPercent: 15 }).pressure, true);
assert.equal(summarizeMemoryPressure({ samples: [12, 11, 20, 19, 18], warningPercent: 15 }).pressure, false);
assert.equal(summarizeMemoryPressure({ samples: [1], warningPercent: 15 }).reliable, false);
assert.equal(summarizeMemoryPressure({ explicitLagObserved: true }).pressure, false, 'lag without reliable pressure evidence is report-only');
assert.equal(summarizeMemoryPressure({ samples: [20, 20, 12, 11, 10], warningPercent: 15, explicitLagObserved: true }).pressure, true);
assert.equal(summarizeMemoryPressure({ samples: [20, 20, 20, 20, 10], warningPercent: 15, explicitLagObserved: true }).pressure, false);

let healthyMemoryCaptureCount = 0;
let healthySwapCaptureCount = 0;
let healthyWaitCount = 0;
const healthySample = await collectMemoryPressure({
  warningPercent: 15,
  sampleCount: 5,
  sampleIntervalMs: 30_000,
  platform: 'darwin',
  runCapture: async (command) => {
    if (command === '/usr/sbin/sysctl') {
      healthySwapCaptureCount += 1;
      return { ok: true, stdout: 'total = 2.00G  used = 100.00M  free = 1.90G' };
    }
    healthyMemoryCaptureCount += 1;
    return { ok: true, stdout: 'System-wide memory free percentage: 40%' };
  },
  wait: async () => {
    healthyWaitCount += 1;
  },
});
assert.equal(healthySample.pressure, false);
assert.equal(healthySample.samplingMode, 'healthy-fast-path');
assert.equal(healthySample.requestedSamples, 5);
assert.equal(healthySample.collectedSamples, 1);
assert.equal(healthyMemoryCaptureCount, 1, 'a healthy first sample must not create four more memory-pressure processes');
assert.equal(healthySwapCaptureCount, 1, 'the healthy sample must receive one bounded swap corroboration');
assert.equal(healthyWaitCount, 0, 'a healthy first sample must not wait through the sustained-pressure window');

let pressureMemoryCaptureCount = 0;
let pressureSwapCaptureCount = 0;
const sampledPressure = await collectMemoryPressure({
  warningPercent: 15,
  sampleCount: 5,
  sampleIntervalMs: 0,
  platform: 'darwin',
  runCapture: async (command) => {
    if (command === '/usr/sbin/sysctl') {
      pressureSwapCaptureCount += 1;
      return { ok: true, stdout: 'total = 2.00G  used = 100.00M  free = 1.90G' };
    }
    pressureMemoryCaptureCount += 1;
    return { ok: true, stdout: 'System-wide memory free percentage: 10%' };
  },
});
assert.equal(sampledPressure.pressure, true);
assert.equal(sampledPressure.samplingMode, 'full');
assert.equal(pressureMemoryCaptureCount, 5, 'a possible pressure sample must still receive sustained corroboration');
assert.equal(pressureSwapCaptureCount, 5, 'each pressure sample must receive bounded swap corroboration');
const unavailableOwners = await inspectSimulatorOwners({
  platform: 'darwin',
  runCapture: async () => ({ ok: false, stderr: 'denied' }),
});
assert.equal(unavailableOwners.available, false, 'owner inspection failure must remain distinguishable from zero owners');
const windowsOwners = await inspectSimulatorOwners({
  platform: 'win32',
  runCapture: async () => { throw new Error('Windows must not invoke the POSIX owner fallback'); },
});
assert.equal(windowsOwners.available, true, 'the POSIX fallback must not change the non-macOS owner contract');
assert.deepEqual(windowsOwners.owners, []);
const incompleteOwners = await inspectSimulatorOwners({
  platform: 'darwin',
  runCapture: async () => ({ ok: true, stdout: 'unparseable synthetic pgrep row\n' }),
});
assert.equal(incompleteOwners.available, false, 'a successful pgrep with an unparseable row is not a complete owner inventory');
assert.deepEqual(incompleteOwners.owners, [], 'an incomplete pgrep response must not expose a partial owner set');
const emptyOwnerInventory = await inspectSimulatorOwners({
  platform: 'darwin', runCapture: async () => ({ ok: true, stdout: '' }),
});
assert.equal(emptyOwnerInventory.available, false, 'an empty successful pgrep response is not a complete owner inventory');
assert.deepEqual(emptyOwnerInventory.owners, []);
const partialOwners = await inspectSimulatorOwners({
  platform: 'darwin',
  runCapture: async () => ({ ok: true,
    stdout: '123 /Applications/Simulator.app/Contents/MacOS/Simulator\nunparseable synthetic pgrep row\n' }),
});
assert.equal(partialOwners.available, false, 'a valid owner followed by an unparseable row must fail closed');
assert.deepEqual(partialOwners.owners, [], 'partial owner rows must not authorize a safe-shutdown decision');
const reusedOwners = await inspectSimulatorOwners({
  platform: 'darwin',
  inventory: {
    available: true,
    error: '',
    processes: [{ pid: 42, name: '/usr/bin/xcodebuild', args: 'test -destination id=UDID-1' }],
  },
  leases: [{ projectId: 'sample-project', taskId: 'task-1', udid: 'UDID-1' }],
  runCapture: async () => {
    throw new Error('a supplied maintenance-pass inventory must prevent a duplicate pgrep');
  },
});
assert.equal(reusedOwners.available, true);
assert.equal(reusedOwners.owners.length, 1);
assert.deepEqual(reusedOwners.owners[0].udids, ['UDID-1']);
assert.equal(reusedOwners.owners[0].projectId, 'sample-project');
const systemSimulatorProcesses = await inspectSimulatorOwners({
  platform: 'darwin',
  inventory: {
    available: true,
    error: '',
    processes: [
      { pid: 43, name: '/Library/Developer/PrivateFrameworks/CoreSimulator.framework/SimulatorTrampoline.xpc/Contents/MacOS/SimulatorTrampoline', args: '' },
      { pid: 44, name: '/Library/Developer/CoreSimulator.framework/CoreSimulatorService', args: '' },
      { pid: 45, name: '/Library/Developer/CoreSimulator.framework/SimAudioProcessorService', args: '' },
      { pid: 46, name: '/usr/bin/xcrun', args: 'simctl list devices -j' },
    ],
  },
});
assert.equal(systemSimulatorProcesses.owners.length, 0, 'system Simulator helpers and read-only simctl inventory are not project owners');

const caseVariantProject = classifySimulatorDevices(devices(1), options({
  projectId: 'PROJECT-1',
  owners: [{ udids: ['UDID-1'], projectId: 'project-1', taskId: 'task-1' }],
}));
assert.equal(caseVariantProject.length, 1);
assert.equal(caseVariantProject[0].leaseState, 'ACTIVE', 'project identity matching must be case-insensitive at resource-policy boundaries');

const incidentalControllerMention = await inspectSimulatorOwners({
  platform: 'darwin',
  inventory: {
    available: true,
    error: '',
    processes: [{
      pid: 51,
      name: '/bin/bash',
      args: '/bin/bash -c sleep 240; pgrep -x xcodebuild; pgrep -x simctl',
    }],
  },
});
assert.equal(incidentalControllerMention.owners.length, 0, 'controller names inside an unrelated shell script must not become Simulator ownership evidence');

const simulatorAppUdid = 'DA22D50A-35B3-4EFC-96AB-2E9F241A8129';
const simulatorAppContainerUuid = '1C23F3B6-4B6E-4B49-8B44-4C18E2E0E9B1';
const unrelatedProcessUuid = 'B9DCE7D0-694D-4D1A-BB9B-C3375C60983B';
const simulatorAppBinary = `/Users/test/Library/Developer/CoreSimulator/Devices/${simulatorAppUdid}/data/Containers/Bundle/Application/${simulatorAppContainerUuid}/Fixture Realm.app/Fixture Realm`;
const mappedAppProcess = await inspectSimulatorOwners({
  platform: 'darwin',
  inventory: {
    available: true,
    error: '',
    processes: [{ pid: 47, name: simulatorAppBinary, args: `-FIXTURE_UI_FIDELITY ${unrelatedProcessUuid}` }],
  },
  leases: [{ projectId: 'fixturerealm', taskId: 'task-a', udid: simulatorAppUdid }],
  runCapture: async () => {
    throw new Error('a supplied app-process inventory must prevent a duplicate pgrep');
  },
});
assert.equal(mappedAppProcess.owners.length, 1, 'a live CoreSimulator app process is ownership evidence');
assert.deepEqual(mappedAppProcess.owners[0].udids, [simulatorAppUdid], 'only the device UUID is an owner target');
assert.equal(mappedAppProcess.owners[0].projectId, 'fixturerealm', 'a matching lease scopes the app owner to its project');
assert.deepEqual(mappedAppProcess.owners[0].taskIds, ['task-a']);

const truncatedCommAppProcess = await inspectSimulatorOwners({
  platform: 'darwin',
  inventory: {
    available: true,
    error: '',
    // `ps -axo comm=,args=` truncates long executable paths in `comm`, while
    // `args` still begins with the complete live executable path.
    processes: [{ pid: 50, name: '/Users/test/Library/Developer/Core', args: `${simulatorAppBinary} -FIXTURE_UI_FIDELITY` }],
  },
  leases: [{ projectId: 'fixturerealm', taskId: 'task-a', udid: simulatorAppUdid }],
});
assert.equal(truncatedCommAppProcess.owners.length, 1, 'a truncated comm field must not hide a live CoreSimulator app process');
assert.deepEqual(truncatedCommAppProcess.owners[0].udids, [simulatorAppUdid], 'a truncated comm field still resolves the exact Simulator device');
assert.equal(truncatedCommAppProcess.owners[0].projectId, 'fixturerealm', 'a truncated comm field still preserves project lease mapping');

const unresolvedAppProcess = await inspectSimulatorOwners({
  platform: 'darwin',
  inventory: {
    available: true,
    error: '',
    processes: [{ pid: 48, name: simulatorAppBinary, args: '' }],
  },
  leases: [],
});
assert.equal(unresolvedAppProcess.owners.length, 1, 'an unmapped live app process remains visible');
assert.equal(unresolvedAppProcess.owners[0].projectId, '', 'an unmapped app process is never assigned to a project');
assert.equal(unresolvedAppProcess.owners[0].scope, 'ambiguous', 'an unmapped app process remains unresolved for fail-closed policy');

const appPathArgumentOnly = await inspectSimulatorOwners({
  platform: 'darwin',
  inventory: {
    available: true,
    error: '',
    // `args` is the full command line, so the unrelated executable remains
    // the first token and the app path is only a later argument.
    processes: [{ pid: 49, name: '/usr/bin/printf', args: `/usr/bin/printf ${simulatorAppBinary}` }],
  },
  leases: [{ projectId: 'fixturerealm', taskId: 'task-a', udid: simulatorAppUdid }],
});
assert.equal(appPathArgumentOnly.owners.length, 0, 'an app path in unrelated process arguments is not live-app ownership evidence');

const quitRun = async (command, args) => {
  if (command === 'xcrun') return { ok: true, stdout: JSON.stringify({ devices: { runtime: [] } }), stderr: '' };
  if (command === 'ps') return { ok: true, stdout: '', stderr: '' };
  if (command === 'pgrep') return { ok: true, stdout: '123 /usr/libexec/launchd\n', stderr: '' };
  return { ok: false, stdout: '', stderr: 'unexpected command' };
};
const inactiveLeaseRegistry = async () => ({
  available: true,
  registry: { leases: [{ ...options().leases[0], releasedAt: new Date(NOW_MS - 12 * HOUR_MS).toISOString() }] },
});
const malformedQuit = await revalidateSimulatorQuit({
  devDir: '/Xcode', nowMs: NOW_MS, readLeaseRegistry: inactiveLeaseRegistry,
  runCapture: async (command) => {
    if (command === 'xcrun') return { ok: true, stdout: JSON.stringify({ devices: { runtime: [] } }), stderr: '' };
    if (command === 'pgrep') return { ok: true, stdout: 'unparseable synthetic pgrep row\n', stderr: '' };
    return { ok: false, stdout: '', stderr: 'unexpected command' };
  },
});
assert.equal(malformedQuit.safe, false, 'an incomplete owner inventory must prevent Simulator.app shutdown');
assert.match(malformedQuit.reason, /owner inventory is unavailable/);
assert.equal((await revalidateSimulatorQuit({
  devDir: '/Xcode', runCapture: quitRun, nowMs: NOW_MS, readLeaseRegistry: inactiveLeaseRegistry,
})).safe, true);
assert.equal((await revalidateSimulatorQuit({
  devDir: '/Xcode', runCapture: quitRun, nowMs: NOW_MS,
  readLeaseRegistry: async () => ({
    available: true,
    registry: { leases: [{ ...options().leases[0], releasedAt: new Date(NOW_MS - 30 * 60_000).toISOString() }] },
  }),
})).safe, false, 'recent managed activity must block Simulator.app quit');
const protectedIdle = evaluateSimulatorAppIdleGrace([
  { projectId: 'fixturerealm', taskId: 'task-a', udid: 'UDID-A', state: 'ACTIVE', releasedAt: '' },
], { leaseRegistryAvailable: true, nowMs: NOW_MS });
assert.equal(protectedIdle.safe, false);
assert.deepEqual(protectedIdle.protectedLeases, [{
  projectId: 'fixturerealm', taskId: 'task-a', udid: 'UDID-A', state: 'ACTIVE',
}], 'idle protection must expose the exact lease instead of only reporting a generic occupied state');
assert.match(protectedIdle.reason, /fixturerealm\/task-a UDID-A \[ACTIVE\]/);
const bootedQuit = await revalidateSimulatorQuit({
  devDir: '/Xcode',
  runCapture: async (command, args) => command === 'xcrun'
    ? { ok: true, stdout: JSON.stringify({ devices: { runtime: [{ udid: 'NEW', name: 'New', state: 'Booted', isAvailable: true }] } }), stderr: '' }
    : quitRun(command, args),
  nowMs: NOW_MS,
  readLeaseRegistry: inactiveLeaseRegistry,
});
assert.equal(bootedQuit.safe, false, 'a device booted after planning must block Simulator.app quit');

assert.deepEqual(selectSimulatorShutdowns(devices(3), options()), [], 'three active devices are within the soft target');
assert.deepEqual(selectSimulatorShutdowns(devices(4), options({ pressureConfirmed: false })), [], 'count alone must never trigger shutdown');
assert.deepEqual(selectSimulatorShutdowns(devices(4), options({ ownerInventoryAvailable: false })), [], 'unknown ownership must fail closed');
assert.deepEqual(selectSimulatorShutdowns(devices(4), options({ leaseRegistryAvailable: false })), [], 'unknown leases must fail closed');
assert.deepEqual(
  selectSimulatorShutdowns(devices(4), options({ owners: [{ args: 'xcodebuild -destination name=Unknown' }] })),
  [],
  'an unresolved controller must protect every device',
);

const oneCandidate = selectSimulatorShutdowns(devices(5), options());
assert.equal(oneCandidate.length, 1, 'one pressure pass may reclaim at most one simulator');
assert.equal(oneCandidate[0].udid, 'UDID-5', 'the longest-idle eligible simulator is selected');

const recentlyReleased = options().leases.map((lease) => ({
  ...lease,
  releasedAt: new Date(NOW_MS - 30 * 60_000).toISOString(),
}));
assert(classifySimulatorDevices(devices(4), options({ leases: recentlyReleased }))
  .every((device) => device.leaseState === 'REUSE_GRACE'));
assert.deepEqual(selectSimulatorShutdowns(devices(4), options({ leases: recentlyReleased })), [],
  'an explicit release inside the reuse grace must not authorize shutdown');
assert.equal(selectSimulatorCoordinationRequest(devices(4), options({ leases: recentlyReleased })), null,
  'reuse grace must be waited out instead of bypassed with a release request to another project');

const contestedOldest = selectSimulatorShutdowns(devices(4), options({
  owners: [{ args: 'xcodebuild test -destination id=UDID-4' }],
}));
assert.equal(contestedOldest[0].udid, 'UDID-3', 'an owned longest-idle simulator must never be selected');
const staleLeases = options().leases.map((lease) => ({ ...lease, releasedAt: '', lastHeartbeatAt: new Date(NOW_MS - 10 * HOUR_MS).toISOString() }));
const unresolvedControllerState = classifySimulatorDevices(devices(1), options({
  leases: staleLeases,
  owners: [{ args: 'xcodebuild test -destination name=Unknown' }],
}))[0];
assert.equal(unresolvedControllerState.leaseState, 'UNKNOWN', 'an unscoped controller must not be reported as an active owner of every device');
assert.match(unresolvedControllerState.stateReason, /exact target cannot be established/i);
const caseVariantDeviceState = classifySimulatorDevices([{ ...devices(1)[0], udid: 'udid-1' }], options({
  leases: options().leases.map((lease) => ({ ...lease, releasedAt: '' })),
  owners: [{ udids: ['UDID-1'] }],
}))[0];
assert.equal(caseVariantDeviceState.leaseState, 'ACTIVE', 'exact owner matching must be case-insensitive for machine UDIDs');
const projectScopedOwner = selectSimulatorShutdowns(devices(5), options({
  projectId: 'project-1',
  softBootedTarget: 0,
  owners: [{ args: 'xcodebuild test -destination id=UDID-5', udids: ['UDID-5'], projectId: 'project-5' }],
}));
assert.equal(projectScopedOwner[0].udid, 'UDID-1', 'a project-scoped pass must only select that project\'s exact UDID');
const projectScopedCandidate = selectSimulatorShutdowns(devices(5), options({
  projectId: 'project-1',
  softBootedTarget: 0,
}))[0];

const activeLeases = options().leases.map((lease) => ({ ...lease, releasedAt: '', lastHeartbeatAt: new Date(NOW_MS - 30 * 60_000).toISOString() }));
const classified = classifySimulatorDevices(devices(4), options({ leases: activeLeases }));
assert(classified.every((device) => device.leaseState === 'ACTIVE'));
const coordination = selectSimulatorCoordinationRequest(devices(4), options({ leases: activeLeases }));
assert.equal(coordination.taskId, 'task-1');
assert.match(coordination.authority, /never stop or interrupt/);
const manualLeases = activeLeases.map((lease, index) => index === 0 ? {
  ...lease,
  manualReservedUntil: new Date(NOW_MS + HOUR_MS).toISOString(),
  reclaimAfterManualReservation: true,
} : lease);
assert.equal(classifySimulatorDevices(devices(4), options({ leases: manualLeases }))[0].leaseState, 'MANUAL_RESERVED');
const expiredManualLeases = activeLeases.map((lease, index) => index === 0 ? {
  ...lease,
  manualReservedUntil: new Date(NOW_MS - 30 * 60_000).toISOString(),
  reclaimAfterManualReservation: true,
} : lease);
assert.equal(classifySimulatorDevices(devices(4), options({ leases: expiredManualLeases }))[0].leaseState, 'REUSE_GRACE');
assert.equal(classifySimulatorDevices(devices(4), options({
  leases: expiredManualLeases,
  nowMs: NOW_MS + HOUR_MS,
}))[0].leaseState, 'PROVEN_INACTIVE');

assert.equal(evaluateSimulatorAppIdleGrace([], { leaseRegistryAvailable: true, nowMs: NOW_MS }).safe, false);
const oldReleasedLeases = options().leases.map((lease) => ({
  ...lease,
  releasedAt: new Date(NOW_MS - 12 * HOUR_MS).toISOString(),
}));
assert.equal(evaluateSimulatorAppIdleGrace(oldReleasedLeases, {
  leaseRegistryAvailable: true,
  nowMs: NOW_MS,
  activityTimestampsMs: [NOW_MS - 30 * 60_000],
}).safe, false, 'recent device-tree activity restarts the Simulator.app idle grace');

assert.equal(validateSimulatorShutdown(oneCandidate[0], devices(5), options()).safe, true);
assert.equal(validateSimulatorShutdown(oneCandidate[0], devices(3), options()).safe, false);
assert.equal(validateSimulatorShutdown(oneCandidate[0], devices(5), options({ pressureConfirmed: false })).safe, false);
assert.equal(validateSimulatorShutdown(oneCandidate[0], devices(5), options({ leases: activeLeases })).safe, false, 'a renewed task lease blocks apply');
assert.equal(validateSimulatorShutdown(oneCandidate[0], devices(5), options({ leases: recentlyReleased })).safe, false,
  'a newer release inside reuse grace blocks an already planned shutdown');
assert.equal(validateSimulatorShutdown(oneCandidate[0], devices(5), options({
  owners: [{ args: 'xcodebuild test -destination id=UDID-5' }],
})).safe, false, 'a newly acquired owner blocks apply');
assert.equal(validateSimulatorShutdown(projectScopedCandidate, devices(5), options({
  projectId: 'project-1',
  softBootedTarget: 0,
  owners: [{ args: 'xcodebuild test -destination id=UDID-5', udids: ['UDID-5'], projectId: 'project-5' }],
})).safe, true, 'an owner from another project must not block this project apply-time validation');
assert.equal(validateSimulatorShutdown(projectScopedCandidate, devices(5), options({
  projectId: 'project-1',
  softBootedTarget: 0,
  owners: [{ args: 'xcodebuild test -destination id=UDID-5', udids: ['UDID-5'], projectIds: ['project-5', 'project-6'] }],
})).safe, true, 'a multi-project historical owner without this project must not block validation');

const ownershipRule = await fs.readFile(path.join(templateRoot, 'rules', 'ios-simulator-ownership.md'), 'utf8');
const handoffWorkflow = await fs.readFile(path.join(templateRoot, 'workflows', 'ios-simulator-handoff.md'), 'utf8');
const authenticationWorkflow = await fs.readFile(path.join(templateRoot, 'workflows', 'ios-simulator-authentication-state.md'), 'utf8');
const resourceSafetyRule = await fs.readFile(path.join(templateRoot, 'rules', 'device-resource-safety.md'), 'utf8');
const maintenanceWorkflow = await fs.readFile(path.join(templateRoot, 'workflows', 'idle-resource-maintenance.md'), 'utf8');
assert.match(ownershipRule, /Physical-device-only checks are collected in a release checklist[\s\S]*after the exact candidate reaches TestFlight internal testing/);
assert.match(ownershipRule, /absence of a physical device must not block earlier implementation,[\s\S]*internal distribution/);
assert.match(ownershipRule, /cross-task notification is advisory only/i);
// Resource-owner discovery protects devices; the Agent handoff contract must
// not promote that inventory into an unsupported global foreground mutex.
assert.match(ownershipRule, /live process on another UDID does not establish it/);
assert.match(ownershipRule, /simctl launch --console[\s\S]*streams application output/);
assert.match(ownershipRule, /Unknown project attribution alone does not block the task's own window/);
assert.match(ownershipRule, /UI-test process targeting a different UDID is not by itself\s+proof of shared desktop contention/);
assert.match(ownershipRule, /Pause only the conflicting foreground action/);
assert.match(ownershipRule, /resume automatically when current conflict evidence is absent/);
assert.match(handoffWorkflow, /Foreground Contention Evidence/);
assert.match(handoffWorkflow, /same foreign PID alone is not a reason to keep the action or entire task blocked/);
assert.match(handoffWorkflow, /global Simulator restart remains prohibited while another device owner would be disrupted/);
assert.doesNotMatch(handoffWorkflow, /unknown process that may control Simulator UI as a competing foreground owner/);
assert.doesNotMatch(handoffWorkflow, /If no lease maps[^\n]*do not take foreground control/);
assert.match(ownershipRule, /REUSE_GRACE/);
assert.match(ownershipRule, /user confirms[\s\S]*in the receiving task/i);
assert.match(ownershipRule, /one\s+persistent Simulator per project by default/i);
assert.match(ownershipRule, /authentication-state policy/i);
assert.match(authenticationWorkflow, /Three Authentication Layers/);
assert.match(authenticationWorkflow, /Host Developer Account/);
assert.match(authenticationWorkflow, /App Test Session/);
assert.match(authenticationWorkflow, /Simulator Apple Account/);
assert.match(authenticationWorkflow, /StoreKit Sandbox Apple Account/);
assert.match(authenticationWorkflow, /Never export, read, inject, or copy Apple Account passwords, tokens/i);
assert.match(authenticationWorkflow, /schema-v1 profile is[\s\S]*authenticationMigrationRequired/);
assert.match(resourceSafetyRule, /Constrained local launch gate/);
assert.match(resourceSafetyRule, /pause the current task's testing\s+phase/i);
assert.match(maintenanceWorkflow, /User Reporting And Cross-Task Notifications/);
assert.match(maintenanceWorkflow, /Constrained Local Launch Preflight/);
assert.match(maintenanceWorkflow, /one\s+persistent Simulator per project by default/i);
assert.match(maintenanceWorkflow, /report in the observing task first/i);
assert.match(maintenanceWorkflow, /at most one advisory request/i);
assert.match(maintenanceWorkflow, /Do not send automatic acknowledgments/i);

process.stdout.write('simulator resource policy selftest: PASS\n');
