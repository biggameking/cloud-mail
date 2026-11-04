import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { atomicWriteFile } from '../safe-files.mjs';
import { discoverRepoRoots, loadWorkspaceRoots } from './portfolio.mjs';

const execFileAsync = promisify(execFile);
const COMMAND_TIMEOUT_MS = 60_000;
const MAX_GITHUB_REPOS = 2_000;
const MAX_REPO_DOCS = 5;

export const UNDERSTANDING_RECORD_TYPE = 'devrules-resident-understanding';

function defaultRun(command, args, options = {}) {
  return execFileAsync(command, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: options.timeoutMs || COMMAND_TIMEOUT_MS,
    env: process.env,
  }).then(
    (result) => ({ ok: true, stdout: String(result.stdout || '') }),
    (error) => ({ ok: false, stdout: String(error?.stdout || ''), stderr: String(error?.stderr || error?.message || error) }),
  );
}

export async function discoverGithubInventory({ run = defaultRun, limit = MAX_GITHUB_REPOS } = {}) {
  const result = await run('gh', [
    'repo', 'list', '--limit', String(limit),
    '--json', 'nameWithOwner,description,isPrivate,isFork,primaryLanguage,pushedAt,updatedAt',
  ]);
  if (!result.ok) {
    return { available: false, reason: 'gh-unavailable-or-unauthenticated', repos: [] };
  }
  let value;
  try {
    value = JSON.parse(result.stdout);
  } catch {
    return { available: false, reason: 'gh-output-unparseable', repos: [] };
  }
  if (!Array.isArray(value)) return { available: false, reason: 'gh-output-unexpected', repos: [] };
  const repos = value.map((repo) => ({
    nameWithOwner: String(repo.nameWithOwner || ''),
    description: String(repo.description || '').slice(0, 300),
    private: repo.isPrivate === true,
    fork: repo.isFork === true,
    language: String(repo.primaryLanguage?.name || repo.primaryLanguage || ''),
    pushedAt: Number.isFinite(Date.parse(repo.pushedAt || '')) ? repo.pushedAt : '',
    updatedAt: Number.isFinite(Date.parse(repo.updatedAt || '')) ? repo.updatedAt : '',
  })).filter((repo) => repo.nameWithOwner);
  return { available: true, reason: '', repos };
}

export function githubSummary(inventory, { activeSince = '', limit = 8 } = {}) {
  if (!inventory?.available) return { available: false, reason: inventory?.reason || 'unavailable' };
  const repos = inventory.repos || [];
  const activeSinceMs = Date.parse(activeSince || '') || 0;
  const active = activeSinceMs > 0 ? repos.filter((repo) => Date.parse(repo.pushedAt || 0) >= activeSinceMs) : repos;
  return {
    available: true,
    total: repos.length,
    privateCount: repos.filter((repo) => repo.private).length,
    activeCount: active.length,
    recent: [...repos].sort((left, right) => Date.parse(right.pushedAt || 0) - Date.parse(left.pushedAt || 0)).slice(0, limit)
      .map((repo) => ({ name: repo.nameWithOwner, description: repo.description, pushedAt: repo.pushedAt })),
  };
}

function originRepoName(remoteUrl) {
  const match = String(remoteUrl || '').match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
  return match ? match[1] : '';
}

