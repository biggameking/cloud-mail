import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runGit } from './git-repository.mjs';
import { withFileLock } from './safe-files.mjs';
import { createSourceCheckpoint } from './source-safety-checkpoint.mjs';
import { inspectSourceState, sourceRepositoryKey } from './source-safety-state.mjs';

function lockPath(state, options) {
  const repositoryKey = sourceRepositoryKey(state.repo, state.repository.remote);
  return path.join(
    options.homeDir || os.homedir(),
    '.config',
    'devrules',
    'source-safety-locks',
    `${repositoryKey}.lock`,
  );
}

function result(status, state, extra = {}) {
  return {
    schemaVersion: 1,
    kind: 'devrules-source-reconcile-result',
    status,
    applied: false,
    repo: state.repo,
    operation: state.plan.operation,
    before: state,
    ...extra,
  };
}

async function revalidatedState(before) {
  const current = await inspectSourceState(before.repo, { fetch: false });
  if (current.fingerprint !== before.fingerprint) {
    return {
      ok: false,
      state: current,
      reason: 'source changed after planning; no integration was attempted',
    };
  }
  return { ok: true, state: current, reason: '' };
}

async function advanceAlreadyMaterialized(before, checkpoint) {
  if (before.changes.some((entry) => entry.status !== '??' && entry.status[0] !== ' ')) {
    return result('blocked', before, {
      checkpoint,
      blockers: ['safe materialized-source advancement cannot replace an existing staged index'],
    });
  }
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-source-materialized-'));
  const temporaryIndex = path.join(temporary, 'index');
  const env = { GIT_INDEX_FILE: temporaryIndex };
  try {
    const seeded = await runGit(before.repo, ['read-tree', before.repository.head], { allowFailure: true, env });
    if (!seeded.ok) {
      return result('blocked', before, {
        checkpoint,
        blockers: [`safe materialized-source proof could not seed an isolated index: ${seeded.stderr || seeded.stdout}`],
      });
    }
    const captured = await runGit(before.repo, ['add', '-A', '--', '.'], { allowFailure: true, env });
    if (!captured.ok) {
      return result('blocked', before, {
        checkpoint,
        blockers: [`safe materialized-source proof could not capture the current worktree: ${captured.stderr || captured.stdout}`],
      });
    }
    const localTree = await runGit(before.repo, ['write-tree'], { allowFailure: true, env });
    if (!localTree.ok) {
      return result('blocked', before, {
        checkpoint,
        blockers: [`safe materialized-source proof could not write the isolated tree: ${localTree.stderr || localTree.stdout}`],
      });
    }
    const snapshotCommit = await runGit(before.repo, [
      'commit-tree',
      localTree.stdout,
      '-p',
      before.repository.head,
      '-m',
      'Temporary devrules source materialization proof',
    ], { allowFailure: true });
    if (!snapshotCommit.ok) {
      return result('blocked', before, {
        checkpoint,
        blockers: [`safe materialized-source proof could not anchor the isolated tree: ${snapshotCommit.stderr || snapshotCommit.stdout}`],
      });
    }
    const merged = await runGit(before.repo, [
      'merge-tree',
      '--write-tree',
      snapshotCommit.stdout,
      before.repository.upstreamSha,
    ], { allowFailure: true, trimOutput: false });
    const mergedTree = String(merged.stdout || '').split(/\r?\n/, 1)[0].trim();
    if (!merged.ok || mergedTree !== localTree.stdout) {
      const replicaHint = before.syncConflictReplicas?.length
        ? ` Detected synchronized conflict replicas: ${before.syncConflictReplicas.map((entry) => `${entry.path} -> ${entry.canonicalPath} (${entry.matchesUpstream ? 'matches upstream' : entry.matchesCanonical ? 'matches canonical' : 'distinct content'})`).join(', ')}. Preserve a checkpoint, then quarantine or stash the reviewed replicas before retrying.`
        : '';
      return result('blocked', before, {
        checkpoint,
        blockers: [
          `the dirty worktree does not already equal the conflict-free combination of local and fetched content; Git baseline advancement was refused.${replicaHint}`,
        ],
        conflictEvidence: String(merged.stdout || merged.stderr || '').trim(),
      });
    }
    const stable = await revalidatedState(before);
    if (!stable.ok) {
      return result('blocked', before, {
        checkpoint,
        blockers: [stable.reason],
        after: stable.state,
      });
    }
    const advanced = await runGit(before.repo, [
      'update-ref',
      `refs/heads/${before.repository.branch}`,
      before.repository.upstreamSha,
      before.repository.head,
    ], { allowFailure: true });
    if (!advanced.ok) {
      return result('blocked', before, {
        checkpoint,
        blockers: [`verified fast-forward reference update was refused: ${advanced.stderr || advanced.stdout}`],
      });
    }
    const refreshedIndex = await runGit(before.repo, ['read-tree', before.repository.upstreamSha], { allowFailure: true });
    const after = await inspectSourceState(before.repo, { fetch: false });
    if (!refreshedIndex.ok) {
      return result('failed', before, {
        checkpoint,
        blockers: [
          `the branch advanced but its unstaged index refresh failed; worktree bytes remain preserved: ${refreshedIndex.stderr || refreshedIndex.stdout}`,
        ],
        after,
      });
    }
    return result('applied', before, {
      applied: true,
      checkpoint,
      after,
      actions: [
        'proved the current worktree already contained the conflict-free local/upstream combination',
        'advanced the branch by compare-and-swap fast-forward and refreshed only the unstaged index',
      ],
    });
  } finally {
    await fs.rm(temporary, { recursive: true, force: true }).catch(() => {});
  }
}

