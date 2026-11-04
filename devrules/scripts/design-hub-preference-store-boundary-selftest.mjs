import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preferenceTemplate } from './design-hub-preference-fixtures.mjs';
import { planPreferenceStoreEvent, applyPreferenceStoreEvent, listPreferenceRecords, inspectPreferenceRecord } from './devrules-lib/design-hub/preference-store.mjs';
import { designHubDigest } from './devrules-lib/design-hub/contract.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'preference-store-boundary-')));
const templateRoot = fileURLToPath(new URL('..', import.meta.url));
const event = await preferenceTemplate('preference-store-event');
const record = await preferenceTemplate('preference-record');
const fixture = async name => {
  const preferenceRoot = path.join(root, name, 'design-hub', 'preferences');
  await fs.mkdir(path.dirname(preferenceRoot), { recursive: true });
  return { templateRoot, preferenceRoot };
};
const apply = async (args, value) => {
  const plan = await planPreferenceStoreEvent({ ...args, event: value });
  return applyPreferenceStoreEvent({ ...args, event: value, expectedPlanDigest: plan.planDigest });
};
const promote = { ...event, eventId: 'a-b', action: 'record-promote', recordId: record.recordId,
  observationDigest: '', record, nextRecordDigest: designHubDigest(record), createdAt: '2026-08-31T12:00:00Z' };
try {
  const precision = await fixture('precision');
  await apply(precision, { ...event, eventId: 'first', createdAt: '2026-08-31T12:00:00Z' });
  assert.equal((await apply(precision, { ...event, eventId: 'second', createdAt: '2026-08-31T12:00:00.100Z' })).status, 'applied');
  await assert.rejects(planPreferenceStoreEvent({ ...precision, event: { ...event, eventId: 'backdated', createdAt: '2026-08-31T12:00:00.050Z' } }), /preference-event-order/);
  const tied = await fixture('tie');
  await apply(tied, promote);
  const corrected = { ...record, mechanism: 'A corrected owner-approved mechanism.', updatedAt: '2026-08-31T12:00:00Z', supersedesRecordDigest: designHubDigest(record) };
  const correction = { ...promote, eventId: 'a_b', action: 'record-correct', record: corrected, previousRecordDigest: designHubDigest(record), nextRecordDigest: designHubDigest(corrected), createdAt: '2026-08-31T12:00:00.000Z' };
  assert.equal((await apply(tied, correction)).status, 'applied');
  const state = await inspectPreferenceRecord({ ...tied, userRef: record.userRef, recordId: record.recordId });
  assert.equal(state.recordDigest, designHubDigest(corrected));
  assert.deepEqual(state.history.map(entry => entry.eventId), ['a-b', 'a_b']);
  assert.equal((await apply(tied, correction)).status, 'current');
  await assert.rejects(planPreferenceStoreEvent({ ...tied, event: { ...event, eventId: 'a.c', createdAt: '2026-08-31T12:00:00Z' } }), /preference-event-order/);

  for (const kind of ['lock', 'append']) {
    const args = await fixture(kind); await apply(args, event);
    const eventsRoot = path.join(args.preferenceRoot, 'events');
    const lockPath = path.join(args.preferenceRoot, '.preference-store.lock');
    const original = fs.readdir; let injected = false;
    fs.readdir = async (target, ...rest) => {
      const entries = await original(target, ...rest);
      if (!injected && String(target) === eventsRoot) {
        injected = true;
        if (kind === 'lock') await fs.writeFile(lockPath, 'synthetic-other-writer', { mode: 0o600 });
        else await fs.writeFile(path.join(eventsRoot, 'new-record.json'), JSON.stringify({ ...promote, eventId: 'new-record', status: 'applied' }), { mode: 0o600 });
      }
      return entries;
    };
    try {
      await assert.rejects(listPreferenceRecords({ ...args, userRef: record.userRef }),
        kind === 'lock' ? /lock-busy/ : /store-changed-during-read/);
      assert.equal(injected, true);
    } finally { fs.readdir = original; }
    if (kind === 'lock') {
      assert.equal(await fs.readFile(lockPath, 'utf8'), 'synthetic-other-writer');
      await assert.rejects(listPreferenceRecords({ ...args, userRef: record.userRef }), /lock-busy/);
    } else {
      assert.equal((await listPreferenceRecords({ ...args, userRef: record.userRef })).activeRecordCount, 1);
    }
  }
} finally { await fs.rm(root, { recursive: true, force: true }); }
console.log('design preference store boundary selftest: PASS');
