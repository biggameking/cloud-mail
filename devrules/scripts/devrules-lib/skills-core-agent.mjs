import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { defaultRuntimeLauncherPath } from './runtime-location.mjs';
import { atomicWriteFile } from './safe-files.mjs';

const execFileAsync = promisify(execFile);
const MAC_LABEL = 'com.devrules.core-skills';
const WINDOWS_TASK = 'devrules-core-skills';
const DEFAULT_SCHEDULE = '04:30';
const DEFAULT_WEEKDAY = 7;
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

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`;
}

function powershellQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function xml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function parseSchedule(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''));
  const hour = Number(match?.[1]);
  const minute = Number(match?.[2]);
  if (!match || hour > 23 || minute > 59) throw new Error(`invalid core skills schedule: ${value}`);
  return { hour, minute };
}

function parseWeekday(value) {
  const weekday = Number(value);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    throw new Error(`invalid core skills weekday: ${value}`);
  }
  return weekday;
}

function selectedPolicy(options = {}) {
  return {
    schemaVersion: 1,
    enabled: true,
    schedule: options.schedule || DEFAULT_SCHEDULE,
    weekday: parseWeekday(options.weekday || DEFAULT_WEEKDAY),
  };
}

async function loadPolicy(policyPath, options = {}) {
  try {
    const value = JSON.parse(await fs.readFile(policyPath, 'utf8'));
    if (value?.schemaVersion !== 1 || value.enabled !== true) throw new Error('invalid schema or enabled state');
    parseSchedule(value.schedule);
    parseWeekday(value.weekday);
    return { exists: true, valid: true, value };
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, valid: true, value: selectedPolicy(options) };
    return { exists: true, valid: false, value: selectedPolicy(options), error: error.message };
  }
}

function coreSkillsAgentPaths(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const configRoot = options.configRoot || path.join(homeDir, '.config', 'devrules', 'core-skills');
  const logDir = options.logDir || path.join(homeDir, '.config', 'devrules', 'logs');
  return {
    homeDir,
    configRoot,
    logDir,
    logPath: path.join(logDir, 'core-skills.jsonl'),
    policyPath: options.policyPath || path.join(configRoot, 'policy.json'),
  };
}

function macWrapper(spec) {
  return `#!/bin/bash
set -euo pipefail
mkdir -p ${shellQuote(spec.logDir)}
${shellQuote(spec.nodePath)} ${shellQuote(spec.launcherPath)} skills core sync --apply --scheduled --json >> ${shellQuote(spec.logPath)} 2>&1
`;
}

function launchdWeekday(isoWeekday) {
  // launchd accepts 0 or 7 for Sunday; ISO weekdays already match 1..7.
  return isoWeekday;
}

function macPlist(spec) {
  const time = parseSchedule(spec.policy.schedule);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${MAC_LABEL}</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>${xml(spec.wrapper)}</string></array>
<key>StartCalendarInterval</key><dict>
<key>Weekday</key><integer>${launchdWeekday(spec.policy.weekday)}</integer>
<key>Hour</key><integer>${time.hour}</integer>
<key>Minute</key><integer>${time.minute}</integer>
</dict>
<key>ProcessType</key><string>Background</string>
<key>StandardOutPath</key><string>${xml(path.join(spec.logDir, 'core-skills.out.log'))}</string>
<key>StandardErrorPath</key><string>${xml(path.join(spec.logDir, 'core-skills.err.log'))}</string>
</dict></plist>
`;
}

function windowsWrapper(spec) {
  return `$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path ${powershellQuote(spec.logDir)} | Out-Null
& ${powershellQuote(spec.nodePath)} ${powershellQuote(spec.launcherPath)} skills core sync --apply --scheduled --json >> ${powershellQuote(spec.logPath)} 2>&1
exit $LASTEXITCODE
`;
}

