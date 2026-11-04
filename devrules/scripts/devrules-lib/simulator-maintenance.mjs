import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import {
  classifySimulatorDevices,
  evaluateSimulatorAppIdleGrace,
  selectPressureEscalation,
  selectSimulatorCoordinationRequest,
  selectSimulatorShutdowns,
  unresolvedSimulatorOwners,
  validateSimulatorShutdown,
} from './simulator-resource-policy.mjs';
import { inspectSimulatorOwners, listSimulators } from './simulator-runtime.mjs';
import { readSimulatorLeaseRegistry } from './simulator-lease-registry.mjs';

function simulatorDataMtime(device, unknownMtime = Date.now()) {
  if (!device?.dataPath) return unknownMtime;
  try {
    return fs.existsSync(device.dataPath) ? fs.statSync(device.dataPath).mtimeMs : 0;
  } catch {
    return unknownMtime;
  }
}

export async function collectSimulatorActions({
  args,
  policy,
  memory,
  devDir,
  runCapture,
  platform = process.platform,
  processInventory,
} = {}) {
  const sims = platform === 'darwin'
    ? await listSimulators({ devDir, runCapture })
    : { available: false, devices: [], unavailable: 0 };
  const leaseRegistry = await readSimulatorLeaseRegistry({ filePath: args.leaseFile });
  const ownerInventory = platform === 'darwin'
    ? await inspectSimulatorOwners({ runCapture, inventory: processInventory, leases: leaseRegistry.registry.leases })
    : { available: true, owners: [], error: '' };
  const owners = ownerInventory.owners;
  const actions = [];
  let classifiedDevices = [];
  let coordinationRequest = null;
  let pressureEscalation = null;
  let simulatorAppIdle = { safe: false, reason: 'simulator inventory is unavailable' };
  if (sims.available) {
    const observedAt = Date.now();
    const devices = sims.devices.map((device) => ({
      ...device,
      dataMtime: simulatorDataMtime(device, observedAt),
    }));
    const resourceOptions = {
      softBootedTarget: args.softBootedTarget,
      pressureConfirmed: memory.pressure,
      owners,
      ownerInventoryAvailable: ownerInventory.available,
      projectId: args.projectId,
      leases: leaseRegistry.registry.leases,
      leaseRegistryAvailable: leaseRegistry.available,
      leaseHeartbeatTtlMinutes: args.leaseHeartbeatTtlMinutes,
      reuseGraceMinutes: args.simulatorReuseGraceMinutes,
    };
    classifiedDevices = classifySimulatorDevices(devices, resourceOptions);
    actions.push(...selectSimulatorShutdowns(devices, resourceOptions));
    coordinationRequest = selectSimulatorCoordinationRequest(devices, resourceOptions);
    const shutdownPlanned = actions.some((action) => action.kind === 'simulator.shutdown');
    pressureEscalation = selectPressureEscalation(devices, { ...resourceOptions, shutdownPlanned });
    // Unavailable devices remain report-only. A count observed during planning
    // must never authorize `simctl delete unavailable`, which would delete a
    // different and potentially larger set at apply time.
    const booted = sims.devices.filter((device) => device.state === 'Booted');
    const plannedShutdowns = new Set(actions.filter((action) => action.kind === 'simulator.shutdown').map((action) => action.udid));
    const remainingBooted = booted.filter((device) => !plannedShutdowns.has(device.udid));
    simulatorAppIdle = evaluateSimulatorAppIdleGrace(leaseRegistry.registry.leases, {
      leaseRegistryAvailable: leaseRegistry.available,
      idleGraceMinutes: args.simulatorAppIdleGraceMinutes,
      activityTimestampsMs: devices.map((device) => Number(device.dataMtime || 0)),
    });
    if (
      policy.quitSimulatorAppWhenIdle === true
      && remainingBooted.length === 0
      && ownerInventory.available
      && owners.length === 0
      && simulatorAppIdle.safe
    ) {
      const simApp = await runCapture('pgrep', ['-x', 'Simulator']);
      if (simApp.ok && simApp.stdout.trim()) {
        actions.push({
          kind: 'simulator.quitApp',
          idleSinceMs: simulatorAppIdle.idleSinceMs,
          reason: `Simulator.app is running with zero booted devices; ${simulatorAppIdle.reason}`,
        });
      }
    }
  }
  return {
    platform,
    devDir,
    sims,
    ownerInventory,
    leaseRegistry,
    classifiedDevices,
    simulatorAppIdle,
    coordinationRequest,
    pressureEscalation,
    owners,
    unresolvedOwners: unresolvedSimulatorOwners(sims.devices, owners, { projectId: args.projectId }),
    actions,
  };
}

