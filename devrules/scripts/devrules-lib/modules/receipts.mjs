import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { ModuleContractError, moduleDigest, normalizeModuleRelativePath } from './contract.mjs';

function digest(content) {
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}

async function lstat(target) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function safeProjectedFile(root, target) {
  if (!normalizeModuleRelativePath(target)) throw new ModuleContractError(`unsafe projection receipt target: ${target}`);
  const segments = target.split('/');
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    const stat = await lstat(current);
    if (!stat) return { exists: false, target: current };
    if (stat.isSymbolicLink()) throw new ModuleContractError(`projection readback traverses a symbolic link: ${target}`);
  }
  const stat = await fs.stat(current);
  if (!stat.isFile()) throw new ModuleContractError(`projection readback target is not a file: ${target}`);
  return { exists: true, target: current };
}

export function projectionPlanReceipt(plan) {
  const status = plan.status === 'pass' ? 'planned' : plan.status;
  const semantic = {
    schemaVersion: 1,
    recordType: 'devrules-module-projection-receipt',
    status,
    catalogDigest: plan.catalogDigest,
    planDigest: plan.planDigest,
    host: plan.host,
    channel: plan.channel,
    targetCount: plan.files.length,
    targets: plan.files.map(({ target, contentDigest }) => ({ target, contentDigest })),
  };
  return {
    ...semantic,
    receiptDigest: moduleDigest(semantic),
  };
}

export function validateProjectionPlanReceipt(receipt, currentPlan) {
  const issues = [];
  if (receipt?.schemaVersion !== 1 || receipt?.recordType !== 'devrules-module-projection-receipt') {
    return ['projection receipt identity is invalid'];
  }
  if (!Array.isArray(receipt.targets)) return ['projection receipt targets are invalid'];
  const expectedStatus = currentPlan.status === 'pass' ? 'planned' : currentPlan.status;
  if (receipt.status !== expectedStatus) issues.push('projection receipt status differs from the current plan');
  if (receipt.catalogDigest !== currentPlan.catalogDigest) issues.push('projection receipt catalog digest is stale');
  if (receipt.planDigest !== currentPlan.planDigest) issues.push('projection receipt plan digest is stale');
  if (receipt.host !== currentPlan.host || receipt.channel !== currentPlan.channel) {
    issues.push('projection receipt host/channel identity differs from the current plan');
  }
  const expectedTargets = currentPlan.files.map(({ target, contentDigest }) => ({ target, contentDigest }));
  if (JSON.stringify(receipt.targets) !== JSON.stringify(expectedTargets)) {
    issues.push('projection receipt target closure differs from the current plan');
  }
  if (receipt.targetCount !== receipt.targets.length || receipt.targetCount !== expectedTargets.length) {
    issues.push('projection receipt target count is invalid');
  }
  const semantic = {
    schemaVersion: receipt.schemaVersion,
    recordType: receipt.recordType,
    status: receipt.status,
    catalogDigest: receipt.catalogDigest,
    planDigest: receipt.planDigest,
    host: receipt.host,
    channel: receipt.channel,
    targetCount: receipt.targetCount,
    targets: receipt.targets,
  };
  if (receipt.receiptDigest !== moduleDigest(semantic)) issues.push('projection receipt digest is invalid');
  return issues;
}

export async function readbackModuleProjection(plan, targetRoot) {
  const root = path.resolve(String(targetRoot || ''));
  if (!targetRoot || root === path.parse(root).root) throw new ModuleContractError('projection readback requires a non-root target directory');
  const rootState = await lstat(root);
  if (rootState?.isSymbolicLink()) throw new ModuleContractError('projection readback root may not be a symbolic link');
  const files = [];
  for (const expected of plan.files) {
    const state = await safeProjectedFile(root, expected.target);
    if (!state.exists) {
      files.push({ target: expected.target, status: 'missing', expectedDigest: expected.contentDigest, observedDigest: null });
      continue;
    }
    const content = await fs.readFile(state.target);
    const observedDigest = digest(content);
    files.push({
      target: expected.target,
      status: observedDigest === expected.contentDigest ? 'current' : 'drifted',
      expectedDigest: expected.contentDigest,
      observedDigest,
    });
  }
  const semantic = {
    catalogDigest: plan.catalogDigest,
    planDigest: plan.planDigest,
    host: plan.host,
    channel: plan.channel,
    files,
  };
  const current = files.every(({ status }) => status === 'current');
  return {
    schemaVersion: 1,
    recordType: 'devrules-module-projection-readback',
    status: current ? 'pass' : 'drifted',
    host: plan.host,
    channel: plan.channel,
    catalogDigest: plan.catalogDigest,
    planDigest: plan.planDigest,
    files,
    summary: {
      current: files.filter(({ status }) => status === 'current').length,
      missing: files.filter(({ status }) => status === 'missing').length,
      drifted: files.filter(({ status }) => status === 'drifted').length,
    },
    receiptDigest: moduleDigest(semantic),
  };
}
