import { inspectWindowsPressureReclaim, applyWindowsPressureReclaim } from './windows-pressure-reclaim.mjs';
import { validateReclaimCount } from './windows-reclaim-policy.mjs';
import { validateSamplingIntervalMs } from './sampling-interval.mjs';

export async function runWindowsWatchdogReclaim({ args, result, resourceCapacity, runCapture, memorySnapshot,
  platform = process.platform, inspect = inspectWindowsPressureReclaim, apply = applyWindowsPressureReclaim,
  wait = delay => new Promise(resolve => setTimeout(resolve, delay)),
}) {
  if (args.command !== 'lane-watchdog' || !args.apply || platform !== 'win32') return result;
  const emulatorLimit = validateReclaimCount(args.emulatorLimit ?? 3, 'emulatorLimit');
  const buildLimit = validateReclaimCount(args.buildLimit ?? 2, 'buildLimit');
  const graceSamples = validateReclaimCount(args.reclaimGraceSamples ?? 3, 'graceSamples');
  const stageDelay = validateSamplingIntervalMs(args.reclaimStageIntervalMs ?? 0, { label: 'reclaimStageIntervalMs' });
  // Disk pressure never authorizes process termination.
  const pressureConfirmed = resourceCapacity?.memoryObservation?.pressure === true;
  const reclaim = await inspect({ platform, emulatorLimit, buildLimit, graceSamples,
    priorityFile: args.priorityFile, pressureConfirmed, runCapture });
  const actions = [];
  if (reclaim.available && !reclaim.warningOnly && pressureConfirmed) {
    for (const [index, action] of reclaim.actions.entries()) {
      const applied = await apply(action, { platform, priorityFile: args.priorityFile, runCapture,
        revalidatePressure: typeof memorySnapshot === 'function' ? () => memorySnapshot(args.memoryPressureFreeWarnPercent, {
          sampleCount: args.memoryPressureSampleCount, sampleIntervalMs: args.memoryPressureSampleIntervalMs,
          criticalSwapUsagePercent: args.criticalSwapUsagePercent, explicitLagObserved: args.simulatorLagObserved,
        }) : undefined });
      actions.push(applied);
      if (!applied.applied) break;
      if (stageDelay > 0 && index < reclaim.actions.length - 1) await wait(stageDelay);
    }
  }
  const failed = actions.some(action => !action.applied);
  const status = !reclaim.available ? (['fail', 'blocked', 'partial'].includes(result.status) ? result.status : 'partial')
    : failed ? (['fail', 'blocked'].includes(result.status) ? result.status : 'partial')
      : actions.length > 0 && result.status === 'pass' ? 'reclaimed' : result.status;
  return { ...result, command: 'lane-watchdog', status, windowsReclaim: {
    available: reclaim.available, pressure: pressureConfirmed, warningOnly: reclaim.warningOnly,
    consecutive: reclaim.consecutive, graceSamples: reclaim.graceSamples, emulatorCount: reclaim.emulatorCount,
    buildCount: reclaim.buildCount, actions, reason: reclaim.reason,
  } };
}
