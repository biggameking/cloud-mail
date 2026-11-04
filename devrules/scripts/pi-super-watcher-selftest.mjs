#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'devrules-pi-super-watcher-'));

try {
  const projectionRoot = path.join(temporary, 'projection');
  const projection = buildHostProjection(await compileModuleCatalog(root), {
    host: 'pi', channel: 'pi-extension',
  });
  assert.equal(projection.status, 'pass', projection.issues.join('; '));
  for (const file of projection.files) {
    const target = path.join(projectionRoot, file.target);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content);
  }
  const module = await import(`${pathToFileURL(path.join(projectionRoot, 'pi-super-watcher-extension.ts')).href}?v=${Date.now()}`);
  const commands = new Map();
  const notifications = [];
  const pi = { registerCommand(name, command) { commands.set(name, command); } };
  const ctx = { ui: { notify(message, level) { notifications.push({ message, level }); } } };
  const stateFile = path.join(temporary, 'private', 'missions.json');
  module.default(pi, { storeOptions: { stateFile, now: '2026-09-05T06:00:00.000Z' } });
  assert(commands.has('watcher'));

  await commands.get('watcher').handler('init pi-smoke Supervise a bounded mission --criterion "Verified result"', ctx);
  await commands.get('watcher').handler('start pi-smoke', ctx);
  await commands.get('watcher').handler('enqueue pi-smoke verify Run acceptance', ctx);
  await commands.get('watcher').handler('tick pi-smoke', ctx);
  assert(notifications.some(({ message }) => /Dispatch verify/u.test(message)));
  assert(notifications.some(({ message }) => /grants no new authority/u.test(message)));
  assert.equal((await fs.stat(stateFile)).mode & 0o777, 0o600);
  await commands.get('watcher').handler('pause pi-smoke', ctx);
  await commands.get('watcher').handler('status pi-smoke', ctx);
  assert(notifications.some(({ message }) => /state=paused/u.test(message)));
  assert.equal(notifications.some(({ level }) => level === 'error'), false);
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}

process.stdout.write('pi super watcher selftest: PASS\n');
