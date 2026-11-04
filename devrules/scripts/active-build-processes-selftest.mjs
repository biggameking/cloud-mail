#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  classifyBuildProcesses,
  countBuildProcessUnits,
  countMobileHeavyProcessUnits,
  inspectBuildActivity,
  inspectBuildProcessInventory,
  mobileHeavyProcessUnitCount,
} from './devrules-lib/active-build-processes.mjs';

const WINDOWS_FIXTURE = [
  {
    ProcessId: 100,
    ParentProcessId: 1,
    Name: 'powershell.exe',
    CommandLine: '& "C:\\work\\gradlew.bat" connectedDebugAndroidTest --serial emulator-5554',
  },
  {
    ProcessId: 101,
    ParentProcessId: 100,
    Name: 'java.exe',
    CommandLine: 'org.gradle.launcher.daemon.bootstrap.GradleDaemon',
  },
  {
    ProcessId: 102,
    ParentProcessId: 1,
    Name: 'emulator.exe',
    CommandLine: 'C:\\Android\\emulator.exe -avd ProjectAlpha',
  },
  {
    ProcessId: 103,
    ParentProcessId: 102,
    Name: 'qemu-system-x86_64.exe',
    CommandLine: 'qemu-system-x86_64.exe -no-reboot',
  },
  {
    ProcessId: 104,
    ParentProcessId: 1,
    Name: 'adb.exe',
    CommandLine: 'adb.exe -s emulator-5554 shell am instrument -w com.acme.test/androidx.test.runner.AndroidJUnitRunner',
  },
  {
    ProcessId: 105,
    ParentProcessId: 1,
    Name: 'node.exe',
    CommandLine: 'node appium --base-path /wd/hub',
  },
  {
    ProcessId: 106,
    ParentProcessId: 1,
    Name: 'java.exe',
    CommandLine: 'custom-runner --serial emulator-5554',
  },
  {
    ProcessId: 107,
    ParentProcessId: 1,
    Name: 'studio64.exe',
    CommandLine: 'C:\\Program Files\\Android Studio\\bin\\studio64.exe',
  },
  {
    ProcessId: 108,
    ParentProcessId: 1,
    Name: 'svchost.exe',
    CommandLine: 'C:\\Windows\\system32\\svchost.exe -k UnistackSvcGroup -s BluetoothUserService',
  },
  {
    ProcessId: 109,
    ParentProcessId: 1,
    Name: 'flutter_tester.exe',
    CommandLine: 'D:\\flutter\\bin\\cache\\artifacts\\engine\\flutter_tester.exe --disable-observatory',
  },
];

const POSIX_FIXTURE = [
  '200 1 200 /bin/bash /workspace/gradlew connectedDebugAndroidTest -s emulator-5560',
  '201 200 200 /usr/bin/java org.gradle.launcher.daemon.bootstrap.GradleDaemon',
  '202 1 202 /opt/android/emulator -avd ProjectBeta',
  '203 202 202 /opt/android/qemu-system-x86_64 -no-reboot',
  '204 1 204 /opt/android/adb adb -s emulator-5560 shell am instrument -w test.runner',
  '205 1 205 /usr/bin/dart /opt/flutter/bin/cache/dart-sdk/bin/dart flutter_tools.snapshot drive -d emulator-5560',
  '206 1 206 /usr/bin/python custom-controller --serial emulator-5560',
  '207 1 207 /usr/bin/node node_modules/react-native/cli.js start',
  '208 1 208 /opt/android/qemu-system-x86_64 qemu-system-x86_64 -avd ProjectGamma',
].join('\n');

const DESKTOP_FEATURE_PROSE_FIXTURE = [{
  pid: 220,
  ppid: 1,
  pgid: 220,
  name: '/Applications/Cl',
  args: '/Applications/Claude.app/Contents/MacOS/Claude Helper --desktop-features={"iosSimulator":{"reason":"iOS Simulator is disabled"},"androidEmulator":{"reason":"Android emulator is disabled"}}',
}];

