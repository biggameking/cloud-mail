import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { normalizeResourceWeight } from './resource-weight.mjs';
import {
  normalizeWakeTarget,
  readyLeaseMilliseconds,
  executionIdentityFields,
  requireText,
  requireLane,
  requireIdentity,
  sameOwner,
  sameRetryScope,
  sameAttempt,
} from './execution-lane-identity.mjs';
import {
  DEFAULT_READY_RESERVATION_MINUTES,
  clearExecutionLaneReservation as clearReservation,
  executionLaneReadyEntryExpired as readyEntryExpired,
  occupiedExecutionLaneCount as occupiedCount,
  promoteQueuedExecutionLaneEntries as promoteQueued,
  requeueExpiredExecutionLaneEntries as requeueExpiredReady,
  requestHighestQueuedExecutionLanePriorityYield as requestHighestQueuedPriorityYield,
  requestExecutionLanePriorityYield as requestPriorityYield,
  compareExecutionLaneQueuePriority,
  reconcileExecutionLanePhases,
  executionLaneEntryOccupancy,
  executionLaneAdmissionFence,
} from './execution-lane-queue.mjs';
import {
  defaultProjectPriorityFile,
  priorityForExecutionEntry,
  readProjectPriorityRegistry,
} from './project-priority-registry.mjs';
import {
  defaultExecutionLaneFile,
  emptyExecutionLaneRegistry,
  readExecutionLaneRegistry,
  validExecutionLaneRegistry,
} from './execution-lane-storage.mjs';
import { supersedeParkedExecutionAttempt } from './execution-lane-parked-retry.mjs';
import { matchesExitedLaneAttempt } from './execution-lane-process-recovery.mjs';
import { resourceDeferralFields, resourceAwareRetryHistory, correctTerminalResourceDeferral } from './execution-resource-deferral.mjs';

export { DEFAULT_READY_RESERVATION_MINUTES } from './execution-lane-queue.mjs';
export { defaultExecutionLaneFile, emptyExecutionLaneRegistry, readExecutionLaneRegistry } from './execution-lane-storage.mjs';

const TERMINAL_HISTORY_LIMIT = 200;
const MAX_DIAGNOSED_RETRIES = 1;
const OUTCOMES = new Set(['passed', 'failed', 'blocked', 'cancelled']);
const AUTO_CAPACITY_LANES = new Set(['ios-heavy']);
function laneCapacity(registry, lane) {
  return registry.capacities[lane] || 0;
}

function capacityModes(capacities) {
  return Object.fromEntries(Object.keys(capacities || {}).map((lane) => [
    lane,
    AUTO_CAPACITY_LANES.has(lane) ? 'auto' : 'configured',
  ]));
}

function executionEntryWithPriority(entry, priorityRegistry, input, now) {
  const currentIdentity = input
    && entry.projectId === input.projectId
    && entry.taskId === input.taskId;
  const projectRoot = currentIdentity && input.projectRoot
    ? input.projectRoot
    : (entry.projectRoot || entry.wakeTarget?.cwd || '');
  const priority = priorityForExecutionEntry(entry, priorityRegistry, { projectRoot, now });
  return {
    ...entry,
    ...(projectRoot ? { projectRoot: path.resolve(projectRoot) } : {}),
    priority,
  };
}

function executionRegistryWithPriorities(registry, priorityRegistry, input, now) {
  return {
    ...registry,
    entries: registry.entries.map((entry) => executionEntryWithPriority(entry, priorityRegistry, input, now)),
  };
}

function requestedProjectPriority(identity, input) {
  return input.priority || {
    score: 4,
    baseScore: 4,
    manualScore: null,
    source: 'activity',
    lifecycle: 'development',
    launched: false,
    band: 'standard',
    bandRank: 10,
    activityStatus: 'missing',
    active: false,
    recentSubstantiveInteraction: false,
    lastInteractionAt: '',
    evaluatedAt: input.nowTimestamp || new Date().toISOString(),
  };
}

function queuePriorityYield(registry, identity, timestamp) {
  const requester = registry.entries.find((entry) => sameAttempt(entry, identity));
  if (!requester || requester.state !== 'queued') return { registry, yieldRequests: [] };
  return requestPriorityYield(registry, identity.lane, requester, timestamp);
}

function localWaiterSelected(registry, lane, requester, timestamp) {
  let available = laneCapacity(registry, lane) - occupiedCount(registry, lane);
  if (available <= 0) return false;
  const candidates = registry.entries
    .filter((entry) => entry.lane === lane
      && entry.state === 'queued'
      && entry.waitMode === 'local'
      && (entry.waiterIdentity || entry === requester))
    .sort((left, right) => compareExecutionLaneQueuePriority(left, right, timestamp));
  for (const candidate of candidates) {
    const weight = executionLaneEntryOccupancy(candidate);
    if (weight > available) continue;
    if (candidate === requester) return true;
    available -= weight;
  }
  return false;
}

function sameWaiterIdentity(entry, liveProcess) {
  if (!entry.waiterIdentity || !liveProcess) return false;
  const expectedName = path.basename(entry.waiterIdentity.executable).toLowerCase();
  const actualName = path.basename(String(liveProcess.name || liveProcess.executable || '')).toLowerCase();
  if (Number(liveProcess.pid || 0) !== entry.waiterIdentity.pid || !expectedName || expectedName !== actualName) return false;
  const expectedGroup = Number(entry.waiterIdentity.processGroupId || 0);
  return expectedGroup <= 0 || Number(liveProcess.pgid || liveProcess.processGroupId || 0) === expectedGroup;
}