async function fastForward(before, checkpoint) {
  const stable = await revalidatedState(before);
  if (!stable.ok) return result('blocked', before, { checkpoint, blockers: [stable.reason], after: stable.state });
  const merged = await runGit(before.repo, ['merge', '--ff-only', before.repository.upstream], { allowFailure: true });
  const after = await inspectSourceState(before.repo, { fetch: false });
  if (!merged.ok) {
    const changedHead = after.repository.head !== before.repository.head;
    if (!changedHead && before.dirty) return advanceAlreadyMaterialized(before, checkpoint);
    return result(changedHead ? 'failed' : 'blocked', before, {
      checkpoint,
      blockers: [
        changedHead
          ? 'fast-forward failed after changing HEAD; recover from the preserved checkpoint before continuing'
          : `safe fast-forward was refused and local content remains preserved: ${merged.stderr || merged.stdout}`,
      ],
      after,
    });
  }
  return result('applied', before, {
    applied: true,
    checkpoint,
    after,
    actions: ['fast-forwarded to the fetched upstream without reset, checkout replacement, rebase, or stash'],
  });
}

async function mergeDiverged(before, checkpoint) {
  const stable = await revalidatedState(before);
  if (!stable.ok) return result('blocked', before, { checkpoint, blockers: [stable.reason], after: stable.state });
  const mergeTree = await runGit(before.repo, [
    'merge-tree',
    '--write-tree',
    before.repository.head,
    before.repository.upstreamSha,
  ], { allowFailure: true, trimOutput: false });
  if (!mergeTree.ok) {
    const after = await inspectSourceState(before.repo, { fetch: false });
    return result('conflict', before, {
      checkpoint,
      blockers: ['histories conflict; both sides are preserved and the shared source worktree was not modified'],
      conflictEvidence: String(mergeTree.stdout || mergeTree.stderr || '').trim(),
      after,
    });
  }
  const tree = String(mergeTree.stdout || '').split(/\r?\n/, 1)[0].trim();
  if (!/^[0-9a-f]{40,64}$/.test(tree)) {
    return result('blocked', before, {
      checkpoint,
      blockers: ['Git did not return a valid merged tree; the shared source worktree was not modified'],
    });
  }
  const stillStable = await revalidatedState(before);
  if (!stillStable.ok) return result('blocked', before, { checkpoint, blockers: [stillStable.reason], after: stillStable.state });
  const message = `Merge ${before.repository.upstream} into ${before.repository.branch} (devrules source reconcile)`;
  const commit = await runGit(before.repo, [
    'commit-tree',
    tree,
    '-p',
    before.repository.head,
    '-p',
    before.repository.upstreamSha,
    '-m',
    message,
  ], { allowFailure: true });
  if (!commit.ok) {
    return result('blocked', before, {
      checkpoint,
      blockers: [`clean merge tree could not be committed: ${commit.stderr || commit.stdout}`],
    });
  }
  const applied = await runGit(before.repo, ['merge', '--ff-only', commit.stdout], { allowFailure: true });
  const after = await inspectSourceState(before.repo, { fetch: false });
  if (!applied.ok) {
    return result('blocked', before, {
      checkpoint,
      blockers: [`merged commit was preserved as ${commit.stdout}, but source revalidation refused activation: ${applied.stderr || applied.stdout}`],
      mergeCommit: commit.stdout,
      after,
    });
  }
  return result('applied', before, {
    applied: true,
    checkpoint,
    mergeCommit: commit.stdout,
    after,
    actions: ['created a two-parent merge from the verified Git tree and fast-forwarded the source branch to it'],
  });
}

async function execute(repoPath, options) {
  const before = await inspectSourceState(repoPath, { fetch: true, fetchTimeout: options.fetchTimeout });
  if (options.apply !== true) {
    return result(before.plan.operation === 'blocked' ? 'blocked' : 'planned', before, {
      blockers: before.plan.operation === 'blocked' ? [before.plan.reason] : [],
      actions: [before.plan.reason],
    });
  }

  let checkpoint = null;
  if (before.plan.checkpointRequired) {
    checkpoint = await createSourceCheckpoint(before.repo, { ...options, apply: true, state: before });
    if (!['preserved'].includes(checkpoint.status)) {
      return result('blocked', before, {
        checkpoint,
        blockers: checkpoint.blockers?.length
          ? checkpoint.blockers
          : ['source checkpoint did not produce a stable dual-copy preservation receipt'],
      });
    }
  }
  if (before.plan.operation === 'blocked' || before.plan.operation === 'checkpoint-then-block') {
    return result('blocked', before, { checkpoint, blockers: [before.plan.reason] });
  }
  if (before.plan.operation === 'none') {
    return result('current', before, { applied: true, checkpoint, after: before, actions: [before.plan.reason] });
  }
  if (before.plan.operation === 'checkpoint-only') {
    return result('preserved', before, { applied: true, checkpoint, after: before, actions: [before.plan.reason] });
  }
  if (before.plan.operation === 'fast-forward') return fastForward(before, checkpoint);
  if (before.plan.operation === 'merge') return mergeDiverged(before, checkpoint);
  return result('blocked', before, { checkpoint, blockers: [`unsupported source operation: ${before.plan.operation}`] });
}

export async function reconcileSource(repoPath, options = {}) {
  const inspected = await inspectSourceState(repoPath, { fetch: false });
  if (options.apply !== true) return execute(repoPath, options);
  return withFileLock(lockPath(inspected, options), () => execute(repoPath, options));
}
