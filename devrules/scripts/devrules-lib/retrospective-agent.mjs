import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { atomicWriteFile } from './safe-files.mjs';
import { windowsRetrospectiveRegistrationMatches, macRetrospectiveRegistrationMatches } from './retrospective-agent-registration.mjs';
import { buildRetrospectiveAgentSpec, policy, parseSchedule, parseWeekday } from './retrospective-agent-platforms.mjs';

export { buildRetrospectiveAgentSpec } from './retrospective-agent-platforms.mjs';

const execFileAsync = promisify(execFile);
const SCHEDULER_TIMEOUT_MS = 30_000;

async function runCapture(command, args) {
  try {
    const result = await execFileAsync(command, args, {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout: SCHEDULER_TIMEOUT_MS,
      windowsHide: true,
    });
    return { ok: true, stdout: String(result.stdout || ''), stderr: String(result.stderr || '') };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error?.stdout || ''),
      stderr: String(error?.stderr || error?.message || error),
      code: error?.code,
    };
  }
}

async function loadPolicy(policyPath, options = {}) {
  try {
    const value = JSON.parse(await fs.readFile(policyPath, 'utf8'));
    if (value?.enabled !== true || ![1, 2, 3].includes(value.schemaVersion)) throw new Error('invalid schema or enabled state');
    const migrated = value.schemaVersion === 1
      ? { ...policy({ schedule: value.schedule, weekday: value.weekday }) }
      : value.schemaVersion === 2
        ? { ...policy(value) }
        : value;
    parseSchedule(migrated.dailySchedule);
    parseSchedule(migrated.weeklySchedule);
    parseWeekday(migrated.weekday);
    const current = value.schemaVersion === 3
      && value.executionScope === 'deterministic-scan-and-analysis-only'
      && value.semanticReviewOwner === 'model-capable-agent';
    return { exists: true, valid: true, current, value: migrated };
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, valid: true, value: policy(options) };
    return { exists: true, valid: false, value: policy(options), error: error.message };
  }
}

async function fileCurrent(filePath, expected) {
  return filePath
    ? fs.readFile(filePath, 'utf8').then((value) => value === expected).catch(() => false)
    : true;
}

async function launcherAvailable(spec) {
  try {
    const [launcher, node] = await Promise.all([fs.lstat(spec.launcherPath), fs.stat(spec.nodePath)]);
    return launcher.isFile()
      && !launcher.isSymbolicLink()
      && node.isFile()
      && (spec.platform === 'win32' || process.platform === 'win32' || (node.mode & 0o111) !== 0);
  } catch {
    return false;
  }
}

async function launcherHealth(spec, probe = runCapture) {
  const available = await launcherAvailable(spec);
  if (!available) {
    return {
      available: false,
      compatible: false,
      reason: 'stable devrules launcher or Node runtime is unavailable',
    };
  }
  const result = await probe(spec.nodePath, [spec.launcherPath, '--help']);
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const compatible = result.ok && /\bdevrules retrospective scheduled-tick\b/.test(output);
  return {
    available: true,
    compatible,
    reason: compatible
      ? ''
      : 'stable devrules launcher does not expose the retrospective command; release/install the retrospective-capable runtime first',
  };
}

