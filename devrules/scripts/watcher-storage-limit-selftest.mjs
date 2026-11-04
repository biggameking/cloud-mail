#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { fixture } from './watcher-test-support.mjs';
import { readState, sealRegistry, writeState } from './devrules-lib/watcher-journal.mjs';

test('oversized state is rejected before it can replace the last readable snapshot', async (t) => {
  const f = await fixture(); t.after(f.dispose);
  const before = await fs.readFile(f.stateFile);
  const registry = await readState(f.stateFile);
  // The current format permits extension metadata. This creates a schema-valid
  // candidate, not a malformed-input rejection masquerading as a size gate.
  registry.testExtension = 'x'.repeat(64 * 1024 * 1024);
  sealRegistry(registry, f.now());
  await assert.rejects(writeState(f.stateFile, registry), /64 MiB/);
  assert((await fs.readFile(f.stateFile)).equals(before));
  assert.equal((await readState(f.stateFile)).missions.length, 1);
});
