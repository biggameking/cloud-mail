#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { runWatcherStoreCommand as store } from './devrules-lib/watcher-store.mjs';
import { runWatcherStorageCommand as storage } from './devrules-lib/watcher-storage.mjs';
import { runWatcherRecoveryCommand as recover } from './devrules-lib/watcher-recovery.mjs';
import { runWatcherCli } from './devrules-lib/watcher-command.mjs';
import { createWatcherPiHostContext } from './devrules-lib/watcher-pi-goal-adapter.mjs';
import { createPiGoalWatcherService } from '../hooks/pi-goal-watcher-service.mjs';
import { digest } from './devrules-lib/watcher-contract.mjs';
import { sealRegistry, writeState } from './devrules-lib/watcher-journal.mjs';

const byteIdentity = (b) => `sha256:${crypto.createHash('sha256').update(b).digest('hex')}`;
// The actual service/adapter/CLI/store execute below. SDK session transport and
// the native evidence-gate producer are fixtures, NOT production observers.
async function setup(t, { tasks = true, compact = false } = {}) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'watcher-recovery-'));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const repo = path.join(root, 'repo'); await fs.mkdir(repo);
  const artifact = path.join(repo, 'result.mjs'); await fs.writeFile(artifact, 'export const value = 42;\n');
  const stateFile = path.join(root, 'private', 'missions.json');
  const at = Math.floor(Date.now() / 1_000);
  const state = { sessionId: 'fixture-session', sessionGeneration: 1, branchEpoch: 0, corrupt: false, waiting: false,
    goal: { id: 'native-goal', objective: 'Validate the fixture source', status: 'paused', updatedAt: at,
      acceptanceUpdatedAt: at, acceptanceCriteria: [{ id: 'native-criterion', text: 'The expected source exists' }] },
    strict: { acceptanceProfile: { kind: 'generic' }, pendingCandidate: null, contractRegisteredAt: at,
      contractsByCriterion: { 'native-criterion': { statement: 'Source exists', criticality: 'required',
        requiredModalities: ['static-analysis'], dependencies: ['result.mjs'], freshness: { mode: 'immutable' },
        bindings: { project: 'fixture', environment: 'local', externalState: null } } },
      verdictsByCriterion: { 'native-criterion': { evaluator: 'fixture-evaluator' } },
      receiptsById: { 'receipt-1': { artifact: { digest: digest('observed fixture source') }, observedAt: at } },
      gateActor: { actorId: 'native-fixture-gate', contextId: 'independent-fixture-context' } }, managedRun: null };
  let nativeEffects = 0; let proofReads = 0;
  let readbackOverride;
  const controller = { getState: () => state, persist: () => { nativeEffects++; throw new Error('recovery must not create native execution events'); },
    primeWorkspace: async () => {
      proofReads++;
      if (readbackOverride) return readbackOverride();
      const bytes = await fs.readFile(artifact);
      return { ready: true, changed: bytes.toString() !== 'export const value = 42;\n', restored: true,
        observation: { mode: 'git', fingerprint: crypto.createHash('sha256').update(bytes).digest('hex') } };
    } };
  let pass = true;
  const native = { evaluateGoalCompletion: () => pass ? { ok: true,
    details: { 'native-criterion': { issues: [], citedReceiptIds: ['receipt-1'] } } } : { ok: false, reason: 'fixture counterevidence' } };
  const ctx = { cwd: repo, sessionManager: { getSessionId: () => state.sessionId }, isIdle: () => true, hasPendingMessages: () => false };
  const service = createPiGoalWatcherService({ controller, native, getBridge: () => { nativeEffects++; throw new Error('no executor during recovery'); } });
  const description = await service.describe(ctx);
  const base = { stateFile, mission: 'product', apply: true };
  const host = createWatcherPiHostContext(service, ctx, { stateFile });
  const call = (cmd, options = {}) => store(cmd, { ...base, ...options }, host.services);
  await call('init', description);
  const backup = await storage('backup', { stateFile, apply: true });
  let dispatch;
  if (tasks) {
    await call('start'); await call('enqueue', { item: 'work', title: 'Verify the linked native goal' });
    dispatch = (await call('tick')).dispatch;
    state.goal.status = 'active';
    state.managedRun = { id: `watcher-${digest({ goalRef: description.goalRef, attemptId: dispatch.lease.contextId }).slice(7)}`,
      adapterId: 'devrules/super-watcher/pi-goal', status: 'succeeded' };
    await call('accept', { item: 'work', lease: dispatch.lease.token });
    await call('pause'); state.goal.status = 'paused';
  }
  if (compact) {
    for (let n = 0; n < 8; n++) await call('observe', { summary: `state observation ${n}` });
    await storage('compact', { stateFile, apply: true });
  }
  const latest = await fs.readFile(stateFile);
  const restore = async () => {
    const preview = await storage('restore', { stateFile, backup: backup.backupId });
    return storage('restore', { stateFile, backup: backup.backupId, expectedCurrent: preview.currentState, apply: true });
  };
  await restore();
  const review = () => recover('recovery-inspect', { stateFile });
  const apply = async (override = {}) => recover('recovery-reconcile', {
    stateFile, expectedCurrent: (await review()).currentState, apply: true }, { ...host.services, ...override });
  return { root, repo, artifact, stateFile, state, ctx, service, host, base, call, backup, latest, restore, review, apply, dispatch,
    effects: () => nativeEffects, reads: () => proofReads, deny: () => { pass = false; },
    setReadback: (fn) => { readbackOverride = fn; } };
}

