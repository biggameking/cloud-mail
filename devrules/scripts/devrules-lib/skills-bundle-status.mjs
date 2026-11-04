import path from 'node:path';
import { currentDeviceId } from './device-registry.mjs';
import { normalizeRel, nowIso } from './fs-actions.mjs';
import { collectSkillsInventory } from './skills-inventory.mjs';
import { inspectGitRepository, parseGitHubRemote } from './git-repository.mjs';
import { defaultBundlePath, inspectBootstrapTarget, readBundleManifest, readSkillsBundleAuthorityPolicy } from './skills-bundle-source.mjs';
import { buildProjectionRecords, readBundleSkillTree, readProjectionState } from './skills-bundle-projections.mjs';

function publicProjection(item) {
  return {
    surface: item.surface,
    scope: item.scope,
    path: item.path,
    state: item.state,
    digest: item.digest,
    expectedDigest: item.expectedDigest,
    baseDigest: item.baseDigest || '',
    reason: item.reason || '',
  };
}

export function gitAuthority(git, policy) {
  const remote = parseGitHubRemote(git?.remote || '');
  const expected = String(policy.repository || '').toLowerCase();
  const actual = remote?.nameWithOwner?.toLowerCase() || '';
  return {
    expected: policy.repository,
    actual: remote?.nameWithOwner || '',
    matches: Boolean(actual && actual === expected),
  };
}

function sourceRepositoryState(git, remoteAuthority, fetchRequested) {
  if (!git) return { state: 'missing', reason: 'bundle source clone is not a Git worktree' };
  if (!remoteAuthority.matches) return { state: 'wrong-remote', reason: 'bundle source clone does not point to the declared private authority repository' };
  if (fetchRequested && git.fetch?.attempted && !git.fetch.ok) return { state: 'remote-unverified', reason: 'bundle authority fetch failed' };
  if (git.dirty) return { state: 'local-source-dirty', reason: 'bundle authority source clone has uncommitted changes' };
  if (git.ahead > 0 && git.behind > 0) return { state: 'diverged', reason: 'bundle authority source clone diverged from its upstream' };
  if (git.behind > 0) return { state: 'remote-ahead', reason: 'bundle authority remote is ahead of this device' };
  if (git.ahead > 0) return { state: 'local-source-ahead', reason: 'bundle authority source clone has unpublished commits' };
  if (fetchRequested !== true) return { state: 'remote-unchecked', reason: 'bundle authority remote freshness was not fetched' };
  return { state: 'current', reason: '' };
}

