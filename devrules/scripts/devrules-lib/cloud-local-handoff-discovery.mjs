import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  currentRuntimeDeviceId,
  loadProjectPortfolioSync,
  resolveDeviceProfile,
  resolvePortfolioSourceRootSync,
} from '../../hooks/project-portfolio-core.mjs';
import { readRegistryAuthorityRecord } from './device-registry.mjs';
import { normalizeDeviceId } from './device-identity.mjs';
import { mapWithConcurrency } from './fs-actions.mjs';
import { resolveRuntimeLocation } from './runtime-location.mjs';
import { oneLine, normalizedName, normalizeRemoteUrl, remoteMayContainCredentials } from './cloud-local-handoff-contract.mjs';

const execFileAsync = promisify(execFile);
const MAX_CANDIDATES = 50;

function safeRoot(value, label) {
  const root = path.resolve(oneLine(value, label, 2_000));
  if (root === path.parse(root).root) throw new Error(`${label} cannot be the filesystem root`);
  return root;
}

function uniquePaths(values) {
  const seen = new Set();
  const output = [];
  for (const value of values || []) {
    if (!value) continue;
    const resolved = path.resolve(String(value));
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(resolved);
  }
  return output;
}

async function readAuthorityRecords(directory, expectedType) {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error?.code === 'ENOENT') return [];
    throw error;
  });
  const records = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith('.json')) continue;
    records.push(await readRegistryAuthorityRecord(path.join(directory, entry.name), expectedType));
  }
  return records;
}

async function resolveDeviceContext(options = {}) {
  const environment = options.env ?? globalThis.process?.env ?? {};
  const registryRootValue = options.registryRoot !== undefined
    ? options.registryRoot
    : resolvePortfolioSourceRootSync(options);
  const registryRoot = registryRootValue ? path.resolve(registryRootValue) : '';
  const registryDirectory = registryRoot && path.basename(registryRoot).toLocaleLowerCase('en-US') === 'registry'
    ? registryRoot
    : registryRoot ? path.join(registryRoot, 'registry') : '';
  const runtimeId = normalizeDeviceId(options.runtimeDeviceId || currentRuntimeDeviceId(options));
  const explicitDevice = options.deviceId ? normalizeDeviceId(options.deviceId) : '';
  let logicalDeviceId = explicitDevice || runtimeId;
  let portfolio = null;
  let profile = null;
  if (registryRoot) {
    portfolio = loadProjectPortfolioSync(registryRoot);
    if (portfolio.status !== 'pass') throw new Error(`project portfolio is invalid: ${portfolio.issues.join('; ')}`);
    profile = resolveDeviceProfile(portfolio, explicitDevice || runtimeId);
    if (profile) logicalDeviceId = profile.deviceProfile.deviceId;
  }

  const explicitRoots = Array.isArray(options.workspaceRoots) && options.workspaceRoots.length
    ? options.workspaceRoots.map((value) => safeRoot(value, 'workspaceRoot'))
    : [];
  let roots = explicitRoots;
  const workspaceMeta = new Map();
  if (!roots.length && registryRoot) {
    const deviceRecords = await readAuthorityRecords(path.join(registryDirectory, 'device-records'), 'device');
    const runtimeIds = new Set([runtimeId, logicalDeviceId, ...(profile?.deviceProfile?.runtimeDeviceIds || [])]);
    const matching = deviceRecords.filter((record) => record?.status === 'active'
      && (runtimeIds.has(record?.device?.deviceId)
      || runtimeIds.has(record?.recordId)));
    roots = uniquePaths(matching.flatMap((record) => record.device?.workspaceRoots || []));
    const workspaceRecords = await readAuthorityRecords(path.join(registryDirectory, 'workspace-records'), 'workspace');
    for (const record of workspaceRecords) {
      const projects = record.projects;
      if (record?.status !== 'active' || !projects?.root
        || (projects.deviceId && projects.deviceId !== runtimeId && projects.deviceId !== logicalDeviceId)) continue;
      workspaceMeta.set(path.resolve(projects.root), Array.isArray(projects.projects) ? projects.projects.length : 0);
    }
  }
  if (!roots.length && typeof environment.DEVRULES_WORKSPACE_ROOTS === 'string') {
    roots = environment.DEVRULES_WORKSPACE_ROOTS.split(path.delimiter).filter(Boolean).map((value) => safeRoot(value, 'workspaceRoot'));
  }
  if (!roots.length) {
    try {
      const runtime = await resolveRuntimeLocation({
        env: environment,
        configPath: options.runtimeConfigPath,
        fallbackTemplateRoot: registryRoot || undefined,
      });
      roots = runtime.workspaceRoots.map((value) => safeRoot(value, 'workspaceRoot'));
    } catch {
      // A missing device locator leaves the handoff unavailable instead of guessing a root.
    }
  }
  const rootStatuses = [];
  for (const root of roots) {
    const stat = await fs.lstat(root).catch((error) => ({ code: error?.code || 'unavailable' }));
    const available = stat?.isDirectory?.() === true && !stat.isSymbolicLink?.();
    rootStatuses.push({ root, available, reason: available ? '' : stat?.code || 'not-a-directory' });
  }
  const availableRoots = rootStatuses.filter((item) => item.available).map((item) => item.root);
  const preferredRoot = selectMaterializationRoot(availableRoots, workspaceMeta, registryRoot, options.workspaceRoot);
  return {
    registryRoot,
    runtimeDeviceId: runtimeId,
    logicalDeviceId,
    profile,
    portfolio,
    rootStatuses,
    availableRoots,
    preferredRoot,
    workspaceMeta,
  };
}

