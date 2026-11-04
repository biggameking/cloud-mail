#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { emptyExecutionLaneRegistry, planExecutionLaneMutation } from './devrules-lib/execution-lane-registry.mjs';
import { executionLaneNeedsWatchdog, executionLaneReadyEntryExpired } from './devrules-lib/execution-lane-queue.mjs';

const now = Date.parse('2026-09-20T08:10:00.000Z');
const iso = offset => new Date(now + offset).toISOString();
const ready = { lane: 'ios-heavy', projectId: 'fixture', taskId: 'wake', attemptKey: 'fixture:a', state: 'ready',
  sequence: 1, requestedAt: iso(-360_000), activatedAt: '', readyAt: iso(-300_000), lastHeartbeatAt: '',
  reservationId: 'old-policy', reservationExpiresAt: iso(300_000), wakeState: 'armed' };
assert.equal(executionLaneNeedsWatchdog([ready], ready.lane, 3, now), true, 'watchdog must not skip a reservation expired under the tightened queue policy');
for (const patch of [
  {}, { readyAt: iso(-1000) }, { reservationExpiresAt: iso(-1) },
  { readyAt: iso(-180_000) }, { readyAt: iso(-179_999) }, { readyAt: iso(-180_001) },
  { reservationExpiresAt: '' }, { readyAt: '', reservationExpiresAt: '' },
  { readyAt: '', reservationExpiresAt: iso(60_000) },
  { readyAt: 'invalid', reservationExpiresAt: 'invalid' },
]) {
  const entry = { ...ready, ...patch };
  const expired = executionLaneReadyEntryExpired(entry, now, 180_000);
  assert.equal(executionLaneNeedsWatchdog([entry], ready.lane, 3, now), expired, `watchdog and queue must share expiry semantics: ${JSON.stringify(patch)}`);
  const plan = planExecutionLaneMutation({ ...emptyExecutionLaneRegistry(), capacities: { 'ios-heavy': 1 },
    nextSequence: 2, entries: [entry] }, 'lane-reconcile', {
    lane: ready.lane, readyReservationMinutes: 3, resourceAdmission: { capacity: 1, startAllowed: false },
  }, new Date(now));
  assert.equal(plan.expiredReservations.length, Number(expired));
}
assert.equal(executionLaneNeedsWatchdog([], ready.lane, 3, now), false);
assert.equal(executionLaneNeedsWatchdog([{ ...ready, lane: 'other' }], ready.lane, 3, now), false);
for (const state of ['active', 'queued']) assert.equal(executionLaneNeedsWatchdog([{ ...ready, state }], ready.lane, 3, now), true);
assert.equal(executionLaneNeedsWatchdog([{ ...ready, state: 'parked' }], ready.lane, 3, now), false);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'watchdog-expiry-'));
try {
  const actualNow = Date.now();
  const entry = { ...ready, requestedAt: new Date(actualNow - 360_000).toISOString(),
    readyAt: new Date(actualNow - 300_000).toISOString(), reservationExpiresAt: new Date(actualNow + 300_000).toISOString() };
  const filePath = path.join(root, 'lanes.json');
  const bytes = JSON.stringify({ ...emptyExecutionLaneRegistry(), capacities: { 'ios-heavy': 1 }, nextSequence: 2, entries: [entry] });
  await fs.writeFile(filePath, bytes);
  const script = fileURLToPath(new URL('./idle-resource-maintenance.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, 'lane-watchdog', '--lane', ready.lane,
    '--execution-lane-file', filePath, '--priority-file', path.join(root, 'priorities.json'),
    '--execution-resource-profile-file', path.join(root, 'resource-profile.json'),
    '--ready-reservation-minutes', '3', '--json'], {
    encoding: 'utf8', timeout: 30_000, env: { ...process.env, HOME: root, USERPROFILE: root },
  });
  assert.equal(result.error, undefined);
  const response = JSON.parse(result.stdout);
  assert.equal(response.error, undefined, result.stdout);
  assert.equal(response.reconcileCommand, 'lane-reconcile', 'real CLI must reach reconciliation instead of the idle shortcut');
  assert.notEqual(response.status, 'idle');
  assert.equal(response.applied, false, 'watchdog without --apply remains read-only');
  assert.equal(await fs.readFile(filePath, 'utf8'), bytes);
} finally { await fs.rm(root, { recursive: true, force: true }); }
console.log('execution lane watchdog expiry selftest: PASS');
