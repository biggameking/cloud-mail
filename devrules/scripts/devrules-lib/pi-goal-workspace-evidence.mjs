import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const GIT_PROBE_TIMEOUT_MS = 5000;
export const PI_GOAL_WORKSPACE_EVENT_TYPE = 'devrules.goal-workspace.v1';

function scopeHash(root) {
  return crypto.createHash('sha256').update(path.resolve(root)).digest('hex');
}

function validObservation(value) {
  return value?.schemaVersion === 1
    && value.kind === 'workspace_observed'
    && ['git', 'non-git'].includes(value.mode)
    && typeof value.scopeHash === 'string'
    && /^[a-f0-9]{64}$/.test(value.scopeHash)
    && (value.mode === 'non-git' || (typeof value.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(value.fingerprint)));
}

export function latestPiGoalWorkspaceObservation(branch) {
  if (!Array.isArray(branch)) return null;
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index];
    if (entry?.customType === PI_GOAL_WORKSPACE_EVENT_TYPE && validObservation(entry.data)) return entry.data;
  }
  return null;
}

function conciseError(error) {
  return (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim().slice(0, 240);
}

function isOutside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
}

async function hashWorkspacePath(hash, root, relativePath) {
  const absolutePath = path.resolve(root, relativePath);
  if (isOutside(root, absolutePath)) throw new Error(`Git returned an unsafe workspace path: ${relativePath}`);
  let stat;
  try {
    stat = await fs.lstat(absolutePath);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      hash.update(`missing\0${relativePath}\0`);
      return;
    }
    throw error;
  }
  hash.update(`path\0${relativePath}\0${stat.mode}\0${stat.size}\0`);
  if (stat.isSymbolicLink()) {
    hash.update(`symlink\0${await fs.readlink(absolutePath)}\0`);
    return;
  }
  if (!stat.isFile()) {
    hash.update(`special\0${stat.mode}\0`);
    return;
  }
  for await (const chunk of createReadStream(absolutePath)) hash.update(chunk);
  hash.update('\0');
}

function pathAfterFields(record, fieldCount) {
  let offset = 2;
  for (let field = 0; field < fieldCount; field += 1) {
    const separator = record.indexOf(' ', offset);
    if (separator < 0) throw new Error(`unrecognized Git status record: ${record.slice(0, 80)}`);
    offset = separator + 1;
  }
  return record.slice(offset);
}

function changedWorkspacePaths(status) {
  const records = status.split('\0');
  const paths = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record || record.startsWith('# ')) continue;
    if (record.startsWith('1 ')) paths.push(pathAfterFields(record, 7));
    else if (record.startsWith('2 ')) {
      paths.push(pathAfterFields(record, 8));
      index += 1; // Porcelain v2 stores the original rename path as the next NUL field.
    } else if (record.startsWith('u ')) paths.push(pathAfterFields(record, 10));
    else if (record.startsWith('? ')) paths.push(record.slice(2));
    else if (!record.startsWith('! ')) throw new Error(`unrecognized Git status record: ${record.slice(0, 80)}`);
  }
  return [...new Set(paths)].sort((left, right) => left.localeCompare(right));
}

function readBranchOid(status) {
  for (const record of status.split('\0')) {
    if (record.startsWith('# branch.oid ')) {
      const oid = record.slice('# branch.oid '.length).trim();
      return /^[0-9a-f]{40}$/.test(oid) ? oid : 'unborn';
    }
  }
  return 'unborn';
}

function resolveWorkspaceScope() {
  const raw = (process.env.DEVRULES_GOAL_WORKSPACE_SCOPE || 'all').trim().toLowerCase();
  return raw === 'tracked' ? 'tracked' : 'all';
}

