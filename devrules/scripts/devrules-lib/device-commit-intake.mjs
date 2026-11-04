import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { currentDeviceId } from './device-identity.mjs';
import {
  inspectGitRepository,
  isExactGitWorktree,
  runGit,
  sanitizeRemoteUrl,
} from './git-repository.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { deviceCommitObservationStatus, emptyDirtySummary, observeBranchInventory, observeDirtyInventory, parseCommitLog } from './device-commit-observations.mjs';
import {
  deferredEpisodeStart,
  deferredEscalationThresholds,
  escalationForLedgerEntry,
  summarizeEscalations,
} from './deferred-escalation.mjs';

const LEDGER_KIND = 'devrules-device-commit-ledger';
const LEDGER_SCHEMA_VERSION = 1;
const SKILLS_AUTHORITY_POLICY = path.join('registry', 'skills-bundle-authority.json');
const SHA_PATTERN = /^[0-9a-f]{40,64}$/i;
function environment(options = {}) {
  return options.env || process.env;
}

function homeDirectory(options = {}) {
  const env = environment(options);
  return path.resolve(options.homeDir || env.USERPROFILE || env.HOME || os.homedir());
}

function timestamp(options = {}) {
  return (options.now || (() => new Date()))().toISOString();
}

function normalizeDeviceId(value) {
  const deviceId = String(value || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,79}$/.test(deviceId) ? deviceId : 'unknown-device';
}

export function defaultDeviceCommitLedgerPath(options = {}) {
  const env = environment(options);
  return path.resolve(
    options.ledgerPath
      || options.deviceCommitLedgerPath
      || env.DEVRULES_DEVICE_COMMIT_LEDGER
      || path.join(homeDirectory(options), '.config', 'devrules', 'device-commit-ledger.json'),
  );
}

function ledgerLockPath(options = {}) {
  const env = environment(options);
  return path.resolve(
    options.deviceCommitLedgerLockPath
      || options['device-commit-ledger-lock']
      || env.DEVRULES_DEVICE_COMMIT_LEDGER_LOCK
      || `${defaultDeviceCommitLedgerPath(options)}.lock`,
  );
}

function repositoryKey(repo, remote = '') {
  return crypto.createHash('sha256')
    .update(sanitizeRemoteUrl(remote) || path.resolve(repo))
    .digest('hex')
    .slice(0, 20);
}

function normalizeDescriptor(descriptor, index) {
  const rawPath = String(descriptor?.path || '').trim();
  const repo = rawPath ? path.resolve(rawPath) : '';
  if (!repo || repo === path.parse(repo).root) {
    throw new Error(`device commit repository ${index + 1} must have a concrete path`);
  }
  return {
    id: String(descriptor?.id || `repository-${index + 1}`).trim() || `repository-${index + 1}`,
    label: String(descriptor?.label || descriptor?.id || repo).trim() || repo,
    path: repo,
  };
}

