import path from 'node:path';

import {
  defaultTaskArtifactFile,
  readTaskArtifactRegistry,
  runTaskArtifactCommand,
} from './task-artifact-registry.mjs';
import {
  applyTaskArtifactRemoval,
  planTaskArtifactCleanup,
} from './task-artifact-cleanup.mjs';
import { auditTaskArtifacts } from './task-artifact-audit.mjs';
import { taskArtifactPreflight } from './task-artifact-capacity.mjs';
import { auditTaskArtifactCoverage } from './task-artifact-coverage.mjs';
import { runTaskArtifactProcess } from './task-artifact-runner.mjs';

const REGISTRY_COMMANDS = ['artifact-status', 'artifact-claim', 'artifact-heartbeat', 'artifact-release'];
const PLAN_COMMANDS = ['artifact-plan', 'artifact-cleanup'];
export const TASK_ARTIFACT_COMMANDS = [
  ...REGISTRY_COMMANDS,
  'artifact-preflight',
  'artifact-audit',
  'artifact-coverage',
  'artifact-run',
  ...PLAN_COMMANDS,
];

export function isTaskArtifactCommand(command) {
  return TASK_ARTIFACT_COMMANDS.includes(command);
}

export function taskArtifactArgumentDefaults() {
  return {
    artifactFile: defaultTaskArtifactFile(),
    artifactId: '',
    artifactPath: '',
    artifactRoot: '',
    artifactProjectRoot: '',
    artifactKind: 'build',
    artifactLifecycle: 'ephemeral',
    artifactOwnerPid: 0,
    artifactOwnerName: '',
    artifactOwnerStartTime: '',
    artifactOrphanPolicy: 'release-only',
    artifactRetentionUntil: '',
    artifactRetentionReason: '',
    artifactRequiredBytes: 0,
    artifactReserveBytes: 0,
    artifactAuditTrigger: '',
    artifactAuditMaxDepth: 4,
    artifactAuditLimit: 20,
    artifactCoverageMaxFiles: 5000,
    artifactHeartbeatSeconds: 300,
    artifactRunCwd: process.cwd(),
    artifactRunCommand: [],
  };
}

export function taskArtifactCleanupOptions(policy, filePath) {
  return {
    filePath,
    orphanGraceMinutes: policy.taskArtifactOrphanGraceMinutes,
    heartbeatTtlMinutes: policy.taskArtifactHeartbeatTtlMinutes,
    reclaimGraceMinutes: policy.taskArtifactReclaimGraceMinutes,
  };
}

export function parseTaskArtifactArgument(token, values, args) {
  if (token === '--artifact-file') args.artifactFile = path.resolve(values.shift());
  else if (token === '--artifact-id') args.artifactId = String(values.shift() || '');
  else if (token === '--artifact-path') args.artifactPath = path.resolve(values.shift());
  else if (token === '--artifact-root') args.artifactRoot = path.resolve(values.shift());
  else if (token === '--project-root') args.artifactProjectRoot = path.resolve(values.shift());
  else if (token === '--artifact-kind') args.artifactKind = String(values.shift() || 'build');
  else if (token === '--artifact-lifecycle') args.artifactLifecycle = String(values.shift() || 'ephemeral');
  else if (token === '--artifact-owner-pid') args.artifactOwnerPid = Number(values.shift());
  else if (token === '--artifact-owner-name') args.artifactOwnerName = String(values.shift() || '');
  else if (token === '--artifact-owner-start-time') args.artifactOwnerStartTime = String(values.shift() || '');
  else if (token === '--artifact-orphan-policy') args.artifactOrphanPolicy = String(values.shift() || 'release-only');
  else if (token === '--retain-until') args.artifactRetentionUntil = String(values.shift() || '');
  else if (token === '--retention-reason') args.artifactRetentionReason = String(values.shift() || '');
  else if (token === '--required-bytes') args.artifactRequiredBytes = Number(values.shift());
  else if (token === '--reserve-bytes') args.artifactReserveBytes = Number(values.shift());
  else if (token === '--audit-trigger') args.artifactAuditTrigger = String(values.shift() || '');
  else if (token === '--audit-max-depth') args.artifactAuditMaxDepth = Number(values.shift());
  else if (token === '--audit-limit') args.artifactAuditLimit = Number(values.shift());
  else if (token === '--coverage-max-files') args.artifactCoverageMaxFiles = Number(values.shift());
  else if (token === '--artifact-heartbeat-seconds') args.artifactHeartbeatSeconds = Number(values.shift());
  else if (token === '--run-cwd') args.artifactRunCwd = path.resolve(values.shift());
  else return false;
  return true;
}

