import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { sumResourceWeights } from './resource-weight.mjs';

export const DEFAULT_READY_RESERVATION_MINUTES = 3;
export const EXECUTION_LANE_AGING_INTERVAL_HOURS = 6;
export const EXECUTION_LANE_MAX_AGING_BOOST = 4;

function normalizedPriority(entry) {
  const score = Number.isInteger(entry?.priority?.score) ? entry.priority.score : 4;
  const bandRank = Number.isInteger(entry?.priority?.bandRank) ? entry.priority.bandRank : 10;
  return { score: Math.min(10, Math.max(4, score)), bandRank };
}

export function executionLaneSchedulingPriority(entry, timestamp = new Date().toISOString()) {
  const priority = normalizedPriority(entry);
  const requestedMs = Date.parse(entry?.requestedAt || '');
  const nowMs = Date.parse(timestamp);
  const waitHours = Number.isFinite(requestedMs) && Number.isFinite(nowMs)
    ? Math.max(0, (nowMs - requestedMs) / 3_600_000)
    : 0;
  const agingBoost = priority.bandRank < 30
    ? Math.min(EXECUTION_LANE_MAX_AGING_BOOST, Math.floor(waitHours / EXECUTION_LANE_AGING_INTERVAL_HOURS))
    : 0;
  return {
    bandRank: priority.bandRank,
    score: priority.score,
    agingBoost,
    schedulingScore: priority.bandRank < 30 ? Math.min(8, priority.score + agingBoost) : priority.score,
  };
}

export function compareExecutionLaneQueuePriority(left, right, timestamp = new Date().toISOString()) {
  const leftPriority = executionLaneSchedulingPriority(left, timestamp);
  const rightPriority = executionLaneSchedulingPriority(right, timestamp);
  if (leftPriority.bandRank !== rightPriority.bandRank) return rightPriority.bandRank - leftPriority.bandRank;
  if (leftPriority.schedulingScore !== rightPriority.schedulingScore) {
    return rightPriority.schedulingScore - leftPriority.schedulingScore;
  }
  return left.sequence - right.sequence;
}

function strictlyHigherBasePriority(left, right) {
  const leftPriority = normalizedPriority(left);
  const rightPriority = normalizedPriority(right);
  return leftPriority.bandRank > rightPriority.bandRank
    || (leftPriority.bandRank === rightPriority.bandRank && leftPriority.score > rightPriority.score);
}

export function clearStaleExecutionLaneYieldRequests(registry, lane, timestamp) {
  let changed = false;
  const entries = registry.entries.map((entry) => {
    if (entry.lane !== lane || entry.state !== 'active' || !entry.yieldRequest) return entry;
    const request = entry.yieldRequest;
    const requester = registry.entries.find((candidate) => (
      candidate.lane === lane
      && candidate.projectId === request.requesterProjectId
      && candidate.taskId === request.requesterTaskId
      && candidate.attemptKey === request.requesterAttemptKey
      && candidate.state === 'queued'
    ));
    if (requester && strictlyHigherBasePriority(requester, entry)) return entry;
    const next = { ...entry };
    delete next.yieldRequest;
    changed = true;
    return next;
  });
  return changed ? { ...registry, updatedAt: timestamp, entries } : registry;
}