function assertNoCommandLine(processes) {
  for (const processInfo of processes) {
    assert.equal(Object.hasOwn(processInfo, 'commandLine'), false);
    assert.equal(Object.hasOwn(processInfo, 'args'), false);
    assert.equal(Object.hasOwn(processInfo, 'rawText'), false);
  }
}

function testWindowsClassification() {
  const activity = classifyBuildProcesses(WINDOWS_FIXTURE.map((item) => ({
    pid: item.ProcessId,
    ppid: item.ParentProcessId,
    name: item.Name,
    commandLine: item.CommandLine,
  })), 999);
  assert.equal(activity.gradle.count, 2, 'Gradle wrapper and daemon must both be visible');
  assert.equal(activity.android.active, true);
  assert.equal(activity.emulator.count, 2, 'emulator.exe and qemu helper must both be observed');
  assert.equal(activity.controller.active, true);
  assert.equal(activity.instrumentation.active, true);
  assert.equal(activity.emulator.processes.some((entry) => entry.avdName === 'ProjectAlpha'), true);
  assert.equal(activity.controller.processes.some((entry) => entry.controllerKind === 'adb'), true);
  assert.equal(activity.controller.processes.some((entry) => entry.unknownController === true), true);
  assert.equal(activity.processes.find((entry) => entry.pid === 108).lanes.length, 0, 'generic Windows service -s must not be parsed as adb serial targeting');
  assert.equal(activity.processes.find((entry) => entry.pid === 109).lanes.length, 0, 'standalone flutter_tester must not consume mobile-heavy capacity');
  assertNoCommandLine(activity.processes);

  const occupancy = countMobileHeavyProcessUnits(activity);
  assert.equal(occupancy.count, 4.3, 'active work and resident AVDs must use fractional evidence-based weights');
  assert.equal(occupancy.safety.occupancyEvidence, true);
  assert.equal(occupancy.safety.blockedByUnknownController, true);
  assert.equal(occupancy.safety.unknownControllerCount, 1);
  assert.equal(occupancy.safety.residualProcessCount, 2, 'idle Appium/Studio helpers must be reported as residual');
  assert.equal(occupancy.safety.duplicateProcessCount, 3, 'Gradle daemon and QEMU/controller helpers are deduplicated');
  assert.equal(occupancy.safety.byKind.gradle, 1);
  assert.equal(occupancy.safety.byKind.emulator, 1);
  assert.equal(occupancy.safety.byKind.xcode, 0);
  assert.equal(occupancy.units.some((unit) => unit.activity === 'steady' && unit.resourceWeight === 0.5), true);
  assert.equal(occupancy.residualProcesses.some((entry) => entry.pid === 105), true);
  assert.equal(mobileHeavyProcessUnitCount(activity), occupancy.count);
  assertNoCommandLine(occupancy.units);
  assertNoCommandLine(occupancy.residualProcesses);
}

function testPosixClassification() {
  const activity = classifyBuildProcesses(
    POSIX_FIXTURE.split('\n').map((line) => {
      const match = line.match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/);
      return {
        pid: Number(match[1]),
        ppid: Number(match[2]),
        pgid: Number(match[3]),
        name: match[4],
        args: match[5],
      };
    }),
    999,
  );
  assert.equal(activity.gradle.count, 2);
  assert.equal(activity.emulator.count, 3);
  assert.equal(activity.controller.active, true);
  assert.equal(activity.instrumentation.active, true);
  assert.equal(activity.controller.processes.some((entry) => entry.controllerKind === 'flutter'), true);
  assert.equal(activity.controller.processes.some((entry) => entry.unknownController === true), true);
  assertNoCommandLine(activity.processes);

  const occupancy = countMobileHeavyProcessUnits(activity);
  assert.equal(occupancy.count, 4.8, 'weighted build/instrumentation work and distinct AVD runtimes must use fractional weights');
  assert.equal(occupancy.units.filter((unit) => unit.avdName === 'ProjectBeta').length, 1);
  assert.equal(occupancy.units.filter((unit) => unit.avdName === 'ProjectGamma').length, 1);
  assert.equal(occupancy.units.some((unit) => unit.key === 'pgid:200'), true, 'a process group must remain separate from root PID 1');
  assert.equal(occupancy.safety.blockedByUnknownController, true);
}

