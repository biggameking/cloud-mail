import fs from 'node:fs/promises';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute = promisify(execFile);

export function assertPrivateWatcherMode(stat) {
  if (process.platform === 'win32') return;
  if ((stat.mode & 0o077) || (process.getuid && stat.uid !== process.getuid())) {
    throw new Error('watcher storage must be private to the current user');
  }
}

// Mutations and immutable archives can fail closed on pathname replacement.
// Live snapshot reads retain their existing one-descriptor atomic-read contract.
export async function assertPrivateWatcherPath(filePath, { allowMissing = false } = {}) {
  let before;
  try { before = await fs.lstat(filePath); }
  catch (error) { if (allowMissing && error.code === 'ENOENT') return; throw error; }
  if (before.isSymbolicLink() || (!before.isFile() && !before.isDirectory())) {
    throw new Error('watcher private storage must not be a link or special file');
  }
  assertPrivateWatcherMode(before);
  if (process.platform !== 'darwin') return;
  const { stdout } = await execute('/bin/ls', ['-lde', filePath], {
    encoding: 'utf8', timeout: 2000, maxBuffer: 64 * 1024,
  });
  const owner = os.userInfo().username;
  const entries = stdout.trimEnd().split('\n').slice(1);
  for (const line of entries) {
    const entry = /^\s*\d+:\s+(.+?)\s+(allow|deny)\s+(.+)$/u.exec(line);
    if (!entry) throw new Error('watcher private ACL cannot be verified');
    const [, principal, effect] = entry;
    if (effect === 'allow' && ![`user:${owner}`, `user:${before.uid}`].includes(principal)) {
      throw new Error('watcher storage ACL grants access beyond its owner');
    }
  }
  const after = await fs.lstat(filePath);
  if (after.isSymbolicLink() || after.dev !== before.dev || after.ino !== before.ino
    || after.ctimeMs !== before.ctimeMs || after.mode !== before.mode || after.uid !== before.uid) {
    throw new Error('watcher private storage changed during permission review');
  }
}