function selectMaterializationRoot(roots, workspaceMeta, registryRoot, explicit) {
  if (explicit) {
    const selected = path.resolve(String(explicit));
    return roots.includes(selected) ? selected : '';
  }
  return [...roots].sort((left, right) => {
    const score = (root) => {
      let value = workspaceMeta.get(root) || 0;
      if (registryRoot && (root === registryRoot || registryRoot.startsWith(`${root}${path.sep}`))) value -= 10_000;
      if (path.basename(root).toLocaleLowerCase('en-US').includes('githubdev')) value += 10;
      return value;
    };
    return score(right) - score(left) || left.localeCompare(right);
  })[0] || '';
}

function isWithin(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function inspectGitRepository(repoPath) {
  const candidate = path.resolve(repoPath);
  const stat = await fs.lstat(candidate).catch(() => null);
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return null;
  let rootOutput;
  try {
    ({ stdout: rootOutput } = await execFileAsync('git', ['-C', candidate, 'rev-parse', '--show-toplevel'], {
      timeout: 5_000,
      maxBuffer: 16 * 1024,
    }));
  } catch {
    return null;
  }
  const realCandidate = await fs.realpath(candidate).catch(() => candidate);
  const realGitRoot = await fs.realpath(String(rootOutput || '').trim()).catch(() => '');
  if (!realGitRoot || realGitRoot !== realCandidate) return null;
  let remoteRaw = '';
  try {
    ({ stdout: remoteRaw } = await execFileAsync('git', ['-C', candidate, 'config', '--get', 'remote.origin.url'], {
      timeout: 5_000,
      maxBuffer: 16 * 1024,
    }));
  } catch {
    // A repository without an origin can still be selected through its registered path or name.
  }
  let remote = null;
  let remoteUnsafe = false;
  if (String(remoteRaw || '').trim()) {
    try { remote = normalizeRemoteUrl(String(remoteRaw).trim()); }
    catch { remoteUnsafe = remoteMayContainCredentials(String(remoteRaw).trim()); }
  }
  return {
    path: realCandidate,
    directoryName: path.basename(realCandidate),
    repository: remote?.repository || '',
    host: remote?.host || '',
    remoteUrl: remote?.value || '',
    remoteUnsafe,
  };
}

async function collectCandidates(context) {
  const byPath = new Map();
  const tasks = [];
  for (const item of context.rootStatuses) {
    if (!item.available) continue;
    const entries = await fs.readdir(item.root, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      tasks.push({ repoPath: path.join(item.root, entry.name), source: 'workspace-root', rootMatches: [item.root] });
    }
  }
  for (const project of context.portfolio?.projects || []) {
    const locations = project.project?.locations || [];
    for (const location of locations) {
      if (location.deviceId !== context.logicalDeviceId || !location.path) continue;
      const locationRoot = context.availableRoots.find((root) => isWithin(root, location.path));
      if (!locationRoot) continue;
      tasks.push({ repoPath: location.path, source: 'portfolio-location', portfolioMatches: [{
        projectId: project.project.projectId,
        displayName: project.project.displayName,
        aliases: project.project.aliases || [],
        repositoryNames: project.project.repositoryNames || [],
        status: location.status,
      }], rootMatches: [locationRoot] });
    }
  }
  const inspected = await mapWithConcurrency(tasks, 16, async (task) => {
    const candidate = await inspectGitRepository(task.repoPath);
    return candidate ? { ...candidate, ...task } : null;
  });
  for (const candidate of inspected.filter(Boolean)) {
    const key = process.platform === 'win32' ? candidate.path.toLowerCase() : candidate.path;
    const existing = byPath.get(key);
    byPath.set(key, {
      ...(existing || candidate),
      ...candidate,
      sources: [...new Set([...(existing?.sources || []), candidate.source])],
      portfolioMatches: [...(existing?.portfolioMatches || []), ...(candidate.portfolioMatches || [])],
      rootMatches: [...new Set([...(existing?.rootMatches || []), ...(candidate.rootMatches || [])])],
    });
  }
  return [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path));
}

