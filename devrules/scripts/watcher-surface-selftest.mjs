#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runWatcherCli } from './devrules-lib/watcher-command.mjs';
import { parseWatcherArgs, tokenizeWatcher } from './devrules-lib/watcher-arguments.mjs';
import { fixture } from './watcher-test-support.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('help works on CLI and slash without writes or a fake service command', async () => {
  for (const arg of ['help', '--help', '-h']) {
    let output = ''; assert.equal((await runWatcherCli([arg], { stdout: (s) => { output += s; } })).status, 'help');
    assert.match(output, /registered-host-id/);
  }
  assert.throws(() => parseWatcherArgs(['service', 'install']), /unknown watcher/);
});

test('parser preserves quoted positional syntax and rejects ambiguous/authority inputs', () => {
  const parsed = parseWatcherArgs(tokenizeWatcher('init demo "A bounded direction" --criterion "Working result"'), { slash: true });
  assert.equal(parsed.options.apply, true); assert.equal(parsed.options.objective, 'A bounded direction');
  assert.deepEqual(parsed.options.criteria, ['Working result']);
  assert.equal(parseWatcherArgs(['pause', 'demo', '--dry-run'], { slash: true }).options.apply, false);
  for (const args of [['init', '--now', '2020'], ['init', '--criterion'], ['start', '--apply', '--dry-run'], ['init', 'x', '--mission', 'y'], ['accept', '--trusted', 'true']]) assert.throws(() => parseWatcherArgs(args));
  assert.throws(() => tokenizeWatcher('init demo "broken'), /unterminated/);
});

test('JSON cannot replace apply, time, state, adapters or verifier services', async (t) => {
  const f = await fixture(); t.after(f.dispose);
  const file = path.join(f.root, 'input.json');
  for (const key of ['apply', 'now', 'state', 'stateFile', 'homeDir', 'services', 'verifyEvidence', 'adapter', '__proto__']) {
    await fs.writeFile(file, JSON.stringify({ [key]: true }));
    await assert.rejects(runWatcherCli(['observe', '--input', file], { stdout: () => {} }), /input cannot set/);
  }
});

test('CLI acceptance uses only a host-injected oracle and rejects missing adapters', async (t) => {
  const f = await fixture(); t.after(f.dispose); const dispatch = await f.start();
  const argv = ['accept', '--mission', 'test', '--item', 'work', '--lease', dispatch.lease.token, '--evidence', f.artifact, '--state', f.stateFile, '--apply'];
  await assert.rejects(runWatcherCli(argv, { storeOptions: { now: f.now() }, stdout: () => {} }), /trusted host verifier/);
  assert.equal((await runWatcherCli(argv, { storeOptions: { now: f.now() }, services: f.services, stdout: () => {} })).exitCode, 0);
  await assert.rejects(runWatcherCli(['run', 'test', '--apply', '--adapter', 'missing'], { stdout: () => {} }), /registered host adapter/);
  assert.equal((await runWatcherCli(['run', 'test', '--adapter', 'missing'], { stdout: () => {} })).status, 'dry-run');
});

test('actual Pi source registers only watcher and shares the CLI contract', async (t) => {
  const temporary = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'watcher-pi-surface-')); t.after(() => fs.rm(temporary, { recursive: true, force: true }));
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'modules/super-watcher/module.json'), 'utf8'));
  const files = ['safe-files.mjs', ...manifest.resources.find((entry) => entry.id === 'kernel').files];
  assert.equal(manifest.revision, 6);
  assert(manifest.projections.pi.limitations.includes('pi-goal-strict-static-analysis-only'));
  for (const name of files) await fs.copyFile(path.join(root, 'scripts/devrules-lib', name), path.join(temporary, name));
  await fs.copyFile(path.join(root, 'hooks/pi-super-watcher-extension.ts'), path.join(temporary, 'pi-super-watcher-extension.ts'));
  const stateFile = path.join(temporary, 'private', 'missions.json');
  const source = `import assert from 'node:assert/strict';
import register from ${JSON.stringify(pathToFileURL(path.join(temporary, 'pi-super-watcher-extension.ts')).href)};
const commands = new Map(); const messages = [];
register({registerCommand:(name,value)=>commands.set(name,value)}, {storeOptions:{stateFile:${JSON.stringify(stateFile)}}});
assert.deepEqual([...commands.keys()],['watcher']);
const ctx={ui:{notify:(message,level)=>messages.push({message,level})}};
for (const raw of ['help','init demo A direction --criterion "A verified result"','start demo','enqueue demo work Produce result','tick demo','pause demo','status demo']) await commands.get('watcher').handler(raw,ctx);
assert(messages.some(v=>v.message.includes('Dispatch work')));
assert(messages.some(v=>v.message.includes('state=paused')));
assert(!messages.some(v=>v.level==='error'),JSON.stringify(messages));
console.log('actual Pi watcher surface: PASS');`;
  const script = path.join(temporary, 'probe.mjs'); await fs.writeFile(script, source);
  const result = spawnSync(process.execPath, ['--experimental-strip-types', script], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /PASS/);
});


test('ambiguous mixed positional identities are rejected before mutation', () => {
  assert.throws(() => parseWatcherArgs(['accept', 'm', 'a', 'lease', '--item', 'b']), /duplicate item/);
  assert.throws(() => parseWatcherArgs(['accept', 'm', 'a', 'lease', '--lease', 'other']), /duplicate lease/);
  assert.throws(() => parseWatcherArgs(['wait', 'm', 'a', 'lease', 'date', '--until', 'other']), /duplicate until/);
});
