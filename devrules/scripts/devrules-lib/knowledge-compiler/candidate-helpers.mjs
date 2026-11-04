import {
  digestObject,
  portableReferenceIssue,
  stableClone,
} from './contract.mjs';
import {
  PRIVATE_CANDIDATE_FILES,
} from './candidate-constants.mjs';

const SECRET_PATTERNS = Object.freeze([
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b/,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i,
]);
const PRIVATE_PATH = /(^|[\s("'`=:\[])(?:\/(?:Users|home|mnt|private|var|tmp|Volumes)\/|[A-Za-z]:\\)/m;

export function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

export function assertObject(value, label, allowedKeys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) throw new Error(`${label}.${key} is not allowed`);
  }
  return value;
}

export function assertNoSensitiveText(value, label) {
  const text = String(value ?? '');
  if (SECRET_PATTERNS.some((pattern) => pattern.test(text))) {
    throw new Error(`${label} contains secret-like data`);
  }
  if (PRIVATE_PATH.test(text)) throw new Error(`${label} contains a private absolute path`);
  if (text.includes('\0')) throw new Error(`${label} contains a NUL byte`);
}

export function assertBoundedLine(value, label, max = 500) {
  if (
    typeof value !== 'string'
    || !value.trim()
    || value.length > max
    || /[\r\n\0]/.test(value)
  ) throw new Error(`${label} must be one bounded non-empty line`);
  assertNoSensitiveText(value, label);
  return value;
}

export function markdown(value) {
  return String(value)
    .replaceAll('\\', '\\\\')
    .replaceAll('`', '\\`')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function json(value) {
  return `${JSON.stringify(stableClone(value), null, 2)}\n`;
}

export function list(items, fallback = '- None declared.') {
  if (!items?.length) return fallback;
  return items.map((item) => `- ${markdown(item)}`).join('\n');
}

export function numbered(
  items,
  fallback = '1. No procedure is encoded; consult the reviewed references.',
) {
  if (!items?.length) return fallback;
  return items.map((item, index) => `${index + 1}. ${markdown(item)}`).join('\n');
}

export function parseJsonFile(files, filePath) {
  const file = files.find((entry) => entry.path === filePath);
  if (!file) throw new Error(`candidate bundle is missing ${filePath}`);
  try {
    return JSON.parse(file.content);
  } catch {
    throw new Error(`candidate file ${filePath} is not valid JSON`);
  }
}

export function fileRecord(filePath, content) {
  const issue = portableReferenceIssue(filePath);
  if (issue) throw new Error(`candidate file ${filePath}: ${issue}`);
  if (!PRIVATE_CANDIDATE_FILES.includes(filePath)) {
    throw new Error(`candidate file is outside the private candidate contract: ${filePath}`);
  }
  if (!filePath.endsWith('.md') && !filePath.endsWith('.json')) {
    throw new Error(`candidate file type is not inert text: ${filePath}`);
  }
  assertNoSensitiveText(content, `candidate file ${filePath}`);
  return {
    path: filePath,
    content,
    contentDigest: digestObject({ encoding: 'utf-8', content }),
    bytes: Buffer.byteLength(content, 'utf8'),
  };
}

export function bundleIdFor(candidateId, bundleRevision, files) {
  return digestObject({
    candidateId,
    bundleRevision,
    files: files.map(({ path, contentDigest }) => ({ path, contentDigest })),
  });
}
