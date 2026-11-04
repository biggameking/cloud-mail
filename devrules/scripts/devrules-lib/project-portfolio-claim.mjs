import fs from 'node:fs/promises';
import path from 'node:path';

import {
  canonicalRepoPath,
  comparableProjectPath,
  currentRuntimeDeviceId,
  matchingProjectRecords,
  locationIdentityKey,
  mergeProjectLocation,
  projectActiveDeviceId,
  projectOverviewDocumentCandidates,
  projectPortfolioPaths,
  resolveDeviceProfile,
  resolveProjectRecord,
} from '../../hooks/project-portfolio-core.mjs';
import { parseGitHubRemote, runGit, sanitizeRemoteUrl } from './git-repository.mjs';
import {
  assertCandidatePortfolio,
  isApply,
  isoNow,
  mutate,
  optionalLine,
  resolveProject,
  unique,
  writeRecord,
} from './project-portfolio-command-support.mjs';

function genericRemoteIdentity(remoteUrl) {
  const github = parseGitHubRemote(remoteUrl);
  if (github) return { provider: 'github', owner: github.owner, repository: github.repository };
  let pathname = '';
  let hostname = '';
  try {
    const parsed = new URL(remoteUrl);
    pathname = parsed.pathname;
    hostname = parsed.hostname.toLocaleLowerCase('en-US');
  } catch {
    const match = /^(?:[^@]+@)?([^:]+):(.+)$/.exec(remoteUrl);
    if (match) [, hostname, pathname] = match;
  }
  const parts = pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '').split('/').filter(Boolean);
  const repository = parts.at(-1) || '';
  const owner = parts.length > 1 ? parts.at(-2) : '';
  const provider = hostname.includes('gitlab') ? 'gitlab'
    : hostname.includes('bitbucket') ? 'bitbucket'
      : hostname ? 'other' : '';
  return { provider, owner, repository };
}

async function exactRepoFacts(repoPath) {
  const requested = canonicalRepoPath(repoPath);
  const topLevel = await runGit(requested, ['rev-parse', '--show-toplevel'], { allowFailure: true });
  if (!topLevel.ok || !topLevel.stdout) throw new Error(`not a Git repository: ${requested}`);
  const repo = canonicalRepoPath(topLevel.stdout);
  if (comparableProjectPath(repo) !== comparableProjectPath(requested)) {
    throw new Error(`--repo must be the exact Git root: ${repo}`);
  }
  const [remoteResult, branchResult, gitDirResult, commonDirResult] = await Promise.all([
    runGit(repo, ['remote', 'get-url', 'origin'], { allowFailure: true }),
    runGit(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFailure: true }),
    runGit(repo, ['rev-parse', '--git-dir'], { allowFailure: true }),
    runGit(repo, ['rev-parse', '--git-common-dir'], { allowFailure: true }),
  ]);
  const remoteUrl = remoteResult.ok ? sanitizeRemoteUrl(remoteResult.stdout) : '';
  const remote = genericRemoteIdentity(remoteUrl);
  const gitDir = gitDirResult.ok ? canonicalRepoPath(path.resolve(repo, gitDirResult.stdout)) : '';
  const gitCommonDir = commonDirResult.ok ? canonicalRepoPath(path.resolve(repo, commonDirResult.stdout)) : '';
  const overviewDocuments = [];
  for (const candidate of projectOverviewDocumentCandidates()) {
    const filePath = path.join(repo, ...candidate.relativePath.split('/'));
    const exists = await fs.stat(filePath).then((stat) => stat.isFile()).catch(() => false);
    if (exists) overviewDocuments.push(candidate);
  }
  return {
    repo,
    directoryName: path.basename(repo),
    remoteUrl,
    branch: branchResult.ok ? branchResult.stdout : '',
    repositoryName: remote.repository || path.basename(repo),
    repositoryOwner: remote.owner,
    provider: remote.provider,
    isLinkedWorktree: Boolean(gitDir && gitCommonDir
      && comparableProjectPath(gitDir) !== comparableProjectPath(gitCommonDir)),
    overviewDocuments,
  };
}

function remoteMatches(portfolio, facts) {
  if (!facts.repositoryName) return [];
  return (portfolio.projects || []).filter((record) => (record.project.locations || []).some((location) => (
    location.repositoryName
    && location.repositoryName.toLocaleLowerCase('en-US') === facts.repositoryName.toLocaleLowerCase('en-US')
    && (!facts.repositoryOwner || !location.repositoryOwner
      || location.repositoryOwner.toLocaleLowerCase('en-US') === facts.repositoryOwner.toLocaleLowerCase('en-US'))
  ))).map((record) => ({ record, matchBasis: 'repository-identity' }));
}

