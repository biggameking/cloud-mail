import fs from 'node:fs/promises';
import path from 'node:path';
import { assertDesignHubPublicSafe, canonicalDesignHubValue, designHubDigest } from './contract.mjs';
import { validateDesignPreferenceContract } from './preference-contract.mjs';
import { loadPreferencePolicy } from './preference-policy.mjs';
import { fail, byteDigest, eventPath, appliedEvent, eventContent, storeReceipt, validatePlannedEvent, purgeTargets, stateAfterEvent } from './preference-store-state.mjs';
import { assertRootShape, assertOutsideForbiddenRoots, assertOutsideGit, noSymlinkChain, removeOwned, withCleanup, acquireLock, readFileNoFollow, readEventFile, readStore, writeCreateOnly, capturePurgeFiles, rollbackPurge } from './preference-store-files.mjs';

async function planAgainstCurrent({ templateRoot, root, event, allowLocked = false }) {
  const policy = await loadPreferencePolicy(templateRoot);
  const current = await readStore(root, {allowLocked});
  const applied = appliedEvent(event);
  const target = eventPath(root, event.eventId);
  const existingState = await fs.lstat(target).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (existingState) {
    const existing = await readEventFile(target);
    if (JSON.stringify(canonicalDesignHubValue(existing.event))
      !== JSON.stringify(canonicalDesignHubValue(applied))) {
      fail('preference-event-content-conflict', '$event.eventId');
    }
    const receipt = storeReceipt({
      root,
      policyDigest: policy.policyDigest,
      state: current,
      writeMode: event.action === 'record-purge'
        ? 'explicit-purge'
        : 'create-only',
      status: 'current',
    });
    const result = {
      schemaVersion: 1,
      command: 'design-hub preference store plan',
      status: 'current',
      eventId: event.eventId,
      eventDigest: existing.digest,
      purgeEventIds: [],
      actions: [],
      receipt,
      receiptDigest: designHubDigest(receipt),
    };
    result.planDigest = designHubDigest({ event: existing.event, receipt });
    return result;
  }

  validatePlannedEvent(event, current);
  const purgeEventIds = purgeTargets(current, event);
  const appliedDigest = designHubDigest(applied);
  const next = stateAfterEvent(current, applied, appliedDigest, purgeEventIds);
  const receipt = storeReceipt({
    root,
    policyDigest: policy.policyDigest,
    state: next,
    writeMode: event.action === 'record-purge'
      ? 'explicit-purge'
      : 'dry-run',
    status: 'planned',
  });
  const content = eventContent(applied);
  const actions = [
    ...purgeEventIds.map((eventId) => ({
      action: 'delete',
      path: `events/${eventId}.json`,
    })),
    {
      action: 'create',
      path: `events/${event.eventId}.json`,
      bytes: content.length,
      digest: byteDigest(content),
    },
  ];
  const result = {
    schemaVersion: 1,
    command: 'design-hub preference store plan',
    status: 'planned',
    eventId: event.eventId,
    eventDigest: appliedDigest,
    purgeEventIds,
    actions,
    receipt,
    receiptDigest: designHubDigest(receipt),
  };
  result.planDigest = designHubDigest({
    event: applied,
    purgeEventIds,
    actions,
    receipt,
  });
  return result;
}

export async function planPreferenceStoreEvent({
  templateRoot,
  preferenceRoot,
  event,
  forbiddenRoots = [],
}) {
  validateDesignPreferenceContract('preference-store-event', event);
  const root = path.resolve(String(preferenceRoot || ''));
  assertRootShape(root);
  assertOutsideForbiddenRoots(root, forbiddenRoots);
  await assertOutsideGit(root);
  await noSymlinkChain(path.dirname(root));
  await noSymlinkChain(root, { allowMissing: true });
  const result = await planAgainstCurrent({ templateRoot, root, event });
  assertDesignHubPublicSafe(result);
  return result;
}

