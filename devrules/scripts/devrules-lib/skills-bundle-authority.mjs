import fs from 'node:fs/promises';
import path from 'node:path';
import { currentDeviceId } from './device-registry.mjs';
import { normalizeRel, nowIso } from './fs-actions.mjs';
import { collectSkillsInventory } from './skills-inventory.mjs';
import { applyCoreSkillMirror, publicCoreSkillSnapshot, readCanonicalSkillTree } from './skills-core-contract.mjs';
import { inspectGitRepository } from './git-repository.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { defaultBundlePath, existing, readBundleManifest, readSkillsBundleAuthorityPolicy } from './skills-bundle-source.mjs';
import { compareText, skillIdIsValid } from './skills-bundle-manifest.mjs';
import { containedPath, projectionKey, projectionTree, readBundleSkillTree, readProjectionState, statePath, writeProjectionState } from './skills-bundle-projections.mjs';
import { buildSkillsBundleStatus, gitAuthority } from './skills-bundle-status.mjs';

export { readMaintainedSkillsBundle, readVerifiedMaintainedSkillsBundle, readSkillsBundleAuthorityPolicy } from './skills-bundle-source.mjs';
export { buildSkillsBundleStatus, commandSkillsBundleStatus } from './skills-bundle-status.mjs';
export { commandSkillsBundleBootstrap } from './skills-bundle-bootstrap.mjs';
export { commandSkillsBundleSync } from './skills-bundle-sync.mjs';

function manifestPayload(manifest, skills) {
  const payload = Object.fromEntries(
    Object.entries(manifest || {}).filter(([key]) => key !== 'path'),
  );
  return {
    ...payload,
    schemaVersion: 1,
    bundleId: manifest.bundleId,
    repository: manifest.repository,
    skills: [...skills].sort((left, right) => compareText(left.id, right.id)),
  };
}

function bundleDomainForSkill(skillId, requestedDomain) {
  const domain = String(requestedDomain || '').trim().toLowerCase();
  if (domain) {
    if (!skillIdIsValid(domain)) throw new Error(`invalid skills bundle domain: ${domain}`);
    return domain;
  }
  const known = [
    ['long-novel-framework', 'long-novel'],
    ['long-novel-writing', 'long-novel'],
    ['novel-package-workflow', 'long-novel'],
    ['plan-game-production', 'game'],
    ['develop-game', 'game'],
    ['run-game-production', 'game'],
    ['integrate-game-production-tools', 'game'],
    ['ui-visual-quality', 'ui'],
    ['ui-fidelity-engineering', 'ui'],
    ['short-story-writing', 'short-story'],
    ['short-story-series-concepts', 'short-story'],
    ['short-story-concept-to-prompt', 'short-story'],
    ['zhihu-short-story-writing', 'short-story'],
  ];
  const inferred = known.find(([id]) => id === skillId)?.[1];
  if (inferred) return inferred;
  throw new Error(`skills bundle register requires --domain <domain> for unknown Skill: ${skillId}`);
}

function chooseBundleSource(inventory, skillId, surface) {
  const candidates = inventory.definitions
    .filter((definition) => definition.skillId === skillId)
    .filter((definition) => !surface || definition.surface === surface || definition.surfaces?.includes(surface))
    .filter((definition) => definition.scope !== 'host')
    .sort((left, right) => (
      Number(right.authority) - Number(left.authority)
      || Number(left.project) - Number(right.project)
      || left.priority - right.priority
      || compareText(left.discoveryPath, right.discoveryPath)
    ));
  return candidates[0] || null;
}

async function authorityMutationGuard(policy, repo, options) {
  const git = await inspectGitRepository(repo, { fetch: options.fetch === true });
  const remoteAuthority = git.remote
    ? gitAuthority(git, policy)
    : { expected: policy.repository, actual: '', matches: false };
  if (!git.remote || !remoteAuthority.matches) {
    throw new Error('skills bundle register requires a Git worktree whose remote matches the declared private authority repository');
  }
  if (options.fetch === true && git.fetch?.attempted && !git.fetch.ok) {
    throw new Error(`skills bundle register cannot verify the authority remote: ${git.fetch.error || 'fetch failed'}`);
  }
  if (git.dirty) throw new Error('skills bundle register requires a clean authority source clone');
  if (git.ahead > 0 || git.behind > 0) {
    throw new Error('skills bundle register requires the authority source clone to be synchronized with its remote');
  }
  if (options.apply === true && options.fetch !== true) {
    throw new Error('skills bundle register --apply requires --fetch so a remote-ahead authority cannot be missed');
  }
  return { git, remoteAuthority };
}

