#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { readWatcherRegistry } from './devrules-lib/watcher-store.mjs';
import { digest } from './devrules-lib/watcher-contract.mjs';
import { fixture } from './watcher-test-support.mjs';

test('reader uses one opened version across a real atomic replacement', {
  skip: process.platform === 'win32'
    ? 'POSIX rename-over-open semantics: Windows rejects replacing a file while a reader still holds it open'
    : false,
}, async (t) => {
  const f = await fixture(); t.after(f.dispose);
  const old = await fs.readFile(f.stateFile);
  await f.call('start');
  const newer = await fs.readFile(f.stateFile);
  await fs.writeFile(f.stateFile, old);
  const candidate = path.join(f.root, 'next-state.json');
  await fs.writeFile(candidate, newer, { mode: 0o600 });
  const originalOpen = fs.open; const originalLstat = fs.lstat;
  let intercepted = false; let detachedLinks = -1;
  // Exercise the observed old-path failure too: pathname metadata can name
  // the just-unlinked version. The behavioral oracle is a valid read, not
  // merely whether the implementation uses fs.open.
  fs.lstat = async (...args) => {
    if (args[0] === f.stateFile && !intercepted) {
      const handle = await originalOpen(f.stateFile, 'r');
      try {
        intercepted = true;
        await fs.rename(candidate, f.stateFile);
        const metadata = await handle.stat();
        detachedLinks = metadata.nlink;
        return metadata;
      } finally { await handle.close(); }
    }
    return originalLstat(...args);
  };
  fs.open = async (...args) => {
    const handle = await originalOpen(...args);
    if (args[0] === f.stateFile && !intercepted) {
      intercepted = true;
      await fs.rename(candidate, f.stateFile);
      detachedLinks = (await handle.stat()).nlink;
    }
    return handle;
  };
  try {
    const snapshot = await readWatcherRegistry(f.stateFile);
    assert.equal(intercepted, true, 'fixture must inject the atomic replacement');
    assert.equal(detachedLinks, 0, 'fixture must actually unlink the opened version');
    assert.equal(snapshot.missions[0].status, 'draft', 'return the internally consistent opened version');
  } finally { fs.open = originalOpen; fs.lstat = originalLstat; }
  assert.equal((await readWatcherRegistry(f.stateFile)).missions[0].status, 'active');
});

test('reader and writer retain symlink, hardlink and corruption boundaries', async (t) => {
  const f = await fixture(); t.after(f.dispose);
  const symbolic = path.join(f.root, 'symbolic.json');
  await fs.symlink(f.stateFile, symbolic);
  await assert.rejects(readWatcherRegistry(symbolic));
  const hard = path.join(f.root, 'hard.json');
  await fs.link(f.stateFile, hard);
  await assert.rejects(readWatcherRegistry(hard), /link|private/);
  await assert.rejects(f.call('start'), /link|private/);
  await fs.unlink(hard);
  const changed = JSON.parse(await fs.readFile(f.stateFile, 'utf8'));
  changed.missions[0].objective = 'changed without a valid checkpoint';
  const { integrity, ...body } = changed;
  changed.integrity = digest(body);
  await fs.writeFile(f.stateFile, JSON.stringify(changed));
  await assert.rejects(readWatcherRegistry(f.stateFile), /checkpoint|schema|chain/);
});

test('parallel atomic snapshots stay valid during repeated state writes', async (t) => {
  const f = await fixture(); t.after(f.dispose); await f.call('start');
  await Promise.all([
    (async () => {
      for (let i = 0; i < 25; i++) await f.call('observe', { summary: `fixture-${i}` });
    })(),
    ...Array.from({ length: 3 }, async () => {
      for (let i = 0; i < 35; i++) {
        const snapshot = await readWatcherRegistry(f.stateFile);
        assert.equal(snapshot.missions[0].status, 'active');
      }
    }),
  ]);
  assert.equal((await f.call('doctor')).status, 'pass');
});
