import fs from 'node:fs/promises';
import path from 'node:path';

import { runGit } from './git-repository.mjs';
import { readmeChangeIsGenerated } from './readme-anchors.mjs';
import { checkpointTemplateSync, templateManagedPaths } from './template-sync-checkpoint.mjs';

// Template-owned bytes follow the released template, so the device that
// maintains a project settles them in their own commit and publishes it.
// Project-owned and product paths are never staged here; they stay with the
// project's workflow. Anything this module cannot prove safe stays pending.

export const TEMPLATE_SYNC_SUBJECT = 'chore(devrules): sync template';

const ENTRY_REGION = /<!-- DEVRULES:ENTRY-START -->[\s\S]*?<!-- DEVRULES:ENTRY-END -->/g;
const ROUTING_REGION = /<!-- DEVRULES:ROUTING-START -->[\s\S]*?<!-- DEVRULES:ROUTING-END -->/g;

function withoutManagedRegions(content) {
  return String(content).replaceAll('\r\n', '\n')
    .replace(ENTRY_REGION, '')
    .replace(ROUTING_REGION, '')
    .replace(/\n\s*\n(?:\s*\n)*/g, '\n\n')
    .trim();
}

// An entry file belongs to the settlement only when every change sits inside
// devrules-managed regions; other edits keep the whole file with the project.
export function entryChangeIsManaged(previous, next) {
  if (previous === null || previous === undefined || next === null || next === undefined) return false;
  return withoutManagedRegions(previous) === withoutManagedRegions(next);
}

async function git(repo, args, options = {}) {
  return runGit(repo, args, { allowFailure: true, ...options });
}

async function blobAt(repo, revision, relative) {
  const result = await git(repo, ['show', `${revision}:${relative}`], { trimOutput: false });
  return result.ok ? result.stdout : null;
}

async function worktreeText(repo, relative) {
  return fs.readFile(path.join(repo, relative), 'utf8').catch(() => null);
}

async function dirtyPaths(repo) {
  const status = await git(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { trimOutput: false });
  if (!status.ok) return null;
  return status.stdout.split('\0').filter(Boolean).map((record) => ({ status: record.slice(0, 2), path: record.slice(3) }));
}

// Narrow whole-file entry ownership and add generated README maps.
export async function settlementOwnership(repo, syncPlan, changes) {
  const { entryPaths, readmePaths } = templateManagedPaths(repo, syncPlan);
  const includePaths = [];
  const excludePaths = [];
  for (const change of changes) {
    if (entryPaths.has(change.path)) {
      const managed = entryChangeIsManaged(await blobAt(repo, 'HEAD', change.path), await worktreeText(repo, change.path));
      if (!managed) excludePaths.push(change.path);
    } else if (readmePaths.has(change.path)) {
      const generated = readmeChangeIsGenerated(await blobAt(repo, 'HEAD', change.path),
        await worktreeText(repo, change.path), path.posix.dirname(change.path));
      if (generated) includePaths.push(change.path);
    }
  }
  return { includePaths, excludePaths };
}

async function upstreamIdentity(repo, branch) {
  const [remote, merge] = await Promise.all([
    git(repo, ['config', `branch.${branch}.remote`]),
    git(repo, ['config', `branch.${branch}.merge`]),
  ]);
  if (!remote.ok || !merge.ok || !remote.stdout || !merge.stdout.startsWith('refs/heads/')) return null;
  return { remote: remote.stdout, ref: merge.stdout };
}

async function divergence(repo) {
  const counts = await git(repo, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}']);
  if (!counts.ok) return null;
  const [ahead, behind] = counts.stdout.split(/\s+/).map(Number);
  return { ahead, behind };
}

async function subjects(repo, range) {
  const log = await git(repo, ['log', '--format=%s', range]);
  return log.ok ? log.stdout.split('\n').filter(Boolean) : null;
}

const onlyTemplateSync = (list) => Array.isArray(list) && list.length > 0
  && list.every((subject) => subject.startsWith(TEMPLATE_SYNC_SUBJECT));

async function hashWorktree(repo, relative) {
  const exists = await fs.lstat(path.join(repo, relative)).then(() => true).catch(() => false);
  if (!exists) return 'absent';
  const hash = await git(repo, ['hash-object', '--', relative]);
  return hash.ok ? hash.stdout : '';
}

async function hashAt(repo, revision, relative) {
  const hash = await git(repo, ['rev-parse', '--verify', '--quiet', `${revision}:${relative}`]);
  return hash.ok && hash.stdout ? hash.stdout : 'absent';
}

