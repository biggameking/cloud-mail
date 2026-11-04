import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { assertNoKnownSecrets } from './retrospective-privacy.mjs';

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

export function contentFingerprint(value) {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

export function plainObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
}

export function exactKeys(value, allowed, label) {
  const unknown = Object.keys(plainObject(value, label)).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`${label} has unsupported field(s): ${unknown.sort().join(', ')}`);
}

export function boundedText(value, label, options = {}) {
  const minimum = Number(options.min ?? 1);
  const maximum = Number(options.max ?? 500);
  const text = String(value ?? '')
    .replaceAll('\0', '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < minimum || text.length > maximum) {
    throw new Error(`${label} must contain ${minimum}-${maximum} characters`);
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(text)) {
    throw new Error(`${label} contains control characters`);
  }
  return text;
}

export function safeIdentifier(value, label, options = {}) {
  const text = boundedText(value, label, { min: 1, max: options.max ?? 128 });
  const pattern = options.pattern ?? /^[a-z0-9][a-z0-9._:-]*$/;
  if (!pattern.test(text)) throw new Error(`${label} must be a safe opaque identifier`);
  return text;
}

export function isoDateTime(value, label) {
  const text = boundedText(value, label, { min: 20, max: 40 });
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(text)
      || !Number.isFinite(Date.parse(text))) {
    throw new Error(`${label} must be an ISO-8601 UTC timestamp`);
  }
  return text;
}

export function assertPrivacySafe(value, label, options = {}) {
  const serialized = JSON.stringify(value);
  const issues = assertNoKnownSecrets(serialized);
  if (issues.length) throw new Error(`${label} privacy gate rejected content: ${issues.join(', ')}`);
  if (options.allowUrls !== true && /https?:\/\//i.test(serialized)) {
    throw new Error(`${label} must not contain full URLs`);
  }
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(serialized)) {
    throw new Error(`${label} must not contain email addresses`);
  }
}

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export async function resolveProjectChild(repo, requested, options = {}) {
  const root = path.resolve(String(repo || ''));
  const raw = String(requested || '').trim();
  if (!raw || path.isAbsolute(raw)) {
    throw new Error(`${options.label ?? 'path'} must be repository-relative`);
  }
  const target = path.resolve(root, raw);
  if (!inside(root, target)) {
    throw new Error(`${options.label ?? 'path'} must stay inside the repository`);
  }
  const relative = path.relative(root, target);
  let cursor = root;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, segment);
    const stat = await fs.lstat(cursor).catch((error) => {
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    if (!stat) break;
    if (stat.isSymbolicLink()) {
      throw new Error(`${options.label ?? 'path'} must not traverse a symlink`);
    }
    if (cursor !== target && !stat.isDirectory()) {
      throw new Error(`${options.label ?? 'path'} has a non-directory ancestor`);
    }
  }
  const stat = await fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (options.mustExist && !stat) throw new Error(`${options.label ?? 'path'} does not exist`);
  if (options.file && stat && !stat.isFile()) throw new Error(`${options.label ?? 'path'} must be a file`);
  return {
    root,
    target,
    normalized: relative.split(path.sep).join('/'),
    exists: Boolean(stat),
  };
}
