import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const STATE_SCHEMA_VERSION = 1;
const MAX_READBACK_AGE_MS = 5 * 60 * 1000;
const MAX_CREATION_AUTH_AGE_MS = 30 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 30 * 1000;

export function communicationDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(String(value), 'utf8').digest('hex')}`;
}

function statePaths(sessionId, options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const root = path.resolve(
    options.dataRoot
      || process.env.DEVRULES_CODEX_COMMUNICATION_STATE_ROOT
      || path.join(homeDir, '.local', 'share', 'devrules', 'codex-task-communications'),
  );
  if (root === homeDir || root === path.parse(root).root) throw new Error('unsafe communication state root');
  const sessionDigest = communicationDigest(sessionId);
  const key = sessionDigest.slice(-24);
  return {
    root,
    statePath: path.join(root, `session-${key}.json`),
    lockPath: path.join(root, `session-${key}.lock`),
    sessionDigest,
  };
}

function ensurePrivateDirectory(target) {
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  const state = fs.lstatSync(target);
  if (!state.isDirectory() || state.isSymbolicLink()) {
    throw new Error('communication state root is not a private directory');
  }
  if (process.platform !== 'win32') fs.chmodSync(target, 0o700);
}

function writePrivateJson(target, value) {
  ensurePrivateDirectory(path.dirname(target));
  const temporary = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, target);
    if (process.platform !== 'win32') fs.chmodSync(target, 0o600);
  } finally {
    try { fs.rmSync(temporary, { force: true }); } catch { /* best-effort temp cleanup */ }
  }
}

function withStateLock(paths, callback) {
  ensurePrivateDirectory(paths.root);
  let descriptor;
  try {
    descriptor = fs.openSync(paths.lockPath, 'wx', 0o600);
  } catch (error) {
    if (error?.code === 'EEXIST') throw new Error('communication state is busy');
    throw error;
  }
  try {
    fs.writeFileSync(descriptor, `${JSON.stringify({ schemaVersion: 1, pid: process.pid })}\n`);
    return callback();
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    try { fs.rmSync(paths.lockPath, { force: true }); } catch { /* lock remains fail-closed */ }
  }
}

function readState(paths) {
  try {
    const state = fs.lstatSync(paths.statePath);
    if (!state.isFile() || state.isSymbolicLink()) throw new Error('communication state is invalid');
    const value = JSON.parse(fs.readFileSync(paths.statePath, 'utf8'));
    if (value?.schemaVersion !== STATE_SCHEMA_VERSION
      || value?.recordType !== 'devrules-codex-task-communication'
      || value?.sessionDigest !== paths.sessionDigest) {
      throw new Error('communication state is invalid');
    }
    return value;
  } catch (error) {
    if (error?.code === 'ENOENT') return {
      schemaVersion: STATE_SCHEMA_VERSION,
      recordType: 'devrules-codex-task-communication',
      sessionDigest: paths.sessionDigest,
      threadReadback: null,
      projectCatalogReadback: null,
      creationAuthorization: null,
      incomingTaskProvenance: null,
    };
    throw error;
  }
}

export function recordCommunicationReadback(sessionId, kind, targetId = '', options = {}) {
  try {
    const paths = statePaths(sessionId, options);
    return withStateLock(paths, () => {
      const current = readState(paths);
      const observedAt = new Date().toISOString();
      if (kind === 'thread') {
        current.threadReadback = {
          targetDigest: communicationDigest(targetId),
          observedAt,
          consumedAt: null,
        };
      } else {
        current.projectCatalogReadback = { observedAt, consumedAt: null };
      }
      writePrivateJson(paths.statePath, current);
      return { status: 'recorded', kind };
    });
  } catch {
    return { status: 'blocked', reason: 'communication-readback-state-unavailable' };
  }
}

export function recordCreationAuthorization(sessionId, promptDigest, authorized, options = {}) {
  try {
    const paths = statePaths(sessionId, options);
    if (!authorized && !fs.existsSync(paths.statePath)) {
      return { status: 'ignored', reason: 'no-current-creation-authorization' };
    }
    return withStateLock(paths, () => {
      const current = readState(paths);
      current.creationAuthorization = authorized ? {
        promptDigest,
        observedAt: new Date().toISOString(),
        consumedAt: null,
      } : null;
      if (authorized) current.incomingTaskProvenance = null;
      writePrivateJson(paths.statePath, current);
      return { status: authorized ? 'recorded' : 'cleared', kind: 'creation-authorization' };
    });
  } catch {
    return { status: 'blocked', reason: 'creation-authorization-state-unavailable' };
  }
}

export function recordIncomingTaskProvenance(sessionId, options = {}) {
  try {
    const paths = statePaths(sessionId, options);
    return withStateLock(paths, () => {
      const current = readState(paths);
      current.incomingTaskProvenance = {
        observedAt: new Date().toISOString(),
      };
      writePrivateJson(paths.statePath, current);
      return { status: 'recorded', kind: 'incoming-task-provenance' };
    });
  } catch {
    return { status: 'blocked', reason: 'incoming-task-provenance-state-unavailable' };
  }
}

export function consumeThreadReadback(sessionId, targetId, options = {}) {
  try {
    const paths = statePaths(sessionId, options);
    return withStateLock(paths, () => {
      const current = readState(paths);
      const record = current.threadReadback;
      if (!record || record.consumedAt) return { ok: false, reason: 'thread-readback-missing' };
      const observedAt = Date.parse(record.observedAt);
      const age = Date.now() - observedAt;
      if (!Number.isFinite(observedAt) || age < -MAX_CLOCK_SKEW_MS || age > MAX_READBACK_AGE_MS) {
        return { ok: false, reason: 'thread-readback-stale' };
      }
      if (record.targetDigest !== communicationDigest(targetId)) {
        return { ok: false, reason: 'target-does-not-match-latest-readback' };
      }
      current.threadReadback = { ...record, consumedAt: new Date().toISOString() };
      writePrivateJson(paths.statePath, current);
      return { ok: true };
    });
  } catch {
    return { ok: false, reason: 'communication-readback-state-unavailable' };
  }
}

export function consumeCreationAuthorization(sessionId, requireProjectCatalog, options = {}) {
  try {
    const paths = statePaths(sessionId, options);
    return withStateLock(paths, () => {
      const current = readState(paths);
      const authorization = current.creationAuthorization;
      const provenance = current.incomingTaskProvenance;
      if (provenance) {
        return { ok: false, reason: 'recursive-child-creation-forbidden' };
      }
      if (!authorization || authorization.consumedAt) {
        return { ok: false, reason: 'current-user-creation-authorization-missing' };
      }
      const authorizationAge = Date.now() - Date.parse(authorization.observedAt);
      if (!Number.isFinite(authorizationAge)
        || authorizationAge < -MAX_CLOCK_SKEW_MS || authorizationAge > MAX_CREATION_AUTH_AGE_MS) {
        return { ok: false, reason: 'current-user-creation-authorization-stale' };
      }
      const catalog = current.projectCatalogReadback;
      if (requireProjectCatalog) {
        if (!catalog || catalog.consumedAt) return { ok: false, reason: 'project-catalog-readback-missing' };
        const catalogAge = Date.now() - Date.parse(catalog.observedAt);
        if (!Number.isFinite(catalogAge)
          || catalogAge < -MAX_CLOCK_SKEW_MS || catalogAge > MAX_READBACK_AGE_MS) {
          return { ok: false, reason: 'project-catalog-readback-stale' };
        }
      }
      const consumedAt = new Date().toISOString();
      current.creationAuthorization = { ...authorization, consumedAt };
      if (requireProjectCatalog) current.projectCatalogReadback = { ...catalog, consumedAt };
      writePrivateJson(paths.statePath, current);
      return { ok: true };
    });
  } catch {
    return { ok: false, reason: 'creation-authorization-state-unavailable' };
  }
}

export function retireCommunicationState(sessionId, options = {}) {
  try {
    const paths = statePaths(sessionId, options);
    if (!fs.existsSync(paths.statePath)) return { status: 'absent' };
    return withStateLock(paths, () => {
      fs.rmSync(paths.statePath, { force: true });
      return { status: 'retired' };
    });
  } catch {
    return { status: 'blocked', reason: 'communication-state-retirement-unavailable' };
  }
}