export async function discoverRepoSignals({ repoPath, run = defaultRun, defaultBranch = 'main' } = {}) {
  const [branchResult, branchesResult, statusResult, remoteResult] = await Promise.all([
    run('git', ['-C', repoPath, 'rev-parse', '--abbrev-ref', 'HEAD']),
    run('git', ['-C', repoPath, 'branch', '--format=%(refname:short)']),
    run('git', ['-C', repoPath, 'status', '--porcelain']),
    run('git', ['-C', repoPath, 'remote', 'get-url', 'origin']),
  ]);
  const branch = branchResult.ok ? branchResult.stdout.trim() : '';
  const branches = branchesResult.ok
    ? branchesResult.stdout.split('\n').map((value) => value.trim()).filter(Boolean)
    : [];
  const wipBranches = branches.filter((name) => !['main', 'master', 'HEAD', defaultBranch].includes(name));
  const dirtyFiles = statusResult.ok ? statusResult.stdout.split('\n').filter(Boolean).length : 0;
  const repoName = originRepoName(remoteResult.ok ? remoteResult.stdout.trim() : '');
  const docs = await listPlanDocuments(repoPath);
  let openPullRequests = [];
  let openIssues = null;
  if (repoName) {
    const prResult = await run('gh', [
      'pr', 'list', '--repo', repoName, '--state', 'open', '--limit', '50',
      '--json', 'number,title,isDraft,updatedAt,headRefName',
    ]);
    if (prResult.ok) {
      try {
        openPullRequests = (JSON.parse(prResult.stdout) || []).map((pr) => ({
          number: pr.number,
          title: String(pr.title || '').slice(0, 200),
          draft: pr.isDraft === true,
          headRefName: String(pr.headRefName || ''),
          updatedAt: Number.isFinite(Date.parse(pr.updatedAt || '')) ? pr.updatedAt : '',
        }));
      } catch {
        openPullRequests = [];
      }
    }
    // GitHub-side open issues: the local ledger otherwise only sees branches,
    // dirty trees and documents.
    const issueResult = await run('gh', [
      'issue', 'list', '--repo', repoName, '--state', 'open', '--limit', '100', '--json', 'number',
    ]);
    if (issueResult.ok) {
      try {
        openIssues = (JSON.parse(issueResult.stdout) || []).length;
      } catch {
        openIssues = null;
      }
    }
  }
  return { branch, wipBranches, dirtyFiles, repoName, openPullRequests, openIssues, documents: docs };
}

async function listPlanDocuments(repoPath) {
  const docsRoot = path.join(repoPath, 'docs');
  const found = [];
  async function walk(dir, depth) {
    if (found.length >= MAX_REPO_DOCS || depth > 3) return;
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= MAX_REPO_DOCS) return;
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(target, depth + 1);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      if (!/(plan|ledger|progress|roadmap|status)/i.test(entry.name)) continue;
      const stat = await fs.stat(target).catch(() => null);
      found.push({
        path: path.relative(repoPath, target).split(path.sep).join('/'),
        updatedAt: stat ? new Date(stat.mtimeMs).toISOString() : '',
      });
    }
  }
  await walk(docsRoot, 0);
  return found.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).slice(0, MAX_REPO_DOCS);
}

function missionEvidence(signals) {
  const evidence = [];
  if (signals.dirtyFiles > 0) evidence.push(`dirty:${signals.dirtyFiles}`);
  if (signals.wipBranches.length > 0) evidence.push(`branches:${signals.wipBranches.slice(0, 5).join(',')}`);
  if (signals.openPullRequests.length > 0) evidence.push(`prs:${signals.openPullRequests.slice(0, 5).map((pr) => pr.number).join(',')}`);
  if (Number.isFinite(signals.openIssues) && signals.openIssues > 0) evidence.push(`issues:${signals.openIssues}`);
  // A revised intent in the same plan file is a new cue, not the old no-op.
  // File metadata is a discovery hint only, never outcome or permission proof.
  if (signals.documents.length > 0) evidence.push(`plans:${signals.documents.slice(0, 3).map((doc) => `${doc.path}@${doc.updatedAt || 'unknown'}`).join(',')}`);
  return evidence;
}