test('read-only recovery review finds omitted work without invoking a host or exposing private objectives', async (t) => {
  const f = await setup(t); const bytes = await fs.readFile(f.stateFile); const reads = f.reads();
  const report = await f.review();
  assert.equal(report.status, 'recovery-reviewable'); assert.equal(report.recoveredWorkItems, 1);
  assert.equal(report.sourceState, byteIdentity(f.latest)); assert.equal(report.applied, false);
  assert(!JSON.stringify(report).includes('Validate the fixture source'));
  assert.equal(f.reads(), reads); assert((await fs.readFile(f.stateFile)).equals(bytes));
});

test('registered native recovery restores all latest tasks and counters but leaves missions paused and unaccepted', async (t) => {
  const f = await setup(t); const old = JSON.parse(f.latest).missions[0];
  const before = (await f.call('status')).mission;
  const result = await f.apply(); assert.equal(result.status, 'recovery-reconciled');
  const current = await f.call('status');
  assert.equal(current.recoveryBarrier, null); assert.equal(current.mission.status, 'paused');
  assert.equal(current.mission.acceptance, null); assert.equal(current.mission.workItems.length, 1);
  const item = current.mission.workItems[0];
  assert.equal(item.status, 'verifying'); assert.equal(item.acceptance, null);
  for (const key of ['attempts', 'noProgress', 'reviews', 'maxAttempts', 'workKey']) assert.equal(item[key], old.workItems[0][key]);
  assert(current.mission.controlEpoch > old.controlEpoch && current.mission.controlEpoch > before.controlEpoch);
  assert(current.mission.fence > old.fence && current.mission.fence > before.fence);
  assert.equal(f.effects(), 0); assert.equal(f.state.goal.status, 'paused');
  const raw = JSON.parse(await fs.readFile(f.stateFile, 'utf8'));
  assert.equal(raw.recoveryHistory.at(-1).sourceState, byteIdentity(f.latest));
});

test('after explicit resume, recovered native work is verified without executing it again', async (t) => {
  const f = await setup(t); await f.apply(); await f.call('resume');
  let output = '';
  const result = await runWatcherCli(['run', 'product', '--adapter', 'pi-goal', '--allowed-path', 'result.mjs', '--apply'], {
    ...f.host, storeOptions: { stateFile: f.stateFile }, stdout: (s) => { output += s; } });
  assert.equal(result.status, 'completed', output); assert.equal(result.result.dispatched, 0);
  assert.equal(f.effects(), 0); assert.equal((await f.call('status')).mission.workItems[0].attempts, 1);
});

