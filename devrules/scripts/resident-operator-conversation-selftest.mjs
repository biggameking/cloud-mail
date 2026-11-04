#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { conversationArtifacts, conversationPaths, ensureConversation } from './devrules-lib/resident/conversation.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-conversation-selftest-')));
const home = path.join(root, 'home');
await fs.mkdir(home, { recursive: true });
const paths = conversationPaths({ homeDir: home });

// -- a dry run plans the whole stack and writes nothing -------------------------
{
  const dry = await ensureConversation({ homeDir: home, platform: 'linux', apply: false });
  assert.equal(dry.status, 'dry-run');
  assert.equal(dry.requiresApply, true);
  const ids = dry.actions.map((action) => action.id).sort();
  assert.deepEqual(ids, ['piw', 'piw-server', 'supervisor-script', 'supervisor-unit', 'tmux-unit', 'wrapper']);
  assert.equal(await fs.stat(paths.wrapperPath).then(() => true, () => false), false, 'a dry run writes nothing');
}

// -- apply installs files, units and asks systemd to enable them ---------------
{
  const calls = [];
  const active = new Set();
  const runCapture = async (command, args) => {
    calls.push([command, ...args]);
    if (command !== 'systemctl') return { ok: true, stdout: '', stderr: '' };
    if (args.includes('daemon-reload')) return { ok: true, stdout: '', stderr: '' };
    if (args.includes('enable')) { args.filter((value) => value.endsWith('.service')).forEach((unit) => active.add(unit)); return { ok: true, stdout: '', stderr: '' }; }
    if (args.includes('is-active')) { const unit = args[args.length - 1]; return active.has(unit) ? { ok: true, stdout: '', stderr: '' } : { ok: false, stdout: '', stderr: 'inactive' }; }
    return { ok: true, stdout: '', stderr: '' };
  };
  const applied = await ensureConversation({ homeDir: home, platform: 'linux', apply: true, runCapture, userName: 'tester' });
  assert.equal(applied.status, 'pass', JSON.stringify(applied.checks));
  assert.equal(applied.ready, true);
  assert.ok(calls.some(([command, ...args]) => command === 'systemctl' && args.includes('enable') && args.includes('--now')), 'the units are enabled');
  assert.ok(calls.some(([command, ...args]) => command === 'loginctl' && args.includes('show-user')), 'linger is inspected');
  for (const artifact of conversationArtifacts(paths)) {
    const stat = await fs.stat(artifact.path).catch(() => null);
    assert.ok(stat, `${artifact.id} is installed`);
  }
  const wrapper = await fs.readFile(paths.wrapperPath, 'utf8');
  assert.match(wrapper, /tmux new-session/);
  const supervisorUnit = await fs.readFile(paths.supervisorUnitPath, 'utf8');
  assert.match(supervisorUnit, /Restart=always/);
  const tmuxUnit = await fs.readFile(paths.tmuxUnitPath, 'utf8');
  assert.match(tmuxUnit, /ExecStart=.*piw-server/);

  // -- a second apply is a no-op (idempotent) ----------------------------------
  const again = await ensureConversation({ homeDir: home, platform: 'linux', apply: true, runCapture, userName: 'tester' });
  assert.equal(again.changed, false, JSON.stringify(again.actions));
  assert.equal(again.status, 'pass');
}

// -- a device-specific unit with different content is preserved -----------------
{
  const home2 = path.join(root, 'home2');
  await fs.mkdir(path.join(home2, '.config', 'systemd', 'user'), { recursive: true });
  const paths2 = conversationPaths({ homeDir: home2 });
  await fs.writeFile(paths2.tmuxUnitPath, '# device-specific proxy environment\n');
  const runCapture = async () => ({ ok: true, stdout: 'Linger=yes\n', stderr: '' });
  const result = await ensureConversation({ homeDir: home2, platform: 'linux', apply: true, runCapture, userName: 'tester' });
  assert.ok(result.conflicting.some((item) => item.id === 'tmux-unit'), JSON.stringify(result.conflicting));
  assert.equal(await fs.readFile(paths2.tmuxUnitPath, 'utf8'), '# device-specific proxy environment\n', 'the custom unit is kept');
}

// -- non-Linux platforms are refused instead of half-installed ------------------
{
  const unsupported = await ensureConversation({ homeDir: home, platform: 'darwin', apply: true });
  assert.equal(unsupported.status, 'unsupported');
  assert.equal(unsupported.applied, false);
}

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-conversation-selftest: pass');