export async function runTaskArtifactCommandLine(args, policy, dependencies = {}) {
  const commandRunner = dependencies.runTaskArtifactCommand || runTaskArtifactCommand;
  const cleanupPlanner = dependencies.planTaskArtifactCleanup || planTaskArtifactCleanup;
  const removalRunner = dependencies.applyTaskArtifactRemoval || applyTaskArtifactRemoval;
  const preflightRunner = dependencies.taskArtifactPreflight || taskArtifactPreflight;
  const auditRunner = dependencies.auditTaskArtifacts || auditTaskArtifacts;
  const coverageRunner = dependencies.auditTaskArtifactCoverage || auditTaskArtifactCoverage;
  const processRunner = dependencies.runTaskArtifactProcess || runTaskArtifactProcess;

  if (args.command === 'artifact-run') {
    return processRunner({
      apply: args.apply,
      artifactFile: args.artifactFile,
      projectId: args.projectId,
      taskId: args.taskId,
      artifactId: args.artifactId,
      artifactPath: args.artifactPath,
      artifactRoot: args.artifactRoot,
      artifactKind: args.artifactKind,
      artifactLifecycle: args.artifactLifecycle,
      projectRoot: args.artifactProjectRoot,
      requiredBytes: args.artifactRequiredBytes,
      reserveBytes: args.artifactReserveBytes,
      heartbeatSeconds: args.artifactHeartbeatSeconds,
      heartbeatTtlMinutes: policy.taskArtifactHeartbeatTtlMinutes,
      orphanGraceMinutes: policy.taskArtifactOrphanGraceMinutes,
      runCwd: args.artifactRunCwd,
      runCommand: args.artifactRunCommand,
    });
  }
  if (REGISTRY_COMMANDS.includes(args.command)) {
    return commandRunner({
      command: args.command,
      apply: args.apply,
      filePath: args.artifactFile,
      projectId: args.projectId,
      taskId: args.taskId,
      artifactId: args.artifactId,
      artifactPath: args.artifactPath,
      artifactRoot: args.artifactRoot,
      artifactKind: args.artifactKind,
      artifactLifecycle: args.artifactLifecycle,
      projectRoot: args.artifactProjectRoot,
      ownerPid: args.artifactOwnerPid || process.ppid,
      ownerName: args.artifactOwnerName,
      ownerStartTime: args.artifactOwnerStartTime,
      orphanPolicy: args.artifactOrphanPolicy,
      heartbeatTtlMinutes: policy.taskArtifactHeartbeatTtlMinutes,
      orphanGraceMinutes: policy.taskArtifactOrphanGraceMinutes,
      retentionUntil: args.artifactRetentionUntil,
      retentionReason: args.artifactRetentionReason,
      requiredBytes: args.artifactRequiredBytes,
      reserveBytes: args.artifactReserveBytes,
    });
  }
  if (args.command === 'artifact-preflight') {
    return preflightRunner({
      artifactRoot: args.artifactRoot,
      requiredBytes: args.artifactRequiredBytes,
      reserveBytes: args.artifactReserveBytes,
    });
  }
  if (args.command === 'artifact-audit') {
    const loaded = await readTaskArtifactRegistry({ filePath: args.artifactFile });
    if (!loaded.available) {
      return { command: args.command, status: 'fail', applied: false, scanned: false, filePath: args.artifactFile, error: loaded.error, candidates: [] };
    }
    return auditRunner({
      roots: args.roots,
      trigger: args.artifactAuditTrigger,
      registry: loaded.registry,
      freePercentWarn: policy.taskArtifactAuditFreePercentWarn,
      reserveBytes: args.artifactReserveBytes,
      maxDepth: args.artifactAuditMaxDepth,
      limit: args.artifactAuditLimit,
    });
  }
  if (args.command === 'artifact-coverage') {
    const loaded = await readTaskArtifactRegistry({ filePath: args.artifactFile });
    if (!loaded.available) {
      return { command: args.command, status: 'fail', applied: false, filePath: args.artifactFile, error: loaded.error, projects: [] };
    }
    return coverageRunner({
      roots: args.roots,
      registry: loaded.registry,
      maxFiles: args.artifactCoverageMaxFiles,
    });
  }
  const taskArtifacts = await cleanupPlanner(taskArtifactCleanupOptions(policy, args.artifactFile));
  if (!taskArtifacts.available) {
    return {
      command: args.command,
      status: 'fail',
      applied: false,
      filePath: args.artifactFile,
      artifacts: [],
      taskArtifacts,
      actions: [],
      error: taskArtifacts.error,
    };
  }
  if (args.command === 'artifact-plan' || !args.apply) {
    return {
      command: args.command,
      status: 'dry-run',
      applied: false,
      filePath: args.artifactFile,
      artifacts: [],
      taskArtifacts,
      actions: taskArtifacts.actions.map((action) => ({ ...action, applied: false })),
    };
  }
  const results = [];
  for (const action of taskArtifacts.actions) {
    results.push(await removalRunner(action, taskArtifactCleanupOptions(policy, args.artifactFile)));
  }
  return {
    command: args.command,
    status: results.some((item) => item.applied === false && !item.deferred)
      ? 'partial'
      : (results.some((item) => item.deferred) ? 'deferred' : 'pass'),
    applied: true,
    filePath: args.artifactFile,
    artifacts: [],
    taskArtifacts,
    results,
  };
}

