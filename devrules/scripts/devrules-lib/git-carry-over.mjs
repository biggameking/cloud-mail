import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inspectGitRepository, parseGitHubRemote, runGit } from './git-repository.mjs';
import { fingerprintGitWorktree } from './git-worktree-fingerprint.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const exec = promisify(execFile);
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sha = (value) => /^[a-f0-9]{40,64}$/.test(value || '');

export async function carryOverPath(repo) {
  const result = await runGit(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const directory = path.join(result.stdout, 'devrules');
  let stat;
  try { stat = await fs.lstat(directory); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('unsafe carry-over directory');
  return path.join(directory, 'carry-over.json');
}

export async function readCarryOver(repo) {
  const target = await carryOverPath(repo);
  let stat;
  try { stat = await fs.lstat(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8 * 1024 * 1024) throw new Error('invalid carry-over store');
  const ledger = JSON.parse(await fs.readFile(target, 'utf8'));
  const { checksum, ...payload } = ledger;
  if (ledger.schemaVersion !== 1 || checksum !== digest(payload) || !Array.isArray(ledger.items)) throw new Error('carry-over integrity check failed');
  if (typeof ledger.repository !== 'string' || ledger.items.some((item) => !item || !/^[a-f0-9]{64}$/.test(item.id || '') || typeof item.revision !== 'string' || !Array.isArray(item.history) || !['retain', 'candidate', 'released'].includes(item.disposition))) throw new Error('invalid carry-over item contract');
  return ledger;
}

async function pullRequests(remote, enabled, requestedNumbers = []) {
  const github = parseGitHubRemote(remote);
  if (!enabled || !github) return { status: 'unknown', items: [] };
  try {
    const { stdout } = await exec('gh', ['pr', 'list', '--repo', github.nameWithOwner, '--state', 'open', '--limit', '100',
      '--json', 'number,url,isDraft,state,headRefOid,mergeCommit'], { timeout: 20000, maxBuffer: 1024 * 1024 });
    const items = JSON.parse(stdout);
    if (!Array.isArray(items) || items.some((pr) => !Number.isInteger(pr.number) || typeof pr.isDraft !== 'boolean' || !sha(pr.headRefOid))) {
      throw new Error('invalid PR observation');
    }
    const status = items.length === 100 ? 'partial' : 'verified';
    for (const number of requestedNumbers.filter((number) => !items.some((pr) => String(pr.number) === number))) {
      if (!/^\d+$/.test(number)) throw new Error('invalid recorded PR number');
      const result = await exec('gh', ['pr', 'view', number, '--repo', github.nameWithOwner, '--json', 'number,url,isDraft,state,headRefOid,mergeCommit'], { timeout: 20000, maxBuffer: 1024 * 1024 });
      const pr = JSON.parse(result.stdout);
      if (String(pr.number) !== number || !sha(pr.headRefOid) || typeof pr.isDraft !== 'boolean') throw new Error('invalid requested PR observation');
      items.push(pr);
    }
    return { status, items };
  } catch {
    // Unavailable remote evidence never erases an older entry or grants acceptance.
    return { status: 'unknown', items: [] };
  }
}

export function mergeCarryOver(previous, observation) {
  if (previous && previous.repository !== observation.repository) throw new Error('carry-over repository identity changed');
  const items = new Map((previous?.items || []).map((item) => [item.id, { ...item, observed: false }]));
  for (const entry of observation.items) {
    const prior = items.get(entry.id);
    const same = prior?.revision === entry.revision && prior?.draft === entry.draft && prior?.prState === entry.prState;
    items.set(entry.id, {
      ...entry, observed: true, firstSeen: prior?.firstSeen || observation.checkedAt, lastSeen: observation.checkedAt,
      acceptance: same ? prior.acceptance : 'pending',
      disposition: same ? prior.disposition : 'retain',
      release: same ? prior.release : null,
      targetRelease: same ? prior.targetRelease : 'unassigned',
      reason: same ? prior.reason : 'Preserve until exact content is reviewed; no automatic release.',
      history: [...(prior?.history || []), ...(!same && prior ? [{ revision: prior.revision, disposition: prior.disposition, release: prior.release, at: observation.checkedAt }] : [])],
    });
  }
  return { schemaVersion: 1, repository: observation.repository, checkedAt: observation.checkedAt,
    coverage: observation.coverage, items: [...items.values()].sort((a, b) => a.id.localeCompare(b.id)) };
}

export async function observeCarryOver(repo, options = {}) {
  const state = await inspectGitRepository(repo, { fetch: options.fetch === true });
  if (!state.head || !state.remoteTopologyValid) throw new Error('carry-over requires an exact repository and upstream identity');
  const checkedAt = new Date().toISOString();
  const repository = state.remote;
  const items = [];
  const add = (kind, locator, revision, fields = {}) => items.push({
    id: digest([repository, kind, locator]), kind, locator, revision,
    deviceId: options.deviceId || 'unknown', preservation: 'not-verified', remoteCopy: 'unknown', ...fields,
  });
  for (const worktree of state.coordinationInventory.worktrees) {
    if (worktree.dirty) add('worktree', worktree.path, await fingerprintGitWorktree(worktree.path), { remoteCopy: 'local-only', branch: worktree.branch });
  }
  const defaultRef = await runGit(repo, ['symbolic-ref', '--short', `refs/remotes/${state.upstreamRemote}/HEAD`], { allowFailure: true });
  const defaultBranch = defaultRef.ok ? defaultRef.stdout.slice(state.upstreamRemote.length + 1) : '';
  for (const branch of state.coordinationInventory.branches) {
    if (branch.branch !== defaultBranch || branch.ahead || !branch.remoteReachable || options.trackedBranches?.includes(branch.branch)) {
      const reachable = await runGit(repo, ['for-each-ref', '--contains', branch.sha, '--format=%(refname)', `refs/remotes/${state.upstreamRemote}/`], { allowFailure: true });
      add('branch', branch.branch, branch.sha, {
        remoteCopy: state.fetch.attempted && state.fetch.ok && reachable.ok ? reachable.stdout ? 'verified' : 'local-only' : 'unknown',
      });
    }
  }
  for (const stash of state.coordinationInventory.stashes) add('stash', stash.sha, stash.sha, { remoteCopy: 'local-only' });
  const prs = await (options.readPullRequests || pullRequests)(repository, options.fetch === true, options.requestedNumbers || []);
  for (const pr of prs.items) add('pull-request', String(pr.number), pr.headRefOid, {
    remoteCopy: 'verified', url: pr.url, draft: pr.isDraft, prState: pr.state, mergeCommit: pr.mergeCommit?.oid || '',
  });
  return { repository, checkedAt, items, state, coverage: {
    local: state.coordinationInventory.complete ? 'verified' : 'incomplete',
    remote: state.fetch.attempted && state.fetch.ok ? 'verified' : 'unknown',
    pullRequests: prs.status, otherDevices: 'unknown',
  } };
}

async function verifyRelease(repo, item, tag, state) {
  if (!['branch', 'pull-request'].includes(item.kind)) throw new Error('release needs current exact remote commit evidence');
  if (item.kind === 'pull-request' && (!item.observed || item.remoteCopy !== 'verified')) throw new Error('release needs current exact PR evidence');
  if (item.kind === 'pull-request' && (item.draft !== false || item.prState !== 'MERGED')) throw new Error('Draft or unmerged PR cannot be released');
  if (!/^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(tag || '')) throw new Error('release requires an exact version tag');
  const commit = item.kind === 'pull-request' ? item.mergeCommit : item.revision;
  if (!sha(commit) || !state.fetch?.attempted || !state.fetch.ok) throw new Error('release requires fresh commit evidence');
  const type = await runGit(repo, ['cat-file', '-t', `refs/tags/${tag}`], { allowFailure: true });
  if (type.stdout !== 'tag') throw new Error('release tag must be annotated');
  const tagObject = await runGit(repo, ['rev-parse', `refs/tags/${tag}`]);
  const remoteTag = await runGit(repo, ['-c', 'credential.interactive=never', 'ls-remote', '--refs', state.upstreamRemote, `refs/tags/${tag}`], { timeout: 20000, env: { GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' } });
  if (remoteTag.stdout.split(/\s+/)[0] !== tagObject.stdout) throw new Error('release tag is not verified on upstream');
  const defaultRef = await runGit(repo, ['symbolic-ref', '--short', `refs/remotes/${state.upstreamRemote}/HEAD`]);
  for (const pair of [[commit, `refs/tags/${tag}^{commit}`], [`refs/tags/${tag}^{commit}`, defaultRef.stdout]]) {
    const result = await runGit(repo, ['merge-base', '--is-ancestor', ...pair], { allowFailure: true });
    if (!result.ok) throw new Error('release inclusion is not proven');
  }
  return { tag, commit, tagObject: tagObject.stdout, verifiedAt: new Date().toISOString() };
}

export async function recordCarryOver(repo, options = {}) {
  const target = await carryOverPath(repo);
  const execute = async () => {
    const previous = await readCarryOver(repo);
    const decisions = options.decisions || [];
    if (!Array.isArray(decisions) || decisions.length > 100) throw new Error('decisions must be a bounded array');
    const requestedNumbers = (previous?.items || []).filter((item) => item.kind === 'pull-request' && decisions.some((decision) => decision?.id === item.id)).map((item) => item.locator);
    const trackedBranches = (previous?.items || []).filter((item) => item.kind === 'branch' && item.disposition !== 'released').map((item) => item.locator);
    const observed = await observeCarryOver(repo, { ...options, requestedNumbers, trackedBranches });
    const ledger = mergeCarryOver(previous, observed);
    const seen = new Set();
    for (const decision of decisions) {
      if (!decision || Object.keys(decision).some((key) => !['id', 'revision', 'disposition', 'reason', 'releaseTag', 'targetRelease'].includes(key))) throw new Error('unknown carry-over decision field');
      const item = ledger.items.find((entry) => entry.id === decision.id);
      const historicalBranchRelease = item?.kind === 'branch' && decision.disposition === 'released';
      if (!item || (!item.observed && !historicalBranchRelease) || decision.revision !== item.revision || seen.has(item.id)) throw new Error('decision is stale, duplicate or unknown');
      seen.add(item.id);
      if (!['retain', 'candidate', 'released'].includes(decision.disposition) || typeof decision.reason !== 'string' || !decision.reason.trim()) throw new Error('decision requires disposition and reason');
      if (decision.disposition === 'candidate' && item.kind === 'pull-request' && item.draft !== false) throw new Error('Draft PR must remain retained');
      const targetRelease = decision.disposition === 'candidate' ? decision.targetRelease || 'next-accepted-release' : 'unassigned';
      if (targetRelease !== 'unassigned' && targetRelease !== 'next-accepted-release' && !/^v\d+\.\d+\.\d+$/.test(targetRelease)) throw new Error('invalid target release');
      const unchanged = item.disposition === decision.disposition && item.reason === decision.reason && item.targetRelease === targetRelease && (decision.disposition !== 'released' || item.release?.tag === decision.releaseTag);
      if (decision.disposition === 'released') {
        item.release = await verifyRelease(repo, item, decision.releaseTag, observed.state);
        item.remoteCopy = 'verified';
        item.acceptance = 'release-inclusion-verified';
      } else { item.release = null; item.acceptance = 'pending'; }
      if (!unchanged) item.history.push({ revision: item.revision, disposition: decision.disposition, at: observed.checkedAt, reason: decision.reason });
      item.disposition = decision.disposition;
      item.targetRelease = targetRelease;
      item.reason = decision.reason;
    }
    // Nothing unseen is silently settled; archived observations remain auditable.
    const result = { ...ledger, checksum: digest(ledger) };
    if (options.apply) {
      const fresh = await observeCarryOver(repo, { deviceId: options.deviceId, trackedBranches });
      const localIdentity = (value) => value.items.filter((item) => item.kind !== 'pull-request').map(({ id, revision }) => ({ id, revision })).sort((a, b) => a.id.localeCompare(b.id));
      if (digest(localIdentity(fresh)) !== digest(localIdentity(observed))) throw new Error('local work changed during carry-over review; observe again');
      await atomicWriteFile(target, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
    }
    return { ...result, applied: options.apply === true, outstandingCount: ledger.items.filter((item) => item.disposition !== 'released').length,
      settlement: ledger.items.some((item) => item.disposition !== 'released') ? 'pending' : 'observed-items-settled',
      remoteWriteAttempted: false };
  };
  return options.apply ? withFileLock(`${target}.lock`, execute) : execute();
}
