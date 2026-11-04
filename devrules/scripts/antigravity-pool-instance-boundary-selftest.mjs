#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-instance-boundary-'));
const failures = [];
function test(name, callback) {
  try { callback(); }
  catch (error) { failures.push({ name, message: error.message }); }
}
function invoke(script, args) {
  const result = spawnSync(process.execPath, [path.isAbsolute(script) ? script : path.join(scripts, script), ...args], {
    env: { ...process.env, HOME: root, USERPROFILE: root },
    encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  assert.equal(result.error, undefined);
  return { ...result, json: JSON.parse(result.stdout) };
}
function fixture(name) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  const f = {
    dir, route: path.join(dir, 'route.json'), pool: path.join(dir, 'pool/config.json'),
    state: path.join(dir, 'pool/state.json'), selection: path.join(dir, 'selection.json'),
    instance: path.join(dir, 'instance/config.json'), runtime: path.join(dir, 'runtime'),
    launcher: path.join(dir, process.platform === 'win32' ? 'bin/launcher.cmd' : 'bin/launcher'),
    binary: path.join(dir, 'fake-agy'), home: path.join(dir, 'home'), wrapper: path.join(dir, 'wrapper'),
  };
  fs.writeFileSync(f.route, JSON.stringify({
    schemaVersion: 1, kind: 'external-gemini-route', accountLabel: 'fixture',
    state: 'awaiting_provisioning', provisioningRequired: true,
    binaryPath: f.binary, dedicatedHome: f.home, wrapperPath: f.wrapper,
    target: { provider: 'antigravity', model: 'gemini-3.7-flash-high', effort: 'high', authPolicy: 'existing_device_login_only' },
    frontendSubagent: { enabled: false, laneId: 'frontend-gemini', requiresBakeoffAcceptance: true },
  }));
  return f;
}
function pool(f, extra = [], script = 'antigravity-gemini-pool.mjs') {
  return invoke(script, ['init', '--config', f.pool, '--state', f.state,
    '--selection', f.selection, '--launcher', f.launcher, '--installed-dir', f.runtime,
    '--route', `fixture=${f.route}`, ...extra]);
}
function instance(f, extra = []) {
  return invoke('antigravity-model-instance.mjs', ['init', '--config', f.instance,
    '--gemini-pool', f.pool, '--selection', f.selection, ...extra]);
}
function snapshot(directory) {
  const rows = [];
  function walk(file) {
    const stat = fs.lstatSync(file);
    rows.push([path.relative(directory, file), stat.mode,
      stat.isSymbolicLink() ? fs.readlinkSync(file)
        : stat.isFile() ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'directory']);
    if (stat.isDirectory()) for (const name of fs.readdirSync(file).sort()) walk(path.join(file, name));
  }
  walk(directory);
  return rows;
}
function rejectWithoutWrites(f, callback) {
  const before = snapshot(f.dir);
  const result = callback();
  assert.equal(result.status, 78, JSON.stringify(result.json));
  assert.equal(result.json.ok, false);
  assert.deepEqual(snapshot(f.dir), before, 'rejection preserves every fixture file, link and directory mode');
}
function prepareInstance(f) {
  const result = pool(f);
  assert.equal(result.status, 0, JSON.stringify(result.json));
}

try {
  for (const owner of ['pool', 'instance']) test(`${owner} linked config parent`, () => {
    const f = fixture(`${owner}-parent`);
    if (owner === 'instance') prepareInstance(f);
    const outside = path.join(f.dir, 'outside');
    fs.mkdirSync(outside, { mode: 0o755 });
    const destination = owner === 'pool' ? f.pool : f.instance;
    fs.symlinkSync(outside, path.dirname(destination), process.platform === 'win32' ? 'junction' : 'dir');
    rejectWithoutWrites(f, () => owner === 'pool' ? pool(f) : instance(f, ['--apply']));
  });
  if (process.platform !== 'win32') for (const target of ['runtime', 'launcher', 'selection']) {
    test(`pool dangling ${target} destination`, () => {
      const f = fixture(`pool-dangling-${target}`);
      const destination = target === 'runtime' ? path.join(f.runtime, 'antigravity-gemini-route.mjs') : f[target];
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.symlinkSync(path.join(f.dir, 'absent-outside'), destination);
      rejectWithoutWrites(f, () => pool(f));
    });
  }
  for (const target of ['launcher', 'selection']) test(`pool invalid late ${target} creates no runtime`, () => {
    const f = fixture(`pool-directory-${target}`);
    fs.mkdirSync(f[target], { recursive: true });
    rejectWithoutWrites(f, () => pool(f));
  });
  for (const owner of ['pool', 'instance']) test(`${owner} false force`, () => {
    const f = fixture(`${owner}-false-force`);
    if (owner === 'instance') prepareInstance(f);
    const destination = owner === 'pool' ? f.pool : f.instance;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, 'human-owned\n');
    rejectWithoutWrites(f, () => owner === 'pool' ? pool(f, ['--force=false']) : instance(f, ['--apply', '--force=false']));
  });
  test('instance false apply preserves dry-run', () => {
    const f = fixture('instance-false-apply');
    prepareInstance(f);
    const before = snapshot(f.dir);
    const result = instance(f, ['--apply=false']);
    assert.equal(result.status, 0);
    assert.equal(result.json.planned, true);
    assert.equal(result.json.apply, false);
    assert.deepEqual(snapshot(f.dir), before);
  });
  for (const value of ['yes', '1', '']) for (const flag of ['force', 'apply', 'lock']) {
    test(`instance invalid ${flag}=${value}`, () => {
      const f = fixture(`invalid-${flag}-${value || 'empty'}`);
      prepareInstance(f);
      rejectWithoutWrites(f, () => instance(f, [`--${flag}=${value}`]));
    });
  }
  for (const pair of ['state', 'selection', 'launcher', 'runtime', 'source', 'ancestor']) {
    test(`pool config collision ${pair}`, () => {
      const f = fixture(`pool-collision-${pair}`);
      if (pair === 'runtime') f.pool = path.join(f.runtime, 'antigravity-gemini-pool.mjs');
      else if (pair === 'source') f.pool = f.route;
      else if (pair === 'ancestor') f.pool = path.dirname(f.state);
      else f[pair] = f.pool;
      rejectWithoutWrites(f, () => pool(f, ['--force']));
    });
  }
  for (const collision of ['selection', 'source', 'pool', 'ancestor']) test(`instance config collision ${collision}`, () => {
    const f = fixture(`instance-collision-${collision}`);
    prepareInstance(f);
    if (collision === 'selection') f.instance = f.selection;
    if (collision === 'source') f.instance = f.route;
    if (collision === 'pool') f.instance = f.pool;
    if (collision === 'ancestor') f.instance = path.dirname(f.selection);
    rejectWithoutWrites(f, () => instance(f, ['--apply', '--force']));
  });
  test('selection false lock and source collision preserve files', () => {
    const f = fixture('selection-lock');
    prepareInstance(f);
    assert.equal(instance(f, ['--apply']).status, 0);
    const args = ['set-selection', '--config', f.instance, '--model', 'claude-opus-4-6', '--effort', 'high'];
    rejectWithoutWrites(f, () => invoke('antigravity-model-instance.mjs', [...args, '--selection', f.selection, '--lock=false']));
    rejectWithoutWrites(f, () => invoke('antigravity-model-instance.mjs', [...args, '--selection', f.route, '--lock']));
  });
  for (const field of ['binaryPath', 'dedicatedHome', 'wrapperPath']) test(`source ${field} drift disables launchability`, () => {
    const f = fixture(`drift-${field}`);
    prepareInstance(f);
    const source = JSON.parse(fs.readFileSync(f.route));
    source.state = 'ready'; source.provisioningRequired = false;
    // Inert files: this test only observes status and never runs these paths.
    fs.mkdirSync(f.home);
    fs.writeFileSync(f.binary, 'inert fixture', { mode: 0o700 });
    fs.writeFileSync(f.wrapper, 'inert fixture', { mode: 0o700 });
    fs.writeFileSync(f.route, JSON.stringify(source));
    assert.equal(instance(f, ['--apply']).status, 0);
    source[field] = path.join(f.dir, `new-missing-${field}`);
    fs.writeFileSync(f.route, JSON.stringify(source));
    const result = invoke('antigravity-model-instance.mjs', ['status', '--config', f.instance, '--selection', f.selection]);
    assert.equal(result.status, 0);
    assert.equal(result.json.launchableRouteCount, 0);
    assert.match(result.json.routes[0].reason, /source-route-path-drift/);
  });
  test('missing runtime source leaves all destinations untouched', () => {
    const f = fixture('missing-runtime-source');
    rejectWithoutWrites(f, () => pool(f, ['--route-script', path.join(f.dir, 'missing-route.mjs')]));
  });
  test('pool invalid force fails before writes', () => {
    const f = fixture('pool-invalid-force');
    rejectWithoutWrites(f, () => pool(f, ['--force=yes']));
  });
  test('instance invalid late selection preserves config absence', () => {
    const f = fixture('instance-late-selection');
    prepareInstance(f);
    f.selection = path.join(f.dir, 'invalid-selection');
    fs.mkdirSync(f.selection);
    rejectWithoutWrites(f, () => instance(f, ['--apply']));
  });
  if (process.platform === 'darwin' && root.startsWith('/var/')) {
    test('system alias cannot disguise duplicate output paths', () => {
      const f = fixture('system-alias-collision');
      f.state = `/private${f.pool}`;
      rejectWithoutWrites(f, () => pool(f));
    });
  }
  test('valid pool/instance initialization and installed runtime stay usable', () => {
    const f = fixture('valid');
    assert.equal(pool(f).status, 0);
    const planned = instance(f);
    assert.equal(planned.status, 0); assert.equal(planned.json.apply, false);
    assert.equal(instance(f, ['--apply=true']).status, 0);
    assert.equal(instance(f, ['--apply', '--force=true']).status, 0);
    const installedPool = path.join(f.runtime, 'antigravity-gemini-pool.mjs');
    const status = invoke(installedPool, ['status', '--config', f.pool]);
    assert.equal(status.status, 0, status.stderr);
    assert.equal(status.json.routes[0].accountLabel, 'fixture');
    const reinstalled = pool(f, ['--force=true'], installedPool);
    assert.equal(reinstalled.status, 0, JSON.stringify(reinstalled.json));
    assert.equal(invoke(installedPool, ['status', '--config', f.pool]).status, 0);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
if (failures.length) {
  process.stderr.write(`${JSON.stringify({ failures }, null, 2)}\n`);
  process.exitCode = 1;
} else process.stdout.write('Antigravity pool/instance boundary selftest: PASS\n');
