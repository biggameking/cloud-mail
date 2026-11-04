#!/usr/bin/env node
import assert from 'node:assert/strict';
import { sourceSyncContinuation, sourcePublishContinuation } from './devrules-lib/source-maintenance-continuation.mjs';

import { attachAppliedSourceSync, publicSourceSync } from './devrules-lib/template-auto-update-source-sync.mjs';

const dry = await attachAppliedSourceSync({ status: 'up-to-date' }, { sourceRoot: '/tmp/source' }, { apply: false });
assert.equal(dry.sourceSync, undefined);

for (const status of ['blocked', 'blocked-major', 'failed', 'deferred', 'opt-in-required', 'locked', 'running', 'update-available', 'unknown']) {
  let attempts = 0;
  const result = await attachAppliedSourceSync({ status }, { sourceRoot: '/tmp/source' }, {
    apply: true,
    reconcileSource: async () => { attempts += 1; return { status: 'current' }; },
  });
  assert.equal(attempts, 0, `${status} must not start a source mutation after an unsuccessful update`);
  assert.equal(result.status, status);
  assert.equal(result.sourceSync.status, 'skipped');
}

let currentAttempts = 0;
await attachAppliedSourceSync({ status: 'up-to-date' }, { sourceRoot: '/tmp/source' }, {
  apply: true,
  reconcileSource: async () => { currentAttempts += 1; return { status: 'current' }; },
});
assert.equal(currentAttempts, 1, 'verified current runtime may still reconcile newer source');

const skipped = await attachAppliedSourceSync({ status: 'pass' }, {}, { apply: true });
assert.equal(skipped.sourceSync.status, 'skipped');

let seenRepo = '';
const attached = await attachAppliedSourceSync({ status: 'pass', updateApplied: true }, { sourceRoot: '/tmp/source' }, {
  apply: true,
  reconcileSource: async (repo) => {
    seenRepo = repo;
    return { status: 'current', applied: true, operation: 'none', repo, actions: ['already current'] };
  },
});
assert.equal(seenRepo, '/tmp/source');
assert.equal(attached.status, 'pass');
assert.deepEqual(attached.sourceSync, publicSourceSync({
  status: 'current',
  applied: true,
  operation: 'none',
  repo: '/tmp/source',
  actions: ['already current'],
}));

const blocked = await attachAppliedSourceSync({ status: 'pass' }, { sourceRoot: '/tmp/source' }, {
  apply: true,
  reconcileSource: async () => ({ status: 'blocked', applied: false, blockers: ['dirty worktree'] }),
});
assert.equal(blocked.status, 'pass', 'blocked source sync must not roll back a successful runtime apply');
assert.equal(blocked.sourceSync.status, 'blocked');
assert.deepEqual(blocked.sourceSync.blockers, ['dirty worktree']);

const failed = await attachAppliedSourceSync({ status: 'pass' }, { sourceRoot: '/tmp/source' }, {
  apply: true,
  reconcileSource: async () => {
    throw new Error('fetch failed');
  },
});
assert.equal(failed.status, 'pass');
assert.equal(failed.sourceSync.status, 'failed');
assert.equal(failed.sourceSync.reason, 'fetch failed');

const outstanding = await attachAppliedSourceSync({ status: 'pass' }, { sourceRoot: '/tmp/source' }, {
  apply: true,
  reconcileSource: async () => ({ status: 'preserved', before: { hasUniqueLocalContent: true }, checkpoint: { checkpointId: 'local-only-checkpoint' } }),
  recordCarryOver: async () => ({ settlement: 'pending', outstandingCount: 3, coverage: { otherDevices: 'unknown' } }),
});
assert.equal(outstanding.status, 'pass');
assert.equal(outstanding.sourceSync.workSettlement, 'pending');
assert.equal(outstanding.sourceSync.checkpointId, 'local-only-checkpoint');
assert.equal(outstanding.sourceSync.carryOver.outstandingCount, 3);
const unavailable = await attachAppliedSourceSync({ status: 'pass' }, { sourceRoot: '/tmp/source' }, {
  apply: true, reconcileSource: async () => ({ status: 'current' }),
  recordCarryOver: async () => { throw new Error('unavailable observation'); },
});
assert.equal(unavailable.status, 'pass');
assert.equal(unavailable.sourceSync.carryOver.settlement, 'unknown');

// Scope regressions: preservation is not settlement; source errors do not
// falsify runtime activation, and successful reconciliation must use after-state.
assert.equal(blocked.sourceSync.continuation?.phase, 'source-repair');
assert.equal(blocked.sourceSync.continuation.blocksIndependentProjectWork, false);
assert.equal(failed.sourceSync.continuation?.nextAction, 'inspect-preserve-and-route-cause');
assert.equal(outstanding.sourceSync.continuation?.phase, 'source-settlement');
assert.equal(unavailable.sourceSync.continuation?.phase, 'work-verification');
assert.equal(skipped.sourceSync.continuation, undefined);
assert.equal(publicSourceSync(null).continuation?.phase, 'source-repair');

