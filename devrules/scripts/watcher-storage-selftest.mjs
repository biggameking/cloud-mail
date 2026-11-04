#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { fixture } from './watcher-test-support.mjs';
import { runWatcherStorageCommand } from './devrules-lib/watcher-storage.mjs';
import { readState, sealRegistry, validateRegistry, writeState } from './devrules-lib/watcher-journal.mjs';
import { digest } from './devrules-lib/watcher-contract.mjs';
import { runWatcherSupervisor } from './devrules-lib/watcher-supervisor.mjs';
import { runWatcherCli } from './devrules-lib/watcher-command.mjs';
import { parseWatcherArgs } from './devrules-lib/watcher-arguments.mjs';
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
async function setup(t) {
  const f = await fixture(); t.after(f.dispose);
  const storage = (command, options = {}, services = {}) => runWatcherStorageCommand(command, { ...f.base, ...options }, { now: f.now, ...services });
  const snapshot = (id) => path.join(`${f.stateFile}.history`, 'snapshots', `${id}.json`);
  const expand = async () => { for (let i = 0; i < 15; i++) await f.call('observe', { summary: `observation-${i}` }); };
  return { ...f, storage, snapshot, expand };
}

test('backup preview and empty inventory make no filesystem changes', async (t) => {
  const f = await setup(t); const before = await fs.readFile(f.stateFile);
  assert.deepEqual((await f.storage('backups')).snapshots, []);
  const result = await f.storage('backup', { apply: false });
  assert.equal(result.backupId, hash(before)); assert.equal(result.applied, false);
  assert((await fs.readFile(f.stateFile)).equals(before));
  await assert.rejects(fs.stat(`${f.stateFile}.history`), /ENOENT/);
});

test('active backup preserves exact bytes without changing a lease and deduplicates', async (t) => {
  const f = await setup(t); await f.start(); const before = await fs.readFile(f.stateFile);
  const first = await f.storage('backup'); const second = await f.storage('backup');
  assert.equal(first.created, true); assert.equal(second.created, false);
  assert.equal(first.backupId, second.backupId);
  assert((await fs.readFile(f.snapshot(first.backupId))).equals(before));
  assert((await fs.readFile(f.stateFile)).equals(before));
  // NTFS does not preserve POSIX permission bits; Windows enforces the
  // private-path policy through owner checks instead.
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(f.snapshot(first.backupId))).mode & 0o777, 0o600);
    assert.equal((await fs.stat(`${f.stateFile}.history`)).mode & 0o777, 0o700);
  }
  assert.equal((await f.storage('backups')).snapshots[0].status, 'verified');
});

test('missing/corrupt state cannot silently become a backup of an empty registry', async (t) => {
  const f = await setup(t); await fs.unlink(f.stateFile);
  await assert.rejects(f.storage('backup'), /missing/);
  await fs.writeFile(f.stateFile, '{broken');
  await assert.rejects(f.storage('backup'));
  await assert.rejects(fs.stat(`${f.stateFile}.history`), /ENOENT/);
});

test('compaction archives full history but preserves work, budgets, evidence and waits', async (t) => {
  const f = await setup(t); const dispatch = await f.start();
  await f.call('wait', { item: 'work', lease: dispatch.lease.token, reason: 'known wait', until: new Date(+f.now() + 90_000).toISOString() });
  await f.call('pause'); await f.expand();
  const beforeBytes = await fs.readFile(f.stateFile); const before = JSON.parse(beforeBytes);
  const preview = await f.storage('compact', { apply: false });
  assert(preview.afterBytes < preview.beforeBytes);
  await assert.rejects(fs.stat(`${f.stateFile}.history`), /ENOENT/);
  const result = await f.storage('compact'); const after = await readState(f.stateFile);
  assert.equal(result.status, 'compacted'); assert(result.afterBytes < result.beforeBytes);
  assert((await fs.readFile(f.snapshot(result.backupId))).equals(beforeBytes));
  const old = before.missions[0]; const current = after.missions[0];
  for (const field of ['workItems', 'status', 'fence', 'controlEpoch', 'planNoProgress', 'criteria', 'goalRef', 'nextItemSequence']) assert.deepEqual(current[field], old[field], field);
  assert.equal(current.events.length, 2);
  assert.equal(current.historyArchive.previousEventHead, old.events.at(-1).hash);
  assert.equal((await f.storage('compact')).status, 'not-required');
  await f.call('resume'); assert.equal((await f.call('tick')).status, 'waiting');
});

