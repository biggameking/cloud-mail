import fs from 'node:fs/promises';
import path from 'node:path';

import { runGit } from './git-repository.mjs';

const CURRENT_ENTRY_REASONS = new Set([
  'managed block already current',
  'Cursor routing card already current',
  'AGENTS.md routing card already current',
  'project-local devrules and environment files are already ignored',
]);
const README_CURRENT_REASON = 'README context anchor already current';
const GIT_PATHSPEC_BUDGET = 16000;

export function batchGitPathspecs(paths, budget = GIT_PATHSPEC_BUDGET) {
  const batches = [];
  let current = [];
  let size = 0;
  for (const pathspec of paths) {
    const cost = Buffer.byteLength(pathspec, 'utf8') + 1;
    if (current.length && size + cost > budget) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(pathspec);
    size += cost;
  }
  if (current.length) batches.push(current);
  return batches;
}

async function runGitPathspecBatches(repo, args, paths, options = {}) {
  const results = [];
  for (const batch of batchGitPathspecs(paths)) {
    results.push(await runGit(repo, [...args, '--', ...batch], options));
  }
  return results;
}

function normalizeRelative(repo, candidate) {
  const absolute = path.resolve(candidate);
  const relative = path.relative(repo, absolute).replaceAll('\\', '/');
  if (!relative || relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) return '';
  return relative;
}

function parseStatus(raw) {
  const records = String(raw || '').split('\0');
  const changes = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record) continue;
    const status = record.slice(0, 2);
    const change = { status, path: record.slice(3).replaceAll('\\', '/') };
    if (/[RC]/.test(status)) {
      change.originalPath = String(records[index + 1] || '').replaceAll('\\', '/');
      index += 1;
    }
    changes.push(change);
  }
  return changes;
}

function hasStagedChange(status) {
  return status[0] !== ' ' && status[0] !== '?';
}

function statePathClassifications(state) {
  const classifications = new Map([['devrules/.template-sync.json', 'templateShared']]);
  const record = (relative, entry) => {
    const target = `devrules/${relative}`;
    if (entry?.ownership === 'template') {
      classifications.set(target, 'templateShared');
    } else if (entry?.sourceOwnership === 'seed') {
      classifications.set(target, 'projectSeed');
    } else if (entry?.sourceOwnership === 'local') {
      classifications.set(target, 'projectLocal');
    } else {
      classifications.set(target, 'projectOwned');
    }
  };
  for (const [relative, entry] of Object.entries(state?.files || {})) record(relative, entry);
  for (const [relative, entry] of Object.entries(state?.removedFiles || {})) record(relative, entry);
  return classifications;
}

function currentEntryPaths(repo, syncPlan) {
  const paths = new Set();
  for (const action of syncPlan?.actions || []) {
    if (action?.action !== 'skip' || !CURRENT_ENTRY_REASONS.has(String(action.reason || ''))) continue;
    const relative = normalizeRelative(repo, action.path);
    if (relative) paths.add(relative);
  }
  return paths;
}

// Repository files that carry devrules-managed regions inside project content.
export function templateManagedPaths(repo, syncPlan) {
  const readmePaths = new Set();
  for (const action of syncPlan?.actions || []) {
    if (action?.action !== 'skip' || String(action.reason || '') !== README_CURRENT_REASON) continue;
    const relative = normalizeRelative(repo, action.path);
    if (relative) readmePaths.add(relative);
  }
  return { entryPaths: currentEntryPaths(repo, syncPlan), readmePaths };
}

function syncIsCurrent(syncPlan) {
  if (!syncPlan || syncPlan.blocked || syncPlan.globalBlocked || syncPlan.partial) return false;
  return (syncPlan.actions || []).every((action) => action.action === 'skip');
}