function resolveClaimProject(portfolio, facts, explicitProject) {
  const exact = resolveProjectRecord(portfolio, '', { repoPath: facts.repo });
  if (explicitProject) {
    const selected = resolveProject(portfolio, explicitProject);
    if (exact && exact.record.recordId !== selected.recordId) {
      throw new Error(`path is already claimed by project ${exact.record.project.displayName}`);
    }
    return { record: selected, matchBasis: exact ? exact.matchBasis : 'explicit-project' };
  }
  if (exact) return exact;
  if (facts.isLinkedWorktree) {
    throw new Error('linked Git worktree requires --project <logical-project> for a maintenance claim; ordinary child tasks must not claim a worktree');
  }
  const remote = remoteMatches(portfolio, facts);
  if (remote.length === 1) return remote[0];
  if (remote.length > 1) throw new Error(`repository identity is ambiguous: ${remote.map((item) => item.record.recordId).join(', ')}`);
  const identities = matchingProjectRecords(portfolio, facts.directoryName, { compact: true });
  if (identities.length === 1) return identities[0];
  if (identities.length > 1) throw new Error(`project identity is ambiguous: ${identities.map((item) => item.record.recordId).join(', ')}`);
  throw new Error(`project is not registered: ${facts.directoryName}; add it manually or pass --project for an existing logical project`);
}

function mergeOverviewDocuments(existing, incoming) {
  const byKey = new Map();
  for (const document of [...(existing || []), ...(incoming || [])]) {
    byKey.set(`${document.kind}:${document.relativePath}`, document);
  }
  return [...byKey.values()].sort((left, right) => (
    left.relativePath.localeCompare(right.relativePath) || left.kind.localeCompare(right.kind)
  ));
}

export async function claimProjectRepository(root, options) {
  const observedAt = isoNow(options);
  const facts = await exactRepoFacts(path.resolve(String(options.repo || process.cwd())));
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const runtimeDeviceId = currentRuntimeDeviceId();
    const device = resolveDeviceProfile(portfolio, runtimeDeviceId);
    if (!device) throw new Error(`current runtime device ${runtimeDeviceId} is not bound to the global device table`);
    const match = resolveClaimProject(portfolio, facts, optionalLine(options.project));
    const project = match.record.project;
    const locationStatus = projectActiveDeviceId(project) === device.recordId ? 'active' : 'replica';
    const location = {
      deviceId: device.recordId,
      path: facts.repo,
      status: locationStatus,
      directoryName: facts.directoryName,
      repositoryName: facts.repositoryName,
      ...(facts.repositoryOwner ? { repositoryOwner: facts.repositoryOwner } : {}),
      ...(facts.provider ? { provider: facts.provider } : {}),
      ...(facts.remoteUrl ? { remoteUrl: facts.remoteUrl } : {}),
      ...(facts.branch ? { branch: facts.branch } : {}),
      lastObservedAt: observedAt,
      evidence: { source: 'scoped-repository-claim', observedAt, matchBasis: match.matchBasis },
    };
    const next = {
      ...match.record,
      updatedAt: observedAt,
      project: {
        ...project,
        activeDeviceId: projectActiveDeviceId(project),
        assignedDeviceId: projectActiveDeviceId(project),
        repositoryNames: unique([...(project.repositoryNames || []), facts.repositoryName]),
        locations: mergeProjectLocation(project.locations, location),
        overviewDocuments: mergeOverviewDocuments(project.overviewDocuments, facts.overviewDocuments),
      },
    };
    assertCandidatePortfolio(portfolio, { projects: [next] });
    await writeRecord(root, 'projects', next, isApply(options), actions);
    return {
      command: 'claim',
      status: isApply(options) ? 'applied' : 'dry-run',
      project: next.project,
      claimedLocation: location,
      matchBasis: match.matchBasis,
    };
  });
}

async function readWorkspaceObservations(root) {
  const directory = path.join(projectPortfolioPaths(root).registry, 'workspace-records');
  const names = await fs.readdir(directory).catch((error) => error?.code === 'ENOENT' ? [] : Promise.reject(error));
  const observations = [];
  for (const name of names.filter((value) => value.endsWith('.json')).sort()) {
    const record = JSON.parse(await fs.readFile(path.join(directory, name), 'utf8'));
    if (record?.schemaVersion !== 1 || record?.recordType !== 'workspace' || record?.status !== 'active') continue;
    for (const project of record.projects?.projects || []) {
      if (!project?.name || !project?.path || !project?.deviceId) continue;
      observations.push({
        name: String(project.name),
        path: String(project.path),
        runtimeDeviceId: String(project.deviceId),
        observedAt: String(project.lastSeen || record.lastSeen || record.projects?.lastUpdated || ''),
        workspaceRecordId: record.recordId,
      });
    }
  }
  return observations;
}