test('compacted lineage is verified and retained instead of discarding post-backup records', async (t) => {
  const f = await setup(t, { compact: true });
  assert.equal((await f.review()).status, 'recovery-reviewable'); await f.apply();
  const current = (await f.call('status')).mission;
  assert.deepEqual(current.historyArchive, JSON.parse(f.latest).missions[0].historyArchive);
  assert.equal(current.workItems.length, 1);
  assert.equal((await storage('backup', { stateFile: f.stateFile, apply: true })).status, 'backed-up');
});

test('wrong preview and arbitrary strings or JSON never supply a recovery verifier', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  await assert.rejects(recover('recovery-reconcile', { stateFile: f.stateFile, expectedCurrent: 'sha256:' + 'a'.repeat(64), apply: true }, f.host.services), /preview-changed/);
  await assert.rejects(recover('recovery-reconcile', { stateFile: f.stateFile, expectedCurrent: (await f.review()).currentState, apply: true, proof: { decision: 'pass' } }), /registered-native/);
  assert((await fs.readFile(f.stateFile)).equals(before));
});

test('dry-run never invokes verification and never writes', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  const r = await recover('recovery-reconcile', { stateFile: f.stateFile, apply: false }, { verifyRecovery: () => { throw new Error('must not run'); } });
  assert.equal(r.applied, false); assert((await fs.readFile(f.stateFile)).equals(before));
});

test('CLI requires explicit apply even for slash recovery and forbids input-based authority', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  const run = (args) => runWatcherCli(args, { ...f.host, slash: true, storeOptions: { stateFile: f.stateFile }, stdout: () => {} });
  assert.equal((await run(['recovery-reconcile'])).result.applied, false);
  assert((await fs.readFile(f.stateFile)).equals(before));
  await assert.rejects(run(['recovery-reconcile', '--input', 'authority.json']), /registry|input/);
  await assert.rejects(run(['recovery-reconcile', '--backup', f.backup.backupId]), /restore-only/);
  assert.equal((await run(['recovery-reconcile', '--expected-current', (await f.review()).currentState, '--apply'])).status, 'recovery-reconciled');
});

test('missing or corrupted exact preserved state cannot be replaced by a convenient old backup', async (t) => {
  for (const mode of ['missing', 'corrupt']) {
    const f = await setup(t);
    const preserved = path.join(`${f.stateFile}.history`, 'preserved', `${byteIdentity(f.latest).slice(7)}.raw`);
    if (mode === 'missing') await fs.unlink(preserved); else await fs.writeFile(preserved, 'broken');
    const before = await fs.readFile(f.stateFile);
    assert.equal((await f.review()).status, 'recovery-blocked');
    await assert.rejects(f.apply()); assert((await fs.readFile(f.stateFile)).equals(before));
  }
});

test('invalid pre-restore bytes remain quarantined rather than inventing missing task history', async (t) => {
  const f = await setup(t);
  await fs.writeFile(f.stateFile, 'corrupt original state'); await f.restore();
  const report = await f.review(); assert.equal(report.status, 'recovery-blocked'); assert.equal(report.reason, 'latest-state-invalid');
});

test('absent pre-restore file and nested recovery remain explicit blocked states', async (t) => {
  const f = await setup(t);
  await fs.unlink(f.stateFile); await f.restore();
  assert.equal((await f.review()).reason, 'latest-state-was-missing');
  await f.restore(); assert.equal((await f.review()).reason, 'nested-recovery-needs-external-history');
});

test('unrelated valid event lineage is rejected even when all checksums are recomputed', async (t) => {
  const f = await setup(t);
  const forged = JSON.parse(f.latest); const m = forged.missions[0];
  m.events = []; delete m.historyArchive; sealRegistry(forged, new Date());
  await writeState(f.stateFile, forged); await f.restore();
  assert.equal((await f.review()).reason, 'latest-state-not-descended-from-backup');
});

