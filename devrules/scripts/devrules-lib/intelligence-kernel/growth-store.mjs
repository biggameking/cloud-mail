import fs from 'node:fs/promises';
import path from 'node:path';

import { intelligenceDigest } from './contract-core.mjs';
import { assertGrowthState, emptyGrowthState, upgradeGrowthState } from './growth-contract.mjs';

export const GROWTH_STATE_RELATIVE = '.devrules/intelligence-kernel/growth/state.json';
const MAX_STATE_BYTES = 8 * 1024 * 1024;
const LOCK_NAME = 'state.lock';

function clone(value) {
  return structuredClone(value);
}

async function lstatOrNull(target) {
  return fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
}

async function assertDirectory(target, label) {
  const state = await lstatOrNull(target);
  if (!state) return false;
  if (state.isSymbolicLink()) throw new Error(`${label} may not be a symbolic link`);
  if (!state.isDirectory()) throw new Error(`${label} must be a directory`);
  return true;
}

async function assertRegularFile(target, label) {
  const state = await lstatOrNull(target);
  if (!state) return false;
  if (state.isSymbolicLink()) throw new Error(`${label} may not be a symbolic link`);
  if (!state.isFile()) throw new Error(`${label} must be a regular file`);
  return true;
}

export async function resolveGrowthStatePaths(root) {
  const canonicalRoot = await fs.realpath(root);
  const rootState = await fs.stat(canonicalRoot);
  if (!rootState.isDirectory()) throw new Error('Intelligence Kernel root must be a directory');
  const devrulesDir = path.join(canonicalRoot, '.devrules');
  const kernelDir = path.join(devrulesDir, 'intelligence-kernel');
  const growthDir = path.join(kernelDir, 'growth');
  return {
    canonicalRoot,
    rootDigest: intelligenceDigest({ canonicalRoot }),
    devrulesDir,
    kernelDir,
    growthDir,
    statePath: path.join(growthDir, 'state.json'),
    stateRelative: GROWTH_STATE_RELATIVE,
    lockPath: path.join(growthDir, LOCK_NAME),
  };
}

async function assertSafeExistingPaths(paths) {
  await assertDirectory(paths.devrulesDir, '.devrules');
  await assertDirectory(paths.kernelDir, 'Intelligence Kernel state directory');
  await assertDirectory(paths.growthDir, 'Intelligence Kernel growth directory');
  await assertRegularFile(paths.statePath, 'Intelligence Kernel growth state file');
  const lock = await lstatOrNull(paths.lockPath);
  if (lock?.isSymbolicLink()) throw new Error('Intelligence Kernel growth lock may not be a symbolic link');
}

async function readStateFile(paths, now) {
  await assertSafeExistingPaths(paths);
  const stateInfo = await lstatOrNull(paths.statePath);
  if (!stateInfo) return emptyGrowthState(now);
  if (stateInfo.size > MAX_STATE_BYTES) {
    throw new Error(`Intelligence Kernel growth state exceeds ${MAX_STATE_BYTES} bytes`);
  }
  const bytes = await fs.readFile(paths.statePath);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Intelligence Kernel growth state must contain valid UTF-8');
  }
  let state;
  try {
    state = JSON.parse(text);
  } catch (error) {
    throw new Error(`Intelligence Kernel growth state is invalid JSON: ${error.message}`);
  }
  return upgradeGrowthState(state);
}

export async function readGrowthState(root, options = {}) {
  const now = options.now || new Date().toISOString();
  const paths = await resolveGrowthStatePaths(root);
  const state = await readStateFile(paths, now);
  return { paths, state: clone(state), stateDigest: intelligenceDigest(state) };
}

async function ensureWriteDirectories(paths) {
  const devrulesExists = await assertDirectory(paths.devrulesDir, '.devrules');
  if (!devrulesExists) await fs.mkdir(paths.devrulesDir, { mode: 0o700 });
  const kernelExists = await assertDirectory(paths.kernelDir, 'Intelligence Kernel state directory');
  if (!kernelExists) await fs.mkdir(paths.kernelDir, { mode: 0o700 });
  const growthExists = await assertDirectory(paths.growthDir, 'Intelligence Kernel growth directory');
  if (!growthExists) await fs.mkdir(paths.growthDir, { mode: 0o700 });
  await fs.chmod(paths.kernelDir, 0o700);
  await fs.chmod(paths.growthDir, 0o700);
  await assertSafeExistingPaths(paths);
}