function candidateMatches(candidate, handoff) {
  const repoName = handoff.repository.split('/').at(-1);
  const requestedNames = new Set([normalizedName(repoName), normalizedName(handoff.projectName)]);
  requestedNames.delete('');
  const requestedRemote = handoff.remoteUrl ? normalizeRemoteUrl(handoff.remoteUrl) : null;
  const exactRemote = !candidate.remoteUnsafe
    && candidate.repository === handoff.repository
    && (!requestedRemote || candidate.host === requestedRemote.host);
  const portfolioIdentity = candidate.portfolioMatches.some((item) => {
    const values = [item.displayName, ...(item.aliases || []), ...(item.repositoryNames || [])].map(normalizedName);
    return values.some((value) => requestedNames.has(value) || value === normalizedName(handoff.repository));
  });
  const directoryName = requestedNames.has(normalizedName(candidate.directoryName));
  return { exactRemote, portfolioIdentity, directoryName };
}

function chooseCandidate(candidates, handoff) {
  const requestedRemote = handoff.remoteUrl ? normalizeRemoteUrl(handoff.remoteUrl) : null;
  const safeCandidates = candidates.filter((candidate) => !candidate.remoteUnsafe
    && (!candidate.repository || candidate.repository === handoff.repository)
    && (!requestedRemote || !candidate.host || candidate.host === requestedRemote.host));
  const remoteCandidates = safeCandidates.filter((candidate) => candidateMatches(candidate, handoff).exactRemote);
  if (remoteCandidates.length === 1) return { status: 'matched', method: 'git-remote', candidate: remoteCandidates[0], candidates: remoteCandidates };
  if (remoteCandidates.length > 1) return { status: 'ambiguous', method: 'git-remote', candidate: null, candidates: remoteCandidates };

  const portfolioCandidates = safeCandidates.filter((candidate) => candidateMatches(candidate, handoff).portfolioIdentity);
  if (portfolioCandidates.length === 1) return { status: 'matched', method: 'registered-project-identity', candidate: portfolioCandidates[0], candidates: portfolioCandidates };
  if (portfolioCandidates.length > 1) return { status: 'ambiguous', method: 'registered-project-identity', candidate: null, candidates: portfolioCandidates };

  if (handoff.allowNameFallback || handoff.projectName) {
    const nameCandidates = safeCandidates.filter((candidate) => candidateMatches(candidate, handoff).directoryName);
    if (nameCandidates.length === 1) return { status: 'matched', method: 'directory-name', candidate: nameCandidates[0], candidates: nameCandidates };
    if (nameCandidates.length > 1) return { status: 'ambiguous', method: 'directory-name', candidate: null, candidates: nameCandidates };
  }
  return { status: 'not-found', method: 'none', candidate: null, candidates: [] };
}

async function validateSource(handoff) {
  if (handoff.sourcePath) {
    const source = await inspectGitRepository(handoff.sourcePath);
    if (!source) return { available: false, kind: 'local-path', reason: 'source-path-is-not-a-git-repository' };
    if (source.remoteUnsafe) {
      return { available: false, kind: 'local-path', reason: 'source-remote-contains-credentials' };
    }
    if (source.repository && source.repository !== handoff.repository) {
      return { available: false, kind: 'local-path', reason: 'source-repository-mismatch' };
    }
    if (handoff.remoteUrl && source.host
      && source.host !== normalizeRemoteUrl(handoff.remoteUrl).host) {
      return { available: false, kind: 'local-path', reason: 'source-remote-host-mismatch' };
    }
    if (!source.repository && normalizedName(source.directoryName) !== normalizedName(handoff.repository.split('/').at(-1))) {
      return { available: false, kind: 'local-path', reason: 'source-repository-identity-unavailable' };
    }
    return { available: true, kind: 'local-path', repository: source.repository || handoff.repository, path: source.path };
  }
  if (handoff.remoteUrl) {
    const remote = normalizeRemoteUrl(handoff.remoteUrl);
    return { available: true, kind: 'remote-url', repository: remote.repository, host: remote.host };
  }
  return { available: false, kind: '', reason: 'cloud-handoff-did-not-provide-a-source' };
}

function publicCandidates(items) {
  return items.slice(0, MAX_CANDIDATES).map((candidate) => ({
    path: candidate.path,
    directoryName: candidate.directoryName,
    repository: candidate.repository || null,
    sources: candidate.sources,
    remoteUnsafe: candidate.remoteUnsafe,
  }));
}

export {
  resolveDeviceContext,
  isWithin,
  inspectGitRepository,
  collectCandidates,
  chooseCandidate,
  validateSource,
  publicCandidates,
};