function parkUnreachableLegacyOwnership(
  registry,
  lane,
  timestamp,
  liveWaiterIdentities = undefined,
  liveWaiterInventoryAvailable = false,
) {
  let changed = false;
  const completeWaiterInventory = liveWaiterInventoryAvailable === true && Array.isArray(liveWaiterIdentities);
  const entries = registry.entries.map((entry) => {
    if (entry.lane !== lane) return entry;
    const legacyQueued = entry.state === 'queued' && !entry.wakeTarget && entry.waitMode !== 'local';
    const liveWaiter = completeWaiterInventory
      ? liveWaiterIdentities.find((process) => Number(process.pid || 0) === entry.waiterIdentity?.pid)
      : undefined;
    const exitedLocalWaiter = entry.state === 'queued'
      && entry.waitMode === 'local'
      && entry.waiterIdentity
      && completeWaiterInventory
      && !sameWaiterIdentity(entry, liveWaiter);
    const processlessActive = entry.state === 'active' && entry.waitMode === undefined && !entry.processIdentity;
    if (!legacyQueued && !exitedLocalWaiter && !processlessActive) return entry;
    changed = true;
    const reason = processlessActive
      ? 'legacy whole-agent ownership has no exact heavy-process identity; live process inventory now governs occupancy and a natural retry must use heavy-run'
      : exitedLocalWaiter
        ? 'local waiter process is absent or has a different identity in a complete inventory; a natural retry must create a new attempt'
        : 'legacy queued attempt has no local waiter or exact wake target; a natural retry must create a new attempt';
    return {
      ...entry,
      state: 'parked',
      parkedReason: reason,
      lastWakeFailure: entry.lastWakeFailure || {
        failedAt: timestamp,
        reason,
      },
    };
  });
  return changed ? { ...registry, updatedAt: timestamp, entries } : registry;
}

function result(registry, fields = {}) {
  return {
    status: 'planned',
    mutates: true,
    startAllowed: false,
    resumeCandidates: [],
    yieldRequests: [],
    registry,
    ...fields,
  };
}

function activateEntry(entry, timestamp) {
  const active = { ...clearReservation(entry), state: 'active', activatedAt: timestamp, lastHeartbeatAt: timestamp };
  delete active.processIdentity;
  delete active.resourcePhase;
  return active;
}

