import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { deviceAgentStatus } from './device-maintenance-agent.mjs';
import { executionLaneWatchdogStatus } from './execution-lane-watchdog-agent.mjs';
import { resolveIdleResourcePolicy } from './idle-resource-policy.mjs';
import { classifyOutcome } from './outcome-status.mjs';
import { runDeviceBaselineCommand } from './device-baseline-command.mjs';
import { buildSkillsQuickConsistency } from './skills-quick-consistency.mjs';
import { runSpeechPreferencesCommand } from './speech-preferences-command.mjs';
import { authorizationReceiptStatus, formatAuthorizationContext } from '../../hooks/authorization-receipt-core.mjs';
import { activeWorkflowSessionContext } from '../../hooks/workflow-session-core.mjs';
import { inspectTemplateDeployment } from '../../hooks/template-deployment-integrity.mjs';
import {
  inspectProjectRegistrationAsync as inspectProjectRegistration,
  isProjectRegistrationDevelopmentEligible,
} from '../../hooks/project-portfolio-core.mjs';

const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const execFileAsync = promisify(execFile);

async function boundedRunCapture(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      encoding: 'utf8',
      timeout: 500,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error.stdout || ''),
      stderr: String(error.stderr || error.message || error),
      timedOut: error.killed === true || error.code === 'ETIMEDOUT',
    };
  }
}

function parseOptions(argv) {
  const [action, ...tokens] = argv;
  if (action !== 'snapshot') throw new Error(`Unknown session command: ${action || ''}`);
  const options = { json: false };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--json') options.json = true;
    else if (token === '--max-age-days') options.maxAgeDays = Number(tokens[++index]);
    else if (token === '--repo') options.repo = path.resolve(String(tokens[++index] || ''));
    else throw new Error(`Unknown session snapshot option: ${token}`);
  }
  return options;
}

