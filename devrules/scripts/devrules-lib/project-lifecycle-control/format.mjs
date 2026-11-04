import { createHash } from 'node:crypto';

export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]),
    );
  }
  return value;
}

export function canonicalJson(value) {
  return `${JSON.stringify(canonicalize(value), null, 2)}\n`;
}

export function sha256(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(String(value));
  return createHash('sha256').update(bytes).digest('hex');
}

export function stableFingerprint(value) {
  return sha256(JSON.stringify(canonicalize(value)));
}

export function nowIso() {
  return new Date().toISOString();
}

export function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function asArray(value) {
  return Array.isArray(value) ? value : [];
}
