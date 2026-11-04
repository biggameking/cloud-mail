import path from 'node:path';
import { currentDeviceId } from './device-registry.mjs';
import { nowIso } from './fs-actions.mjs';
import { runGit } from './git-repository.mjs';
import { withFileLock } from './safe-files.mjs';
import { bootstrapSkillsBundleAuthority } from './skills-bundle-bootstrap.mjs';
import { buildSkillsBundleStatus, fastForwardedAuthorityProof, fetchedAuthorityProof, reuseFetchedAuthority } from './skills-bundle-status.mjs';
import { readSkillsBundleAuthorityPolicy } from './skills-bundle-source.mjs';
import { verifyUpstreamBundle } from './skills-bundle-verification.mjs';
import { applyProjection, projectionKey, projectionStateEntry, projectionTree, readBundleSkillTree, readProjectionState, statePath, writeProjectionState } from './skills-bundle-projections.mjs';

async function refreshRemoteIfSafe(status, options) {
  const git = status.authority.git;
  if (!git || git.behind <= 0) return { status, action: null };
  if (git.dirty || git.ahead > 0 || git.behind <= 0 || !git.fetch?.attempted || !git.fetch?.ok) {
    return { status, action: null };
  }
  if (options.apply !== true) return { status, action: { action: 'pull-remote-fast-forward', reason: 'remote-ahead', path: status.authority.repo } };
  // Adopt only an upstream commit that passes the policy's declared checks;
  // a rejected commit leaves the verified local authority and projections as they are.
  const policy = await readSkillsBundleAuthorityPolicy(options);
  const verification = await verifyUpstreamBundle(status.authority.repo, git.upstreamSha, policy.upstreamVerification);
  if (verification.status === 'fail') {
    return { status, verification, rejected: true,
      action: { action: 'reject-upstream-authority', reason: 'upstream-verification-failed', commit: git.upstreamSha, path: status.authority.repo } };
  }
  const pulled = await runGit(status.authority.repo, ['merge', '--ff-only', git.upstream], { allowFailure: true });
  if (!pulled.ok) throw new Error(`bundle authority fast-forward failed: ${pulled.stderr || pulled.stdout}`);
  const refreshed = await buildSkillsBundleStatus({ ...options, fetch: false });
  return {
    status: refreshed,
    verification,
    action: { action: 'pull-remote-fast-forward', path: status.authority.repo },
    proof: fastForwardedAuthorityProof(status, refreshed),
  };
}