async function settle(id, operation, summarize) {
  const startedAt = Date.now();
  try {
    const result = await operation();
    return {
      id,
      available: true,
      durationMs: Date.now() - startedAt,
      ...summarize(result),
    };
  } catch (error) {
    return {
      id,
      available: false,
      durationMs: Date.now() - startedAt,
      status: 'unknown',
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function readIdleSchedulerPolicy(templateRoot = TEMPLATE_ROOT, homeDir = os.homedir()) {
  const [config, deviceOverride] = await Promise.all([
    fs.readFile(path.join(templateRoot, 'config.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(homeDir, '.config', 'devrules', 'idle-resource-override.json'), 'utf8')
      .then(JSON.parse)
      .catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      }),
  ]);
  return resolveIdleResourcePolicy(config, deviceOverride);
}

async function idleSchedulerStatus() {
  const scriptPath = path.join(TEMPLATE_ROOT, 'scripts', 'idle-resource-maintenance.mjs');
  const policy = await readIdleSchedulerPolicy();
  const agentOptions = {
    scriptPath,
    nodePath: process.execPath,
    policy,
    intervalMinutes: policy.executionLaneWatchdogIntervalMinutes,
    runCapture: boundedRunCapture,
  };
  const [maintenance, laneWatchdog] = await Promise.all([
    deviceAgentStatus(agentOptions),
    executionLaneWatchdogStatus(agentOptions),
  ]);
  return {
    status: maintenance.healthy && laneWatchdog.healthy ? 'pass' : 'missing',
    healthy: maintenance.healthy === true && laneWatchdog.healthy === true,
    scheduler: maintenance.scheduler || laneWatchdog.scheduler || 'unknown',
    maintenanceStatus: maintenance.status,
    maintenanceConfigurationHealthy: maintenance.configurationHealthy === true,
    maintenanceExecutionFresh: maintenance.executionFresh === true,
    maintenanceFreshnessSource: maintenance.freshnessSource || 'unknown',
    maintenanceLastSuccessAt: maintenance.lastSuccessAt || '',
    laneWatchdogStatus: laneWatchdog.status,
  };
}

export function projectRegistrationAcceptable(check) {
  return isProjectRegistrationDevelopmentEligible(check);
}

function acceptable(check) {
  if (!check.available) return false;
  if (check.id === 'skills-consistency') return check.status === 'pass';
  if (check.id === 'device-baseline') return check.status === 'current';
  if (check.id === 'speech-preferences') return check.status === 'pass';
  if (check.id === 'idle-scheduler') return check.healthy === true;
  if (check.id === 'project-registration') return projectRegistrationAcceptable(check);
  return false;
}

export async function buildSessionSnapshot(options = {}) {
  const startedAt = Date.now();
  const checkOperations = [
    settle('skills-consistency', () => buildSkillsQuickConsistency(), (result) => ({
      status: result.status,
      skillCount: result.skillCount,
      scope: result.scope,
      supportingFilesVerified: result.supportingFilesVerified,
      driftedEntries: result.driftedEntries.length,
      divergentDevices: result.observations.divergent,
      currentDeviceObserved: result.observations.currentDeviceObserved,
    })),
    settle('device-baseline', () => runDeviceBaselineCommand('status', { maxAgeDays: options.maxAgeDays, quick: true }), (result) => ({
      status: result.status,
      freshness: result.freshness?.state || 'unknown',
      drifted: result.drifted,
      verificationScope: result.verificationScope,
      issueCount: result.issues.length,
    })),
    settle('speech-preferences', () => runSpeechPreferencesCommand('audit'), (result) => ({
      status: result.status,
      entryCount: result.entryCount || 0,
      issueCount: result.issues.length,
    })),
    settle('idle-scheduler', idleSchedulerStatus, (result) => ({
      status: result.status || (result.healthy ? 'pass' : 'fail'),
      healthy: result.healthy === true,
      scheduler: result.scheduler || 'unknown',
      maintenanceConfigurationHealthy: result.maintenanceConfigurationHealthy === true,
      maintenanceExecutionFresh: result.maintenanceExecutionFresh === true,
      maintenanceFreshnessSource: result.maintenanceFreshnessSource || 'unknown',
      maintenanceLastSuccessAt: result.maintenanceLastSuccessAt || '',
    })),
  ];
  if (options.repo) {
    const registrationInspector = options.inspectProjectRegistration || inspectProjectRegistration;
    checkOperations.push(settle(
      'project-registration',
      () => registrationInspector(options.repo),
      (result) => ({
        status: result.status,
        runtimeDeviceId: result.runtimeDeviceId || '',
        projectId: result.projectRecord?.project?.projectId || '',
        projectName: result.projectRecord?.project?.displayName || '',
        matchBasis: result.matchBasis || '',
        checkoutRole: result.checkoutRole || '',
        locationStatus: result.locationStatus || '',
        primaryDeviceId: result.primaryDeviceId || result.activeDeviceId || '',
        primaryDeviceName: result.primaryDeviceName || '',
        currentDeviceId: result.currentDeviceId || result.deviceRecord?.deviceProfile?.deviceId || '',
        currentDeviceName: result.currentDeviceName || result.deviceRecord?.deviceProfile?.displayName || '',
        deviceMatch: result.deviceMatch === true,
        developmentEligible: projectRegistrationAcceptable(result),
        locationClaimNeeded: result.locationClaimNeeded === true,
        decisionRouting: projectRegistrationAcceptable(result) ? 'none' : 'dedicated-project-maintenance-queue',
      }),
    ));
  }
  const checks = await Promise.all(checkOperations);
  const degraded = checks.filter((check) => !acceptable(check));
  let continuity = { status: 'not-scoped', repoRef: '', activeAuthorizations: 0, workflowSessions: 0, deployment: null, context: '' };
  if (options.repo) {
    try {
      const [authorization, workflow, deployment] = await Promise.all([
        authorizationReceiptStatus({ repo: options.repo, dataRoot: options.authorizationDataRoot }),
        activeWorkflowSessionContext({ repo: options.repo, dataRoot: options.workflowDataRoot }),
        inspectTemplateDeployment(options.repo, { templateRoot: TEMPLATE_ROOT }),
      ]);
      continuity = {
        status: deployment.status === 'degraded' || deployment.status === 'absent'
          ? 'degraded'
          : workflow.status === 'ambiguous' ? 'ambiguous' : 'current',
        repoRef: authorization.repoRef,
        activeAuthorizations: authorization.counts.active,
        workflowSessions: workflow.sessionCount,
        deployment,
        context: [formatAuthorizationContext(authorization), workflow.context].filter(Boolean).join(' '),
      };
    } catch (error) {
      continuity = {
        status: 'degraded',
        repoRef: '',
        activeAuthorizations: 0,
        workflowSessions: 0,
        deployment: null,
        context: '',
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }
  return {
    schemaVersion: 1,
    command: 'session snapshot',
    observedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    outcome: classifyOutcome({
      degraded: degraded.length > 0,
      reason: degraded.length
        ? `${degraded.length} session check(s) require attention; independent work may continue`
        : 'all required SessionStart checks are current',
    }),
    checks,
    continuity,
  };
}

function renderSessionSnapshot(result) {
  const lines = [
    `Session snapshot: ${result.outcome.status} (${result.durationMs}ms)`,
    result.outcome.reason,
  ];
  for (const check of result.checks) {
    lines.push(`- ${check.id}: ${check.status} (${check.durationMs}ms)`);
  }
  return lines.join('\n');
}

export async function runSessionSnapshotCli(argv, io = {}) {
  const options = parseOptions(argv);
  const result = await buildSessionSnapshot(options);
  const text = options.json ? JSON.stringify(result, null, 2) : renderSessionSnapshot(result);
  (io.stdout || ((value) => process.stdout.write(value)))(`${text}\n`);
  return { exitCode: 0, result };
}
