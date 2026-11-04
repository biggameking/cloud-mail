import { inflateRawSync } from 'node:zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

const CRC_TABLE = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export const DEFAULT_ARCHIVE_LIMITS = Object.freeze({
  maxEntries: 10_000,
  maxEntryBytes: 64 * 1024 * 1024,
  maxExpandedBytes: 256 * 1024 * 1024,
  maxCompressionRatio: 200,
});

function findEndOfCentralDirectory(buffer) {
  const minimum = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) return offset;
  }
  throw new Error('archive central directory is missing or truncated');
}

function safeArchivePath(value) {
  const normalized = String(value || '').replaceAll('\\', '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0')) throw new Error('archive entry has an invalid name');
  if (normalized.split('/').some((part) => part === '..')) {
    throw new Error(`archive entry escapes its root: ${normalized}`);
  }
  return normalized;
}

function centralEntries(buffer, limits) {
  const eocd = findEndOfCentralDirectory(buffer);
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (count > limits.maxEntries) throw new Error(`archive entry count exceeds ${limits.maxEntries}`);
  if (centralOffset + centralSize > eocd) throw new Error('archive central directory bounds are invalid');
  const entries = [];
  let offset = centralOffset;
  let expandedBytes = 0;
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      throw new Error('archive central directory entry is invalid');
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const checksum = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const expandedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const nameEnd = offset + 46 + nameLength;
    if (nameEnd > buffer.length) throw new Error('archive entry name is truncated');
    const name = safeArchivePath(buffer.subarray(offset + 46, nameEnd).toString('utf8'));
    if ((flags & 1) !== 0) throw new Error(`encrypted archive entry is unsupported: ${name}`);
    if (![0, 8].includes(method)) throw new Error(`archive compression method ${method} is unsupported: ${name}`);
    if (expandedSize > limits.maxEntryBytes) throw new Error(`archive entry exceeds expanded-size limit: ${name}`);
    const ratio = compressedSize === 0 ? (expandedSize === 0 ? 1 : Number.POSITIVE_INFINITY) : expandedSize / compressedSize;
    if (ratio > limits.maxCompressionRatio) throw new Error(`archive entry exceeds compression-ratio limit: ${name}`);
    expandedBytes += expandedSize;
    if (expandedBytes > limits.maxExpandedBytes) throw new Error('archive expanded size exceeds limit');
    entries.push({ name, flags, method, checksum, compressedSize, expandedSize, localOffset });
    offset = nameEnd + extraLength + commentLength;
  }
  return entries;
}

export function openSafeArchive(buffer, requestedLimits = {}) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('archive input must be a Buffer');
  const limits = { ...DEFAULT_ARCHIVE_LIMITS, ...requestedLimits };
  const entries = centralEntries(buffer, limits);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));

  function read(name) {
    const normalized = safeArchivePath(name);
    const entry = byName.get(normalized);
    if (!entry) return null;
    const offset = entry.localOffset;
    if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== LOCAL_SIGNATURE) {
      throw new Error(`archive local entry is invalid: ${normalized}`);
    }
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const start = offset + 30 + nameLength + extraLength;
    const end = start + entry.compressedSize;
    if (end > buffer.length) throw new Error(`archive entry data is truncated: ${normalized}`);
    const compressed = buffer.subarray(start, end);
    const output = entry.method === 0
      ? Buffer.from(compressed)
      : inflateRawSync(compressed, { maxOutputLength: limits.maxEntryBytes });
    if (output.length !== entry.expandedSize) throw new Error(`archive entry size does not match metadata: ${normalized}`);
    if (crc32(output) !== entry.checksum) throw new Error(`archive entry checksum does not match metadata: ${normalized}`);
    return output;
  }

  return {
    entries: entries.map(({ name, compressedSize, expandedSize, method }) => ({ name, compressedSize, expandedSize, method })),
    has: (name) => byName.has(safeArchivePath(name)),
    read,
    text: (name) => read(name)?.toString('utf8') ?? null,
  };
}