async function registration(spec, run) {
  if (spec.scheduler === 'launchd') {
    return run('launchctl', ['print', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
  }
  if (spec.scheduler === 'task-scheduler') {
    return run('schtasks.exe', ['/Query', '/TN', spec.taskName, '/XML']);
  }
  if (spec.scheduler === 'systemd-user') {
    const result = await run('systemctl', [
      '--user', 'show', spec.timerName,
      '--property=LoadState', '--property=ActiveState',
      '--property=UnitFileState', '--property=FragmentPath', '--no-pager',
    ]);
    return /(?:^|\n)LoadState=not-found(?:\n|$)/.test(String(result.stdout || ''))
      ? { ...result, ok: false }
      : result;
  }
  return { ok: false, stdout: '', stderr: 'unsupported scheduler' };
}

function definitelyAbsent(spec, result) {
  if (result.ok) return false;
  const detail = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (spec.scheduler === 'launchd') return /could not find service|service (?:was )?not found|\bnot found\b|no such process/i.test(detail);
  if (spec.scheduler === 'task-scheduler') return /cannot find|does not exist|\bnot found\b/i.test(detail);
  if (spec.scheduler === 'systemd-user') {
    return /could not be found|not-found|\bnot found\b|unit .* not loaded/i.test(detail);
  }
  return false;
}

function registrationMatches(spec, result) {
  if (!result.ok) return false;
  const output = String(result.stdout || '');
  if (spec.scheduler === 'launchd') {
    return macRetrospectiveRegistrationMatches(spec, output);
  }
  if (spec.scheduler === 'task-scheduler') {
    return windowsRetrospectiveRegistrationMatches(spec, output);
  }
  if (spec.scheduler === 'systemd-user') {
    return /(?:^|\n)LoadState=loaded(?:\n|$)/.test(output)
      && /(?:^|\n)ActiveState=active(?:\n|$)/.test(output)
      && /(?:^|\n)UnitFileState=enabled(?:\n|$)/.test(output)
      && output.includes(spec.timerPath);
  }
  return false;
}

function plannedActions(spec) {
  return [
    { kind: 'write', path: spec.policyPath },
    { kind: 'write', path: spec.wrapper },
    ...(spec.plist ? [{ kind: 'write', path: spec.plist }] : []),
    ...(spec.taskXmlPath ? [{ kind: 'write', path: spec.taskXmlPath }] : []),
    ...(spec.servicePath ? [{ kind: 'write', path: spec.servicePath }] : []),
    ...(spec.timerPath ? [{ kind: 'write', path: spec.timerPath }] : []),
    {
      kind: spec.scheduler === 'launchd'
        ? 'launchctl'
        : spec.scheduler === 'systemd-user' ? 'systemd-user' : 'task-scheduler',
      label: spec.label || spec.taskName || spec.timerName || '',
    },
  ];
}

export async function retrospectiveAgentStatus(options = {}) {
  const provisional = buildRetrospectiveAgentSpec(options);
  const stored = await loadPolicy(provisional.policyPath, options);
  const spec = buildRetrospectiveAgentSpec({ ...options, policy: stored.value, policyPath: provisional.policyPath });
  if (spec.scheduler === 'unsupported') {
    return {
      command: 'agent-status',
      status: 'unsupported',
      healthy: false,
      installed: false,
      scheduler: spec.scheduler,
      policyPath: spec.policyPath,
      dailySchedule: stored.value.dailySchedule,
      weeklySchedule: stored.value.weeklySchedule,
      schedule: stored.value.weeklySchedule,
      weekday: stored.value.weekday,
    };
  }
  const run = options.runCapture || runCapture;
  const [launcher, wrapperCurrent, plistCurrent, taskXmlCurrent, serviceCurrent, timerCurrent, registered] = await Promise.all([
    launcherHealth(spec, options.launcherProbe || runCapture),
    fileCurrent(spec.wrapper, spec.wrapperContent),
    fileCurrent(spec.plist, spec.plistContent),
    fileCurrent(spec.taskXmlPath, spec.taskXmlContent),
    fileCurrent(spec.servicePath, spec.serviceContent),
    fileCurrent(spec.timerPath, spec.timerContent),
    registration(spec, run),
  ]);
  const installed = await fs.stat(spec.wrapper).then(() => true).catch(() => false);
  const configurationCurrent = stored.exists && stored.valid && stored.current && wrapperCurrent && plistCurrent
    && taskXmlCurrent && serviceCurrent && timerCurrent;
  const registrationCurrent = registrationMatches(spec, registered);
  const healthy = launcher.compatible && installed && configurationCurrent && registrationCurrent;
  return {
    command: 'agent-status',
    status: healthy ? 'pass' : 'missing',
    healthy,
    installed,
    registered: registered.ok,
    registrationCurrent,
    configurationCurrent,
    launcherAvailable: launcher.available,
    launcherCompatible: launcher.compatible,
    launcherPath: spec.launcherPath,
    nodePath: spec.nodePath,
    scheduler: spec.scheduler,
    label: spec.label || '',
    taskName: spec.taskName || '',
    serviceName: spec.serviceName || '',
    timerName: spec.timerName || '',
    wrapper: spec.wrapper,
    plist: spec.plist,
    taskXmlPath: spec.taskXmlPath,
    servicePath: spec.servicePath,
    timerPath: spec.timerPath,
    policyPath: spec.policyPath,
    dailySchedule: stored.value.dailySchedule,
    weeklySchedule: stored.value.weeklySchedule,
    schedule: stored.value.weeklySchedule,
    weekday: stored.value.weekday,
    reason: !stored.valid ? `invalid device policy: ${stored.error}` : launcher.reason,
    executionScope: 'deterministic-scan-and-analysis-only',
    semanticReviewCapable: false,
    periodicAbsorptionRequiresModelAgent: true,
  };
}

export async function ensureRetrospectiveAgent(options = {}) {
  const selectedPolicy = policy(options);
  const spec = buildRetrospectiveAgentSpec({ ...options, policy: selectedPolicy });
  if (spec.scheduler === 'unsupported') {
    return {
      command: 'ensure-agent',
      status: options.apply ? 'blocked' : 'unsupported',
      applied: false,
      scheduler: spec.scheduler,
      reason: 'retrospective scheduler is unsupported on this platform',
      actions: [],
    };
  }
  const existing = await retrospectiveAgentStatus(options);
  if (
    existing.healthy
    && existing.dailySchedule === selectedPolicy.dailySchedule
    && existing.weeklySchedule === selectedPolicy.weeklySchedule
    && existing.weekday === selectedPolicy.weekday
  ) {
    return { ...existing, command: 'ensure-agent', applied: false, changed: false, actions: [] };
  }
  const actions = plannedActions(spec);
  if (options.apply !== true) {
    return {
      command: 'ensure-agent',
      status: 'dry-run',
      applied: false,
      requiresApply: true,
      scheduler: spec.scheduler,
      launcherAvailable: existing.launcherAvailable,
      launcherCompatible: existing.launcherCompatible,
      ready: existing.launcherCompatible === true,
      reason: existing.launcherCompatible ? '' : existing.reason,
      executionScope: 'deterministic-scan-and-analysis-only',
      semanticReviewCapable: false,
      periodicAbsorptionRequiresModelAgent: true,
      actions,
    };
  }
  const launcher = await launcherHealth(spec, options.launcherProbe || runCapture);
  if (!launcher.compatible) {
    return {
      command: 'ensure-agent',
      status: 'blocked',
      applied: false,
      changed: false,
      scheduler: spec.scheduler,
      launcherPath: spec.launcherPath,
      launcherAvailable: launcher.available,
      launcherCompatible: launcher.compatible,
      reason: launcher.reason,
      actions: [],
    };
  }
  await fs.mkdir(path.dirname(spec.policyPath), { recursive: true, mode: 0o700 });
  await fs.mkdir(spec.logDir, { recursive: true, mode: 0o700 });
  await atomicWriteFile(spec.policyPath, `${JSON.stringify(selectedPolicy, null, 2)}\n`, { mode: 0o600 });
  await atomicWriteFile(spec.wrapper, spec.wrapperContent, {
    mode: ['launchd', 'systemd-user'].includes(spec.scheduler) ? 0o700 : 0o600,
  });
  if (spec.plist) await atomicWriteFile(spec.plist, spec.plistContent, { mode: 0o600 });
  if (spec.taskXmlPath) await atomicWriteFile(spec.taskXmlPath, spec.taskXmlContent, { mode: 0o600 });
  if (spec.servicePath) await atomicWriteFile(spec.servicePath, spec.serviceContent, { mode: 0o600 });
  if (spec.timerPath) await atomicWriteFile(spec.timerPath, spec.timerContent, { mode: 0o600 });

  const run = options.runCapture || runCapture;
  if (spec.scheduler === 'launchd') {
    const before = await registration(spec, run);
    if (before.ok) {
      const removed = await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
      if (!removed.ok) throw new Error(`cannot replace retrospective LaunchAgent: ${removed.stderr || removed.stdout}`);
    } else if (!definitelyAbsent(spec, before)) {
      throw new Error('retrospective LaunchAgent registration state could not be verified');
    }
    const loaded = await run('launchctl', ['bootstrap', `gui/${process.getuid?.() ?? 0}`, spec.plist]);
    if (!loaded.ok) throw new Error(`cannot register retrospective LaunchAgent: ${loaded.stderr || loaded.stdout}`);
  } else if (spec.scheduler === 'task-scheduler') {
    const created = await run('schtasks.exe', ['/Create', '/TN', spec.taskName, '/XML', spec.taskXmlPath, '/F']);
    if (!created.ok) throw new Error(`cannot register retrospective scheduled task: ${created.stderr || created.stdout}`);
  } else {
    const reloaded = await run('systemctl', ['--user', 'daemon-reload']);
    if (!reloaded.ok) throw new Error(`cannot reload retrospective user units: ${reloaded.stderr || reloaded.stdout}`);
    const enabled = await run('systemctl', ['--user', 'enable', '--now', spec.timerName]);
    if (!enabled.ok) throw new Error(`cannot enable retrospective user timer: ${enabled.stderr || enabled.stdout}`);
  }
  const status = await retrospectiveAgentStatus({ ...options, policy: selectedPolicy });
  if (!status.healthy) {
    return {
      ...status,
      command: 'ensure-agent',
      status: 'blocked',
      applied: true,
      changed: true,
      actions,
      reason: status.reason || 'scheduler registration did not match the installed retrospective policy',
    };
  }
  return { ...status, command: 'ensure-agent', applied: true, changed: true, actions };
}

export async function uninstallRetrospectiveAgent(options = {}) {
  const provisional = buildRetrospectiveAgentSpec(options);
  const stored = await loadPolicy(provisional.policyPath, options);
  const spec = buildRetrospectiveAgentSpec({ ...options, policy: stored.value, policyPath: provisional.policyPath });
  const actions = [
    {
      kind: spec.scheduler === 'launchd'
        ? 'launchctl.remove'
        : spec.scheduler === 'systemd-user' ? 'systemd-user.remove' : 'task-scheduler.remove',
      label: spec.label || spec.taskName || spec.timerName || '',
    },
    ...[
      spec.wrapper, spec.plist, spec.taskXmlPath, spec.servicePath, spec.timerPath, spec.policyPath,
    ].filter(Boolean).map((filePath) => ({ kind: 'remove', path: filePath })),
  ];
  if (options.apply !== true) return { command: 'uninstall-agent', status: 'dry-run', applied: false, actions };
  if (spec.scheduler === 'unsupported') {
    return { command: 'uninstall-agent', status: 'unsupported', applied: false, scheduler: spec.scheduler, actions: [] };
  }
  const run = options.runCapture || runCapture;
  const before = await registration(spec, run);
  if (!before.ok && !definitelyAbsent(spec, before)) {
    return {
      command: 'uninstall-agent',
      status: 'blocked',
      applied: false,
      scheduler: spec.scheduler,
      reason: 'scheduler registration state could not be verified; retrospective files were preserved',
      actions: [],
    };
  }
  if (before.ok) {
    const removed = spec.scheduler === 'launchd'
      ? await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`])
      : spec.scheduler === 'systemd-user'
        ? await run('systemctl', ['--user', 'disable', '--now', spec.timerName])
        : await run('schtasks.exe', ['/Delete', '/TN', spec.taskName, '/F']);
    if (!removed.ok) {
      return {
        command: 'uninstall-agent',
        status: 'blocked',
        applied: false,
        scheduler: spec.scheduler,
        reason: 'scheduler deregistration failed; retrospective files were preserved',
        actions: [],
      };
    }
    const after = spec.scheduler === 'systemd-user'
      ? await run('systemctl', ['--user', 'is-active', spec.timerName])
      : await registration(spec, run);
    const removedRegistration = spec.scheduler === 'systemd-user'
      ? !after.ok && /inactive|failed|not found|not-found/i.test(`${after.stdout || ''}\n${after.stderr || ''}`)
      : !after.ok && definitelyAbsent(spec, after);
    if (!removedRegistration) {
      return {
        command: 'uninstall-agent',
        status: 'blocked',
        applied: false,
        scheduler: spec.scheduler,
        reason: 'scheduler deregistration could not be proven; retrospective files were preserved',
        actions: [],
      };
    }
  }
  for (const target of [
    spec.wrapper, spec.plist, spec.taskXmlPath, spec.servicePath, spec.timerPath, spec.policyPath,
  ].filter(Boolean)) {
    await fs.rm(target, { force: true });
  }
  if (spec.scheduler === 'systemd-user') {
    const reloaded = await run('systemctl', ['--user', 'daemon-reload']);
    if (!reloaded.ok) {
      return {
        command: 'uninstall-agent',
        status: 'blocked',
        applied: true,
        scheduler: spec.scheduler,
        reason: 'retrospective user units were removed but systemd reload failed',
        actions,
      };
    }
  }
  return { command: 'uninstall-agent', status: 'pass', applied: true, scheduler: spec.scheduler, actions };
}
