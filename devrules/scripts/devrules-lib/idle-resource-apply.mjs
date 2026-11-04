import fsp from 'node:fs/promises';
import path from 'node:path';
import { artifactCleanupGates, cleanupGateForAction, createBoundedBuildActivityInspector } from './active-build-processes.mjs';
import { validateArtifactCleanupAction } from './idle-artifact-safety.mjs';
import { taskArtifactCleanupOptions } from './idle-resource-artifact-commands.mjs';
import { applyManagedProcessTermination } from './managed-process-registry.mjs';
import { applyTaskArtifactRemoval } from './task-artifact-cleanup.mjs';
import { applyHostCompanionTermination, HOST_COMPANION_TERMINATE_KIND, inspectHostCompanionInventory } from './host-companion-process-audit.mjs';
import { revalidateSimulatorQuit, revalidateSimulatorShutdown } from './simulator-maintenance.mjs';
import { resolveDeveloperDir } from './xcode-developer-dir.mjs';
import { blockedMaintenancePlan, withMaintenanceEvidence } from './idle-resource-plan-gates.mjs';

async function applyAction(action, devDir, runCapture) {
  if (action.kind === 'rustStaleDeps.prune') {
    const cutoffMs = Date.now() - action.pruneDays * 24 * 60 * 60 * 1000;
    let pruned = 0;
    let prunedBytes = 0;
    let entries;
    try {
      entries = await fsp.readdir(action.path, { withFileTypes: true });
    } catch (error) {
      return { ...action, applied: false, detail: `bucket unreadable: ${error?.code || 'error'}` };
    }
    for (const entry of entries) {
      const full = path.join(action.path, entry.name);
      const stat = await fsp.lstat(full).catch(() => null);
      if (!stat || stat.mtimeMs > cutoffMs) continue;
      await fsp.rm(full, { recursive: true, force: true });
      pruned += 1;
      prunedBytes += stat.size;
    }
    return { ...action, applied: true, detail: `pruned ${pruned} stale entries`, prunedEntries: pruned, prunedBytes };
  }
  if (action.kind === 'simulator.shutdown') {
    const result = await runCapture('xcrun', ['simctl', 'shutdown', action.udid], { DEVELOPER_DIR: devDir });
    return { ...action, applied: result.ok, detail: result.ok ? 'shutdown' : result.stderr.trim() };
  }
  if (action.kind === 'simulator.quitApp') {
    const result = await runCapture('osascript', ['-e', 'tell application "Simulator" to quit']);
    return { ...action, applied: result.ok, detail: result.ok ? 'quit Simulator.app' : result.stderr.trim() };
  }
  if (
    action.kind === 'derivedData.remove'
    || action.kind === 'rustTarget.remove'
    || action.kind === 'swiftBuild.remove'
    || action.kind === 'gradleBuild.remove'
    || action.kind === 'coreSimulatorCache.remove'
    || action.kind === 'xcodeTestDevice.remove'
    || action.kind === 'evidenceTask.remove'
    || action.kind === 'evidenceSnapshot.remove'
    || action.kind === 'webBuild.remove'
    || action.kind === 'frontendCache.remove'
  ) {
    await fsp.rm(action.path, { recursive: true, force: true });
    return { ...action, applied: true, detail: 'removed' };
  }
  return { ...action, applied: false, detail: 'unknown action' };
}

