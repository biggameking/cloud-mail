#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'antigravity-gemini-pool.mjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-state-boundary-'));
const failures = [];
const target = { provider: 'antigravity', model: 'gemini-3.7-flash-high', effort: 'high', authPolicy: 'existing_device_login_only' };
function test(name, callback) {
  try { callback(); }
  catch (error) { failures.push({ name, message: error.message }); }
}
function invoke(args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, HOME: root, USERPROFILE: root },
    encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  assert.equal(result.error, undefined);
  return { status: result.status, json: JSON.parse(result.stdout) };
}
function fixture(label = 'fixture', state = 'ready', response = { status: 'SUCCESS', response: 'fixture' }) {
  const dir = fs.mkdtempSync(path.join(root, 'case-'));
  const f = { dir, config: path.join(dir, 'config.json'), state: path.join(dir, 'state.json'),
    route: path.join(dir, 'route.json'), fake: path.join(dir, 'fake.mjs'), marker: path.join(dir, 'invoked.json') };
  fs.writeFileSync(f.route, JSON.stringify({
    schemaVersion: 1, kind: 'external-gemini-route', accountLabel: label, state,
    provisioningRequired: false, target,
    ...(state === 'preflight_blocked' ? { preflightBlockReason: 'upstream-quota-exhausted' } : {}),
  }));
  // The only executable used here writes an owned fixture marker and returns
  // synthetic JSON. No provider, model, credential or login is consulted.
  fs.writeFileSync(f.fake, `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(f.marker)},'called');\nconsole.log(${JSON.stringify(JSON.stringify(response))});\n`);
  const result = invoke(['init', '--config', f.config, '--state', f.state,
    '--selection', path.join(dir, 'selection.json'), '--route-script', f.fake,
    '--installed-dir', path.join(dir, 'runtime'),
    '--launcher', path.join(dir, process.platform === 'win32' ? 'launcher.cmd' : 'launcher'),
    '--route', `${label}=${f.route}`]);
  assert.equal(result.status, 0, JSON.stringify(result.json));
  return f;
}
function stateWith(routes, activeLabel = null) {
  return { schemaVersion: 1, kind: 'external-gemini-pool-state', activeLabel, routes };
}
function rejectState(value) {
  const f = fixture();
  const text = JSON.stringify(value);
  fs.writeFileSync(f.state, text);
  for (const command of ['status', 'run']) {
    const args = [command, '--config', f.config];
    if (command === 'run') args.push('--', 'fixture');
    const result = invoke(args);
    assert.equal(result.status, 78, JSON.stringify(result.json));
    assert.match(result.json.reason, /invalid-pool-state/);
    assert.equal(fs.readFileSync(f.state, 'utf8'), text);
    assert.equal(fs.existsSync(f.marker), false, 'invalid state cannot invoke even the fake route');
  }
}

