import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { constants } from 'node:fs';

import {
  assertDesignHubPublicSafe,
  designHubDigest,
} from './contract.mjs';
import {
  DesignReviewContractError,
  validateDesignReviewContract,
} from './critique-contract.mjs';

const ROOT_POLICY = '<device-private>/design-hub/evidence';
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_SCREENSHOT_BYTES = 32 * 1024 * 1024;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function fail(code, contractPath = '$') {
  throw new DesignReviewContractError(code, contractPath);
}
function byteDigest(content) {
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}
function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
function rootDigest(root) {
  return designHubDigest({ root: path.normalize(root) });
}
function assertRootShape(root) {
  if (!path.isAbsolute(root)) fail('evidence-root-absolute-required', '$evidenceRoot');
  if (path.basename(root) !== 'evidence' || path.basename(path.dirname(root)) !== 'design-hub') {
    fail('evidence-root-policy', '$evidenceRoot');
  }
}
async function assertNoSymlinkChain(target) {
  const parsed = path.parse(target);
  let current = parsed.root;
  for (const segment of target.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const state = await fs.lstat(current).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (!state) fail('evidence-artifact-unavailable', '$evidenceRoot');
    if (state.isSymbolicLink()) fail('evidence-symlink-forbidden', '$evidenceRoot');
  }
}
function crc32(buffers) {
  let crc = 0xffffffff;
  for (const buffer of buffers) {
    for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function validatePng(payload, contractPath) {
  if (payload.length < 45 || !payload.subarray(0, 8).equals(PNG_SIGNATURE)) {
    fail('screenshot-png-signature', contractPath);
  }
  let offset = 8;
  let first = true;
  let seenIhdr = false;
  let seenIdat = false;
  let seenIend = false;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let paletteEntries = 0;
  let idatEnded = false;
  const idat = [];
  while (offset < payload.length) {
    if (offset + 12 > payload.length) fail('screenshot-png-chunk-boundary', contractPath);
    const length = payload.readUInt32BE(offset);
    const typeStart = offset + 4;
    const dataStart = typeStart + 4;
    const dataEnd = dataStart + length;
    const crcOffset = dataEnd;
    if (crcOffset + 4 > payload.length) fail('screenshot-png-chunk-boundary', contractPath);
    const typeBuffer = payload.subarray(typeStart, dataStart);
    const type = typeBuffer.toString('ascii');
    if (!/^[A-Za-z]{4}$/.test(type)) fail('screenshot-png-chunk-type', contractPath);
    if ((typeBuffer[0] & 32) === 0 && !['IHDR','PLTE','IDAT','IEND'].includes(type)) {
      fail('screenshot-png-unknown-critical-chunk', contractPath);
    }
    if (seenIdat && type !== 'IDAT') idatEnded = true;
    const expectedCrc = payload.readUInt32BE(crcOffset);
    const actualCrc = crc32([typeBuffer, payload.subarray(dataStart, dataEnd)]);
    if (actualCrc !== expectedCrc) fail('screenshot-png-crc', contractPath);
    if (first && type !== 'IHDR') fail('screenshot-png-ihdr-first', contractPath);
    if (type === 'IHDR') {
      if (seenIhdr || length !== 13) fail('screenshot-png-ihdr', contractPath);
      width = payload.readUInt32BE(dataStart);
      height = payload.readUInt32BE(dataStart + 4);
      bitDepth = payload[dataStart + 8];
      colorType = payload[dataStart + 9];
      const compression = payload[dataStart + 10];
      const filter = payload[dataStart + 11];
      const interlace = payload[dataStart + 12];
      if (!width || !height || width > 32768 || height > 32768) {
        fail('screenshot-png-dimensions', contractPath);
      }
      if (![1, 2, 4, 8, 16].includes(bitDepth) || ![0, 2, 3, 4, 6].includes(colorType)) {
        fail('screenshot-png-format', contractPath);
      }
      if (compression !== 0 || filter !== 0 || interlace !== 0) {
        fail('screenshot-png-unsupported-method', contractPath);
      }
      const validDepths = {
        0: [1, 2, 4, 8, 16],
        2: [8, 16],
        3: [1, 2, 4, 8],
        4: [8, 16],
        6: [8, 16],
      };
      if (!validDepths[colorType].includes(bitDepth)) {
        fail('screenshot-png-format', contractPath);
      }
      seenIhdr = true;
    } else if (type === 'PLTE') {
      if (!seenIhdr || seenIdat || paletteEntries || !length || length % 3 || length > 768
        || [0,4].includes(colorType) || (colorType === 3 && length / 3 > 2 ** bitDepth)) {
        fail('screenshot-png-palette', contractPath);
      }
      paletteEntries = length / 3;
    } else if (type === 'IDAT') {
      if (!seenIhdr || seenIend || idatEnded) fail('screenshot-png-idat-order', contractPath);
      if (colorType === 3 && !paletteEntries) fail('screenshot-png-palette-required', contractPath);
      seenIdat = true;
      idat.push(payload.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      if (length !== 0 || !seenIhdr || !seenIdat || seenIend) {
        fail('screenshot-png-iend', contractPath);
      }
      seenIend = true;
      if (crcOffset + 4 !== payload.length) fail('screenshot-png-trailing-bytes', contractPath);
    }
    first = false;
    offset = crcOffset + 4;
  }
  if (!seenIhdr || !seenIdat || !seenIend) fail('screenshot-png-incomplete', contractPath);
  let decoded;
  try {
    decoded = zlib.inflateSync(Buffer.concat(idat), {
      maxOutputLength: Math.min(256 * 1024 * 1024, payload.length * 4096),
    });
  } catch {
    fail('screenshot-png-idat-decode', contractPath);
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  const rowBytes = Math.ceil((width * channels * bitDepth) / 8);
  const expectedBytes = (rowBytes + 1) * height;
  if (decoded.length !== expectedBytes) fail('screenshot-png-scanline-size', contractPath);
  for (let row = 0; row < height; row += 1) {
    const filterType = decoded[row * (rowBytes + 1)];
    if (filterType > 4) fail('screenshot-png-filter-type', contractPath);
  }
  return 'png-verified';
}
function validateJson(payload, contractPath) {
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
  } catch {
    fail('evidence-json-invalid', contractPath);
  }
  if (value === null || typeof value !== 'object') fail('evidence-json-object-required', contractPath);
  return 'json-verified';
}
async function readVerifiedRecord(root, rootReal, record) {
  const target = path.resolve(root, ...record.path.split('/'));
  if (!inside(root, target)) fail('evidence-path-escape', `$evidence.${record.id}`);
  await assertNoSymlinkChain(target);
  const real = await fs.realpath(target);
  if (!inside(rootReal, real)) fail('evidence-path-escape', `$evidence.${record.id}`);
  const maximum = record.kind === 'screenshot' ? MAX_SCREENSHOT_BYTES : MAX_JSON_BYTES;
  const handle = await fs.open(real, constants.O_RDONLY | constants.O_NOFOLLOW);
  let payload;
  try {
    const state = await handle.stat();
    if (!state.isFile() || state.size < 1 || state.size > maximum) {
      fail('evidence-artifact-size', `$evidence.${record.id}`);
    }
    const buffer = Buffer.alloc(state.size + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const after = await handle.stat();
    const current = await fs.lstat(real);
    if (bytesRead !== state.size || state.size !== after.size || state.mtimeMs !== after.mtimeMs
      || state.ctimeMs !== after.ctimeMs || current.dev !== after.dev || current.ino !== after.ino
      || await fs.realpath(real) !== real) fail('evidence-artifact-changed-during-read', `$evidence.${record.id}`);
    payload = buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
  const digest = byteDigest(payload);
  if (digest !== record.digest) fail('evidence-artifact-hash-mismatch', `$evidence.${record.id}`);
  let format;
  if (record.kind === 'screenshot') {
    if (!record.path.toLowerCase().endsWith('.png')) {
      fail('screenshot-extension', `$evidence.${record.id}`);
    }
    format = validatePng(payload, `$evidence.${record.id}`);
  } else {
    if (!record.path.toLowerCase().endsWith('.json')) {
      fail('evidence-json-extension', `$evidence.${record.id}`);
    }
    format = validateJson(payload, `$evidence.${record.id}`);
  }
  return {
    id: record.id,
    candidateId: record.candidateId,
    kind: record.kind,
    path: record.path,
    digest,
    bytes: payload.length,
    format,
  };
}

export async function verifyCandidateEvidenceArtifacts({ evidenceRoot, evidenceBundle }) {
  validateDesignReviewContract('candidate-evidence-bundle', evidenceBundle);
  const root = path.resolve(String(evidenceRoot || ''));
  assertRootShape(root);
  await assertNoSymlinkChain(root);
  const rootReal = await fs.realpath(root);
  const records = [];
  for (const record of evidenceBundle.records) {
    records.push(await readVerifiedRecord(root, rootReal, record));
  }
  records.sort((left, right) => left.id.localeCompare(right.id));
  const verification = {
    schemaVersion: 1,
    evidenceBundleDigest: designHubDigest(evidenceBundle),
    evidenceRootDigest: rootDigest(rootReal),
    rootPolicy: ROOT_POLICY,
    records,
    status: 'verified',
  };
  validateDesignReviewContract('candidate-evidence-verification', verification);
  assertDesignHubPublicSafe(verification);
  return {
    schemaVersion: 1,
    command: 'design-hub review evidence verify',
    status: 'verified',
    verification,
    verificationDigest: designHubDigest(verification),
  };
}
