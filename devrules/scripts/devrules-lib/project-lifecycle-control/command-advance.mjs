import { DEFAULT_STATE_DIR } from './constants.mjs';
import { createExperienceDispatchPacket } from '../product-experience/lifecycle.mjs';
import { selectLifecycleDispatch, createDispatchPacket, recordAttempt } from './planner.mjs';
import { resolveStatePaths, withStateLock, writeDispatch } from './state.mjs';
import { baseContext, persistContext } from './command-context.mjs';
import { integerOption, option } from './command-options.mjs';

export async function commandAdvance(repo, options) {
  const execute = async () => {
    const context = await baseContext(repo, options);
    const limit = integerOption(options, 'limit', 3);
    const selected = [];
    const { selected: candidates, suppressed } = selectLifecycleDispatch(context.plan, context.attempts, {
      limit,
      includeProtected: options.includeProtected === true || options['include-protected'] === true,
    });
    let attempts = context.attempts;
    const dispatches = [];
    for (const task of candidates) {
      const packet = task.experience
        ? createExperienceDispatchPacket(context.plan, task, createDispatchPacket)
        : createDispatchPacket(context.plan, task);
      selected.push(task.id);
      if (options.apply) {
        dispatches.push(await writeDispatch(context.paths, packet));
        attempts = recordAttempt(attempts, task, packet);
      } else dispatches.push({ status: 'dry-run', path: `${context.paths.relative}/dispatch/${packet.taskId}.json` });
    }
    if (options.apply) await persistContext(context, { attempts });
    return {
      schemaVersion: 1,
      command: 'project lifecycle advance',
      status: selected.length
        ? options.apply ? 'dispatched' : 'dry-run'
        : suppressed.some((item) => item.reason.includes('fuse')) ? 'no-progress-blocked' : 'nothing-runnable',
      apply: options.apply === true,
      planFingerprint: context.plan.planFingerprint,
      selectedTaskIds: selected,
      dispatches,
      suppressed,
      decisionTaskIds: context.plan.decisionTaskIds,
      blockingTaskIds: context.plan.blockingTaskIds,
    };
  };
  const paths = await resolveStatePaths(repo, option(options, 'stateDir', 'state-dir') || DEFAULT_STATE_DIR);
  return options.apply ? withStateLock(paths, execute) : execute();
}
