import fs from 'node:fs/promises';
import path from 'node:path';

import { runGit } from '../git-repository.mjs';
import { inspectCommittedReleaseRecommendation } from '../source-release-plan.mjs';
import {
  finalizationDigest,
  normalizeFinalizationManifest,
} from './contract.mjs';
import {
  inspectFinalizationGitState,
  publicFinalizationGitState,
} from './git-state.mjs';

const IMPACT_RANK = Object.freeze({ internal: 1, docs: 1, fix: 1, feature: 2, breaking: 3 });
const LEVEL_BY_RANK = Object.freeze(['none', 'patch', 'minor', 'major']);
const RANK_BY_LEVEL = Object.freeze({ none: 0, patch: 1, minor: 2, major: 3 });

function compareSemver(left, right) {
  const a = String(left || '0.0.0').split('.').map(Number);
  const b = String(right || '0.0.0').split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function incrementSemver(version, level) {
  const [major, minor, patch] = String(version || '0.0.0').split('.').map(Number);
  if (level === 'major') return `${major + 1}.0.0`;
  if (level === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function topologicalFeatures(features) {
  const byId = new Map(features.map((feature) => [feature.id, feature]));
  const pending = new Map(features.map((feature) => [feature.id, new Set(feature.dependencies)]));
  const order = [];
  while (pending.size) {
    const ready = features.filter(({ id }) => pending.has(id) && pending.get(id).size === 0);
    if (!ready.length) throw new Error(`feature dependency cycle: ${[...pending.keys()].join(', ')}`);
    for (const feature of ready) {
      order.push(byId.get(feature.id));
      pending.delete(feature.id);
      for (const dependencies of pending.values()) dependencies.delete(feature.id);
    }
  }
  return order;
}

async function latestAnnotatedVersion(repo) {
  const refs = await runGit(repo, [
    'for-each-ref', '--merged=HEAD', '--format=%(refname:short)%09%(objecttype)', 'refs/tags/v*',
  ], { allowFailure: true });
  if (!refs.ok) return '0.0.0';
  return refs.stdout.split(/\r?\n/).map((line) => line.split('\t'))
    .filter(([tag, type]) => type === 'tag' && /^v\d+\.\d+\.\d+$/.test(tag))
    .map(([tag]) => tag.slice(1))
    .sort(compareSemver).at(-1) || '0.0.0';
}

async function readJson(target) {
  return JSON.parse(await fs.readFile(target, 'utf8'));
}

async function automaticTagBlockers(repo, state, tag, features) {
  const blockers = [];
  const targetIsCurrentHead = features.every((feature) => !feature.paths.length && !feature.hunks.length);
  const expectedCommit = targetIsCurrentHead ? state.head : '';
  const localObject = await runGit(repo, ['rev-parse', '--verify', `refs/tags/${tag}`], { allowFailure: true });
  if (localObject.ok) {
    const [localType, localCommit] = await Promise.all([
      runGit(repo, ['cat-file', '-t', `refs/tags/${tag}`], { allowFailure: true }),
      runGit(repo, ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], { allowFailure: true }),
    ]);
    if (localType.stdout !== 'tag' || !expectedCommit || localCommit.stdout !== expectedCommit) {
      blockers.push(`local tag ${tag} already exists outside the planned release target`);
    }
  }
  const remote = await runGit(repo, ['config', `branch.${state.branch}.remote`], { allowFailure: true });
  if (!remote.ok || !remote.stdout) {
    blockers.push(`remote tag preflight for ${tag} has no branch remote`);
    return blockers;
  }
  const remoteRefs = await runGit(repo, [
    'ls-remote', remote.stdout, `refs/tags/${tag}`, `refs/tags/${tag}^{}`,
  ], { allowFailure: true });
  if (!remoteRefs.ok) {
    blockers.push(`remote tag preflight for ${tag} failed`);
    return blockers;
  }
  const rows = remoteRefs.stdout.split(/\r?\n/).filter(Boolean).map((line) => line.split(/\s+/));
  if (rows.length) {
    const object = rows.find(([, ref]) => ref === `refs/tags/${tag}`)?.[0] || '';
    const commit = rows.find(([, ref]) => ref === `refs/tags/${tag}^{}`)?.[0] || '';
    if (!object || !expectedCommit || commit !== expectedCommit) {
      blockers.push(`remote annotated tag ${tag} already exists outside the planned release target`);
    }
  }
  return blockers;
}

async function releaseContext(repo, state, manifest, features, excluded) {
  const templateManifest = await readJson(path.join(repo, 'template.json')).catch(() => null);
  const packageManifest = await readJson(path.join(repo, 'package.json')).catch(() => null);
  const adapter = templateManifest?.templateId && await fs.stat(path.join(repo, 'workflows', 'devrules-finalization.md')).catch(() => null)
    ? 'devrules-shared-template'
    : 'generic-git';
  const accumulated = adapter === 'devrules-shared-template'
    ? await inspectCommittedReleaseRecommendation(repo)
    : null;
  const baselineVersion = accumulated?.latestRelease?.version || await latestAnnotatedVersion(repo);
  const accumulatedRank = RANK_BY_LEVEL[accumulated?.recommendation?.level] || 0;
  const groups = new Map();
  for (const feature of features) {
    const group = groups.get(feature.releaseTrain) || { id: feature.releaseTrain, features: [], rank: 0 };
    group.features.push(feature.id);
    group.rank = Math.max(group.rank, IMPACT_RANK[feature.impact]);
    groups.set(feature.releaseTrain, group);
  }
  const releaseGroups = [...groups.values()].map((group) => {
    const releaseRank = adapter === 'devrules-shared-template'
      ? Math.max(group.rank, accumulatedRank)
      : group.rank;
    return {
      id: group.id,
      features: group.features,
      level: LEVEL_BY_RANK[releaseRank],
      taskLevel: LEVEL_BY_RANK[group.rank],
      accumulatedLevel: adapter === 'devrules-shared-template'
        ? accumulated?.recommendation?.level || 'none'
        : 'not-applicable',
      baselineVersion,
      recommendedVersion: incrementSemver(baselineVersion, LEVEL_BY_RANK[releaseRank]),
    };
  });
  const parallelDeferred = adapter === 'devrules-shared-template'
    && manifest.release.mode === 'auto'
    && excluded.length > 0;
  const effectiveMode = parallelDeferred ? 'checkpoint' : manifest.release.mode;
  const blockers = [];
  if (effectiveMode === 'auto') {
    if (releaseGroups.length !== 1) blockers.push('automatic publication requires exactly one release train per repository transaction');
    const recommended = releaseGroups[0]?.recommendedVersion || '';
    if (!manifest.release.version) blockers.push(`release.version must materialize the recommended version ${recommended}`);
    else if (compareSemver(manifest.release.version, recommended) < 0) {
      blockers.push(`release.version ${manifest.release.version} is below the required ${recommended}`);
    }
    const candidateVersion = adapter === 'devrules-shared-template'
      ? String(templateManifest?.version || '')
      : String(packageManifest?.version || '');
    if (!candidateVersion) blockers.push(`${adapter} has no machine-readable candidate version`);
    else if (manifest.release.version && candidateVersion !== manifest.release.version) {
      blockers.push(`candidate metadata version ${candidateVersion} does not match release.version ${manifest.release.version}`);
    }
    if (manifest.release.version) {
      blockers.push(...await automaticTagBlockers(repo, state, `v${manifest.release.version}`, features));
      // A repository that carries a project showcase publishes it with the
      // release: the page must already be reviewed and rebuilt for this version.
      const { projectShowcaseReleaseIssues } = await import('../project-showcase/core.mjs');
      for (const issue of await projectShowcaseReleaseIssues(repo, { expectedVersion: manifest.release.version })) {
        blockers.push(`project showcase: ${issue}`);
      }
    }
  }
  return {
    adapter,
    requestedMode: manifest.release.mode,
    mode: effectiveMode,
    decision: parallelDeferred
      ? 'release-deferred-parallel-delta'
      : effectiveMode === 'auto'
        ? 'release-selected'
        : effectiveMode === 'checkpoint'
          ? 'checkpoint-selected'
          : 'local-only-selected',
    deferred: parallelDeferred,
    deferredReason: parallelDeferred
      ? `${excluded.length} excluded delta unit(s) remain owned by parallel tasks`
      : '',
    requestedVersion: manifest.release.version,
    requestedTag: manifest.release.version ? `v${manifest.release.version}` : '',
    tag: effectiveMode === 'auto' && manifest.release.version ? `v${manifest.release.version}` : '',
    accumulated: accumulated ? {
      latestRelease: accumulated.latestRelease,
      recommendation: accumulated.recommendation,
    } : null,
    groups: releaseGroups,
    blockers,
  };
}

function addOwner(map, key, featureId) {
  const owners = map.get(key) || [];
  owners.push(featureId);
  map.set(key, owners);
}

async function featureCommitExists(repo, commit) {
  if (!commit) return false;
  const resolved = await runGit(repo, ['rev-parse', '--verify', `${commit}^{commit}`], { allowFailure: true });
  if (!resolved.ok) return false;
  const ancestor = await runGit(repo, ['merge-base', '--is-ancestor', resolved.stdout, 'HEAD'], { allowFailure: true });
  return ancestor.ok ? resolved.stdout : false;
}

async function buildOwnership(repo, state, manifest, order) {
  const blockers = [];
  const fileByPath = new Map(state.files.map((file) => [file.path, file]));
  const hunkById = new Map(state.files.flatMap((file) => file.hunks.map((hunk) => [hunk.id, { file, hunk }])));
  const fullOwners = new Map();
  const hunkOwners = new Map();
  for (const feature of order) {
    for (const ownedPath of feature.paths) addOwner(fullOwners, ownedPath, feature.id);
    for (const hunk of feature.hunks) addOwner(hunkOwners, hunk, feature.id);
  }
  for (const ownedPath of fullOwners.keys()) {
    if (!fileByPath.has(ownedPath)) blockers.push(`owned path has no current change: ${ownedPath}`);
  }
  for (const hunk of hunkOwners.keys()) {
    if (!hunkById.has(hunk)) blockers.push(`owned hunk is not present in the current delta: ${hunk}`);
  }
  const excludedPaths = new Set(manifest.excludedPaths);
  const excludedHunks = new Set(manifest.excludedHunks);
  const unitsByFeature = new Map(order.map(({ id }) => [id, []]));
  const excluded = [];
  for (const file of state.files) {
    const pathOwners = fullOwners.get(file.path) || [];
    const fileHunkOwners = file.hunks.flatMap((hunk) => hunkOwners.get(hunk.id) || []);
    if (excludedPaths.has(file.path)) {
      if (pathOwners.length || fileHunkOwners.length) blockers.push(`excluded path is also feature-owned: ${file.path}`);
      excluded.push({ type: 'path', path: file.path, digest: file.diffDigest || file.contentDigest });
      continue;
    }
    if (fileHunkOwners.length) {
      if (file.kind !== 'text') blockers.push(`hunk ownership is supported only for tracked text changes: ${file.path}`);
      if (pathOwners.length) blockers.push(`path and hunk ownership cannot be mixed for ${file.path}`);
      for (const hunk of file.hunks) {
        const owners = hunkOwners.get(hunk.id) || [];
        if (excludedHunks.has(hunk.id)) {
          if (owners.length) blockers.push(`excluded hunk is also feature-owned: ${hunk.id}`);
          excluded.push({ type: 'hunk', path: file.path, id: hunk.id, digest: hunk.digest });
        } else if (owners.length !== 1) {
          blockers.push(`${owners.length ? 'multiply-owned' : 'unowned'} hunk ${hunk.id} in ${file.path}`);
        } else {
          unitsByFeature.get(owners[0]).push({ type: 'hunk', path: file.path, id: hunk.id, digest: hunk.digest });
        }
      }
    } else if (pathOwners.length !== 1) {
      blockers.push(`${pathOwners.length ? 'multiply-owned' : 'unowned'} path ${file.path}`);
    } else {
      unitsByFeature.get(pathOwners[0]).push({
        type: 'path',
        path: file.path,
        digest: file.diffDigest || file.contentDigest,
      });
    }
  }
  const features = [];
  for (const feature of order) {
    const featureBlockers = [];
    const units = unitsByFeature.get(feature.id);
    const existingCommit = await featureCommitExists(repo, feature.existingCommit);
    if (feature.existingCommit && !existingCommit) featureBlockers.push(`existing commit is not reachable from HEAD: ${feature.existingCommit}`);
    if (!units.length && !existingCommit) featureBlockers.push('feature has no current owned delta or reachable existing commit');
    for (const criterion of feature.acceptance) {
      const current = criterion.evidence.filter((item) => item.status === 'pass' && item.workspaceFingerprint === state.fingerprint);
      if (!current.length) featureBlockers.push(`acceptance ${criterion.id} lacks passing evidence for ${state.fingerprint}`);
    }
    blockers.push(...featureBlockers.map((reason) => `${feature.id}: ${reason}`));
    features.push({
      id: feature.id,
      title: feature.title,
      impact: feature.impact,
      dependencies: feature.dependencies,
      releaseTrain: feature.releaseTrain,
      commitMessage: feature.commitMessage,
      status: featureBlockers.length ? 'blocked' : existingCommit && !units.length ? 'committed' : 'ready',
      existingCommit: existingCommit || '',
      acceptance: feature.acceptance.map((criterion) => ({
        id: criterion.id,
        status: criterion.evidence.some((item) => item.status === 'pass' && item.workspaceFingerprint === state.fingerprint)
          ? 'pass'
          : 'blocked',
      })),
      units,
      blockers: featureBlockers,
    });
  }
  return { features, excluded, blockers };
}

function repositoryBlockers(state, manifest) {
  const blockers = [];
  if (state.detached) blockers.push('HEAD is detached');
  if (!state.upstream) blockers.push('current branch has no upstream');
  if (state.relation === 'behind' || state.relation === 'diverged' || state.relation === 'invalid') {
    blockers.push(`repository relation is ${state.relation}`);
  }
  if (state.stagedPaths.length) blockers.push(`existing staged changes must be resolved first: ${state.stagedPaths.join(', ')}`);
  if (manifest.repository.expectedBranch && manifest.repository.expectedBranch !== state.branch) {
    blockers.push(`expected branch ${manifest.repository.expectedBranch}, observed ${state.branch || 'DETACHED'}`);
  }
  if (manifest.repository.expectedHead && manifest.repository.expectedHead !== state.head) {
    blockers.push(`expected HEAD ${manifest.repository.expectedHead}, observed ${state.head}`);
  }
  if (manifest.repository.expectedUpstream && manifest.repository.expectedUpstream !== state.upstream) {
    blockers.push(`expected upstream ${manifest.repository.expectedUpstream}, observed ${state.upstream || 'none'}`);
  }
  return blockers;
}

async function aheadCommitAccounting(repo, state, ownership) {
  if (!state.upstream || !state.ahead) return { commits: [], blockers: [] };
  const observed = await runGit(repo, ['rev-list', '--reverse', `${state.upstream}..HEAD`], { allowFailure: true });
  if (!observed.ok) {
    return {
      commits: [],
      blockers: [`local-ahead commit inventory failed: ${observed.stderr || observed.stdout}`],
    };
  }
  const commits = observed.stdout.split(/\r?\n/).filter(Boolean);
  const claimed = new Set(ownership.features.map(({ existingCommit }) => existingCommit).filter(Boolean));
  const unclaimed = commits.filter((commit) => !claimed.has(commit));
  return {
    commits,
    blockers: unclaimed.length
      ? [`local-ahead commits are not assigned to finalization features: ${unclaimed.join(', ')}`]
      : [],
  };
}

export async function planFinalization(repoPath, rawManifest, dependencies = {}) {
  const manifest = normalizeFinalizationManifest(rawManifest);
  const state = dependencies.state || await inspectFinalizationGitState(repoPath);
  const order = topologicalFeatures(manifest.features);
  const ownership = await buildOwnership(state.repo, state, manifest, order);
  const aheadAccounting = await aheadCommitAccounting(state.repo, state, ownership);
  const release = await releaseContext(state.repo, state, manifest, order, ownership.excluded);
  const blockers = [
    ...repositoryBlockers(state, manifest),
    ...ownership.blockers,
    ...aheadAccounting.blockers,
    ...release.blockers,
  ];
  const manifestDigest = finalizationDigest(manifest);
  const transactionId = `finalize-${finalizationDigest({ repo: state.repo, head: state.head, manifestDigest })
    .slice('sha256:'.length, 'sha256:'.length + 24)}`;
  const plan = {
    schemaVersion: 1,
    recordType: 'devrules-finalization-plan',
    command: 'finalize plan',
    status: blockers.length ? 'blocked' : 'ready',
    transactionId,
    manifestDigest,
    workspaceFingerprint: state.fingerprint,
    repository: {
      ...publicFinalizationGitState(state),
      aheadCommits: aheadAccounting.commits,
    },
    atomicBatch: manifest.atomicBatch,
    featureOrder: ownership.features.map(({ id }) => id),
    features: ownership.features,
    excluded: ownership.excluded,
    release,
    blockers: [...new Set(blockers)],
    authority: {
      planIsReadOnly: true,
      applyRequiresExactPlanDigest: true,
      pushRequiresExplicitFlag: true,
      productionDeploymentAuthorized: false,
      forcePushAndTagReplacementProhibited: true,
    },
  };
  plan.planDigest = finalizationDigest(plan);
  return { plan, manifest, state };
}
