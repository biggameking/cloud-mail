import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { normalizeRel } from './fs-actions.mjs';
import { inspectGitRepository, resolveGitEnvironment } from './git-repository.mjs';
import { withFileLock } from './safe-files.mjs';
import { defaultBundlePath, inspectBootstrapTarget, readBundleManifest, readSkillsBundleAuthorityPolicy } from './skills-bundle-source.mjs';
import { readBundleSkillTree, statePath } from './skills-bundle-projections.mjs';
import { buildSkillsBundleStatus, gitAuthority } from './skills-bundle-status.mjs';

const MAINTAINED_BUNDLE_REPOSITORY = 'biggameking/jax-skills';
const MAINTAINED_BUNDLE_REMOTE = `https://github.com/${MAINTAINED_BUNDLE_REPOSITORY}.git`;
const BOOTSTRAP_CLONE_TIMEOUT_MS = 5 * 60_000;
const execFileAsync = promisify(execFile);

async function ensureParentDirectory(target) {
  const parent = path.dirname(target);
  const missing = [];
  let cursor = parent;
  while (true) {
    const stat = await fs.lstat(cursor).catch((error) => {
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    if (stat) {
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error(`bundle authority parent is not a plain directory: ${cursor}`);
      }
      break;
    }
    missing.push(cursor);
    const next = path.dirname(cursor);
    if (next === cursor) break;
    cursor = next;
  }
  await fs.mkdir(parent, { recursive: true });
  return missing;
}

async function removeCreatedDirectories(directories) {
  for (const directory of [...directories].sort((left, right) => right.length - left.length)) {
    await fs.rmdir(directory).catch((error) => {
      if (!['ENOENT', 'ENOTEMPTY'].includes(error?.code)) throw error;
    });
  }
}

async function removeBootstrapTemporaryDirectory(directory) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await fs.rm(directory, { recursive: true, force: true });
      return;
    } catch (error) {
      lastError = error;
      if (!['EBUSY', 'EPERM'].includes(error?.code) || attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 75 * (attempt + 1)));
    }
  }
  throw lastError;
}

function bootstrapRemoteForPolicy(policy) {
  if (policy.repository !== MAINTAINED_BUNDLE_REPOSITORY) {
    throw new Error(`skills bundle bootstrap is restricted to ${MAINTAINED_BUNDLE_REPOSITORY}`);
  }
  return MAINTAINED_BUNDLE_REMOTE;
}

async function cloneBundleAuthority(remote, target, options = {}) {
  const environment = resolveGitEnvironment(
    { ...process.env, ...(options.env || {}) },
    {
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'Never',
      COPYFILE_DISABLE: '1',
      COPY_EXTENDED_ATTRIBUTES_DISABLE: '1',
    },
  );
  try {
    await execFileAsync('git', ['clone', '--origin', 'origin', '--', remote, target], {
      encoding: 'utf8',
      env: environment,
      maxBuffer: 8 * 1024 * 1024,
      timeout: Number(options.cloneTimeout || BOOTSTRAP_CLONE_TIMEOUT_MS),
      windowsHide: true,
    });
  } catch (error) {
    const stderr = String(error?.stderr || error?.stdout || error?.message || '').trim();
    throw new Error(`bundle authority clone failed: ${stderr || 'git clone returned a failure'}`);
  }
}

async function validateBootstrappedAuthority(repo, policy) {
  const manifest = await readBundleManifest(repo, policy);
  const git = await inspectGitRepository(repo, { fetch: false });
  const remoteAuthority = git.remote
    ? gitAuthority(git, policy)
    : { expected: policy.repository, actual: '', matches: false };
  if (!git.remote || !git.remoteTopologyValid || !remoteAuthority.matches) {
    throw new Error(`bootstrapped bundle authority remote must be ${policy.repository}`);
  }
  if (git.dirty || git.ahead > 0 || git.behind > 0 || !git.branch || !git.upstream) {
    throw new Error('bootstrapped bundle authority must be a clean synchronized Git worktree');
  }
  const trees = [];
  for (const declaration of manifest.skills) {
    const tree = await readBundleSkillTree(repo, declaration);
    if (tree.issues.length) {
      throw new Error(`bootstrapped bundle Skill ${declaration.id} is invalid: ${tree.issues.map((issue) => issue.message).join('; ')}`);
    }
    trees.push(tree);
  }
  return { manifest, git, remoteAuthority, trees };
}

