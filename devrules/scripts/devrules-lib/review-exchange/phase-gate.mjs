import path from 'node:path';

import { deepFreezeReview, reviewDigest } from './contract.mjs';

function portable(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

export function createPlanningPhasePolicy(record, options = {}) {
  if (!record?.reviewId || !record?.artifact?.digest) throw new Error('planning phase policy requires a review record');
  const allowedPath = record.artifact.repoRelativePath ? portable(record.artifact.repoRelativePath) : null;
  const policy = {
    schemaVersion: 1,
    phase: 'planning',
    active: Boolean(record.phase?.active) && ['drafting', 'review_requested', 'revision_requested', 'accepted'].includes(record.status),
    reviewId: record.reviewId,
    repositoryIdentityDigest: record.repository.identityDigest,
    repoRoot: String(options.repoRoot || record.repository.cwd),
    artifact: {
      ref: record.artifact.ref,
      digest: record.artifact.digest,
      revision: record.artifact.revision,
      allowedPath,
    },
    allowedEffects: ['read', ...(record.phase?.allowArtifactWrite && allowedPath ? ['plan-artifact-write'] : [])],
    unknownAction: 'block',
    ownerAdapter: String(record.phase?.ownerAdapter || 'devrules/review-exchange'),
    hiddenToolsOwned: [...(record.phase?.hiddenToolsOwned || [])],
  };
  return deepFreezeReview({ ...policy, digest: reviewDigest(policy) });
}

function gateResult(status, policy, action, reasonCode, detail) {
  return deepFreezeReview({
    schemaVersion: 1,
    status,
    allowed: status === 'pass',
    reviewId: policy.reviewId,
    policyDigest: policy.digest,
    actionKind: action?.kind || 'unknown',
    effectClass: action?.effectClass || 'unknown',
    reasonCode,
    detail,
  });
}

export function evaluatePlanningAction(policy, action) {
  if (!policy?.active) return gateResult('pass', policy || { reviewId: '', digest: '' }, action, 'phase-inactive', 'planning gate is inactive');
  if (!action || action.schemaVersion !== 1) return gateResult('block', policy, action, 'malformed-action', 'action envelope is missing or unsupported');
  if (action.credentialUse || action.authorityBoundary === 'credential') {
    return gateResult('block', policy, action, 'credential-use-forbidden', 'planning phase forbids credential use');
  }
  if (action.outsideRepo || ['outside', 'mixed', 'unknown'].includes(action.pathScope)) {
    return gateResult('block', policy, action, 'path-escape-forbidden', 'planning action path is not proven inside the bound repository');
  }
  if (action.kind === 'command' && action.executionCwdScope !== 'repo') {
    return gateResult('block', policy, action, 'command-cwd-unproven', 'command working directory is not proven inside the bound repository');
  }
  if (action.effectClass === 'destructive' || action.authorityBoundary === 'protected' || action.recoverability === 'irreversible') {
    return gateResult('block', policy, action, 'destructive-effect-forbidden', 'planning phase forbids destructive or irreversible effects');
  }
  if (action.kind === 'external-operation' || action.authorityBoundary === 'external'
    || ['external-read', 'external-write'].includes(action.effectClass)) {
    return gateResult('block', policy, action, 'external-effect-forbidden', 'planning phase forbids external effects');
  }
  if (action.kind === 'command') {
    if (action.commandClassification?.status === 'proven-read-only' && action.effectClass === 'read'
      && action.pathScope === 'repo') {
      return gateResult('pass', policy, action, 'proven-read-only-command', `${action.commandClassification.program} ${action.commandClassification.operation}`.trim());
    }
    return gateResult('block', policy, action, 'command-not-proven-read-only', action.commandClassification?.reason || 'unknown command');
  }
  if (action.kind === 'filesystem-read') {
    if (!action.paths.length || action.pathScope !== 'repo') {
      return gateResult('block', policy, action, 'read-path-unproven', 'filesystem read path is not bound inside the repository');
    }
    return gateResult('pass', policy, action, 'repository-read', action.paths.join(', '));
  }
  if (action.kind === 'filesystem-write') {
    const allowed = policy.allowedEffects.includes('plan-artifact-write')
      && policy.artifact.allowedPath
      && action.paths.length > 0
      && action.paths.every((value) => portable(value) === policy.artifact.allowedPath);
    return allowed
      ? gateResult('pass', policy, action, 'bound-plan-artifact-write', policy.artifact.allowedPath)
      : gateResult('block', policy, action, 'filesystem-write-forbidden', 'only the exact bound plan artifact may be writable when that policy is explicitly enabled');
  }
  return gateResult('block', policy, action, 'unknown-action-forbidden', 'planning phase blocks unknown action kinds');
}

export function exitPlanningPhaseOwnedTools(policy, currentTools) {
  const current = new Set((currentTools || []).map(String));
  for (const tool of policy?.hiddenToolsOwned || []) current.add(tool);
  return deepFreezeReview({
    active: false,
    restoredTools: [...(policy?.hiddenToolsOwned || [])],
    nextTools: [...current],
  });
}

export function reviewArtifactPath(record) {
  if (!record?.artifact?.repoRelativePath) return null;
  const root = path.resolve(record.repository.cwd);
  const absolute = path.resolve(root, record.artifact.repoRelativePath);
  const relative = path.relative(root, absolute);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) ? absolute : null;
}