function windowsTaskXml(spec) {
  const dayNames = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const time = parseSchedule(spec.policy.schedule);
  const startBoundary = `2000-01-03T${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}:00`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><CalendarTrigger><StartBoundary>${startBoundary}</StartBoundary><Enabled>true</Enabled>
<ScheduleByWeek><WeeksInterval>1</WeeksInterval><DaysOfWeek><${dayNames[spec.policy.weekday]}/></DaysOfWeek></ScheduleByWeek>
</CalendarTrigger></Triggers>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><StartWhenAvailable>true</StartWhenAvailable>
<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
<AllowHardTerminate>false</AllowHardTerminate><Enabled>true</Enabled><Hidden>true</Hidden></Settings>
<Actions Context="Author"><Exec><Command>powershell.exe</Command>
<Arguments>-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${xml(spec.wrapper)}"</Arguments>
</Exec></Actions></Task>
`;
}

export function buildCoreSkillsAgentSpec(options = {}) {
  const platform = options.platform || process.platform;
  const paths = coreSkillsAgentPaths(options);
  const policy = options.policy || selectedPolicy(options);
  parseSchedule(policy.schedule);
  parseWeekday(policy.weekday);
  const base = {
    platform,
    homeDir: paths.homeDir,
    policy,
    policyPath: paths.policyPath,
    launcherPath: options.launcherPath || defaultRuntimeLauncherPath({ platform, homeDir: paths.homeDir, env: options.env }),
    nodePath: options.nodePath || process.execPath,
    logDir: paths.logDir,
    logPath: paths.logPath,
  };
  if (platform === 'darwin') {
    const spec = {
      ...base,
      scheduler: 'launchd',
      label: MAC_LABEL,
      taskName: '',
      wrapper: path.join(paths.configRoot, 'core-skills-agent.sh'),
      plist: path.join(paths.homeDir, 'Library', 'LaunchAgents', `${MAC_LABEL}.plist`),
      taskXmlPath: '',
    };
    return { ...spec, wrapperContent: macWrapper(spec), plistContent: macPlist(spec), taskXmlContent: '' };
  }
  if (platform === 'win32') {
    const spec = {
      ...base,
      scheduler: 'task-scheduler',
      label: '',
      taskName: WINDOWS_TASK,
      wrapper: path.join(paths.configRoot, 'core-skills-agent.ps1'),
      plist: '',
      taskXmlPath: path.join(paths.configRoot, 'core-skills-task.xml'),
    };
    return { ...spec, wrapperContent: windowsWrapper(spec), plistContent: '', taskXmlContent: windowsTaskXml(spec) };
  }
  return {
    ...base,
    scheduler: 'unsupported',
    label: '',
    taskName: '',
    wrapper: '',
    plist: '',
    taskXmlPath: '',
    wrapperContent: '',
    plistContent: '',
    taskXmlContent: '',
  };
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
  if (!(await launcherAvailable(spec))) {
    return { available: false, compatible: false, reason: 'stable devrules launcher or Node runtime is unavailable' };
  }
  const result = await probe(spec.nodePath, [spec.launcherPath, '--help']);
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const compatible = result.ok && /\bdevrules skills core sync\b/.test(output);
  return {
    available: true,
    compatible,
    reason: compatible ? '' : 'stable devrules launcher does not expose core skills sync; release and activate this devrules version first',
  };
}

async function registration(spec, run) {
  if (spec.scheduler === 'launchd') return run('launchctl', ['print', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
  if (spec.scheduler === 'task-scheduler') return run('schtasks.exe', ['/Query', '/TN', spec.taskName, '/XML']);
  return { ok: false, stdout: '', stderr: 'unsupported scheduler' };
}

function definitelyAbsent(spec, result) {
  if (result.ok) return false;
  const detail = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (spec.scheduler === 'launchd') return /could not find service|service (?:was )?not found|\bnot found\b|no such process/i.test(detail);
  if (spec.scheduler === 'task-scheduler') return /cannot find|does not exist|\bnot found\b/i.test(detail);
  return false;
}

function registrationMatches(spec, result) {
  if (!result.ok) return false;
  const output = String(result.stdout || '');
  const time = parseSchedule(spec.policy.schedule);
  if (spec.scheduler === 'launchd') {
    return output.includes(spec.wrapper)
      && new RegExp(`["']?Weekday["']?\\s*(?:=>|=)\\s*${launchdWeekday(spec.policy.weekday)}\\b`, 'i').test(output)
      && new RegExp(`["']?Hour["']?\\s*(?:=>|=)\\s*${time.hour}\\b`, 'i').test(output)
      && new RegExp(`["']?Minute["']?\\s*(?:=>|=)\\s*${time.minute}\\b`, 'i').test(output);
  }
  const normalized = output.replaceAll('\0', '').toLowerCase();
  const dayNames = ['', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const weekdayTag = new RegExp(`<${dayNames[spec.policy.weekday]}\\s*/>`, 'i');
  return normalized.includes('<weeksinterval>1</weeksinterval>')
    && weekdayTag.test(normalized)
    && normalized.includes('<startwhenavailable>true</startwhenavailable>')
    && normalized.includes('<hidden>true</hidden>')
    && normalized.includes(xml(spec.wrapper).toLowerCase());
}

function plannedActions(spec) {
  return [
    { kind: 'write', path: spec.policyPath },
    { kind: 'write', path: spec.wrapper },
    ...(spec.plist ? [{ kind: 'write', path: spec.plist }] : []),
    ...(spec.taskXmlPath ? [{ kind: 'write', path: spec.taskXmlPath }] : []),
    { kind: spec.scheduler === 'launchd' ? 'launchctl' : 'task-scheduler', label: spec.label || spec.taskName },
  ];
}

export async function coreSkillsAgentStatus(options = {}) {
  const provisional = buildCoreSkillsAgentSpec(options);
  const stored = await loadPolicy(provisional.policyPath, options);
  const spec = buildCoreSkillsAgentSpec({ ...options, policy: stored.value, policyPath: provisional.policyPath });
  if (spec.scheduler === 'unsupported') {
    return { command: 'agent-status', status: 'unsupported', healthy: false, installed: false, scheduler: spec.scheduler, schedule: stored.value.schedule, weekday: stored.value.weekday };
  }
  const run = options.runCapture || runCapture;
  const [launcher, wrapperCurrent, plistCurrent, taskXmlCurrent, registered] = await Promise.all([
    launcherHealth(spec, options.launcherProbe || runCapture),
    fileCurrent(spec.wrapper, spec.wrapperContent),
    fileCurrent(spec.plist, spec.plistContent),
    fileCurrent(spec.taskXmlPath, spec.taskXmlContent),
    registration(spec, run),
  ]);
  const installed = await fs.stat(spec.wrapper).then(() => true).catch(() => false);
  const configurationCurrent = stored.exists && stored.valid && wrapperCurrent && plistCurrent && taskXmlCurrent;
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
    label: spec.label,
    taskName: spec.taskName,
    wrapper: spec.wrapper,
    plist: spec.plist,
    taskXmlPath: spec.taskXmlPath,
    policyPath: spec.policyPath,
    schedule: stored.value.schedule,
    weekday: stored.value.weekday,
    reason: !stored.valid ? `invalid device policy: ${stored.error}` : launcher.reason,
  };
}