test('another mission missing from the backup is retained and unsupported native multi-mission clearance is refused', async (t) => {
  const f = await setup(t);
  await fs.writeFile(f.stateFile, f.latest);
  await store('init', { ...f.base, mission: 'later-project', objective: 'Do not silently discard this', criteria: ['real outcome'] });
  await f.restore(); const report = await f.review(); assert.equal(report.missionCount, 2);
  const before = await fs.readFile(f.stateFile); await assert.rejects(f.apply(), /exactly one/);
  assert((await fs.readFile(f.stateFile)).equals(before));
});

test('native counterevidence, unfinished work or changed session cannot clear quarantine', async (t) => {
  for (const mode of ['evidence', 'session', 'running', 'unknown', 'pending']) {
    const f = await setup(t);
    if (mode === 'evidence') f.deny();
    if (mode === 'session') f.state.sessionGeneration++;
    if (mode === 'running') f.state.managedRun.status = 'running';
    if (mode === 'unknown') f.state.managedRun.status = 'cancelled';
    if (mode === 'pending') f.ctx.hasPendingMessages = () => true;
    const bytes = await fs.readFile(f.stateFile); await assert.rejects(f.apply());
    assert((await fs.readFile(f.stateFile)).equals(bytes));
  }
});

test('stale proof, incomplete coverage, self-verification or wrong attempt cannot release data', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  for (const change of [
    (p) => { p.expiresAt = '2020-01-01T00:00:00Z'; },
    (p) => { p.subjectDigest = digest('wrong subject'); },
    (p) => { p.missions = []; },
    (p) => { p.missions[0].items = []; },
    (p) => { p.missions[0].quiesced = false; },
    (p) => { p.verifierContextId = f.dispatch.lease.contextId; },
    (p) => { p.missions[0].items[0].attemptContext = 'wrong'; },
    (p) => { p.missions[0].items[0].outcome = 'not-applied'; },
    (p) => { p.evidence = []; },
  ]) {
    await assert.rejects(f.apply({ verifyRecovery: async (...args) => { const held = await f.host.services.verifyRecovery(...args); change(held.proof); return held; } }));
    assert((await fs.readFile(f.stateFile)).equals(before));
  }
  await f.apply(); // Every failed validation must release the native exclusion.
});

test('native hold is rechecked at commit and a new native intent prevents clearance', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  await assert.rejects(f.apply({ verifyRecovery: async (...args) => {
    const held = await f.host.services.verifyRecovery(...args); f.state.branchEpoch++; return held;
  } }), /changed/);
  assert((await fs.readFile(f.stateFile)).equals(before));
});

test('concurrent state changes invalidate the readback and never get overwritten', async (t) => {
  const f = await setup(t); let changed;
  await assert.rejects(f.apply({ verifyRecovery: async (...args) => {
    const held = await f.host.services.verifyRecovery(...args);
    const state = JSON.parse(await fs.readFile(f.stateFile)); state.recoveryBarrier.id = crypto.randomUUID();
    await writeState(f.stateFile, sealRegistry(state, new Date())); changed = await fs.readFile(f.stateFile); return held;
  } }), /changed-during/);
  assert((await fs.readFile(f.stateFile)).equals(changed));
});

test('cancelled recovery cannot commit, and the native hold releases on the failure path', async (t) => {
  const f = await setup(t); const abort = new AbortController(); const before = await fs.readFile(f.stateFile);
  await assert.rejects(f.apply({ signal: abort.signal, verifyRecovery: async (...args) => {
    const held = await f.host.services.verifyRecovery(...args); abort.abort(); return held;
  } }));
  assert((await fs.readFile(f.stateFile)).equals(before)); await f.apply();
});

