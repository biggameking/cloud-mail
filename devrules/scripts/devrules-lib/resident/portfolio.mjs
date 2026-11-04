import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { atomicWriteFile } from '../safe-files.mjs';
import { resolveRepoPolicy } from './policy.mjs';

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 5_000;
const PORTFOLIO_RECORD_TYPE = 'devrules-resident-portfolio';

async function git(repoPath, args) {
  try {
    const { stdout } = await execFileAsync('git', ['-C', repoPath, ...args], {
      encoding: 'utf8',
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    return String(stdout || '').trim();
  } catch {
    // A missing, unreadable, or broken repository is reported by the fields it
    // cannot fill; portfolio analysis never repairs or mutates a repository.
    return null;
  }
}

export async function discoverRepoRoots(workspaceRoots = [], { maxRepos = 100 } = {}) {
  const repos = [];
  for (const root of workspaceRoots) {
    let entries = [];
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const repoPath = path.join(root, entry.name);
      try {
        await fs.access(path.join(repoPath, '.git'));
      } catch {
        continue;
      }
      repos.push(repoPath);
    }
  }
  return repos.sort().slice(0, Math.max(1, maxRepos));
}

export function defaultWorkspaceRoots(homeDir = os.homedir()) {
  // Device runtime configuration owns repository discovery; the fallback keeps
  // a fresh device useful before runtime.json exists.
  return [path.join(homeDir, 'GithubDev')];
}

export async function loadWorkspaceRoots({ homeDir, runtimePath } = {}) {
  const target = runtimePath || path.join(homeDir || os.homedir(), '.config', 'devrules', 'runtime.json');
  try {
    const config = JSON.parse(await fs.readFile(target, 'utf8'));
    if (Array.isArray(config.workspaceRoots) && config.workspaceRoots.length > 0) {
      return config.workspaceRoots.filter((value) => typeof value === 'string' && value.trim());
    }
  } catch {
    // Fall through to the conventional development root.
  }
  return defaultWorkspaceRoots(homeDir);
}

export async function scanPortfolio({ workspaceRoots, policy, now = new Date(), maxRepos = 100 } = {}) {
  const roots = Array.isArray(workspaceRoots) && workspaceRoots.length > 0 ? workspaceRoots : defaultWorkspaceRoots();
  const repoPaths = await discoverRepoRoots(roots, { maxRepos });
  const generatedAt = new Date(now).toISOString();
  const repos = [];
  for (const repoPath of repoPaths) {
    const name = path.basename(repoPath);
    const [branch, lastCommitRaw, porcelain, recentCommits] = await Promise.all([
      git(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']),
      git(repoPath, ['log', '-1', '--format=%cI%n%s']),
      git(repoPath, ['status', '--porcelain']),
      git(repoPath, ['log', '--since=14.days', '--oneline']),
    ]);
    const [lastCommitAt = '', ...subjectParts] = lastCommitRaw ? lastCommitRaw.split('\n') : [];
    const dirtyFiles = porcelain ? porcelain.split('\n').filter(Boolean).length : 0;
    const commitsLast14Days = recentCommits ? recentCommits.split('\n').filter(Boolean).length : 0;
    repos.push({
      name,
      path: repoPath,
      branch: branch && branch !== 'HEAD' ? branch : '',
      lastCommitAt: Number.isFinite(Date.parse(lastCommitAt)) ? lastCommitAt : '',
      lastCommitSubject: subjectParts.join(' ').slice(0, 200),
      dirtyFiles,
      commitsLast14Days,
      policy: resolveRepoPolicy(policy || { repos: { readOnly: [] } }, name),
      readOnly: resolveRepoPolicy(policy || { repos: { readOnly: [] } }, name) === 'read-only',
    });
  }
  return {
    schemaVersion: 1,
    recordType: PORTFOLIO_RECORD_TYPE,
    generatedAt,
    workspaceRoots: roots,
    repoCount: repos.length,
    repos,
  };
}

export function validPortfolio(value) {
  return Boolean(value)
    && value.schemaVersion === 1
    && value.recordType === PORTFOLIO_RECORD_TYPE
    && Number.isFinite(Date.parse(value.generatedAt || ''))
    && Array.isArray(value.repos);
}

export async function savePortfolio(paths, portfolio) {
  await atomicWriteFile(paths.portfolioPath, `${JSON.stringify(portfolio, null, 2)}\n`, { mode: 0o600 });
  return portfolio;
}

export async function loadPortfolio(paths) {
  try {
    const value = JSON.parse(await fs.readFile(paths.portfolioPath, 'utf8'));
    return validPortfolio(value) ? value : null;
  } catch {
    return null;
  }
}

export function portfolioSummary(portfolio, { limit = 8 } = {}) {
  if (!validPortfolio(portfolio)) return null;
  const active = [...portfolio.repos]
    .sort((left, right) => Date.parse(right.lastCommitAt || 0) - Date.parse(left.lastCommitAt || 0));
  return {
    generatedAt: portfolio.generatedAt,
    repoCount: portfolio.repoCount,
    readOnlyCount: portfolio.repos.filter((repo) => repo.readOnly).length,
    dirtyCount: portfolio.repos.filter((repo) => repo.dirtyFiles > 0).length,
    recentlyActive: active.slice(0, limit).map((repo) => ({
      name: repo.name,
      branch: repo.branch,
      lastCommitAt: repo.lastCommitAt,
      dirtyFiles: repo.dirtyFiles,
      policy: repo.policy,
    })),
  };
}

export async function portfolioDue(state, policy, now = new Date()) {
  if (!policy.portfolio?.enabled) return false;
  const scannedAt = Date.parse(state.portfolio?.scannedAt || '');
  if (!Number.isFinite(scannedAt)) return true;
  return new Date(now).getTime() - scannedAt >= policy.portfolio.intervalHours * 3600_000;
}
