import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const execFile = promisify(execFileCallback);

export async function readBoundedProjectSource(rootReal, target, maximum) {
  const beforePath = await fs.lstat(target);
  if (!beforePath.isFile() || beforePath.isSymbolicLink() || beforePath.size > maximum) {
    throw new Error('Design Hub relevant source is unsafe or exceeds its byte limit');
  }
  const real = await fs.realpath(target);
  const relative = path.relative(rootReal, real);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Design Hub relevant source escaped repository root');
  }
  const handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size > maximum || before.dev !== beforePath.dev || before.ino !== beforePath.ino) {
      throw new Error('Design Hub relevant source changed before read');
    }
    const buffer = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const {bytesRead} = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await handle.stat();
    const current = await fs.lstat(target);
    if (offset !== before.size || after.size !== before.size
      || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs
      || current.isSymbolicLink() || current.dev !== before.dev || current.ino !== before.ino
      || await fs.realpath(target) !== real) {
      throw new Error('Design Hub relevant source changed during read');
    }
    return {bytes: buffer.subarray(0, offset), size: offset};
  } finally {
    await handle.close();
  }
}

export async function projectSourcePaths(root) {
  const marker = await fs.lstat(path.join(root, '.git')).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!marker) return null;
  const { stdout } = await execFile('git', [
    '-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z',
  ], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
  });
  const files = new Set(stdout.split('\0').filter(Boolean));
  const directories = new Set();
  for (const file of files) {
    let parent = path.posix.dirname(file);
    while (parent !== '.') {
      directories.add(parent);
      parent = path.posix.dirname(parent);
    }
  }
  return { files, directories };
}
