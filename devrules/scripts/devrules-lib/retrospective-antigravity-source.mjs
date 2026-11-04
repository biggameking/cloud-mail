import { createDecipheriv, createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const MAX_LANGUAGE_SERVER_BYTES = 512 * 1024 * 1024;
const KEY_ANCHOR = Buffer.from('set up implicit trajectory saver', 'ascii');
const KEY_DIGEST = '2516d3eccb18071460c54f73addcc3893c8d49a44c56b49b506b37a03c1e2d9f';

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function regularFile(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    return stat;
  } catch {
    return null;
  }
}

export function defaultAntigravityLanguageServerCandidates(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const explicit = String(env.DEVRULES_ANTIGRAVITY_LANGUAGE_SERVER || '').trim();
  const candidates = explicit ? [path.resolve(explicit)] : [];
  if (platform === 'darwin') {
    for (const appRoot of [
      '/Applications/Antigravity.app',
      '/Applications/Antigravity IDE.app',
      path.join(homeDir, 'Applications', 'Antigravity.app'),
      path.join(homeDir, 'Applications', 'Antigravity IDE.app'),
    ]) {
      candidates.push(
        path.join(appRoot, 'Contents', 'Resources', 'bin', 'language_server'),
        path.join(
          appRoot,
          'Contents',
          'Resources',
          'app',
          'extensions',
          'antigravity',
          'bin',
          'language_server_macos_arm',
        ),
      );
    }
  } else if (platform === 'win32') {
    for (const installRoot of [
      path.join(String(env.LOCALAPPDATA || ''), 'Programs', 'Antigravity'),
      path.join(String(env.LOCALAPPDATA || ''), 'Programs', 'Antigravity IDE'),
    ].filter((value) => value && path.isAbsolute(value))) {
      candidates.push(
        path.join(installRoot, 'resources', 'bin', 'language_server.exe'),
        path.join(
          installRoot,
          'resources',
          'app',
          'extensions',
          'antigravity',
          'bin',
          'language_server_windows_x64.exe',
        ),
      );
    }
  } else {
    for (const installRoot of [
      '/usr/share/antigravity',
      '/opt/Antigravity',
      '/opt/antigravity',
      path.join(homeDir, '.local', 'share', 'antigravity'),
    ]) {
      candidates.push(
        path.join(installRoot, 'resources', 'bin', 'language_server'),
        path.join(
          installRoot,
          'resources',
          'app',
          'extensions',
          'antigravity',
          'bin',
          'language_server_linux_x64',
        ),
      );
    }
  }
  return [...new Set(candidates)];
}

export async function extractAntigravityConversationKey(options = {}) {
  const expectedDigest = String(options.keyDigest || KEY_DIGEST).replace(/^sha256:/, '');
  const anchor = Buffer.isBuffer(options.anchor) ? options.anchor : Buffer.from(options.anchor || KEY_ANCHOR);
  const candidates = options.candidatePaths
    || defaultAntigravityLanguageServerCandidates(options);
  for (const candidatePath of candidates) {
    const stat = await regularFile(candidatePath);
    if (!stat || stat.size < KEY_BYTES + anchor.length || stat.size > MAX_LANGUAGE_SERVER_BYTES) continue;
    const binary = await fs.readFile(candidatePath);
    let anchorAt = binary.indexOf(anchor);
    while (anchorAt >= KEY_BYTES) {
      const candidate = binary.subarray(anchorAt - KEY_BYTES, anchorAt);
      if (sha256(candidate) === expectedDigest) return Buffer.from(candidate);
      anchorAt = binary.indexOf(anchor, anchorAt + 1);
    }
  }
  return null;
}

export function decryptAntigravityTrajectory(encrypted, key) {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new Error('Antigravity conversation key is unavailable or invalid');
  }
  if (!Buffer.isBuffer(encrypted) || encrypted.length < NONCE_BYTES + AUTH_TAG_BYTES) {
    throw new Error('Antigravity encrypted conversation is truncated');
  }
  const nonce = encrypted.subarray(0, NONCE_BYTES);
  const ciphertext = encrypted.subarray(NONCE_BYTES, -AUTH_TAG_BYTES);
  const authTag = encrypted.subarray(-AUTH_TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function readVarint(buffer, start) {
  let value = 0n;
  let shift = 0n;
  for (let index = start; index < buffer.length && index < start + 10; index += 1) {
    const byte = buffer[index];
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value, next: index + 1 };
    shift += 7n;
  }
  throw new Error('Antigravity protobuf contains an invalid varint');
}

export function parseAntigravityProto(buffer, options = {}) {
  if (!Buffer.isBuffer(buffer)) throw new Error('Antigravity protobuf input must be a Buffer');
  const maxFields = Number(options.maxFields || 1_000_000);
  const fields = [];
  let position = 0;
  while (position < buffer.length) {
    if (fields.length >= maxFields) throw new Error('Antigravity protobuf field limit exceeded');
    const key = readVarint(buffer, position);
    position = key.next;
    const field = Number(key.value >> 3n);
    const wire = Number(key.value & 7n);
    if (field < 1 || ![0, 1, 2, 5].includes(wire)) {
      throw new Error('Antigravity protobuf contains an unsupported field key');
    }
    if (wire === 0) {
      const value = readVarint(buffer, position);
      fields.push({ field, wire, value: value.value });
      position = value.next;
      continue;
    }
    if (wire === 1) {
      if (position + 8 > buffer.length) throw new Error('Antigravity protobuf fixed64 field is truncated');
      fields.push({ field, wire, value: buffer.subarray(position, position + 8) });
      position += 8;
      continue;
    }
    if (wire === 5) {
      if (position + 4 > buffer.length) throw new Error('Antigravity protobuf fixed32 field is truncated');
      fields.push({ field, wire, value: buffer.subarray(position, position + 4) });
      position += 4;
      continue;
    }
    const length = readVarint(buffer, position);
    position = length.next;
    if (length.value > BigInt(buffer.length - position)) {
      throw new Error('Antigravity protobuf length-delimited field is truncated');
    }
    const byteLength = Number(length.value);
    fields.push({ field, wire, value: buffer.subarray(position, position + byteLength) });
    position += byteLength;
  }
  return fields;
}

export function antigravityProtoBuffer(fields, field) {
  const match = fields.find((item) => item.field === field && item.wire === 2);
  return match ? match.value : null;
}

export function antigravityProtoBuffers(fields, field) {
  return fields
    .filter((item) => item.field === field && item.wire === 2)
    .map((item) => item.value);
}

export function antigravityProtoVarint(fields, field) {
  const match = fields.find((item) => item.field === field && item.wire === 0);
  return match ? match.value : null;
}