function planExecutionLaneMutationInternal(registry, command, input, now = new Date()) {
  if (!validExecutionLaneRegistry(registry)) throw new Error('execution lane registry schema is invalid');
  const timestamp = now.toISOString();

  if (command === 'lane-reap') {
    const lane = requireLane(input);
    const attempts = Array.isArray(input.reapAttempts) ? input.reapAttempts : [];
    const matches = registry.entries.filter((entry) => entry.lane === lane && entry.state === 'active')
      .map((entry) => ({ entry, evidence: attempts.find((item) => matchesExitedLaneAttempt(entry, item)) }))
      .filter(({ evidence }) => evidence);
    const reaped = matches.map(({ entry }) => entry);
    if (reaped.length === 0) return result(registry, { status: 'reconciled', mutates: false, state: 'reconciled', reason: 'no process-bound active lease has proven exit evidence' });
    const reapedSet = new Set(reaped);
    const terminalAttempts = [...registry.terminalAttempts, ...reaped.map((entry) => ({
      lane: entry.lane, projectId: entry.projectId, taskId: entry.taskId, attemptKey: entry.attemptKey,
      ...(entry.attemptId ? { attemptId: entry.attemptId } : {}),
      ...(entry.dependencyDigest ? { dependencyDigest: entry.dependencyDigest } : {}),
      ...(entry.retryScope ? { retryScope: entry.retryScope } : {}),
      ...(entry.retryReason ? { retryReason: entry.retryReason } : {}),
      outcome: 'cancelled', finishedAt: timestamp,
    }))].slice(-TERMINAL_HISTORY_LIMIT);
    const next = { ...registry, updatedAt: timestamp, entries: registry.entries.filter((entry) => !reapedSet.has(entry)), terminalAttempts };
    const promoted = promoteQueued(next, lane, timestamp, { admissionAllowed: input.resourceAdmission?.startAllowed === true, readyLeaseMs: readyLeaseMilliseconds(input) });
    return result(promoted.registry, {
      state: 'reconciled', resumeCandidates: promoted.resumeCandidates,
      reapedAttempts: matches.map(({ evidence }) => evidence),
      reason: `${reaped.length} process-bound heavy lease(s) were released after exact exit evidence`,
    });
  }

  if (command === 'lane-reconcile') {
    const lane = requireLane(input);
    const requestedCapacity = Number(input.capacity ?? input.resourceAdmission?.capacity);
    if (!Number.isInteger(requestedCapacity) || requestedCapacity < 1) {
      return result(registry, {
        status: 'blocked', mutates: false, state: 'blocked',
        reason: `no live resource capacity was supplied for ${lane}`,
        resourceCapacity: input.resourceAdmission,
      });
    }
    const admissionAllowed = input.resourceAdmission?.startAllowed === true;
    const readyLeaseMs = readyLeaseMilliseconds(input);
    const capacityChanged = laneCapacity(registry, lane) !== requestedCapacity;
    const withCapacity = capacityChanged
      ? { ...registry, capacities: { ...registry.capacities, [lane]: requestedCapacity } }
      : registry;
    const parked = parkUnreachableLegacyOwnership(
      withCapacity,
      lane,
      timestamp,
      input.liveWaiterIdentities,
      input.liveWaiterInventoryAvailable,
    );
    const requeued = requeueExpiredReady(parked, lane, timestamp, readyLeaseMs);
    const promoted = promoteQueued(requeued.registry, lane, timestamp, { admissionAllowed, readyLeaseMs });
    const requestedYield = admissionAllowed
      ? { registry: promoted.registry, yieldRequests: [] }
      : requestHighestQueuedPriorityYield(promoted.registry, lane, timestamp);
    const changed = requestedYield.registry !== registry;
    return result(requestedYield.registry, {
      status: changed ? 'planned' : 'reconciled',
      mutates: changed,
      state: 'reconciled',
      capacity: requestedCapacity,
      resourceCapacity: input.resourceAdmission,
      resumeCandidates: promoted.resumeCandidates,
      yieldRequests: requestedYield.yieldRequests,
      expiredReservations: requeued.expiredReservations,
      reason: admissionAllowed
        ? 'live capacity reconciled with the priority and bounded-aging queue'
        : 'live capacity recorded; resource admission remains closed and the highest-priority waiter may request one lower-priority owner to yield safely',
    });
  }

  if (command === 'lane-configure') {
    const lane = requireLane(input);
    if (AUTO_CAPACITY_LANES.has(lane)) {
      return result(registry, {
        status: 'blocked',
        mutates: false,
        state: 'blocked',
        capacity: laneCapacity(registry, lane),
        reason: `${lane} capacity is derived from a live device resource snapshot; use lane-claim or lane-release instead of fixed configuration`,
      });
    }
    const capacity = Number(input.capacity);
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error('capacity must be an integer >= 1');
    if (capacity < occupiedCount(registry, lane)) {
      return result(registry, {
        status: 'blocked',
        mutates: false,
        state: 'blocked',
        capacity: laneCapacity(registry, lane),
        reason: `capacity ${capacity} is below current active/ready occupancy`,
      });
    }
    if (laneCapacity(registry, lane) === capacity) {
      return result(registry, {
        status: 'configured',
        mutates: false,
        state: 'configured',
        capacity,
        reason: `${lane} capacity is already ${capacity}`,
      });
    }
    const configured = {
      ...registry,
      updatedAt: timestamp,
      capacities: { ...registry.capacities, [lane]: capacity },
    };
    const promoted = promoteQueued(configured, lane, timestamp);
    return result(promoted.registry, {
      state: 'configured',
      capacity,
      resumeCandidates: promoted.resumeCandidates,
      reason: `${lane} capacity configured to ${capacity}`,
    });
  }

  const identity = requireIdentity(input);
  const wakeTarget = normalizeWakeTarget(input);
  const readyLeaseMs = readyLeaseMilliseconds(input);
  const requestedCapacity = Number(input.capacity ?? input.resourceAdmission?.capacity);
  const hasCapacitySnapshot = Number.isInteger(requestedCapacity) && requestedCapacity >= 1;
  let effectiveRegistry = hasCapacitySnapshot && laneCapacity(registry, identity.lane) !== requestedCapacity
    ? { ...registry, capacities: { ...registry.capacities, [identity.lane]: requestedCapacity } }
    : registry;
  const requeued = requeueExpiredReady(effectiveRegistry, identity.lane, timestamp, readyLeaseMs);
  effectiveRegistry = requeued.registry;
  const preflightMutated = effectiveRegistry !== registry;
  const expiredReservations = requeued.expiredReservations;
  const configuredCapacity = laneCapacity(effectiveRegistry, identity.lane);
  if (configuredCapacity < 1) {
    return result(effectiveRegistry, {
      status: 'blocked',
      mutates: false,
      state: 'blocked',
      reason: `no live resource capacity was supplied for ${identity.lane}; inspect the device before starting heavy work`,
      resourceCapacity: input.resourceAdmission,
    });
  }
  let ownerEntry = effectiveRegistry.entries.find((entry) => sameOwner(entry, identity));
  const terminal = effectiveRegistry.terminalAttempts.find((entry) => sameAttempt(entry, identity));
  const resourceAdmission = input.resourceAdmission;
  const admissionAllowed = resourceAdmission === undefined || resourceAdmission.startAllowed === true;
  const resourceReason = resourceAdmission?.reason || 'device resource admission is not available';

  if (command === 'lane-claim') {
    if (terminal) {
      return result(effectiveRegistry, {
        status: 'blocked',
        mutates: false,
        state: 'blocked',
        entry: terminal,
        reason: `attempt already ended with outcome ${terminal.outcome}; change the attempt key before rerunning`,
      });
    }
    const { priorTaskTerminal, priorNeedsRetryGuard, failedTaskAttempts } = resourceAwareRetryHistory(
      effectiveRegistry.terminalAttempts, entry => sameOwner(entry, identity) && sameRetryScope(entry, identity));
    if (priorNeedsRetryGuard && priorTaskTerminal?.dependencyDigest
      && priorTaskTerminal.dependencyDigest === identity.dependencyDigest) {
      return result(effectiveRegistry, {
        status: 'blocked',
        mutates: false,
        state: 'blocked',
        entry: priorTaskTerminal,
        reason: 'dependency evidence is unchanged since the prior terminal attempt; do not retry without a new dependency digest',
      });
    }
    const maxAttempts = Math.max(1, Math.min(10, Number(input.maxAttempts) || 3));
    if (priorNeedsRetryGuard && failedTaskAttempts.length >= maxAttempts) {
      const diagnosedRetries = failedTaskAttempts.filter((entry) => entry.retryReason).length;
      if (!identity.retryReason || diagnosedRetries >= MAX_DIAGNOSED_RETRIES) {
        const reason = diagnosedRetries >= MAX_DIAGNOSED_RETRIES
          ? `bounded diagnosed retry limit reached (${MAX_DIAGNOSED_RETRIES}); new task authority is required`
          : `bounded retry limit reached (${maxAttempts}); an explicit owner diagnosis is required with --retry-reason`;
        return result(effectiveRegistry, {
          status: 'blocked', mutates: false, state: 'blocked', entry: priorTaskTerminal,
          reason,
        });
      }
    }
    const retryBackoffMs = Math.max(0, Math.min(60 * 60 * 1000, Number(input.retryBackoffMs) || 30_000));
    const priorFinishedAt = Date.parse(priorTaskTerminal?.finishedAt || '');
    const retryAfterMs = Number.isFinite(priorFinishedAt)
      ? Math.max(0, retryBackoffMs - (now.getTime() - priorFinishedAt))
      : 0;
    if (priorNeedsRetryGuard && retryAfterMs > 0) {
      return result(effectiveRegistry, {
        status: 'waiting', mutates: false, state: 'backoff', entry: priorTaskTerminal,
        retryAfterMs,
        reason: `changed dependency evidence is eligible after ${retryAfterMs}ms bounded retry backoff`,
      });
    }
    if (priorTaskTerminal && priorTaskTerminal.outcome !== 'passed') {
      effectiveRegistry = {
        ...effectiveRegistry,
        terminalAttempts: effectiveRegistry.terminalAttempts.map((entry) => (
          entry === priorTaskTerminal ? { ...entry, supersededByAttemptId: identity.attemptId } : entry
        )),
      };
    }
    if (ownerEntry && !sameAttempt(ownerEntry, identity)) {
      if (ownerEntry.state !== 'parked') {
        return result(effectiveRegistry, { status: 'blocked', mutates: false, state: 'blocked', entry: ownerEntry, reason: 'the same task already owns a different attempt in this lane; release it first' });
      }
      effectiveRegistry = supersedeParkedExecutionAttempt(
        effectiveRegistry, ownerEntry, identity, timestamp, TERMINAL_HISTORY_LIMIT,
      ); ownerEntry = undefined;
    }
    if (ownerEntry?.state === 'active') {
      return result(effectiveRegistry, {
        status: 'waiting',
        mutates: preflightMutated,
        state: 'active',
        entry: ownerEntry,
        reason: 'attempt is already active; do not start a second process',
      });
    }
    if (ownerEntry?.state === 'parked') {
      return result(effectiveRegistry, {
        status: 'blocked',
        mutates: preflightMutated,
        state: 'parked',
        entry: ownerEntry,
        reason: ownerEntry.parkedReason || 'attempt is parked; create a new attempt key before rerunning',
      });
    }
    let claimRegistry = effectiveRegistry;
    let claimOwner = ownerEntry;
    if (claimOwner?.state === 'queued') {
      const requestedPriority = requestedProjectPriority(identity, { ...input, nowTimestamp: timestamp });
      const ownerNeedsRefresh = JSON.stringify(claimOwner.priority || null) !== JSON.stringify(requestedPriority)
        || (input.projectRoot && claimOwner.projectRoot !== path.resolve(input.projectRoot));
      if ((wakeTarget && JSON.stringify(claimOwner.wakeTarget || null) !== JSON.stringify(wakeTarget)) || ownerNeedsRefresh) {
        const armed = {
          ...claimOwner,
          ...executionIdentityFields(identity, input, timestamp),
          ...(wakeTarget ? { wakeTarget } : {}),
          ...(input.projectRoot ? { projectRoot: path.resolve(input.projectRoot) } : {}),
          priority: requestedPriority,
        };
        claimRegistry = {
          ...claimRegistry,
          updatedAt: timestamp,
          entries: claimRegistry.entries.map((entry) => entry === claimOwner ? armed : entry),
        };
        claimOwner = armed;
      }
      if (!admissionAllowed) {
        const requestedYield = queuePriorityYield(claimRegistry, identity, timestamp);
        return result(requestedYield.registry, {
          status: 'queued', mutates: requestedYield.registry !== registry,
          state: 'queued-resource', entry: requestedYield.registry.entries.find((entry) => sameAttempt(entry, identity)),
          resourceCapacity: resourceAdmission, expiredReservations,
          yieldRequests: requestedYield.yieldRequests,
          reason: wakeTarget
            ? 'attempt remains queued; exact wake target is registered and resource admission is still closed; a lower-priority owner may yield only at a safe checkpoint'
            : `attempt remains queued because ${resourceReason}`,
        });
      }
      if (claimOwner.waitMode === 'local') {
        if (!localWaiterSelected(claimRegistry, identity.lane, claimOwner, timestamp)) {
          return result(claimRegistry, {
            status: 'queued', mutates: claimRegistry !== registry, state: 'queued-resource', entry: claimOwner,
            resourceCapacity: resourceAdmission, expiredReservations,
            reason: 'a higher-priority or better-fitting local heavy waiter owns the next available capacity',
          });
        }
        const active = activateEntry(claimOwner, timestamp);
        return result({ ...claimRegistry, updatedAt: timestamp, entries: claimRegistry.entries.map((entry) => entry === claimOwner ? active : entry) }, {
          state: 'active', startAllowed: true, entry: active, resourceCapacity: resourceAdmission, expiredReservations,
          reason: 'local heavy waiter admitted in priority, age, and weight order',
        });
      }
      const promoted = promoteQueued(claimRegistry, identity.lane, timestamp, {
        admissionAllowed,
        readyLeaseMs,
        requestingIdentity: identity,
      });
      claimRegistry = promoted.registry;
      claimOwner = claimRegistry.entries.find((entry) => sameOwner(entry, identity));
      if (claimOwner?.state === 'ready') {
        const active = activateEntry(claimOwner, timestamp);
        const resumeCandidates = promoted.resumeCandidates.filter((candidate) => !(
          candidate.projectId === identity.projectId
          && candidate.taskId === identity.taskId
          && candidate.attemptKey === identity.attemptKey
        ));
        return result({
          ...claimRegistry,
          updatedAt: timestamp,
          entries: claimRegistry.entries.map((entry) => entry === claimOwner ? active : entry),
        }, {
          state: 'active', startAllowed: true, entry: active,
          resourceCapacity: resourceAdmission, resumeCandidates, expiredReservations,
          reason: 'fresh device capacity admitted the queued attempt in priority and bounded-aging order',
        });
      }
      const requestedYield = queuePriorityYield(claimRegistry, identity, timestamp);
      return result(requestedYield.registry, {
        status: 'queued', mutates: requestedYield.registry !== registry,
        state: 'queued-resource', entry: requestedYield.registry.entries.find((entry) => sameAttempt(entry, identity)),
        resourceCapacity: resourceAdmission,
        resumeCandidates: promoted.resumeCandidates,
        yieldRequests: requestedYield.yieldRequests,
        expiredReservations,
        reason: 'fresh capacity was assigned by project priority and waiting age; this attempt remains queued',
      });
    }
    if (claimOwner?.state === 'ready') {
      if (!admissionAllowed) {
        return result(effectiveRegistry, {
          status: 'waiting',
          mutates: preflightMutated,
          state: 'ready',
          entry: claimOwner,
          resourceCapacity: resourceAdmission,
          reason: `queued admission is ready but ${resourceReason}`,
        });
      }
      const active = activateEntry(claimOwner, timestamp);
      return result({
        ...effectiveRegistry,
        updatedAt: timestamp,
        entries: effectiveRegistry.entries.map((entry) => entry === claimOwner ? active : entry),
      }, {
        state: 'active',
        startAllowed: true,
        entry: active,
        resourceCapacity: resourceAdmission,
        reason: 'reserved queue admission consumed',
      });
    }

    if (!admissionAllowed) {
      const entry = {
        ...identity,
        ...executionIdentityFields(identity, input, timestamp),
        ...(input.projectRoot ? { projectRoot: path.resolve(input.projectRoot) } : {}),
        priority: requestedProjectPriority(identity, { ...input, nowTimestamp: timestamp }),
        state: 'queued',
        sequence: effectiveRegistry.nextSequence,
        requestedAt: timestamp,
        activatedAt: '',
        readyAt: '',
        lastHeartbeatAt: '',
        ...(wakeTarget ? { wakeTarget } : {}),
      };
      const queuedRegistry = {
        ...effectiveRegistry,
        updatedAt: timestamp,
        nextSequence: effectiveRegistry.nextSequence + 1,
        entries: [...effectiveRegistry.entries, entry],
      };
      const requestedYield = queuePriorityYield(queuedRegistry, identity, timestamp);
      return result(requestedYield.registry, {
        status: 'queued',
        state: 'queued-resource',
        startAllowed: false,
        entry,
        yieldRequests: requestedYield.yieldRequests,
        resourceCapacity: resourceAdmission,
        capacity: configuredCapacity,
        reason: `device resource admission queued this attempt: ${resourceReason}`,
      });
    }

    const promoted = promoteQueued(effectiveRegistry, identity.lane, timestamp, { admissionAllowed, readyLeaseMs });
    const capacity = laneCapacity(promoted.registry, identity.lane);
    const requestedWeight = resourceAdmission?.model === 'physical-concurrency-v1' ? 1 : normalizeResourceWeight(input.resourceWeight, 1);
    let canStart = occupiedCount(promoted.registry, identity.lane) + requestedWeight <= capacity;
    const entry = {
      ...identity,
      ...executionIdentityFields(identity, input, timestamp),
      ...(input.projectRoot ? { projectRoot: path.resolve(input.projectRoot) } : {}),
      priority: requestedProjectPriority(identity, { ...input, nowTimestamp: timestamp }),
      state: canStart ? 'active' : 'queued',
      sequence: promoted.registry.nextSequence,
      requestedAt: timestamp,
      activatedAt: canStart ? timestamp : '',
      readyAt: '',
      lastHeartbeatAt: canStart ? timestamp : '',
      ...(wakeTarget ? { wakeTarget } : {}),
    };
    if (entry.waitMode === 'local') {
      const provisionalEntry = { ...entry, state: 'queued', activatedAt: '', lastHeartbeatAt: '' };
      const provisionalRegistry = { ...promoted.registry, entries: [...promoted.registry.entries, provisionalEntry] };
      canStart = canStart && localWaiterSelected(provisionalRegistry, identity.lane, provisionalEntry, timestamp);
      entry.state = canStart ? 'active' : 'queued';
      entry.activatedAt = canStart ? timestamp : '';
      entry.lastHeartbeatAt = canStart ? timestamp : '';
    }
    const nextRegistry = {
      ...promoted.registry,
      updatedAt: timestamp,
      nextSequence: promoted.registry.nextSequence + 1,
      entries: [...promoted.registry.entries, entry],
    };
    const requestedYield = canStart ? { registry: nextRegistry, yieldRequests: [] } : queuePriorityYield(nextRegistry, identity, timestamp);
    return result(requestedYield.registry, {
      status: canStart ? 'planned' : 'queued',
      state: canStart ? 'active' : 'queued-resource',
      startAllowed: canStart,
      entry,
      resumeCandidates: promoted.resumeCandidates,
      yieldRequests: requestedYield.yieldRequests,
      expiredReservations,
      resourceCapacity: resourceAdmission,
      capacity,
      reason: canStart ? 'device execution lane admitted' : 'device execution lane queued by project priority and waiting age',
    });
  }

  if (!ownerEntry || !sameAttempt(ownerEntry, identity)) {
    if (command === 'lane-release' && terminal) {
      if (input.resourceDeferralReceipt && terminal.outcome === 'failed') {
        return correctTerminalResourceDeferral(registry, terminal, ownerEntry, input.resourceDeferralReceipt, timestamp, result);
      }
      return result(registry, {
        status: 'released',
        mutates: false,
        state: 'terminal',
        entry: terminal,
        reason: 'attempt was already released',
      });
    }
    return result(effectiveRegistry, {
      status: 'blocked',
      mutates: false,
      state: 'blocked',
      resourceCapacity: resourceAdmission,
      reason: `no matching ${identity.lane} attempt is owned by ${identity.projectId}/${identity.taskId}`,
    });
  }

  if (command === 'lane-bind') {
    if (ownerEntry.state !== 'active') {
      return result(effectiveRegistry, { status: 'blocked', mutates: false, state: ownerEntry.state, entry: ownerEntry, reason: 'only an active attempt can bind a heavy process' });
    }
    const pid = Number(input.pid);
    const processGroupId = Number(input.processGroupId || 0);
    const controllerPid = Number(input.controllerPid || 0);
    const executable = requireText(input, 'executable');
    const controllerExecutable = controllerPid > 0 ? requireText(input, 'controllerExecutable') : '';
    if (!Number.isInteger(pid) || pid < 1) throw new Error('pid must be a positive integer');
    if (!Number.isInteger(processGroupId) || processGroupId < 0) throw new Error('processGroupId must be a non-negative integer');
    if (!Number.isInteger(controllerPid) || controllerPid < 0) throw new Error('controllerPid must be a non-negative integer');
    const bound = {
      ...ownerEntry,
      processIdentity: {
        pid, processGroupId, executable, boundAt: timestamp,
        ...(controllerPid > 0 ? { controllerPid, controllerExecutable } : {}),
      },
    };
    delete bound.resourcePhase;
    return result({ ...effectiveRegistry, updatedAt: timestamp, entries: effectiveRegistry.entries.map((entry) => entry === ownerEntry ? bound : entry) }, {
      state: 'active', entry: bound, reason: 'heavy process identity bound to active lease',
    });
  }

  if (['lane-wake-dispatch', 'lane-wake-dispatched', 'lane-wake-failed'].includes(command)) {
    if (ownerEntry.state !== 'ready') {
      return result(effectiveRegistry, { status: 'blocked', mutates: false, state: ownerEntry.state, entry: ownerEntry, reason: 'only a ready reservation can be dispatched' });
    }
    const requestedReservation = requireText(input, 'reservationId');
    if (ownerEntry.reservationId !== requestedReservation) {
      return result(effectiveRegistry, { status: 'blocked', mutates: false, state: 'ready', entry: ownerEntry, reason: 'reservationId does not match the current ready reservation' });
    }
    const dispatchAttemptId = requireText(input, 'dispatchAttemptId');
    if (command === 'lane-wake-failed') {
      const validationFailure = ownerEntry.wakeState === 'armed';
      const ownedDispatchFailure = ownerEntry.wakeState === 'dispatching'
        && ownerEntry.wakeDispatchAttemptId === dispatchAttemptId;
      if (!validationFailure && !ownedDispatchFailure) {
        return result(effectiveRegistry, { status: 'blocked', mutates: false, state: 'ready', entry: ownerEntry, reason: 'wake failure does not own an armed or currently dispatching reservation' });
      }
      const failed = {
        ...clearReservation(ownerEntry),
        state: 'parked',
        sequence: effectiveRegistry.nextSequence,
        readyAt: '',
        lastWakeFailure: {
          failedAt: timestamp,
          reason: String(input.wakeError || 'wake process could not be started').slice(0, 500),
        },
        parkedReason: 'wake target is unreachable; a natural retry must create a new attempt',
      };
      delete failed.wakeTarget;
      const failedRegistry = {
        ...effectiveRegistry,
        updatedAt: timestamp,
        nextSequence: effectiveRegistry.nextSequence + 1,
        entries: effectiveRegistry.entries.map((entry) => entry === ownerEntry ? failed : entry),
      };
      return result(failedRegistry, {
        state: 'parked', entry: failed,
        reason: 'wake dispatch failed; reservation was released and the unreachable attempt was parked',
      });
    }
    if (command === 'lane-wake-dispatch') {
      if (!ownerEntry.wakeTarget) {
        return result(effectiveRegistry, { status: 'blocked', mutates: false, state: 'ready', entry: ownerEntry, reason: 'no wake target is registered' });
      }
      if (ownerEntry.wakeState === 'dispatching' || ownerEntry.wakeState === 'dispatched') {
        return result(effectiveRegistry, { status: 'waiting', mutates: false, state: 'ready', entry: ownerEntry, reason: 'ready reservation already has a wake dispatch' });
      }
      const dispatched = { ...ownerEntry, wakeState: 'dispatching', wakeDispatchAttemptId: dispatchAttemptId, wakeDispatchedAt: timestamp, wakeError: '' };
      return result({ ...effectiveRegistry, updatedAt: timestamp, entries: effectiveRegistry.entries.map((entry) => entry === ownerEntry ? dispatched : entry) }, {
        state: 'ready', entry: dispatched, reason: 'wake dispatch claimed',
      });
    }
    if (ownerEntry.wakeDispatchAttemptId !== dispatchAttemptId) {
      return result(effectiveRegistry, { status: 'blocked', mutates: false, state: 'ready', entry: ownerEntry, reason: 'dispatchAttemptId does not own the current wake dispatch' });
    }
    if (command === 'lane-wake-dispatched') {
      const dispatched = { ...ownerEntry, wakeState: 'dispatched', wakeError: '' };
      return result({ ...effectiveRegistry, updatedAt: timestamp, entries: effectiveRegistry.entries.map((entry) => entry === ownerEntry ? dispatched : entry) }, {
        state: 'ready', entry: dispatched, reason: 'wake process started; the reservation remains pending until lane-claim consumes it',
      });
    }
  }

  if (command === 'lane-heartbeat') {
    if (ownerEntry.state !== 'active') {
      return result(registry, {
        status: 'blocked',
        mutates: false,
        state: ownerEntry.state === 'queued' ? 'queued-resource' : ownerEntry.state,
        entry: ownerEntry,
        reason: 'only an active attempt can heartbeat',
      });
    }
    const nextEntry = { ...ownerEntry, lastHeartbeatAt: timestamp };
    return result({
      ...effectiveRegistry,
      updatedAt: timestamp,
      entries: effectiveRegistry.entries.map((entry) => entry === ownerEntry ? nextEntry : entry),
    }, {
      state: 'active',
      entry: nextEntry,
      yieldRequested: Boolean(nextEntry.yieldRequest),
      yieldRequest: nextEntry.yieldRequest,
      resourceCapacity: resourceAdmission,
      reason: nextEntry.yieldRequest
        ? 'active attempt heartbeat refreshed; yield at the next native safe checkpoint, then run lane-yield'
        : 'active attempt heartbeat refreshed',
    });
  }

  if (command === 'lane-yield') {
    if (ownerEntry.state !== 'active') {
      return result(registry, {
        status: 'blocked', mutates: false,
        state: ownerEntry.state === 'queued' ? 'queued-resource' : ownerEntry.state,
        entry: ownerEntry,
        reason: 'only an active attempt can cooperatively yield',
      });
    }
    if (!ownerEntry.yieldRequest) {
      return result(registry, {
        status: 'blocked', mutates: false, state: 'active', entry: ownerEntry,
        reason: 'no higher-priority safe-yield request is pending for this attempt',
      });
    }
    const yielded = {
      ...ownerEntry,
      state: 'queued',
      sequence: effectiveRegistry.nextSequence,
      activatedAt: '',
      readyAt: '',
      lastHeartbeatAt: '',
      yieldedAt: timestamp,
    };
    delete yielded.yieldRequest;
    const yieldedRegistry = {
      ...effectiveRegistry,
      updatedAt: timestamp,
      nextSequence: effectiveRegistry.nextSequence + 1,
      entries: effectiveRegistry.entries.map((entry) => entry === ownerEntry ? yielded : entry),
    };
    const promoted = promoteQueued(yieldedRegistry, identity.lane, timestamp, { admissionAllowed, readyLeaseMs });
    const currentEntry = promoted.registry.entries.find((entry) => sameAttempt(entry, identity));
    return result(promoted.registry, {
      status: 'planned',
      state: currentEntry?.state === 'ready' ? 'ready' : 'queued-resource',
      entry: currentEntry,
      resumeCandidates: promoted.resumeCandidates,
      resourceCapacity: resourceAdmission,
      reason: 'active attempt yielded cooperatively at a safe checkpoint; queue priority was re-evaluated',
    });
  }

  if (command === 'lane-release') {
    const outcome = typeof input.outcome === 'string' ? input.outcome.trim() : '';
    if (!OUTCOMES.has(outcome)) {
      throw new Error(`outcome must be one of: ${[...OUTCOMES].join(', ')}`);
    }
    const terminalAttempt = {
      lane: ownerEntry.lane,
      projectId: ownerEntry.projectId,
      taskId: ownerEntry.taskId,
      attemptKey: ownerEntry.attemptKey,
      attemptId: ownerEntry.attemptId || identity.attemptId,
      dependencyDigest: ownerEntry.dependencyDigest || identity.dependencyDigest,
      retryScope: ownerEntry.retryScope || identity.retryScope,
      ...(ownerEntry.retryReason || identity.retryReason
        ? { retryReason: ownerEntry.retryReason || identity.retryReason }
        : {}),
      outcome,
      ...resourceDeferralFields(input.resourceDeferralReceipt, identity),
      finishedAt: timestamp,
    };
    const released = {
      ...effectiveRegistry,
      updatedAt: timestamp,
      entries: effectiveRegistry.entries.filter((entry) => entry !== ownerEntry),
      terminalAttempts: [...effectiveRegistry.terminalAttempts, terminalAttempt].slice(-TERMINAL_HISTORY_LIMIT),
    };
    const promoted = promoteQueued(released, identity.lane, timestamp, { admissionAllowed, readyLeaseMs });
    return result(promoted.registry, {
      state: 'terminal',
      entry: terminalAttempt,
      resumeCandidates: promoted.resumeCandidates,
      resourceCapacity: resourceAdmission,
      reason: `attempt released with outcome ${outcome}`,
    });
  }

  throw new Error(`unsupported execution lane command: ${command}`);
}