function testActivityMetricsAndRootOneSeparation() {
  const activity = classifyBuildProcesses([
    {
      pid: 301, ppid: 1, pgid: 301, name: '/usr/bin/java',
      args: 'org.gradle.launcher.daemon.bootstrap.GradleDaemon',
      state: 'S', cpuPercent: 0, rssKb: 500000, etime: '2-00:00:00', time: '00:00.00',
    },
    {
      pid: 302, ppid: 1, pgid: 302, name: '/usr/bin/xcodebuild',
      args: 'xcodebuild -project App.xcodeproj build-for-testing',
      state: 'R', cpuPercent: 40, rssKb: 1000000, etime: '00:05', time: '00:00.30',
    },
    {
      pid: 303, ppid: 1, pgid: 303, name: '/opt/android/qemu-system-x86_64',
      args: 'qemu-system-x86_64 -avd Resident',
      state: 'S', cpuPercent: 0, rssKb: 500000, etime: '3-00:00:00', time: '00:00.00',
    },
    {
      pid: 304, ppid: 1, pgid: 304, name: '/usr/bin/xcodebuild',
      args: 'xcodebuild -project First.xcodeproj build',
      state: 'S', cpuPercent: 0, rssKb: 100000, etime: '01:00', time: '00:00.01',
    },
    {
      pid: 305, ppid: 1, pgid: 305, name: '/usr/bin/xcodebuild',
      args: 'xcodebuild -project Second.xcodeproj build',
      state: 'S', cpuPercent: 0, rssKb: 100000, etime: '01:00', time: '00:00.01',
    },
  ], 999);
  const occupancy = countMobileHeavyProcessUnits(activity);
  assert.equal(activity.processes.find((entry) => entry.pid === 301).activity, 'residual');
  assert.equal(activity.processes.find((entry) => entry.pid === 302).activity, 'active');
  assert.equal(activity.processes.find((entry) => entry.pid === 303).activity, 'steady');
  assert.equal(occupancy.residualProcesses.some((entry) => entry.pid === 301), true);
  assert.equal(occupancy.units.some((unit) => unit.resourceWeight % 1 !== 0), true, 'observed RSS/CPU must produce sub-unit precision');
  assert.equal(occupancy.units.filter((unit) => unit.kind === 'xcode').length, 3, 'distinct process groups with root PID 1 must not merge');
  assert.equal(occupancy.units.filter((unit) => unit.kind === 'xcode').every((unit) => unit.activity === 'active' || unit.activity === 'unknown'), true);
  assertNoCommandLine(occupancy.units);
  assertNoCommandLine(occupancy.residualProcesses);
}

function testDesktopFeatureProseDoesNotConsumeMobileCapacity() {
  const activity = classifyBuildProcesses(DESKTOP_FEATURE_PROSE_FIXTURE, 999);
  assert.deepEqual(activity.processes[0].lanes, []);
  assert.equal(countMobileHeavyProcessUnits(activity).count, 0);
}

