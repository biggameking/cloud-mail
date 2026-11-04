#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COPY_DIRS,
  COPY_ROOT_FILES,
  TEMPLATE_SYNC_DIRS,
  TEMPLATE_SYNC_ROOT_FILES,
} from './devrules-lib/repo-init-assets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = JSON.parse(await fs.readFile(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
const targets = new Set();

for (const hook of registry.hooks || []) {
  for (const entry of [...(hook.read || []), ...(hook.workflows || [])]) {
    const target = typeof entry === 'string' ? entry : entry?.target;
    if (/^devrules\/references\/[^<>]+$/.test(target || '')) {
      targets.add(target.slice('devrules/'.length));
    }
  }
}

assert.ok(targets.size > 0, 'compiled routing must expose at least one shared reference resource');
for (const target of targets) {
  const topLevel = target.split('/')[0];
  const copied = COPY_DIRS.includes(topLevel) || COPY_ROOT_FILES.includes(target);
  const synced = TEMPLATE_SYNC_DIRS.includes(topLevel) || TEMPLATE_SYNC_ROOT_FILES.includes(target);
  assert.ok(copied, `${target} must be copied during project initialization`);
  assert.ok(synced, `${target} must remain managed by template sync`);
  const stat = await fs.lstat(path.join(root, target));
  assert.ok(stat.isFile() && !stat.isSymbolicLink(), `${target} must resolve to a regular source file`);
}

console.log(`routed reference projection self-test passed (${targets.size} resources)`);