function classifyChanges(changes, classifications, templateEntryPaths = new Set(), overrides = {}) {
  const ownershipChanges = {
    templateShared: [],
    projectSeed: [],
    projectLocal: [],
    projectOwned: [],
    unmanaged: [],
  };
  for (const change of changes) {
    const classification = overrides.exclude?.has(change.path)
      ? 'unmanaged'
      : templateEntryPaths.has(change.path) || overrides.include?.has(change.path)
        ? 'templateShared'
        : classifications.get(change.path) || 'unmanaged';
    ownershipChanges[classification].push(change.path);
  }
  for (const paths of Object.values(ownershipChanges)) paths.sort();
  return ownershipChanges;
}

async function readSyncState(repo) {
  const statePath = path.join(repo, 'devrules', '.template-sync.json');
  return JSON.parse(await fs.readFile(statePath, 'utf8'));
}

async function attachedBranch(repo) {
  const branch = await runGit(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFailure: true });
  return branch.ok ? branch.stdout : '';
}

async function upstreamBranch(repo) {
  const upstream = await runGit(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], {
    allowFailure: true,
  });
  return upstream.ok ? upstream.stdout : '';
}

async function defaultBranch(repo) {
  const remoteHead = await runGit(repo, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], {
    allowFailure: true,
  });
  return remoteHead.ok ? remoteHead.stdout.replace(/^origin\//, '') : '';
}

function commitMessage(syncPlan, requested) {
  const explicit = String(requested || '').trim();
  if (explicit) return explicit;
  const version = String(syncPlan?.source?.version || '').trim();
  const revision = Number(syncPlan?.source?.revision);
  const identity = version ? ` ${version}` : '';
  const suffix = Number.isFinite(revision) ? ` (revision ${revision})` : '';
  return `chore(devrules): sync template${identity}${suffix}`;
}