export function requestExecutionLanePriorityYield(registry, lane, requester, timestamp) {
  registry = clearStaleExecutionLaneYieldRequests(registry, lane, timestamp);
  const candidates = registry.entries
    .filter((entry) => entry.lane === lane && entry.state === 'active' && strictlyHigherBasePriority(requester, entry))
    .sort((left, right) => {
      const leftPriority = normalizedPriority(left);
      const rightPriority = normalizedPriority(right);
      if (leftPriority.bandRank !== rightPriority.bandRank) return leftPriority.bandRank - rightPriority.bandRank;
      if (leftPriority.score !== rightPriority.score) return leftPriority.score - rightPriority.score;
      return Date.parse(left.activatedAt || left.requestedAt) - Date.parse(right.activatedAt || right.requestedAt);
    });
  const candidate = candidates[0];
  if (!candidate) return { registry, yieldRequests: [] };
  const existingRequester = candidate.yieldRequest;
  if (existingRequester && !strictlyHigherBasePriority(requester, { priority: existingRequester.requesterPriority })) {
    return { registry, yieldRequests: [] };
  }
  const yieldRequest = {
    requestedAt: timestamp,
    requesterProjectId: requester.projectId,
    requesterTaskId: requester.taskId,
    requesterAttemptKey: requester.attemptKey,
    requesterPriority: requester.priority || { score: 4, bandRank: 10, band: 'standard' },
  };
  const entries = registry.entries.map((entry) => entry === candidate ? { ...entry, yieldRequest } : entry);
  return {
    registry: { ...registry, updatedAt: timestamp, entries },
    yieldRequests: [{
      event: 'safe-yield-requested',
      lane,
      ownerProjectId: candidate.projectId,
      ownerTaskId: candidate.taskId,
      ownerAttemptKey: candidate.attemptKey,
      requesterProjectId: requester.projectId,
      requesterTaskId: requester.taskId,
      requesterAttemptKey: requester.attemptKey,
      requesterPriority: yieldRequest.requesterPriority,
      instruction: 'yield only at the next native safe checkpoint; never terminate an in-flight atomic build or test command',
    }],
  };
}

export function requestHighestQueuedExecutionLanePriorityYield(registry, lane, timestamp) {
  const requester = registry.entries
    .filter((entry) => entry.lane === lane && entry.state === 'queued')
    .sort((left, right) => compareExecutionLaneQueuePriority(left, right, timestamp))[0];
  if (!requester) return { registry, yieldRequests: [] };
  return requestExecutionLanePriorityYield(registry, lane, requester, timestamp);
}

export function clearExecutionLaneReservation(entry) {
  const next = { ...entry };
  for (const key of ['reservationId', 'reservationExpiresAt', 'wakeState', 'wakeDispatchAttemptId', 'wakeDispatchedAt', 'wakeError']) {
    delete next[key];
  }
  return next;
}

export function occupiedExecutionLaneCount(registry, lane) {
  return sumResourceWeights(registry.entries
    .filter((entry) => entry.lane === lane && ['active', 'ready'].includes(entry.state))
    .map((entry) => executionLaneEntryOccupancy(entry)));
}

export function executionLaneOccupancySnapshot(
  registry,
  lane,
  timestamp,
  readyLeaseMs,
  { observedHeavyCount = 0, processInventoryAvailable = true } = {},
) {
  const laneEntries = registry.entries.filter((entry) => entry.lane === lane);
  const registeredActiveCount = sumResourceWeights(laneEntries.filter((entry) => entry.state === 'active')
    .map((entry) => executionLaneEntryOccupancy(entry)));
  const readyReservationCount = sumResourceWeights(laneEntries.filter((entry) => (
    entry.state === 'ready' && !executionLaneReadyEntryExpired(entry, timestamp, readyLeaseMs)
  )).map((entry) => executionLaneEntryOccupancy(entry)));
  const expiredReadyCount = laneEntries.filter((entry) => (
    executionLaneReadyEntryExpired(entry, timestamp, readyLeaseMs)
  )).length;
  const observed = processInventoryAvailable ? Math.max(0, Number(observedHeavyCount) || 0) : 0;
  return {
    registeredActiveCount,
    readyReservationCount,
    expiredReadyCount,
    observedHeavyCount: observed,
    foreignHeavyCount: processInventoryAvailable ? Math.max(0, observed - registeredActiveCount) : 0,
    effectiveOccupiedCount: sumResourceWeights([Math.max(registeredActiveCount, observed), readyReservationCount]),
    processInventoryAvailable,
  };
}

function reservationId(entry, timestamp) {
  return crypto.createHash('sha256')
    .update(`${entry.lane}\0${entry.projectId}\0${entry.taskId}\0${entry.attemptKey}\0${entry.sequence}\0${timestamp}`)
    .digest('hex')
    .slice(0, 24);
}

