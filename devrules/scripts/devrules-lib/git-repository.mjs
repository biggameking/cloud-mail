import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readProjectActivity } from '../../hooks/project-activity-core.mjs';

import {
  cleanupGitAppleDoubleArtifacts,
  removeUntrackedActionAppleDoubleArtifacts,
} from './apple-double.mjs';
import { mergeProxyEnvironment, systemProxyEnvironment } from './system-proxy.mjs';
import { captureGitProcess } from './git-process.mjs';

const DEFAULT_LOCAL_GIT_TIMEOUT_MS = 2 * 60_000;
const DEFAULT_FETCH_TIMEOUT_MS = 5 * 60_000;
let cachedSystemProxyEnvironment;

function defaultSystemProxyEnvironment() {
  if (cachedSystemProxyEnvironment === undefined) cachedSystemProxyEnvironment = systemProxyEnvironment();
  return cachedSystemProxyEnvironment;
}

export function resolveGitEnvironment(baseEnvironment = process.env, overrides = {}, proxy = defaultSystemProxyEnvironment()) {
  return {
    ...mergeProxyEnvironment(baseEnvironment, proxy),
    ...overrides,
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_GRAFT_FILE: os.devNull,
  };
}

async function execGit(repoPath, args, options) {
  const result = await captureGitProcess(repoPath, args, {
    env: resolveGitEnvironment(process.env, options.env),
    timeout: Number(options.timeout || DEFAULT_LOCAL_GIT_TIMEOUT_MS),
    maxBuffer: 8 * 1024 * 1024,
  });
  const stdout = result.stdout.toString('utf8');
  const stderr = result.stderr.toString('utf8');
  if (result.error || result.code !== 0) {
    const error = result.error || Object.assign(new Error(
      result.signal ? `git terminated by ${result.signal}` : `git exited with code ${result.code}`,
    ), { code: result.code });
    error.stdout = stdout;
    error.stderr = error.code === 'ETIMEDOUT' ? error.message : stderr;
    throw error;
  }
  return { stdout, stderr };
}

export async function runGit(repoPath, args, options = {}) {
  try {
    const result = await execGit(repoPath, args, options);
    return {
      ok: true,
      stdout: options.trimOutput === false ? result.stdout : result.stdout.trim(),
      stderr: result.stderr.trim(),
      code: 0,
    };
  } catch (error) {
    const result = {
      ok: false,
      stdout: options.trimOutput === false ? String(error?.stdout || '') : String(error?.stdout || '').trim(),
      stderr: String(error?.stderr || error?.message || '').trim(),
      code: Number.isInteger(error?.code) ? error.code : 1,
    };
    if (options.allowFailure) return result;
    throw new Error(`git ${args.join(' ')} failed in ${repoPath}: ${result.stderr || result.stdout}`);
  }
}

export async function isExactGitWorktree(repoPath) {
  const topLevel = await runGit(repoPath, ['rev-parse', '--show-toplevel'], { allowFailure: true });
  if (!topLevel.ok || !topLevel.stdout) return false;
  const [gitRoot, requestedRoot] = await Promise.all([
    fs.realpath(topLevel.stdout).catch(() => path.resolve(topLevel.stdout)),
    fs.realpath(repoPath).catch(() => path.resolve(repoPath)),
  ]);
  return gitRoot === requestedRoot;
}

