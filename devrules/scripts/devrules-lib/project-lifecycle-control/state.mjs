import fs from 'node:fs/promises';
import path from 'node:path';

import { DEFAULT_STATE_DIR } from './constants.mjs';
import { canonicalJson, nowIso } from './format.mjs';
import {
  atomicWrite,
  ensureDirectory,
  readJson,
  resolveRepositoryPath,
  withDirectoryLock,
} from './safe-files.mjs';
import { git } from './scanner-inventory.mjs';

export async function resolveStatePaths(repo, requestedStateDir = DEFAULT_STATE_DIR) {
  const requestedRoot = path.resolve(repo);
  const requestedStat = await fs.lstat(requestedRoot).catch(() => null);
  if (!requestedStat?.isDirectory() || requestedStat.isSymbolicLink()) {
    throw new Error(`project lifecycle repo must be a real directory: ${requestedRoot}`);
  }
  const requestedReal = await fs.realpath(requestedRoot);
  const topLevel = git(requestedReal, ['rev-parse', '--show-toplevel']);
  if (topLevel.ok) {
    const topLevelReal = await fs.realpath(path.resolve(topLevel.stdout));
    if (topLevelReal !== requestedReal) {
      throw new Error(`project lifecycle repo must be the exact Git worktree root: ${requestedRoot}`);
    }
  }
  const resolved = await resolveRepositoryPath(requestedReal, requestedStateDir, { label: 'state directory' });
  if (resolved.exists) {
    const stat = await fs.lstat(resolved.target);
    if (!stat.isDirectory()) throw new Error(`state directory must be a directory: ${resolved.normalized}`);
  }
  const file = (name) => path.join(resolved.target, name);
  return {
    repo: resolved.root,
    relative: resolved.normalized,
    root: resolved.target,
    authority: file('state.json'),
    snapshot: file('snapshot.json'),
    target: file('target.json'),
    receipts: file('receipt-index.json'),
    plan: file('plan.json'),
    decisions: file('decisions.json'),
    attempts: file('attempts.json'),
    events: file('events.ndjson'),
    handoff: file('HANDOFF.md'),
    dispatch: file('dispatch'),
    lock: file('.lock'),
  };
}

export async function readLifecycleState(paths) {
  const authority = await readJson(paths.authority, null).catch((error) => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (authority) {
    if (authority.schemaVersion !== 1 || authority.recordType !== 'devrules-project-lifecycle-state') {
      throw new Error('project lifecycle state.json has invalid identity');
    }
    return {
      snapshot: authority.snapshot || null,
      target: authority.target || null,
      receiptIndex: authority.receiptIndex || { schemaVersion: 1, recordType: 'project-lifecycle-receipt-index', receipts: [] },
      plan: authority.plan || null,
      decisions: authority.decisions || { schemaVersion: 1, recordType: 'project-lifecycle-decisions', decisions: [] },
      attempts: authority.attempts || { schemaVersion: 1, recordType: 'project-lifecycle-attempts', attempts: [] },
    };
  }
  const [snapshot, target, receiptIndex, plan, decisions, attempts] = await Promise.all([
    readJson(paths.snapshot, null).catch((error) => error.code === 'ENOENT' ? null : Promise.reject(error)),
    readJson(paths.target, null).catch((error) => error.code === 'ENOENT' ? null : Promise.reject(error)),
    readJson(paths.receipts, { schemaVersion: 1, recordType: 'project-lifecycle-receipt-index', receipts: [] }),
    readJson(paths.plan, null).catch((error) => error.code === 'ENOENT' ? null : Promise.reject(error)),
    readJson(paths.decisions, { schemaVersion: 1, recordType: 'project-lifecycle-decisions', decisions: [] }),
    readJson(paths.attempts, { schemaVersion: 1, recordType: 'project-lifecycle-attempts', attempts: [] }),
  ]);
  return { snapshot, target, receiptIndex, plan, decisions, attempts };
}

export async function writeLifecycleState(paths, values) {
  await ensureDirectory(paths.root);
  const required = ['snapshot', 'target', 'receiptIndex', 'plan', 'decisions', 'attempts'];
  for (const key of required) {
    if (!Object.hasOwn(values, key)) throw new Error(`state transaction is missing ${key}`);
  }
  const generationId = `${Date.now()}-${process.pid}`;
  const projections = [
    ['snapshot', paths.snapshot],
    ['target', paths.target],
    ['receiptIndex', paths.receipts],
    ['plan', paths.plan],
    ['decisions', paths.decisions],
    ['attempts', paths.attempts],
  ];
  // Projections are written first. state.json is the single atomic authority and
  // is committed last, so an interrupted projection refresh cannot advance the
  // authoritative generation.
  await Promise.all(projections.map(([key, target]) => atomicWrite(target, canonicalJson(values[key]))));
  await atomicWrite(paths.authority, canonicalJson({
    schemaVersion: 1,
    recordType: 'devrules-project-lifecycle-state',
    generationId,
    recordedAt: nowIso(),
    snapshot: values.snapshot,
    target: values.target,
    receiptIndex: values.receiptIndex,
    plan: values.plan,
    decisions: values.decisions,
    attempts: values.attempts,
  }));
}

export async function appendLifecycleEvents(paths, events) {
  if (!events?.length) return;
  await ensureDirectory(paths.root);
  const lines = events.map((event) => JSON.stringify({
    schemaVersion: 1,
    recordType: 'project-lifecycle-event',
    observedAt: event.observedAt || nowIso(),
    ...event,
  })).join('\n') + '\n';
  await fs.appendFile(paths.events, lines, { encoding: 'utf8' });
}

export async function writeDispatch(paths, packet) {
  await ensureDirectory(paths.dispatch);
  const target = path.join(paths.dispatch, `${packet.taskId}.json`);
  const existing = await fs.readFile(target, 'utf8').catch((error) => error.code === 'ENOENT' ? null : Promise.reject(error));
  const next = canonicalJson(packet);
  if (existing === next) return { status: 'unchanged', path: path.relative(paths.repo, target).replace(/\\/g, '/') };
  if (existing !== null) {
    const archived = path.join(paths.dispatch, `${packet.taskId}.${Date.now()}.superseded.json`);
    await fs.rename(target, archived);
  }
  await atomicWrite(target, next);
  return { status: 'written', path: path.relative(paths.repo, target).replace(/\\/g, '/') };
}

export async function withStateLock(paths, callback) {
  return withDirectoryLock(paths.lock, callback);
}
