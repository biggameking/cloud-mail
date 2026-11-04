import crypto from 'node:crypto';
import path from 'node:path';

const MANIFEST_PATH = 'delivery/changes/2026-08-28-design-intelligence-hub-critic-pairwise/manifest.json';

export class Phase4AcceptanceError extends Error {
  constructor(code) {
    super(`Design Hub Phase 4 acceptance failed (${code})`);
    this.name = 'Phase4AcceptanceError';
    this.code = code;
  }
}

function fail(code) {
  throw new Phase4AcceptanceError(code);
}

function errorCode(error, fallback = 'unexpected-error') {
  return typeof error?.code === 'string' && error.code ? error.code : fallback;
}

function sha256(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

function safePathDigest(value) {
  return sha256(path.normalize(String(value || '')));
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function commandDigest(command) {
  return sha256(JSON.stringify({ program: command.program, args: command.args }));
}

export { MANIFEST_PATH, fail, errorCode, sha256, safePathDigest, inside, commandDigest };