try {
  for (const label of ['fixture', '__proto__', 'constructor', 'toString', 'token']) {
    test(`quota state persists for ${label}`, () => {
      const f = fixture(label, 'preflight_blocked');
      const state = JSON.parse(fs.readFileSync(f.state));
      assert.equal(Object.hasOwn(state.routes, label), true);
      assert.equal(state.routes[label].quotaFailureCount, 1);
      const result = invoke(['status', '--config', f.config]);
      assert.equal(result.status, 0);
      assert.equal(result.json.routes[0].selectionState, 'quota-cooldown');
      assert.equal(result.json.admissibleRouteCount, 0);
      assert.equal(fs.existsSync(f.marker), false);
    });
  }
  test('success records a prototype-key label after reloading existing state', () => {
    const f = fixture('__proto__');
    const result = invoke(['run', '--config', f.config, '--', 'fixture']);
    assert.equal(result.status, 0);
    assert.equal(fs.existsSync(f.marker), true);
    const state = JSON.parse(fs.readFileSync(f.state));
    assert.equal(state.activeLabel, '__proto__');
    assert.equal(Object.hasOwn(state.routes, '__proto__'), true);
    assert.equal(state.routes.__proto__.quotaFailureCount, 0);
  });
  for (const [name, value] of [['null', null], ['false', false], ['zero', 0], ['array', []]]) {
    test(`invalid top-level state ${name}`, () => rejectState(value));
  }
  for (const [name, routes] of [['null', null], ['array', []], ['string', 'invalid']]) {
    test(`invalid route collection ${name}`, () => rejectState(stateWith(routes)));
  }
  for (const [name, runtime] of [['null', null], ['array', []], ['string', 'invalid'], ['number', 1]]) {
    test(`invalid route record ${name}`, () => rejectState(stateWith({ fixture: runtime })));
  }
  const invalidFields = [
    ['quotaFailureCount', -1], ['quotaFailureCount', '2'], ['quotaFailureCount', 0.5],
    ['quotaFailureCount', Number.MAX_SAFE_INTEGER + 1], ['cooldownUntil', {}],
    ['cooldownUntil', 'invalid-date'], ['lastObservedAt', false], ['lastSuccessAt', 'invalid-date'],
    ['lastReason', {}],
  ];
  for (const [field, value] of invalidFields) {
    test(`invalid ${field} ${JSON.stringify(value)}`, () => rejectState(stateWith({ fixture: { [field]: value } })));
  }
  test('invalid active label', () => rejectState(stateWith({}, {})));
  test('valid partial legacy records and absent state remain supported', () => {
    const f = fixture();
    for (const runtime of [{}, { lastReason: null }, {
      quotaFailureCount: 2, cooldownUntil: null, lastObservedAt: '2026-09-20T00:00:00.000Z',
      lastSuccessAt: null, lastReason: 'fixture-history', extension: { note: 'preserve' },
    }]) {
      fs.writeFileSync(f.state, JSON.stringify(stateWith({ fixture: runtime })));
      const result = invoke(['status', '--config', f.config]);
      assert.equal(result.status, 0, JSON.stringify(result.json));
      assert.equal(result.json.availableRouteCount, 1);
    }
    fs.unlinkSync(f.state);
    assert.equal(invoke(['status', '--config', f.config]).status, 0);
    assert.equal(fs.existsSync(f.state), false);
    assert.equal(fs.existsSync(f.marker), false);
  });
  test('quota failure counter stays safe at its maximum', () => {
    const f = fixture('fixture', 'ready', { ok: false, reason: 'upstream-quota-exhausted', retryAfterSeconds: 120 });
    fs.writeFileSync(f.state, JSON.stringify(stateWith({ fixture: { quotaFailureCount: Number.MAX_SAFE_INTEGER } })));
    const result = invoke(['run', '--config', f.config, '--', 'fixture']);
    assert.equal(result.status, 78);
    assert.equal(result.json.reason, 'no-available-route');
    const state = JSON.parse(fs.readFileSync(f.state));
    assert.equal(state.routes.fixture.quotaFailureCount, Number.MAX_SAFE_INTEGER);
    const status = invoke(['status', '--config', f.config]);
    assert.equal(status.status, 0);
    assert.equal(status.json.routes[0].selectionState, 'quota-cooldown');
  });
  test('sensitive runtime fields still fail closed', () => {
    const f = fixture();
    fs.writeFileSync(f.state, JSON.stringify(stateWith({ fixture: { token: 'synthetic-placeholder' } })));
    const result = invoke(['run', '--config', f.config, '--', 'fixture']);
    assert.equal(result.status, 78);
    assert.match(result.json.reason, /secret-field/);
    assert.equal(fs.existsSync(f.marker), false);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
if (failures.length) {
  process.stderr.write(`${JSON.stringify({ failures }, null, 2)}\n`);
  process.exitCode = 1;
} else process.stdout.write('Antigravity pool state boundary selftest: PASS\n');