function reconcileCandidates(portfolio, observations) {
  const accepted = [];
  const skipped = [];
  for (const observation of observations) {
    const device = resolveDeviceProfile(portfolio, observation.runtimeDeviceId);
    if (!device) {
      skipped.push({ ...observation, reason: 'runtime-device-unbound' });
      continue;
    }
    const exactPath = resolveProjectRecord(portfolio, '', { repoPath: observation.path });
    const matches = exactPath ? [exactPath] : matchingProjectRecords(portfolio, observation.name, { compact: true });
    if (matches.length !== 1) {
      skipped.push({ ...observation, logicalDeviceId: device.recordId,
        reason: matches.length ? 'project-identity-ambiguous' : 'project-unmatched' });
      continue;
    }
    accepted.push({ ...observation, logicalDeviceId: device.recordId,
      projectRecord: matches[0].record, matchBasis: exactPath ? 'exact-path' : matches[0].matchBasis });
  }
  return { accepted, skipped };
}

function deduplicatedObservations(accepted) {
  const byKey = new Map();
  for (const observation of accepted) {
    const key = `${observation.projectRecord.recordId}:${locationIdentityKey({
      deviceId: observation.logicalDeviceId, path: observation.path,
    })}`;
    const current = byKey.get(key);
    if (!current || observation.observedAt > current.observedAt) byKey.set(key, observation);
  }
  return [...byKey.values()].sort((left, right) => (
    left.projectRecord.recordId.localeCompare(right.projectRecord.recordId)
    || left.logicalDeviceId.localeCompare(right.logicalDeviceId)
    || left.observedAt.localeCompare(right.observedAt)
    || comparableProjectPath(left.path).localeCompare(comparableProjectPath(right.path))
  ));
}

export async function reconcileWorkspaceRegistry(root, options) {
  const observations = await readWorkspaceObservations(root);
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const { accepted, skipped } = reconcileCandidates(portfolio, observations);
    const uniqueObservations = deduplicatedObservations(accepted);
    const nextByProject = new Map();
    for (const observation of uniqueObservations) {
      const base = nextByProject.get(observation.projectRecord.recordId) || observation.projectRecord;
      const project = base.project;
      const activeDeviceId = projectActiveDeviceId(project);
      const existingActive = (project.locations || []).find((location) => location.status === 'active');
      const sameActivePath = existingActive && existingActive.deviceId === observation.logicalDeviceId
        && locationIdentityKey(existingActive)
          === locationIdentityKey({ deviceId: observation.logicalDeviceId, path: observation.path });
      const laterForSameActiveDevice = uniqueObservations.some((candidate) => (
        candidate.projectRecord.recordId === observation.projectRecord.recordId
        && candidate.logicalDeviceId === observation.logicalDeviceId
        && candidate.observedAt > observation.observedAt
      ));
      const status = observation.logicalDeviceId === activeDeviceId
        && (sameActivePath || (!existingActive && !laterForSameActiveDevice)) ? 'active' : 'replica';
      const existingLocation = (project.locations || []).find((candidate) => locationIdentityKey(candidate)
        === locationIdentityKey({ deviceId: observation.logicalDeviceId, path: observation.path }));
      const keepExistingEvidence = Boolean(existingLocation)
        && (existingLocation.evidence?.source !== 'workspace-registry'
          || String(existingLocation.lastObservedAt || '') >= observation.observedAt);
      const evidence = keepExistingEvidence
        ? existingLocation.evidence
        : { source: 'workspace-registry', observedAt: observation.observedAt, matchBasis: observation.matchBasis };
      const location = {
        deviceId: observation.logicalDeviceId,
        path: keepExistingEvidence ? existingLocation.path : observation.path,
        status,
        directoryName: existingLocation?.directoryName
          || path.win32.basename(observation.path.replace(/\//g, '\\')) || path.basename(observation.path),
        lastObservedAt: String(existingLocation?.lastObservedAt || '') > observation.observedAt
          ? existingLocation.lastObservedAt : observation.observedAt,
        evidence,
      };
      nextByProject.set(base.recordId, {
        ...base,
        project: {
          ...project,
          activeDeviceId,
          assignedDeviceId: activeDeviceId,
          repositoryNames: project.repositoryNames || [],
          overviewDocuments: project.overviewDocuments || [],
          locations: mergeProjectLocation(project.locations, location),
        },
      });
    }
    const originalById = new Map(portfolio.projects.map((record) => [record.recordId, record]));
    const nextRecords = [...nextByProject.values()].map((record) => {
      const original = originalById.get(record.recordId);
      return JSON.stringify(original?.project) === JSON.stringify(record.project)
        ? original
        : { ...record, updatedAt: isoNow(options) };
    });
    const changedRecords = nextRecords.filter((record) => {
      const original = originalById.get(record.recordId);
      return JSON.stringify(original) !== JSON.stringify(record);
    });
    assertCandidatePortfolio(portfolio, { projects: nextRecords });
    for (const record of nextRecords) await writeRecord(root, 'projects', record, isApply(options), actions);
    return {
      command: 'reconcile-registry',
      status: isApply(options) ? 'applied' : 'dry-run',
      observedCount: observations.length,
      acceptedCount: uniqueObservations.length,
      matchedProjectCount: nextRecords.length,
      updatedProjectCount: changedRecords.length,
      skippedCount: skipped.length,
      skipped,
    };
  });
}
