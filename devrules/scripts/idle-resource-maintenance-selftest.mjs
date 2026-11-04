#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildDeviceAgentSpec,
  ensureDeviceAgent,
  windowsTaskConfigurationCurrent,
} from './devrules-lib/device-maintenance-agent.mjs';
import {
  artifactCleanupGates,
  classifyBuildProcesses,
  cleanupGateForAction,
  countBuildProcessUnits,
  createBoundedBuildActivityInspector,
  inspectBuildActivity,
} from './devrules-lib/active-build-processes.mjs';
import { DEFAULT_IDLE_RESOURCE_POLICY, resolveIdleResourcePolicy } from './devrules-lib/idle-resource-policy.mjs';

const POLICY = DEFAULT_IDLE_RESOURCE_POLICY;

function options(root, platform) {
  return {
    platform,
    homeDir: root,
    nodePath: platform === 'win32' ? 'C:\\Node\\node.exe' : '/opt/node/bin/node',
    scriptPath: path.join(root, 'template', 'scripts', 'idle-resource-maintenance.mjs'),
    policy: POLICY,
  };
}

function testSpecs(root) {
  const mac = buildDeviceAgentSpec(options(root, 'darwin'));
  assert.equal(mac.scheduler, 'launchd');
  assert.doesNotMatch(mac.wrapperContent, /\bapply --apply\b/, 'normal scheduling must not launch a broad workspace disk walk');
  assert.match(mac.wrapperContent, /pressure --apply/);
  assert.match(mac.wrapperContent, /lease-reconcile --apply/);
  assert.match(mac.wrapperContent, /artifact-cleanup --apply/);
  assert.match(mac.wrapperContent, /release-retention\.mjs' --releases-only --apply/);
  assert.match(mac.wrapperContent, /artifact-audit --audit-trigger disk-pressure/);
  assert.match(mac.wrapperContent, /idle-resource-maintenance\.last-success/);
  assert.match(mac.wrapperContent, /'--root' '\/private\/tmp'/);
  assert.match(mac.wrapperContent, /--idle-days.*60/);
  assert.match(mac.wrapperContent, /--soft-booted-target.*3/);
  assert.match(mac.wrapperContent, /--process-slot-reserve.*128/);
  assert.match(mac.wrapperContent, /--process-slot-warn-percent.*15/);
  assert.match(mac.wrapperContent, /--simulator-reuse-grace-minutes.*60/);
  assert.match(mac.wrapperContent, /--simulator-lease-orphan-grace-minutes.*240/);
  assert.match(mac.wrapperContent, /--simulator-app-idle-grace-minutes.*60/);
  assert.doesNotMatch(mac.wrapperContent, /\|\| true/, 'scheduled failures must remain visible');
  assert.match(mac.plistContent, /StartCalendarInterval/);

  const windows = buildDeviceAgentSpec({ ...options(root, 'win32'), temporaryRoot: 'C:\\Temp' });
  assert.equal(windows.scheduler, 'task-scheduler');
  assert.match(windows.taskCommand, /^wscript\.exe ".*wrap-devrules-idle-resource-lowmem\.vbs"$/);
  assert.match(windows.vbsContent, /CreateObject\("WScript\.Shell"\)\.Run """powershell\.exe"" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File/);
  assert.match(windows.vbsContent, /idle-resource-maintenance-agent\.ps1""", 0, False\n$/);
  assert.doesNotMatch(windows.wrapperContent, /DayOfWeek]::Sunday/);
  assert.doesNotMatch(windows.wrapperContent, /'apply', '--apply'/);
  assert.match(windows.wrapperContent, /\bpressure --apply\b/);
  assert.match(windows.wrapperContent, /lease-reconcile --apply/);
  assert.match(windows.wrapperContent, /artifact-cleanup --apply/);
  assert.match(windows.wrapperContent, /release-retention\.mjs' --releases-only --apply/);
  assert.match(windows.wrapperContent, /artifact-audit.*--audit-trigger.*disk-pressure/);
  assert.match(windows.wrapperContent, /idle-resource-maintenance\.last-success/);
  assert.deepEqual(windows.auditRoots, ['C:\\Temp']);
  assert.match(windows.wrapperContent, /\$exitCode/, 'the first scheduled command failure must not be masked');
  assert.match(windows.wrapperContent, /--memory-pressure-free-warn-percent/);
  assert.match(windows.taskXmlContent, /<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);
  assert.match(windows.taskXmlContent, /^<\?xml version="1\.0" encoding="UTF-16"\?>/);
  assert.match(windows.taskXmlContent, /<Hidden>true<\/Hidden>/);
  assert.match(windows.taskXmlContent, /<Command>wscript\.exe<\/Command>/);
  assert.match(windows.wrapperContent, /\[System\.Threading\.Mutex\]::new/);
  assert.match(windows.wrapperContent, /if \(\$lockAcquired\)/);
  const taskXml = `<Task><Triggers><CalendarTrigger><StartBoundary>2026-01-01T10:15:00</StartBoundary><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger></Triggers><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><Hidden>true</Hidden><Enabled>true</Enabled></Settings><Actions><Exec><Command>wscript.exe</Command><Arguments>&quot;${windows.vbsPath}&quot;</Arguments></Exec></Actions></Task>`;
  assert.equal(windowsTaskConfigurationCurrent(windows, taskXml), true);
  assert.equal(windowsTaskConfigurationCurrent(windows, taskXml.replace('T10:15:00', 'T11:15:00')), false);
  assert.equal(
    windowsTaskConfigurationCurrent(windows, taskXml.replace('<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>', '')),
    false,
    'a task without an explicit IgnoreNew policy must be stale',
  );
  assert.equal(
    windowsTaskConfigurationCurrent(windows, taskXml.replace('<Command>wscript.exe</Command>', '<Command>powershell.exe</Command>')),
    false,
    'a task executing powershell directly must be treated as stale and re-registered',
  );
  assert.equal(windowsTaskConfigurationCurrent(windows, taskXml), true);
  assert.equal(windowsTaskConfigurationCurrent(windows, taskXml.replace('T10:15:00', 'T11:15:00')), false);
  assert.equal(
    windowsTaskConfigurationCurrent(windows, taskXml.replace('<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>', '')),
    false,
    'a task without an explicit IgnoreNew policy must be stale',
  );

  const unsupported = buildDeviceAgentSpec({ ...options(root, 'linux'), temporaryRoot: '/run/user/1000/tmp' });
  assert.equal(unsupported.scheduler, 'project-fallback');
  assert.deepEqual(unsupported.auditRoots, ['/run/user/1000/tmp', '/tmp', '/var/tmp']);
}

async function testBuildActivityGate() {
  const activity = classifyBuildProcesses([
    { pid: 10, name: 'cargo.exe', commandLine: 'cargo build --release' },
    { pid: 11, name: 'java.exe', commandLine: 'org.gradle.launcher.daemon.bootstrap.GradleDaemon' },
    { pid: 12, name: 'xcodebuild', args: 'xcodebuild test' },
    { pid: 13, name: 'node.exe', commandLine: 'node server.mjs' },
    { pid: 14, name: 'CoreSimulatorService', args: '/Library/CoreSimulatorService' },
    { pid: 15, name: 'node.exe', commandLine: 'node_modules/.bin/vite build' },
    { pid: 16, name: 'node.exe', commandLine: 'node_modules/.bin/vitest run' },
  ], 99);
  assert.equal(activity.rust.count, 1);
  assert.equal(activity.gradle.count, 1);
  assert.equal(activity.xcode.count, 1);
  assert.equal(activity.swift.count, 0);
  assert.equal(activity.simulator.count, 1);
  assert.equal(activity.web.count, 1);
  assert.equal(activity.tests.count, 1);
  assert.equal(cleanupGateForAction('rustTarget.remove'), 'rustTargets');
  assert.equal(cleanupGateForAction('coreSimulatorCache.remove'), 'coreSimulatorCaches');
  assert.equal(cleanupGateForAction('xcodeTestDevice.remove'), 'xcodeTestDevices');
  assert.equal(cleanupGateForAction('evidenceTask.remove'), 'evidenceBuilds');
  assert.equal(cleanupGateForAction('evidenceSnapshot.remove'), 'evidenceSnapshots');
  assert.equal(cleanupGateForAction('rustStaleDeps.prune'), 'rustStaleDeps');
  assert.equal(cleanupGateForAction('simulator.shutdown'), null, 'simulator shutdown uses its own fresh pressure/owner recheck');
  assert.deepEqual(artifactCleanupGates({ available: true, ...activity }), {
    derivedData: true,
    coreSimulatorCaches: true,
    xcodeTestDevices: true,
    evidenceBuilds: true,
    evidenceSnapshots: true,
    rustStaleDeps: true,
    rustTargets: true,
    swiftBuilds: true,
    gradleBuilds: true,
    webBuilds: true,
    frontendCaches: true,
  });

  const unavailable = await inspectBuildActivity({
    platform: 'win32',
    runCapture: async () => ({ ok: false, stderr: 'denied' }),
  });
  assert.equal(unavailable.available, false);
  assert.equal(Object.values(artifactCleanupGates(unavailable)).every(Boolean), true);
  const observedCalls = [];
  const posix = await inspectBuildActivity({
    platform: 'darwin',
    runCapture: async (command, args) => {
      observedCalls.push([command, args]);
      return { ok: true, stdout: '12 1 12 S 0.0 2048 01:00 00:00.01 /usr/bin/xcodebuild xcodebuild test\n', stderr: '' };
    },
  });
  assert.deepEqual(observedCalls, [['ps', ['-axo', 'uid=,pid=,ppid=,pgid=,state=,%cpu=,rss=,etime=,time=,lstart=,comm=,args=']]]);
  assert.equal(posix.xcode.count, 1);
  assert.equal(countBuildProcessUnits([
    { pid: 12, ppid: 1, pgid: 12, name: 'xcodebuild' },
    { pid: 13, ppid: 12, pgid: 12, name: 'xctest' },
    { pid: 20, ppid: 1, pgid: 20, name: 'xcodebuild' },
    { pid: 30, ppid: 1, pgid: 30, name: 'Xcode' },
  ]), 2, 'one xcodebuild/xctest process group must count as one heavy unit');
  const sharedInventoryActivity = await inspectBuildActivity({
    platform: 'darwin',
    inventory: {
      available: true,
      error: '',
      processes: [{ pid: 13, name: '/usr/bin/cargo', args: 'build' }],
    },
    runCapture: async () => {
      throw new Error('a supplied maintenance-pass inventory must prevent a duplicate pgrep');
    },
  });
  assert.equal(sharedInventoryActivity.rust.count, 1);

  let nowMs = 0;
  let boundedInspections = 0;
  const inspectBounded = createBoundedBuildActivityInspector({
    maxAgeMs: 1_000,
    now: () => nowMs,
    inspect: async () => {
      boundedInspections += 1;
      return { available: true, marker: boundedInspections };
    },
  });
  const [firstSnapshot, concurrentSnapshot] = await Promise.all([inspectBounded(), inspectBounded()]);
  assert.equal(firstSnapshot.marker, 1);
  assert.equal(concurrentSnapshot.marker, 1);
  assert.equal(boundedInspections, 1, 'concurrent apply checks should share one in-flight process snapshot');
  nowMs = 1_000;
  assert.equal((await inspectBounded()).marker, 1, 'a snapshot may be reused only inside its bounded freshness window');
  nowMs = 1_001;
  assert.equal((await inspectBounded()).marker, 2, 'an expired process snapshot must be refreshed');
}

async function testPolicyValidation() {
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.idleDays, 60);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.processSlotReserve, 128);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.processSlotWarnPercent, 15);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.memoryPressureSampleCount, 5);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.memoryPressureSampleIntervalMs, 30_000);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.simulatorLeaseHeartbeatTtlMinutes, 60);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.simulatorLeaseOrphanGraceMinutes, 240);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.simulatorReuseGraceMinutes, 60);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.simulatorManualReservationMinutes, 60);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.simulatorAppIdleGraceMinutes, 60);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.cleanWebBuilds, true);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.cleanXcodeTestDevices, true);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.cleanEvidenceBuilds, true);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.cleanSupersededEvidenceSnapshots, true);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.evidenceGraceDays, 14);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.pruneRustStaleDeps, true);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.rustStalePruneDays, 60);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.cleanFrontendCaches, true);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.cleanManagedProcesses, true);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.cleanTaskArtifacts, true);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.managedProcessHeartbeatTtlMinutes, 60);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.managedProcessOrphanGraceMinutes, 120);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.taskArtifactHeartbeatTtlMinutes, 60);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.taskArtifactOrphanGraceMinutes, 240);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.taskArtifactReclaimGraceMinutes, 240);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.taskArtifactAuditFreePercentWarn, 15);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.heavyLaneActivityCpuPercentThreshold, 0.5);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.heavyLaneProcessStartupGraceSeconds, 180);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.heavyLaneReadyReservationMinutes, 3);
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.executionLaneWatchdogIntervalMinutes, 1);
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { cleanDerivedData: 'false' } }),
    /cleanDerivedData must be boolean/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { cleanXcodeTestDevices: 'yes' } }),
    /cleanXcodeTestDevices must be boolean/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { cleanEvidenceBuilds: 'no' } }),
    /cleanEvidenceBuilds must be boolean/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { cleanSupersededEvidenceSnapshots: 1 } }),
    /cleanSupersededEvidenceSnapshots must be boolean/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { evidenceGraceDays: 3 } }),
    /evidenceGraceDays/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { rustStalePruneDays: 0 } }),
    /rustStalePruneDays/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { memoryPressureSampleCount: 2 } }),
    /memoryPressureSampleCount/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { processSlotReserve: 0 } }),
    /processSlotReserve/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { processSlotWarnPercent: 75 } }),
    /processSlotWarnPercent/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { simulatorReuseGraceMinutes: 30 } }),
    /simulatorReuseGraceMinutes/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { simulatorLeaseOrphanGraceMinutes: 30 } }),
    /simulatorLeaseOrphanGraceMinutes/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { simulatorAppIdleGraceMinutes: 30 } }),
    /simulatorAppIdleGraceMinutes/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { managedProcessHeartbeatTtlMinutes: 2 } }),
    /managedProcessHeartbeatTtlMinutes/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { taskArtifactOrphanGraceMinutes: 5 } }),
    /taskArtifactOrphanGraceMinutes/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { taskArtifactReclaimGraceMinutes: 120 } }),
    /taskArtifactReclaimGraceMinutes/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { taskArtifactAuditFreePercentWarn: 75 } }),
    /taskArtifactAuditFreePercentWarn/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { heavyLaneActivityCpuPercentThreshold: 0 } }),
    /heavyLaneActivityCpuPercentThreshold/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { heavyLaneProcessStartupGraceSeconds: 0 } }),
    /heavyLaneProcessStartupGraceSeconds/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { heavyLaneReadyReservationMinutes: 0 } }),
    /heavyLaneReadyReservationMinutes/,
  );
  assert.throws(
    () => resolveIdleResourcePolicy({ idleResourceMaintenance: { executionLaneWatchdogIntervalMinutes: 0 } }),
    /executionLaneWatchdogIntervalMinutes/,
  );


}

