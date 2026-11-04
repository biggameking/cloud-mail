// Bounded, read-only Git branch and dirty-path observations for the device ledger.
import crypto from 'node:crypto';
import { runGit } from './git-repository.mjs';

const SHA_PATTERN = /^[0-9a-f]{40,64}$/i;
const MAX_SUBJECT_LENGTH = 240;
const MAX_BRANCH_OBSERVATIONS = 128;
const MAX_DIRTY_PATH_OBSERVATIONS = 128;
const MAX_PATH_LENGTH = 240;
const MAX_BRANCH_LENGTH = 160;
const MAX_BRANCH_COMMIT_OBSERVATIONS = 64;

function boundedText(value, limit) {
  const text = String(value || '');
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function digestPath(value) {
  return `sha256:${crypto.createHash('sha256').update(String(value || '')).digest('hex')}`;
}

/**
 * Git status paths are repository-relative. Keep that boundary explicit in
 * the device ledger; an unexpected absolute or parent path is represented by
 * a digest so a malformed Git response cannot leak local filesystem layout.
 */
function safeRelativeGitPath(value) {
  const raw = String(value || '');
  const normalized = raw.replaceAll('\\', '/');
  const unsafe = !normalized
    || normalized.startsWith('/')
    || /^[a-z]:\//i.test(normalized)
    || normalized === '..'
    || normalized.startsWith('../');
  return unsafe ? digestPath(raw) : boundedText(normalized, MAX_PATH_LENGTH);
}

export function emptyDirtySummary() {
  return {
    total: 0,
    staged: 0,
    unstaged: 0,
    untracked: 0,
    conflicted: 0,
    added: 0,
    deleted: 0,
    modified: 0,
    renamed: 0,
    typeChanged: 0,
    statusCodes: {},
  };
}

function dirtyPathObservation(change) {
  return {
    status: boundedText(change?.status || '', 2),
    path: safeRelativeGitPath(change?.path || ''),
    ...(change?.originalPath ? { originalPath: safeRelativeGitPath(change.originalPath) } : {}),
  };
}

function summarizeDirtyChanges(changes = []) {
  const summary = emptyDirtySummary();
  summary.total = changes.length;
  for (const change of changes) {
    const status = String(change?.status || '');
    summary.statusCodes[status] = (summary.statusCodes[status] || 0) + 1;
    if (status === '??') {
      summary.untracked += 1;
      continue;
    }
    if (status[0] && status[0] !== ' ') summary.staged += 1;
    if (status[1] && status[1] !== ' ') summary.unstaged += 1;
    if (status.includes('U')) summary.conflicted += 1;
    if (status.includes('A')) summary.added += 1;
    if (status.includes('D')) summary.deleted += 1;
    if (status.includes('M')) summary.modified += 1;
    if (status.includes('R')) summary.renamed += 1;
    if (status.includes('T')) summary.typeChanged += 1;
  }
  return summary;
}

function branchObservation(entry, details = {}) {
  return {
    branch: boundedText(entry?.branch || '', MAX_BRANCH_LENGTH),
    sha: SHA_PATTERN.test(String(entry?.sha || '')) ? String(entry.sha).toLowerCase() : '',
    upstream: boundedText(entry?.upstream || '', MAX_BRANCH_LENGTH),
    upstreamSha: SHA_PATTERN.test(String(entry?.upstreamSha || '')) ? String(entry.upstreamSha).toLowerCase() : '',
    ahead: Number.isSafeInteger(entry?.ahead) && entry.ahead >= 0 ? entry.ahead : 0,
    behind: Number.isSafeInteger(entry?.behind) && entry.behind >= 0 ? entry.behind : 0,
    remoteReachable: entry?.remoteReachable === true,
    current: entry?.current === true,
    checkedOut: Boolean(entry?.checkedOutWorktree),
    comparisonRef: boundedText(details.comparisonRef || '', MAX_BRANCH_LENGTH),
    comparisonMode: details.comparisonMode || 'unresolved',
    pendingCommitCount: Number.isSafeInteger(details.commitCount) ? details.commitCount : (details.commits?.length || 0),
    commitsTruncated: details.commitsTruncated === true,
    commits: details.commits || [],
  };
}

async function branchCommitObservation(repo, branch, git) {
  const comparisonRef = branch?.upstream || git?.upstream || '';
  const comparisonMode = branch?.upstream ? 'branch-upstream' : git?.upstream ? 'current-upstream' : 'unresolved';
  if (!comparisonRef || !SHA_PATTERN.test(String(branch?.sha || ''))) {
    return { comparisonRef, comparisonMode, commitCount: 0, commitsTruncated: false, commits: [] };
  }
  const result = await runGit(repo, [
    'log', '--no-decorate', `--format=%H%x09%P%x09%cI%x09%s`,
    `${comparisonRef}..${branch.sha}`,
  ], { allowFailure: true, trimOutput: false });
  if (!result.ok) return { comparisonRef, comparisonMode: 'unresolved', commitCount: 0, commitsTruncated: false, commits: [] };
  const commits = parseCommitLog(result.stdout);
  return {
    comparisonRef,
    comparisonMode,
    commitCount: commits.length,
    commitsTruncated: commits.length > MAX_BRANCH_COMMIT_OBSERVATIONS,
    commits: commits.slice(0, MAX_BRANCH_COMMIT_OBSERVATIONS),
  };
}

export async function observeBranchInventory(repo, git) {
  const inventory = git?.coordinationInventory || {};
  const branches = Array.isArray(inventory.branches) ? inventory.branches : [];
  const sorted = [...branches].sort((left, right) => String(left?.branch || '').localeCompare(String(right?.branch || '')));
  const entries = sorted.slice(0, MAX_BRANCH_OBSERVATIONS);
  const details = await Promise.all(entries.map((entry) => branchCommitObservation(repo, entry, git)));
  const byBranch = new Map(entries.map((entry, index) => [entry.branch, details[index]]));
  const localBranches = entries.map((entry) => branchObservation(entry, byBranch.get(entry.branch)));
  const nonCurrentBranches = entries.filter((entry) => entry?.current !== true)
    .map((entry) => branchObservation(entry, byBranch.get(entry.branch)));
  const truncated = branches.length > MAX_BRANCH_OBSERVATIONS;
  return {
    localBranches,
    nonCurrentBranches,
    branchInventory: {
      complete: inventory.complete === true && !truncated && !details.some((entry) => entry.commitsTruncated === true),
      truncated,
      commitsTruncated: details.some((entry) => entry.commitsTruncated === true),
      totalCount: branches.length,
      errors: Array.isArray(inventory.errors) ? inventory.errors.map((value) => boundedText(value, MAX_PATH_LENGTH)).sort() : [],
    },
  };
}

export function observeDirtyInventory(git) {
  const changes = Array.isArray(git?.changes) ? git.changes : [];
  const dirtyPaths = changes
    .map(dirtyPathObservation)
    .sort((left, right) => `${left.path}\0${left.status}`.localeCompare(`${right.path}\0${right.status}`));
  return {
    dirtySummary: summarizeDirtyChanges(changes),
    dirtyPaths: dirtyPaths.slice(0, MAX_DIRTY_PATH_OBSERVATIONS),
    dirtyPathsTruncated: dirtyPaths.length > MAX_DIRTY_PATH_OBSERVATIONS,
  };
}

export function deviceCommitObservationStatus(git, commits, branchInventory) {
  if (!git?.head) return { status: 'blocked', reason: 'authority clone has no committed HEAD' };
  if (git.detached) return { status: 'blocked', reason: 'authority clone HEAD is detached; local commits cannot be assigned to a device branch' };
  // Remote URLs are read through the branch upstream, so a local-only task
  // branch has no remote to judge; report the missing upstream, not a topology fault.
  if (!git.upstream) return { status: 'deferred-no-upstream', reason: 'authority clone has no upstream; local commits cannot be classified against a shared authority' };
  if (git.remoteTopologyValid === false) return { status: 'blocked', reason: 'authority clone remote topology is invalid or ambiguous' };
  if (!git.upstreamSha) return { status: 'blocked', reason: 'authority clone upstream commit could not be resolved' };
  if (!commits.ok) return { status: 'blocked', reason: `authority clone local commit log could not be read${commits.error ? `: ${commits.error}` : ''}` };
  if (git.dirty && git.ahead > 0 && git.behind > 0) {
    return { status: 'deferred-dirty-diverged', reason: 'authority clone is dirty and diverged; preserve bytes and history for explicit review' };
  }
  if (git.dirty) return { status: 'deferred-dirty', reason: 'authority clone has uncommitted changes; no commit integration is attempted' };
  if (git.ahead > 0 && git.behind > 0) {
    return { status: 'deferred-diverged', reason: 'authority clone has local commits and newer upstream commits; no automatic merge is attempted' };
  }
  if (git.ahead > 0) {
    return { status: commits.commits.length ? 'pending-review' : 'deferred-ahead', reason: 'authority clone has unpublished local commits; review and publish explicitly' };
  }
  if (git.behind > 0) return { status: 'deferred-remote-ahead', reason: 'authority clone is behind its recorded upstream; fast-forward remains an explicit authority operation' };
  if (branchInventory.branchInventory.complete !== true) {
    return { status: 'deferred-inventory', reason: 'authority branch/worktree inventory is incomplete; a synchronized current branch does not prove the device settled' };
  }
  if (git.coordinationInventory?.dirtyLinkedWorktreeCount > 0 || git.coordinationInventory?.activeOperationCount > 0) {
    return { status: 'deferred-worktrees', reason: 'authority clone has dirty linked worktrees or active Git operations; preserve and review those lanes' };
  }
  if (git.coordinationInventory?.stashCount > 0) {
    return { status: 'deferred-stashes', reason: 'authority clone retains stashed changes; attended disposition remains' };
  }
  if (branchInventory.nonCurrentBranches.length > 0) {
    return { status: 'deferred-branches', reason: 'authority clone retains noncurrent local branches; attended review or cleanup remains before claiming the device settled' };
  }
  return { status: 'current', reason: 'no local commits are ahead of the recorded upstream' };
}

export function parseCommitLog(raw) {
  const commits = [];
  for (const line of String(raw || '').split(/\r?\n/)) {
    const match = /^([0-9a-f]{40,64})\t([^\t]*)\t([^\t]*)\t(.*)$/i.exec(line);
    if (!match) continue;
    commits.push({
      sha: match[1].toLowerCase(),
      parents: match[2].split(' ').filter((value) => SHA_PATTERN.test(value)).map((value) => value.toLowerCase()),
      committedAt: match[3],
      subject: match[4].slice(0, MAX_SUBJECT_LENGTH),
    });
  }
  return commits;
}

