import crypto from 'node:crypto';
import path from 'node:path';
import { canonicalDesignHubValue, designHubDigest } from './contract.mjs';
import { DesignPreferenceContractError, validateDesignPreferenceContract } from './preference-contract.mjs';

const ROOT_POLICY = '<device-private>/design-hub/preferences';

export function fail(code, contractPath = '$') {
  throw new DesignPreferenceContractError(code, contractPath);
}

export function byteDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

export function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`)
      && relative !== '..'
      && !path.isAbsolute(relative));
}

export function rootDigest(root) {
  return designHubDigest({ root: path.normalize(root) });
}

export function eventPath(root, eventId) {
  const target = path.join(root, 'events', `${eventId}.json`);
  if (!inside(root, target)) fail('preference-event-path-escape', '$eventId');
  return target;
}

export function appliedEvent(event) {
  return canonicalDesignHubValue({ ...event, status: 'applied' });
}

export function eventContent(event) {
  return Buffer.from(`${JSON.stringify(canonicalDesignHubValue(event), null, 2)}\n`);
}

export function emptyState(root) {
  return {
    root,
    events: [],
    eventIds: new Set(),
    observations: new Set(),
    activeRecords: new Map(),
    latestRecords: new Map(),
    tombstones: new Set(),
  };
}

export function cloneState(state) {
  return {
    root: state.root,
    events: state.events.map((entry) => ({ ...entry })),
    eventIds: new Set(state.eventIds),
    observations: new Set(state.observations),
    activeRecords: new Map([...state.activeRecords]
      .map(([key, value]) => [key, structuredClone(value)])),
    latestRecords: new Map([...state.latestRecords]
      .map(([key, value]) => [key, structuredClone(value)])),
    tombstones: new Set(state.tombstones),
  };
}

export function applyEventToState(state, event, eventDigest) {
  if (state.eventIds.has(event.eventId)) {
    fail('preference-event-id-duplicate', '$events');
  }
  state.eventIds.add(event.eventId);
  state.events.push({ event, digest: eventDigest });
  if (event.action === 'observation-append') {
    state.observations.add(event.observationDigest);
    return;
  }

  const current = state.activeRecords.get(event.recordId) || null;
  const latest = state.latestRecords.get(event.recordId) || null;
  if (event.action === 'record-promote') {
    if (current || latest || state.tombstones.has(event.recordId) || event.previousRecordDigest || !event.record) {
      fail('record-promote-state', `$events.${event.eventId}`);
    }
    if (event.record.recordId !== event.recordId
      || event.record.userRef !== event.userRef
      || event.nextRecordDigest !== designHubDigest(event.record)) {
      fail('record-promote-binding', `$events.${event.eventId}`);
    }
    state.activeRecords.set(event.recordId, event.record);
    state.latestRecords.set(event.recordId, event.record);
    state.tombstones.delete(event.recordId);
    return;
  }
  if (event.action === 'record-correct') {
    if (!current
      || current.userRef !== event.userRef
      || event.previousRecordDigest !== designHubDigest(current)
      || !event.record) {
      fail('record-correct-state', `$events.${event.eventId}`);
    }
    if (event.record.recordId !== event.recordId
      || event.record.userRef !== event.userRef
      || event.nextRecordDigest !== designHubDigest(event.record)
      || event.record.supersedesRecordDigest !== event.previousRecordDigest) {
      fail('record-correct-binding', `$events.${event.eventId}`);
    }
    state.activeRecords.set(event.recordId, event.record);
    state.latestRecords.set(event.recordId, event.record);
    return;
  }
  const expected = current || latest;
  // A physical purge intentionally removes the earlier event payloads. Its
  // terminal event remains replayable; write planning validates the prior record.
  if (!expected && event.action === 'record-purge') {
    state.tombstones.add(event.recordId);
    return;
  }
  if (!expected
    || expected.userRef !== event.userRef
    || event.previousRecordDigest !== designHubDigest(expected)
    || event.nextRecordDigest
    || event.record) {
    fail('record-removal-state', `$events.${event.eventId}`);
  }
  state.activeRecords.delete(event.recordId);
  state.tombstones.add(event.recordId);
  if (event.action === 'record-purge') {
    state.latestRecords.delete(event.recordId);
  }
}

export function storeReceipt({ root, policyDigest, state, writeMode, status }) {
  const receipt = {
    schemaVersion: 1,
    storeId: 'design-hub-preference-store-v1',
    rootDigest: rootDigest(root),
    policyDigest,
    eventDigests: state.events.map(({ digest }) => digest).sort(),
    activeRecordDigests: [...state.activeRecords.values()]
      .map(designHubDigest)
      .sort(),
    tombstonedRecordIds: [...state.tombstones].sort(),
    eventCount: state.events.length,
    activeRecordCount: state.activeRecords.size,
    tombstoneCount: state.tombstones.size,
    rootPolicy: ROOT_POLICY,
    writeMode,
    projectWriteCount: 0,
    sharedGitWriteCount: 0,
    networkRequestCount: 0,
    status,
  };
  validateDesignPreferenceContract('preference-store-receipt', receipt);
  return receipt;
}

export function comparePreferenceEvents(left, right) {
  const time = Date.parse(left.createdAt) - Date.parse(right.createdAt);
  // Event IDs are restricted ASCII. Use the same locale-independent tie order
  // for admission and replay, including equivalent timestamp precisions.
  return time || (left.eventId < right.eventId ? -1 : left.eventId > right.eventId ? 1 : 0);
}

export function validatePlannedEvent(event, state) {
  if (event.status !== 'planned') {
    fail('preference-event-plan-status', '$event.status');
  }
  if (event.action === 'record-purge' && !state.latestRecords.has(event.recordId)) fail('record-purge-target-unavailable', '$event.recordId');
  const last = state.events.at(-1)?.event;
  if (last && comparePreferenceEvents(event, last) <= 0) fail('preference-event-order', '$event.createdAt');
  const simulated = cloneState(state);
  applyEventToState(simulated, appliedEvent(event), designHubDigest(appliedEvent(event)));
}

export function referencedObservations(record) {
  return new Set([
    ...(record?.supportObservationDigests || []),
    ...(record?.conflictObservationDigests || []),
  ]);
}

export function purgeTargets(state, event) {
  if (event.action !== 'record-purge') return [];
  const latest = state.latestRecords.get(event.recordId)
    || state.activeRecords.get(event.recordId);
  if (!latest) fail('record-purge-target-unavailable', '$event.recordId');

  const recordEventIds = new Set();
  const targetObservationDigests = new Set();
  const observationsReferencedElsewhere = new Set();
  for (const { event: current } of state.events) {
    if (current.recordId === event.recordId) {
      recordEventIds.add(current.eventId);
      for (const digest of referencedObservations(current.record)) {
        targetObservationDigests.add(digest);
      }
    } else if (current.record) {
      for (const digest of referencedObservations(current.record)) {
        observationsReferencedElsewhere.add(digest);
      }
    }
  }
  const targets = [];
  for (const { event: current } of state.events) {
    if (recordEventIds.has(current.eventId)) {
      targets.push(current.eventId);
    } else if (current.action === 'observation-append'
      && current.userRef === event.userRef
      && targetObservationDigests.has(current.observationDigest)
      && !observationsReferencedElsewhere.has(current.observationDigest)) {
      targets.push(current.eventId);
    }
  }
  return [...new Set(targets)].sort();
}

export function rebuildState(root, entries) {
  const result = emptyState(root);
  for (const entry of entries) applyEventToState(result, entry.event, entry.digest);
  return result;
}

export function stateAfterEvent(state, applied, appliedDigest, purgeEventIds) {
  const purged = new Set(purgeEventIds);
  const retained = state.events.filter(({ event }) => !purged.has(event.eventId));
  const result = rebuildState(state.root, retained);
  applyEventToState(result, applied, appliedDigest);
  return result;
}
