#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ensureAntigravityInstances,
  parseAntigravityArgs,
  runAntigravityInstanceCli,
} from './devrules-lib/antigravity-instance-command.mjs';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-antigravity-authority-'));
const failures = [];
let checks = 0;
async function check(name, verify) {
  checks += 1;
  try { await verify(); }
  catch (error) { failures.push(name); process.stderr.write(`FAIL ${name}: ${error.message}\n`); }
}

try {
  for (const [flag, field] of [['apply', 'apply'], ['refresh-routes', 'refreshRoutes'], ['json', 'json']]) {
    for (const value of [false, true]) {
      for (const args of [[`--${flag}=${value}`], [`--${flag}`, String(value)]]) {
        await check(args.join(' '), () => assert.equal(parseAntigravityArgs(['ensure', ...args])[field], value));
      }
    }
    await check(`bare --${flag}`, () => assert.equal(parseAntigravityArgs(['ensure', `--${flag}`])[field], true));
  }
  for (const flag of ['apply', 'dry-run', 'refresh-routes', 'json', 'help', 'h']) {
    const option = flag === 'h' ? '-h' : `--${flag}`;
    for (const value of ['', 'invalid', '0', 'true=false']) {
      await check(`${option}=${value} rejected`, () => assert.throws(
        () => parseAntigravityArgs(['ensure', `${option}=${value}`]), /requires true or false/,
      ));
    }
  }
  for (const option of ['--help', '-h']) {
    await check(`${option}=false preserves action`, () => assert.equal(
      parseAntigravityArgs(['ensure', `${option}=false`]).action, 'ensure',
    ));
    await check(`${option} false preserves action`, () => assert.equal(
      parseAntigravityArgs(['ensure', option, 'false']).action, 'ensure',
    ));
    await check(`${option}=true selects help`, () => assert.equal(
      parseAntigravityArgs(['ensure', `${option}=true`]).action, 'help',
    ));
  }
  for (const [args, expected] of [
    [['--dry-run=false'], false],
    [['--dry-run', 'false'], false],
    [['--apply', '--dry-run'], false],
    [['--apply=true', '--dry-run=true'], false],
    [['--apply=true', '--dry-run=false'], true],
    [['--apply=true', '--dry-run', 'false'], true],
    [['--dry-run', '--apply=true'], true],
    [['--apply', '--apply=false'], false],
  ]) {
    await check(`ordering ${args.join(' ')}`, () => assert.equal(parseAntigravityArgs(['ensure', ...args]).apply, expected));
  }
  await check('invalid separate value rejected', () => assert.throws(
    () => parseAntigravityArgs(['ensure', '--apply', 'invalid']), /unknown antigravity option/,
  ));
  await check('value flags unchanged', () => assert.equal(
    parseAntigravityArgs(['ensure', '--config-root', 'false']).configRoot, 'false',
  ));

  const common = {
    configRoot: path.join(temp, 'config'),
    instanceConfig: path.join(temp, 'instances.json'),
    geminiPool: path.join(temp, 'pool.json'),
    instanceScript: path.join(temp, 'instance.txt'),
    poolScript: path.join(temp, 'pool.txt'),
    purposes: ['frontend'],
  };
  for (const file of [common.geminiPool, common.instanceScript, common.poolScript]) fs.writeFileSync(file, '{}\n');
  const calls = [];
  // This authority fixture selects its own device policy; it must not inherit
  // the executing Mac's packaged profile (which may correctly mark it unused).
  const dependencies = { agentCapabilities: { antigravityInstancePool: 'optional' }, spawnSync: (_binary, args) => {
    calls.push(args);
    return { status: 0, stdout: JSON.stringify({ ok: true, launchableRouteCount: 1, routes: [
      { routeState: 'ready', selectionState: 'ready' },
    ] }) };
  } };
  const writes = () => calls.filter((args) => args[1] !== 'status');
  const cliOptions = ['--purpose', 'frontend', ...Object.entries(common)
    .filter(([name]) => name !== 'purposes')
    .flatMap(([name, value]) => [`--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, value])];
  for (const flags of [['--apply=false'], ['--apply', 'false'], ['--dry-run=false'], ['--apply', '--dry-run=true']]) {
    await check(`CLI performs no writes: ${flags.join(' ')}`, async () => {
      calls.length = 0;
      const { result } = await runAntigravityInstanceCli(['ensure', ...cliOptions, ...flags], {}, dependencies);
      assert.equal(result.apply, false);
      assert.equal(result.status, 'planned');
      assert.deepEqual(writes(), []);
      assert.equal(fs.existsSync(common.instanceConfig), false);
    });
  }
  await check('invalid CLI boolean rejected before executor', async () => {
    calls.length = 0;
    await assert.rejects(runAntigravityInstanceCli(['ensure', ...cliOptions, '--apply=invalid'], {}, dependencies), /requires true or false/);
    assert.deepEqual(calls, []);
  });
  await check('unused device policy still blocks explicit CLI apply without writes', async () => {
    calls.length = 0;
    const { result } = await runAntigravityInstanceCli(
      ['ensure', ...cliOptions, '--apply=true'], {},
      { ...dependencies, agentCapabilities: { antigravityInstancePool: 'unused' } },
    );
    assert.equal(result.status, 'blocked');
    assert.ok(result.blockers.includes('antigravity-instance-pool-unused-on-device'));
    assert.deepEqual(writes(), []);
    assert.equal(fs.existsSync(common.instanceConfig), false);
  });
  for (const field of ['apply', 'refreshRoutes']) {
    for (const value of ['false', 'true', 0, 1, null, {}]) {
      await check(`API ${field} ${JSON.stringify(value)} rejected`, () => {
        calls.length = 0;
        assert.throws(() => ensureAntigravityInstances({ ...common, apply: false, [field]: value }, dependencies), /must be a boolean/);
        assert.deepEqual(calls, []);
      });
    }
  }
  await check('explicit apply true keeps initialization commands', () => {
    calls.length = 0;
    ensureAntigravityInstances({ ...common, apply: true }, dependencies);
    assert.deepEqual(writes().map((args) => args[1]), ['init', 'set-selection']);
    assert.equal(writes()[0].includes('--force'), false);
  });
  fs.writeFileSync(common.instanceConfig, '{}\n');
  await check('false refresh does not force metadata replacement', async () => {
    calls.length = 0;
    await runAntigravityInstanceCli(['ensure', ...cliOptions, '--apply=true', '--refresh-routes=false'], {}, dependencies);
    assert.deepEqual(writes().map((args) => args[1]), ['set-selection']);
  });
  await check('explicit refresh keeps force command', () => {
    calls.length = 0;
    ensureAntigravityInstances({ ...common, apply: true, refreshRoutes: true }, dependencies);
    assert.equal(writes()[0][1], 'init');
    assert.equal(writes()[0].includes('--force'), true);
  });
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
if (failures.length) throw new Error(`${failures.length}/${checks} authority checks failed`);
process.stdout.write(`antigravity-command-authority-selftest: PASS (${checks} checks)\n`);
