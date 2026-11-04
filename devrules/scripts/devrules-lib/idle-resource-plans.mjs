import { deviceAgentStatus } from './device-maintenance-agent.mjs';
import { artifactCleanupGates, inspectBuildActivity, inspectBuildProcessInventory } from './active-build-processes.mjs';
import { collectRustTargets, collectSwiftBuilds, collectGradleBuilds, collectProjectArtifactKind } from './idle-resource-project-artifacts.mjs';
import { buildArtifactActions } from './idle-resource-artifact-actions.mjs';
import { taskArtifactCleanupOptions } from './idle-resource-artifact-commands.mjs';
import { collectCoreSimulatorCaches, collectDerivedData, collectXCTestDevices } from './idle-resource-system-artifacts.mjs';
import {
  collectAgedEvidenceTasks,
  collectRustStaleDepBuckets,
  collectSupersededEvidenceSnapshots,
  discoverRustTargetDirs,
} from './idle-evidence-retention.mjs';
import { createManagedProcessInventoryReader, planManagedProcessCleanup } from './managed-process-registry.mjs';
import { inspectHostCompanionInventory, planHostCompanionCleanup } from './host-companion-process-audit.mjs';
import { planTaskArtifactCleanup } from './task-artifact-cleanup.mjs';
import { resolveDeveloperDir } from './xcode-developer-dir.mjs';
import { collectSimulatorActions } from './simulator-maintenance.mjs';
import { inspectProcessSlotCapacity } from './process-slot-capacity.mjs';
import { collectWindowsMaintenancePressure } from './idle-resource-windows-pressure.mjs';
import { withMaintenanceEvidence } from './idle-resource-plan-gates.mjs';