export async function commandSkillsBundleSync(options, context) {
  let status = await buildSkillsBundleStatus({ ...options, fetch: options.fetch === true });
  let bootstrap = null;
  if (status.authority.sourceState === 'missing') {
    bootstrap = await bootstrapSkillsBundleAuthority(options);
    if (bootstrap.mode === 'blocked') {
      const result = {
        ...status,
        command: 'skills bundle sync',
        mode: 'blocked',
        status: 'fail',
        actions: bootstrap.actions || [],
        bootstrap,
      };
      context.output(result, options, (data) => console.log(`Skills bundle sync: ${data.mode} (authority bootstrap blocked)`));
      return result;
    }
    if (options.apply !== true) {
      const result = {
        ...status,
        command: 'skills bundle sync',
        mode: 'dry-run',
        actions: bootstrap.actions || [],
        bootstrap,
      };
      context.output(result, options, (data) => console.log(`Skills bundle sync: ${data.mode} (authority bootstrap required)`));
      return result;
    }
    status = await buildSkillsBundleStatus({ ...options, fetch: options.fetch === true });
  }
  const remote = await refreshRemoteIfSafe(status, options);
  status = remote.status;
  if (remote.rejected) {
    const result = {
      ...status,
      command: 'skills bundle sync',
      status: 'fail',
      mode: 'blocked',
      actions: [...(bootstrap?.actions || []), remote.action],
      upstreamVerification: remote.verification,
      reason: `upstream authority ${remote.verification.commit.slice(0, 12)} failed verification; projections keep the verified local authority`,
      bootstrap,
    };
    context.output(result, options, (data) => console.log(`Skills bundle sync: ${data.mode} (upstream verification failed)`));
    return result;
  }
  const replaceLocalDrift = options['replace-local-drift'] === true;
  if (status.authority.sourceState === 'remote-ahead' && options.apply !== true) {
    const action = remote.action || {
      action: 'fetch-and-fast-forward-required',
      reason: 'remote-ahead-cannot-be-verified-or-pulled-safely',
      path: status.authority.repo,
    };
    const result = {
      ...status,
      command: 'skills bundle sync',
      mode: 'blocked',
      actions: [...(bootstrap?.actions || []), action],
      bootstrap,
    };
    context.output(result, options, (data) => console.log(`Skills bundle sync: ${data.mode} (remote-ahead)`));
    return result;
  }
  const actions = status.skills.flatMap((skill) => skill.projections
    .filter((projection) => projection.path && projection.surface && (
      ['missing', 'stale'].includes(projection.state)
      || (replaceLocalDrift && projection.state === 'local-drift')
    ))
    .map((projection) => ({
      action: projection.state === 'missing'
        ? 'create-projection'
        : projection.state === 'stale'
          ? 'update-projection'
          : 'replace-local-drift',
      skillId: skill.id,
      surface: projection.surface,
      path: projection.path,
    })));
  const blockingIssues = (status.issues || []).filter((issue) => !(
    issue.kind === 'bundle-remote-unchecked'
    || (replaceLocalDrift && issue.kind === 'bundle-projection-local-drift')
  ));
  if (blockingIssues.length) {
    const result = {
      ...status,
      command: 'skills bundle sync',
      mode: 'blocked',
      actions: [...(bootstrap?.actions || []), ...actions],
      bootstrap,
    };
    context.output(result, options, (data) => console.log(`Skills bundle sync: ${data.mode} (authority blocked)`));
    return result;
  }
  if (options.apply !== true) {
    const plannedActions = [...(bootstrap?.actions || []), ...actions];
    const result = {
      ...status,
      command: 'skills bundle sync',
      mode: plannedActions.length ? 'dry-run' : 'current',
      actions: plannedActions,
      bootstrap,
    };
    context.output(result, options, (data) => console.log(`Skills bundle sync: ${data.mode} (${data.actions.length} action(s))`));
    return result;
  }
  const lockPath = path.join(path.dirname(statePath(options)), 'bundle-sync.lock');
  const applied = await withFileLock(lockPath, async () => {
    const state = (await readProjectionState(options)).value;
    const fresh = await buildSkillsBundleStatus({ ...options, fetch: false });
    const freshBlockingIssues = (fresh.issues || []).filter((issue) => !(
      issue.kind === 'bundle-remote-unchecked'
      || (replaceLocalDrift && issue.kind === 'bundle-projection-local-drift')
    ));
    if (freshBlockingIssues.length) throw new Error(`Skills bundle sync refuses current authority state: ${freshBlockingIssues.map((issue) => issue.message).join('; ')}`);
    const freshRecords = new Map(
      fresh.skills.flatMap((skill) => skill.projections.map((projection) => [`${skill.id}\0${projection.surface}\0${projection.path}`, { skill, projection }])),
    );
    const nextState = {
      schemaVersion: 1,
      bundleId: fresh.authority.bundleId,
      repository: fresh.authority.repository,
      deviceId: currentDeviceId(),
      updatedAt: nowIso(),
      projections: { ...(state.projections || {}) },
    };
    const appliedActions = [];
    for (const action of actions) {
      const item = freshRecords.get(`${action.skillId}\0${action.surface}\0${action.path}`);
      if (!item) throw new Error(`Projection disappeared during bundle sync: ${action.path}`);
      const canonicalTree = await readBundleSkillTree(status.authority.repo, {
        id: item.skill.id,
        path: fresh.skills.find((skill) => skill.id === item.skill.id).path,
      });
      const record = {
        ...item.projection,
        skillId: item.skill.id,
        domain: item.skill.domain,
        source: canonicalTree,
        actual: item.projection.state === 'missing' ? null : await projectionTree(null, item.projection.path),
      };
      await applyProjection(record, { allowLocalDrift: replaceLocalDrift });
      nextState.projections[projectionKey(item.projection.path)] = projectionStateEntry(record, fresh.authority.git?.head || '');
      appliedActions.push(action);
    }
    for (const skill of fresh.skills) {
      for (const projection of skill.projections || []) {
        if (projection.state !== 'current' || !projection.path) continue;
        nextState.projections[projectionKey(projection.path)] = projectionStateEntry({
          skillId: skill.id,
          domain: skill.domain,
          surface: projection.surface,
          scope: projection.scope,
          path: projection.path,
          source: { digest: projection.expectedDigest },
        }, fresh.authority.git?.head || '');
      }
    }
    await writeProjectionState(options, nextState);
    return appliedActions;
  });
  const verified = reuseFetchedAuthority(
    await buildSkillsBundleStatus({ ...options, fetch: false }),
    remote.proof || fetchedAuthorityProof(status),
  );
  const appliedActions = [...(bootstrap?.actions || []), ...applied];
  let governance = null;
  if (options.apply === true) {
    try {
      const implementation = await import('./skills-maintained-governance.mjs');
      governance = await implementation.reconcileMaintainedSkillGovernance(verified, options);
    } catch (error) {
      governance = {
        schemaVersion: 1,
        status: 'blocked',
        mode: 'blocked',
        actions: [],
        reason: `maintained Skill governance implementation failed closed: ${error.message}`,
      };
    }
  }
  if (governance?.status === 'blocked') {
    const result = {
      ...verified,
      command: 'skills bundle sync',
      status: 'fail',
      mode: 'blocked',
      actions: [...appliedActions, ...(governance.actions || [])],
      bootstrap,
      governance,
    };
    context.output(result, options, (data) => console.log(`Skills bundle sync: ${data.mode} (device governance blocked)`));
    return result;
  }
  const result = {
    ...verified,
    command: 'skills bundle sync',
    mode: appliedActions.length ? 'applied' : 'current',
    actions: appliedActions,
    ...(remote.verification ? { upstreamVerification: remote.verification } : {}),
    bootstrap,
    governance,
  };
  context.output(result, options, (data) => console.log(`Skills bundle sync: ${data.mode} (${data.actions.length} action(s))`));
  return result;
}