test('compaction refuses active missions and cannot pause someone else implicitly', async (t) => {
  const f = await setup(t); await f.start(); const bytes = await fs.readFile(f.stateFile);
  await assert.rejects(f.storage('compact'), /pause all/);
  assert((await fs.readFile(f.stateFile)).equals(bytes));
});

test('two compactions preserve a traversable chain of full archived versions', async (t) => {
  const f = await setup(t); await f.expand(); const a = await f.storage('compact');
  await f.expand(); const b = await f.storage('compact');
  assert.notEqual(a.backupId, b.backupId);
  const parent = validateRegistry(JSON.parse(await fs.readFile(f.snapshot(b.backupId))));
  assert.equal(parent.missions[0].historyArchive.backupId, a.backupId);
  assert.equal(hash(await fs.readFile(f.snapshot(a.backupId))), a.backupId);
});

test('existing conflicting archive is never overwritten or used to trim history', async (t) => {
  const f = await setup(t); await f.expand(); const bytes = await fs.readFile(f.stateFile);
  const backup = await f.storage('backup'); await fs.writeFile(f.snapshot(backup.backupId), 'corrupt archive');
  await assert.rejects(f.storage('compact'), /conflict/);
  assert((await fs.readFile(f.stateFile)).equals(bytes));
  assert.equal(await fs.readFile(f.snapshot(backup.backupId), 'utf8'), 'corrupt archive');
  assert.equal((await f.storage('backups')).snapshots[0].status, 'invalid');
});

test('archive publication failure preserves original state and cleans only owned temp', async (t) => {
  const f = await setup(t); await f.expand(); const before = await fs.readFile(f.stateFile);
  const link = fs.link; fs.link = async () => { throw Object.assign(new Error('fixture disk full'), { code: 'ENOSPC' }); };
  try { await assert.rejects(f.storage('compact'), /disk full/); } finally { fs.link = link; }
  assert((await fs.readFile(f.stateFile)).equals(before));
  assert.deepEqual(await fs.readdir(path.join(`${f.stateFile}.history`, 'snapshots')), []);
});

test('state replacement failure leaves a verified archive and the original live bytes', async (t) => {
  const f = await setup(t); await f.expand(); const bytes = await fs.readFile(f.stateFile);
  const rename = fs.rename;
  fs.rename = async (from, to) => { if (to === f.stateFile) throw new Error('fixture replacement denied'); return rename(from, to); };
  try { await assert.rejects(f.storage('compact'), /replacement denied/); } finally { fs.rename = rename; }
  assert((await fs.readFile(f.stateFile)).equals(bytes));
  assert((await fs.readFile(f.snapshot(hash(bytes)))).equals(bytes));
});

test('cancellation after archive publication does not trim original history', async (t) => {
  const f = await setup(t); await f.expand(); const bytes = await fs.readFile(f.stateFile);
  const abort = new AbortController(); const link = fs.link;
  fs.link = async (...args) => { const result = await link(...args); abort.abort(new Error('fixture cancelled')); return result; };
  try { await assert.rejects(f.storage('compact', {}, { signal: abort.signal }), /cancelled/); } finally { fs.link = link; }
  assert((await fs.readFile(f.stateFile)).equals(bytes));
  assert((await fs.readFile(f.snapshot(hash(bytes)))).equals(bytes));
});

test('an external edit during publication is not overwritten by a stale compact candidate', async (t) => {
  const f = await setup(t); await f.expand(); const original = await fs.readFile(f.stateFile);
  const next = JSON.parse(original); next.marker = 'independent maintenance'; sealRegistry(next, f.now());
  const link = fs.link; let injected = false;
  fs.link = async (...args) => { const result = await link(...args); if (!injected) { injected = true; await writeState(f.stateFile, next); } return result; };
  try { await assert.rejects(f.storage('compact'), /state changed/); } finally { fs.link = link; }
  assert.equal((await readState(f.stateFile)).marker, next.marker);
  assert((await fs.readFile(f.snapshot(hash(original)))).equals(original));
});