async function writeRegistry(filePath, registry) {
  await atomicWriteFile(filePath, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
}

function commandResult(command, filePath, plan, applied, registry, migration = null) {
  const reportedCapacities = plan.registry?.capacities || registry.capacities;
  const status = plan.status === 'planned'
    ? (plan.startAllowed || ['active', 'configured', 'terminal'].includes(plan.state) ? 'pass' : 'waiting')
    : plan.status;
  return {
    command,
    status,
    applied,
    filePath,
    state: plan.state,
    startAllowed: Boolean(plan.startAllowed),
    reason: plan.reason,
    retryAfterMs: plan.retryAfterMs || 0,
    capacity: plan.capacity,
    entry: plan.entry,
    resumeCandidates: plan.resumeCandidates || [],
    yieldRequests: plan.yieldRequests || [],
    yieldRequested: Boolean(plan.yieldRequested),
    yieldRequest: plan.yieldRequest,
    resourceCapacity: plan.resourceCapacity,
    expiredReservations: plan.expiredReservations || [],
    reapedAttempts: plan.reapedAttempts || [],
    migration: migration || undefined,
    capacityModes: capacityModes(reportedCapacities),
    capacities: reportedCapacities,
    entries: registry.entries,
    terminalAttempts: registry.terminalAttempts,
  };
}

export async function runExecutionLaneCommand({
  command,
  apply = false,
  filePath = defaultExecutionLaneFile(),
  priorityFile = defaultProjectPriorityFile(),
  lane = '',
  projectId = '',
  projectRoot = '',
  taskId = '',
  attemptKey = '',
  attemptId = '',
  dependencyDigest = '',
  retryScope = '',
  retryReason = '',
  retryBackoffMs = 30_000,
  maxAttempts = 3,
  capacity,
  resourceAdmission,
  outcome = '',
  resourceDeferralReceipt,
  wakeSessionId = '',
  wakeCwd = '',
  wakeCommandPath = '',
  readyReservationMinutes = DEFAULT_READY_RESERVATION_MINUTES,
  reservationId = '',
  dispatchAttemptId = '',
  wakeError = '',
  resourceWeight = 1,
  workloadKind = 'legacy-heavy',
  pid = 0,
  processGroupId = 0,
  executable = '',
  controllerPid = 0,
  controllerExecutable = '',
  reapAttempts = [],
  waitMode = '',
  waiterPid = 0,
  waiterProcessGroupId = 0,
  waiterExecutable = '',
  waiterClaimedAt = '',
  liveWaiterIdentities = undefined,
  liveWaiterInventoryAvailable = undefined,
  now = new Date(),
} = {}) {
  const current = await readExecutionLaneRegistry({ filePath });
  if (!current.available) {
    return {
      command,
      status: 'fail',
      applied: false,
      filePath,
      startAllowed: false,
      error: current.error,
      capacities: current.registry.capacities,
      capacityModes: capacityModes(current.registry.capacities),
      entries: [],
      terminalAttempts: [],
      resumeCandidates: [],
    };
  }
  const priorityState = await readProjectPriorityRegistry({ filePath: priorityFile });
  if (!priorityState.available) {
    return {
      command,
      status: 'fail',
      applied: false,
      filePath,
      priorityFile,
      startAllowed: false,
      error: priorityState.error,
      capacities: current.registry.capacities,
      entries: current.registry.entries,
      terminalAttempts: current.registry.terminalAttempts,
      resumeCandidates: [],
      yieldRequests: [],
    };
  }
  const currentInput = { projectId, taskId, projectRoot };
  const prioritizedCurrent = executionRegistryWithPriorities(current.registry, priorityState.registry, currentInput, now);
  const requestedPriority = projectId
    ? priorityForExecutionEntry({ projectId, projectRoot }, priorityState.registry, { projectRoot, now })
    : undefined;
  if (command === 'lane-status') {
    const statusEntries = prioritizedCurrent.entries.map((entry) => {
      const expired = readyEntryExpired(entry, now.toISOString(), readyReservationMinutes * 60_000);
      return {
        ...entry,
        effectiveState: expired ? 'expired-ready' : entry.state,
        occupiesCapacity: (entry.state === 'active' && executionLaneEntryOccupancy(entry) > 0) || (entry.state === 'ready' && !expired),
      };
    });
    const entries = lane
      ? statusEntries.filter((entry) => entry.lane === lane)
      : statusEntries;
    return {
      command,
      status: 'report',
      applied: false,
      filePath,
      priorityFile,
      startAllowed: null,
      admissionEvaluated: resourceAdmission !== undefined,
      resourceCapacity: resourceAdmission,
      guidance: 'lane-status is inventory only and cannot deny or grant a start; run one exact lane-claim to obtain the admission decision',
      capacities: current.registry.capacities,
      entries,
      terminalAttempts: current.registry.terminalAttempts,
      resumeCandidates: [],
      yieldRequests: [],
      capacityModes: capacityModes(current.registry.capacities),
      migration: current.migration,
    };
  }

  let plan;
  try {
    plan = planExecutionLaneMutation(prioritizedCurrent, command, {
      lane, projectId, taskId, attemptKey, attemptId, dependencyDigest, retryScope, retryReason, retryBackoffMs, maxAttempts, capacity, outcome, resourceDeferralReceipt,
      projectRoot, priority: requestedPriority,
      resourceAdmission, wakeSessionId, wakeCwd, wakeCommandPath, readyReservationMinutes,
      reservationId, dispatchAttemptId, wakeError, resourceWeight, workloadKind, pid, processGroupId, executable, controllerPid, controllerExecutable, reapAttempts, waitMode,
      waiterPid, waiterProcessGroupId, waiterExecutable, waiterClaimedAt, liveWaiterIdentities,
      liveWaiterInventoryAvailable,
    }, now);
  } catch (error) {
    return {
      command,
      status: 'fail',
      applied: false,
      filePath,
      startAllowed: false,
      error: error.message || String(error),
      capacities: current.registry.capacities,
      entries: current.registry.entries,
      terminalAttempts: current.registry.terminalAttempts,
      resumeCandidates: [],
      resourceCapacity: resourceAdmission,
      capacityModes: capacityModes(current.registry.capacities),
    };
  }
  if (plan.status === 'blocked') return commandResult(command, filePath, plan, false, prioritizedCurrent, current.migration);
  if (!apply) {
    return {
      ...commandResult(command, filePath, plan, false, prioritizedCurrent),
      status: 'dry-run',
      startAllowed: false,
      wouldStart: Boolean(plan.startAllowed),
      wouldState: plan.state,
      resumeCandidates: [],
      resourceCapacity: resourceAdmission,
      capacityModes: capacityModes(current.registry.capacities),
      migration: current.migration,
    };
  }
  if (!plan.mutates && !current.migration?.changed) {
    return commandResult(command, filePath, plan, false, current.registry, current.migration);
  }

  try {
    return await withFileLock(`${filePath}.lock`, async () => {
      const fresh = await readExecutionLaneRegistry({ filePath });
      if (!fresh.available) throw new Error(fresh.error);
      const freshPriorityState = await readProjectPriorityRegistry({ filePath: priorityFile });
      if (!freshPriorityState.available) throw new Error(freshPriorityState.error);
      const prioritizedFresh = executionRegistryWithPriorities(fresh.registry, freshPriorityState.registry, currentInput, now);
      const freshRequestedPriority = projectId
        ? priorityForExecutionEntry({ projectId, projectRoot }, freshPriorityState.registry, { projectRoot, now })
        : undefined;
      const freshPlan = planExecutionLaneMutation(prioritizedFresh, command, {
        lane, projectId, taskId, attemptKey, attemptId, dependencyDigest, retryScope, retryReason, retryBackoffMs, maxAttempts, capacity, outcome, resourceAdmission, resourceDeferralReceipt,
        projectRoot, priority: freshRequestedPriority,
        wakeSessionId, wakeCwd, wakeCommandPath, readyReservationMinutes,
        reservationId, dispatchAttemptId, wakeError, resourceWeight, workloadKind, pid, processGroupId, executable, controllerPid, controllerExecutable, reapAttempts, waitMode,
        waiterPid, waiterProcessGroupId, waiterExecutable, waiterClaimedAt, liveWaiterIdentities,
        liveWaiterInventoryAvailable,
      }, now);
      if (freshPlan.status === 'blocked') {
        return commandResult(command, filePath, freshPlan, false, prioritizedFresh, fresh.migration);
      }
      if (!freshPlan.mutates && !fresh.migration?.changed) {
        return commandResult(command, filePath, freshPlan, false, prioritizedFresh, fresh.migration);
      }
      await writeRegistry(filePath, freshPlan.registry);
      return commandResult(command, filePath, freshPlan, true, freshPlan.registry, fresh.migration);
    }, { waitMs: 5_000, retryDelayMs: 10 });
  } catch (error) {
    return {
      command,
      status: 'fail',
      applied: false,
      filePath,
      startAllowed: false,
      error: error.message || String(error),
      capacities: current.registry.capacities,
      entries: current.registry.entries,
      terminalAttempts: current.registry.terminalAttempts,
      resumeCandidates: [],
      resourceCapacity: resourceAdmission,
      capacityModes: capacityModes(current.registry.capacities),
    };
  }
}

export function planExecutionLaneMutation(registry, command, input, now = new Date()) {
  const admission = input.resourceAdmission;
  if (admission?.model === 'physical-concurrency-v1' && ['lane-claim', 'lane-reconcile'].includes(command) && admission.admissionFence && (admission.admissionFence !== executionLaneAdmissionFence(registry, input.lane) || now.getTime() - Date.parse(admission.observedAt) > 5_000)) {
    return result(registry, { status: 'queued', state: 'queued-resource', mutates: false, startAllowed: false, retryAfterMs: 1_000, reason: 'resource snapshot changed; refresh before one serialized start' });
  }
  if (admission?.model === 'physical-concurrency-v1' && command === 'lane-claim' && admission.startAllowed === false && admission.available === true && !admission.hardBlocked && admission.reason === 'soft-concurrency-wait') {
    const score = input.priority?.score || 0;
    const requester = registry.entries.find(e => e.projectId === input.projectId && e.taskId === input.taskId && e.attemptKey === input.attemptKey);
    const waitMs = requester ? now.getTime() - Date.parse(requester.requestedAt) : 0;
    const escapeActive = registry.entries.some(e => e.lane === input.lane && e.state === 'active' && e.admissionKind === 'priority-escape' && executionLaneEntryOccupancy(e) > 0);
    if ((score === 10 || (score >= 9 && waitMs >= 3_000)) && !escapeActive) input = { ...input, resourceAdmission: { ...admission, capacity: Math.max(admission.capacity, admission.activeCount + 1), startAllowed: true, reason: 'bounded-priority-escape', admissionKind: 'priority-escape' }, capacity: Math.max(admission.capacity, admission.activeCount + 1) };
  }
  let phased = reconcileExecutionLanePhases(registry, input.lane, input.resourceAdmission?.phaseObservations, now.toISOString());
  if (input.resourceAdmission?.model === 'physical-concurrency-v1' && phased.entries.some(e => e.lane === input.lane && e.resourceModel !== 'physical-concurrency-v1')) phased = { ...phased, entries: phased.entries.map(e => e.lane === input.lane ? { ...e, resourceModel: 'physical-concurrency-v1' } : e) };
  if (admission?.model === 'weighted-compatibility' && phased.entries.some(e => e.lane === input.lane && (e.resourceModel || e.resourcePhase))) {
    phased = { ...phased, entries: phased.entries.map(e => {
      if (e.lane !== input.lane) return e;
      const copy = { ...e }; delete copy.resourceModel; delete copy.resourcePhase; delete copy.admissionKind; return copy;
    }) };
  }
  const plan = planExecutionLaneMutationInternal(phased, command, input, now);
  return phased !== registry && plan.status !== 'blocked' ? { ...plan, mutates: true } : plan;
}