function testManagedHeavyRunnerDoesNotCountItsPendingChild() {
  const wrappers = [
    {
      pid: 230,
      ppid: 1,
      pgid: 230,
      name: '/usr/bin/node',
      args: 'node scripts/idle-resource-maintenance.mjs artifact-run --apply -- node scripts/idle-resource-maintenance.mjs heavy-run -- xcodebuild -project App.xcodeproj build-for-testing',
    },
    {
      pid: 231,
      ppid: 230,
      pgid: 230,
      name: '/usr/bin/node',
      args: 'node scripts/idle-resource-maintenance.mjs heavy-run --lane ios-heavy -- xcodebuild -project App.xcodeproj build-for-testing',
    },
  ];
  const pending = classifyBuildProcesses(wrappers, 999);
  assert.equal(countMobileHeavyProcessUnits(pending).count, 0, 'pending managed wrappers must not consume their own admission capacity');

  const activity = classifyBuildProcesses([
    ...wrappers,
    {
      pid: 232,
      ppid: 231,
      pgid: 232,
      name: '/usr/bin/xcodebuild',
      args: 'xcodebuild -project App.xcodeproj -scheme App -destination platform=iOS Simulator,id=629F9421-3AEE-4F26-8043-735D44DF3395 build-for-testing',
    },
  ], 999);

  assert.deepEqual(activity.processes.find((entry) => entry.pid === 230).lanes, []);
  assert.deepEqual(activity.processes.find((entry) => entry.pid === 231).lanes, []);
  assert.deepEqual(activity.processes.find((entry) => entry.pid === 232).lanes, ['xcode']);
  assert.deepEqual(activity.processes.find((entry) => entry.pid === 232).target, {
    projectName: 'App',
    scheme: 'App',
    destinationUdid: '629F9421-3AEE-4F26-8043-735D44DF3395',
  });
  assert.equal(activity.xcode.count, 1, 'only the spawned xcodebuild child may consume Xcode capacity');
  const occupancy = countMobileHeavyProcessUnits(activity);
  assert.equal(occupancy.count, 1.8, 'one real Xcode build consumes its fractional conservative estimate');
  assert.deepEqual(occupancy.units[0].targets, [{
    projectName: 'App',
    scheme: 'App',
    destinationUdid: '629F9421-3AEE-4F26-8043-735D44DF3395',
  }]);

  const currentRunnerWrapper = {
    pid: 233,
    ppid: 1,
    pgid: 233,
    name: '/usr/bin/node',
    args: 'node devrules/scripts/devrules.mjs idle heavy-run --lane ios-heavy -- xcodebuild -project App.xcodeproj build-for-testing',
  };
  const currentRunnerPending = classifyBuildProcesses([currentRunnerWrapper], 999);
  assert.deepEqual(currentRunnerPending.processes[0].lanes, [], 'the current devrules heavy-run wrapper must not be charged as an Xcode build');
  const currentRunnerActivity = classifyBuildProcesses([
    currentRunnerWrapper,
    {
      pid: 234,
      ppid: 233,
      pgid: 234,
      name: '/usr/bin/xcodebuild',
      args: 'xcodebuild -project App.xcodeproj -scheme App -destination platform=iOS Simulator,id=629F9421-3AEE-4F26-8043-735D44DF3395 build-for-testing',
    },
  ], 999);
  assert.deepEqual(currentRunnerActivity.processes.find((entry) => entry.pid === 234).lanes, ['xcode']);
  assert.equal(countMobileHeavyProcessUnits(currentRunnerActivity).count, 1.8, 'the current wrapper and its spawned Xcode child must count as one fractional weighted build');

  const truncatedLauncherWrapper = {
    pid: 236,
    ppid: 1,
    pgid: 236,
    name: '/opt/homebrew/Ce',
    args: '/opt/homebrew/Cellar/node/26.7.0/bin/node /Users/example/.local/bin/devrules idle heavy-run --lane ios-heavy -- xcodebuild -project App.xcodeproj build',
  };
  const truncatedLauncher = classifyBuildProcesses([truncatedLauncherWrapper], 999).processes[0];
  assert.equal(truncatedLauncher.name, 'node', 'a launcher wrapper must keep its Node identity even when argv contains xcodebuild');
  assert.deepEqual(truncatedLauncher.lanes, [], 'a launcher wrapper with a pending Xcode command must remain non-occupying');
}

