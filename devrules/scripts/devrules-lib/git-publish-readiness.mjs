export { parseGitHubRemote } from './git-repository.mjs';
import path from 'node:path';
import { readCarryOver } from './git-carry-over.mjs';
import { pathExists } from './fs-actions.mjs';
import { inspectGitRepository, isExactGitWorktree } from './git-repository.mjs';
import { expectedRepositoryVisibility } from './project-publication-governance.mjs';
import { loadRepoConfig } from './repo-config.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './repo-init-audit.mjs';
import { changedByActions } from './template-auto-update-projects.mjs';
import { templateAuthorityIssues } from './template-authority.mjs';
import { syncTemplateRepository } from './template-sync.mjs';
import { normalizePath, unique } from './git-publish-primitives.mjs';
import { inspectBranches } from './git-publish-branches.mjs';
import { normalizedCommitIdentity, inspectHosting } from './git-publish-host.mjs';
export { inspectCommitIdentity, runGhWithTransportRetry, inspectGitHubHost } from './git-publish-host.mjs';

const SENSITIVE_FILE_PATTERN = /(^|\/)(\.env(?:\..+)?|[^/]+\.(?:key|pem|p12|pfx|jks|keystore)|credentials?(?:\.[^/]+)?)$/i;

const GENERATED_SEGMENTS = new Set([
  '.build', '.gradle', '.next', '.nuxt', 'build', 'coverage', 'deriveddata',
  'dist', 'node_modules', 'out', 'target', 'temp', 'tmp',
]);

const GENERATED_FILE_PATTERN = /(^|\/)(?:\.DS_Store|Thumbs\.db|[^/]+\.(?:log|swp|tmp))$/i;

function isGeneratedPath(filePath) {
  const normalized = normalizePath(filePath);
  if (GENERATED_FILE_PATTERN.test(normalized)) return true;
  return normalized.split('/').some((segment) => GENERATED_SEGMENTS.has(segment.toLowerCase()));
}

async function inspectHygiene(repoPath, repoState) {
  const gitignorePath = path.join(repoPath, '.gitignore');
  const untracked = repoState.changes.filter((change) => change.status === '??');
  return {
    gitignore: {
      path: '.gitignore',
      exists: await pathExists(gitignorePath),
    },
    changes: repoState.changes,
    untracked,
    suspiciousUntracked: untracked.filter((change) => isGeneratedPath(change.path)),
    sensitiveUntracked: untracked.filter((change) => SENSITIVE_FILE_PATTERN.test(normalizePath(change.path))),
  };
}

const FRESHNESS_ADOPTED_MARKERS = [
  'devrules/.template-sync.json',
  'devrules/always-readme.md',
  'devrules/manifest.json',
];

async function isFreshnessTargetAdopted(repo) {
  if (!(await isExactGitWorktree(repo))) return false;
  for (const rel of FRESHNESS_ADOPTED_MARKERS) {
    if (!(await pathExists(path.join(repo, rel)))) return false;
  }
  return true;
}

