import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { safeguardSafeSearch } from '../hooks/safeguard-safe-io.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'safeguard-search-boundary-')));
try {
  const budget = path.join(root, 'budget');
  await fs.mkdir(budget);
  for (let index = 0; index < 5; index += 1) await fs.writeFile(path.join(budget, `${index}.txt`), 'needle\n');
  const bounded = await safeguardSafeSearch('needle', { repo: budget, maxFiles: 1 });
  assert.equal(bounded.counters.visitedFiles, 1);
  assert.equal(bounded.counters.searchedFiles, 1);
  assert.equal(bounded.filesWithMatches, 1);
  assert.equal(bounded.status, 'bounded');
  const complete = await safeguardSafeSearch('needle', { repo: budget, maxFiles: 6 });
  assert.equal(complete.status, 'complete');
  assert.equal(complete.counters.searchedFiles, 5);
  const tooLarge = await safeguardSafeSearch('needle', { repo: budget, maxFileBytes: 1 });
  assert.equal(tooLarge.counters.searchedFiles, 0);
  assert.equal(tooLarge.counters.skippedBinaryOrLarge, 5);

  const cases = ['regular-file-before-open'];
  if (process.platform !== 'win32') cases.push('file-symlink', 'directory-symlink', 'ancestor-before-open');
  for (const kind of cases) {
    const fixture = path.join(root, kind);
    const repo = path.join(fixture, 'repo');
    const directory = path.join(repo, 'src');
    const target = path.join(directory, 'source.txt');
    const outside = path.join(fixture, 'protected-fixture');
    await fs.mkdir(directory, { recursive: true });
    await fs.mkdir(outside);
    await fs.writeFile(target, 'ordinary fixture');
    await fs.writeFile(path.join(outside, 'source.txt'), 'synthetic protected needle');
    const original = { open: fs.open, readFile: fs.readFile, readdir: fs.readdir };
    let swapped = false;
    let reads = 0;
    const handles = [];
    async function replaceDirectory() {
      await fs.rename(directory, path.join(fixture, 'old-directory'));
      await fs.symlink(outside, directory, 'dir');
      swapped = true;
    }
    async function replaceBeforeRead(file) {
      if (file !== target || swapped || kind === 'directory-symlink') return;
      if (kind === 'ancestor-before-open') await replaceDirectory();
      else {
        await fs.rename(target, path.join(fixture, 'old-source.txt'));
        if (kind === 'file-symlink') await fs.symlink(path.join(outside, 'source.txt'), target);
        else await fs.copyFile(path.join(outside, 'source.txt'), target);
        swapped = true;
      }
    }
    fs.readFile = async function(file, ...args) {
      await replaceBeforeRead(file);
      reads += 1;
      return original.readFile.call(this, file, ...args);
    };
    fs.readdir = async function(file, ...args) {
      if (file === directory && kind === 'directory-symlink' && !swapped) await replaceDirectory();
      return original.readdir.call(this, file, ...args);
    };
    fs.open = async function(file, ...args) {
      await replaceBeforeRead(file);
      const handle = await original.open.call(this, file, ...args);
      handles.push(handle);
      const read = handle.read;
      handle.read = function(...input) { reads += 1; return read.apply(this, input); };
      return handle;
    };
    try {
      await assert.rejects(safeguardSafeSearch('needle', { repo }), /changed|symbolic link|ELOOP/, kind);
      assert.equal(swapped, true, kind);
      assert.equal(reads, 0, `${kind}: no changed-target content may be read`);
      assert(handles.every(handle => handle.fd === -1), `${kind}: handles must close`);
    } finally {
      Object.assign(fs, original);
    }
  }
  for (const kind of ['growth', 'read-failure']) {
    const repo = path.join(root, kind);
    await fs.mkdir(repo);
    const file = path.join(repo, 'source.txt');
    await fs.writeFile(file, 'x');
    const originalOpen = fs.open;
    let handle;
    let requestedBytes = 0;
    fs.open = async function(target, ...args) {
      handle = await originalOpen.call(this, target, ...args);
      const read = handle.read;
      handle.read = async function(buffer, offset, length, position) {
        requestedBytes += length;
        if (kind === 'read-failure') throw new Error('injected-read-failure');
        await fs.appendFile(file, 'x'.repeat(100));
        return read.call(this, buffer, offset, length, position);
      };
      return handle;
    };
    try {
      await assert.rejects(safeguardSafeSearch('x', { repo, maxFileBytes: 1 }),
        kind === 'growth' ? /changed during read/ : /injected-read-failure/);
      assert.equal(handle.fd, -1);
      assert.equal(requestedBytes, 2, 'the admitted size plus one byte bounds the read');
    } finally {
      fs.open = originalOpen;
    }
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('safeguard safe search boundary selftest: PASS');