export async function scanUnderstanding({ workspaceRoots, homeDir, run = defaultRun, now = new Date(), maxRepos = 100 } = {}) {
  const roots = Array.isArray(workspaceRoots) && workspaceRoots.length > 0
    ? workspaceRoots
    : await loadWorkspaceRoots({ homeDir });
  const repoPaths = await discoverRepoRoots(roots, { maxRepos });
  const repos = [];
  const missions = [];
  for (const repoPath of repoPaths) {
    const signals = await discoverRepoSignals({ repoPath, run }).catch(() => null);
    if (!signals) continue;
    const name = path.basename(repoPath);
    repos.push({ name, path: repoPath, ...signals });
    const evidence = missionEvidence(signals);
    if (evidence.length > 0) {
      missions.push({
        repo: name,
        path: repoPath,
        branch: signals.branch,
        updatedAt: new Date(now).toISOString(),
        evidence,
      });
    }
  }
  const inventory = await discoverGithubInventory({ run });
  const since = new Date(new Date(now).getTime() - 30 * 24 * 3600_000).toISOString();
  // Owned repositories that were active in the last 30 days but have no local
  // clone: the understanding layer otherwise only sees what is already here.
  const localNames = new Set(repos.map((repo) => repo.repoName).filter(Boolean));
  const activeUncloned = (inventory.repos || [])
    .filter((repo) => !localNames.has(repo.nameWithOwner))
    .filter((repo) => Date.parse(repo.pushedAt || 0) >= Date.parse(since))
    .sort((left, right) => Date.parse(right.pushedAt || 0) - Date.parse(left.pushedAt || 0))
    .slice(0, 30)
    .map((repo) => ({ repo: repo.nameWithOwner, pushedAt: repo.pushedAt, language: repo.language || '' }));
  return {
    schemaVersion: 1,
    recordType: UNDERSTANDING_RECORD_TYPE,
    generatedAt: new Date(now).toISOString(),
    workspaceRoots: roots,
    github: { available: inventory.available, reason: inventory.reason, ...githubSummary(inventory, { activeSince: since }) },
    githubRepos: inventory.repos,
    activeUncloned,
    localRepos: repos,
    missions,
  };
}

export async function resolveGithubRepo({ repoName, run = defaultRun } = {}) {
  const result = await run('gh', [
    'repo', 'view', repoName,
    '--json', 'nameWithOwner,isPrivate,description,primaryLanguage,pushedAt,updatedAt',
  ]);
  if (!result.ok) return null;
  try {
    const repo = JSON.parse(result.stdout);
    return {
      nameWithOwner: String(repo.nameWithOwner || repoName),
      description: String(repo.description || '').slice(0, 300),
      private: repo.isPrivate === true,
      fork: false,
      language: String(repo.primaryLanguage?.name || ''),
      pushedAt: Number.isFinite(Date.parse(repo.pushedAt || '')) ? repo.pushedAt : '',
      updatedAt: Number.isFinite(Date.parse(repo.updatedAt || '')) ? repo.updatedAt : '',
    };
  } catch {
    return null;
  }
}

// Light, tick-frequency refresh: only new or disappeared local repositories are
// examined, and an origin that is not yet in the cached GitHub inventory costs
// exactly one `gh repo view` call, so a fresh clone enters scope on the next
// tick instead of waiting for the daily full scan.
export async function refreshLocalRepos({
  paths,
  understanding,
  workspaceRoots,
  homeDir,
  run = defaultRun,
  now = new Date(),
  apply = false,
  maxNew = 10,
  rescan = [],
} = {}) {
  if (!validUnderstanding(understanding)) {
    return { changed: false, understanding: null, added: [], removed: [] };
  }
  const roots = Array.isArray(workspaceRoots) && workspaceRoots.length > 0
    ? workspaceRoots
    : await loadWorkspaceRoots({ homeDir });
  const repoPaths = await discoverRepoRoots(roots);
  const current = new Map(repoPaths.map((repoPath) => [path.basename(repoPath), repoPath]));
  const existing = new Map(understanding.localRepos.map((repo) => [repo.name, repo]));
  // New, renamed and explicitly requested repositories are examined; everything
  // else keeps its recorded signals until the next full scan.
  const force = new Set(rescan);
  const added = [...current.keys()].filter((name) => force.has(name) || !existing.has(name) || existing.get(name).path !== current.get(name));
  const removed = [...existing.keys()].filter((name) => !current.has(name));
  if (added.length === 0 && removed.length === 0) {
    return { changed: false, understanding, added, removed };
  }
  const githubRepos = [...understanding.githubRepos];
  const known = new Set(githubRepos.map((repo) => repo.nameWithOwner));
  const localRepos = [];
  let resolved = 0;
  for (const [name, repoPath] of current) {
    if (!added.includes(name)) {
      localRepos.push({ ...existing.get(name), path: repoPath });
      continue;
    }
    const signals = await discoverRepoSignals({ repoPath, run }).catch(() => null);
    if (!signals) continue;
    localRepos.push({ name, path: repoPath, ...signals });
    if (signals.repoName && !known.has(signals.repoName) && resolved < maxNew) {
      resolved += 1;
      const meta = await resolveGithubRepo({ repoName: signals.repoName, run }).catch(() => null);
      if (meta) {
        githubRepos.push(meta);
        known.add(meta.nameWithOwner);
      }
    }
  }
  const present = new Set(localRepos.map((repo) => repo.name));
  const missions = (understanding.missions || []).filter((mission) => present.has(mission.repo) && !added.includes(mission.repo));
  for (const repo of localRepos) {
    if (!added.includes(repo.name)) continue;
    const evidence = missionEvidence(repo);
    if (evidence.length > 0) {
      missions.push({
        repo: repo.name,
        path: repo.path,
        branch: repo.branch,
        updatedAt: new Date(now).toISOString(),
        evidence,
      });
    }
  }
  const next = { ...understanding, localRepos, githubRepos, missions, refreshedAt: new Date(now).toISOString() };
  if (apply) await saveUnderstanding(paths, next);
  return { changed: true, understanding: next, added, removed };
}