test('restore preserves corrupt original bytes and enforces a whole-registry execution quarantine', async (t) => {
  const f = await setup(t); const claim = await f.start(); const backup = await f.storage('backup');
  const corrupt = Buffer.from([0x7b, 0x22, 0xff, 0x00, 0x20]); await fs.writeFile(f.stateFile, corrupt);
  const preview = await f.storage('restore', { backup: backup.backupId, apply: false });
  assert.equal(preview.currentState, `sha256:${hash(corrupt)}`); assert((await fs.readFile(f.stateFile)).equals(corrupt));
  await assert.rejects(f.storage('restore', { backup: backup.backupId }), /expected-current/);
  const result = await f.storage('restore', { backup: backup.backupId, expectedCurrent: preview.currentState });
  assert.equal(result.status, 'recovery-quarantined');
  const preserved = path.join(`${f.stateFile}.history`, 'preserved', `${hash(corrupt)}.raw`);
  assert((await fs.readFile(preserved)).equals(corrupt));
  const current = (await f.call('status')).mission;
  assert.equal(current.status, 'paused'); assert.equal(current.lease, null); assert.equal(current.workItems[0].status, 'uncertain');
  assert.equal(current.workItems[0].attempts, 1); assert.equal((await f.call('doctor')).status, 'recovery-quarantined');
  let hostCalls = 0;
  for (const action of ['resume', 'start', 'tick', 'claim', 'configure', 'bind', 'enqueue', 'complete', 'accept', 'reconcile']) {
    await assert.rejects(f.call(action, { item: 'work', lease: claim.lease.token, criteria: ['replacement'], criterionIds: ['c1'], title: 'replacement' }, {
      verifyEvidence: () => { hostCalls++; }, reconcileEffects: () => { hostCalls++; },
    }), /quarantined/);
  }
  await assert.rejects(f.call('init', { mission: 'bypass', objective: 'new', criteria: ['new'] }), /quarantined/);
  assert.equal((await runWatcherSupervisor(f.base, () => { hostCalls++; })).status, 'recovery-quarantined');
  assert.equal(hostCalls, 0);
});

test('missing-state restoration requires an explicit missing identity and no automatic fallback', async (t) => {
  const f = await setup(t); const backup = await f.storage('backup'); await fs.unlink(f.stateFile);
  assert.equal((await readState(f.stateFile)).missions.length, 0);
  const preview = await f.storage('restore', { backup: backup.backupId, apply: false });
  assert.equal(preview.currentState, 'missing'); await assert.rejects(fs.stat(f.stateFile), /ENOENT/);
  await f.storage('restore', { backup: backup.backupId, expectedCurrent: 'missing' });
  assert.equal((await readState(f.stateFile)).recoveryBarrier.status, 'quarantined');
});

test('restore rejects stale preview and refuses a healthy active registry', async (t) => {
  const f = await setup(t); const backup = await f.storage('backup');
  const preview = await f.storage('restore', { backup: backup.backupId, apply: false });
  await f.call('observe', { summary: 'new state since preview' }); const before = await fs.readFile(f.stateFile);
  await assert.rejects(f.storage('restore', { backup: backup.backupId, expectedCurrent: preview.currentState }), /expected-current/);
  assert((await fs.readFile(f.stateFile)).equals(before));
  await f.call('start'); await assert.rejects(f.storage('restore', { backup: backup.backupId, expectedCurrent: 'missing' }), /pause all/);
});

test('restored completed claims become historical candidates, not live acceptance', async (t) => {
  const f = await setup(t); const d = await f.start();
  await f.call('accept', { item: 'work', lease: d.lease.token, evidence: f.artifact }, f.services);
  await f.call('complete', { evidence: f.artifact }, f.services);
  const old = (await f.call('status')).mission; const backup = await f.storage('backup');
  const preview = await f.storage('restore', { backup: backup.backupId, apply: false });
  await f.storage('restore', { backup: backup.backupId, expectedCurrent: preview.currentState });
  const current = (await f.call('status')).mission;
  assert.equal(current.status, 'paused'); assert.equal(current.acceptance, null);
  assert.deepEqual(current.restoredAcceptanceCandidate, old.acceptance);
  assert.equal(current.workItems[0].status, 'verifying'); assert.equal(current.workItems[0].acceptance, null);
  assert.equal(current.workItems[0].attempts, old.workItems[0].attempts);
});

