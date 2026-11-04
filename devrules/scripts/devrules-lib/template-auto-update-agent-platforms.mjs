import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { defaultRuntimeLauncherPath } from './runtime-location.mjs';

const MAC_LABEL = 'com.devrules.template-auto-update';
const WINDOWS_TASK = 'devrules-template-auto-update';
const LINUX_SERVICE = 'devrules-template-auto-update.service';
const LINUX_TIMER = 'devrules-template-auto-update.timer';
const DEFAULT_SCHEDULE = '11:35';

function sh(value) { return `'${String(value).replaceAll("'", `'"'"'`)}'`; }
function ps(value) { return `'${String(value).replaceAll("'", "''")}'`; }
function systemdQuote(value) { return `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`; }
export function xml(value) { return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;'); }
export function schedule(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''));
  const hour = Number(match?.[1]), minute = Number(match?.[2]);
  if (!match || hour > 23 || minute > 59) throw new Error(`invalid template auto-update schedule: ${value}`);
  return { hour, minute };
}
export function policy(options = {}) { return { schemaVersion: 1, enabled: true, allowMajor: options.allowMajor === true,
  reconcileOwnership: options.reconcileOwnership === true, schedule: options.schedule || DEFAULT_SCHEDULE }; }

export async function loadPolicy(policyPath, options) {
  try {
    const value = JSON.parse(await fs.readFile(policyPath, 'utf8'));
    if (value?.schemaVersion !== 1 || value.enabled !== true || typeof value.allowMajor !== 'boolean'
      || typeof value.reconcileOwnership !== 'boolean') throw new Error('invalid schema/enabled/allowMajor/reconcileOwnership');
    schedule(value.schedule);
    return { exists: true, valid: true, value };
  } catch (error) {
    return error?.code === 'ENOENT' ? { exists: false, valid: true, value: policy(options) }
      : { exists: true, valid: false, value: policy(options), error: error.message };
  }
}

function macWrapper(spec) {
  const args = ['template', 'auto-update', 'run', '--apply', '--device-opt-in'];
  if (spec.policy.allowMajor) args.push('--allow-major');
  if (spec.policy.reconcileOwnership) args.push('--reconcile-ownership');
  args.push('--json');
  return `#!/bin/bash\nset -euo pipefail\nmkdir -p ${sh(spec.logDir)}\n${sh(spec.nodePath)} ${sh(spec.launcherPath)} ${args.map(sh).join(' ')} >> ${sh(spec.logPath)} 2>&1\n`;
}
function macPlist(spec) {
  const parts = schedule(spec.policy.schedule);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${MAC_LABEL}</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>${xml(spec.wrapper)}</string></array>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>${parts.hour}</integer><key>Minute</key><integer>${parts.minute}</integer></dict>
<key>StandardOutPath</key><string>${xml(path.join(spec.logDir, 'template-auto-update.out.log'))}</string>
<key>StandardErrorPath</key><string>${xml(path.join(spec.logDir, 'template-auto-update.err.log'))}</string>
<key>RunAtLoad</key><false/>
</dict></plist>\n`;
}
function windowsWrapper(spec) {
  const args = ['template', 'auto-update', 'run', '--apply', '--device-opt-in'];
  if (spec.policy.allowMajor) args.push('--allow-major');
  if (spec.policy.reconcileOwnership) args.push('--reconcile-ownership');
  args.push('--json');
  return `$ErrorActionPreference = 'Stop'\nNew-Item -ItemType Directory -Force -Path ${ps(spec.logDir)} | Out-Null\n& ${ps(spec.nodePath)} ${ps(spec.launcherPath)} ${args.map(ps).join(' ')} >> ${ps(spec.logPath)} 2>&1\nexit $LASTEXITCODE\n`;
}

// wscript.exe is a GUI-subsystem process, so it never allocates a console
// window; the second Run argument 0 (SW_HIDE) also hides the powershell child.
// This prevents the Task Scheduler console-window flash that a direct
// powershell.exe action causes even with -WindowStyle Hidden.
function windowsVbsWrapper(spec) {
  return `CreateObject("WScript.Shell").Run """powershell.exe"" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""${spec.wrapper.replaceAll('"', '""')}""", 0, False\n`;
}

function renderWindowsTaskXml(spec) {
  const parts = schedule(spec.policy.schedule);
  const startBoundary = `2000-01-03T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}:00`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>${startBoundary}</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <StartWhenAvailable>true</StartWhenAvailable>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>false</AllowHardTerminate>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>wscript.exe</Command>
      <Arguments>&quot;${xml(spec.vbsPath)}&quot;</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

function linuxService(spec) {
  return `[Unit]