export function promoteQueuedExecutionLaneEntries(
  registry,
  lane,
  timestamp,
  {
    admissionAllowed = true,
    readyLeaseMs = DEFAULT_READY_RESERVATION_MINUTES * 60_000,
    requestingIdentity = null,
  } = {},
) {
  registry = clearStaleExecutionLaneYieldRequests(registry, lane, timestamp);
  if (!admissionAllowed) return { registry, resumeCandidates: [] };
  let available = Number(registry.capacities?.[lane] || 0) - occupiedExecutionLaneCount(registry, lane);
  if (available <= 0) return { registry, resumeCandidates: [] };
  const candidates = registry.entries
    .filter((entry) => entry.lane === lane
      && entry.state === 'queued'
      && entry.waitMode !== 'local'
      && (entry.wakeTarget || (
        requestingIdentity
        && entry.projectId === requestingIdentity.projectId
        && entry.taskId === requestingIdentity.taskId
        && entry.attemptKey === requestingIdentity.attemptKey
      )))
    .sort((left, right) => compareExecutionLaneQueuePriority(left, right, timestamp));
  const selected = [];
  for (const candidate of candidates) {
    const weight = executionLaneEntryOccupancy(candidate);
    if (weight > available) continue;
    selected.push(candidate);
    available -= weight;
  }
  candidates.length = 0;
  candidates.push(...selected);
  if (candidates.length === 0) return { registry, resumeCandidates: [] };
  const candidateSequences = new Set(candidates.map((entry) => entry.sequence));
  const entries = registry.entries.map((entry) => {
    if (!candidateSequences.has(entry.sequence)) return entry;
    const promoted = {
      ...clearExecutionLaneReservation(entry),
      state: 'ready',
      readyAt: timestamp,
      reservationExpiresAt: new Date(new Date(timestamp).getTime() + readyLeaseMs).toISOString(),
      wakeState: entry.wakeTarget ? 'armed' : 'failed',
      wakeError: entry.wakeTarget ? '' : 'no wake target is registered',
    };
    promoted.reservationId = reservationId(promoted, timestamp);
    return promoted;
  });
  const promotedRegistry = clearStaleExecutionLaneYieldRequests(
    { ...registry, updatedAt: timestamp, entries },
    lane,
    timestamp,
  );
  return {
    registry: promotedRegistry,
    resumeCandidates: promotedRegistry.entries
      .filter((entry) => candidateSequences.has(entry.sequence))
      .map((entry) => ({
        event: 'resource-ready',
        lane: entry.lane,
        projectId: entry.projectId,
        taskId: entry.taskId,
        attemptKey: entry.attemptKey,
        ...(entry.attemptId ? { attemptId: entry.attemptId } : {}),
        ...(entry.dependencyDigest ? { dependencyDigest: entry.dependencyDigest } : {}),
        state: 'ready',
        reservationId: entry.reservationId,
        reservationExpiresAt: entry.reservationExpiresAt,
        wakeTarget: entry.wakeTarget,
        priority: entry.priority,
      })),
  };
}

function readyExpiry(entry, readyLeaseMs) {
  const explicitExpiryMs = Date.parse(entry.reservationExpiresAt || '');
  const legacyReadyAtMs = Date.parse(entry.readyAt || '');
  const policyExpiryMs = Number.isFinite(legacyReadyAtMs) ? legacyReadyAtMs + readyLeaseMs : 0;
  if (!Number.isFinite(explicitExpiryMs)) return policyExpiryMs;
  if (!Number.isFinite(legacyReadyAtMs)) return explicitExpiryMs;
  // A released template may tighten the reservation bound while older devices
  // still carry a later explicit expiry. Applying the stricter bound here makes
  // the upgrade self-migrating on the next claim/watchdog without rewriting
  // state during a read-only status check.
  return Math.min(explicitExpiryMs, policyExpiryMs);
}

export function executionLaneReadyEntryExpired(entry, timestamp, readyLeaseMs) {
  return entry?.state === 'ready' && readyExpiry(entry, readyLeaseMs) < new Date(timestamp).getTime();
}

export function executionLaneNeedsWatchdog(entries, lane, readyReservationMinutes, nowMs = Date.now()) {
  return entries.some((entry) => entry.lane === lane && (
    entry.state === 'active' || entry.state === 'queued'
    || executionLaneReadyEntryExpired(entry, nowMs, readyReservationMinutes * 60_000)
  ));
}