const beforeOnly = publicSourceSync({ status: 'blocked', before: { fingerprint: 'before' } });
assert.equal(beforeOnly.sourceFingerprint, 'before');
assert.equal(beforeOnly.continuation.sourceFingerprint, 'before');
const settled = await attachAppliedSourceSync({ status: 'pass' }, { sourceRoot: '/tmp/source' }, {
  apply: true,
  reconcileSource: async () => ({
    status: 'applied', applied: true,
    before: { hasUniqueLocalContent: true, fingerprint: 'before' },
    after: { hasUniqueLocalContent: false, fingerprint: 'after' },
  }),
  recordCarryOver: async () => ({ settlement: 'observed-items-settled', outstandingCount: 0, coverage: { otherDevices: 'unknown' } }),
});
assert.equal(settled.sourceSync.sourceFingerprint, 'after');
assert.equal(settled.sourceSync.workSettlement, 'not-verified', 'before-state must not override successful reconciliation');
assert.equal(settled.sourceSync.continuation.phase, 'project-resumption');
assert.equal(settled.sourceSync.carryOver.coverage.otherDevices, 'unknown');

const zeroCarryOver = { settlement: 'observed-items-settled', outstandingCount: 0 };
for (const status of ['current', 'applied']) {
  assert.equal(sourceSyncContinuation({ status }).phase, 'work-verification');
  assert.equal(sourceSyncContinuation({ status, carryOver: zeroCarryOver }).phase, 'work-verification', 'unknown fingerprints need observation');
  for (const carryOver of [
    { settlement: 'pending', outstandingCount: 0 },
    { ...zeroCarryOver, outstandingCount: 1 },
  ]) {
    const result = sourceSyncContinuation({ status, carryOver });
    assert.equal(result.phase, 'work-disposition');
    assert.equal(result.owner, 'git-multi-device-sync');
  }
  for (const count of [undefined, null, -1, '0', false, NaN]) {
    assert.equal(sourceSyncContinuation({ status, sourceFingerprint: 'x', carryOver: { ...zeroCarryOver, outstandingCount: count } }).phase,
      'work-verification', 'unknown or malformed evidence is not settled');
  }
  const input = { status, sourceFingerprint: 'known', carryOver: zeroCarryOver };
  const saved = structuredClone(input);
  const next = sourceSyncContinuation(input);
  assert.equal(next.nextAction, 'verify-runtime-and-resume-original-goal');
  assert.equal(next.authorityScope, 'routing-only');
  assert.equal(next.executionLane, 'inherit-session');
  assert.equal(next.localAssistance, 'DevSpace');
  assert.equal(next.resumeRequiresFreshPreflight, true);
  assert.equal(next.blocksIndependentProjectWork, false);
  assert.deepEqual(input, saved);
  assert.deepEqual(sourceSyncContinuation({ ...input, observedAt: '2026-09-17' }),
    sourceSyncContinuation({ ...input, observedAt: '2026-09-18' }), 'calendar churn is not source progress');
  assert.equal(sourceSyncContinuation({ ...input, workSettlement: 'pending' }).phase, 'work-disposition');
}
for (const status of ['failed', 'blocked', 'conflict', 'unknown', 'constructor', 'toString']) {
  assert.equal(sourceSyncContinuation({ status }).phase, 'source-repair');
  assert.equal(sourcePublishContinuation({ status }).phase, 'source-repair');
}
assert.equal(sourceSyncContinuation(null).phase, 'source-repair');
assert.equal(sourcePublishContinuation().phase, 'source-repair');
for (const [status, phase, action] of [
  ['development', 'source-settlement', 'classify-and-finalize-owned-work'],
  ['needs-release-preparation', 'release-preparation', 'prepare-reviewed-release-metadata'],
  ['ready-for-push', 'publication', 'publish-accepted-owned-delta-through-session-lane'],
  ['ready-for-tag', 'publication', 'verify-upstream-before-authorized-tag-creation'],
  ['tagged', 'publication', 'verify-tag-before-authorized-publication'],
  ['released', 'project-resumption', 'apply-verified-runtime-and-adapt-project'],
]) {
  const input = { status, source: { fingerprint: 'publish-fixture' } };
  const saved = structuredClone(input);
  const next = sourcePublishContinuation(input);
  assert.equal(next.phase, phase);
  assert.equal(next.nextAction, action);
  assert.equal(next.sourceFingerprint, 'publish-fixture');
  assert.equal(next.authorityScope, 'routing-only');
  assert.deepEqual(input, saved);
}
console.log('template auto-update source sync selftest passed');