export async function applyPreferenceStoreEvent({
  templateRoot,
  preferenceRoot,
  event,
  expectedPlanDigest,
  forbiddenRoots = [],
}) {
  validateDesignPreferenceContract('preference-store-event', event);
  const root = path.resolve(String(preferenceRoot || ''));
  assertRootShape(root);
  assertOutsideForbiddenRoots(root, forbiddenRoots);
  await assertOutsideGit(root);
  const lock = await acquireLock(root);
  let created = null;
  let captured = [];
  let failure;
  let preserveLock = false;
  try {
    await noSymlinkChain(root);
    await lock.verify();
    const plan = await planAgainstCurrent({ templateRoot, root, event, allowLocked: true });
    if (plan.planDigest !== expectedPlanDigest) {
      fail('preference-plan-digest-mismatch', '$expectedPlanDigest');
    }
    if (plan.status === 'current') {
      return {
        ...plan,
        command: 'design-hub preference store apply',
        status: 'current',
      };
    }
    captured = await capturePurgeFiles(root, plan.purgeEventIds);
    await lock.verify();
    for (const entry of captured) {
      if (!(await readFileNoFollow(entry.target)).equals(entry.content)) fail('preference-purge-source-changed', '$events');
      await removeOwned(entry.target, entry.identity);
      entry.deleted = true;
    }
    created = await writeCreateOnly(eventPath(root, event.eventId), eventContent(appliedEvent(event)));
    await lock.verify();

    const policy = await loadPreferencePolicy(templateRoot);
    const after = await readStore(root, {allowLocked: true});
    const receipt = storeReceipt({
      root,
      policyDigest: policy.policyDigest,
      state: after,
      writeMode: event.action === 'record-purge'
        ? 'explicit-purge'
        : 'create-only',
      status: 'applied',
    });
    if (designHubDigest({...receipt, writeMode: plan.receipt.writeMode, status: plan.receipt.status}) !== plan.receiptDigest) {
      fail('preference-store-receipt-readback', '$receipt');
    }
    const result = {
      schemaVersion: 1,
      command: 'design-hub preference store apply',
      status: 'applied',
      eventId: event.eventId,
      eventDigest: designHubDigest(appliedEvent(event)),
      purgeEventIds: plan.purgeEventIds,
      actions: plan.actions,
      receipt,
      receiptDigest: designHubDigest(receipt),
      planDigest: plan.planDigest,
      projectWriteCount: 0,
      sharedGitWriteCount: 0,
      networkRequestCount: 0,
    };
    assertDesignHubPublicSafe(result);
    return result;
  } catch (error) {
    failure = error;
    preserveLock = error instanceof AggregateError;
    if (captured.length || created) {
      try { await lock.verify(); await rollbackPurge(captured, created); } catch (cleanup) { preserveLock = true; failure = withCleanup(failure, cleanup); }
    }
    throw failure;
  } finally {
    try { await lock.release({preserve: preserveLock}); } catch (cleanup) {
      if (failure) failure.cleanupErrors = [...(failure.cleanupErrors || []), cleanup];
      else throw cleanup;
    }
  }
}

export async function listPreferenceRecords({
  templateRoot,
  preferenceRoot,
  userRef,
  forbiddenRoots = [],
}) {
  if (!userRef) fail('preference-user-ref-required', '$userRef');
  const root = path.resolve(String(preferenceRoot || ''));
  assertRootShape(root);
  assertOutsideForbiddenRoots(root, forbiddenRoots);
  await assertOutsideGit(root);
  await loadPreferencePolicy(templateRoot);
  const state = await readStore(root);
  const records = [...state.activeRecords.values()]
    .filter((record) => record.userRef === userRef)
    .sort((left, right) => left.recordId.localeCompare(right.recordId));
  const result = {
    schemaVersion: 1,
    command: 'design-hub preference store list',
    status: 'ready',
    userRef,
    records,
    recordDigests: records.map(designHubDigest).sort(),
    activeRecordCount: records.length,
    projectWriteCount: 0,
    sharedGitWriteCount: 0,
    networkRequestCount: 0,
  };
  assertDesignHubPublicSafe(result);
  return result;
}

export async function inspectPreferenceRecord({
  templateRoot,
  preferenceRoot,
  userRef,
  recordId,
  forbiddenRoots = [],
}) {
  if (!userRef) fail('preference-user-ref-required', '$userRef');
  const root = path.resolve(String(preferenceRoot || ''));
  assertRootShape(root);
  assertOutsideForbiddenRoots(root, forbiddenRoots);
  await assertOutsideGit(root);
  await loadPreferencePolicy(templateRoot);
  const state = await readStore(root);
  const active = state.activeRecords.get(recordId) || null;
  const latest = state.latestRecords.get(recordId) || null;
  const record = active || latest;
  if (record && record.userRef !== userRef) {
    fail('preference-record-user-binding', '$recordId');
  }
  const history = state.events
    .filter(({ event }) => event.recordId === recordId && event.userRef === userRef)
    .map(({ event, digest }) => ({
      eventId: event.eventId,
      action: event.action,
      createdAt: event.createdAt,
      digest,
    }));
  const result = {
    schemaVersion: 1,
    command: 'design-hub preference store inspect',
    status: record ? (active ? 'active' : 'inactive') : 'not-found',
    userRef,
    recordId,
    record,
    recordDigest: record ? designHubDigest(record) : '',
    history,
    tombstoned: state.tombstones.has(recordId),
    projectWriteCount: 0,
    sharedGitWriteCount: 0,
    networkRequestCount: 0,
  };
  assertDesignHubPublicSafe(result);
  return result;
}