export async function ensureCoreSkillsAgent(options = {}) {
  const policy = selectedPolicy(options);
  const spec = buildCoreSkillsAgentSpec({ ...options, policy });
  if (spec.scheduler === 'unsupported') {
    return { command: 'ensure-agent', status: options.apply ? 'blocked' : 'unsupported', applied: false, scheduler: spec.scheduler, reason: 'core skills scheduler is unsupported on this platform', actions: [] };
  }
  const existing = await coreSkillsAgentStatus(options);
  if (existing.healthy && existing.schedule === policy.schedule && existing.weekday === policy.weekday) {
    return { ...existing, command: 'ensure-agent', applied: false, changed: false, actions: [] };
  }
  const actions = plannedActions(spec);
  if (options.apply !== true) {
    return { command: 'ensure-agent', status: 'dry-run', applied: false, requiresApply: true, ready: existing.launcherCompatible === true, scheduler: spec.scheduler, reason: existing.reason, actions };
  }
  const launcher = await launcherHealth(spec, options.launcherProbe || runCapture);
  if (!launcher.compatible) {
    return { command: 'ensure-agent', status: 'blocked', applied: false, changed: false, scheduler: spec.scheduler, launcherAvailable: launcher.available, launcherCompatible: false, reason: launcher.reason, actions: [] };
  }
  await fs.mkdir(path.dirname(spec.policyPath), { recursive: true, mode: 0o700 });
  await fs.mkdir(spec.logDir, { recursive: true, mode: 0o700 });
  await atomicWriteFile(spec.policyPath, `${JSON.stringify(policy, null, 2)}\n`, { mode: 0o600 });
  await atomicWriteFile(spec.wrapper, spec.wrapperContent, { mode: spec.scheduler === 'launchd' ? 0o700 : 0o600 });
  if (spec.plist) await atomicWriteFile(spec.plist, spec.plistContent, { mode: 0o600 });
  if (spec.taskXmlPath) await atomicWriteFile(spec.taskXmlPath, spec.taskXmlContent, { mode: 0o600 });
  const run = options.runCapture || runCapture;
  if (spec.scheduler === 'launchd') {
    const before = await registration(spec, run);
    if (before.ok) {
      const removed = await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
      if (!removed.ok) throw new Error(`cannot replace core skills LaunchAgent: ${removed.stderr || removed.stdout}`);
    } else if (!definitelyAbsent(spec, before)) {
      throw new Error('core skills LaunchAgent registration state could not be verified');
    }
    const loaded = await run('launchctl', ['bootstrap', `gui/${process.getuid?.() ?? 0}`, spec.plist]);
    if (!loaded.ok) throw new Error(`cannot register core skills LaunchAgent: ${loaded.stderr || loaded.stdout}`);
  } else {
    const created = await run('schtasks.exe', ['/Create', '/TN', spec.taskName, '/XML', spec.taskXmlPath, '/F']);
    if (!created.ok) throw new Error(`cannot register core skills scheduled task: ${created.stderr || created.stdout}`);
  }
  const status = await coreSkillsAgentStatus({ ...options, policy });
  if (!status.healthy) return { ...status, command: 'ensure-agent', status: 'blocked', applied: true, changed: true, actions, reason: status.reason || 'scheduler registration did not match core skills policy' };
  return { ...status, command: 'ensure-agent', applied: true, changed: true, actions };
}