async function testMacReadOnlyStatus(root) {
  const homeDir = path.join(root, 'mac-home');
  const spec = buildDeviceAgentSpec(options(homeDir, 'darwin'));
  const calls = [];
  const result = await ensureDeviceAgent({
    ...options(homeDir, 'darwin'),
    runCapture: async (command, args) => {
      calls.push({ command, args });
      return { ok: false, stdout: '', stderr: 'not registered' };
    },
  });
  assert.equal(result.status, 'dry-run');
  assert.equal(result.repairAttempted, false);
  assert.equal(result.requiresApply, true);
  assert.deepEqual(calls.map((call) => call.args[0]), ['print']);
  assert.equal(calls.some((call) => call.args.includes('bootstrap')), false);
  await assert.rejects(fs.access(spec.wrapper), 'read-only status must not create the macOS wrapper');
  await assert.rejects(fs.access(spec.plist), 'read-only status must not create a LaunchAgent plist');
  await assert.rejects(fs.access(homeDir), 'read-only status must not create the temporary HOME');
}

// CLI smoke: run the read-only subcommands against a sandboxed workspace root
// (--root) with a huge idle threshold so no real home-directory artifact ever
// qualifies, then verify JSON shape and that nothing is deleted without --apply.
async function testCliReadOnlySmoke(root) {
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'idle-resource-maintenance.mjs');
  const workspace = path.join(root, 'cli-workspace');
  const rustTarget = path.join(workspace, 'rusty', 'target');
  const rustArtifact = path.join(rustTarget, 'artifact.bin');
  await fs.mkdir(rustTarget, { recursive: true });
  await fs.writeFile(path.join(workspace, 'rusty', 'Cargo.toml'), '[package]\nname = "rusty"\n', 'utf8');
  await fs.writeFile(rustArtifact, 'stale', 'utf8');
  const epoch = new Date(0);
  await fs.utimes(rustArtifact, epoch, epoch);
  await fs.utimes(rustTarget, epoch, epoch);

  execFileSync('git', ['-C', path.dirname(rustTarget), 'init', '--quiet'], { stdio: 'ignore' });

  const webProject = path.join(workspace, 'web-project');
  const webDist = path.join(webProject, 'dist');
  await fs.mkdir(webDist, { recursive: true });
  await fs.writeFile(path.join(webProject, 'package.json'), '{"private":true}\n', 'utf8');
  const webBundle = path.join(webDist, 'bundle.js');
  await fs.writeFile(webBundle, 'bundle', 'utf8');
  await fs.utimes(webBundle, epoch, epoch);
  await fs.utimes(webDist, epoch, epoch);
  execFileSync('git', ['-C', webProject, 'init', '--quiet'], { stdio: 'ignore' });

  const idleDaysFlag = ['--idle-days', '3650'];
  const fastReadOnlyPressure = ['--pressure-sample-count', '3', '--pressure-sample-interval-ms', '0'];
  const cliEnvironment = { ...process.env, HOME: root };
  if (process.platform === 'darwin') {
    // This CLI contract smoke must not depend on the developer's Simulator
    // service or pay its startup timeout for every read-only assertion.
    const fixtureBin = path.join(root, 'cli-bin');
    await fs.mkdir(fixtureBin);
    await fs.writeFile(path.join(fixtureBin, 'xcrun'), '#!/usr/bin/env node\n'
      + 'const args = process.argv.slice(2);\n'
      + 'if (args[0] !== "simctl" || args[1] !== "list") process.exit(99);\n'
      + 'process.stdout.write(JSON.stringify({ devices: {}, runtimes: [], devicetypes: [] }));\n', { mode: 0o755 });
    cliEnvironment.PATH = `${fixtureBin}${path.delimiter}${process.env.PATH || ''}`;
  }
  // Status embeds the device process inventory, so its size follows the host.
  const runJson = (args) => JSON.parse(execFileSync(process.execPath, [script, ...args, '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: cliEnvironment,
  }));

  const status = runJson(['status', '--root', workspace, ...idleDaysFlag, ...fastReadOnlyPressure]);
  assert.equal(status.command, 'status');
  assert.equal(status.status, 'report');
  assert.deepEqual(status.roots, [workspace], 'status must honor the sandboxed --root');
  // Agent-facing JSON summarizes the host process inventory; --detail opts in.
  assert.equal('processes' in status.buildActivity, false);
  assert.equal(status.buildActivity.processInventory.included, false);
  assert.equal(typeof status.buildActivity.processInventory.count, 'number');
  const detailed = runJson(['status', '--root', workspace, ...idleDaysFlag, ...fastReadOnlyPressure, '--detail']);
  assert.equal(Array.isArray(detailed.buildActivity.processes), true);
  assert.equal(detailed.buildActivity.processInventory, undefined, 'detail output keeps the raw inventory shape');
  assert.equal(typeof status.findings.plannedActions, 'number');
  assert(Array.isArray(status.actions));
  assert.equal(typeof status.memory.hostFreePercent, 'number');
  assert.equal(typeof status.memory.reliable, 'boolean');
  if (!status.cleanupDeferred?.rustTargets) {
    assert(
      status.actions.some((action) => action.kind === 'rustTarget.remove' && action.path === rustTarget),
      'status must report the stale fixture rust target',
    );
  }
  if (!status.cleanupDeferred?.webBuilds) {
    assert(
      status.actions.some((action) => action.kind === 'webBuild.remove' && action.path === webDist),
      'status must report the old untracked web dist fixture',
    );
  }

  const plan = runJson(['plan', '--root', workspace, ...idleDaysFlag, ...fastReadOnlyPressure]);
  assert.equal(plan.command, 'plan');
  assert.equal(plan.applied, false, 'plan without --apply must stay a dry-run');
  assert.equal(plan.status, 'dry-run');
  assert(plan.results.every((item) => item.applied === false), 'dry-run results must not apply');
  await fs.access(rustTarget);
  await fs.access(path.join(rustTarget, 'artifact.bin'));
  await fs.access(webDist);

  execFileSync('git', ['-C', webProject, 'add', 'dist/bundle.js'], { stdio: 'ignore' });
  const trackedStatus = runJson(['status', '--root', workspace, ...idleDaysFlag, ...fastReadOnlyPressure]);
  if (!trackedStatus.cleanupDeferred?.webBuilds) {
    assert.equal(
      trackedStatus.actions.some((action) => action.kind === 'webBuild.remove' && action.path === webDist),
      false,
      'tracked web output must never enter a cleanup plan',
    );
  }

  const pressure = runJson(['pressure', ...fastReadOnlyPressure]);
  assert.equal(pressure.command, 'pressure');
  assert.equal(pressure.applied, false, 'pressure without --apply must stay a dry-run');
  assert.equal(pressure.status, 'dry-run');
  assert.equal(typeof pressure.memory.pressure, 'boolean');
  assert(Array.isArray(pressure.actions));
  assert.equal(pressure.findings.derivedData, 0, 'pressure must not walk artifact trees');

  const emptyLaneFile = path.join(root, 'empty-execution-lanes.json');
  const emptyPriorityFile = path.join(root, 'empty-project-priorities.json');
  const idleWatchdog = runJson([
    'lane-watchdog', '--lane', 'ios-heavy', '--execution-lane-file', emptyLaneFile,
    '--priority-file', emptyPriorityFile, '--apply',
  ]);
  assert.equal(idleWatchdog.status, 'idle');
  assert.match(idleWatchdog.reason, /resource sampling was skipped/);
  assert.equal(idleWatchdog.resourceCapacity, undefined);
  await assert.rejects(fs.access(emptyLaneFile), 'an idle watchdog pass must not create or rewrite registry state');

  const leaseFile = path.join(root, 'cli-leases.json');
  const leaseStatus = runJson(['lease-status', '--lease-file', leaseFile]);
  assert.equal(leaseStatus.status, 'report');
  assert.deepEqual(leaseStatus.leases, []);
  const unknownLease = spawnSync(process.execPath, [script,
    'lease-claim', '--lease-file', leaseFile, '--project-id', 'project',
    '--task-id', 'task', '--udid', 'UDID-CLI', '--json',
  ], { encoding: 'utf8', env: cliEnvironment });
  assert.notEqual(unknownLease.status, 0);
  assert.match(JSON.parse(unknownLease.stdout).error, /not found|inventory unavailable/i);
  await assert.rejects(fs.access(leaseFile), 'CLI lease mutation must remain dry-run without --apply');

  const artifactFile = path.join(root, 'cli-task-artifacts.json');
  const artifactStatus = runJson(['artifact-status', '--artifact-file', artifactFile]);
  assert.equal(artifactStatus.status, 'report');
  assert.deepEqual(artifactStatus.artifacts, []);
  const artifactPreflight = runJson([
    'artifact-preflight', '--artifact-root', workspace,
    '--required-bytes', '1', '--reserve-bytes', '1',
  ]);
  assert.equal(artifactPreflight.status, 'pass');
  assert.equal(artifactPreflight.artifactRoot, workspace);
  const untriggeredAudit = runJson(['artifact-audit', '--root', workspace]);
  assert.equal(untriggeredAudit.status, 'not-triggered');
  assert.equal(untriggeredAudit.scanned, false);
  const triggeredAudit = runJson([
    'artifact-audit', '--audit-trigger', 'explicit', '--root', workspace, '--audit-limit', '5',
  ]);
  assert.equal(triggeredAudit.status, 'report');
  assert.equal(triggeredAudit.scanned, true);
  assert(triggeredAudit.candidates.length > 0);
  await assert.rejects(fs.access(artifactFile), 'CLI artifact status must not create a registry');
}

