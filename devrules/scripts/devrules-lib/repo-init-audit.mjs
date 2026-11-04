export * from './repo-init-audit-core.mjs';

import { isApply } from './cli-io.mjs';
import { convergeProjectDirectoryContract } from './project-directory-contract.mjs';
import { convergeProjectInstance } from './project-instance-convergence.mjs';
import { initializeRepo as initializeRepoCore } from './repo-init-audit-core.mjs';

/**
 * Initialization writes the canonical manifest after Project Truth has already
 * reached the common apply boundary. Run one final idempotent convergence pass
 * so first-time projects retain the README, directory-contract, and
 * context-fractal module state in that final manifest as well.
 */
export async function initializeRepo(repoPath, options, context) {
  const result = await initializeRepoCore(repoPath, options, context);
  const apply = isApply(options);
  if (result.blocked) return result;
  const convergenceOptions = {
    sourceRoots: result.sourceRoots,
    semanticModules: result.semanticModules,
    anchorCandidates: result.anchorCandidates,
    allowPlannedInstance: !apply,
    templateRoot: context.templateRoot,
  };
  const instanceConvergence = await convergeProjectInstance(
    repoPath,
    apply,
    result.actions,
    convergenceOptions,
  );
  const directoryContract = await convergeProjectDirectoryContract(
    repoPath,
    apply,
    result.actions,
    {
      allowPlannedInstance: !apply,
      templateRoot: context.templateRoot,
    },
  );
  return { ...result, instanceConvergence, directoryContract };
}