test('timed-out native callback is not a new permission to verify or execute', async (t) => {
  const f = await setup(t); let enter; let finish;
  const entered = new Promise((resolve) => { enter = resolve; });
  const pending = new Promise((resolve) => { finish = resolve; });
  const original = f.host.services.verifyRecovery;
  const slow = { recoveryTimeoutMs: 10, verifyRecovery: async (...args) => { enter(); await pending; return original(...args); } };
  const run = f.apply(slow); await entered; await assert.rejects(run, /budget|timeout/);
  assert.equal((await f.apply()).status, 'callbacks-draining');
  finish(); await sleep(20); await f.apply();
});

test('archive publication failure preserves quarantine and never falsely reports a rollback', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  const original = fs.link;
  fs.link = async () => { throw Object.assign(new Error('test disk failure'), { code: 'ENOSPC' }); };
  try { await assert.rejects(f.apply(), /disk failure/); } finally { fs.link = original; }
  assert((await fs.readFile(f.stateFile)).equals(before)); await f.apply();
});

test('symlinked and hardlinked preserved provenance is rejected', async (t) => {
  const f = await setup(t); const p = path.join(`${f.stateFile}.history`, 'preserved', `${byteIdentity(f.latest).slice(7)}.raw`);
  const linked = path.join(f.root, 'linked'); await fs.link(p, linked);
  await assert.rejects(f.review(), /link|private/); await fs.unlink(linked);
  await fs.rename(p, linked); await fs.symlink(linked, p); await assert.rejects(f.review());
});

test('untouched work, dependencies and future wait floors are retained without marking work accepted', async (t) => {
  const f = await setup(t); await fs.writeFile(f.stateFile, f.latest);
  await f.call('enqueue', { item: 'later', title: 'Later work', dependsOn: ['work'] });
  const value = JSON.parse(await fs.readFile(f.stateFile));
  value.missions[0].workItems[1].notBefore = new Date(Date.now() + 3_600_000).toISOString();
  value.missions[0].resourceWait = { schemaVersion: 1, phase: 'planning', adapterId: 'pi-goal', reasonCode: '429',
    observedAt: new Date().toISOString(), until: new Date(Date.now() + 3_600_000).toISOString() };
  await writeState(f.stateFile, sealRegistry(value, new Date()));
  const latest = JSON.parse(await fs.readFile(f.stateFile)); await f.restore();
  await f.apply(); const current = (await f.call('status')).mission;
  assert.deepEqual(current.workItems[1].dependsOn, ['work']); assert.equal(current.workItems[1].attempts, 0);
  assert.equal(current.workItems[1].status, 'queued'); assert.equal(current.workItems[1].notBefore, latest.missions[0].workItems[1].notBefore);
  assert.deepEqual(current.resourceWait, latest.missions[0].resourceWait);
});

test('stopped missions are never resurrected by a successful recovery review', async (t) => {
  const f = await setup(t); await fs.writeFile(f.stateFile, f.latest); await f.call('stop'); await f.restore();
  await f.apply(); assert.equal((await f.call('status')).mission.status, 'stopped');
  await assert.rejects(f.call('resume'), /terminal/);
});

test('a missing prior archive blocks clearance rather than severing historical evidence', async (t) => {
  const f = await setup(t, { compact: true });
  const old = JSON.parse(f.latest).missions[0].historyArchive;
  await fs.unlink(path.join(`${f.stateFile}.history`, 'snapshots', `${old.backupId}.json`));
  const before = await fs.readFile(f.stateFile);
  await assert.rejects(f.apply(), /backup|digest/); assert((await fs.readFile(f.stateFile)).equals(before));
});

test('a post-rename flush failure is reported without pretending the new paused data was rolled back', async (t) => {
  const f = await setup(t); const original = fs.open; let failed = false;
  fs.open = async (...args) => {
    const handle = await original(...args);
    if (args[0] === f.stateFile && args[1] === 'r') {
      handle.sync = async () => { failed = true; throw new Error('fixture fsync failure'); };
    }
    return handle;
  };
  try { await assert.rejects(f.apply(), /fsync/); } finally { fs.open = original; }
  assert.equal(failed, true); const result = await f.call('status');
  assert.equal(result.recoveryBarrier, null); assert.equal(result.mission.status, 'paused');
  assert.equal(result.mission.workItems[0].status, 'verifying'); assert.equal(f.effects(), 0);
});