function bundleStatusFrom({ policy, repo, manifest, git, remoteAuthority, sourceState, records, projectionState, fetched }) {
  const sourceIssues = [];
  const sourceBySkill = new Map(records.map((record) => [record.skillId, record.source]));
  for (const [skillId, source] of sourceBySkill) {
    for (const issue of source?.issues || []) {
      sourceIssues.push({
        kind: `bundle-source-${issue.kind}`,
        skillId,
        path: issue.path || '',
        message: `${skillId}: ${issue.message}`,
      });
    }
  }
  if (sourceState.state !== 'current' && sourceState.state !== 'remote-unchecked') sourceIssues.push({ kind: `bundle-${sourceState.state}`, message: sourceState.reason });
  if (sourceState.state === 'remote-unchecked') sourceIssues.push({ kind: 'bundle-remote-unchecked', message: sourceState.reason });
  if (!remoteAuthority.matches && git) sourceIssues.push({ kind: 'bundle-wrong-remote', message: sourceState.reason });
  const projectionIssues = records
    .filter((record) => ['local-drift', 'invalid'].includes(record.state))
    .map((record) => ({
      kind: `bundle-projection-${record.state}`,
      skillId: record.skillId,
      surface: record.surface,
      path: normalizeRel(record.path),
      message: record.reason,
    }));
  const missing = records.filter((record) => record.state === 'missing');
  const stale = records.filter((record) => record.state === 'stale');
  const current = records.filter((record) => record.state === 'current');
  const hardIssues = [...sourceIssues.filter((issue) => issue.kind !== 'bundle-remote-unchecked'), ...projectionIssues];
  const status = hardIssues.length || !manifest
    ? 'fail'
    : sourceState.state === 'remote-unchecked' || stale.length || missing.length || !fetched
      ? 'warn'
      : 'pass';
  return {
    schemaVersion: 1,
    command: 'skills bundle status',
    checkedAt: nowIso(),
    deviceId: currentDeviceId(),
    status,
    authority: {
      bundleId: policy.bundleId,
      repository: policy.repository,
      accountRef: policy.accountRef,
      visibility: policy.visibility,
      enforcement: policy.enforcement,
      policyPath: policy.path,
      repo,
      manifestPath: manifest?.path || path.join(repo, policy.manifestPath),
      manifestPresent: Boolean(manifest),
      remote: git?.remote || '',
      remoteMatches: remoteAuthority.matches,
      remoteExpected: remoteAuthority.expected,
      remoteActual: remoteAuthority.actual,
      sourceState: sourceState.state,
      sourceReason: sourceState.reason,
      remoteFreshness: fetched ? 'verified' : 'unchecked',
      git: git ? {
        branch: git.branch,
        head: git.head,
        upstream: git.upstream,
        upstreamSha: git.upstreamSha,
        ahead: git.ahead,
        behind: git.behind,
        dirty: git.dirty,
        fetch: git.fetch,
      } : null,
    },
    summary: {
      declared: manifest?.skills.length || 0,
      projections: records.length,
      current: current.length,
      stale: stale.length,
      missing: missing.length,
      localDrift: records.filter((record) => record.state === 'local-drift').length,
      invalid: records.filter((record) => record.state === 'invalid').length,
      sourceIssues: sourceIssues.length,
      projectionIssues: projectionIssues.length,
    },
    skills: (manifest?.skills || []).map((declaration) => ({
      id: declaration.id,
      domain: declaration.domain,
      path: declaration.path,
      declaredSurfaces: declaration.surfaces || [],
      sourceDigest: records.find((record) => record.skillId === declaration.id)?.expectedDigest || '',
      projections: records.filter((record) => record.skillId === declaration.id).map(publicProjection),
    })),
    issues: [...sourceIssues, ...projectionIssues],
    statePath: normalizeRel(projectionState.path),
    fetched,
  };
}

export function fetchedAuthorityProof(status) {
  const authority = status?.authority;
  const git = authority?.git;
  if (
    !authority
    || authority.remoteMatches !== true
    || authority.sourceState !== 'current'
    || !git
    || git.fetch?.attempted !== true
    || git.fetch.ok !== true
    || !git.head
    || git.head !== git.upstreamSha
    || git.ahead !== 0
    || git.behind !== 0
    || git.dirty !== false
  ) return null;
  return {
    remote: git.remote,
    upstream: git.upstream,
    head: git.head,
    upstreamSha: git.upstreamSha,
    fetch: git.fetch,
  };
}

export function fastForwardedAuthorityProof(fetchedStatus, finalStatus) {
  const fetchedAuthority = fetchedStatus?.authority;
  const fetchedGit = fetchedAuthority?.git;
  const finalAuthority = finalStatus?.authority;
  const finalGit = finalAuthority?.git;
  if (
    !fetchedAuthority
    || fetchedAuthority.remoteMatches !== true
    || !fetchedGit
    || fetchedGit.fetch?.attempted !== true
    || fetchedGit.fetch.ok !== true
    || fetchedGit.ahead !== 0
    || fetchedGit.behind <= 0
    || !fetchedGit.upstreamSha
    || !finalAuthority
    || finalAuthority.remoteMatches !== true
    || !finalGit
    || finalGit.head !== fetchedGit.upstreamSha
    || finalGit.upstreamSha !== fetchedGit.upstreamSha
    || finalGit.ahead !== 0
    || finalGit.behind !== 0
    || finalGit.dirty !== false
  ) return null;
  return {
    remote: fetchedGit.remote,
    upstream: fetchedGit.upstream,
    head: finalGit.head,
    upstreamSha: finalGit.upstreamSha,
    fetch: fetchedGit.fetch,
  };
}

