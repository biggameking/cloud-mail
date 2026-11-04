#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { BLOCK_START, BLOCK_END, managedBlock, upsertManagedBlock, hasValidManagedBlock } from './devrules-lib/global-managed-entry.mjs';
import { CODEX_EVENTS, CURSOR_EVENTS, normalizedCodexHooks, normalizedCursorHooks, hasExactCodexEvent, hasExactCursorHook, hookConfigIssue } from './devrules-lib/global-hook-config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hookPath = '/fixture/hooks/devrules-global-code-health-hook.mjs';
const cursorHome = path.resolve('/fixture/cursor');
for (const surface of ['codex', 'cursor']) {
  const event = surface === 'codex' ? 'SessionStart' : 'sessionStart';
  const normalize = surface === 'codex' ? value => normalizedCodexHooks(value, hookPath) : value => normalizedCursorHooks(value, cursorHome);
  for (const config of [null, [], 'text', { hooks: [] }, { hooks: null },
    { hooks: { [event]: {} } }, { hooks: { [event]: [null] } },
    ...(surface === 'codex' ? [{ hooks: { [event]: [{ hooks: {} }] } }, { hooks: { [event]: [{ hooks: [null] }] } }] : [])]) {
    const before = structuredClone(config);
    assert(hookConfigIssue(config, surface));
    assert.throws(() => normalize(config), /must be/);
    assert.deepEqual(config, before, 'invalid input must remain untouched');
  }
  const filename = surface === 'codex' ? 'devrules-global-code-health-hook.mjs' : 'devrules-cursor-hook.mjs';
  const foreign = [`echo ${filename}`, `node hooks/${filename}.backup`,
    `node helper.mjs ${filename}`, `node hooks/${filename} && echo user`,
    `node "$(echo hooks)/${filename}"`, `cat hooks/${filename}`];
  const entries = surface === 'codex'
    ? [{ matcher: 'user', note: 'keep', hooks: foreign.map(command => ({ type: 'command', command })) }]
    : foreign.map(command => ({ command, note: 'keep' }));
  const input = { note: 'owner metadata', hooks: { [event]: entries, unknownEvent: { opaque: 'keep' } } };
  const before = structuredClone(input);
  const config = normalize(input);
  assert.deepEqual(input, before);
  assert.equal(config.note, input.note);
  assert.deepEqual(config.hooks.unknownEvent, input.hooks.unknownEvent);
  for (const command of foreign) assert(JSON.stringify(config).includes(JSON.stringify(command)));
  assert.deepEqual(normalize(config), config, 'repeated normalization must be idempotent');
  if (surface === 'codex') {
    assert.deepEqual(config.hooks[event][0], entries[0]);
    for (const [name, meta] of Object.entries(CODEX_EVENTS)) assert(hasExactCodexEvent(config, name, hookPath, meta));
  } else {
    assert.deepEqual(config.hooks[event].slice(0, foreign.length), entries);
    for (const [name, meta] of Object.entries(CURSOR_EVENTS)) assert(hasExactCursorHook(config, name, meta, cursorHome));
  }
}
const legacy = normalizedCodexHooks({ hooks: { SessionStart: [{ hooks: [
  { type: 'command', command: 'node "legacy/devrules-native-hook.mjs"' },
  { type: 'command', command: 'node "/old/devrules-global-code-health-hook.mjs"' },
] }] } }, hookPath);
assert.equal(legacy.hooks.SessionStart.length, 1);
assert.equal(legacy.hooks.SessionStart[0].hooks[0].command, `node "${hookPath}"`);
const emptyGroup = { hooks: [], note: 'owner metadata without managed commands' };
assert.deepEqual(normalizedCodexHooks({ hooks: { SessionStart: [emptyGroup] } }, hookPath).hooks.SessionStart[0], emptyGroup);

const block = managedBlock();
for (const invalid of [BLOCK_START, BLOCK_END, `${BLOCK_END}\nowner\n${BLOCK_START}`,
  `${block}\nowner\n${block}`, `${BLOCK_START}\n${block}\n${BLOCK_END}`]) {
  assert.throws(() => upsertManagedBlock(invalid, block), /incomplete|ambiguous/);
  assert.equal(hasValidManagedBlock(invalid), false);
}
const envelope = `prefix\n${BLOCK_START}\nstale\n${BLOCK_END}\nsuffix\n`;
assert.equal(upsertManagedBlock(envelope, block), `prefix\n${block}\nsuffix\n`);
assert.equal(upsertManagedBlock(upsertManagedBlock(envelope, block), block), `prefix\n${block}\nsuffix\n`);
assert.equal(hasValidManagedBlock(block), true);
assert.equal(hasValidManagedBlock('owner'), false);

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-global-config-boundary-'));
const env = { ...process.env, DEVRULES_TEMPLATE_ROOT: root };
delete env.DEVRULES_RUNTIME_CONFIG;
function invoke(home, surface) {
  return spawnSync(process.execPath, [path.join(root, 'scripts/global-devrules-core.mjs'),
    'install', '--surface', surface, `--${surface}-home`, home, '--apply', '--json'],
  { env, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true });
}
async function snapshot(home) {
  const entries = await fs.readdir(home);
  return Object.fromEntries(await Promise.all(entries.map(async name => [name,
    (await fs.readFile(path.join(home, name))).toString('base64')])));
}
try {
  for (const surface of ['codex', 'cursor']) {
    const home = path.join(temp, surface);
    await fs.mkdir(home);
    await fs.writeFile(path.join(home, 'AGENTS.md'), 'Owner guidance\n');
    for (const config of [[], { hooks: [] }, { hooks: { [surface === 'codex' ? 'SessionStart' : 'sessionStart']: {} } }]) {
      await fs.writeFile(path.join(home, 'hooks.json'), `${JSON.stringify(config)}\n`);
      const before = await snapshot(home);
      const result = invoke(home, surface);
      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, /must be/);
      assert.deepEqual(await snapshot(home), before, 'invalid configuration must stop before any write');
    }
  }
  const home = path.join(temp, 'codex');
  await fs.writeFile(path.join(home, 'hooks.json'), '{}\n');
  await fs.writeFile(path.join(home, 'AGENTS.md'), `${BLOCK_END}\nOwner guidance\n${BLOCK_START}`);
  const before = await snapshot(home);
  assert.equal(invoke(home, 'codex').status, 2);
  assert.deepEqual(await snapshot(home), before);
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    for (const filename of ['AGENTS.md', 'hooks.json']) {
      await fs.writeFile(path.join(home, 'AGENTS.md'), 'Owner guidance\n');
      const target = path.join(home, filename);
      const original = await snapshot(home);
      await fs.chmod(target, 0o200);
      try {
        await assert.rejects(fs.readFile(target), error => error.code === 'EACCES');
        const result = invoke(home, 'codex');
        assert.equal(result.status, 2, result.stderr);
        assert.match(result.stderr, /EACCES/);
      } finally {
        await fs.chmod(target, 0o600);
      }
      assert.deepEqual(await snapshot(home), original, 'read failure must preserve bytes and create no assets');
    }
  }
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
console.log('global configuration boundary selftest: PASS');
