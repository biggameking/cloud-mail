import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { atomicWriteFile } from './safe-files.mjs';
import { buildTemplateAutoUpdateAgentSpec, loadPolicy, policy, schedule, xml } from './template-auto-update-agent-platforms.mjs';
import { deviceUpdateTask } from './device-update-task.mjs';

export { buildTemplateAutoUpdateAgentSpec } from './template-auto-update-agent-platforms.mjs';

const execFileAsync = promisify(execFile);
const SCHEDULER_COMMAND_TIMEOUT_MS = 30_000;

async function runCapture(command, args) {
  try {
    const result = await execFileAsync(command, args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
      timeout: SCHEDULER_COMMAND_TIMEOUT_MS, windowsHide: true });
    return { ok: true, stdout: String(result.stdout || ''), stderr: String(result.stderr || '') };
  } catch (error) {
    return { ok: false, stdout: String(error?.stdout || ''), stderr: String(error?.stderr || error?.message || error), code: error?.code };
  }
}

async function current(filePath, expected) { return filePath ? fs.readFile(filePath, 'utf8').then((value) => value === expected).catch(() => false) : false; }
async function currentXml(filePath, expected) {
  if (!filePath) return true;
  try {
    const content = await fs.readFile(filePath);
    let actual;
    if (content.length >= 2 && content[0] === 0xff && content[1] === 0xfe) {
      actual = content.subarray(2).toString('utf16le');
    } else {
      actual = content.toString('utf8').replace(/^\uFEFF/, '');
    }
    return actual === expected;
  } catch {
    return false;
  }
}
async function launcherAvailable(spec) {
  try {
    const [launcher, node] = await Promise.all([fs.lstat(spec.launcherPath), fs.stat(spec.nodePath)]);
    return launcher.isFile() && !launcher.isSymbolicLink() && node.isFile()
      && (spec.platform === 'win32' || process.platform === 'win32' || (node.mode & 0o111) !== 0);
  } catch {
    return false;
  }
}
async function registration(spec, run) {
  if (spec.scheduler === 'launchd') return run('launchctl', ['print', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
  if (spec.scheduler === 'task-scheduler') return run('schtasks.exe', ['/Query', '/TN', spec.taskName, '/XML']);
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
  return { ok: false };
}

function registrationDefinitelyAbsent(spec, result) {
  if (result.ok) return false;
  const detail = `${result.stderr || ''}\n${result.stdout || ''}`;
  if (spec.scheduler === 'launchd') return /could not find service|service (?:was )?not found|\bnot found\b|no such process/i.test(detail);
  if (spec.scheduler === 'task-scheduler') return /cannot find|does not exist|\bnot found\b/i.test(detail);
  if (spec.scheduler === 'systemd-user') return /could not be found|not-found|\bnot found\b|unit .* not loaded/i.test(detail);
  return false;
}

function registrationMatchesSpec(spec, registered) {
  if (!registered.ok) return false;
  const output = String(registered.stdout || '');
  if (!output) return false;
  const parts = schedule(spec.policy.schedule);
  if (spec.scheduler === 'launchd') {
    return output.includes(spec.wrapper)
      && new RegExp(`["']?Hour["']?\\s*(?:=>|=)\\s*${parts.hour}\\b`, 'i').test(output)
      && new RegExp(`["']?Minute["']?\\s*(?:=>|=)\\s*${parts.minute}\\b`, 'i').test(output);
  }
  if (spec.scheduler === 'task-scheduler') return templateAutoUpdateWindowsTaskCurrent(spec, output);
  if (spec.scheduler === 'systemd-user') {
    return /(?:^|\n)LoadState=loaded(?:\n|$)/.test(output)
      && /(?:^|\n)ActiveState=active(?:\n|$)/.test(output)
      && /(?:^|\n)UnitFileState=enabled(?:\n|$)/.test(output)
      && output.includes(spec.timerPath);
  }
  return false;
}

export function templateAutoUpdateWindowsTaskCurrent(spec, taskXml) {
  const output = String(taskXml || '').replaceAll('\0', '');
  const normalized = output.toLowerCase();
  const parts = schedule(spec.policy.schedule);
  const expected = [
    '<calendartrigger',
    '<schedulebyday>',
    '<daysinterval>1</daysinterval>',
    '<command>wscript.exe</command>',
    xml(spec.vbsPath).toLowerCase(),
    '<multipleinstancespolicy>ignorenew</multipleinstancespolicy>',
    '<hidden>true</hidden>',
  ];
  return !/<Enabled>\s*false\s*<\/Enabled>/i.test(output)
    && new RegExp(`T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}(?::|<)`, 'i').test(output)
    && expected.every((value) => normalized.includes(value));
}

export async function templateAutoUpdateAgentStatus(options = {}) {
  const provisional = buildTemplateAutoUpdateAgentSpec(options);
  const stored = await loadPolicy(provisional.policyPath, options);
  const spec = buildTemplateAutoUpdateAgentSpec({ ...options, policy: stored.value, policyPath: provisional.policyPath });
  if (spec.scheduler === 'unsupported') return { command: 'agent-status', status: 'unsupported', healthy: false, installed: false,
    scheduler: spec.scheduler, policyPath: spec.policyPath, allowMajor: stored.value.allowMajor,
    reconcileOwnership: stored.value.reconcileOwnership };
  const run = options.runCapture || runCapture;
  const [
    launcherReady, wrapperCurrent, plistCurrent, vbsCurrent, taskXmlCurrent,
    serviceCurrent, timerCurrent, registered,
  ] = await Promise.all([
    launcherAvailable(spec), current(spec.wrapper, spec.wrapperContent), spec.plist ? current(spec.plist, spec.plistContent) : true,
    spec.vbsPath ? current(spec.vbsPath, spec.vbsContent) : true,
    spec.taskXmlPath ? currentXml(spec.taskXmlPath, spec.taskXmlContent) : true,
    spec.servicePath ? current(spec.servicePath, spec.serviceContent) : true,
    spec.timerPath ? current(spec.timerPath, spec.timerContent) : true,
    registration(spec, run),
  ]);
  const installed = await fs.stat(spec.wrapper).then(() => true).catch(() => false);
  const configurationCurrent = stored.exists && stored.valid && wrapperCurrent && plistCurrent
    && vbsCurrent && taskXmlCurrent && serviceCurrent && timerCurrent;
  const registrationCurrent = registrationMatchesSpec(spec, registered);
  const healthy = launcherReady && installed && registered.ok && registrationCurrent && configurationCurrent;
  return { command: 'agent-status', status: healthy ? 'pass' : 'missing', healthy, installed, registered: registered.ok,
    trustModel: 'declared-repository-and-write-authorities; exact-annotated-tag-verification; publisher-signature-not-verified',
    registrationCurrent,
    launcherAvailable: launcherReady, launcherPath: spec.launcherPath, nodePath: spec.nodePath, configurationCurrent,
    scheduler: spec.scheduler, label: spec.label || '', taskName: spec.taskName || '', wrapper: spec.wrapper,
    serviceName: spec.serviceName || '', timerName: spec.timerName || '',
    plist: spec.plist, vbsPath: spec.vbsPath || '', taskXmlPath: spec.taskXmlPath || '',
    servicePath: spec.servicePath || '', timerPath: spec.timerPath || '',
    policyPath: spec.policyPath, allowMajor: stored.value.allowMajor, schedule: stored.value.schedule,
    deviceUpdateTask: deviceUpdateTask(stored.value.schedule),
    reconcileOwnership: stored.value.reconcileOwnership,
    reason: stored.valid ? '' : `invalid device policy: ${stored.error}` };
}

function actions(spec) { return [{ kind: 'write', path: spec.policyPath }, { kind: 'write', path: spec.wrapper },
  ...(spec.vbsPath ? [{ kind: 'write', path: spec.vbsPath }] : []),
  ...(spec.taskXmlPath ? [{ kind: 'write', path: spec.taskXmlPath }] : []),
  ...(spec.plist ? [{ kind: 'write', path: spec.plist }] : []),
  ...(spec.servicePath ? [{ kind: 'write', path: spec.servicePath }] : []),
  ...(spec.timerPath ? [{ kind: 'write', path: spec.timerPath }] : []),
  {
    kind: spec.scheduler === 'launchd'
      ? 'launchctl'
      : spec.scheduler === 'systemd-user' ? 'systemd-user' : 'task-scheduler',
    label: spec.label || spec.taskName || spec.timerName,
  }]; }

export async function ensureTemplateAutoUpdateAgent(options = {}) {
  const selectedPolicy = policy(options), spec = buildTemplateAutoUpdateAgentSpec({ ...options, policy: selectedPolicy });
  if (spec.scheduler === 'unsupported') return { command: 'ensure-agent',
    status: options.apply === true ? 'blocked' : 'unsupported', applied: false, scheduler: spec.scheduler,
    reason: 'template auto-update scheduler is unsupported on this platform' };
  const existing = await templateAutoUpdateAgentStatus(options);
  if (existing.healthy && existing.allowMajor === selectedPolicy.allowMajor
    && existing.reconcileOwnership === selectedPolicy.reconcileOwnership && existing.schedule === selectedPolicy.schedule) {
    return { ...existing, command: 'ensure-agent', applied: false, changed: false, requiresApply: false, actions: [] };
  }
  const planned = actions(spec);
  if (options.apply !== true) return { command: 'ensure-agent', status: 'dry-run', applied: false, requiresApply: true, scheduler: spec.scheduler, actions: planned, trustModel: existing.trustModel };
  if (!(await launcherAvailable(spec))) {
    return { command: 'ensure-agent', status: 'blocked', applied: false, changed: false, scheduler: spec.scheduler,
      launcherPath: spec.launcherPath, reason: 'stable devrules launcher is unavailable; run devrules location install-launcher --apply first', actions: [] };
  }
  await atomicWriteFile(spec.policyPath, `${JSON.stringify(selectedPolicy, null, 2)}\n`, { mode: 0o644 });
  await atomicWriteFile(spec.wrapper, spec.wrapperContent, {
    mode: ['launchd', 'systemd-user'].includes(spec.scheduler) ? 0o755 : 0o644,
  });
  await fs.mkdir(spec.logDir, { recursive: true });
  const run = options.runCapture || runCapture;
  if (spec.scheduler === 'launchd') {
    await atomicWriteFile(spec.plist, spec.plistContent, { mode: 0o644 });
    await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
    const loaded = await run('launchctl', ['bootstrap', `gui/${process.getuid?.() ?? 0}`, spec.plist]);
    if (!loaded.ok) throw new Error(`cannot register LaunchAgent: ${loaded.stderr || loaded.stdout}`);
  } else if (spec.scheduler === 'task-scheduler') {
    await fs.mkdir(path.dirname(spec.vbsPath), { recursive: true });
    await fs.writeFile(spec.vbsPath, spec.vbsContent, { encoding: 'utf8', mode: 0o600 });
    // schtasks.exe requires the XML declaration and payload to use UTF-16.
    await fs.writeFile(spec.taskXmlPath, `\uFEFF${spec.taskXmlContent}`, { encoding: 'utf16le', mode: 0o600 });
    const created = await run('schtasks.exe', ['/Create', '/TN', spec.taskName, '/XML', spec.taskXmlPath, '/F']);
    if (!created.ok) throw new Error(`cannot register scheduled task: ${created.stderr || created.stdout}`);
  } else {
    await atomicWriteFile(spec.servicePath, spec.serviceContent, { mode: 0o644 });
    await atomicWriteFile(spec.timerPath, spec.timerContent, { mode: 0o644 });
    const reloaded = await run('systemctl', ['--user', 'daemon-reload']);
    if (!reloaded.ok) throw new Error(`cannot reload template auto-update user units: ${reloaded.stderr || reloaded.stdout}`);
    const enabled = await run('systemctl', ['--user', 'enable', '--now', spec.timerName]);
    if (!enabled.ok) throw new Error(`cannot enable template auto-update user timer: ${enabled.stderr || enabled.stdout}`);
  }
  const status = await templateAutoUpdateAgentStatus({ ...options, policy: selectedPolicy });
  if (!status.healthy) {
    return { ...status, command: 'ensure-agent', status: 'blocked', applied: true, changed: true, actions: planned,
      reason: status.reason || 'scheduler registration did not match the installed template auto-update policy' };
  }
  return { ...status, command: 'ensure-agent', applied: true, changed: status.healthy, actions: planned };
}

export async function refreshInstalledTemplateAutoUpdateAgent(options = {}) {
  const existing = await templateAutoUpdateAgentStatus(options);
  if (existing.installed !== true) {
    return {
      command: 'refresh-agent',
      status: 'skipped',
      applied: false,
      changed: false,
      installed: false,
      scheduler: existing.scheduler,
      actions: [],
      reason: 'template auto-update agent is not installed; release activation will not opt this device in',
    };
  }
  if (existing.reason) {
    return {
      ...existing,
      command: 'refresh-agent',
      status: 'blocked',
      applied: false,
      changed: false,
      actions: [],
      reason: `installed template auto-update policy cannot be preserved: ${existing.reason}`,
    };
  }
  const selectedPolicy = policy({
    allowMajor: existing.allowMajor === true,
    reconcileOwnership: existing.reconcileOwnership === true,
    schedule: existing.schedule,
  });
  const spec = buildTemplateAutoUpdateAgentSpec({ ...options, policy: selectedPolicy });
  if (!(await launcherAvailable(spec))) {
    return { ...existing, command: 'refresh-agent', status: 'blocked', applied: false, changed: false,
      actions: [], reason: 'stable devrules launcher is unavailable; installed auto-update agent cannot be refreshed' };
  }
  if (existing.registered !== true || existing.registrationCurrent !== true) {
    return { ...existing, command: 'refresh-agent', status: 'blocked', applied: false, changed: false,
      actions: [], reason: 'installed auto-update scheduler registration is missing or stale; in-process release activation will not reload it' };
  }

  // The scheduler identity, schedule, and wrapper path are stable. Replace only
  // the files it will read on the next launch: reloading launchd/schtasks from a
  // currently running updater could terminate this activation before commit.
  await atomicWriteFile(spec.policyPath, `${JSON.stringify(selectedPolicy, null, 2)}\n`, { mode: 0o644 });
  await atomicWriteFile(spec.wrapper, spec.wrapperContent, {
    mode: ['launchd', 'systemd-user'].includes(spec.scheduler) ? 0o755 : 0o644,
  });
  if (spec.plist) await atomicWriteFile(spec.plist, spec.plistContent, { mode: 0o644 });
  if (spec.vbsPath) {
    await fs.mkdir(path.dirname(spec.vbsPath), { recursive: true });
    await fs.writeFile(spec.vbsPath, spec.vbsContent, { encoding: 'utf8', mode: 0o600 });
  }
  if (spec.taskXmlPath) {
    await fs.writeFile(spec.taskXmlPath, `\uFEFF${spec.taskXmlContent}`, { encoding: 'utf16le', mode: 0o600 });
  }
  if (spec.servicePath) await atomicWriteFile(spec.servicePath, spec.serviceContent, { mode: 0o644 });
  if (spec.timerPath) await atomicWriteFile(spec.timerPath, spec.timerContent, { mode: 0o644 });
  await fs.mkdir(spec.logDir, { recursive: true });
  if (spec.scheduler === 'systemd-user') {
    const run = options.runCapture || runCapture;
    const reloaded = await run('systemctl', ['--user', 'daemon-reload']);
    if (!reloaded.ok) {
      return { ...existing, command: 'refresh-agent', status: 'blocked', applied: true, changed: true,
        actions: actions(spec), reason: 'updated systemd user-unit files could not be reloaded' };
    }
  }
  const refreshed = await templateAutoUpdateAgentStatus(options);
  return { ...refreshed, command: 'refresh-agent', applied: true, changed: true, actions: actions(spec) };
}

export async function uninstallTemplateAutoUpdateAgent(options = {}) {
  const provisional = buildTemplateAutoUpdateAgentSpec(options), stored = await loadPolicy(provisional.policyPath, options);
  const spec = buildTemplateAutoUpdateAgentSpec({ ...options, policy: stored.value, policyPath: provisional.policyPath });
  const planned = [{
    kind: spec.scheduler === 'launchd'
      ? 'launchctl.remove'
      : spec.scheduler === 'systemd-user' ? 'systemd-user.remove' : 'task-scheduler.remove',
    label: spec.label || spec.taskName || spec.timerName || '',
  },
    { kind: 'remove', path: spec.policyPath }, ...(spec.wrapper ? [{ kind: 'remove', path: spec.wrapper }] : []),
    ...(spec.vbsPath ? [{ kind: 'remove', path: spec.vbsPath }] : []),
    ...(spec.taskXmlPath ? [{ kind: 'remove', path: spec.taskXmlPath }] : []),
    ...(spec.plist ? [{ kind: 'remove', path: spec.plist }] : []),
    ...(spec.servicePath ? [{ kind: 'remove', path: spec.servicePath }] : []),
    ...(spec.timerPath ? [{ kind: 'remove', path: spec.timerPath }] : [])];
  if (options.apply !== true) return { command: 'uninstall-agent', status: 'dry-run', applied: false, actions: planned };
  if (spec.scheduler === 'unsupported') {
    return { command: 'uninstall-agent', status: 'unsupported', applied: false, scheduler: spec.scheduler, actions: [] };
  }
  const run = options.runCapture || runCapture;
  const before = await registration(spec, run);
  if (!before.ok && !registrationDefinitelyAbsent(spec, before)) {
    return { command: 'uninstall-agent', status: 'blocked', applied: false, scheduler: spec.scheduler,
      reason: 'scheduler registration state could not be verified; policy and launcher files were preserved', actions: [] };
  }
  if (before.ok) {
    const removed = spec.scheduler === 'launchd'
      ? await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`])
      : spec.scheduler === 'systemd-user'
        ? await run('systemctl', ['--user', 'disable', '--now', spec.timerName])
        : await run('schtasks.exe', ['/Delete', '/TN', spec.taskName, '/F']);
    if (!removed.ok) {
      return { command: 'uninstall-agent', status: 'blocked', applied: false, scheduler: spec.scheduler,
        reason: 'scheduler deregistration failed; policy and launcher files were preserved', actions: [] };
    }
    const stillRegistered = spec.scheduler === 'systemd-user'
      ? await run('systemctl', ['--user', 'is-active', spec.timerName])
      : await registration(spec, run);
    const removedRegistration = spec.scheduler === 'systemd-user'
      ? !stillRegistered.ok
        && /inactive|failed|not found|not-found/i.test(`${stillRegistered.stdout || ''}\n${stillRegistered.stderr || ''}`)
      : !stillRegistered.ok && registrationDefinitelyAbsent(spec, stillRegistered);
    if (!removedRegistration) {
      return { command: 'uninstall-agent', status: 'blocked', applied: false, scheduler: spec.scheduler,
        reason: stillRegistered.ok
          ? 'scheduler still reports the template auto-update job after deregistration; files were preserved'
          : 'scheduler deregistration could not be verified; files were preserved', actions: [] };
    }
  }
  for (const target of [
    spec.wrapper, spec.plist, spec.policyPath, spec.vbsPath, spec.taskXmlPath,
    spec.servicePath, spec.timerPath,
  ].filter(Boolean)) await fs.rm(target, { force: true });
  if (spec.scheduler === 'systemd-user') {
    const reloaded = await run('systemctl', ['--user', 'daemon-reload']);
    if (!reloaded.ok) {
      return { command: 'uninstall-agent', status: 'blocked', applied: true, scheduler: spec.scheduler,
        reason: 'template auto-update user units were removed but systemd reload failed', actions: planned };
    }
  }
  return { command: 'uninstall-agent', status: 'pass', applied: true, scheduler: spec.scheduler, actions: planned };
}
