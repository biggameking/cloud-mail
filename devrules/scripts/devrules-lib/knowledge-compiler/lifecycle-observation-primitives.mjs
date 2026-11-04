

const DIGEST = /^sha256:[a-f0-9]{64}$/;

export const STABLE_ID = /^[a-z0-9][a-z0-9._:-]{1,180}$/;

export const SECRET = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{16,}\b|\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b|\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i;

export const PRIVATE_PATH = /(^|[\s("'`=:\[])(?:\/(?:Users|home|mnt|private|var|tmp|Volumes)\/|[A-Za-z]:\\)/m;

export function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function exact(value, fields, label, issues) {
  if (!object(value)) {
    issues.push(`${label} must be an object`);
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!fields.has(key)) issues.push(`${label}.${key} is not allowed`);
  }
  return true;
}

export function digest(value, label, issues, nullable = false) {
  if (nullable && value === null) return;
  if (typeof value !== 'string' || !DIGEST.test(value)) issues.push(`${label} must be a sha256 digest`);
}