export function createPiGoalWorkspaceEvidence({
  exec,
  detection = (
    process.env.DEVRULES_GOAL_WORKSPACE_EVIDENCE === 'off'
    || process.env.DEVRULES_GOAL_BASH_DETECTION === 'off'
  ) ? 'off' : 'on',
  scope = resolveWorkspaceScope(),
} = {}) {
  if (typeof exec !== 'function') throw new Error('workspace evidence requires an exec function');
  const workspaceScope = scope === 'tracked' ? 'tracked' : 'all';
  let mode = detection === 'off' ? 'disabled' : 'unknown';
  let baseline = null;
  let activeCwd = null;
  let activeRoot = null;

  const executeGit = async (cwd, args) => {
    try {
      return await exec('git', ['-C', cwd, ...args], { timeout: GIT_PROBE_TIMEOUT_MS });
    } catch (error) {
      throw new Error(`git ${args[0]} failed: ${conciseError(error)}`);
    }
  };

  const detectWorkspace = async (cwd) => {
    const resolvedCwd = path.resolve(cwd);
    const result = await executeGit(resolvedCwd, ['rev-parse', '--show-toplevel']);
    if (result.code === 0 && result.stdout.trim()) return { mode: 'git', root: path.resolve(result.stdout.trim()) };
    if (result.code === 128 && /not a git repository/i.test(result.stderr || '')) return false;
    throw new Error(`git rev-parse failed with code ${result.code}: ${conciseError(result.stderr || 'unknown error')}`);
  };

  const fingerprint = async (cwd) => {
    // One `git status --porcelain=v2 --branch -z` spawn yields both the branch
    // HEAD (via `# branch.oid`) and the change set, so the fingerprint needs a
    // single Git process instead of status + rev-parse HEAD.
    const untrackedArg = workspaceScope === 'tracked' ? '--untracked-files=no' : '--untracked-files=all';
    const status = await executeGit(cwd, ['status', '--porcelain=v2', '--branch', '-z', untrackedArg]);
    if (status.code !== 0) throw new Error(`git status failed with code ${status.code}: ${conciseError(status.stderr || 'unknown error')}`);
    const hash = crypto.createHash('sha256');
    hash.update(`head\0${readBranchOid(status.stdout)}\0`);
    hash.update(`status-v2\0${status.stdout}\0`);
    const paths = changedWorkspacePaths(status.stdout);
    for (const relativePath of paths) await hashWorkspacePath(hash, cwd, relativePath);
    return { digest: hash.digest('hex'), paths };
  };

  const establishWorkspace = async (cwd, { force = false } = {}) => {
    if (mode === 'disabled') return { scopeChanged: false };
    const resolvedCwd = path.resolve(cwd);
    if (!force && activeCwd === resolvedCwd && ['git', 'non-git'].includes(mode)) return { scopeChanged: false };
    const previousMode = mode;
    const previousRoot = activeRoot;
    const detected = await detectWorkspace(resolvedCwd);
    activeCwd = resolvedCwd;
    mode = detected ? detected.mode : 'non-git';
    activeRoot = detected ? detected.root : resolvedCwd;
    const scopeChanged = previousRoot !== null && (previousMode !== mode || previousRoot !== activeRoot);
    if (scopeChanged) baseline = null;
    return { scopeChanged };
  };

  const observation = () => {
    if (!['git', 'non-git'].includes(mode) || !activeRoot) return null;
    return {
      schemaVersion: 1,
      kind: 'workspace_observed',
      mode,
      scopeHash: scopeHash(activeRoot),
      fingerprint: mode === 'git' ? baseline?.digest || null : null,
    };
  };

  return {
    async prime(cwd, previousObservation = null) {
      baseline = null;
      activeCwd = null;
      activeRoot = null;
      if (mode === 'disabled') return { mode, ready: true, changed: false, restored: true, observation: null };
      mode = 'unknown';
      try {
        await establishWorkspace(cwd, { force: true });
        if (mode === 'git') baseline = await fingerprint(activeRoot);
        const current = observation();
        const restored = validObservation(previousObservation);
        const changed = restored && (
          previousObservation.mode !== current.mode
          || previousObservation.scopeHash !== current.scopeHash
          || previousObservation.fingerprint !== current.fingerprint
        );
        return {
          mode, ready: true, changed, restored, observation: current,
          changedPaths: changed ? [...(baseline?.paths || [])] : [],
          impactKnown: false,
        };
      } catch (error) {
        mode = previousObservation?.mode === 'git' || mode === 'git' ? 'git' : 'unavailable';
        return { mode, ready: false, changed: false, restored: false, observation: null, reason: conciseError(error) };
      }
    },

    async sync(cwd) {
      if (mode === 'disabled') return { mode, ready: true, observation: null };
      try {
        await establishWorkspace(cwd);
        if (mode === 'git') baseline = await fingerprint(activeRoot);
        return { mode, ready: true, observation: observation() };
      } catch (error) {
        baseline = null;
        return { mode, ready: false, observation: null, reason: conciseError(error) };
      }
    },

    async reconcile(cwd) {
      if (mode === 'disabled') return { changed: false, mode, observation: null };
      try {
        const { scopeChanged } = await establishWorkspace(cwd);
        if (mode === 'non-git') {
          return {
            changed: scopeChanged,
            mode,
            observation: observation(),
            ...(scopeChanged ? { reason: 'workspace scope changed' } : {}),
          };
        }
        const current = await fingerprint(activeRoot);
        if (baseline === null) {
          baseline = current;
          return {
            changed: true,
            mode,
            observation: observation(),
            reason: scopeChanged ? 'workspace scope changed' : 'workspace baseline recovered after an unavailable probe',
            changedPaths: [...current.paths],
            impactKnown: false,
          };
        }
        if (current.digest === baseline.digest) return { changed: false, mode, observation: observation(), changedPaths: [], impactKnown: true };
        baseline = current;
        return {
          changed: true,
          mode,
          observation: observation(),
          reason: 'tracked or untracked workspace content changed',
          changedPaths: [...current.paths],
          impactKnown: current.paths.length > 0 && !scopeChanged,
        };
      } catch (error) {
        throw new Error(`workspace evidence check unavailable: ${conciseError(error)}`);
      }
    },

    getState() {
      return {
        mode,
        scope: workspaceScope,
        ready: mode === 'disabled' || mode === 'non-git' || (mode === 'git' && baseline !== null),
        observation: observation(),
      };
    },
  };
}