function testTruncatedMacOSCommandNameUsesFullArgvIdentity() {
  const truncated = classifyBuildProcesses([{
    pid: 235,
    ppid: 1,
    pgid: 235,
    name: '/opt/homebrew/Ce',
    args: '/opt/homebrew/Cellar/node/26.7.0/bin/node /opt/devrules/releases/v5.55.2/scripts/idle-resource-maintenance.mjs heavy-run --lane ios-heavy',
  }], 999).processes[0];
  assert.equal(truncated.name, 'node', 'macOS comm truncation must not turn the Node waiter into an unrelated executable');
  assert.deepEqual(truncated.lanes, [], 'the normalized waiter remains orchestration, not heavy capacity');
}

function testDeviceCtlClassification() {
  const device = classifyBuildProcesses([{
    pid: 240,
    ppid: 1,
    pgid: 240,
    name: '/usr/bin/devicectl',
    args: 'devicectl device install app --device 629F9421-3AEE-4F26-8043-735D44DF3395 /tmp/App.app',
  }], 999).processes[0];
  assert.equal(device.controllerKind, 'devicectl');
  assert.equal(device.serial, '629F9421-3AEE-4F26-8043-735D44DF3395');
  assert.equal(device.unknownController, undefined, 'Apple devicectl is a known device controller');
  assert.deepEqual(device.lanes, ['controller']);
  const occupancy = countMobileHeavyProcessUnits([device]);
  assert.equal(occupancy.count, 0.5, 'an explicit short-lived device controller consumes its fractional controller weight');
  assert.equal(occupancy.safety.safeToStartAnother, true);
}

function testCoreDeviceServiceTargetDoesNotBecomeUnknownController() {
  const service = classifyBuildProcesses([{
    pid: 241,
    ppid: 1,
    pgid: 241,
    name: '/Library/Develop',
    args: '/Library/Developer/PrivateFrameworks/CoreDevice.framework/Versions/A/XPCServices/CoreDeviceService --device 1ED6DA26-EA4D-55A9-B44D-4C667B04010C',
  }], 999).processes[0];
  assert.equal(service.serial, '1ED6DA26-EA4D-55A9-B44D-4C667B04010C');
  assert.equal(service.unknownController, undefined, 'a generic CoreDevice service target is not controller evidence');
  assert.deepEqual(service.lanes, []);
  const occupancy = countMobileHeavyProcessUnits([service]);
  assert.equal(occupancy.count, 0);
  assert.equal(occupancy.safety.safeToStartAnother, true);
}