export function reuseFetchedAuthority(status, proof) {
  const authority = status?.authority;
  const git = authority?.git;
  if (
    !proof
    || !authority
    || authority.remoteMatches !== true
    || !git
    || git.remote !== proof.remote
    || git.upstream !== proof.upstream
    || git.head !== proof.head
    || git.upstreamSha !== proof.upstreamSha
    || git.ahead !== 0
    || git.behind !== 0
    || git.dirty !== false
  ) return status;
  const issues = (status.issues || []).filter((issue) => issue.kind !== 'bundle-remote-unchecked');
  const removedRemoteWarning = issues.length !== (status.issues || []).length;
  return {
    ...status,
    status: status.status === 'warn'
      && removedRemoteWarning
      && !issues.length
      && status.summary?.stale === 0
      && status.summary?.missing === 0
      ? 'pass'
      : status.status,
    fetched: true,
    issues,
    summary: removedRemoteWarning
      ? { ...status.summary, sourceIssues: Math.max(0, (status.summary?.sourceIssues || 0) - 1) }
      : status.summary,
    authority: {
      ...authority,
      sourceState: 'current',
      sourceReason: '',
      remoteFreshness: 'verified',
      git: { ...git, fetch: proof.fetch },
    },
  };
}

export async function buildSkillsBundleStatus(options = {}) {
  const policy = await readSkillsBundleAuthorityPolicy(options);
  const repo = defaultBundlePath(policy, options);
  const projectionState = await readProjectionState(options);
  const bootstrapTarget = await inspectBootstrapTarget(repo);
  if (['missing', 'empty'].includes(bootstrapTarget.state)) {
    return bundleStatusFrom({
      policy,
      repo,
      manifest: null,
      git: null,
      remoteAuthority: { expected: policy.repository, actual: '', matches: false },
      sourceState: { state: 'missing', reason: 'bundle authority source clone does not exist on this device' },
      records: [],
      projectionState,
      fetched: false,
    });
  }
  let manifest = null;
  let manifestError = null;
  try {
    manifest = await readBundleManifest(repo, policy);
  } catch (error) {
    manifestError = { kind: 'bundle-manifest-invalid', message: error.message };
  }
  const git = await inspectGitRepository(repo, { fetch: options.fetch === true });
  const remoteAuthority = git.remote ? gitAuthority(git, policy) : { expected: policy.repository, actual: '', matches: false };
  const sourceState = sourceRepositoryState(git, remoteAuthority, options.fetch === true);
  const sourceTrees = new Map();
  const records = [];
  if (manifest) {
    for (const declaration of manifest.skills) sourceTrees.set(declaration.id, await readBundleSkillTree(repo, declaration));
    const inventory = await collectSkillsInventory(options);
    records.push(...await buildProjectionRecords({
      inventory,
      declarations: manifest.skills,
      sourceTrees,
      projectionState: projectionState.value,
      policy,
    }));
  }
  const result = bundleStatusFrom({
    policy,
    repo,
    manifest,
    git,
    remoteAuthority,
    sourceState,
    records,
    projectionState,
    fetched: options.fetch === true && Boolean(git.fetch?.ok),
  });
  if (manifestError) {
    result.status = 'fail';
    result.issues.unshift(manifestError);
    result.authority.manifestError = manifestError.message;
  }
  return result;
}

export async function commandSkillsBundleStatus(options, context) {
  const result = await buildSkillsBundleStatus(options);
  context.output(result, options, (data) => {
    console.log(`Skills bundle authority: ${data.status}`);
    console.log(`Repository: ${data.authority.repository}; source: ${data.authority.sourceState}`);
    console.log(`Projections: ${data.summary.current} current, ${data.summary.stale} stale, ${data.summary.localDrift} local-drift, ${data.summary.missing} missing`);
    for (const issue of data.issues || []) console.log(`- ${issue.message}`);
  });
  return result;
}