export function requeueExpiredExecutionLaneEntries(registry, lane, timestamp, readyLeaseMs) {
  const nowMs = new Date(timestamp).getTime();
  let nextSequence = registry.nextSequence;
  const expired = [];
  const entries = registry.entries.map((entry) => {
    if (entry.lane !== lane || entry.state !== 'ready' || readyExpiry(entry, readyLeaseMs) >= nowMs) return entry;
    const wakeDisarmed = entry.wakeState === 'dispatched' && Boolean(entry.wakeTarget);
    expired.push({
      lane: entry.lane,
      projectId: entry.projectId,
      taskId: entry.taskId,
      attemptKey: entry.attemptKey,
      reservationId: entry.reservationId || '',
      event: 'resource-ready-expired',
      wakeDisarmed,
    });
    const queued = {
      ...clearExecutionLaneReservation(entry),
      state: wakeDisarmed ? 'parked' : 'queued',
      sequence: nextSequence,
      readyAt: '',
      ...(wakeDisarmed ? {
        parkedReason: 'automatic wake did not consume its reservation; a natural retry must create a new attempt',
        lastWakeFailure: {
          failedAt: timestamp,
          reason: 'successful wake did not consume its ready reservation before expiry; automatic wake was disarmed',
        },
      } : {}),
    };
    if (wakeDisarmed) delete queued.wakeTarget;
    nextSequence += 1;
    return queued;
  });
  return {
    registry: expired.length > 0 ? { ...registry, updatedAt: timestamp, nextSequence, entries } : registry,
    expiredReservations: expired,
  };
}

function phaseObservation(entry, phase) {
  return {
    lane: entry.lane, projectId: entry.projectId, taskId: entry.taskId, attemptKey: entry.attemptKey,
    ...(entry.attemptId ? { attemptId: entry.attemptId } : {}),
    ...(entry.dependencyDigest ? { dependencyDigest: entry.dependencyDigest } : {}),
    pid: entry.processIdentity?.pid || 0,
    processIdentity: entry.processIdentity ? { ...entry.processIdentity } : null,
    phase,
  };
}

// Ownership is persistent; heavy occupancy follows bounded current observations.
// This is part of the existing lane owner, not another scheduler or lease table.
export function executionLanePhaseObservations(registry, lane, inventory, timestamp) {
  if (inventory?.available !== true || !Array.isArray(inventory.processes)) return [];
  const nowMs = Date.parse(timestamp);
  const byPid = new Map(inventory.processes.map(p => [Number(p.pid), p]));
  return registry.entries.filter(e => e.lane === lane && e.state === 'active').map(entry => {
    const identity = entry.processIdentity;
    const previous = entry.resourcePhase;
    if (previous?.observedAt === timestamp) return phaseObservation(entry, previous);
    const age = nowMs - Date.parse(entry.activatedAt || entry.requestedAt);
    let state = age < 10_000 ? 'starting' : 'unknown';
    let quietSince = previous?.quietSince || '';
    let startTime = previous?.startTime || '';
    let samples = previous?.samples || 0;
    let observedCpuPercent = null;
    let observedRssBytes = 0;
    if (identity) {
      const observed = byPid.get(identity.pid);
      const expected = String(identity.executable).split(/[\\/]/).at(-1).toLowerCase();
      const actual = String(observed?.name || '').split(/[\\/]/).at(-1).toLowerCase();
      const birthMismatch = Boolean(startTime && observed?.startTime && startTime !== observed.startTime);
      const exact = Boolean(observed && expected === actual && !birthMismatch);
      // Windows has no POSIX process group. Follow bounded parent links on
      // every platform so child compilers still belong to the bound runner.
      const belongs = p => {
        if (Number(p.pid) === identity.pid || (identity.processGroupId > 1 && Number(p.pgid) === identity.processGroupId)) return true;
        const visited = new Set();
        let parent = Number(p.ppid || 0);
        while (parent > 1 && !visited.has(parent)) {
          if (parent === identity.pid) return true;
          visited.add(parent); parent = Number(byPid.get(parent)?.ppid || 0);
        }
        return false;
      };
      const group = inventory.processes.filter(belongs);
      if (exact && observed.startTime) startTime = observed.startTime;
      const heavy = group.some(p => Number(p.pid) !== identity.pid && p.activity === 'active' && p.activityReason !== 'managed admission wrapper is not the heavy child');
      const cpu = group.filter(p => Number.isFinite(p.cpuPercent));
      observedCpuPercent = cpu.length ? cpu.reduce((n, p) => n + p.cpuPercent, 0) : null;
      observedRssBytes = group.reduce((n, p) => n + (Number(p.rssBytes) || 0), 0);
      const counters = group.filter(p => Number.isFinite(p.cpuTimeSeconds));
      const cpuTimeSeconds = counters.length ? counters.reduce((n, p) => n + p.cpuTimeSeconds, 0) : null;
      const cpuDelta = exact && cpuTimeSeconds !== null && Number.isFinite(previous?.cpuTimeSeconds)
        ? cpuTimeSeconds - previous.cpuTimeSeconds : null;
      const sampleElapsedMs = nowMs - Date.parse(previous?.observedAt || '');
      // ps %cpu can retain a historic compile spike after the process becomes
      // quiet. Prefer interval CPU accounting whenever both counters exist.
      if (cpuDelta !== null && cpuDelta >= 0 && sampleElapsedMs > 0) observedCpuPercent = cpuDelta / (sampleElapsedMs / 1000) * 100;
      if (birthMismatch || (observed && expected !== actual)) state = 'released';
      else if (!observed && group.length === 0) state = 'released';
      else if (heavy || (observedCpuPercent !== null && observedCpuPercent >= 5)) {
        state = 'active'; quietSince = ''; samples = 0;
      // A 10 ms accounting tick or controller keepalive is not a heavy
      // phase. Real child build activity remains an independent signal.
      } else if (exact && (observedCpuPercent !== null || cpuDelta !== null)) {
        quietSince ||= timestamp;
        if (previous?.observedAt !== timestamp) samples += 1;
        state = samples >= 2 && nowMs - Date.parse(quietSince) >= 1_000 ? 'idle' : 'active';
      }
      return phaseObservation(entry, { state, observedAt: timestamp, quietSince, samples, startTime, observedCpuPercent, observedRssBytes, ...(cpuTimeSeconds !== null ? { cpuTimeSeconds } : {}) });
    }
    return phaseObservation(entry, { state, observedAt: timestamp, quietSince, samples, startTime, observedCpuPercent, observedRssBytes });
  });
}

