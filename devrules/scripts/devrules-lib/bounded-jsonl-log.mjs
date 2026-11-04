import fs from 'node:fs/promises';

export async function rotateBoundedJsonlLog(filePath, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error('maxBytes must be a positive safe integer');
  }
  const stat = await fs.stat(filePath).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!stat || stat.size < maxBytes) return { rotated: false, retainedBytes: stat?.size ?? 0 };

  const retainedSize = Math.min(stat.size, maxBytes);
  const buffer = Buffer.alloc(retainedSize);
  const handle = await fs.open(filePath, 'r');
  try {
    await handle.read(buffer, 0, retainedSize, stat.size - retainedSize);
  } finally {
    await handle.close();
  }

  const startsMidRecord = stat.size > retainedSize;
  const firstNewline = startsMidRecord ? buffer.indexOf(0x0a) : -1;
  const retained = startsMidRecord && firstNewline >= 0
    ? buffer.subarray(firstNewline + 1)
    : buffer;
  await fs.writeFile(`${filePath}.1`, retained, { mode: 0o600 });
  await fs.writeFile(filePath, '', { mode: 0o600 });
  return { rotated: true, retainedBytes: retained.length };
}