export async function uninstallCoreSkillsAgent(options = {}) {
  const provisional = buildCoreSkillsAgentSpec(options);
  const stored = await loadPolicy(provisional.policyPath, options);
  const spec = buildCoreSkillsAgentSpec({ ...options, policy: stored.value, policyPath: provisional.policyPath });
  const actions = [
    { kind: spec.scheduler === 'launchd' ? 'launchctl.remove' : 'task-scheduler.remove', label: spec.label || spec.taskName },
    ...[spec.wrapper, spec.plist, spec.taskXmlPath, spec.policyPath].filter(Boolean).map((target) => ({ kind: 'remove', path: target })),
  ];
  if (options.apply !== true) return { command: 'uninstall-agent', status: 'dry-run', applied: false, scheduler: spec.scheduler, actions };
  if (spec.scheduler === 'unsupported') return { command: 'uninstall-agent', status: 'unsupported', applied: false, scheduler: spec.scheduler, actions: [] };
  const run = options.runCapture || runCapture;
  const before = await registration(spec, run);
  if (!before.ok && !definitelyAbsent(spec, before)) {
    return { command: 'uninstall-agent', status: 'blocked', applied: false, scheduler: spec.scheduler, reason: 'scheduler registration state could not be verified; core skills files were preserved', actions: [] };
  }
  if (before.ok) {
    const removed = spec.scheduler === 'launchd'
      ? await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`])
      : await run('schtasks.exe', ['/Delete', '/TN', spec.taskName, '/F']);
    if (!removed.ok) return { command: 'uninstall-agent', status: 'blocked', applied: false, scheduler: spec.scheduler, reason: 'scheduler deregistration failed; core skills files were preserved', actions: [] };
    const after = await registration(spec, run);
    if (after.ok || !definitelyAbsent(spec, after)) {
      return { command: 'uninstall-agent', status: 'blocked', applied: false, scheduler: spec.scheduler, reason: 'scheduler deregistration could not be proven; core skills files were preserved', actions: [] };
    }
  }
  for (const target of [spec.wrapper, spec.plist, spec.taskXmlPath, spec.policyPath].filter(Boolean)) await fs.rm(target, { force: true });
  return { command: 'uninstall-agent', status: 'pass', applied: true, scheduler: spec.scheduler, actions };
}