test('history symlinks, hardlinked snapshots and permissive private directories fail closed', async (t) => {
  const f = await setup(t); const foreign = path.join(f.root, 'foreign'); await fs.mkdir(foreign);
  await fs.symlink(foreign, `${f.stateFile}.history`);
  await assert.rejects(f.storage('backup'), /links|symlink/);
  assert.deepEqual(await fs.readdir(foreign), []); await fs.unlink(`${f.stateFile}.history`);
  const backup = await f.storage('backup'); const archive = f.snapshot(backup.backupId);
  await fs.link(archive, path.join(f.root, 'alias'));
  await assert.rejects(f.storage('restore', { backup: backup.backupId, apply: false }), /link/);
  await fs.unlink(path.join(f.root, 'alias'));
  if (process.platform !== 'win32') {
    // Windows cannot express the permissive POSIX directory mode, so the
    // fail-closed mode check has no equivalent case there.
    await fs.chmod(`${f.stateFile}.history`, 0o755);
    await assert.rejects(f.storage('backups'), /private/);
  }
});

test('corrupt or foreign backup bytes are rejected before any source replacement', async (t) => {
  const f = await setup(t); const backup = await f.storage('backup'); const before = await fs.readFile(f.stateFile);
  await fs.writeFile(f.snapshot(backup.backupId), '{}');
  await assert.rejects(f.storage('restore', { backup: backup.backupId, expectedCurrent: `sha256:${hash(before)}` }), /digest mismatch/);
  assert((await fs.readFile(f.stateFile)).equals(before));
  for (const bad of ['../../secret', '/file', 'a'.repeat(63), '', null]) await assert.rejects(f.storage('restore', { backup: bad, apply: false }), /exact SHA/);
});

test('concurrent supported backup writers deduplicate a complete snapshot', async (t) => {
  const f = await setup(t);
  const results = await Promise.all([f.storage('backup'), f.storage('backup'), f.storage('backup')]);
  assert.equal(new Set(results.map((r) => r.backupId)).size, 1);
  assert.equal(results.filter((r) => r.created).length, 1);
  assert.equal((await f.storage('backups')).snapshots.length, 1);
});

test('compacted lineage cannot be detached from its first history event', async (t) => {
  const f = await setup(t); await f.expand(); await f.storage('compact');
  const state = await readState(f.stateFile); state.missions[0].historyArchive.backupId = '0'.repeat(64);
  sealRegistry(state, f.now());
  await assert.rejects(writeState(f.stateFile, state), /lineage/);
});

test('CLI and slash expose storage but restore never gains implicit apply', async (t) => {
  const f = await setup(t);
  assert.equal(parseWatcherArgs(['restore', '--backup', 'a'.repeat(64)], { slash: true }).options.apply, false);
  assert.equal(parseWatcherArgs(['backup'], { slash: true }).options.apply, true);
  for (const args of [['start', 'x', '--backup', 'a'.repeat(64)], ['compact', '--mission', 'test'], ['restore', '--input', 'fake'], ['restore', '--apply', '--dry-run']]) assert.throws(() => parseWatcherArgs(args));
  let output = '';
  const created = await runWatcherCli(['backup', '--state', f.stateFile, '--apply'], { stdout: (s) => { output += s; } });
  assert.equal(created.status, 'backed-up'); assert.match(output, /Backup:/);
  const preview = await runWatcherCli(['restore', '--state', f.stateFile, '--backup', created.result.backupId], { slash: true, stdout: () => {} });
  assert.equal(preview.status, 'dry-run');
  const restored = await runWatcherCli(['restore', '--state', f.stateFile, '--backup', created.result.backupId, '--expected-current', preview.result.currentState, '--apply'], { stdout: () => {} });
  assert.equal(restored.status, 'recovery-quarantined'); assert.equal(restored.exitCode, 1);
});

test('missing parent history blocks further compaction and marks incomplete backups invalid', async (t) => {
  const f = await setup(t); await f.expand(); const a = await f.storage('compact');
  await f.expand(); const b = await f.storage('backup');
  await fs.unlink(f.snapshot(a.backupId)); const before = await fs.readFile(f.stateFile);
  await assert.rejects(f.storage('compact'), /missing|exist/);
  await assert.rejects(f.storage('restore', { backup: b.backupId, apply: false }), /missing|exist/);
  assert((await fs.readFile(f.stateFile)).equals(before));
  assert.equal((await f.storage('backups')).snapshots[0].status, 'invalid');
});

