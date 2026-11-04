import os from 'node:os';

import { normalizeResourceWeight } from './resource-weight.mjs';

const GIB = 1024 ** 3;

export const DEFAULT_EXECUTION_RESOURCE_POLICY = Object.freeze({
  heavyLaneMemoryPerUnitBytes: 3 * GIB,
  heavyLaneMemoryReserveBytes: 4 * GIB,
  heavyLaneElasticPercent: 100,
  heavyLaneMinimumCapacity: 1,
  heavyLaneHealthyBaselineCapacity: 2,
});

function finiteNumber(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function positiveNumber(value, fallback) {
  const parsed = finiteNumber(value);
  return parsed !== null && parsed > 0 ? parsed : fallback;
}

function integerAtLeast(value, fallback, minimum = 1) {
  const parsed = finiteNumber(value);
  return Number.isInteger(parsed) && parsed >= minimum ? parsed : fallback;
}

function nonNegativeNumber(value, fallback = 0) {
  const parsed = finiteNumber(value);
  return parsed !== null && parsed >= 0 ? parsed : fallback;
}

function latestMemorySample(memory) {
  const samples = Array.isArray(memory?.samples) ? memory.samples : [];
  const valid = samples.map(finiteNumber).filter((value) => value !== null && value >= 0 && value <= 100);
  return valid.length > 0 ? valid[valid.length - 1] : null;
}

function memoryEvidence(memory = {}) {
  const totalBytes = positiveNumber(memory.totalBytes, os.totalmem());
  const sampledFreePercent = latestMemorySample(memory);
  const observedAvailablePercent = finiteNumber(memory.availablePercent);
  const hostFreePercent = finiteNumber(memory.hostFreePercent);
  const freeMemoryBytes = finiteNumber(memory.availableBytes) ?? finiteNumber(memory.freeBytes);
  const freePercent = observedAvailablePercent
    ?? sampledFreePercent
    ?? (freeMemoryBytes !== null && totalBytes > 0 ? freeMemoryBytes / totalBytes * 100 : hostFreePercent);
  const availableMemoryBytes = freePercent !== null && totalBytes > 0
    ? totalBytes * freePercent / 100
    : freeMemoryBytes;
  const unavailableDarwinSample = memory.samplingMode === 'unavailable' && process.platform === 'darwin';
  const available = !unavailableDarwinSample
    && totalBytes > 0
    && availableMemoryBytes !== null
    && availableMemoryBytes >= 0
    && freePercent !== null
    && freePercent >= 0
    && freePercent <= 100;
  return {
    available,
    totalBytes,
    availableMemoryBytes,
    freePercent,
    source: observedAvailablePercent !== null || sampledFreePercent !== null
      ? 'memory-pressure-sample'
      : 'host-memory-observation',
  };
}

function processEvidence(processSlots) {
  if (!processSlots || processSlots.supported === false) {
    return { available: true, startAllowed: true, reason: 'process-slot-check-not-applicable' };
  }
  return {
    available: processSlots.available === true,
    startAllowed: processSlots.available === true && processSlots.startAllowed === true,
    reason: processSlots.available === true
      ? (processSlots.startAllowed === true ? 'process-slot-capacity-available' : processSlots.reason || 'process-slot-reserve-reached')
      : processSlots.reason || 'process-slot-evidence-unavailable',
  };
}

/**
 * Resolve one device-wide heavy-work admission snapshot.
 *
 * The per-project Simulator limit is enforced by the Simulator lease registry;
 * this function only answers how many heavy units the current device can add.
 * `softUpperCapacity` is deliberately elastic: it can grow above the hardware
 * target when current memory and process-slot evidence still leaves room, but
 * it never authorizes a start while either signal is under pressure.
 */
export function evaluateExecutionResourceCapacity({
  lane = 'ios-heavy',
  activeCount = 0,
  requestedUnits = 1,
  memory = {},
  processSlots,
  memoryPerUnitBytes = DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMemoryPerUnitBytes,
  memoryReserveBytes = DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMemoryReserveBytes,
  elasticPercent = DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneElasticPercent,
  minimumCapacity = DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMinimumCapacity,
  healthyBaselineCapacity = DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneHealthyBaselineCapacity,
  learnedCapacity,
  memoryPressureFreeWarnPercent = 15,
} = {}) {
  const active = Number(nonNegativeNumber(activeCount).toFixed(1));
  const requested = normalizeResourceWeight(requestedUnits, 1);
  const perUnit = positiveNumber(memoryPerUnitBytes, DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMemoryPerUnitBytes);
  const reserve = positiveNumber(memoryReserveBytes, DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMemoryReserveBytes);
  const elasticity = Math.max(0, Math.min(100, finiteNumber(elasticPercent) ?? DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneElasticPercent));
  const minimum = integerAtLeast(minimumCapacity, DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneMinimumCapacity);
  const configuredHealthyBaseline = integerAtLeast(healthyBaselineCapacity, DEFAULT_EXECUTION_RESOURCE_POLICY.heavyLaneHealthyBaselineCapacity);
  const warningPercent = Math.max(1, Math.min(100, finiteNumber(memoryPressureFreeWarnPercent) ?? 15));
  const memoryState = memoryEvidence(memory);
  const processState = processEvidence(processSlots);
  const pressure = memory.pressure === true
    || (memoryState.freePercent !== null && memoryState.freePercent <= warningPercent);
  const targetCapacity = memoryState.available
    ? Math.max(minimum, Math.floor(Math.max(0, memoryState.totalBytes - reserve) / perUnit))
    : minimum;
  const softUpperCapacity = Math.max(
    targetCapacity,
    targetCapacity + Math.ceil(targetCapacity * elasticity / 100),
  );
  const adaptiveCapacity = Math.max(minimum, Math.min(
    softUpperCapacity,
    integerAtLeast(learnedCapacity, targetCapacity),
  ));
  const memoryHeadroomUnits = memoryState.available
    ? Math.max(0, (memoryState.availableMemoryBytes - reserve) / perUnit)
    : 0;
  const healthyBaseline = Math.max(minimum, Math.min(targetCapacity, configuredHealthyBaseline));
  // Capacity is a device budget, not a snapshot of currently free RAM. The
  // live pressure circuit breaker is re-evaluated before every admission; if
  // capacity were also reduced to free RAM, a healthy 24 GiB host could never
  // schedule its intended three weight-two builds because existing workloads
  // have already consumed part of that same RAM.
  const capacity = pressure ? Math.max(minimum, Math.ceil(active)) : Math.max(healthyBaseline, adaptiveCapacity);
  const capacityFits = active + requested <= capacity + 0.0001;
  const memoryHeadroomSufficient = memoryState.available
    && !pressure
    && memoryHeadroomUnits + 0.0001 >= requested;
  // Fractional headroom vs the requested weight is advisory context: capacity
  // is the device budget and the live pressure breaker governs memory safety.
  // Gating on absolute headroom would permanently block hosts whose running
  // workloads already hold most RAM even though no pressure is confirmed.
  const memoryCanAdd = memoryState.available && !pressure && capacityFits;
  const startAllowed = memoryCanAdd
    && processState.available
    && processState.startAllowed;
  const limitingSignals = [];
  if (!memoryState.available) limitingSignals.push('memory-evidence-unavailable');
  else if (pressure) limitingSignals.push('memory-pressure-confirmed');
  else if (!capacityFits) limitingSignals.push('weighted-capacity-exhausted');
  if (!memoryHeadroomSufficient) limitingSignals.push('memory-headroom-below-requested-weight');
  if (!processState.available) limitingSignals.push('process-slot-evidence-unavailable');
  else if (!processState.startAllowed) limitingSignals.push(processState.reason);
  return {
    lane,
    available: memoryState.available && processState.available,
    startAllowed,
    pressure,
    reason: startAllowed ? 'resource-capacity-available' : (limitingSignals[0] || 'resource-capacity-reached'),
    limitingSignals,
    activeCount: active,
    requestedUnits: requested,
    remainingCapacity: Number(Math.max(0, capacity - active).toFixed(1)),
    capacityFits,
    memoryHeadroomSufficient,
    memoryHeadroomUnits: Number(memoryHeadroomUnits.toFixed(2)),
    capacity,
    targetCapacity,
    softUpperCapacity,
    learnedCapacity: adaptiveCapacity,
    elasticPercent: elasticity,
    memoryPerUnitBytes: perUnit,
    memoryReserveBytes: reserve,
    minimumCapacity: minimum,
    healthyBaselineCapacity: healthyBaseline,
    minimumFloorApplied: active < minimum && memoryHeadroomUnits < requested,
    memory: {
      available: memoryState.available,
      totalBytes: memoryState.totalBytes,
      availableBytes: memoryState.availableMemoryBytes,
      freePercent: memoryState.freePercent,
      source: memoryState.source,
      pressure,
      warningPercent,
    },
    processSlots: {
      available: processState.available,
      startAllowed: processState.startAllowed,
      reason: processState.reason,
    },
  };
}

// Physical-phase admission is the live owner. Legacy weighted evaluation above
// remains readable for historical reports; its scalar is not a running lease.
export function evaluatePhysicalExecutionCapacity({ activePhases = 0, safeConcurrency = 1, memory = {}, processSlots, telemetryAvailable = true, criticalIo = false, criticalThermal = false, emergencyFreePercent = 3 } = {}) {
  const observedMemory = memoryEvidence(memory);
  const slots = processEvidence(processSlots);
  const safe = Math.max(1, Math.floor(Number(safeConcurrency) || 1));
  const burst = Math.max(1, Math.floor(safe * 0.5));
  const hardSignals = [];
  if (memory.criticalPressure === true || (observedMemory.available && observedMemory.freePercent <= emergencyFreePercent)) hardSignals.push('critical-memory-pressure');
  if (slots.available && !slots.startAllowed) hardSignals.push('process-slot-reserve-reached');
  if (criticalIo) hardSignals.push('critical-io-stall');
  if (criticalThermal) hardSignals.push('critical-thermal-pressure');
  const independentHealthy = observedMemory.available && slots.available && slots.startAllowed && hardSignals.length === 0;
  const degraded = !telemetryAvailable;
  const capacity = degraded ? 1 : safe + burst;
  const startAllowed = independentHealthy && activePhases < capacity;
  return { model: 'physical-concurrency-v1', available: observedMemory.available && slots.available, startAllowed, hardBlocked: hardSignals.length > 0, pressure: hardSignals.length > 0, softWarning: memory.pressure === true || (observedMemory.available && observedMemory.freePercent <= 15), capacity, targetCapacity: safe, safeConcurrency: safe, softUpperCapacity: safe + burst, requestedUnits: 1, activeCount: activePhases, remainingCapacity: Math.max(0, capacity - activePhases), capacityFits: activePhases < capacity, telemetryAvailable, degraded, reason: hardSignals[0] || (!independentHealthy ? 'independent-safety-evidence-unavailable' : !startAllowed ? 'soft-concurrency-wait' : degraded ? 'degraded-serial-progress' : activePhases >= safe ? 'exploration-soft-overcommit' : 'measured-phase-capacity-available'), limitingSignals: hardSignals, memory: { ...observedMemory, pressure: hardSignals.includes('critical-memory-pressure') }, processSlots: slots, emergencyFreePercent, weightAuthority: false };
}
