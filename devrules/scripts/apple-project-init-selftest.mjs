#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runAppleProjectInitCommand } from './devrules-lib/apple-project-init-command.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-apple-project-'));
try {
  const dryRun = await runAppleProjectInitCommand({ repo: root, apply: false });
  assert(dryRun.actions.every((item) => item.action === 'plan-write'));
  assert.equal(await fs.stat(path.join(root, 'docs')).then(() => true).catch(() => false), false);
  const applied = await runAppleProjectInitCommand({ repo: root, apply: true, 'with-design-materials': true });
  assert.equal(applied.status, 'applied');
  assert.match(await fs.readFile(path.join(root, 'docs/prd/README.md'), 'utf8'), /# PRD/);
  await fs.writeFile(path.join(root, 'docs/prd/README.md'), 'owned\n');
  await runAppleProjectInitCommand({ repo: root, apply: true });
  assert.equal(await fs.readFile(path.join(root, 'docs/prd/README.md'), 'utf8'), 'owned\n');
  console.log('apple project init selftest: ok');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