async function writeBundleSkillTree(repo, target, sourceTree) {
  const targetStat = await fs.lstat(target).catch(() => null);
  if (targetStat?.isSymbolicLink()) throw new Error(`Canonical bundle path is a symlink: ${target}`);
  if (targetStat && !targetStat.isDirectory()) throw new Error(`Canonical bundle path is not a directory: ${target}`);
  if (targetStat) {
    const existingTree = await readCanonicalSkillTree(sourceTree.id, target).catch(() => ({ files: [], issues: [] }));
    if (existingTree.files.length || existingTree.issues.length) {
      throw new Error(`Refusing to overwrite an existing canonical bundle path: ${normalizeRel(target)}`);
    }
  }
  await fs.mkdir(target, { recursive: true });
  for (const file of sourceTree.files) {
    await atomicWriteFile(containedPath(target, file.path, `canonical file for ${sourceTree.id}`), file.buffer, { mode: 0o644 });
  }
}

export async function commandSkillsBundleRegister(options, context) {
  const skillId = String(options.skill || '').trim().toLowerCase();
  if (!skillIdIsValid(skillId)) throw new Error('skills bundle register requires --skill <lowercase-kebab-id>');
  const policy = await readSkillsBundleAuthorityPolicy(options);
  const repo = defaultBundlePath(policy, options);
  if (!(await existing(repo))) throw new Error(`skills bundle authority source clone does not exist: ${repo}`);
  const { git, remoteAuthority } = await authorityMutationGuard(policy, repo, options);
  const manifest = await readBundleManifest(repo, policy);
  const existingDeclaration = manifest.skills.find((entry) => entry.id === skillId);
  if (existingDeclaration) {
    const result = {
      schemaVersion: 1,
      command: 'skills bundle register',
      mode: 'current',
      authority: { repository: policy.repository, repo, sourceState: 'current' },
      declaration: existingDeclaration,
      actions: [],
      next: 'Skill is already maintained by the unified authority bundle',
    };
    context.output(result, options, (data) => console.log(`Skills bundle register: ${data.mode} (${data.declaration.id})`));
    return result;
  }
  const domain = bundleDomainForSkill(skillId, options.domain);
  const inventory = await collectSkillsInventory(options);
  const definition = chooseBundleSource(inventory, skillId, options.surface);
  if (!definition) {
    const suffix = options.surface ? ` on surface ${options.surface}` : '';
    throw new Error(`Cannot find a non-host local source for Skill ${skillId}${suffix}; scan the correct project root or pass --surface`);
  }
  const sourceRoot = definition.realPath || definition.discoveryPath;
  const sourceTree = await readCanonicalSkillTree(skillId, sourceRoot);
  if (sourceTree.issues.length) {
    throw new Error(`Cannot register ${skillId}: ${sourceTree.issues.map((issue) => issue.message).join('; ')}`);
  }
  const declaration = {
    id: skillId,
    domain,
    path: `skills/${domain}/${skillId}`,
    note: `Registered from ${definition.surface}/${definition.scope}; the source path is not authoritative after registration.`,
  };
  const action = {
    action: 'register-maintained-skill',
    skillId,
    domain,
    source: normalizeRel(sourceRoot),
    sourceSurface: definition.surface,
    target: declaration.path,
  };
  if (options.apply !== true) {
    const result = {
      schemaVersion: 1,
      command: 'skills bundle register',
      mode: 'dry-run',
      authority: {
        repository: policy.repository,
        repo,
        sourceState: options.fetch === true ? 'current' : 'remote-unchecked',
        remote: remoteAuthority.actual,
        head: git.head,
      },
      declaration,
      actions: [action],
      next: 'rerun with --fetch --apply to add the Skill to the authority bundle; review, validate, commit, and push afterward',
    };
    context.output(result, options, (data) => console.log(`Skills bundle register: ${data.mode} (${data.skillId})`));
    return result;
  }
  const lockPath = path.join(path.dirname(statePath(options)), 'bundle-register.lock');
  await withFileLock(lockPath, async () => {
    const currentManifest = await readBundleManifest(repo, policy);
    if (currentManifest.skills.some((entry) => entry.id === skillId)) return;
    const target = containedPath(repo, declaration.path, `canonical path for ${skillId}`);
    await writeBundleSkillTree(repo, target, sourceTree);
    await atomicWriteFile(
      path.join(repo, policy.manifestPath),
      `${JSON.stringify(manifestPayload(currentManifest, [...currentManifest.skills, declaration]), null, 2)}\n`,
      { mode: 0o644 },
    );
  });
  const result = {
    schemaVersion: 1,
    command: 'skills bundle register',
    mode: 'applied',
    authority: {
      repository: policy.repository,
      repo,
      sourceState: 'local-source-dirty',
      remote: remoteAuthority.actual,
      head: git.head,
    },
    declaration,
    actions: [action],
    next: 'review and validate the authority source, then commit and push it before running skills bundle sync on other devices',
  };
  context.output(result, options, (data) => console.log(`Skills bundle register: ${data.mode} (${data.skillId})`));
  return result;
}