export async function applyIdleResourcePlan(plan, args, {
  runCapture, memorySnapshot, inspectCompanionInventory = inspectHostCompanionInventory, terminateCompanion,
} = {}) {
  plan = withMaintenanceEvidence(plan);
  if (!args.apply) {
    return { ...plan, applied: false, status: 'dry-run', results: plan.actions.map((action) => ({ ...action, applied: false })) };
  }
  if (typeof runCapture !== 'function' || typeof memorySnapshot !== 'function') return blockedMaintenancePlan(plan, 'maintenance adapters unavailable');
  if (plan.processSlots?.startAllowed !== true) return blockedMaintenancePlan(plan, `process-slot admission blocked: ${plan.processSlots?.reason || 'process-slot evidence unavailable'}`);
  if (plan.windowsResourceObservation && plan.windowsResourceObservation.available !== true) return blockedMaintenancePlan(plan, `Windows resource evidence unavailable: ${plan.windowsResourceObservation.reason}`);
  const results = [];
  const deferredCleanupGates = new Set();
  const inspectCurrentBuildActivity = createBoundedBuildActivityInspector();
  for (const action of plan.actions) {
    if (action.kind === HOST_COMPANION_TERMINATE_KIND) {
      results.push(await applyHostCompanionTermination(action, {
        policy: plan.policy,
        getInventory: inspectCompanionInventory,
        terminate: terminateCompanion,
      }));
      continue;
    }
    if (action.kind === 'managedProcess.terminate') {
      results.push(await applyManagedProcessTermination(action, {
        filePath: args.processFile,
        orphanGraceMinutes: plan.policy.managedProcessOrphanGraceMinutes,
        heartbeatTtlMinutes: plan.policy.managedProcessHeartbeatTtlMinutes,
      }));
      continue;
    }
    if (action.kind.startsWith('taskArtifact.')) {
      results.push(await applyTaskArtifactRemoval(
        action,
        taskArtifactCleanupOptions(plan.policy, args.artifactFile),
      ));
      continue;
    }
    if (action.kind === 'simulator.shutdown') {
      const validation = await revalidateSimulatorShutdown({
        action,
        args,
        devDir: resolveDeveloperDir(),
        runCapture,
        memorySnapshot,
      });
      if (!validation.safe) {
        results.push({ ...action, applied: false, deferred: true, detail: `apply-time simulator safety check: ${validation.reason}` });
        continue;
      }
    }
    if (action.kind === 'simulator.quitApp') {
      const validation = await revalidateSimulatorQuit({
        devDir: resolveDeveloperDir(),
        runCapture,
        leaseFile: args.leaseFile,
        idleGraceMinutes: args.simulatorAppIdleGraceMinutes,
      });
      if (!validation.safe) {
        results.push({ ...action, applied: false, deferred: true, detail: `apply-time Simulator quit safety check: ${validation.reason}` });
        continue;
      }
    }
    const gate = cleanupGateForAction(action.kind);
    if (gate) {
      if (deferredCleanupGates.has(gate)) {
        results.push({ ...action, applied: false, deferred: true, detail: 'cleanup lane was deferred by an earlier apply-time safety check' });
        continue;
      }
      const currentGates = artifactCleanupGates(await inspectCurrentBuildActivity());
      if (currentGates[gate]) {
        deferredCleanupGates.add(gate);
        results.push({ ...action, applied: false, deferred: true, detail: 'active build/runtime or unavailable process inventory' });
        continue;
      }
      // Partial Rust dependency pruning revalidates each child immediately
      // before deletion; the whole-tree identity contract does not apply.
      if (action.kind === 'rustStaleDeps.prune') {
        results.push(await applyAction(action, plan.developerDir, runCapture));
        continue;
      }
      const validation = await validateArtifactCleanupAction(action, {
        idleDays: action.kind === 'evidenceTask.remove' || action.kind === 'evidenceSnapshot.remove'
          ? (plan.policy?.evidenceGraceDays ?? args.idleDays)
          : args.idleDays,
      });
      if (!validation.safe) {
        results.push({ ...action, applied: false, deferred: true, detail: `apply-time artifact safety check: ${validation.reason}` });
        continue;
      }
    }
    results.push(await applyAction(action, plan.developerDir, runCapture));
  }
  const failed = results.filter((item) => item.applied === false && !item.deferred);
  const deferred = results.filter((item) => item.deferred);
  return {
    ...plan,
    applied: true,
    status: failed.length > 0 ? 'partial' : (deferred.length > 0 || plan.deferredChecks?.length > 0 ? 'deferred' : 'pass'),
    results,
  };
}