Description=devrules verified template auto-update

[Service]
Type=oneshot
ExecStart=/bin/bash ${systemdQuote(spec.wrapper)}
`;
}

function linuxTimer(spec) {
  const parts = schedule(spec.policy.schedule);
  return `[Unit]
Description=Run devrules template auto-update daily

[Timer]
OnCalendar=*-*-* ${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}:00
Persistent=true
Unit=${LINUX_SERVICE}

[Install]
WantedBy=timers.target
`;
}

export function buildTemplateAutoUpdateAgentSpec(options = {}) {
  const platform = options.platform || process.platform, homeDir = options.homeDir || os.homedir(), selectedPolicy = options.policy || policy(options);
  schedule(selectedPolicy.schedule);
  const configDir = path.join(homeDir, '.config', 'devrules'), logDir = options.logDir || path.join(configDir, 'logs');
  const base = { platform, homeDir, policy: selectedPolicy, policyPath: options.policyPath || path.join(configDir, 'template-auto-update-policy.json'),
    launcherPath: options.launcherPath || defaultRuntimeLauncherPath({ platform, homeDir, env: options.env }),
    nodePath: options.nodePath || process.execPath, logDir, logPath: path.join(logDir, 'template-auto-update.jsonl') };
  if (platform === 'darwin') {
    const spec = { ...base, scheduler: 'launchd', label: MAC_LABEL, wrapper: path.join(configDir, 'template-auto-update-agent.sh'),
      plist: path.join(homeDir, 'Library', 'LaunchAgents', `${MAC_LABEL}.plist`) };
    return {
      ...spec, wrapperContent: macWrapper(spec), plistContent: macPlist(spec), taskCommand: '',
      vbsPath: '', vbsContent: '', taskXmlPath: '', taskXmlContent: '',
      servicePath: '', serviceContent: '', timerPath: '', timerContent: '',
    };
  }
  if (platform === 'win32') {
    const spec = {
      ...base, scheduler: 'task-scheduler', taskName: WINDOWS_TASK,
      wrapper: path.join(configDir, 'template-auto-update-agent.ps1'),
      vbsPath: path.join(homeDir, '.config', 'hidden-task-launchers', 'wrap-devrules-template-auto-update.vbs'),
      taskXmlPath: path.join(configDir, 'template-auto-update-task.xml'),
      plist: '',
      servicePath: '',
      timerPath: '',
    };
    return {
      ...spec, wrapperContent: windowsWrapper(spec), plistContent: '',
      vbsContent: windowsVbsWrapper(spec), taskXmlContent: renderWindowsTaskXml(spec),
      serviceContent: '', timerContent: '',
      taskCommand: `wscript.exe "${spec.vbsPath.replaceAll('"', '""')}"`,
    };
  }
  if (platform === 'linux') {
    const systemdDirectory = path.join(homeDir, '.config', 'systemd', 'user');
    const spec = {
      ...base,
      scheduler: 'systemd-user',
      serviceName: LINUX_SERVICE,
      timerName: LINUX_TIMER,
      wrapper: path.join(configDir, 'template-auto-update-agent.sh'),
      plist: '',
      vbsPath: '',
      taskXmlPath: '',
      servicePath: path.join(systemdDirectory, LINUX_SERVICE),
      timerPath: path.join(systemdDirectory, LINUX_TIMER),
    };
    return {
      ...spec,
      wrapperContent: macWrapper(spec),
      plistContent: '',
      vbsContent: '',
      taskXmlContent: '',
      serviceContent: linuxService(spec),
      timerContent: linuxTimer(spec),
      taskCommand: '',
    };
  }
  return { ...base, scheduler: 'unsupported', wrapper: '', plist: '', wrapperContent: '', plistContent: '', vbsPath: '', vbsContent: '', taskXmlPath: '', taskXmlContent: '', servicePath: '', serviceContent: '', timerPath: '', timerContent: '', taskCommand: '' };
}