test('recovered proof markers cannot be detached from their persisted audit', async (t) => {
  const f = await setup(t); await f.apply();
  const value = JSON.parse(await fs.readFile(f.stateFile)); delete value.recoveryHistory;
  // Even a rewritten overall checksum cannot make a dangling marker valid.
  const { integrity, ...body } = value; value.integrity = digest(body);
  await fs.writeFile(f.stateFile, JSON.stringify(value)); await assert.rejects(f.call('doctor'), /audit record/);
});

test('native final readback detects file changes after the first proof before clearing isolation', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  await assert.rejects(f.apply({ verifyRecovery: async (...args) => {
    const held = await f.host.services.verifyRecovery(...args);
    await fs.writeFile(f.artifact, 'export const value = 0;\n');
    return held;
  } }), /changed|unverified|readback/);
  assert((await fs.readFile(f.stateFile)).equals(before));
});

test('commit readback timeout retains both native and registry ownership until the real read settles', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  let entered; let finish; let settled; let subject;
  const ready = new Promise((resolve) => { entered = resolve; });
  const pending = new Promise((resolve) => { finish = resolve; });
  const drained = new Promise((resolve) => { settled = resolve; });
  // The readback below is held until finish(), so the budget always expires
  // while it is held; the budget only needs room to reach it on a loaded host.
  const running = f.apply({ recoveryTimeoutMs: 2_000, verifyRecovery: async (...args) => {
    subject = args[0];
    const held = await f.host.services.verifyRecovery(...args);
    f.setReadback(async () => {
      entered(); await pending;
      const bytes = await fs.readFile(f.artifact);
      return { ready: true, changed: false, restored: true,
        observation: { mode: 'git', fingerprint: crypto.createHash('sha256').update(bytes).digest('hex') } };
    });
    const guard = held.assertCurrent;
    held.assertCurrent = async (...guardArgs) => { try { return await guard(...guardArgs); } finally { settled(); } };
    return held;
  } });
  const expired = assert.rejects(running, /budget|timeout/);
  await ready; await expired;
  assert((await fs.readFile(f.stateFile)).equals(before));
  assert.equal((await f.apply()).status, 'callbacks-draining');
  await assert.rejects(f.service.verifyRecovery(f.ctx, subject), /callbacks are still draining/);
  finish(); await drained; f.setReadback(null); await f.apply();
});

test('proof expiry during final readback rejects the storage commit', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile); let clock = new Date();
  await assert.rejects(f.apply({ now: () => clock, verifyRecovery: async (...args) => {
    const held = await f.host.services.verifyRecovery(...args);
    const guard = held.assertCurrent;
    held.assertCurrent = async (...guardArgs) => {
      const result = await guard(...guardArgs); clock = new Date(Date.parse(held.proof.expiresAt) + 1); return result;
    };
    return held;
  } }), /stale-recovery-proof/);
  assert((await fs.readFile(f.stateFile)).equals(before)); await f.apply();
});

async function projectedPi(t) {
  const f = await setup(t);
  const project = path.join(f.root, 'pi-projection'); await fs.mkdir(project);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'modules/super-watcher/module.json')));
  assert.equal(manifest.revision, 6);
  for (const file of ['safe-files.mjs', ...manifest.resources.find((entry) => entry.id === 'kernel').files]) {
    await fs.copyFile(path.join(root, 'scripts/devrules-lib', file), path.join(project, file));
  }
  for (const file of ['pi-super-watcher-extension.ts', 'pi-module-super-watcher-registration.ts']) {
    await fs.copyFile(path.join(root, 'hooks', file), path.join(project, file));
  }
  const register = (await import(pathToFileURL(path.join(project, 'pi-module-super-watcher-registration.ts')))).default;
  const commands = new Map(); const events = new Map(); const messages = [];
  register({ registerCommand: (id, value) => commands.set(id, value), on: (id, value) => events.set(id, value) },
    { services: new Map([['goal-kernel', { supervision: f.service }], ['governed-orchestration', {}]]) });
  f.ctx.ui = { notify: (message, level) => messages.push({ message, level }) };
  assert.deepEqual([...commands.keys()], ['watcher']);
  const invoke = (value) => commands.get('watcher').handler(`${value} --state "${f.stateFile}"`, f.ctx);
  return { ...f, invoke, events, messages };
}

