import fsp from 'node:fs/promises';
import path from 'node:path';
import { inspectHostBootSession } from './host-boot-session.mjs';
import { listSimulators, inspectSimulatorOwners } from './simulator-runtime.mjs';
import { resolveDeveloperDir } from './xcode-developer-dir.mjs';
import { resolveSimulatorLeaseClaimPolicy } from './simulator-lease-claim-policy.mjs';
import { readSimulatorLeaseRegistry, runSimulatorLeaseCommand } from './simulator-lease-registry.mjs';
import { readExecutionLaneRegistry } from './execution-lane-registry.mjs';
import { inspectBuildProcessInventory } from './active-build-processes.mjs';

export const SIMULATOR_LEASE_COMMANDS = ['lease-status', 'lease-claim', 'lease-heartbeat', 'lease-reserve-manual', 'lease-release', 'lease-release-task', 'lease-migrate-families', 'lease-reconcile', 'lease-recover'];
function sameUdid(left, right) {
  return String(left || '').trim().toUpperCase() === String(right || '').trim().toUpperCase();
}

export async function runSimulatorLeaseCommandLine(args, { runCapture }) {
  let result;
  let deviceFamily = '', disposableLineage = null;
  let deviceFamiliesByUdid = {};
  let simulatorInventory = null;
  let ownerInventory = null;
  let taskInventory = null;
  let hostBootId = '';
  let sessionEpoch = '';
  let recoveryEvidence = null;
  const leaseCommands = new Set(['lease-claim', 'lease-heartbeat', 'lease-reserve-manual', 'lease-release', 'lease-release-task', 'lease-migrate-families', 'lease-reconcile', 'lease-recover']);
  if (leaseCommands.has(args.command)) {
    const bootSession = await inspectHostBootSession({ runCapture });
    hostBootId = bootSession.available ? bootSession.bootId : '';
    sessionEpoch = hostBootId;
  }
  if (['lease-claim', 'lease-migrate-families', 'lease-reconcile', 'lease-recover'].includes(args.command)) {
    const inventory = await listSimulators({ devDir: resolveDeveloperDir(), runCapture });
    simulatorInventory = inventory;
    if (!inventory.available && ['lease-claim', 'lease-migrate-families', 'lease-recover'].includes(args.command)) {
      result = { command: args.command, status: 'fail', applied: false, filePath: args.leaseFile, error: inventory.error || 'Simulator inventory unavailable; device family cannot be verified', leases: [] };
    } else {
      deviceFamiliesByUdid = Object.fromEntries(inventory.devices.filter((item) => item.isAvailable && ['iphone', 'ipad'].includes(item.deviceFamily)).map((item) => [item.udid, item.deviceFamily]));
      if (args.command === 'lease-claim') {
        const target = inventory.devices.find((item) => sameUdid(item.udid, args.udid) && item.isAvailable);
        if (!target) result = { command: args.command, status: 'fail', applied: false, filePath: args.leaseFile, error: `available Simulator ${args.udid} was not found`, leases: [] };
        else if (!['iphone', 'ipad'].includes(target.deviceFamily)) result = { command: args.command, status: 'fail', applied: false, filePath: args.leaseFile, error: `Simulator ${args.udid} has unknown device family`, leases: [] };
        else if (!args.artifactProjectRoot) {
          result = { command: args.command, status: 'fail', applied: false, filePath: args.leaseFile, error: 'lease-claim requires --project-root so device-family support can be verified from the project profile', leases: [] };
        } else {
          const profilePath = path.join(args.artifactProjectRoot, 'devrules', 'memory', 'ios-simulator-device-profile.json');
          let profile;
          try { profile = JSON.parse(await fsp.readFile(profilePath, 'utf8')); } catch (error) {
            result = { command: args.command, status: 'fail', applied: false, filePath: args.leaseFile, error: `project Simulator profile unavailable: ${error.message || String(error)}`, leases: [] };
          }
          if (profile) {
            const policy = resolveSimulatorLeaseClaimPolicy({ profile, devices: inventory.devices,
              projectId: args.projectId, udid: args.udid, sourceUdid: args.sourceUdid, disposableReason: args.disposableReason });
            if (!policy.allowed) result = { command: args.command, status: 'fail', applied: false, filePath: args.leaseFile, error: policy.error, profileIssues: policy.profileIssues, leases: [] };
            else ({ deviceFamily, lineage: disposableLineage } = policy);
          }
        }
      }
    }
  }
  if (!result && ['lease-reconcile', 'lease-recover'].includes(args.command)) {
    const leaseSnapshot = await readSimulatorLeaseRegistry({ filePath: args.leaseFile });
    const laneSnapshot = await readExecutionLaneRegistry({ filePath: args.executionLaneFile });
    const processInventory = await inspectBuildProcessInventory();
    ownerInventory = await inspectSimulatorOwners({
      runCapture,
      inventory: processInventory,
      leases: leaseSnapshot.registry.leases,
    });
    if (!hostBootId) {
      const bootSession = await inspectHostBootSession({ runCapture });
      hostBootId = bootSession.available ? bootSession.bootId : '';
      sessionEpoch = hostBootId;
    }
    if (args.command === 'lease-recover') {
      const target = simulatorInventory?.devices?.find((item) => sameUdid(item.udid, args.udid));
      const exactOwners = (ownerInventory.owners || []).filter((owner) => (owner.udids || []).some((value) => sameUdid(value, args.udid)));
      const unresolvedOwners = (ownerInventory.owners || []).filter((owner) => !Array.isArray(owner.udids) || owner.udids.length === 0);
      recoveryEvidence = {
        simulatorInventoryAvailable: simulatorInventory?.available === true,
        processInventoryAvailable: ownerInventory.available === true,
        exactDeviceObserved: Boolean(target),
        exactDeviceBooted: target?.state === 'Booted' && target?.isAvailable !== false,
        exactOwnerCount: exactOwners.length,
        unresolvedOwnerCount: unresolvedOwners.length,
      };
    }
    taskInventory = {
      available: laneSnapshot.available,
      entries: laneSnapshot.registry.entries,
      terminalAttempts: laneSnapshot.registry.terminalAttempts,
    };
  }
  if (!result) {
    result = await runSimulatorLeaseCommand({
      command: args.command,
      apply: args.apply,
      filePath: args.leaseFile,
      projectId: args.projectId,
      taskId: args.taskId,
      udid: args.udid,
      deviceFamily,
      sourceUdid: disposableLineage?.sourceUdid || '', disposableReason: disposableLineage?.disposableReason || '',
      deviceTypeIdentifier: disposableLineage?.deviceTypeIdentifier || '', runtimeIdentifier: disposableLineage?.runtimeIdentifier || '',
      deviceFamiliesByUdid,
      manualReservationMinutes: args.manualReservationMinutes,
      heartbeatTtlMinutes: args.leaseHeartbeatTtlMinutes,
      orphanGraceMinutes: args.simulatorLeaseOrphanGraceMinutes,
      reuseGraceMinutes: args.simulatorReuseGraceMinutes,
      hostBootId,
      sessionEpoch,
      ownerState: args.ownerState,
      recoveryReason: args.recoveryReason,
      recoveryEvidence,
      simulatorInventory,
      ownerInventory,
      taskInventory,
    });
  }
  return result;
}