export async function checkpointTemplateSync(options) {
  const repo = path.resolve(String(options.repoPath || ''));
  const syncPlan = options.syncPlan;
  const apply = options.apply === true;
  const reasons = [];

  if (!syncIsCurrent(syncPlan)) {
    reasons.push('template sync is not current; inspect ownership, autonomously resolve unambiguous sync conflicts, and rerun repo sync-template before checkpointing');
  }

  const [branch, upstream, expectedDefault, statusResult, state] = await Promise.all([
    attachedBranch(repo),
    upstreamBranch(repo),
    defaultBranch(repo),
    runGit(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
      trimOutput: false,
      allowFailure: true,
    }),
    readSyncState(repo).catch(() => null),
  ]);
  if (!branch) reasons.push('HEAD must be attached to a branch');
  if (!upstream) reasons.push('the current branch must have an upstream');
  if (expectedDefault && branch && branch !== expectedDefault) {
    reasons.push(`current branch ${branch} is not the default branch ${expectedDefault}`);
  }
  if (!statusResult.ok) reasons.push('Git status could not be read');
  if (!state) reasons.push('devrules/.template-sync.json is missing or invalid');

  const changes = parseStatus(statusResult.stdout);
  if (changes.some((change) => hasStagedChange(change.status))) {
    reasons.push('the index already contains staged changes; inspect their ownership and settle task-owned work without resetting unrelated work');
  }
  if (changes.some((change) => /[RC]/.test(change.status))) {
    reasons.push('renamed or copied paths require ownership-aware review before checkpointing');
  }

  const classifications = statePathClassifications(state);
  const templateEntryPaths = currentEntryPaths(repo, syncPlan);
  // Automatic settlement narrows whole-file entry ownership to managed-only
  // changes and adds generated README maps; attended use passes neither.
  const overrides = { include: new Set(options.includePaths || []), exclude: new Set(options.excludePaths || []) };
  const ownershipChanges = classifyChanges(changes, classifications, templateEntryPaths, overrides);
  const templateChanges = ownershipChanges.templateShared;
  const productChanges = [
    ...ownershipChanges.projectSeed,
    ...ownershipChanges.projectLocal,
    ...ownershipChanges.projectOwned,
    ...ownershipChanges.unmanaged,
  ].sort();

  const result = {
    schemaVersion: 2,
    kind: 'devrules-template-sync-checkpoint',
    repo,
    branch,
    upstream,
    defaultBranch: expectedDefault,
    source: {
      version: String(syncPlan?.source?.version || ''),
      revision: Number(syncPlan?.source?.revision || 0),
      commit: String(syncPlan?.source?.commit || ''),
    },
    status: reasons.length ? 'blocked' : templateChanges.length ? (apply ? 'pending' : 'ready') : 'current',
    ready: reasons.length === 0,
    blocked: reasons.length > 0,
    reasons,
    ownershipChanges,
    templateChanges,
    preservedProductChanges: productChanges,
    resolutionPolicy: {
      automatic: [
        'regenerate generator-owned output from its canonical source',
        'apply a clean three-way merge when baseline, project intent, and released source are unambiguous',
        'preserve installed seed and local project behavior while incorporating compatible generic improvements',
        'settle verified task-owned staged work in its owning commit and leave unrelated work untouched',
      ],
      escalateOnlyFor: [
        'competing project or human intent that cannot be inferred from repository evidence',
        'destructive or data-loss risk',
        'credential, permission, production, financial, legal, or public-release authority',
        'material product or architecture decision',
      ],
    },
    apply,
    applied: false,
    commit: '',
    message: commitMessage(syncPlan, options.message),
  };
  if (reasons.length || !apply || templateChanges.length === 0) return result;

  if (typeof options.revalidateSyncPlan === 'function') {
    const revalidated = await options.revalidateSyncPlan();
    if (!syncIsCurrent(revalidated)) {
      throw new Error('template sync changed after classification; rerun the checkpoint dry-run');
    }
  }
  // Every path comes from git status, which never lists ignored untracked
  // files, so --force only covers tracked files under a later ignore rule.
  // The index was verified clean above; a failed batch restores it.
  try {
    await runGitPathspecBatches(repo, ['add', '-A', '--force'], templateChanges);
  } catch (error) {
    await runGit(repo, ['reset', '--quiet'], { allowFailure: true });
    throw error;
  }
  const stagedAfter = await runGit(repo, ['diff', '--cached', '--no-renames', '--name-only', '-z'], { trimOutput: false });
  const stagedPaths = stagedAfter.stdout.split('\0').filter(Boolean).sort();
  if (JSON.stringify(stagedPaths) !== JSON.stringify(templateChanges)) {
    throw new Error('template checkpoint staging changed unexpectedly; preserve the index for review');
  }
  if (typeof options.revalidateSyncPlan === 'function') {
    const revalidated = await options.revalidateSyncPlan();
    const unstagedResults = await runGitPathspecBatches(repo, ['diff', '--name-only', '-z'], templateChanges, {
      trimOutput: false,
    });
    const unstagedTemplatePaths = unstagedResults.flatMap(({ stdout }) => stdout.split('\0').filter(Boolean));
    if (!syncIsCurrent(revalidated) || unstagedTemplatePaths.length) {
      throw new Error('template sync changed during staging; preserve the index for review');
    }
  }
  await runGit(repo, ['commit', '-m', result.message]);
  const commit = await runGit(repo, ['rev-parse', 'HEAD']);
  const remaining = await runGit(repo, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
    trimOutput: false,
  });
  const remainingChanges = parseStatus(remaining.stdout);
  const committedPaths = new Set(templateChanges);
  if (remainingChanges.some((change) => committedPaths.has(change.path))) {
    throw new Error('verified template paths remain dirty after checkpoint commit');
  }
  const remainingOwnershipChanges = classifyChanges(remainingChanges, classifications, templateEntryPaths, overrides);
  return {
    ...result,
    status: 'committed',
    applied: true,
    commit: commit.stdout,
    ownershipChanges: remainingOwnershipChanges,
    preservedProductChanges: remainingChanges.map((change) => change.path).sort(),
  };
}