// The CLI supplies its configuration, native capture and local path adapters.
export function createIdleResourcePlanBuilders({ loadPolicy, resolveRoots, deviceAgentOptions, memorySnapshot, runCapture, home, formatBytes }) {
  async function buildPressurePlan(args) {
    const policy = args.policy || loadPolicy();
    const roots = await resolveRoots(args);
    const agent = await deviceAgentStatus(deviceAgentOptions(policy));
    const processSlots = await inspectProcessSlotCapacity({
      processSlotReserve: args.processSlotReserve,
      processSlotWarnPercent: args.processSlotWarnPercent,
    });
    const memory = await memorySnapshot(args.memoryPressureFreeWarnPercent, {
      sampleCount: args.memoryPressureSampleCount,
      sampleIntervalMs: args.memoryPressureSampleIntervalMs,
      criticalSwapUsagePercent: args.criticalSwapUsagePercent,
      explicitLagObserved: args.simulatorLagObserved,
    });
    const windowsResources = await collectWindowsMaintenancePressure({ roots, args });
    const processInventory = await inspectBuildProcessInventory();
    const buildActivity = await inspectBuildActivity({ inventory: processInventory });
    const hostCompanionPlan = policy.cleanHostCompanionProcesses === true
      ? planHostCompanionCleanup({ inventory: await inspectHostCompanionInventory(), policy })
      : { available: true, error: '', findings: { keepaliveOrphans: 0, duplicateFamilies: 0 }, actions: [], duplicateReports: [] };
    const {
      platform, devDir, sims, ownerInventory, leaseRegistry, classifiedDevices, simulatorAppIdle,
      coordinationRequest, pressureEscalation, owners, unresolvedOwners, actions,
    } = await collectSimulatorActions({
      args,
      policy,
      memory,
      devDir: process.platform === 'darwin' ? resolveDeveloperDir() : null,
      runCapture,
      processInventory,
    });
    actions.push(...hostCompanionPlan.actions);
    const bootedNow = sims.devices.filter((device) => device.state === 'Booted');
    return withMaintenanceEvidence({
      command: 'pressure',
      platform,
      roots,
      policy: {
        idleDays: args.idleDays,
        softBootedSimulatorTarget: args.softBootedTarget,
        processSlotReserve: args.processSlotReserve,
        processSlotWarnPercent: args.processSlotWarnPercent,
        heavyLaneMemoryPerUnitBytes: args.heavyLaneMemoryPerUnitBytes,
        heavyLaneMemoryReserveBytes: args.heavyLaneMemoryReserveBytes,
        heavyLaneElasticPercent: args.heavyLaneElasticPercent,
        heavyLaneMinimumCapacity: args.heavyLaneMinimumCapacity,
        memoryPressureFreeWarnPercent: args.memoryPressureFreeWarnPercent,
        memoryPressureSampleCount: args.memoryPressureSampleCount,
        simulatorLeaseHeartbeatTtlMinutes: args.leaseHeartbeatTtlMinutes,
        simulatorReuseGraceMinutes: args.simulatorReuseGraceMinutes,
        simulatorManualReservationMinutes: args.manualReservationMinutes,
        simulatorAppIdleGraceMinutes: args.simulatorAppIdleGraceMinutes,
        cleanHostCompanionProcesses: Boolean(policy.cleanHostCompanionProcesses),
        hostCompanionOrphanGraceMinutes: policy.hostCompanionOrphanGraceMinutes,
        hostCompanionDuplicateWarnAgeMinutes: policy.hostCompanionDuplicateWarnAgeMinutes,
        hostCompanionDuplicateInstanceLimit: policy.hostCompanionDuplicateInstanceLimit,
        criticalSwapUsagePercent: args.criticalSwapUsagePercent,
        mode: 'pressure',
      },
      agentInstalled: agent.installed,
      agentHealthy: agent.healthy,
      agentScheduler: agent.scheduler,
      processSlots, memory, buildActivity, windowsResourceObservation: windowsResources,
      developerDir: devDir,
      simulators: {
        available: sims.available,
        booted: bootedNow.map((device) => {
          const classified = classifiedDevices.find((item) => item.udid === device.udid);
          return { udid: device.udid, name: device.name, leaseState: classified?.leaseState || 'UNKNOWN' };
        }),
        shutdown: sims.devices.filter((device) => device.state === 'Shutdown' && device.isAvailable).length,
        unavailable: sims.unavailable,
        competingOwners: owners.length,
        unresolvedOwners: unresolvedOwners.length,
        ownerInventoryAvailable: ownerInventory.available,
        leaseRegistryAvailable: leaseRegistry.available,
        appIdleGraceSatisfied: simulatorAppIdle.safe,
        appIdleReason: simulatorAppIdle.reason,
        leaseStates: Object.fromEntries(['ACTIVE', 'MANUAL_RESERVED', 'REUSE_GRACE', 'PROVEN_INACTIVE', 'UNKNOWN', 'INTERRUPTED'].map((state) => [state, classifiedDevices.filter((device) => device.leaseState === state).length])),
      },
      findings: {
        derivedData: 0,
        coreSimulatorCaches: 0,
        xcodeTestDevices: 0,
        evidenceTasks: 0,
        evidenceSnapshots: 0,
        rustStaleDepBuckets: 0,
        rustTargets: 0,
        swiftBuilds: 0,
        gradleBuilds: 0,
        hostCompanionOrphans: hostCompanionPlan.findings.keepaliveOrphans,
        hostCompanionDuplicateFamilies: hostCompanionPlan.findings.duplicateFamilies,
        plannedActions: actions.length,
      },
      hostCompanion: hostCompanionPlan,
      bytesReclaimable: 0,
      actions,
      coordinationRequest,
      pressureEscalation,
      guidance: processSlots.startAllowed !== true
        ? `Process-slot admission is blocked (${processSlots.reason}). Do not start another build or test lane; finish or clean only exact task-owned processes.`
        : actions.length > 0
        ? 'Sustained pressure and a safe exact-UDID candidate were detected. Apply revalidates pressure and ownership before one shutdown.'
        : pressureEscalation
        ? `Confirmed memory pressure with ${pressureEscalation.bootedCount} Booted simulator(s), but every candidate is protected by an ownership gate. Exact UDIDs and lease states are listed under pressureEscalation; any shutdown requires explicit user confirmation.`
        : coordinationRequest
          ? 'Pressure remains above the soft target with no proven-inactive device. The host Agent may request this oldest active owner to release the exact UDID; it must never stop or interrupt that task.'
        : (memory.pressure ? 'Pressure is confirmed, but no safely managed Simulator action exists. Active, manual, and unknown owners must be preserved.'
        : (agent.healthy ? 'No managed process pressure right now. The healthy device scheduler remains primary.'
        : `Device scheduler (${agent.scheduler}) is NOT healthy. Project Agents must invoke pressure/status themselves and install-agent --apply when supported.`)),
    });
  }

  async function buildPlan(args) {
    const policy = args.policy || loadPolicy();
    const roots = await resolveRoots(args);
    const agent = await deviceAgentStatus(deviceAgentOptions(policy));
    const processSlots = await inspectProcessSlotCapacity({
      processSlotReserve: args.processSlotReserve,
      processSlotWarnPercent: args.processSlotWarnPercent,
    });
    const memory = await memorySnapshot(args.memoryPressureFreeWarnPercent, {
      sampleCount: args.memoryPressureSampleCount,
      sampleIntervalMs: args.memoryPressureSampleIntervalMs,
      criticalSwapUsagePercent: args.criticalSwapUsagePercent,
      explicitLagObserved: args.simulatorLagObserved,
    });
    const windowsResources = await collectWindowsMaintenancePressure({ roots, args });
    const processInventory = await inspectBuildProcessInventory();
    const buildActivity = await inspectBuildActivity({ inventory: processInventory });
    const blocked = artifactCleanupGates(buildActivity);
    if (windowsResources && windowsResources.startAllowed !== true) for (const key of Object.keys(blocked)) blocked[key] = true;
    const getManagedProcessInventory = createManagedProcessInventoryReader();
    const managedProcesses = policy.cleanManagedProcesses === true
      ? await planManagedProcessCleanup({
        filePath: args.processFile,
        orphanGraceMinutes: policy.managedProcessOrphanGraceMinutes,
        heartbeatTtlMinutes: policy.managedProcessHeartbeatTtlMinutes,
        getInventory: getManagedProcessInventory,
      })
      : { available: true, filePath: args.processFile, registryCount: 0, actions: [], states: {}, error: '' };
    const taskArtifacts = policy.cleanTaskArtifacts === true
      ? await planTaskArtifactCleanup({
        ...taskArtifactCleanupOptions(policy, args.artifactFile),
        getInventory: getManagedProcessInventory,
      })
      : { available: true, filePath: args.artifactFile, registryCount: 0, actions: [], states: {}, error: '' };
    const hostCompanionPlan = policy.cleanHostCompanionProcesses === true
      ? planHostCompanionCleanup({ inventory: await inspectHostCompanionInventory(), policy })
      : { available: true, error: '', findings: { keepaliveOrphans: 0, duplicateFamilies: 0 }, actions: [], duplicateReports: [] };
    const {
      platform, devDir, sims, ownerInventory, leaseRegistry, classifiedDevices, simulatorAppIdle,
      coordinationRequest, pressureEscalation, owners, unresolvedOwners, actions,
    } = await collectSimulatorActions({
      args,
      policy,
      memory,
      devDir: process.platform === 'darwin' ? resolveDeveloperDir() : null,
      runCapture,
      processInventory,
    });
    // 各 collect 均为全量目录树遍历（外部卷上单次可达分钟级），并行执行
    // 显著缩短 plan 耗时；IO 密集任务并发不会相互阻塞。
    const [derived, simCaches, xcodeTestDevices, evidenceTasks, evidenceSnapshots, rustStaleDepBuckets, rustTargets, swiftBuilds, gradleBuilds, webBuilds, frontendCaches] = await Promise.all([
      platform === 'darwin' && policy.cleanDerivedData === true && !blocked.derivedData
        ? collectDerivedData(home('Library', 'Developer', 'Xcode', 'DerivedData'), args.idleDays)
        : Promise.resolve([]),
      platform === 'darwin' && policy.cleanCoreSimulatorCaches === true && !blocked.coreSimulatorCaches
        ? collectCoreSimulatorCaches(home('Library', 'Developer', 'CoreSimulator', 'Caches'), args.idleDays)
        : Promise.resolve([]),
      platform === 'darwin' && policy.cleanXcodeTestDevices === true && !blocked.xcodeTestDevices
        ? collectXCTestDevices(home('Library', 'Developer', 'XCTestDevices'), args.idleDays)
        : Promise.resolve([]),
      policy.cleanEvidenceBuilds === true && !blocked.evidenceBuilds
        ? collectAgedEvidenceTasks(roots, policy.evidenceGraceDays)
        : Promise.resolve([]),
      policy.cleanSupersededEvidenceSnapshots === true && !blocked.evidenceSnapshots
        ? collectSupersededEvidenceSnapshots(roots, policy.evidenceGraceDays)
        : Promise.resolve([]),
      policy.pruneRustStaleDeps === true && !blocked.rustStaleDeps
        ? discoverRustTargetDirs(roots).then((dirs) => collectRustStaleDepBuckets(dirs, policy.rustStalePruneDays))
        : Promise.resolve([]),
      policy.cleanRustTargets === true && !blocked.rustTargets
        ? collectRustTargets(roots, args.idleDays)
        : Promise.resolve([]),
      policy.cleanSwiftBuilds === true && !blocked.swiftBuilds
        ? collectSwiftBuilds(roots, args.idleDays)
        : Promise.resolve([]),
      policy.cleanGradleBuilds === true && !blocked.gradleBuilds
        ? collectGradleBuilds(roots, args.idleDays)
        : Promise.resolve([]),
      policy.cleanWebBuilds === true && !blocked.webBuilds
        ? collectProjectArtifactKind(roots, args.idleDays, 'webBuild.remove')
        : Promise.resolve([]),
      policy.cleanFrontendCaches === true && !blocked.frontendCaches
        ? collectProjectArtifactKind(roots, args.idleDays, 'frontendCache.remove')
        : Promise.resolve([]),
    ]);

    actions.push(...buildArtifactActions({
      derived,
      coreSimulatorCaches: simCaches,
      xcodeTestDevices,
      evidenceTasks,
      evidenceSnapshots,
      rustStaleDepBuckets,
      rustTargets,
      swiftBuilds,
      gradleBuilds,
      webBuilds,
      frontendCaches,
      managedProcesses,
      idleDays: args.idleDays,
      formatBytes,
    }));
    actions.push(...taskArtifacts.actions);
    actions.push(...hostCompanionPlan.actions);

    const bootedNow = sims.devices.filter((device) => device.state === 'Booted');
    return withMaintenanceEvidence({
      command: args.command,
      platform,
      roots,
      policy: {
        idleDays: args.idleDays,
        softBootedSimulatorTarget: args.softBootedTarget,
        processSlotReserve: args.processSlotReserve,
        processSlotWarnPercent: args.processSlotWarnPercent,
        heavyLaneMemoryPerUnitBytes: args.heavyLaneMemoryPerUnitBytes,
        heavyLaneMemoryReserveBytes: args.heavyLaneMemoryReserveBytes,
        heavyLaneElasticPercent: args.heavyLaneElasticPercent,
        heavyLaneMinimumCapacity: args.heavyLaneMinimumCapacity,
        memoryPressureFreeWarnPercent: args.memoryPressureFreeWarnPercent,
        memoryPressureSampleCount: args.memoryPressureSampleCount,
        simulatorLeaseHeartbeatTtlMinutes: args.leaseHeartbeatTtlMinutes,
        simulatorReuseGraceMinutes: args.simulatorReuseGraceMinutes,
        simulatorManualReservationMinutes: args.manualReservationMinutes,
        simulatorAppIdleGraceMinutes: args.simulatorAppIdleGraceMinutes,
        cleanDerivedData: Boolean(policy.cleanDerivedData),
        cleanRustTargets: Boolean(policy.cleanRustTargets),
        cleanSwiftBuilds: Boolean(policy.cleanSwiftBuilds),
        cleanGradleBuilds: Boolean(policy.cleanGradleBuilds),
        cleanCoreSimulatorCaches: Boolean(policy.cleanCoreSimulatorCaches),
        cleanXcodeTestDevices: Boolean(policy.cleanXcodeTestDevices),
        cleanEvidenceBuilds: Boolean(policy.cleanEvidenceBuilds),
        cleanSupersededEvidenceSnapshots: Boolean(policy.cleanSupersededEvidenceSnapshots),
        evidenceGraceDays: policy.evidenceGraceDays,
        pruneRustStaleDeps: Boolean(policy.pruneRustStaleDeps),
        rustStalePruneDays: policy.rustStalePruneDays,
        cleanWebBuilds: Boolean(policy.cleanWebBuilds),
        cleanFrontendCaches: Boolean(policy.cleanFrontendCaches),
        cleanManagedProcesses: Boolean(policy.cleanManagedProcesses),
        managedProcessHeartbeatTtlMinutes: policy.managedProcessHeartbeatTtlMinutes,
        managedProcessOrphanGraceMinutes: policy.managedProcessOrphanGraceMinutes,
        cleanTaskArtifacts: Boolean(policy.cleanTaskArtifacts),
        taskArtifactHeartbeatTtlMinutes: policy.taskArtifactHeartbeatTtlMinutes,
        taskArtifactOrphanGraceMinutes: policy.taskArtifactOrphanGraceMinutes,
        taskArtifactReclaimGraceMinutes: policy.taskArtifactReclaimGraceMinutes,
        cleanHostCompanionProcesses: Boolean(policy.cleanHostCompanionProcesses),
        hostCompanionOrphanGraceMinutes: policy.hostCompanionOrphanGraceMinutes,
        hostCompanionDuplicateWarnAgeMinutes: policy.hostCompanionDuplicateWarnAgeMinutes,
        hostCompanionDuplicateInstanceLimit: policy.hostCompanionDuplicateInstanceLimit,
      },
      agentInstalled: agent.installed,
      agentHealthy: agent.healthy,
      agentScheduler: agent.scheduler,
      processSlots,
      windowsResourceObservation: windowsResources,
      memory,
      buildActivity,
      cleanupDeferred: blocked,
      managedProcesses,
      taskArtifacts,
      hostCompanion: hostCompanionPlan,
      developerDir: devDir,
      simulators: {
        available: sims.available,
        booted: bootedNow.map((device) => {
          const classified = classifiedDevices.find((item) => item.udid === device.udid);
          return { udid: device.udid, name: device.name, leaseState: classified?.leaseState || 'UNKNOWN' };
        }),
        shutdown: sims.devices.filter((device) => device.state === 'Shutdown' && device.isAvailable).length,
        unavailable: sims.unavailable,
        competingOwners: owners.length,
        unresolvedOwners: unresolvedOwners.length,
        ownerInventoryAvailable: ownerInventory.available,
        leaseRegistryAvailable: leaseRegistry.available,
        appIdleGraceSatisfied: simulatorAppIdle.safe,
        appIdleReason: simulatorAppIdle.reason,
        leaseStates: Object.fromEntries(['ACTIVE', 'MANUAL_RESERVED', 'REUSE_GRACE', 'PROVEN_INACTIVE', 'UNKNOWN', 'INTERRUPTED'].map((state) => [state, classifiedDevices.filter((device) => device.leaseState === state).length])),
      },
      findings: {
        derivedData: derived.length,
        coreSimulatorCaches: simCaches.length,
        xcodeTestDevices: xcodeTestDevices.length,
        evidenceTasks: evidenceTasks.length,
        evidenceSnapshots: evidenceSnapshots.length,
        rustStaleDepBuckets: rustStaleDepBuckets.length,
        rustTargets: rustTargets.length,
        swiftBuilds: swiftBuilds.length,
        gradleBuilds: gradleBuilds.length,
        webBuilds: webBuilds.length,
        frontendCaches: frontendCaches.length,
        managedProcesses: managedProcesses.registryCount || 0,
        managedProcessActions: managedProcesses.actions.length,
        taskArtifacts: taskArtifacts.registryCount || 0,
        taskArtifactActions: taskArtifacts.actions.length,
        hostCompanionOrphans: hostCompanionPlan.findings.keepaliveOrphans,
        hostCompanionDuplicateFamilies: hostCompanionPlan.findings.duplicateFamilies,
        plannedActions: actions.length,
      },
      bytesReclaimable: actions.reduce((sum, action) => sum + (action.bytes || 0), 0),
      actions,
      coordinationRequest,
      pressureEscalation,
      guidance: processSlots.startAllowed !== true
        ? `Process-slot admission is blocked (${processSlots.reason}). Do not start another build or test lane; finish or clean only exact task-owned processes.`
        : Object.values(blocked).some(Boolean)
        ? 'Artifact cleanup was deferred for active build lanes (or unavailable process inventory); retry after builds finish. No build process is terminated.'
        : agent.healthy
        ? `Device scheduler (${agent.scheduler}) is healthy; Agents may rely on it and invoke this script when current-task pressure appears.`
        : `Device scheduler (${agent.scheduler}) is NOT healthy. Project Agents must run status/plan after Simulator or build-heavy work, install-agent --apply when supported, and apply safe reclaim actions.`,
    });
  }
  return { buildPressurePlan, buildPlan };
}
