import { inspectBuildActivity } from './active-build-processes.mjs';
import {
  applyManagedProcessTermination,
  planManagedProcessCleanup,
  renderManagedProcessResult,
  runManagedProcessCommand,
} from './managed-process-registry.mjs';

const REGISTRY_COMMANDS = ['process-status', 'process-claim', 'process-heartbeat', 'process-release'];
const PLAN_COMMANDS = ['process-plan', 'process-cleanup'];
export const MANAGED_PROCESS_COMMANDS = ['process-gates', ...REGISTRY_COMMANDS, ...PLAN_COMMANDS];

export function isManagedProcessCommand(command) {
  return MANAGED_PROCESS_COMMANDS.includes(command);
}

export async function runManagedProcessCommandLine(args, policy, {
  planCleanup = planManagedProcessCleanup, applyTermination = applyManagedProcessTermination,
} = {}) {
  if (args.command === 'process-gates') {
    const activity = await inspectBuildActivity();
    return { command: 'process-gates', status: activity.available ? 'pass' : 'unknown', applied: false, ...activity };
  }
  if (REGISTRY_COMMANDS.includes(args.command)) {
    return runManagedProcessCommand({
      command: args.command,
      apply: args.apply,
      filePath: args.processFile,
      projectId: args.projectId,
      taskId: args.taskId,
      pid: args.pid,
      processGroupId: args.processGroupId,
      parentPid: args.parentPid,
      name: args.processName,
      cwd: args.processCwd,
      commandKind: args.processKind,
      orphanPolicy: args.processOrphanPolicy,
    });
  }
  const managedProcesses = await planCleanup({
    filePath: args.processFile,
    orphanGraceMinutes: policy.managedProcessOrphanGraceMinutes,
    heartbeatTtlMinutes: policy.managedProcessHeartbeatTtlMinutes,
  });
  if (managedProcesses.available !== true) return {
    command: args.command, status: 'blocked', applied: false,
    error: managedProcesses.error || 'managed process evidence unavailable', managedProcesses, actions: [],
  };
  if (args.command === 'process-plan' || !args.apply) {
    return {
      command: args.command,
      status: 'dry-run',
      applied: false,
      managedProcesses,
      actions: managedProcesses.actions.map((action) => ({ ...action, applied: false })),
    };
  }
  const results = [];
  for (const action of managedProcesses.actions) {
    results.push(await applyTermination(action, {
      filePath: args.processFile,
      orphanGraceMinutes: policy.managedProcessOrphanGraceMinutes,
      heartbeatTtlMinutes: policy.managedProcessHeartbeatTtlMinutes,
    }));
  }
  return {
    command: args.command,
    status: results.some((item) => item.applied === false && !item.deferred)
      ? 'partial'
      : (results.some((item) => item.deferred) ? 'deferred' : 'pass'),
    applied: true,
    managedProcesses,
    results,
  };
}

export function renderManagedProcessCommandText(result) {
  if (result.command === 'process-gates') {
    const active = ['rust', 'swift', 'gradle', 'xcode', 'simulator', 'web', 'tests']
      .filter((lane) => result[lane]?.active)
      .map((lane) => `${lane}=${result[lane].count}`);
    return `Process gates: ${result.available ? 'AVAILABLE' : 'UNKNOWN'}${active.length > 0 ? `; active=${active.join(', ')}` : '; no classified build/test lanes'}${result.error ? `; ${result.error}` : ''}`;
  }
  if (REGISTRY_COMMANDS.includes(result.command)) return renderManagedProcessResult(result);
  const lines = [
    `Managed process ${result.command}: ${(result.status || 'report').toUpperCase()}`,
    `Registry: ${result.managedProcesses?.filePath || result.filePath || 'unknown'}`,
    `Registry records: ${result.managedProcesses?.registryCount || 0}`,
    `Cleanup actions: ${(result.actions || result.results || []).filter((item) => item.kind === 'managedProcess.terminate').length}`,
  ];
  for (const item of result.results || result.actions || []) lines.push(`- [${item.applied ? 'APPLY' : 'PLAN'}] ${item.projectId || ''}/${item.taskId || ''} pid=${item.pid || ''}: ${item.reason || item.detail || ''}`);
  if (result.error) lines.push(`Error: ${result.error}`);
  if (result.status === 'dry-run') lines.push('Dry-run only; pass --apply to send SIGTERM to exact proven-orphan process-group leaders.');
  return lines.join('\n');
}