function summarizeFreshnessActions(actions) {
  return (actions || []).reduce((counts, action) => {
    const key = String(action?.action || '');
    if (key) counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

function slimFreshnessSource(source) {
  if (!source) return null;
  return {
    version: source.version || '',
    revision: source.revision ?? null,
    commit: source.commit || '',
    tagName: source.tagName || '',
  };
}

// Read-only devrules version freshness: is the project's recorded template
// baseline behind the released template authority? Mirrors the convergence
// planner (`syncTemplateRepository({apply:false})`) without writing or
// inspecting the project's Git state, so it stays safe on a dirty pre-publish
// worktree. Surfaced only as a `reviewReasons` signal, never a block.

export async function inspectFreshness(repo, options = {}) {
  const templateRoot = options.templateRoot ? path.resolve(options.templateRoot) : '';
  if (!templateRoot) return { status: 'skipped', reason: 'template-root-unavailable' };
  if (path.resolve(repo) === templateRoot) return { status: 'skipped', reason: 'template-authority-repo' };
  if (!(await isFreshnessTargetAdopted(repo))) {
    return { status: 'not-adopted', reason: 'missing-template-sync-baseline-or-markers' };
  }
  const fetch = options.fetch === true;
  try {
    const plan = await syncTemplateRepository({
      repoPath: repo,
      templateRoot,
      directoryNames: TEMPLATE_SYNC_DIRS,
      rootFiles: TEMPLATE_SYNC_ROOT_FILES,
      apply: false,
      verifyRemoteTag: fetch,
    });
    const source = plan.source || null;
    const authorityIssues = templateAuthorityIssues(source, {
      mode: 'runtime',
      remoteVerificationRequested: fetch,
      fetchFailed: fetch && source?.remoteFetchOk === false,
    });
    if (plan.globalBlocked || (plan.transitionErrors || []).length > 0
        || !source?.authoritative || authorityIssues.length > 0) {
      return {
        status: 'indeterminate',
        reason: 'template-authority-not-verifiable',
        behindCounts: summarizeFreshnessActions(plan.actions),
        source: slimFreshnessSource(source),
        previousSource: slimFreshnessSource(plan.previousSource),
      };
    }
    const behindCounts = summarizeFreshnessActions(plan.actions);
    const diverged = (plan.conflicts?.length || 0) > 0 || (plan.deferredModules?.length || 0) > 0;
    const behind = changedByActions(behindCounts) || diverged;
    return {
      status: behind ? 'behind' : 'current',
      behindCounts,
      source: slimFreshnessSource(source),
      previousSource: slimFreshnessSource(plan.previousSource),
      reason: behind
        ? 'released template authority is newer than the recorded project baseline'
        : 'project baseline matches the released template authority',
    };
  } catch (error) {
    return { status: 'indeterminate', reason: `freshness-check-error: ${error?.message || 'unknown'}` };
  }
}

function classifyReadiness(repoState, hygiene, branches, hosting, expectedVisibility, freshness) {
  const blockingReasons = [];
  const reviewReasons = [];
  const actions = [];
  if (!repoState.fetch.attempted) {
    blockingReasons.push('remote freshness was not fetched');
    actions.push('rerun with --fetch before publication');
  } else if (!repoState.fetch.ok) {
    blockingReasons.push('fetch failed; remote history is not trustworthy');
    actions.push('fix remote authentication/network access and fetch again');
  }
  if (repoState.dirty) {
    blockingReasons.push(`worktree has ${repoState.dirtyCount} uncommitted path(s)`);
    actions.push('classify every change, commit intended source, and remove or ignore generated artifacts');
  }
  if (!hygiene.gitignore.exists) {
    reviewReasons.push('.gitignore is missing');
    actions.push('confirm the repository needs no ignore rules or add project-appropriate rules');
  }
  if (hygiene.untracked.length > 0) {
    reviewReasons.push(`${hygiene.untracked.length} untracked path(s) need source-vs-artifact classification`);
  }
  if (hygiene.suspiciousUntracked.length > 0) {
    reviewReasons.push(`${hygiene.suspiciousUntracked.length} untracked path(s) resemble temporary/build output`);
    actions.push('add appropriate ignore rules and remove temporary/build output from the publish set');
  }
  if (hygiene.sensitiveUntracked.length > 0) {
    blockingReasons.push(`${hygiene.sensitiveUntracked.length} untracked path(s) may contain credentials or private keys`);
    actions.push('keep secret-bearing files untracked and prove they are ignored with git check-ignore');
  }
  if (!branches.default || !branches.localDefault) {
    blockingReasons.push('local default branch could not be resolved');
    actions.push('configure or create the intended default branch before publication');
  } else if (branches.replicaBranch && !branches.replicaLocal) {
    blockingReasons.push(`replica branch ${branches.replicaBranch} is not checked out locally`);
    actions.push(`create or switch to the exact replica branch ${branches.replicaBranch} from the fetched remote default branch`);
  } else if (branches.replicaBranch && branches.current !== branches.replicaBranch) {
    blockingReasons.push(`current branch ${branches.current || 'DETACHED'} is not the declared replica branch ${branches.replicaBranch}`);
    actions.push(`switch to the declared replica branch ${branches.replicaBranch} only after preserving and reviewing current work`);
  } else if (!branches.replicaBranch && branches.current !== branches.default) {
    blockingReasons.push(`current branch ${branches.current || 'DETACHED'} is not default branch ${branches.default}`);
    actions.push('merge the verified completed branch into the default branch before pushing the final state');
  }
  if (!branches.remoteDefault) {
    blockingReasons.push('remote default branch is unavailable');
    actions.push('fetch the configured remote or create the private remote repository after selecting its account');
  } else if (branches.localDefault && !branches.remoteDivergence.available) {
    blockingReasons.push('default branch divergence is unavailable; remote history is unverified');
    actions.push('resolve the Git history query failure and rerun readiness before publication');
  } else if (branches.remoteDivergence.behind > 0) {
    blockingReasons.push(`local default branch is behind remote by ${branches.remoteDivergence.behind} commit(s)`);
    actions.push('pull with fast-forward when possible; otherwise inspect and merge remote changes without discarding content');
  }
  if (branches.remoteDivergence.ahead > 0 && branches.remoteDivergence.behind > 0) {
    blockingReasons.push('local and remote default branches have diverged');
    actions.push('resolve the divergence through an explicit reviewed merge; never reset or force-push');
  }
  if (branches.replicaLocal && branches.replicaRemote && !branches.replicaDivergence.available) {
    blockingReasons.push('replica branch divergence is unavailable; remote history is unverified');
    actions.push('resolve the replica history query failure and rerun readiness before publication');
  }
  if (branches.replicaBranch && branches.replicaRemote && branches.replicaDivergence.behind > 0) {
    blockingReasons.push(`local replica branch ${branches.replicaBranch} is behind its remote by ${branches.replicaDivergence.behind} commit(s)`);
    actions.push('fetch and integrate the remote replica branch with a fast-forward when possible; otherwise review both sides before merging');
  }
  if (branches.replicaBranch && branches.replicaDivergence.ahead > 0 && branches.replicaDivergence.behind > 0) {
    blockingReasons.push(`local and remote replica branch ${branches.replicaBranch} have diverged`);
    actions.push('resolve replica-branch divergence through an explicit reviewed merge; never reset or force-push');
  }
  const localCleanup = branches.localNonDefault.filter((branch) => branch.disposition === 'cleanup');
  const remoteCleanup = branches.remoteNonDefault.filter((branch) => branch.disposition === 'cleanup');
  const remoteCleanupAfterPush = branches.remoteNonDefault
    .filter((branch) => branch.disposition === 'cleanup-after-push');
  const unclassified = [
    ...branches.localNonDefault,
    ...branches.remoteNonDefault,
  ].filter((branch) => branch.disposition === 'unclassified');
  if (localCleanup.length > 0 || remoteCleanup.length > 0) {
    reviewReasons.push(`${localCleanup.length + remoteCleanup.length} merged non-default branch ref(s) remain to clean up`);
    actions.push('delete only verified merged local/remote branches; preserve active worktrees and unfinished work');
  }
  if (remoteCleanupAfterPush.length > 0) {
    actions.push(`after pushing the default branch, delete ${remoteCleanupAfterPush.length} remote branch ref(s) now preserved as pre-push backup`);
  }
  if (unclassified.length > 0) {
    reviewReasons.push(`${unclassified.length} unmerged branch ref(s) require completed-vs-WIP classification`);
    actions.push('merge tested completed work; declare intentional WIP with --wip-branches <a,b> and leave it unmerged');
  }
  if (hosting.kind === 'missing') {
    blockingReasons.push('origin remote is missing');
    actions.push(`select the repository GitHub account, then create a ${expectedVisibility} repository and configure origin`);
  } else if (hosting.kind === 'ambiguous') {
    blockingReasons.push(`origin remote has ${hosting.configuredOriginUrlCount} configured fetch URLs`);
    actions.push('configure exactly one intended fetch URL for origin before publication');
  } else if (hosting.kind === 'unavailable') {
    blockingReasons.push('configured origin URL could not be read');
    actions.push('repair the local origin configuration, then rerun publish-readiness');
  } else if (hosting.kind === 'github') {
    const {
      binding, hostVerification, github, commitIdentity,
    } = hosting;
    if (binding.inventoryError) blockingReasons.push(`GitHub inventory JSON is invalid: ${binding.inventoryError}`);
    if (binding.validationErrors.length > 0) {
      blockingReasons.push(`developer-service registry has ${binding.validationErrors.length} validation error(s)`);
    }
    if (!binding.binding) {
      blockingReasons.push(`no active GitHub binding selects ${github.nameWithOwner}`);
      actions.push('add an active github repository binding to the project developer-services inventory');
    } else if (!binding.account) {
      blockingReasons.push(`GitHub account record ${binding.binding.accountRef} is missing`);
    } else if (!binding.ownerMatches) {
      blockingReasons.push(`GitHub account record ${binding.binding.accountRef} does not identify owner ${github.owner}`);
    }
    if (binding.binding && binding.account) {
      const expectedCommitIdentity = normalizedCommitIdentity(binding.account.commitIdentity);
      if (expectedVisibility === 'public'
        && binding.account.assignment?.role !== 'open-source-publication') {
        blockingReasons.push(
          `public visibility requires the dedicated open-source publication account; ${binding.binding.accountRef} is not designated assignment.role=open-source-publication`,
        );
        actions.push(
          `bind the repository to the user-designated open-source publication account, or keep publication.visibility private while preparing the open-source standard`,
        );
      }
      if (!expectedCommitIdentity) {
        reviewReasons.push(`GitHub account record ${binding.binding.accountRef} has no complete commitIdentity`);
        actions.push(`record the expected Git commit user.name and user.email in ${binding.binding.accountRef} before relying on the commit identity gate`);
      } else {
        const actual = commitIdentity?.effective || { name: '', email: '' };
        if (actual.name !== expectedCommitIdentity.name || actual.email !== expectedCommitIdentity.email) {
          const actualLabel = `${actual.name || '<unset>'} <${actual.email || '<unset>'}>`;
          const expectedLabel = `${expectedCommitIdentity.name} <${expectedCommitIdentity.email}>`;
          blockingReasons.push(`local commit identity ${actualLabel} does not match binding ${binding.binding.accountRef} (expected ${expectedLabel})`);
          actions.push(`set repository-local user.name and user.email to the commitIdentity recorded for ${binding.binding.accountRef}, then rerun publish-readiness`);
        }
      }
    }
    if (!hostVerification.attempted) {
      blockingReasons.push('GitHub authenticated identity and repository readback were not verified');
      actions.push('rerun with --verify-host before pushing');
    } else if (!hostVerification.ok) {
      blockingReasons.push(`GitHub readback failed: ${hostVerification.error || 'unknown error'}`);
    } else {
      if (binding.expectedLogin
        && hostVerification.login.toLowerCase() !== binding.expectedLogin.toLowerCase()) {
        blockingReasons.push(`active gh login ${hostVerification.login} does not match configured ${binding.expectedLogin}`);
      }
      if (String(hostVerification.repository?.nameWithOwner || '').toLowerCase() !== github.nameWithOwner.toLowerCase()) {
        blockingReasons.push('GitHub repository readback does not match origin');
      }
      const hostDefault = hostVerification.repository?.defaultBranchRef?.name || '';
      if (hostDefault && branches.default && hostDefault !== branches.default) {
        blockingReasons.push(`GitHub default branch ${hostDefault} does not match local default ${branches.default}`);
      }
      const actualVisibility = String(hostVerification.repository?.visibility || '').toLowerCase();
      if (actualVisibility && actualVisibility !== expectedVisibility) {
        blockingReasons.push(`GitHub visibility ${actualVisibility} does not match configured ${expectedVisibility}`);
      }
    }
  }
  if (freshness?.status === 'behind') {
    const fromRev = freshness.previousSource?.revision ?? 'none';
    const toRev = freshness.source?.revision ?? 'unknown';
    reviewReasons.push(`devrules template baseline is behind the released authority (recorded revision ${fromRev} vs ${toRev})`);
    actions.push('converge before publication: run `devrules repo checkpoint-template-sync --repo <repo>` (dry-run) then `--apply` to commit only shared/seed template bytes in a separate checkpoint, or `devrules repo sync-template --apply`; seed files are three-way merged and project/local bytes stay untouched');
  } else if (freshness?.status === 'indeterminate') {
    reviewReasons.push('devrules template freshness could not be verified against the released authority');
    actions.push('run `devrules template status --fetch --json` and `devrules template release-audit`; ensure the runtime template is fetched and released, then rerun publish-readiness');
  }
  const status = blockingReasons.length > 0 ? 'blocked' : reviewReasons.length > 0 ? 'review' : 'ready';
  return {
    status,
    ready: status === 'ready',
    blockingReasons: unique(blockingReasons),
    reviewReasons: unique(reviewReasons),
    actions: unique(actions),
  };
}

export async function inspectGitPublishReadiness(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const { config } = await loadRepoConfig(repo);
  const expectedVisibility = expectedRepositoryVisibility(config);
  const repoState = await inspectGitRepository(repo, {
    fetch: options.fetch === true,
    fetchRemote: options.replicaBranch ? options.fetchRemote || 'origin' : '',
  });
  if (!repoState.head) {
    return {
      schemaVersion: 1,
      kind: 'devrules-git-publish-readiness',
      repo,
      status: 'blocked',
      ready: false,
      blockingReasons: repoState.reasons || ['repository has no publishable commit'],
      reviewReasons: [],
      actions: repoState.actions || [],
      repository: repoState,
      freshness: { status: 'skipped', reason: 'no-head' },
    };
  }
  const [hygiene, branches, hosting, freshness] = await Promise.all([
    inspectHygiene(repo, repoState),
    inspectBranches(repo, repoState, options),
    inspectHosting(repo, repoState, options),
    inspectFreshness(repo, options),
  ]);
  const readiness = classifyReadiness(repoState, hygiene, branches, hosting, expectedVisibility, freshness);
  const carryOver = await readCarryOver(repo);
  const pending = carryOver?.items.filter((item) => item.disposition !== 'released') || [];
  if (pending.length) {
    // Historical preservation does not determine current publication readiness.
    // Release inclusion needs a published tag and cannot be a prerequisite to push.
    readiness.actions.push('run repo carry-over --fetch; verify candidates and retain unfinished work explicitly');
  }
  return {
    schemaVersion: 1,
    kind: 'devrules-git-publish-readiness',
    repo,
    ...readiness,
    repository: repoState,
    publication: {
      standard: config.publication.standard,
      visibility: config.publication.visibility,
      documentationLanguage: config.publication.documentationLanguage,
      expectedVisibility,
    },
    hygiene,
    branches,
    hosting,
    freshness,
    carryOver: { status: carryOver ? 'recorded' : 'not-observed', outstandingCount: pending.length, otherDevices: 'unknown', publicationBlocking: false },
    checkedAt: new Date().toISOString(),
  };
}