export function renderTaskArtifactCommandText(result) {
  const lines = [
    `Task artifact ${result.command}: ${(result.status || 'report').toUpperCase()}`,
    `Registry: ${result.filePath || 'n/a'}`,
  ];
  if (Array.isArray(result.artifacts)) lines.push(`Artifacts: ${result.artifacts.length}`);
  if (result.taskArtifacts) {
    lines.push(`Registry records: ${result.taskArtifacts.registryCount || 0}`);
    lines.push(`Cleanup actions: ${(result.actions || result.results || []).length}`);
    for (const item of result.results || result.actions || []) {
      lines.push(`- [${item.applied ? 'APPLY' : 'PLAN'}] ${item.projectId || ''}/${item.taskId || ''}/${item.artifactId || ''}: ${item.reason || item.detail || ''}`);
    }
  }
  if (result.scanned !== undefined) lines.push(`Deep scan: ${result.scanned ? 'yes' : 'no'}${result.trigger ? ` (${result.trigger})` : ''}`);
  for (const item of result.candidates || []) {
    lines.push(`- ${item.path}: allocated=${item.allocatedBytes || 0}, apparent=${item.apparentBytes || 0}, entries=${item.entries || 0}, registered=${item.registered ? 'yes' : 'no'}`);
  }
  if (result.availableBytes !== undefined) lines.push(`Available: ${result.availableBytes}; needed: ${result.neededBytes}`);
  if (result.command === 'artifact-run') {
    lines.push(`Executed: ${result.executed ? 'yes' : 'no'}`);
    if (result.artifactPath) lines.push(`Artifact: ${result.artifactPath}`);
    if (result.executable) lines.push(`Executable: ${result.executable} (${result.argumentCount || 0} arguments hidden)`);
    if (result.child) lines.push(`Child: exit=${result.child.exitCode ?? 'n/a'} signal=${result.child.signal || 'none'}`);
    if (result.release) lines.push(`Release finalizer: ${result.release.status || 'unknown'}`);
  }
  if (result.summary) {
    lines.push(
      `Coverage: projects=${result.summary.projects || 0}, material-files=${result.summary.materialPathFiles || 0}, managed-files=${result.summary.managedLifecycleFiles || 0}, unmanaged-files=${result.summary.unmanagedFiles || 0}, registry-records=${result.summary.registryRecords || 0}`,
    );
    for (const project of result.projects || []) {
      lines.push(`- ${project.root}: ${project.status}; unmanaged=${project.unmanagedFiles || 0}; ${project.reason || ''}`);
    }
  }
  if (result.reason) lines.push(result.reason);
  if (result.error) lines.push(`Error: ${result.error}`);
  if (result.status === 'dry-run') lines.push('Dry-run only; pass --apply to mutate the device-local task-artifact registry.');
  return lines.join('\n');
}

export { taskArtifactPreflight };