export async function readGitBlobs(repoPath, objectIds, options = {}) {
  const ids = [...new Set(objectIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const result = await captureGitProcess(repoPath, ['cat-file', '--batch'], {
    env: resolveGitEnvironment(process.env),
    timeout: Number(options.timeout || DEFAULT_LOCAL_GIT_TIMEOUT_MS),
    input: `${ids.join('\n')}\n`,
  });
  if (result.error || result.code !== 0) {
    const detail = result.error?.message || result.stderr.toString('utf8').trim();
    throw new Error(`git cat-file --batch failed in ${repoPath}: ${detail}`);
  }
  const output = result.stdout;
  const blobs = new Map();
  let offset = 0;
  for (const requested of ids) {
    const lineEnd = output.indexOf(0x0a, offset);
    if (lineEnd < 0) throw new Error(`missing cat-file header for ${requested}`);
    const header = output.subarray(offset, lineEnd).toString('utf8');
    const match = /^([0-9a-f]+) blob (\d+)$/.exec(header);
    if (!match) throw new Error(`unexpected cat-file header for ${requested}: ${header}`);
    const size = Number(match[2]);
    const contentStart = lineEnd + 1;
    const contentEnd = contentStart + size;
    if (!Number.isSafeInteger(size) || contentEnd >= output.length || output[contentEnd] !== 0x0a) {
      throw new Error(`invalid cat-file body for ${requested}`);
    }
    blobs.set(requested, output.subarray(contentStart, contentEnd));
    offset = contentEnd + 1;
  }
  return blobs;
}

export function sanitizeRemoteUrl(remoteUrl) {
  const value = String(remoteUrl || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    parsed.username = '';
    parsed.password = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return value.replace(/^(https?:\/\/)[^/@]+@/i, '$1');
  }
}

export function parseGitHubRemote(remoteUrl) {
  const value = String(remoteUrl || '').trim();
  if (!value) return null;
  let repositoryPath = '';
  try {
    const parsed = new URL(value);
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    repositoryPath = parsed.pathname;
  } catch {
    const scpMatch = /^(?:[^@]+@)?github\.com:(.+)$/i.exec(value);
    if (!scpMatch) return null;
    repositoryPath = scpMatch[1];
  }
  const parts = repositoryPath.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '').split('/');
  if (parts.length !== 2 || parts.some((part) => !part)) return null;
  const [owner, repository] = parts;
  return { host: 'github.com', owner, repository, nameWithOwner: `${owner}/${repository}` };
}

export function assessGitHubRepositoryRegistration(status, options = {}) {
  const reasons = [];
  if (!status || status.unborn) reasons.push('repository has no commits');
  if (!status || status.detached || !status.branch) reasons.push('HEAD is not on a named branch');
  if (status?.upstream && !status.upstreamRemote) reasons.push('upstream is not backed by a fetchable Git remote');
  if (status?.upstreamRemote && status.remoteTopologyValid === false) {
    reasons.push(`upstream remote ${status.upstreamRemote} does not resolve to exactly one fetch URL`);
  }
  if (status?.upstream && !status.upstreamSha) reasons.push('upstream commit could not be resolved');
  // Registration binds repository identity for local template writes. A local
  // work branch may have no upstream; publication readiness owns that gate.
  const usesOrigin = !status?.upstream;
  const remote = usesOrigin ? status?.configuredOrigin : status?.remote;
  const remoteTopologyValid = usesOrigin
    ? status?.configuredOriginStatus === 'available' && status?.configuredOriginUrlCount === 1
    : status?.remoteTopologyValid !== false;
  if (usesOrigin && !remoteTopologyValid) reasons.push('origin does not resolve to exactly one fetch URL');
  const github = parseGitHubRemote(remote);
  if (remoteTopologyValid && !github) {
    reasons.push(`${usesOrigin ? 'origin' : 'upstream remote'} is not a GitHub repository`);
  }
  const registered = reasons.length === 0;
  const remoteVerified = status?.fetch?.attempted === true && status.fetch.ok === true;
  const writeReasons = [...reasons];
  if (options.requireRemoteVerification === true && !remoteVerified) {
    writeReasons.push(status?.fetch?.attempted === true
      ? 'GitHub remote verification failed'
      : 'GitHub remote verification was not attempted');
  }
  return {
    schemaVersion: 1,
    registered,
    writeEligible: registered && (options.requireRemoteVerification !== true || remoteVerified),
    remoteVerified,
    github,
    reasons: [...new Set(writeReasons)],
  };
}

export async function inspectGitHubRepositoryRegistration(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  if (!(await isExactGitWorktree(repo))) {
    return {
      schemaVersion: 1,
      repo,
      registered: false,
      writeEligible: false,
      remoteVerified: false,
      github: null,
      reasons: ['path is not the exact Git worktree root'],
      git: null,
    };
  }
  let git = await inspectGitRepository(repo, { fetch: false });
  if (options.verifyRemote === true) {
    const usesOrigin = !git.upstream && git.configuredOriginStatus === 'available'
      && git.configuredOriginUrlCount === 1;
    git = await inspectGitRepository(repo, {
      fetch: true,
      ...(usesOrigin ? { fetchRemote: 'origin', expectedRemote: git.configuredOrigin } : {}),
    });
  }
  return {
    repo,
    ...assessGitHubRepositoryRegistration(git, {
      requireRemoteVerification: options.verifyRemote === true,
    }),
    git,
  };
}

export async function resolveGitDirectory(repoPath) {
  const absolute = await runGit(repoPath, ['rev-parse', '--absolute-git-dir'], { allowFailure: true });
  if (absolute.ok && absolute.stdout) return path.resolve(absolute.stdout);
  const relative = await runGit(repoPath, ['rev-parse', '--git-dir']);
  return path.resolve(repoPath, relative.stdout);
}

async function inspectConfiguredOrigin(repoPath) {
  const remotes = await runGit(repoPath, ['remote'], { allowFailure: true });
  if (!remotes.ok) return { status: 'unavailable', url: '', urlCount: 0 };
  if (!remotes.stdout.split(/\r?\n/).includes('origin')) {
    return { status: 'missing', url: '', urlCount: 0 };
  }

  const result = await runGit(repoPath, ['remote', 'get-url', '--all', 'origin'], { allowFailure: true });
  if (!result.ok) return { status: 'unavailable', url: '', urlCount: 0 };
  const urls = result.stdout.split(/\r?\n/).map(sanitizeRemoteUrl).filter(Boolean);
  if (urls.length !== 1) {
    return {
      status: urls.length > 1 ? 'ambiguous' : 'unavailable',
      url: '',
      urlCount: urls.length,
    };
  }
  return { status: 'available', url: urls[0], urlCount: 1 };
}

function parseStatusEntries(raw) {
  const records = String(raw || '').split('\0');
  const changes = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record) continue;
    const status = record.slice(0, 2);
    const change = { status, path: record.slice(3) };
    if (/[RC]/.test(status)) {
      change.originalPath = records[index + 1] || '';
      index += 1;
    }
    changes.push(change);
  }
  return changes;
}