// Fast-forward over published template-sync commits when every local change
// they touch already holds exactly the published bytes. Nothing is lost: the
// restored bytes return through the merge, and a failed merge rewrites them.
export async function followTemplateSettlement(repo) {
  const incoming = await subjects(repo, 'HEAD..@{upstream}');
  if (!onlyTemplateSync(incoming)) {
    return { status: 'pending', reason: 'upstream carries project commits; the project workflow pulls them' };
  }
  const changed = await git(repo, ['diff', '--name-only', '--no-renames', '-z', 'HEAD', '@{upstream}'], { trimOutput: false });
  const dirty = await dirtyPaths(repo);
  if (!changed.ok || !dirty) return { status: 'pending', reason: 'Git state could not be read' };
  if (dirty.some((entry) => entry.status[0] !== ' ' && entry.status[0] !== '?')) {
    return { status: 'pending', reason: 'the index holds staged changes' };
  }
  const dirtySet = new Set(dirty.map((entry) => entry.path));
  const restore = [];
  for (const relative of changed.stdout.split('\0').filter(Boolean)) {
    if (!dirtySet.has(relative)) continue;
    if (await hashWorktree(repo, relative) !== await hashAt(repo, '@{upstream}', relative)) {
      return { status: 'pending', reason: `local ${relative} differs from the published template sync` };
    }
    restore.push({ relative, trackedAtHead: await hashAt(repo, 'HEAD', relative) !== 'absent',
      saved: await fs.readFile(path.join(repo, relative)).catch(() => null) });
  }
  for (const entry of restore) {
    if (entry.trackedAtHead) await git(repo, ['checkout', 'HEAD', '--', entry.relative]);
    else await fs.rm(path.join(repo, entry.relative), { force: true });
  }
  const merged = await git(repo, ['merge', '--ff-only', '--quiet', '@{upstream}']);
  if (!merged.ok) {
    for (const entry of restore) {
      const target = path.join(repo, entry.relative);
      if (entry.saved === null) await fs.rm(target, { force: true });
      else { await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, entry.saved); }
    }
    return { status: 'pending', reason: `fast-forward failed: ${merged.stderr || merged.stdout}` };
  }
  return { status: 'followed', restoredPaths: restore.map((entry) => entry.relative) };
}

async function publish(repo, identity) {
  const pushed = await git(repo, ['push', '--quiet', identity.remote, `HEAD:${identity.ref}`]);
  if (!pushed.ok) return { pushed: false, reason: `push rejected: ${pushed.stderr || pushed.stdout}` };
  const [head, remote] = await Promise.all([
    git(repo, ['rev-parse', 'HEAD']),
    git(repo, ['ls-remote', identity.remote, identity.ref]),
  ]);
  const remoteSha = remote.ok ? remote.stdout.split(/\s+/)[0] : '';
  if (!head.ok || remoteSha !== head.stdout) return { pushed: true, reason: 'remote readback does not match HEAD' };
  await git(repo, ['fetch', '--quiet', identity.remote]);
  return { pushed: true, verified: true, remoteSha };
}

// syncPlan/revalidateSyncPlan are dry-run template plans for the repository.
export async function settleTemplateSync(options) {
  const repo = path.resolve(String(options.repoPath || ''));
  const result = (status, extra = {}) => ({ kind: 'devrules-template-settlement', repo, status,
    commit: '', pushed: false, remoteWriteAttempted: false, reasons: [], ...extra });
  const changes = await dirtyPaths(repo);
  if (!changes) return result('pending', { reasons: ['Git status could not be read'] });
  const checkpointOptions = { repoPath: repo, syncPlan: options.syncPlan, revalidateSyncPlan: options.revalidateSyncPlan };
  const planned = await checkpointTemplateSync({ ...checkpointOptions,
    ...await settlementOwnership(repo, options.syncPlan, changes), apply: false });
  // A settlement commit whose push failed earlier is published on a later run.
  const local = await divergence(repo);
  const unpublished = Boolean(local?.ahead) && onlyTemplateSync(await subjects(repo, '@{upstream}..HEAD'));
  if (planned.status === 'current' && !unpublished) return result('current');
  if (planned.blocked) return result('pending', { reasons: planned.reasons });

  const identity = await upstreamIdentity(repo, planned.branch);
  if (!identity) return result('pending', { reasons: ['the branch has no fetchable upstream'] });
  const fetched = await git(repo, ['fetch', '--quiet', identity.remote], { timeout: options.fetchTimeout || 120_000 });
  if (!fetched.ok) return result('pending', { reasons: [`fetch failed: ${fetched.stderr || fetched.stdout}`] });
  let position = await divergence(repo);
  let followed = false;
  if (position && position.ahead === 0 && position.behind > 0) {
    const follow = await followTemplateSettlement(repo);
    if (follow.status !== 'followed') return result('pending', { reasons: [follow.reason] });
    followed = true;
    position = await divergence(repo);
  }
  const ownLocalCommits = position?.ahead > 0 && onlyTemplateSync(await subjects(repo, '@{upstream}..HEAD'));
  if (!position || position.behind > 0 || (position.ahead > 0 && !ownLocalCommits)) {
    return result('pending', { reasons: ['local history differs from upstream; the project workflow reconciles it first'] });
  }
  if (options.publish !== true) {
    return result(followed ? 'followed' : 'pending', { reasons: ['this device does not publish template settlement'] });
  }

  // Re-plan after a possible fast-forward, then commit only template bytes.
  const refreshed = await dirtyPaths(repo) || [];
  const committed = await checkpointTemplateSync({ ...checkpointOptions,
    ...await settlementOwnership(repo, options.syncPlan, refreshed), apply: true });
  if (committed.status === 'blocked') return result('pending', { reasons: committed.reasons });
  if (committed.status !== 'committed' && !ownLocalCommits) return result(followed ? 'followed' : 'current');
  const published = await publish(repo, identity);
  return result(published.verified ? 'settled' : 'committed', {
    commit: committed.commit || (await git(repo, ['rev-parse', 'HEAD'])).stdout,
    pushed: published.pushed, remoteWriteAttempted: true,
    templatePaths: committed.templateChanges.length,
    preservedProjectPaths: committed.preservedProductChanges.length,
    reasons: published.reason ? [published.reason] : [],
  });
}