async function readPolicy(templateRoot, options = {}) {
  const env = environment(options);
  const explicit = options.skillsBundlePolicyPath
    || options['skills-bundle-policy']
    || env.DEVRULES_SKILLS_BUNDLE_POLICY;
  const policyPath = explicit
    ? path.resolve(String(explicit))
    : path.join(path.resolve(templateRoot), SKILLS_AUTHORITY_POLICY);
  try {
    const value = JSON.parse(await fs.readFile(policyPath, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('policy is not an object');
    if (value.enforcement !== 'required' || value.visibility !== 'private') return { policyPath, policy: null };
    if (typeof value.defaultSourceRelative !== 'string' || !value.defaultSourceRelative.trim()) {
      throw new Error('defaultSourceRelative is missing');
    }
    return { policyPath, policy: value };
  } catch (error) {
    if (error?.code === 'ENOENT' && !explicit) return { policyPath, policy: null };
    return { policyPath, policy: null, issue: `maintained Skill authority policy could not be read: ${error.message}` };
  }
}

function expandRelativeHome(value, options = {}) {
  const home = homeDirectory(options);
  const relative = String(value || '').trim();
  if (relative === '~') return home;
  if (relative.startsWith('~/') || relative.startsWith('~\\')) return path.join(home, relative.slice(2));
  return path.isAbsolute(relative) ? path.resolve(relative) : path.join(home, relative);
}

/**
 * Resolve only the two declared shared authorities. This is deliberately not
 * repository discovery: product repositories and arbitrary workspace clones
 * remain outside the device-commit intake lane.
 */
export async function resolveDeviceCommitRepositories(runtime, templateRoot, options = {}) {
  const descriptors = [];
  const issues = [];
  const seen = new Set();
  const add = (id, label, repoPath) => {
    if (!repoPath) return;
    const repo = path.resolve(String(repoPath));
    if (seen.has(repo)) return;
    seen.add(repo);
    descriptors.push({ id, label, path: repo });
  };

  if (runtime?.sourceRoot) add('devrules-source', 'mutable devrules source', runtime.sourceRoot);

  const env = environment(options);
  const configuredBundle = options.skillsBundleRepo
    || options['skills-bundle-repo']
    || env.DEVRULES_SKILLS_BUNDLE_REPO;
  const policyResult = await readPolicy(templateRoot, options);
  if (policyResult.issue) issues.push({ path: policyResult.policyPath, reason: policyResult.issue });
  if (configuredBundle) {
    add('jax-skills', 'maintained jax-skills authority', expandRelativeHome(configuredBundle, options));
  } else if (policyResult.policy) {
    add('jax-skills', 'maintained jax-skills authority', expandRelativeHome(policyResult.policy.defaultSourceRelative, options));
  }
  return { repositories: descriptors, issues };
}

async function localCommits(repo, upstream) {
  if (!upstream) return { ok: false, commits: [] };
  const result = await runGit(repo, [
    'log', '--no-decorate', '--format=%H%x09%P%x09%cI%x09%s', `${upstream}..HEAD`,
  ], { allowFailure: true, trimOutput: false });
  return { ok: result.ok, commits: result.ok ? parseCommitLog(result.stdout) : [], error: result.ok ? '' : result.stderr };
}

async function isAncestor(repo, ancestor, descendant) {
  if (!SHA_PATTERN.test(String(ancestor || '')) || !String(descendant || '').trim()) return false;
  return (await runGit(repo, ['merge-base', '--is-ancestor', ancestor, descendant], { allowFailure: true })).ok;
}


export async function observeDeviceCommitRepository(descriptor, options = {}, index = 0) {
  const normalized = normalizeDescriptor(descriptor, index);
  const base = {
    id: normalized.id,
    label: normalized.label,
    path: normalized.path,
    available: false,
    status: 'unavailable',
    reason: '',
    localCommits: [],
    localBranches: [],
    nonCurrentBranches: [],
    branchInventory: { complete: false, truncated: false, totalCount: 0, errors: ['branch inventory was not observed'] },
    ...observeDirtyInventory(),
  };
  const stat = await fs.lstat(normalized.path).catch((error) => (
    ['ENOENT', 'ENOTDIR'].includes(error?.code) ? null : Promise.reject(error)
  ));
  if (!stat) return { ...base, reason: 'authority clone is not present on this device' };
  if (!stat.isDirectory() || stat.isSymbolicLink()) return { ...base, reason: 'authority path is not a regular directory' };
  if (!(await isExactGitWorktree(normalized.path))) return { ...base, status: 'blocked', reason: 'authority path is not the exact Git worktree root' };

  const git = await inspectGitRepository(normalized.path, { fetch: false });
  const branchInventory = await observeBranchInventory(normalized.path, git);
  const dirtyInventory = observeDirtyInventory(git);
  if (!git.head) return {
    ...base,
    available: true,
    status: 'blocked',
    reason: 'authority clone has no committed HEAD',
    branch: git.branch || '',
    remote: sanitizeRemoteUrl(git.remote || ''),
    ...branchInventory,
    ...dirtyInventory,
  };
  const commitLog = await localCommits(normalized.path, git.upstream);
  const disposition = deviceCommitObservationStatus(git, commitLog, branchInventory);
  return {
    ...base,
    available: true,
    status: disposition.status,
    reason: disposition.reason,
    branch: git.branch || '',
    head: git.head,
    upstream: git.upstream || '',
    upstreamSha: git.upstreamSha || '',
    remote: sanitizeRemoteUrl(git.remote || ''),
    remoteFreshness: git.fetch?.attempted ? (git.fetch.ok ? 'verified' : 'failed') : 'unchecked',
    ahead: git.ahead || 0,
    behind: git.behind || 0,
    dirty: git.dirty === true,
    dirtyCount: git.dirtyCount || 0,
    ...branchInventory,
    ...dirtyInventory,
    localCommits: commitLog.commits,
    pendingCommitCount: commitLog.commits.length,
    repositoryKey: repositoryKey(normalized.path, git.remote || ''),
  };
}

function emptyLedger(deviceId, now) {
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    kind: LEDGER_KIND,
    deviceId,
    updatedAt: now,
    repositories: {},
  };
}

async function readLedger(filePath, deviceId, now) {
  try {
    const value = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (
      !value || typeof value !== 'object' || Array.isArray(value)
      || value.schemaVersion !== LEDGER_SCHEMA_VERSION
      || value.kind !== LEDGER_KIND
      || value.deviceId !== deviceId
      || !value.repositories || typeof value.repositories !== 'object' || Array.isArray(value.repositories)
    ) throw new Error('ledger schema or device identity is invalid');
    return value;
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyLedger(deviceId, now);
    throw new Error(`device commit ledger is invalid: ${error.message}`);
  }
}

function mergeCommitRecords(previous = [], observed = [], now) {
  const bySha = new Map();
  for (const entry of previous) {
    if (!SHA_PATTERN.test(String(entry?.sha || ''))) continue;
    bySha.set(String(entry.sha).toLowerCase(), { ...entry, sha: String(entry.sha).toLowerCase() });
  }
  for (const commit of observed) {
    const prior = bySha.get(commit.sha);
    bySha.set(commit.sha, {
      ...prior,
      ...commit,
      firstObservedAt: prior?.firstObservedAt || now,
      lastObservedAt: now,
      state: 'pending-local',
    });
  }
  return [...bySha.values()].sort((left, right) => String(left.sha).localeCompare(String(right.sha)));
}

async function reconcileHistoricalStates(repo, entry, observed) {
  const observedShas = new Set(observed.map((commit) => commit.sha));
  const next = [];
  for (const commit of entry.commits || []) {
    if (!SHA_PATTERN.test(String(commit?.sha || ''))) continue;
    const sha = String(commit.sha).toLowerCase();
    if (observedShas.has(sha)) {
      next.push({ ...commit, sha, state: 'pending-local' });
      continue;
    }
    if (entry.upstream && await isAncestor(repo, sha, entry.upstream)) {
      next.push({ ...commit, sha, state: 'integrated-upstream' });
      continue;
    }
    const present = await runGit(repo, ['cat-file', '-e', `${sha}^{commit}`], { allowFailure: true });
    next.push({ ...commit, sha, state: present.ok ? 'present-local' : 'unreachable' });
  }
  return next;
}

function summarize(observations, escalations = []) {
  const pendingCommitCount = observations.reduce((total, item) => total + (item.pendingCommitCount || 0), 0);
  const deferredRepositories = observations.filter((item) => item.status.startsWith('deferred-'));
  const blockedRepositories = observations.filter((item) => ['blocked', 'unavailable'].includes(item.status));
  const status = blockedRepositories.length ? 'blocked'
    : pendingCommitCount || deferredRepositories.length ? 'deferred' : 'pass';
  const escalation = summarizeEscalations(escalations);
  return {
    status,
    repositoryCount: observations.length,
    pendingCommitCount,
    deferredRepositoryCount: deferredRepositories.length,
    blockedRepositoryCount: blockedRepositories.length,
    ...escalation,
    // A hold is a statement about publication, not about local work: local-only
    // commits and read-only inspection stay available while the authority clone
    // is divergent.
    publicationGate: escalation.escalatedDeferredCount > 0 || escalation.unclassifiedDeferredCount > 0
      ? 'hold' : 'open',
  };
}

async function recordLedger(observations, options) {
  const ledgerPath = defaultDeviceCommitLedgerPath(options);
  const deviceId = normalizeDeviceId(options.deviceId || currentDeviceId());
  const checkedAt = timestamp(options);
  const thresholds = deferredEscalationThresholds(options);
  return withFileLock(ledgerLockPath(options), async () => {
    const current = await readLedger(ledgerPath, deviceId, checkedAt);
    const next = { ...current, updatedAt: checkedAt, repositories: { ...(current.repositories || {}) } };
    for (const observation of observations) {
      const key = observation.repositoryKey || repositoryKey(observation.path, observation.remote);
      // A missing upstream changes the remote-derived key. Preserve the old
      // receipt without letting its obsolete deferral outlive fresh root evidence.
      for (const [oldKey, oldEntry] of Object.entries(next.repositories)) {
        if (oldKey === key || oldEntry.id !== observation.id || oldEntry.path !== observation.path
          || observation.available !== true || ['blocked', 'unavailable'].includes(observation.status)) continue;
        next.repositories[oldKey] = {
          ...oldEntry,
          status: 'superseded',
          reason: 'fresh observation of the same exact authority root supersedes this historical repository identity',
          supersededBy: key,
          supersededAt: checkedAt,
        };
      }
      const previous = next.repositories[key] || {};
      const commits = mergeCommitRecords(previous.commits, observation.localCommits, checkedAt);
      const reconciled = observation.available && !['blocked', 'unavailable'].includes(observation.status)
        ? await reconcileHistoricalStates(observation.path, { ...previous, ...observation, commits }, observation.localCommits)
        : commits;
      next.repositories[key] = {
        repositoryKey: key,
        id: observation.id,
        label: observation.label,
        path: observation.path,
        remote: observation.remote || previous.remote || '',
        branch: observation.branch || previous.branch || '',
        head: observation.head || previous.head || '',
        upstream: observation.upstream || previous.upstream || '',
        upstreamSha: observation.upstreamSha || previous.upstreamSha || '',
        status: observation.status,
        reason: observation.reason,
        firstObservedAt: previous.firstObservedAt || checkedAt,
        lastObservedAt: checkedAt,
        deferredSince: deferredEpisodeStart(previous, observation.status, checkedAt),
        pendingCommitCount: observation.pendingCommitCount || 0,
        branchInventory: observation.branchInventory || previous.branchInventory || {
          complete: false,
          truncated: false,
          totalCount: 0,
          errors: ['branch inventory was not observed'],
        },
        localBranches: observation.localBranches || previous.localBranches || [],
        nonCurrentBranches: observation.nonCurrentBranches || previous.nonCurrentBranches || [],
        dirtySummary: observation.dirtySummary || previous.dirtySummary || emptyDirtySummary(),
        dirtyPaths: observation.dirtyPaths || previous.dirtyPaths || [],
        dirtyPathsTruncated: observation.dirtyPathsTruncated === true,
        commits: reconciled,
      };
    }
    const escalations = Object.values(next.repositories)
      .map((entry) => escalationForLedgerEntry(entry, checkedAt, thresholds));
    for (const escalation of escalations) {
      const entry = next.repositories[escalation.repositoryKey];
      if (entry) entry.deferredEscalation = escalation;
    }
    await atomicWriteFile(ledgerPath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    await fs.chmod(ledgerPath, 0o600).catch(() => {});
    return { ledgerPath, ledger: next, escalations };
  });
}

/**
 * Read the existing ledger for age classification only. Absence is normal on a
 * device that has never recorded; a malformed ledger degrades escalation to
 * `unclassified` instead of failing the read-only observation lane.
 */
async function readLedgerForAges(filePath, deviceId, now) {
  try {
    return { ledger: await readLedger(filePath, deviceId, now), issue: '' };
  } catch (error) {
    return { ledger: null, issue: `device commit ledger is unavailable for deferred-age classification: ${error.message}` };
  }
}

/**
 * Observe and, only in apply mode, persist device-local commit receipts. No
 * Git mutation is performed here: in particular there is no fetch, merge,
 * checkout, reset, rebase, push, stash, or source-tree copy.
 */
export async function observeAndRecordDeviceCommits(options = {}) {
  const descriptors = (options.repositories || []).map(normalizeDescriptor);
  const checkedAt = timestamp(options);
  const deviceId = normalizeDeviceId(options.deviceId || currentDeviceId());
  let observations;
  try {
    observations = await Promise.all(descriptors.map((descriptor, index) => observeDeviceCommitRepository(descriptor, options, index)));
  } catch (error) {
    return {
      schemaVersion: LEDGER_SCHEMA_VERSION,
      kind: LEDGER_KIND,
      status: 'blocked',
      mode: options.apply === true ? 'record-failed' : 'observe-failed',
      deviceId,
      checkedAt,
      ledgerPath: defaultDeviceCommitLedgerPath(options),
      observations: [],
      issues: [{ reason: error.message }],
      escalations: [],
      summary: { status: 'blocked', repositoryCount: 0, pendingCommitCount: 0, deferredRepositoryCount: 0, blockedRepositoryCount: 1 },
    };
  }
  const issues = [...(options.issues || [])];
  const thresholds = deferredEscalationThresholds(options);
  if (options.apply !== true) {
    const prior = await readLedgerForAges(defaultDeviceCommitLedgerPath(options), deviceId, checkedAt);
    if (prior.issue) issues.push({ reason: prior.issue });
    const escalations = prior.ledger
      ? Object.values(prior.ledger.repositories || {})
        .map((entry) => escalationForLedgerEntry(entry, checkedAt, thresholds))
      : [];
    const summary = summarize(observations, escalations);
    if (issues.length) summary.status = 'blocked';
    return {
      schemaVersion: LEDGER_SCHEMA_VERSION,
      kind: LEDGER_KIND,
      status: summary.status,
      mode: 'observed',
      deviceId,
      checkedAt,
      ledgerPath: defaultDeviceCommitLedgerPath(options),
      persisted: false,
      observations,
      escalations,
      issues,
      summary,
    };
  }
  try {
    const recorded = await recordLedger(observations, options);
    const summary = summarize(observations, recorded.escalations);
    if (issues.length) summary.status = 'blocked';
    return {
      schemaVersion: LEDGER_SCHEMA_VERSION,
      kind: LEDGER_KIND,
      status: summary.status,
      mode: 'recorded',
      deviceId,
      checkedAt,
      ledgerPath: recorded.ledgerPath,
      persisted: true,
      observations,
      escalations: recorded.escalations,
      issues,
      summary,
    };
  } catch (error) {
    const escalations = [];
    const failed = summarize(observations, escalations);
    return {
      schemaVersion: LEDGER_SCHEMA_VERSION,
      kind: LEDGER_KIND,
      status: 'blocked',
      mode: 'record-failed',
      deviceId,
      checkedAt,
      ledgerPath: defaultDeviceCommitLedgerPath(options),
      persisted: false,
      observations,
      escalations,
      issues: [...issues, { reason: error.message }],
      summary: { ...failed, status: 'blocked', blockedRepositoryCount: failed.blockedRepositoryCount + 1 },
    };
  }
}
