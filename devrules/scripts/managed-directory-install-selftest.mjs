#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { replaceManagedDirectory } from './devrules-lib/managed-directory-install.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-managed-directory-'));
try {
  const target = path.join(root, 'managed');
  await fs.mkdir(target);
  await fs.writeFile(path.join(target, 'old.txt'), 'old\n');
  await assert.rejects(replaceManagedDirectory({
    kind: 'replace-directory', path: target, files: [{ relativePath: '../escape.txt', content: 'escape' }],
  }), /path is unsafe/);
  await assert.rejects(replaceManagedDirectory({
    kind: 'replace-directory', path: target, files: [{ relativePath: '..\\escape.txt', content: 'escape' }],
  }), /path is unsafe/);
  await assert.rejects(replaceManagedDirectory({
    kind: 'replace-directory', path: target, files: [
      { relativePath: 'duplicate.txt', content: 'one' },
      { relativePath: 'duplicate.txt', content: 'two' },
    ],
  }), /path is duplicated/);
  assert.equal(await fs.readFile(path.join(target, 'old.txt'), 'utf8'), 'old\n', 'failed staging must preserve the current directory');
  await assert.rejects(fs.stat(path.join(root, 'escape.txt')), /ENOENT/);

  await replaceManagedDirectory({
    kind: 'replace-directory', path: target,
    files: [{ relativePath: 'index.ts', content: 'export {};\n' }, { relativePath: 'goal/kernel.mjs', content: 'export const ready = true;\n' }],
  });
  await assert.rejects(fs.stat(path.join(target, 'old.txt')), /ENOENT/);
  assert.equal(await fs.readFile(path.join(target, 'goal', 'kernel.mjs'), 'utf8'), 'export const ready = true;\n');
  const debris = (await fs.readdir(root)).filter((name) => name.includes('devrules-staging') || name.includes('devrules-backup'));
  assert.deepEqual(debris, []);
  process.stdout.write('Managed directory install selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
