import path from 'node:path';

export * from './project-truth-core.mjs';

import { isApply } from './cli-io.mjs';
import {
  ensureProjectTruth as ensureProjectTruthCore,
  runProjectTruthCommand as runProjectTruthCommandCore,
} from './project-truth-core.mjs';
import { convergeProjectInstance } from './project-instance-convergence.mjs';
import { convergeProjectDirectoryContract } from './project-directory-contract.mjs';

function instanceConvergenceOptions(options = {}) {
  return {
    ...(options.instanceConvergence || {}),
    // The runtime context is the shared source of truth. Keep this at the
    // wrapper boundary so every caller that supplies templateRoot reaches the
    // generated project-instance manifest convergence.
    ...(options.templateRoot === undefined ? {} : { templateRoot: options.templateRoot }),
  };
}

/**
 * Project Truth is the common project-local apply boundary reached by explicit
 * initialization, repository/workspace template sync, and automatic template
 * update after core-orchestration sync is unblocked. Keep the ledger owner in
 * project-truth-core.mjs and attach generated project-instance convergence
 * here so every apply path upgrades the same README, directory, and manifest
 * projections.
 */
export async function ensureProjectTruth(repoPath, apply, actions, options = {}) {
  const instanceConvergence = await convergeProjectInstance(
    repoPath,
    apply,
    actions,
    instanceConvergenceOptions(options),
  );
  const directoryContract = await convergeProjectDirectoryContract(
    repoPath,
    apply,
    actions,
    options.directoryContract || {},
  );
  const result = await ensureProjectTruthCore(repoPath, apply, actions, options);
  return { ...result, instanceConvergence, directoryContract };
}

export async function runProjectTruthCommand(action, options = {}) {
  if (action !== 'bootstrap' || !options.repo) {
    return runProjectTruthCommandCore(action, options);
  }
  const instanceActions = [];
  const repoPath = path.resolve(String(options.repo));
  const apply = isApply(options);
  const instanceConvergence = await convergeProjectInstance(
    repoPath,
    apply,
    instanceActions,
    instanceConvergenceOptions(options),
  );
  const directoryContract = await convergeProjectDirectoryContract(
    repoPath,
    apply,
    instanceActions,
    options.directoryContract || {},
  );
  const result = await runProjectTruthCommandCore(action, options);
  return {
    ...result,
    instanceConvergence,
    directoryContract,
    actions: [...instanceActions, ...(result.actions || [])],
  };
}
