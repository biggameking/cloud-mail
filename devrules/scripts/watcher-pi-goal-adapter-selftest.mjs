#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { runWatcherCli } from './devrules-lib/watcher-command.mjs';
import { runWatcherStoreCommand } from './devrules-lib/watcher-store.mjs';
import { createWatcherPiGoalAdapter, createWatcherPiHostContext } from './devrules-lib/watcher-pi-goal-adapter.mjs';
import { goalFixture } from './watcher-goal-test-support.mjs';

async function scenario(t) {
  const f = await goalFixture(t);
  const stateFile = path.join(f.temp, 'private', 'missions.json');
  const storeOptions = { stateFile };
  const host = createWatcherPiHostContext(f.service, f.ctx, storeOptions);
  const io = { ...host, storeOptions, stdout: () => {}, slash: true };
  const cli = (argv) => runWatcherCli(argv, io);
  const status = () => runWatcherStoreCommand('status', { stateFile, mission: 'demo' });
  await cli(['adopt-goal', 'demo']);
  return { ...f, stateFile, host, cli, io, status };
}

test('public adoption pins the actual Goal contract rather than invented goal-ref input', async (t) => {
  const f = await scenario(t); const state = (await f.status()).mission;
  const b = await f.service.describe(f.ctx);
  assert.equal(state.goalRef, b.goalRef); assert.deepEqual(state.criteria, b.criteria);
  assert.equal(state.objective, b.objective); assert.equal(state.status, 'draft');
  await assert.rejects(f.cli(['adopt-goal', 'other', '--objective', 'invented']), /copies|cannot|override|replacement/);
  assert.equal(f.calls(), 0);
});

test('CLI-to-store-to-native-service execution completes with real kernel validation', async (t) => {
  const f = await scenario(t); await f.cli(['start', 'demo']);
  const result = await f.cli(['run', 'demo', '--adapter', 'pi-goal', '--allowed-path', 'source.txt', '--max-ticks', '6']);
  assert.equal(result.status, 'completed'); assert.equal(f.calls(), 1);
  const state = (await f.status()).mission;
  assert.equal(state.status, 'completed'); assert.equal(state.workItems[0].attempts, 1);
  assert.equal(state.acceptance.verifierId, 'devrules-goal-gate-v2');
  assert.equal(state.workItems[0].acceptance.evidence[0].ref, 'goal-proof:native-goal:receipt-criterion-1');
});

test('dry run adoption and run remain inert without a live adapter', async (t) => {
  const f = await scenario(t); const before = await fs.readFile(f.stateFile);
  assert.equal((await f.cli(['adopt-goal', 'dry', '--dry-run'])).status, 'dry-run');
  assert.equal((await f.cli(['run', 'demo', '--adapter', 'pi-goal', '--dry-run'])).status, 'dry-run');
  assert((await fs.readFile(f.stateFile)).equals(before)); assert.equal(f.calls(), 0);
  await assert.rejects(runWatcherCli(['adopt-goal', 'x', '--apply'], { stdout: () => {} }), /host/);
});

test('native provider registration rejects unsafe scopes before planning or claiming', async (t) => {
  const f = await scenario(t); await f.cli(['start', 'demo']); const before = await fs.readFile(f.stateFile);
  for (const scope of ['.', '../secrets', '.git/config', '/etc', 'C:\\private']) {
    await assert.rejects(f.cli(['run', 'demo', '--adapter', 'pi-goal', '--allowed-path', scope]), /scope|path/);
    assert((await fs.readFile(f.stateFile)).equals(before));
  }
  await assert.rejects(f.cli(['run', 'demo', '--adapter', 'unknown', '--allowed-path', 'source.txt']), /no registered/);
  await fs.symlink(f.temp, path.join(f.root, 'link'));
  await assert.rejects(f.cli(['run', 'demo', '--adapter', 'pi-goal', '--allowed-path', 'link']), /symlink/);
  assert.equal(f.calls(), 0);
});

test('state inside the repository cannot be used as the supervised store', async (t) => {
  const f = await scenario(t); await f.cli(['start', 'demo']);
  const unsafe = path.join(f.root, 'private.json');
  const original = await fs.readFile(f.stateFile);
  await fs.copyFile(f.stateFile, unsafe);
  await assert.rejects(f.cli(['run', 'demo', '--adapter', 'pi-goal', '--state', unsafe, '--allowed-path', 'source.txt']), /outside/);
  assert((await fs.readFile(unsafe)).equals(original));
});

test('changed native contract fails before any work item is scheduled', async (t) => {
  const f = await scenario(t); await f.cli(['start', 'demo']); const before = await fs.readFile(f.stateFile);
  f.state.goal.objective = 'new direction';
  await assert.rejects(f.cli(['run', 'demo', '--adapter', 'pi-goal', '--allowed-path', 'source.txt']), /does not match|differs/);
  assert((await fs.readFile(f.stateFile)).equals(before)); assert.equal(f.calls(), 0);
});

test('Watcher pause between claim and native effect prevents source writes', async (t) => {
  const f = await scenario(t); await f.cli(['start', 'demo']);
  await f.cli(['enqueue', 'demo', 'w', 'Linked result']);
  const dispatch = (await f.cli(['tick', 'demo'])).result.dispatch;
  await f.cli(['pause', 'demo']);
  const adapter = createWatcherPiGoalAdapter({ goalService: f.service, ctx: f.ctx, stateFile: f.stateFile, allowedPaths: ['source.txt'] });
  await assert.rejects(adapter.execute(dispatch), /claim/); assert.equal(f.calls(), 0);
  assert.equal(await fs.readFile(f.filename, 'utf8'), 'pending');
});

test('lost acknowledgement reconciles exact native success and never reruns its effect', async (t) => {
  const f = await scenario(t); await f.cli(['start', 'demo']); await f.cli(['enqueue', 'demo', 'w', 'Linked result']);
  const dispatch = (await f.cli(['tick', 'demo'])).result.dispatch;
  const adapter = createWatcherPiGoalAdapter({ goalService: f.service, ctx: f.ctx, stateFile: f.stateFile, allowedPaths: ['source.txt'] });
  await adapter.execute(dispatch); // no Watcher acknowledgement is recorded
  await runWatcherStoreCommand('fail', { stateFile: f.stateFile, mission: 'demo', item: 'w', lease: dispatch.lease.token,
    reason: 'transport lost after native success', apply: true });
  const restartHost = createWatcherPiHostContext(f.freshService(), f.ctx, { stateFile: f.stateFile });
  const result = await runWatcherCli(['run', 'demo', '--adapter', 'pi-goal', '--allowed-path', 'source.txt', '--apply'], {
    ...restartHost, storeOptions: { stateFile: f.stateFile }, stdout: () => {},
  });
  assert.equal(result.status, 'completed'); assert.equal(f.calls(), 1);
  assert.equal((await f.status()).mission.workItems[0].attempts, 1);
});

test('native failure stays uncertain instead of manufacturing a no-effect receipt', async (t) => {
  const f = await scenario(t); await f.cli(['start', 'demo']);
  f.setRound(async () => { throw new Error('worker outcome unavailable'); });
  const result = await f.cli(['run', 'demo', '--adapter', 'pi-goal', '--allowed-path', 'source.txt']);
  assert.equal(result.status, 'reconciliation-required');
  await f.cli(['reconcile', 'demo', 'linked-goal']);
  assert.equal((await f.status()).mission.workItems[0].status, 'uncertain'); assert.equal(f.state.goal.status, 'active', 'an uncertain Watcher attempt does not pause independent Goal work');
});