export async function revalidateSimulatorQuit({
  devDir,
  runCapture,
  leaseFile,
  idleGraceMinutes = 60,
  nowMs = Date.now(),
  readLeaseRegistry = readSimulatorLeaseRegistry,
} = {}) {
  const sims = await listSimulators({ devDir, runCapture });
  if (!sims.available) return { safe: false, reason: 'simulator inventory is unavailable' };
  if (sims.devices.some((device) => device.state === 'Booted' && device.isAvailable !== false)) {
    return { safe: false, reason: 'one or more Simulator devices are now Booted' };
  }
  const leaseRegistry = await readLeaseRegistry({ filePath: leaseFile });
  const ownerInventory = await inspectSimulatorOwners({ runCapture, leases: leaseRegistry.registry.leases });
  if (!ownerInventory.available) return { safe: false, reason: 'simulator owner inventory is unavailable' };
  if (ownerInventory.owners.length > 0) return { safe: false, reason: 'a Simulator or Xcode automation owner is active' };
  const appIdle = evaluateSimulatorAppIdleGrace(leaseRegistry.registry.leases, {
    leaseRegistryAvailable: leaseRegistry.available,
    idleGraceMinutes,
    activityTimestampsMs: sims.devices.map((device) => simulatorDataMtime(device, nowMs)),
    nowMs,
  });
  if (!appIdle.safe) return { safe: false, reason: appIdle.reason };
  const simulatorApp = await runCapture('pgrep', ['-x', 'Simulator']);
  if (!simulatorApp.ok || !simulatorApp.stdout.trim()) return { safe: false, reason: 'Simulator.app is no longer running' };
  return { safe: true, reason: `zero Booted devices, zero automation owners, and idle grace revalidated; ${appIdle.reason}` };
}

export async function revalidateSimulatorShutdown({
  action,
  args,
  devDir,
  runCapture,
  memorySnapshot,
} = {}) {
  const memory = await memorySnapshot(args.memoryPressureFreeWarnPercent, {
    sampleCount: args.memoryPressureSampleCount,
    sampleIntervalMs: args.memoryPressureSampleIntervalMs,
    criticalSwapUsagePercent: args.criticalSwapUsagePercent,
    explicitLagObserved: args.simulatorLagObserved,
  });
  const sims = await listSimulators({ devDir, runCapture });
  const leaseRegistry = await readSimulatorLeaseRegistry({ filePath: args.leaseFile });
  const ownerInventory = await inspectSimulatorOwners({ runCapture, leases: leaseRegistry.registry.leases });
  if (!sims.available) return { safe: false, reason: 'simulator inventory is unavailable', memory };
  return {
    ...validateSimulatorShutdown(action, sims.devices, {
      softBootedTarget: args.softBootedTarget,
      pressureConfirmed: memory.pressure,
      projectId: args.projectId,
      owners: ownerInventory.owners,
      ownerInventoryAvailable: ownerInventory.available,
      leases: leaseRegistry.registry.leases,
      leaseRegistryAvailable: leaseRegistry.available,
      leaseHeartbeatTtlMinutes: args.leaseHeartbeatTtlMinutes,
      reuseGraceMinutes: args.simulatorReuseGraceMinutes,
    }),
    memory,
  };
}

const PRESSURE_EPISODE_LIMIT = 10;
const PRESSURE_EPISODE_MIN_INTERVAL_MS = 60 * 60_000;

export function summarizePressureEpisodes(episodes, nowMs = Date.now()) {
  if (!Array.isArray(episodes) || episodes.length === 0) return { count7d: 0, latest: null };
  const weekAgoMs = nowMs - 7 * 24 * 60 * 60_000;
  const parsed = episodes
    .map((episode) => ({ ...episode, observedMs: Date.parse(episode?.observedAt || '') }))
    .filter((episode) => Number.isFinite(episode.observedMs));
  const sorted = [...parsed].sort((a, b) => b.observedMs - a.observedMs);
  return { count7d: sorted.filter((episode) => episode.observedMs >= weekAgoMs).length, latest: sorted[0] || null };
}

export async function recordPressureEpisode({ filePath, memory, escalation, nowMs = Date.now() }) {
  const existing = await fsp.readFile(filePath, 'utf8')
    .then((text) => JSON.parse(text))
    .catch(() => []);
  const episodes = Array.isArray(existing) ? existing : [];
  const latestMs = [...episodes]
    .map((episode) => Date.parse(episode?.observedAt || ''))
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => b - a)[0];
  if (Number.isFinite(latestMs) && nowMs - latestMs < PRESSURE_EPISODE_MIN_INTERVAL_MS) {
    return { recorded: false, reason: 'an episode was already recorded within the last hour' };
  }
  const validSamples = Array.isArray(memory?.samples) ? memory.samples.filter((value) => Number.isFinite(value)) : [];
  const entry = {
    observedAt: new Date(nowMs).toISOString(),
    freePercent: validSamples.length > 0
      ? Math.min(...validSamples)
      : (Number.isFinite(memory?.hostFreePercent) ? memory.hostFreePercent : null),
    swapUsedPercent: Number.isFinite(memory?.swap?.usedPercent) ? memory.swap.usedPercent : null,
    pressureReason: String(memory?.reason || ''),
    booted: Array.isArray(escalation?.booted)
      ? escalation.booted.map((device) => ({ udid: device.udid, name: device.name, leaseState: device.leaseState }))
      : [],
  };
  const next = [...episodes, entry].slice(-PRESSURE_EPISODE_LIMIT);
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  await fsp.writeFile(tmpPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  await fsp.rename(tmpPath, filePath);
  return { recorded: true, entry };
}