function parseWorktreeList(raw) {
  const entries = [];
  let current = null;
  for (const line of String(raw || '').split(/\r?\n/)) {
    if (!line) {
      if (current) entries.push(current);
      current = null;
      continue;
    }
    const separator = line.indexOf(' ');
    const key = separator < 0 ? line : line.slice(0, separator);
    const value = separator < 0 ? true : line.slice(separator + 1);
    if (key === 'worktree') current = { path: String(value) };
    else if (current && key === 'HEAD') current.head = String(value);
    else if (current && key === 'branch') current.branch = String(value).replace(/^refs\/heads\//, '');
    else if (current && key === 'detached') current.detached = true;
    else if (current && key === 'locked') current.locked = value === true ? true : String(value);
    else if (current && key === 'prunable') current.prunable = value === true ? true : String(value);
  }
  if (current) entries.push(current);
  return entries;
}

async function existingOperationNames(gitDirectory) {
  const markers = [
    ['merge', 'MERGE_HEAD'],
    ['cherry-pick', 'CHERRY_PICK_HEAD'],
    ['revert', 'REVERT_HEAD'],
    ['rebase-merge', 'rebase-merge'],
    ['rebase-apply', 'rebase-apply'],
    ['bisect', 'BISECT_START'],
    ['sequencer', 'sequencer'],
  ];
  const observed = await Promise.all(markers.map(async ([name, marker]) => {
    try {
      await fs.lstat(path.join(gitDirectory, marker));
      return name;
    } catch {
      return '';
    }
  }));
  return observed.filter(Boolean);
}

function coordinationInventoryDigest(value) {
  const stable = {
    worktrees: value.worktrees.map(({ path: worktreePath, ...entry }) => ({
      ...entry,
      pathDigest: `sha256:${createHash('sha256').update(worktreePath).digest('hex')}`,
    })),
    stashes: value.stashes,
    branches: value.branches,
    errors: value.errors,
  };
  return `sha256:${createHash('sha256').update(JSON.stringify(stable)).digest('hex')}`;
}

export async function inspectGitCoordinationInventory(repoPath) {
  const repo = path.resolve(repoPath);
  const errors = [];
  const topLevelResult = await runGit(repo, ['rev-parse', '--show-toplevel'], { allowFailure: true });
  const worktreeResult = await runGit(repo, ['worktree', 'list', '--porcelain'], { allowFailure: true });
  const stashResult = await runGit(repo, ['stash', 'list', '--format=%gd%x00%H%x00%ct'], { allowFailure: true });
  const branchResult = await runGit(repo, [
    'for-each-ref',
    '--format=%(refname:short)%00%(objectname)%00%(upstream:short)',
    'refs/heads',
  ], { allowFailure: true });
  if (!topLevelResult.ok) errors.push('worktree-root-unavailable');
  if (!worktreeResult.ok) errors.push('worktree-inventory-unavailable');
  if (!stashResult.ok) errors.push('stash-inventory-unavailable');
  if (!branchResult.ok) errors.push('branch-inventory-unavailable');

  const requestedRoot = path.resolve(topLevelResult.stdout || repo);
  const requestedRealPath = await fs.realpath(requestedRoot).catch(() => requestedRoot);
  const listedWorktrees = await Promise.all(parseWorktreeList(worktreeResult.stdout).map(async (entry) => {
    const listedPath = path.resolve(entry.path);
    const realPath = await fs.realpath(listedPath).catch(() => listedPath);
    return { ...entry, path: realPath };
  }));
  const currentGitDirectoryResult = await runGit(repo, ['rev-parse', '--absolute-git-dir'], { allowFailure: true });
  const currentGitDirectoryRealPath = currentGitDirectoryResult.ok
    ? await fs.realpath(currentGitDirectoryResult.stdout).catch(() => path.resolve(currentGitDirectoryResult.stdout))
    : '';
  const currentWorktreeListed = listedWorktrees.some((entry) => entry.path === requestedRealPath);
  const normalizedWorktrees = listedWorktrees.map((entry) => ({
    ...entry,
    path: !currentWorktreeListed && currentGitDirectoryRealPath && entry.path === currentGitDirectoryRealPath
      ? requestedRealPath
      : entry.path,
  }));
  const worktrees = await Promise.all(normalizedWorktrees.map(async (entry) => {
    const worktreeRealPath = entry.path;
    const [status, gitDirectory] = await Promise.all([
      runGit(worktreeRealPath, ['status', '--porcelain=v1', '-z'], { allowFailure: true, trimOutput: false }),
      runGit(worktreeRealPath, ['rev-parse', '--absolute-git-dir'], { allowFailure: true }),
    ]);
    if (!status.ok) errors.push('linked-worktree-status-unavailable');
    if (!gitDirectory.ok) errors.push('linked-worktree-git-directory-unavailable');
    const changes = status.ok ? parseStatusEntries(status.stdout) : [];
    const operations = gitDirectory.ok ? await existingOperationNames(gitDirectory.stdout) : [];
    return {
      path: worktreeRealPath,
      current: worktreeRealPath === requestedRealPath,
      head: entry.head || '',
      branch: entry.branch || '',
      detached: entry.detached === true,
      locked: Boolean(entry.locked),
      prunable: Boolean(entry.prunable),
      dirty: changes.length > 0,
      dirtyCount: changes.length,
      operations,
    };
  }));

  const stashes = String(stashResult.stdout || '').split(/\r?\n/).filter(Boolean).map((line) => {
    const [ref = '', sha = '', createdAt = ''] = line.split('\0');
    return { ref, sha, createdAtEpoch: Number(createdAt) || 0 };
  });

  const branchRows = String(branchResult.stdout || '').split(/\r?\n/).filter(Boolean).map((line) => {
    const [branch = '', sha = '', upstream = ''] = line.split('\0');
    return { branch, sha, upstream };
  });
  const branches = await Promise.all(branchRows.map(async (entry) => {
    let ahead = 0;
    let behind = 0;
    let upstreamSha = '';
    if (entry.upstream) {
      const [counts, sha] = await Promise.all([
        runGit(repo, ['rev-list', '--left-right', '--count', `${entry.sha}...${entry.upstream}`], { allowFailure: true }),
        runGit(repo, ['rev-parse', entry.upstream], { allowFailure: true }),
      ]);
      if (counts.ok) {
        const [left, right] = counts.stdout.split(/\s+/).map(Number);
        ahead = Number.isFinite(left) ? left : 0;
        behind = Number.isFinite(right) ? right : 0;
      } else {
        errors.push('branch-divergence-unavailable');
      }
      upstreamSha = sha.ok ? sha.stdout : '';
      if (!sha.ok) errors.push('branch-upstream-sha-unavailable');
    }
    const remoteContains = await runGit(repo, [
      'branch', '-r', '--contains', entry.sha, '--format=%(refname:short)',
    ], { allowFailure: true });
    if (!remoteContains.ok) errors.push('branch-remote-reachability-unavailable');
    const checkedOut = worktrees.find((worktree) => worktree.branch === entry.branch);
    return {
      branch: entry.branch,
      sha: entry.sha,
      upstream: entry.upstream,
      upstreamSha,
      ahead,
      behind,
      remoteReachable: remoteContains.ok && Boolean(remoteContains.stdout.trim()),
      checkedOutWorktree: checkedOut?.path || '',
      current: checkedOut?.current === true,
    };
  }));

  const uniqueErrors = [...new Set(errors)].sort();
  const inventory = {
    schemaVersion: 1,
    complete: uniqueErrors.length === 0,
    worktrees,
    stashes,
    branches,
    errors: uniqueErrors,
    dirtyLinkedWorktreeCount: worktrees.filter((entry) => !entry.current && entry.dirty).length,
    activeOperationCount: worktrees.reduce((total, entry) => total + entry.operations.length, 0),
    unpublishedBranchCount: branches.filter((entry) => !entry.current && (
      entry.ahead > 0 || (!entry.upstream && !entry.remoteReachable)
    )).length,
    stashCount: stashes.length,
  };
  return { ...inventory, inventoryDigest: coordinationInventoryDigest(inventory) };
}

function classifyRepository(result) {
  const reasons = [];
  const actions = [];
  const advisories = [];

  if (!result.fetch.ok && result.fetch.attempted) {
    reasons.push('fetch failed; remote state is not trustworthy');
    actions.push('fix authentication/network and rerun with --fetch');
  }
  if (result.unborn) {
    reasons.push('repository has no commits');
    actions.push('create and commit the initial repository state before synchronization');
  }
  if (result.detached) {
    reasons.push('HEAD is detached');
    actions.push('checkout a named branch');
  }
  if (!result.upstream) {
    reasons.push('branch has no upstream');
    actions.push('set an upstream branch before cross-device work');
  }
  if (result.upstream && !result.upstreamRemote) {
    reasons.push('upstream is not backed by a fetchable Git remote');
    actions.push('configure the branch upstream on one explicit remote');
  }
  if (result.upstreamRemote && !result.remoteTopologyValid) {
    reasons.push(`upstream remote ${result.upstreamRemote} does not resolve to exactly one fetch URL`);
    actions.push('remove ambiguous fetch URL configuration before synchronization');
  }
  if (result.requireFullHistory && result.shallow !== false) {
    reasons.push('complete repository history is required but unavailable or shallow');
    actions.push('verify and obtain complete history from the intended source before equivalent clone delivery');
  }
  if (result.remoteIdentityMatches === false) {
    reasons.push('configured fetch destination does not match the expected remote');
    actions.push('verify the intended source and configure its exact fetch URL before handoff');
  }
  if (result.dirty) {
    reasons.push(`worktree has ${result.dirtyCount} uncommitted path(s)`);
    actions.push('classify and preserve each change; continue authorized path-scoped local work or commits; do not create a branch or use stash for handoff; resolve this checkout before remote sync or handoff and run repo publish-readiness for push eligibility');
  }
  if (result.ahead > 0 && result.behind > 0) {
    reasons.push(`branch diverged: ahead ${result.ahead}, behind ${result.behind}`);
    actions.push('resolve with an explicit rebase or merge; never reset/force automatically');
  } else if (result.behind > 0) {
    reasons.push(`branch is behind upstream by ${result.behind}`);
    actions.push('update with git pull --ff-only');
  } else if (result.ahead > 0) {
    reasons.push(`branch has ${result.ahead} unpushed commit(s)`);
    actions.push('push and verify the remote SHA before handoff');
  }
  if (result.expectedSha && result.head !== result.expectedSha) {
    reasons.push(`HEAD ${result.head} does not match expected handoff SHA ${result.expectedSha}`);
    actions.push('fetch and checkout the exact handed-off commit before editing');
  }
  const coordination = result.coordinationInventory;
  if (coordination?.complete === false) {
    reasons.push(`hidden Git state inventory is incomplete: ${coordination.errors.join(', ')}`);
    actions.push('repair local Git metadata visibility before handoff or publication');
  }
  if (coordination?.activeOperationCount > 0) {
    reasons.push(`${coordination.activeOperationCount} unfinished Git operation(s) exist across linked worktrees`);
    actions.push('finish or explicitly abort each known Git operation before handoff or publication');
  }
  if (coordination?.dirtyLinkedWorktreeCount > 0) {
    reasons.push(`${coordination.dirtyLinkedWorktreeCount} other linked worktree(s) contain uncommitted changes`);
    actions.push('preserve and identify the owner of each dirty linked worktree; this preflight blocks handoff, not independent local work; assess push eligibility with repo publish-readiness');
  }
  if (coordination?.unpublishedBranchCount > 0) {
    reasons.push(`${coordination.unpublishedBranchCount} non-current branch(es) contain commits not reachable from fetched remotes`);
    actions.push('merge, push, or deliberately retain each unpublished branch with an explicit carry-over record');
  }
  if (coordination?.stashCount > 0) {
    advisories.push(`${coordination.stashCount} preserved stash entr${coordination.stashCount === 1 ? 'y' : 'ies'} remain outside the current worktree`);
    actions.push('carry the stash inventory digest forward; do not drop preserved stashes implicitly');
  }

  const hardBlocked = result.unborn
    || result.detached
    || !result.upstream
    || !result.upstreamRemote
    || !result.remoteTopologyValid
    || result.remoteIdentityMatches === false
    || (result.requireFullHistory && result.shallow !== false)
    || result.dirty
    || result.behind > 0
    || (result.fetch.attempted && !result.fetch.ok)
    || (result.expectedSha && result.head !== result.expectedSha)
    || coordination?.complete === false
    || coordination?.activeOperationCount > 0
    || coordination?.dirtyLinkedWorktreeCount > 0
    || coordination?.unpublishedBranchCount > 0;
  const state = hardBlocked ? 'blocked' : result.ahead > 0 ? 'handoff-required' : 'ready';
  if (!result.fetch.attempted) actions.push('rerun with --fetch before relying on remote equality');
  const topology = result.topology || {};
  if (topology.primaryWorktree === true && topology.defaultBranch && !result.detached && result.branch && !topology.onDefaultBranch) {
    advisories.push(`primary worktree is on ${result.branch}, not the default branch ${topology.defaultBranch}; keep it on the default branch and move this lane to a linked worktree when its task is idle (rules/git-topology-minimization.md)`);
  }
  const mergedLanes = (topology.lanes || []).filter((lane) => lane.merged && !lane.inPrimaryWorktree).map((lane) => lane.branch);
  if (mergedLanes.length) {
    advisories.push(`${mergedLanes.length} lane(s) already merged into ${topology.defaultBranch} (${mergedLanes.slice(0, 5).join(', ')}); remove them with devrules repo tidy-lanes --repo . --apply`);
  }
  return { state, ready: state === 'ready', reasons, advisories, actions: [...new Set(actions)] };
}

// The primary worktree must stay on the default branch so the default branch
// stays available to every task on this device (rules/git-topology-minimization.md).
async function inspectWorktreeTopology(repo, branch) {
  const [gitDirectory, commonDirectory, originHead] = await Promise.all([
    runGit(repo, ['rev-parse', '--absolute-git-dir'], { allowFailure: true }),
    runGit(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir'], { allowFailure: true }),
    runGit(repo, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { allowFailure: true }),
  ]);
  let defaultBranch = originHead.ok ? originHead.stdout.replace(/^origin\//, '') : '';
  if (!defaultBranch) {
    for (const candidate of ['main', 'master']) {
      const exists = await runGit(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${candidate}`], { allowFailure: true });
      if (exists.ok) { defaultBranch = candidate; break; }
    }
  }
  const primaryWorktree = gitDirectory.ok && commonDirectory.ok
    ? path.resolve(gitDirectory.stdout) === path.resolve(commonDirectory.stdout)
    : null;
  return {
    primaryWorktree,
    defaultBranch,
    onDefaultBranch: Boolean(defaultBranch) && branch === defaultBranch,
    lanes: defaultBranch ? await inspectLanes(repo, defaultBranch) : [],
  };
}

// Every local branch other than the default is a lane. A merged lane (no
// commits outside the fetched default branch) is removed at commit/push
// closeout; an unmerged lane is integrated or deliberately kept.
const MAX_LANES_INSPECTED = 50;
const LANE_IDLE_BEFORE_REMOVAL_MS = 24 * 60 * 60 * 1000;

// Most recent use of a lane folder: its HEAD log (lane creation, commits,
// checkouts and resets write it) and the host activity record for that
// folder. The index is not used: read-only status checks, including this
// module's own inventory, refresh it. Uncommitted edits are caught separately.
async function laneLastUsedMs(worktree, options = {}) {
  const stamps = [];
  const gitDirectory = await runGit(worktree, ['rev-parse', '--absolute-git-dir'], { allowFailure: true });
  if (gitDirectory.ok) {
    try { stamps.push((await fs.stat(path.join(gitDirectory.stdout, 'logs', 'HEAD'))).mtimeMs); } catch { /* no reflog */ }
  }
  const activity = readProjectActivity(worktree, options.activityOptions || {});
  const recorded = Date.parse(activity?.lastInteractionAt || '');
  if (Number.isFinite(recorded)) stamps.push(recorded);
  return stamps.length ? Math.max(...stamps) : null;
}
async function worktreeBranches(repo) {
  const listed = await runGit(repo, ['worktree', 'list', '--porcelain'], { allowFailure: true });
  const byBranch = new Map();
  if (!listed.ok) return byBranch;
  let current = null;
  for (const line of listed.stdout.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) current = { path: line.slice('worktree '.length) };
    else if (line.startsWith('branch refs/heads/') && current) byBranch.set(line.slice('branch refs/heads/'.length), current.path);
  }
  return byBranch;
}

async function inspectLanes(repo, defaultBranch) {
  const base = `refs/remotes/origin/${defaultBranch}`;
  const baseExists = await runGit(repo, ['rev-parse', '--verify', '--quiet', base], { allowFailure: true });
  if (!baseExists.ok) return [];
  const refs = await runGit(repo, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], { allowFailure: true });
  if (!refs.ok) return [];
  const lanes = [];
  const checkedOut = await worktreeBranches(repo);
  const primary = await runGit(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir'], { allowFailure: true });
  const primaryPath = primary.ok ? path.dirname(primary.stdout) : '';
  for (const name of refs.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, MAX_LANES_INSPECTED)) {
    if (name === defaultBranch) continue;
    const count = await runGit(repo, ['rev-list', '--count', `${base}..refs/heads/${name}`], { allowFailure: true });
    if (!count.ok) continue;
    const worktree = checkedOut.get(name) || '';
    lanes.push({
      branch: name,
      commitsNotInDefault: Number(count.stdout) || 0,
      merged: Number(count.stdout) === 0,
      worktree,
      inPrimaryWorktree: Boolean(worktree) && path.resolve(worktree) === path.resolve(primaryPath),
    });
  }
  return lanes;
}

// Remove lanes whose commits are all in the fetched default branch: the
// linked worktree first (non-force, so Git refuses one with uncommitted or
// untracked work), then the branch (non-force delete). Unmerged lanes and a
// branch checked out in the primary worktree are reported, never touched.
export async function tidyMergedLanes(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const state = await inspectGitRepository(repo, { fetch: options.fetch === true });
  const lanes = state.topology?.lanes || [];
  const results = [];
  for (const lane of lanes) {
    if (!lane.merged) { results.push({ branch: lane.branch, action: 'keep', reason: `${lane.commitsNotInDefault} commit(s) not in ${state.topology.defaultBranch}; integrate it or keep it deliberately` }); continue; }
    if (lane.inPrimaryWorktree) { results.push({ branch: lane.branch, action: 'keep', reason: 'checked out in the primary worktree; switch the primary worktree back to the default branch when no task uses it' }); continue; }
    if (lane.worktree) {
      // A lane created moments ago has no commits yet and looks merged. Keep it
      // while its folder shows recent Git or host activity, or holds any
      // uncommitted or untracked work.
      const lastUsed = await laneLastUsedMs(lane.worktree, options);
      if (lastUsed !== null && Date.now() - lastUsed < LANE_IDLE_BEFORE_REMOVAL_MS) {
        results.push({ branch: lane.branch, action: 'keep', reason: `${lane.worktree} was used within the last ${LANE_IDLE_BEFORE_REMOVAL_MS / 3_600_000} hours` });
        continue;
      }
      const status = await runGit(lane.worktree, ['status', '--porcelain', '--untracked-files=normal'], { allowFailure: true });
      if (!status.ok || status.stdout.trim()) {
        results.push({ branch: lane.branch, action: 'keep', reason: `${lane.worktree} has uncommitted or untracked work` });
        continue;
      }
    }
    if (!options.apply) { results.push({ branch: lane.branch, action: 'remove', worktree: lane.worktree, applied: false }); continue; }
    if (lane.worktree) {
      const removed = await runGit(repo, ['worktree', 'remove', lane.worktree], { allowFailure: true });
      if (!removed.ok) { results.push({ branch: lane.branch, action: 'keep', reason: `worktree ${lane.worktree} was not removed: ${String(removed.stderr || '').trim().split('\n').pop()}` }); continue; }
    }
    const deleted = await runGit(repo, ['branch', '-d', lane.branch], { allowFailure: true });
    results.push(deleted.ok
      ? { branch: lane.branch, action: 'removed', worktree: lane.worktree, applied: true }
      : { branch: lane.branch, action: 'keep', reason: String(deleted.stderr || '').trim().split('\n').pop() });
  }
  return {
    schemaVersion: 1,
    repo,
    defaultBranch: state.topology?.defaultBranch || '',
    apply: options.apply === true,
    removed: results.filter((entry) => entry.action === 'removed').map((entry) => entry.branch),
    pending: results.filter((entry) => entry.action === 'remove').map((entry) => entry.branch),
    kept: results.filter((entry) => entry.action === 'keep'),
    results,
  };
}

export async function inspectGitRepository(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  let appleDoubleRemoved = 0;
  const inside = await runGit(repo, ['rev-parse', '--is-inside-work-tree'], { allowFailure: true });
  if (!inside.ok || inside.stdout !== 'true') {
    return {
      schemaVersion: 1,
      repo,
      state: 'blocked',
      ready: false,
      reasons: ['not a Git working tree'],
      actions: ['clone or initialize the repository before synchronization'],
    };
  }
  let gitDirectories = [];
  if (options.cleanupAppleDouble === true) {
    if (!(await isExactGitWorktree(repo))) throw new Error('AppleDouble cleanup requires the exact verified Git worktree root');
    const trackedWorktreeEntry = await runGit(repo, ['ls-files', '-z', '--', '._.git'], { trimOutput: false });
    const trackedWorktreePaths = String(trackedWorktreeEntry.stdout || '').split('\0').filter(Boolean);
    appleDoubleRemoved += (await removeUntrackedActionAppleDoubleArtifacts(
      repo,
      ['._.git'],
      trackedWorktreePaths,
      options,
    )).removedCount;
    const [worktreeGitDirectory, commonGitDirectory] = await Promise.all([
      runGit(repo, ['rev-parse', '--absolute-git-dir']),
      runGit(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']),
    ]);
    gitDirectories = [...new Set([worktreeGitDirectory.stdout, commonGitDirectory.stdout])];
    for (const gitDirectory of gitDirectories) {
      appleDoubleRemoved += (await cleanupGitAppleDoubleArtifacts(gitDirectory, options)).removedCount;
    }
  }

  const [initialBranch, initialUpstream] = await Promise.all([
    runGit(repo, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFailure: true }),
    runGit(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], { allowFailure: true }),
  ]);
  const initialBranchName = initialBranch.ok ? initialBranch.stdout : '';
  const upstreamRemoteResult = initialBranchName
    ? await runGit(repo, ['config', '--get', `branch.${initialBranchName}.remote`], { allowFailure: true })
    : { ok: false, stdout: '' };
  const upstreamRemote = upstreamRemoteResult.ok && upstreamRemoteResult.stdout !== '.'
    ? upstreamRemoteResult.stdout
    : '';
  const fetchRemoteOverride = String(options.fetchRemote || '').trim();
  const fetchRemote = fetchRemoteOverride || upstreamRemote;
  const expectedRemote = String(options.expectedRemote || '').trim();
  const configuredRemote = expectedRemote && fetchRemote
    ? await runGit(repo, ['remote', 'get-url', '--all', fetchRemote], { allowFailure: true })
    : null;
  const observedUrls = configuredRemote?.ok ? configuredRemote.stdout.split(/\r?\n/).filter(Boolean) : [];
  const remoteIdentityMatches = !expectedRemote || (observedUrls.length === 1
    && observedUrls[0] === expectedRemote);
  const fetch = { attempted: options.fetch === true, ok: true, remote: fetchRemote, error: '' };
  if (fetch.attempted) {
    if (!remoteIdentityMatches) {
      fetch.attempted = false;
      fetch.ok = false;
      fetch.error = 'expected remote mismatch; fetch was not dispatched';
    } else if ((!initialUpstream.ok && !fetchRemoteOverride) || !fetchRemote) {
      fetch.ok = false;
      fetch.error = 'cannot fetch safely because the current branch has no fetchable upstream remote';
    } else {
      const fetched = await runGit(repo, ['-c', 'credential.interactive=never', 'fetch', '--prune', '--tags', '--', fetchRemote], {
        allowFailure: true,
        timeout: options.fetchTimeout || DEFAULT_FETCH_TIMEOUT_MS,
        env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes',
          COPYFILE_DISABLE: '1', COPY_EXTENDED_ATTRIBUTES_DISABLE: '1' },
      });
      fetch.ok = fetched.ok;
      fetch.error = fetched.ok ? '' : fetched.stderr || fetched.stdout;
      if (options.cleanupAppleDouble === true) {
        for (const gitDirectory of gitDirectories) {
          appleDoubleRemoved += (await cleanupGitAppleDoubleArtifacts(gitDirectory, options)).removedCount;
        }
      }
    }
  }

  const [headResult, branchResult, upstreamResult, statusResult, remoteResult, shallowResult] = await Promise.all([
    runGit(repo, ['rev-parse', 'HEAD'], { allowFailure: true }),
    runGit(repo, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFailure: true }),
    runGit(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], { allowFailure: true }),
    runGit(repo, ['status', '--porcelain=v1', '-z'], { trimOutput: false }),
    fetchRemote
      ? runGit(repo, ['config', '--get-all', `remote.${fetchRemote}.url`], { allowFailure: true })
      : Promise.resolve({ ok: false, stdout: '' }),
    runGit(repo, ['rev-parse', '--is-shallow-repository'], { allowFailure: true }),
  ]);

  const upstream = upstreamResult.ok ? upstreamResult.stdout : '';
  let ahead = 0;
  let behind = 0;
  let upstreamSha = '';
  if (upstream) {
    const [counts, sha] = await Promise.all([
      runGit(repo, ['rev-list', '--left-right', '--count', `HEAD...${upstream}`], { allowFailure: true }),
      runGit(repo, ['rev-parse', upstream], { allowFailure: true }),
    ]);
    if (counts.ok) {
      const [left, right] = counts.stdout.split(/\s+/).map(Number);
      ahead = Number.isFinite(left) ? left : 0;
      behind = Number.isFinite(right) ? right : 0;
    }
    upstreamSha = sha.ok ? sha.stdout : '';
  }

  const changes = parseStatusEntries(statusResult.stdout);
  const remoteUrls = remoteResult.ok
    ? remoteResult.stdout.split(/\r?\n/).map(sanitizeRemoteUrl).filter(Boolean)
    : [];
  const configuredOrigin = remoteUrls.length === 1
    ? { status: 'not-needed', url: '', urlCount: 0 }
    : await inspectConfiguredOrigin(repo);
  const coordinationInventory = await inspectGitCoordinationInventory(repo);
  const topology = await inspectWorktreeTopology(repo, branchResult.ok ? branchResult.stdout : '');
  const result = {
    schemaVersion: 1,
    repo,
    branch: branchResult.ok ? branchResult.stdout : '',
    unborn: !headResult.ok || !headResult.stdout,
    detached: !branchResult.ok || !branchResult.stdout,
    head: headResult.ok ? headResult.stdout : '',
    upstream,
    upstreamRemote,
    upstreamSha,
    fetchRemote,
    ahead,
    behind,
    dirty: changes.length > 0,
    dirtyCount: changes.length,
    devrulesDirtyCount: changes.filter((entry) => entry.path === 'devrules' || entry.path.startsWith('devrules/')).length,
    changes,
    configuredOrigin: configuredOrigin.url,
    configuredOriginStatus: configuredOrigin.status,
    configuredOriginUrlCount: configuredOrigin.urlCount,
    remote: remoteUrls.length === 1 ? remoteUrls[0] : '',
    remoteTopologyValid: remoteUrls.length === 1,
    expectedSha: String(options.expectedSha || ''),
    expectedRemote: sanitizeRemoteUrl(expectedRemote),
    remoteIdentityMatches,
    shallow: shallowResult.ok ? shallowResult.stdout === 'true' : null,
    requireFullHistory: options.requireFullHistory === true,
    fetch,
    appleDoubleRemoved,
    coordinationInventory,
    topology,
    checkedAt: new Date().toISOString(),
  };
  return { ...result, ...classifyRepository(result) };
}

export async function createHandoffRecord(repoPath, options = {}) {
  const status = await inspectGitRepository(repoPath, options);
  const reasons = [...(status.reasons || [])];
  if (!status.fetch?.attempted && options.allowStale !== true) {
    reasons.push('handoff requires a successful --fetch to verify the remote SHA');
  }
  const ready = status.ready && (status.fetch?.ok && status.fetch?.attempted || options.allowStale === true);
  return {
    schemaVersion: 1,
    kind: 'devrules-git-handoff',
    ready,
    repo: status.repo,
    remote: status.remote,
    expectedRemote: status.expectedRemote,
    remoteIdentityMatches: status.remoteIdentityMatches,
    shallow: status.shallow,
    branch: status.branch,
    commit: status.head,
    upstream: status.upstream,
    upstreamCommit: status.upstreamSha,
    deviceId: String(options.deviceId || ''),
    clean: !status.dirty,
    verifiedAt: new Date().toISOString(),
    nextDeviceCommand: status.head
      ? `devrules repo preflight --repo <repo> --fetch --expect-sha ${status.head}`
      : '',
    reasons,
    coordinationInventory: status.coordinationInventory,
  };
}
