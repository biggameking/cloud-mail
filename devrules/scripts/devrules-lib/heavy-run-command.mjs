import { heavyWorkloadWeight, runHeavyProcess as defaultRunHeavyProcess } from './heavy-process-runner.mjs';
import { mergeHeavyRunEnvironment } from './heavy-run-environment.mjs';

/**
 * Own the heavy-run command assembly outside the maintenance dispatcher.
 * The dispatcher still owns parsing and routing; this seam keeps the child
 * environment and live admission contract together without growing the CLI.
 */
export async function runHeavyCommand(args, dependencies = {}) {
  const runHeavyProcess = dependencies.runHeavyProcess || defaultRunHeavyProcess;
  const inspectHeavyLaneAdmission = dependencies.inspectHeavyLaneAdmission;
  if (typeof inspectHeavyLaneAdmission !== 'function') {
    throw new Error('heavy-run requires a live resource admission inspector');
  }
  const effectiveResourceWeight = heavyWorkloadWeight(args.workloadKind || 'custom-heavy', args.resourceWeight);
  const childEnvironment = mergeHeavyRunEnvironment(args.heavyRunEnvironment);
  const result = await runHeavyProcess({
    filePath: args.executionLaneFile,
    priorityFile: args.priorityFile,
    lane: args.executionLane || 'ios-heavy',
    projectId: args.projectId,
    projectRoot: args.artifactProjectRoot || args.runCwd,
    taskId: args.taskId,
    attemptKey: args.attemptKey,
    retryScope: args.retryScope,
    retryReason: args.retryReason,
    workloadKind: args.workloadKind || 'custom-heavy',
    resourceWeight: effectiveResourceWeight,
    cwd: args.runCwd,
    env: childEnvironment.environment,
    command: args.heavyRunCommand,
  }, {
    inspectAdmission: () => inspectHeavyLaneAdmission({
      ...args,
      resourceWeight: effectiveResourceWeight,
      executionLane: args.executionLane || 'ios-heavy',
      executionProjectRoot: args.artifactProjectRoot || args.runCwd,
    }),
  });
  if (childEnvironment.names.length > 0) {
    result.childEnvironment = { names: childEnvironment.names };
  }
  return result;
}
