import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SHA256_PATTERN = /^sha256:[a-f0-9]{64}$/;
export const GIT_BLOB_PATTERN = /^[a-f0-9]{40}$/;
export const STABLE_ID_PATTERN = /^[a-z0-9][a-z0-9._:-]{2,127}$/;

const SECRET_PATTERNS = Object.freeze([
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b/,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i,
]);

export function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function exactKeys(value, allowed, label) {
  if (!object(value)) throw new Error(`${label} must be an object`);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${label}.${key} is not allowed`);
  }
  return value;
}

export function line(value, label, { max = 1000, nullable = false } = {}) {
  if (nullable && value === null) return value;
  if (
    typeof value !== 'string'
    || !value.trim()
    || value.length > max
    || /[\r\n\0]/.test(value)
  ) {
    throw new Error(`${label} must be ${nullable ? 'null or ' : ''}one bounded non-empty line`);
  }
  return value;
}

export function stableId(value, label) {
  line(value, label, { max: 128 });
  if (!STABLE_ID_PATTERN.test(value)) throw new Error(`${label} must be a stable id`);
  return value;
}

export function boundedLines(value, label, { min = 0, max = 64, itemMax = 1000 } = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new Error(`${label} must contain between ${min} and ${max} entries`);
  }
  const seen = new Set();
  value.forEach((entry, index) => {
    line(entry, `${label}[${index}]`, { max: itemMax });
    if (seen.has(entry)) throw new Error(`${label} must not contain duplicates`);
    seen.add(entry);
  });
  return value;
}

export function integer(value, label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function digest(value, label) {
  line(value, label, { max: 71 });
  if (!SHA256_PATTERN.test(value)) throw new Error(`${label} must be a sha256 digest`);
  return value;
}

export function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!object(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .flatMap((key) => value[key] === undefined ? [] : [[key, canonicalValue(value[key])]]),
  );
}

export function sha256(value) {
  const payload = Buffer.isBuffer(value)
    ? value
    : Buffer.from(typeof value === 'string' ? value : JSON.stringify(canonicalValue(value)), 'utf8');
  return `sha256:${crypto.createHash('sha256').update(payload).digest('hex')}`;
}

export async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(`sha256:${hash.digest('hex')}`));
  });
}

export async function gitBlobShaFile(filePath) {
  const stat = await fs.promises.stat(filePath);
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    hash.update(Buffer.from(`blob ${stat.size}\0`, 'utf8'));
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export function normalizeAbsolute(value, label) {
  line(value, label, { max: 4096 });
  if (!path.isAbsolute(value)) throw new Error(`${label} must be absolute`);
  return path.resolve(value);
}

export function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (
    relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative)
  );
}

export function safeRepositoryRelative(value, label) {
  line(value, label, { max: 500 });
  const normalized = value.replaceAll('\\', '/');
  if (
    path.posix.isAbsolute(normalized)
    || /^[A-Za-z]:\//.test(normalized)
    || normalized.endsWith('/')
    || normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) throw new Error(`${label} must be a safe repository-relative path`);
  return normalized;
}

export function assertNoSecretLikeText(value, label) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (SECRET_PATTERNS.some((pattern) => pattern.test(text))) {
    throw new Error(`${label} contains secret-like data`);
  }
}

export function redactAbsolutePaths(text) {
  return String(text || '')
    .replace(/(?:[A-Za-z]:\\|\/)(?:[^\s"'`]+[\\/])*[^\s"'`]+/g, '<redacted-path>');
}