async function testScheduledLogRotation(root) {
  if (process.platform !== 'darwin') return;
  const fakeNode = path.join(root, 'maintenance-node');
  await fs.writeFile(fakeNode, '#!/bin/bash\nprintf "fixture-maintenance\\n"\n', { mode: 0o755 });
  const spec = buildDeviceAgentSpec({ ...options(root, 'darwin'), nodePath: fakeNode });
  await fs.mkdir(path.dirname(spec.wrapper), { recursive: true });
  await fs.mkdir(spec.logDir, { recursive: true });
  await fs.writeFile(spec.wrapper, spec.wrapperContent);
  const original = 'x'.repeat(5242881);
  await fs.writeFile(spec.logPath, original);
  execFileSync('/bin/bash', [spec.wrapper]);
  assert.equal(await fs.readFile(spec.logPath + '.previous', 'utf8'), original);
  assert((await fs.stat(spec.logPath)).size < 1024, 'the active log starts small after rotation');
  execFileSync('/bin/bash', [spec.wrapper]);
  assert.equal(await fs.readFile(spec.logPath + '.previous', 'utf8'), original, 'a small log retry preserves the single previous log');
  const external = path.join(root, 'external-log');
  await fs.writeFile(external, original);
  await fs.rm(spec.logPath);
  await fs.symlink(external, spec.logPath);
  execFileSync('/bin/bash', [spec.wrapper]);
  assert((await fs.lstat(spec.logPath)).isSymbolicLink(), 'rotation must not move a foreign symlink target');
  assert((await fs.readFile(external, 'utf8')).startsWith(original));
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'idle-resource-maintenance-selftest-'));
  try {
    testSpecs(root);
    await testScheduledLogRotation(root);
    await testBuildActivityGate();
    await testPolicyValidation();
    await testMacReadOnlyStatus(root);
    await testCliReadOnlySmoke(root);
    process.stdout.write('idle resource maintenance selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`idle resource maintenance selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