export async function commandSkillsBundleAdopt(options, context) {
  const skillId = String(options.skill || '').trim();
  const surface = String(options.surface || '').trim();
  if (!skillId) throw new Error('skills bundle adopt requires --skill <id>');
  if (!surface) throw new Error('skills bundle adopt requires --surface <surface>');
  const status = await buildSkillsBundleStatus({ ...options, fetch: options.fetch === true });
  const skill = status.skills.find((entry) => entry.id === skillId);
  if (!skill) throw new Error(`Skill is not declared by the bundle authority: ${skillId}`);
  const projection = skill.projections.find((entry) => entry.surface === surface);
  if (!projection || projection.state === 'missing') throw new Error(`No local projection exists for ${skillId} on ${surface}`);
  if (projection.state === 'invalid') throw new Error(`Cannot adopt invalid projection for ${skillId} on ${surface}`);
  if (status.authority.remoteMatches !== true
    || !['current', 'remote-unchecked'].includes(status.authority.sourceState)) {
    throw new Error('Skills bundle adopt requires a verified authority repository before importing local work');
  }
  const git = status.authority.git;
  if (!git?.head || !git.upstream || git.head !== git.upstreamSha
    || git.dirty || git.ahead !== 0 || git.behind !== 0) {
    throw new Error('Skills bundle adopt requires a clean, synchronized authority source clone before importing local work');
  }
  const target = containedPath(status.authority.repo, skill.path, `canonical path for ${skillId}`);
  const source = await projectionTree(null, projection.path);
  const existingCanonical = await readBundleSkillTree(status.authority.repo, { id: skillId, path: skill.path });
  const state = (await readProjectionState(options)).value;
  const previous = state.projections[projectionKey(projection.path)];
  if (previous?.baseDigest && projection.digest !== previous.baseDigest && existingCanonical.digest !== previous.baseDigest && existingCanonical.digest !== projection.digest) {
    throw new Error(`Local and authority changes diverged for ${skillId}; resolve the three-way conflict before adopt`);
  }
  const action = { action: 'adopt-local-projection', skillId, surface, source: normalizeRel(projection.path), target: normalizeRel(target), digest: source.digest };
  if (options.apply !== true) {
    const result = { ...status, command: 'skills bundle adopt', mode: 'dry-run', selection: { skillId, surface }, actions: [action] };
    context.output(result, options, (data) => console.log(`Skills bundle adopt: ${data.mode} (${data.skillId}/${data.surface})`));
    return result;
  }
  const targetStat = await fs.lstat(target).catch(() => null);
  if (targetStat?.isSymbolicLink()) throw new Error(`Canonical bundle path is a symlink: ${target}`);
  await fs.mkdir(target, { recursive: true });
  await applyCoreSkillMirror(status.authority.repo, source, existingCanonical.digest ? publicCoreSkillSnapshot(existingCanonical) : null, {
    root: target,
    files: existingCanonical.files,
    safeToWrite: true,
  });
  const nextState = {
    schemaVersion: 1,
    bundleId: status.authority.bundleId,
    repository: status.authority.repository,
    deviceId: currentDeviceId(),
    updatedAt: nowIso(),
    projections: { ...(state.projections || {}) },
  };
  nextState.projections[projectionKey(projection.path)] = {
    skillId,
    domain: skill.domain,
    surface: projection.surface,
    scope: projection.scope,
    path: normalizeRel(projection.path),
    baseDigest: source.digest,
    sourceCommit: '',
    updatedAt: nowIso(),
  };
  await writeProjectionState(options, nextState);
  const result = {
    ...status,
    command: 'skills bundle adopt',
    mode: 'applied',
    selection: { skillId, surface },
    actions: [
      action,
      { action: 'record-projection-base', path: normalizeRel(projection.path), baseDigest: source.digest },
      { action: 'authority-source-now-dirty', path: normalizeRel(status.authority.repo) },
    ],
    next: 'review, validate, commit, and push the authority repository before projecting to other devices',
  };
  context.output(result, options, (data) => console.log(`Skills bundle adopt: ${data.mode} (${data.skillId}/${data.surface})`));
  return result;
}