test('process death after archive publication leaves the old registry and full history readable', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const f = await setup(t); await f.expand(); const before = await fs.readFile(f.stateFile);
  const storageUrl = new URL('./devrules-lib/watcher-storage.mjs', import.meta.url).href;
  const program = `import fs from 'node:fs/promises';
import {runWatcherStorageCommand} from ${JSON.stringify(storageUrl)};
const rename=fs.rename;
fs.rename=async(from,to)=>{ if(to===${JSON.stringify(f.stateFile)}) process.kill(process.pid,'SIGKILL'); return rename(from,to); };
await runWatcherStorageCommand('compact',{stateFile:${JSON.stringify(f.stateFile)},apply:true});`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', program], { encoding: 'utf8', timeout: 8_000 });
  // POSIX reports the forceful kill as SIGKILL; Windows reports it as a
  // non-zero exit with a null signal. Either proves the crash boundary.
  assert(child.signal === 'SIGKILL' || child.status !== 0, child.stderr);
  assert((await fs.readFile(f.stateFile)).equals(before));
  assert((await fs.readFile(f.snapshot(hash(before)))).equals(before));
  assert.equal((await readState(f.stateFile)).missions.length, 1);
  // This proves exact crash-boundary bytes, not OS reboot or scheduler recovery.
});

test('failure after atomic replacement is reported, and recovery inspection sees a valid version', async (t) => {
  const f = await setup(t); await f.expand(); const before = await fs.readFile(f.stateFile);
  const open = fs.open; let injected = false;
  fs.open = async (...args) => {
    const handle = await open(...args);
    if (args[0] === f.stateFile && args[1] === 'r' && !injected) {
      injected = true; handle.sync = async () => { throw new Error('fixture durability flush failed'); };
    }
    return handle;
  };
  try { await assert.rejects(f.storage('compact'), /durability flush failed/); } finally { fs.open = open; }
  assert.equal(injected, true);
  assert.equal((await readState(f.stateFile)).missions[0].events.length, 2);
  assert((await fs.readFile(f.snapshot(hash(before)))).equals(before));
  assert.equal((await f.storage('compact')).status, 'not-required');
});

test('invalid snapshot diagnostics do not echo private damaged content', async (t) => {
  const f = await setup(t); await fs.writeFile(f.stateFile, 'private-do-not-echo-this-value');
  await assert.rejects(f.storage('backup'), (error) => !error.message.includes('private-do-not-echo') && /invalid watcher snapshot/.test(error.message));
});


test('real public state mode is refused without rewriting its bytes', { skip: process.platform === 'win32' }, async (t) => {
  const f = await setup(t); const original = await fs.readFile(f.stateFile);
  await fs.chmod(f.stateFile, 0o644);
  await assert.rejects(readState(f.stateFile), /private/);
  await assert.rejects(f.storage('backup'), /private/);
  assert((await fs.readFile(f.stateFile)).equals(original));
});

test('native macOS allow ACLs on private state and history are refused; deny-only ACLs remain valid', { skip: process.platform !== 'darwin' }, async (t) => {
  const f = await setup(t); const original = await fs.readFile(f.stateFile);
  const acl = (permission, target) => execFileSync('/bin/chmod', ['+a', permission, target]);
  acl('everyone allow read', f.stateFile);
  await assert.rejects(f.storage('backup'), /ACL grants/);
  await assert.rejects(f.call('start'), /ACL grants/);
  assert((await fs.readFile(f.stateFile)).equals(original));
  execFileSync('/bin/chmod', ['-N', f.stateFile]);
  acl('everyone deny execute', f.stateFile);
  const backup = await f.storage('backup');
  assert.equal(backup.status, 'backed-up');
  const history = `${f.stateFile}.history`;
  acl('everyone allow list,search', history);
  await assert.rejects(f.storage('backups'), /ACL grants/);
  execFileSync('/bin/chmod', ['-N', history]);
  acl('everyone allow read', f.snapshot(backup.backupId));
  await assert.rejects(f.storage('restore', { backup: backup.backupId, apply: false }), /ACL grants/);
  assert((await fs.readFile(f.stateFile)).equals(original));
});
