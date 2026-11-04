import { runGit } from './git-repository.mjs';

function parseBranchRows(output, remote = false) {
  return String(output || '').split(/\r?\n/).filter(Boolean).map((line) => {
    const [name, commit, upstream = '', worktreePath = '', symref = ''] = line.split('\t');
    return {
      name,
      commit,
      upstream,
      worktreePath,
      symref,
      remote,
    };
  });
}

async function listBranches(repoPath) {
  const format = '%(refname:short)%09%(objectname)%09%(upstream:short)%09%(worktreepath)%09%(symref)';
  const [local, remote] = await Promise.all([
    runGit(repoPath, ['for-each-ref', `--format=${format}`, 'refs/heads/']),
    runGit(repoPath, ['for-each-ref', `--format=${format}`, 'refs/remotes/origin/']),
  ]);
  return {
    local: parseBranchRows(local.stdout),
    remote: parseBranchRows(remote.stdout, true).filter((branch) => !branch.symref),
  };
}

async function resolveDefaultBranch(repoPath, branches, requested) {
  if (requested) return String(requested).replace(/^origin\//, '');
  const originHead = await runGit(
    repoPath,
    ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'],
    { allowFailure: true },
  );
  if (originHead.ok && originHead.stdout) return originHead.stdout.replace(/^origin\//, '');
  if (branches.local.some((branch) => branch.name === 'main')) return 'main';
  if (branches.local.some((branch) => branch.name === 'master')) return 'master';
  return '';
}

async function isAncestor(repoPath, ancestor, descendant) {
  const result = await runGit(
    repoPath,
    ['merge-base', '--is-ancestor', ancestor, descendant],
    { allowFailure: true },
  );
  return result.ok;
}

export async function divergence(repoPath, left, right) {
  const result = await runGit(
    repoPath,
    ['rev-list', '--left-right', '--count', `${left}...${right}`],
    { allowFailure: true },
  );
  return parseBranchDivergence(result);
}

export function parseBranchDivergence(result) {
  const unknown = { available: false, ahead: 0, behind: 0 };
  const counts = typeof result?.stdout === 'string' ? result.stdout.trim() : '';
  if (result?.ok !== true || !/^\d+[ \t]+\d+$/.test(counts)) return unknown;
  const [ahead, behind] = counts.split(/\s+/).map(Number);
  if (!Number.isSafeInteger(ahead) || !Number.isSafeInteger(behind)) return unknown;
  return { available: true, ahead, behind };
}

function normalizeWipBranches(value) {
  return new Set(String(value || '').split(',').map((item) => item.trim()).filter(Boolean));
}

function normalizeReplicaBranch(value) {
  const branch = String(value || '').trim().replace(/^origin\//, '');
  if (!branch || branch === '.' || branch === '..' || branch.startsWith('-')
    || branch.includes('..') || branch.includes('@{') || /[\s~^:?*\[\\]/.test(branch)) {
    return '';
  }
  return branch;
}

export async function inspectBranches(repoPath, repoState, options) {
  const branches = await listBranches(repoPath);
  const defaultBranch = await resolveDefaultBranch(repoPath, branches, options.defaultBranch);
  const localDefault = branches.local.find((branch) => branch.name === defaultBranch) || null;
  const remoteDefault = branches.remote.find((branch) => branch.name === `origin/${defaultBranch}`) || null;
  const replicaBranch = normalizeReplicaBranch(options.replicaBranch);
  const replicaLocal = replicaBranch
    ? branches.local.find((branch) => branch.name === replicaBranch) || null
    : null;
  const replicaRemote = replicaBranch
    ? branches.remote.find((branch) => branch.name === `origin/${replicaBranch}`) || null
    : null;
  const replicaDivergence = replicaLocal && replicaRemote
    ? await divergence(repoPath, replicaLocal.commit, replicaRemote.commit)
    : { available: false, ahead: 0, behind: 0 };
  const wipBranches = normalizeWipBranches(options.wipBranches);
  if (replicaBranch) wipBranches.add(replicaBranch);
  const localNonDefault = [];
  if (localDefault) {
    for (const branch of branches.local.filter((item) => item.name !== defaultBranch)) {
      const merged = await isAncestor(repoPath, branch.commit, localDefault.commit);
      const activeWorktree = Boolean(branch.worktreePath);
      localNonDefault.push({
        ...branch,
        merged,
        disposition: activeWorktree || wipBranches.has(branch.name)
          ? 'wip'
          : merged ? 'cleanup' : 'unclassified',
      });
    }
  }
  const localWipNames = new Set(
    localNonDefault.filter((branch) => branch.disposition === 'wip').map((branch) => branch.name),
  );
  const remoteNonDefault = [];
  if (remoteDefault) {
    for (const branch of branches.remote.filter((item) => item.name !== `origin/${defaultBranch}`)) {
      const shortName = branch.name.replace(/^origin\//, '');
      const mergedIntoRemoteDefault = await isAncestor(repoPath, branch.commit, remoteDefault.commit);
      const mergedIntoLocalDefault = localDefault
        ? await isAncestor(repoPath, branch.commit, localDefault.commit)
        : false;
      remoteNonDefault.push({
        ...branch,
        merged: mergedIntoLocalDefault,
        mergedIntoRemoteDefault,
        disposition: localWipNames.has(shortName) || wipBranches.has(shortName)
          ? 'wip'
          : mergedIntoRemoteDefault
            ? 'cleanup'
            : mergedIntoLocalDefault ? 'cleanup-after-push' : 'unclassified',
      });
    }
  }
  const remoteDivergence = localDefault && remoteDefault
    ? await divergence(repoPath, localDefault.commit, remoteDefault.commit)
    : { available: false, ahead: 0, behind: 0 };
  return {
    current: repoState.branch,
    default: defaultBranch,
    localDefault,
    remoteDefault,
    remoteDivergence,
    replicaBranch,
    replicaLocal,
    replicaRemote,
    replicaDivergence,
    localNonDefault,
    remoteNonDefault,
    declaredWipBranches: [...wipBranches].sort(),
  };
}