test('actual declared Pi projection performs preview and native recovery without an executor or auto-resume', async (t) => {
  const f = await projectedPi(t); const before = await fs.readFile(f.stateFile);
  await f.invoke('recovery-inspect');
  await f.invoke('recovery-reconcile');
  assert((await fs.readFile(f.stateFile)).equals(before), 'both default slash actions are inert');
  const preview = await f.review();
  await f.invoke(`recovery-reconcile --expected-current ${preview.currentState} --apply`);
  assert(!f.messages.some((entry) => entry.level === 'error'), JSON.stringify(f.messages));
  assert(f.messages.some((entry) => entry.message.includes('RECOVERY-RECONCILED')));
  assert.equal((await f.call('status')).mission.status, 'paused'); assert.equal(f.effects(), 0);
});

test('Pi main user input cancels in-flight recovery but ordinary status queries do not', async (t) => {
  const f = await projectedPi(t); const before = await fs.readFile(f.stateFile);
  let enter; let finish;
  const ready = new Promise((resolve) => { enter = resolve; });
  const pending = new Promise((resolve) => { finish = resolve; });
  f.setReadback(async () => { enter(); await pending; return { ready: true, changed: false, restored: true,
    observation: { mode: 'git', fingerprint: crypto.createHash('sha256').update(await fs.readFile(f.artifact)).digest('hex') } }; });
  const preview = await f.review();
  const applying = f.invoke(`recovery-reconcile --expected-current ${preview.currentState} --apply`);
  await ready;
  await f.invoke('status product');
  assert(!f.messages.some((entry) => entry.level === 'error'));
  await f.events.get('before_agent_start')({}, f.ctx);
  finish(); await applying;
  assert((await fs.readFile(f.stateFile)).equals(before));
  assert(f.messages.some((entry) => entry.level === 'error'));
  assert.equal(f.effects(), 0);
});

test('an empty ordinary work list does not grant paused recovery verification', async (t) => {
  const f = await setup(t, { tasks: false });
  const description = await f.service.describe(f.ctx);
  await assert.rejects(f.host.services.verifyEvidence({ goalRef: description.goalRef,
    criteria: description.criteria, criterionIds: ['c1'], work: [], subjectDigest: digest('ordinary-empty-mission') }), /not runnable/);
});

test('reconciled audit and task floors survive backup, compaction and a later reviewed restoration', async (t) => {
  const f = await setup(t, { compact: true }); await f.apply();
  const first = JSON.parse(await fs.readFile(f.stateFile));
  const archived = await storage('backup', { stateFile: f.stateFile, apply: true });
  for (let index = 0; index < 5; index++) await f.call('observe', { summary: `post-review ${index}` });
  await storage('compact', { stateFile: f.stateFile, apply: true });
  const preview = await storage('restore', { stateFile: f.stateFile, backup: archived.backupId });
  await storage('restore', { stateFile: f.stateFile, backup: archived.backupId, expectedCurrent: preview.currentState, apply: true });
  await f.apply();
  const result = JSON.parse(await fs.readFile(f.stateFile));
  assert.equal(result.recoveryHistory.length, 2);
  assert.deepEqual(result.recoveryHistory[0], first.recoveryHistory[0]);
  assert.equal(result.missions[0].workItems[0].attempts, first.missions[0].workItems[0].attempts);
  assert.equal(result.missions[0].status, 'paused'); assert.equal(f.effects(), 0);
  assert.equal((await f.call('doctor')).status, 'pass');
});
