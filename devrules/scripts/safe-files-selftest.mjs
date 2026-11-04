#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFile } from './devrules-lib/safe-files.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-safe-files-'));
const target = path.join(root, 'state.json');
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const oldContent = Buffer.from('{"revision":1}\n');
const newContent = Buffer.from('{"revision":2}\n');
try {
  await atomicWriteFile(target, oldContent, { mode: 0o600 });
  assert.deepEqual(await fs.readFile(target), oldContent, 'a missing target is created');
  await atomicWriteFile(target, newContent);
  assert.deepEqual(await fs.readFile(target), newContent, 'an existing target is replaced');
  if (process.platform !== 'win32') assert.equal((await fs.stat(target)).mode & 0o777, 0o600);
  await atomicWriteFile(target, oldContent, { mode: 0o640 });
  if (process.platform !== 'win32') assert.equal((await fs.stat(target)).mode & 0o777, 0o640);

  for (const code of ['EPERM', 'EEXIST', 'EIO']) {
    const originalRename = fs.rename;
    const failure = Object.assign(new Error(`injected replacement failure: ${code}`), { code });
    let attempts = 0;
    fs.rename = async (source, destination) => {
      if (destination !== target) return originalRename(source, destination);
      attempts += 1;
      throw failure;
    };
    try {
      await assert.rejects(atomicWriteFile(target, newContent), (error) => error === failure);
      assert.equal(digest(await fs.readFile(target)), digest(oldContent), `${code} must preserve the original bytes`);
      assert.equal(attempts, 1, 'failed replacement must not delete the target and retry');
      if (process.platform !== 'win32') assert.equal((await fs.stat(target)).mode & 0o777, 0o640);
      assert.deepEqual(await fs.readdir(root), ['state.json'], 'owned temporary files are cleaned');
    } finally {
      fs.rename = originalRename;
    }
  }

  const originalWrite = fs.writeFile;
  const writeFailure = Object.assign(new Error('injected partial write'), { code: 'ENOSPC' });
  fs.writeFile = async (destination, content, options) => {
    if (path.dirname(destination) !== root || !destination.endsWith('.tmp')) return originalWrite(destination, content, options);
    await originalWrite(destination, 'partial', options);
    throw writeFailure;
  };
  try {
    await assert.rejects(atomicWriteFile(target, newContent), (error) => error === writeFailure);
    assert.deepEqual(await fs.readFile(target), oldContent);
    assert.deepEqual(await fs.readdir(root), ['state.json']);
  } finally {
    fs.writeFile = originalWrite;
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('safe files selftest: PASS');
