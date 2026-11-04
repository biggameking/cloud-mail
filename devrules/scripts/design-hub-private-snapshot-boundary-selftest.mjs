import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PrivatePilotError, snapshotPrivatePilotWorkingTree } from './design-hub-critique-private-pilot.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'private-snapshot-boundary-'));
try {
  const cases = ['regular-file-before-open', 'file-after-open'];
  if (process.platform !== 'win32') cases.push('symlink-before-open', 'directory-before-list', 'directory-before-open');
  for (const kind of cases) {
    const fixture = path.join(root, kind);
    const repo = path.join(fixture, 'repo');
    const directory = path.join(repo, 'src');
    const outside = path.join(fixture, 'synthetic-protected');
    const target = path.join(directory, 'source.txt');
    await fs.mkdir(directory, { recursive: true });
    await fs.mkdir(outside);
    await fs.writeFile(target, 'ordinary source fixture');
    await fs.writeFile(path.join(outside, 'source.txt'), 'synthetic protected fixture');
    const originalOpen = fs.open;
    const originalReaddir = fs.readdir;
    let swapped = false;
    let reads = 0;
    const handles = [];
    async function replaceDirectory() {
      await fs.rename(directory, path.join(fixture, 'original-directory'));
      await fs.symlink(outside, directory, 'dir');
      swapped = true;
    }
    fs.readdir = async function(file, ...args) {
      if (kind === 'directory-before-list' && file === directory && !swapped) await replaceDirectory();
      return originalReaddir.call(this, file, ...args);
    };
    fs.open = async function(file, ...args) {
      if (file === target && !swapped && kind !== 'directory-before-list' && kind !== 'file-after-open') {
        if (kind === 'directory-before-open') await replaceDirectory();
        else {
          await fs.rename(target, path.join(fixture, 'original-source.txt'));
          if (kind === 'symlink-before-open') await fs.symlink(path.join(outside, 'source.txt'), target);
          else await fs.copyFile(path.join(outside, 'source.txt'), target);
          swapped = true;
        }
      }
      const handle = await originalOpen.call(this, file, ...args);
      handles.push(handle);
      if (file === target && kind === 'file-after-open' && !swapped) {
        await fs.rename(target, path.join(fixture, 'original-source.txt'));
        await fs.copyFile(path.join(outside, 'source.txt'), target);
        swapped = true;
      }
      const stream = handle.createReadStream;
      handle.createReadStream = function(...input) { reads += 1; return stream.apply(this, input); };
      return handle;
    };
    try {
      await assert.rejects(snapshotPrivatePilotWorkingTree(repo), error => error instanceof PrivatePilotError, kind);
      assert.equal(swapped, true, kind);
      assert.equal(reads, 0, `${kind}: changed identity must be rejected before content reads`);
      assert(handles.every(handle => handle.fd === -1), `${kind}: opened handles must close`);
    } finally {
      fs.open = originalOpen;
      fs.readdir = originalReaddir;
    }
  }
  const stable = path.join(root, 'stable');
  await fs.mkdir(stable);
  await fs.writeFile(path.join(stable, 'source.txt'), 'abc');
  const first = await snapshotPrivatePilotWorkingTree(stable);
  assert.deepEqual(await snapshotPrivatePilotWorkingTree(stable), first);
  assert.equal(first.totalBytes, 3);
  if (process.platform !== 'win32') {
    const linkedRoot = path.join(root, 'linked-root');
    await fs.symlink(stable, linkedRoot, 'dir');
    await assert.rejects(snapshotPrivatePilotWorkingTree(linkedRoot),
      error => error instanceof PrivatePilotError && error.code === 'working-tree-directory-changed');
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('design-hub private snapshot boundary selftest: PASS');