export function reconcileExecutionLanePhases(registry, lane, observations, timestamp) {
  if (!Array.isArray(observations) || observations.length === 0) return registry;
  let changed = false;
  const nowMs = Date.parse(timestamp);
  const entries = registry.entries.map(entry => {
    if (entry.lane !== lane || entry.state !== 'active') return entry;
    const match = observations.find(o => o
      && ['lane', 'projectId', 'taskId', 'attemptKey', 'attemptId', 'dependencyDigest'].every(key => o[key] === entry[key])
      && o.pid === (entry.processIdentity?.pid || 0)
      && isDeepStrictEqual(o.processIdentity, entry.processIdentity || null));
    const phase = match?.phase;
    if (!phase || !['starting', 'active', 'idle', 'unknown', 'released'].includes(phase.state)) return entry;
    const observedMs = Date.parse(phase.observedAt);
    if (!Number.isFinite(observedMs) || nowMs - observedMs > 5_000 || observedMs > nowMs
      || observedMs < Date.parse(entry.resourcePhase?.observedAt || entry.activatedAt)
      || observedMs < Date.parse(entry.processIdentity?.boundAt)) return entry;
    if (JSON.stringify(entry.resourcePhase) === JSON.stringify(phase)) return entry;
    changed = true;
    return { ...entry, resourcePhase: phase };
  });
  return changed ? { ...registry, updatedAt: timestamp, entries } : registry;
}

export function executionLaneEntryOccupancy(entry) {
  if (entry.state === 'active' && ['idle', 'released'].includes(entry.resourcePhase?.state)) return 0;
  if (entry.resourceModel === 'physical-concurrency-v1') return entry.state === 'active' && entry.resourcePhase?.state === 'unknown' && !entry.processIdentity ? 0 : 1;
  return entry.resourceWeight || 1;
}

export function executionLaneAdmissionFence(registry, lane) {
  return crypto.createHash('sha256').update(JSON.stringify(registry.entries.filter(e => e.lane === lane && ['active', 'ready'].includes(e.state)).map(e => [e.projectId, e.taskId, e.attemptKey, e.state, e.sequence, e.activatedAt, e.reservationId || '', e.processIdentity || null, e.resourcePhase || null]))).digest('hex');
}
