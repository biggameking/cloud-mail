import crypto from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';

const MAX_SNAPSHOT_FILE_BYTES = 1024 * 1024 * 1024;

export class PrivatePilotError extends Error {
  constructor(code) {
    super(`Design Hub private pilot failed (${code})`);
    this.name = 'PrivatePilotError';
    this.code = code;
  }
}

export function fail(code) {
  throw new PrivatePilotError(code);
}

function sameFileState(left, right) {
  return ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs'].every(key => left[key] === right[key]);
}

export async function assertStableDirectories(directories) {
  for (const { directory, state } of directories) {
    const current = await fs.lstat(directory, { bigint: true });
    if (!current.isDirectory() || !sameFileState(state, current)) fail('working-tree-directory-changed');
  }
}

export async function digestRegularFile(filePath, expected, directories) {
  const handle = await fs.open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(error => {
    if (error.code === 'ELOOP') fail('working-tree-file-type-changed');
    throw error;
  });
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile()) fail('working-tree-file-type-changed');
    if (!sameFileState(expected, before)) fail('working-tree-changed-before-read');
    await assertStableDirectories(directories);
    const current = await fs.lstat(filePath, { bigint: true });
    if (!current.isFile() || !sameFileState(before, current)) fail('working-tree-changed-before-read');
    if (before.size > BigInt(MAX_SNAPSHOT_FILE_BYTES)) {
      fail('working-tree-file-too-large');
    }
    const hash = crypto.createHash('sha256');
    await new Promise((resolve, reject) => {
      const stream = handle.createReadStream({ autoClose: false });
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('error', reject);
      stream.on('end', resolve);
    });
    const after = await handle.stat({ bigint: true });
    const finalPath = await fs.lstat(filePath, { bigint: true });
    if (!sameFileState(before, after) || !finalPath.isFile() || !sameFileState(after, finalPath)) {
      fail('working-tree-changed-during-snapshot');
    }
    await assertStableDirectories(directories);
    return {
      digest: hash.digest('hex'),
      bytes: Number(after.size),
    };
  } finally {
    await handle.close();
  }
}