export function validUnderstanding(value) {
  return Boolean(value)
    && value.schemaVersion === 1
    && value.recordType === UNDERSTANDING_RECORD_TYPE
    && Number.isFinite(Date.parse(value.generatedAt || ''))
    && Array.isArray(value.missions);
}

export async function saveUnderstanding(paths, understanding) {
  await atomicWriteFile(paths.understandingPath, `${JSON.stringify(understanding, null, 2)}\n`, { mode: 0o600 });
  return understanding;
}

export async function loadUnderstanding(paths) {
  try {
    const value = JSON.parse(await fs.readFile(paths.understandingPath, 'utf8'));
    return validUnderstanding(value) ? value : null;
  } catch {
    return null;
  }
}

// Scope rule: a local clone belongs to the operator when its origin is one of
// the operator's own private GitHub repositories. Sessions do not carry a
// repository (they all start in the home directory), so the mission ledger is
// what marks in-flight work; the scope therefore includes every owned private
// clone and lets the mission/session gates decide what actually runs.
export function ownedLocalRepoScope(understanding, { owner = '' } = {}) {
  const byName = new Map((understanding?.githubRepos || []).map((repo) => [repo.nameWithOwner, repo]));
  const repos = [];
  const skipped = [];
  const localOnly = [];
  for (const local of understanding?.localRepos || []) {
    const nameWithOwner = String(local.repoName || '');
    const meta = nameWithOwner ? byName.get(nameWithOwner) : null;
    if (!nameWithOwner) {
      // A repository living in the owner's development workspace without a
      // GitHub origin (a local project) is still the owner's own work.
      repos.push(local.name);
      localOnly.push(local.name);
    } else if (!meta) {
      skipped.push({ repo: local.name, reason: 'unknown-repository' });
    } else if (!meta.private) {
      skipped.push({ repo: local.name, reason: 'public-repository' });
    } else if (owner && nameWithOwner.split('/')[0] !== owner) {
      skipped.push({ repo: local.name, reason: 'not-owned' });
    } else {
      repos.push(local.name);
    }
  }
  return { repos: [...new Set(repos)].sort(), skipped, localOnly: [...new Set(localOnly)].sort() };
}

export function understandingSummary(understanding, { limit = 6 } = {}) {
  if (!validUnderstanding(understanding)) return null;
  return {
    generatedAt: understanding.generatedAt,
    github: understanding.github,
    localRepoCount: understanding.localRepos.length,
    missionCount: understanding.missions.length,
    missions: understanding.missions.slice(0, limit),
    activeUncloned: (understanding.activeUncloned || []).slice(0, limit),
    activeUnclonedCount: (understanding.activeUncloned || []).length,
  };
}