export async function bootstrapSkillsBundleAuthority(options = {}) {
  const policy = await readSkillsBundleAuthorityPolicy(options);
  const repo = defaultBundlePath(policy, options);
  const remote = bootstrapRemoteForPolicy(policy);
  const target = await inspectBootstrapTarget(repo);
  const action = {
    action: 'clone-authority-bundle',
    repository: policy.repository,
    remote,
    path: normalizeRel(repo),
    targetState: target.state,
  };

  if (target.state === 'occupied') {
    const current = await buildSkillsBundleStatus({ ...options, fetch: false });
    if (['current', 'remote-unchecked'].includes(current.authority.sourceState)) {
      return {
        schemaVersion: 1,
        command: 'skills bundle bootstrap',
        mode: 'current',
        status: 'pass',
        authority: current.authority,
        actions: [],
        next: 'run skills bundle sync to reconcile projections',
      };
    }
    return {
      schemaVersion: 1,
      command: 'skills bundle bootstrap',
      mode: 'blocked',
      status: 'fail',
      authority: current.authority,
      actions: [action],
      reason: target.reason || 'bundle authority target is not safe to bootstrap',
    };
  }

  if (options.apply !== true) {
    return {
      schemaVersion: 1,
      command: 'skills bundle bootstrap',
      mode: 'dry-run',
      status: 'warn',
      authority: {
        bundleId: policy.bundleId,
        repository: policy.repository,
        repo,
        remote,
        sourceState: 'missing',
      },
      actions: [action],
      next: 'rerun with --apply to clone the verified authority bundle before projecting Skills',
    };
  }

  const lockPath = path.join(path.dirname(statePath(options)), 'bundle-bootstrap.lock');
  try {
    return await withFileLock(lockPath, async () => {
      const lockedTarget = await inspectBootstrapTarget(repo);
      if (lockedTarget.state === 'occupied') {
        const current = await buildSkillsBundleStatus({ ...options, fetch: false });
        if (['current', 'remote-unchecked'].includes(current.authority.sourceState)) {
          return {
            schemaVersion: 1,
            command: 'skills bundle bootstrap',
            mode: 'current',
            status: 'pass',
            authority: current.authority,
            actions: [],
            next: 'run skills bundle sync to reconcile projections',
          };
        }
        throw new Error(lockedTarget.reason || 'bundle authority target is not safe to bootstrap');
      }

      const createdParents = await ensureParentDirectory(repo);
      const temporary = path.join(
        path.dirname(repo),
        `.${path.basename(repo)}.bootstrap-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      );
      let removedEmptyTarget = false;
      let committed = false;
      try {
        await cloneBundleAuthority(remote, temporary, options);
        const validated = await validateBootstrappedAuthority(temporary, policy);
        const finalTarget = await inspectBootstrapTarget(repo);
        if (finalTarget.state === 'occupied') {
          throw new Error(finalTarget.reason || 'bundle authority target changed while bootstrap was running');
        }
        if (finalTarget.state === 'empty') {
          await fs.rmdir(repo);
          removedEmptyTarget = true;
        }
        try {
          await fs.rename(temporary, repo);
        } catch (error) {
          if (removedEmptyTarget) {
            await fs.mkdir(repo, { recursive: false }).catch(() => {});
          }
          throw error;
        }
        committed = true;
        return {
          schemaVersion: 1,
          command: 'skills bundle bootstrap',
          mode: 'applied',
          status: 'pass',
          authority: {
            bundleId: policy.bundleId,
            repository: policy.repository,
            repo,
            remote: validated.remoteAuthority.actual,
            sourceState: 'current',
            branch: validated.git.branch,
            head: validated.git.head,
            manifestPath: path.join(repo, policy.manifestPath),
            declaredSkills: validated.manifest.skills.length,
          },
          actions: [action],
          next: 'run skills bundle sync to project the verified bundle; review, commit, and push only bundle-source changes through the normal Git workflow',
        };
      } finally {
        if (!committed) {
          await removeBootstrapTemporaryDirectory(temporary);
          if (removedEmptyTarget) await fs.mkdir(repo, { recursive: false }).catch(() => {});
          await removeCreatedDirectories(createdParents);
        }
      }
    }, { waitMs: 5_000 });
  } catch (error) {
    return {
      schemaVersion: 1,
      command: 'skills bundle bootstrap',
      mode: 'blocked',
      status: 'fail',
      authority: {
        bundleId: policy.bundleId,
        repository: policy.repository,
        repo,
        remote,
        sourceState: 'missing',
      },
      actions: [action],
      reason: error.message,
    };
  }
}

export async function commandSkillsBundleBootstrap(options, context) {
  const result = await bootstrapSkillsBundleAuthority(options);
  context.output(result, options, (data) => {
    console.log(`Skills bundle bootstrap: ${data.mode}`);
    if (data.authority?.repo) console.log(`Repository: ${data.authority.repo}`);
    if (data.reason) console.log(`- ${data.reason}`);
  });
  return result;
}
