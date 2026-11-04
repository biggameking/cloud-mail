import fs from 'node:fs/promises';

export async function retrospectiveSourceInventory(source) {
  const files = [...new Set(source.units.flatMap((unit) => unit.files))];
  let totalBytes = 0;
  let largestFileBytes = 0;
  let latestModifiedMs = 0;
  let fileCount = 0;
  for (const file of files) {
    const stat = await fs.lstat(file).catch(() => null);
    if (!stat?.isFile() || stat.isSymbolicLink()) continue;
    fileCount += 1;
    totalBytes += stat.size;
    largestFileBytes = Math.max(largestFileBytes, stat.size);
    latestModifiedMs = Math.max(latestModifiedMs, stat.mtimeMs);
  }
  return {
    fileCount,
    totalBytes,
    largestFileBytes,
    latestModifiedAt: latestModifiedMs ? new Date(latestModifiedMs).toISOString() : '',
  };
}

export function retrospectiveCoverageQuality(sources, options = {}) {
  const reasons = [];
  for (const source of sources) {
    const partial = Number(source.coverage?.partialUnitCount || 0);
    if (partial > 0) reasons.push(`${source.id}:coverage=partial:${partial}`);
    for (const key of ['inaccessible', 'unsupported', 'malformed', 'malformedRecords']) {
      const count = Number(source.counts?.[key] || 0);
      if (count > 0) reasons.push(`${source.id}:${key}=${count}`);
    }
  }
  const malformedReceipts = Number(options.workReceiptMalformedCount || 0);
  if (malformedReceipts > 0) reasons.push(`work-receipts:malformed=${malformedReceipts}`);
  return { status: reasons.length ? 'degraded' : 'pass', reasons };
}