async function testInventoryAdapters() {
  const calls = [];
  const windows = await inspectBuildActivity({
    platform: 'win32',
    currentPid: 999,
    runCapture: async (command, args) => {
      calls.push([command, args]);
      return { ok: true, stdout: JSON.stringify(WINDOWS_FIXTURE), stderr: '' };
    },
  });
  assert.equal(windows.available, true);
  assert.equal(windows.emulator.active, true);
  assert.equal(calls[0][0], 'powershell.exe');
  assert.match(calls[0][1].join(' '), /Win32_Process/);
  for (const field of ['CreationDate', 'KernelModeTime', 'UserModeTime', 'WorkingSetSize', 'ThreadCount']) assert(calls[0][1].join(' ').includes(field), `live Windows capture must request ${field}`);
  assertNoCommandLine(windows.processes);

  const posixCalls = [];
  const posix = await inspectBuildActivity({
    platform: 'linux',
    currentPid: 999,
    runCapture: async (command, args) => {
      posixCalls.push([command, args]);
      return { ok: true, stdout: '501 12 1 12 S 0.0 2048 01:00 00:00.01 Sat Sep  5 12:00:00 2026 /usr/bin/xcodebuild xcodebuild test\n', stderr: '' };
    },
  });
  assert.equal(posix.available, true);
  assert.equal(posix.xcode.count, 1, 'the extended POSIX inventory parser must retain the build executable');
  assert.equal(posix.processes[0].rssBytes, 2_097_152);
  assert.equal(posix.processes[0].elapsedSeconds, 60);
  assert.equal(posix.processes[0].startTime, 'Sat Sep 5 12:00:00 2026');
  assert.deepEqual(posixCalls, [['ps', ['-axo', 'uid=,pid=,ppid=,pgid=,state=,%cpu=,rss=,etime=,time=,lstart=,comm=,args=']]]);

  const compact = await inspectBuildProcessInventory({
    platform: 'win32',
    candidateFamiliesOnly: true,
    preservePids: [500],
    runCapture: async () => ({ ok: true, stderr: '', stdout: JSON.stringify([
        ...Array.from({ length: 200 }, (_, index) => ({ pid: 1_000 + index, ppid: 1, pgid: 1_000 + index, name: 'Chrome Helper', args: 'renderer' })),
        { pid: 500, ppid: 1, pgid: 500, name: 'xcodebuild', args: 'xcodebuild test', cpuPercent: 0, cpuTimeSeconds: 1 },
        { pid: 501, ppid: 500, pgid: 500, name: 'node', args: 'node compiler-worker.js', cpuPercent: 50, cpuTimeSeconds: 1 },
      ].map((entry) => ({ ProcessId: entry.pid, ParentProcessId: entry.ppid, Name: entry.name, CommandLine: entry.args }))) }),
  });
  assert.deepEqual(compact.processes.map((entry) => entry.pid).sort((a, b) => a - b), [500, 501], 'admission compaction must retain an exact controller family without parsing unrelated desktop processes');

  const compactPosix = await inspectBuildProcessInventory({
    platform: 'darwin',
    candidateFamiliesOnly: true,
    runCapture: async () => ({ ok: true, stderr: '', stdout: [
      '501 600 1 600 S 0.0 2048 01:00 00:00.01 Sat Sep  5 12:00:00 2026 /Applications/Chrome Chrome --open /Users/test/GithubDev/devrules/docs',
      '501 500 1 500 S 5.0 4096 00:10 00:00.50 Sat Sep  5 12:00:00 2026 /usr/bin/xcodebuild xcodebuild test',
      '501 501 500 500 S 10.0 4096 00:09 00:00.40 Sat Sep  5 12:00:00 2026 /usr/bin/node node compiler-worker.js',
    ].join('\n') }),
  });
  assert.deepEqual(compactPosix.processes.map((entry) => entry.pid), [500, 501]);
  assert.equal(compactPosix.totalProcessCount, 3);
  assert.equal(compactPosix.userProcessCounts[501], 3, 'compaction must preserve full process-slot counts');

  const unavailable = await inspectBuildActivity({
    platform: 'win32',
    runCapture: async () => ({ ok: false, stderr: 'fixture denied' }),
  });
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.android.active, false);
  const denied = countMobileHeavyProcessUnits(unavailable);
  assert.equal(denied.count, 0);
  assert.equal(denied.safety.inventoryAvailable, false);
}

function testLegacyXcodeCount() {
  assert.equal(countBuildProcessUnits([
    { pid: 12, ppid: 1, pgid: 12, name: 'xcodebuild' },
    { pid: 13, ppid: 12, pgid: 12, name: 'xctest' },
    { pid: 20, ppid: 1, pgid: 20, name: 'xcodebuild' },
    { pid: 30, ppid: 1, pgid: 30, name: 'Xcode' },
  ]), 2);
}

async function main() {
  testWindowsClassification();
  testPosixClassification();
  testActivityMetricsAndRootOneSeparation();
  testDesktopFeatureProseDoesNotConsumeMobileCapacity();
  testManagedHeavyRunnerDoesNotCountItsPendingChild();
  testTruncatedMacOSCommandNameUsesFullArgvIdentity();
  testDeviceCtlClassification();
  testCoreDeviceServiceTargetDoesNotBecomeUnknownController();
  testLegacyXcodeCount();
  await testInventoryAdapters();
  process.stdout.write('active build processes selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`active build processes selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