async function syncDirectory(target) {
  // Windows does not expose POSIX directory durability through this API.
  if (process.platform === 'win32') return;
  const handle = await fs.open(target, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

function preserveFailure(primary, cleanup) {
  if (!primary) return cleanup;
  primary.cleanupErrors = [...(primary.cleanupErrors || []), cleanup];
  primary.message += `; cleanup also failed (${cleanup.code || cleanup.name})`;
  return primary;
}

async function removeOwnedFile(target, identity) {
  const current = await lstatOrNull(target);
  if (!current) return;
  if (!identity || current.dev !== identity.dev || current.ino !== identity.ino) {
    const error = new Error('Growth state cleanup preserved a file whose ownership could not be verified');
    error.code = 'intelligence-growth-file-ownership-changed';
    throw error;
  }
  await fs.unlink(target);
}

function prepareMutation(current, next, mutation, now) {
  const changed = mutation?.changed !== false;
  if (!changed && intelligenceDigest(next) !== intelligenceDigest(current)) {
    throw new Error('Growth no-op mutator changed state without persistence');
  }
  if (changed) { next.revision += 1; next.updatedAt = now; }
  assertGrowthState(next);
  return changed;
}

async function writeStateAtomically(paths, state) {
  const content = `${JSON.stringify(state, null, 2)}\n`;
  if (Buffer.byteLength(content) > MAX_STATE_BYTES) {
    throw new Error(`Intelligence Kernel growth state exceeds ${MAX_STATE_BYTES} bytes`);
  }
  const tempPath = path.join(
    paths.growthDir,
    `.state.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`,
  );
  let handle, identity, failure;
  let published = false;
  try {
    handle = await fs.open(tempPath, 'wx', 0o600);
    identity = await handle.stat();
    await handle.chmod(0o600);
    await handle.writeFile(content, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(tempPath, paths.statePath);
    published = true;
    await syncDirectory(paths.growthDir);
  } catch (error) {
    failure = error;
    if (published) {
      failure.growthStatePublished = true;
      failure.message += '; state replacement occurred, durability is uncertain: inspect current state before retrying';
    }
  } finally {
    try { await handle?.close(); } catch (error) { failure = preserveFailure(failure, error); }
    if (!published && identity) {
      try { await removeOwnedFile(tempPath, identity); } catch (error) { failure = preserveFailure(failure, error); }
    }
  }
  if (failure) throw failure;
}

export async function mutateGrowthState(root, mutator, options = {}) {
  const apply = options.apply === true;
  const now = options.now || new Date().toISOString();
  const paths = await resolveGrowthStatePaths(root);

  if (!apply) {
    const current = await readStateFile(paths, now);
    const next = clone(current);
    const mutation = await mutator(next, { paths, now, apply: false });
    const changed = prepareMutation(current, next, mutation, now);
    return {
      applied: false,
      changed,
      result: mutation?.result,
      state: next,
      stateDigest: intelligenceDigest(next),
      paths,
    };
  }

  await ensureWriteDirectories(paths);
  let lockHandle, lockIdentity, result, failure;
  try {
    try { lockHandle = await fs.open(paths.lockPath, 'wx', 0o600); }
    catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const locked = new Error('Intelligence Kernel growth state is locked by another writer');
      locked.code = 'intelligence-growth-state-locked';
      throw locked;
    }
    lockIdentity = await lockHandle.stat();
    await lockHandle.writeFile(`${process.pid}\n`, 'utf8');
    await lockHandle.sync();
    const current = await readStateFile(paths, now);
    const next = clone(current);
    const mutation = await mutator(next, { paths, now, apply: true });
    const changed = prepareMutation(current, next, mutation, now);
    if (changed) await writeStateAtomically(paths, next);
    result = { applied: true, changed, result: mutation?.result, state: next, stateDigest: intelligenceDigest(next), paths };
  } catch (error) { failure = error; }
  finally {
    try { await lockHandle?.close(); } catch (error) { failure = preserveFailure(failure, error); }
    if (lockHandle) {
      try { await removeOwnedFile(paths.lockPath, lockIdentity); } catch (error) { failure = preserveFailure(failure, error); }
    }
  }
  if (failure) throw failure;
  return result;
}

export async function auditGrowthState(root, options = {}) {
  const now = options.now || new Date().toISOString();
  const { paths, state, stateDigest } = await readGrowthState(root, { now });
  const issues = [];
  const signalIds = new Set(state.signals.map((entry) => entry.signalId));
  for (const cycle of state.cycles) {
    for (const signalId of cycle.signalIds) {
      if (!signalIds.has(signalId)) issues.push(`cycle ${cycle.cycleId} references missing signal ${signalId}`);
    }
  }
  const openCycles = state.cycles.filter((entry) => ['open', 'observing'].includes(entry.state));
  const openProblems = openCycles.map((entry) => entry.problemKey);
  if (new Set(openProblems).size !== openProblems.length) issues.push('multiple open cycles exist for one problem');
  return {
    schemaVersion: 1,
    status: issues.length ? 'error' : 'pass',
    rootDigest: paths.rootDigest,
    stateDigest,
    revision: state.revision,
    counts: {
      signals: state.signals.length,
      cycles: state.cycles.length,
      openCycles: openCycles.length,
      migrationReceipts: state.migrationReceipts.length,
      observations: state.observations.length,
      episodes: state.episodes.length,
      learningCandidates: state.learningCandidates.length,
    },
    issues,
  };
}
