import os from 'node:os';
import path from 'node:path';
import { defaultArtifactAuditRoots } from './device-maintenance-health.mjs';

const MAC_AGENT_LABEL = 'com.devrules.idle-resource-maintenance';
const WINDOWS_TASK_NAME = 'devrules-idle-resource-maintenance';
const WINDOWS_MUTEX_NAME = 'Global\\devrules-idle-resource-maintenance';
const DEFAULT_SCHEDULE_TIME = '10:15';

function bashQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`;
}

function powershellQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function xmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function commonArguments(policy) {
  return [
    '--idle-days', String(policy.idleDays),
    '--soft-booted-target', String(policy.softBootedSimulatorTarget),
    '--process-slot-reserve', String(policy.processSlotReserve),
    '--process-slot-warn-percent', String(policy.processSlotWarnPercent),
    '--memory-pressure-free-warn-percent', String(policy.memoryPressureFreeWarnPercent),
    '--pressure-sample-count', String(policy.memoryPressureSampleCount),
    '--pressure-sample-interval-ms', String(policy.memoryPressureSampleIntervalMs),
    '--lease-heartbeat-ttl-minutes', String(policy.simulatorLeaseHeartbeatTtlMinutes),
    '--simulator-lease-orphan-grace-minutes', String(policy.simulatorLeaseOrphanGraceMinutes),
    '--simulator-reuse-grace-minutes', String(policy.simulatorReuseGraceMinutes),
    '--simulator-app-idle-grace-minutes', String(policy.simulatorAppIdleGraceMinutes),
  ];
}

function renderMacWrapper(options) {
  const common = commonArguments(options.policy).map(bashQuote).join(' ');
  const auditRoots = options.auditRoots.flatMap((root) => ['--root', root]).map(bashQuote).join(' ');
  const successTempPath = `${options.successPath}.tmp`;
  return `#!/bin/bash
set -euo pipefail
export DEVELOPER_DIR="\${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
mkdir -p ${bashQuote(options.logDir)}
for maintenance_log in ${[options.logPath, path.join(options.logDir, 'idle-resource-maintenance.out.log'), path.join(options.logDir, 'idle-resource-maintenance.err.log')].map(bashQuote).join(' ')}; do
  if [ -f "$maintenance_log" ] && [ ! -L "$maintenance_log" ] && [ ! -d "$maintenance_log.previous" ] && [ "$(/usr/bin/stat -f %z "$maintenance_log")" -gt 5242880 ]; then
    /bin/mv -f "$maintenance_log" "$maintenance_log.previous"
  fi
done
${bashQuote(options.nodePath)} ${bashQuote(options.scriptPath)} lease-reconcile --apply ${common} >> ${bashQuote(options.logPath)} 2>&1
${bashQuote(options.nodePath)} ${bashQuote(options.scriptPath)} pressure --apply ${common} >> ${bashQuote(options.logPath)} 2>&1
${bashQuote(options.nodePath)} ${bashQuote(options.scriptPath)} artifact-cleanup --apply ${common} >> ${bashQuote(options.logPath)} 2>&1
${bashQuote(options.nodePath)} ${bashQuote(path.join(path.dirname(options.scriptPath), 'release-retention.mjs'))} --releases-only --apply >> ${bashQuote(options.logPath)} 2>&1
${bashQuote(options.nodePath)} ${bashQuote(options.scriptPath)} artifact-audit --audit-trigger disk-pressure ${auditRoots} >> ${bashQuote(options.logPath)} 2>&1
/bin/date -u '+%Y-%m-%dT%H:%M:%SZ' > ${bashQuote(successTempPath)}
/bin/mv -f ${bashQuote(successTempPath)} ${bashQuote(options.successPath)}
`;
}

function renderMacPlist(options) {
  const [hour, minute] = options.scheduleTime.split(':').map(Number);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${MAC_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${xmlEscape(options.wrapper)}</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>${hour}</integer>
    <key>Minute</key>
    <integer>${minute}</integer>
  </dict>
  <key>StandardOutPath</key>
  <string>${xmlEscape(path.join(options.logDir, 'idle-resource-maintenance.out.log'))}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(path.join(options.logDir, 'idle-resource-maintenance.err.log'))}</string>
  <key>RunAtLoad</key>
  <false/>
</dict>
</plist>
`;
}

function renderWindowsWrapper(options) {
  const common = commonArguments(options.policy).map(powershellQuote).join(', ');
  const auditArguments = [
    'artifact-audit',
    '--audit-trigger', 'disk-pressure',
    ...options.auditRoots.flatMap((root) => ['--root', root]),
  ].map(powershellQuote).join(', ');
  const successTempPath = `${options.successPath}.tmp`;
  return `$ErrorActionPreference = 'Stop'
$mutexName = ${powershellQuote(options.mutexName || WINDOWS_MUTEX_NAME)}
$mutex = $null
$lockAcquired = $false
$exitCode = 0
try {
  try {
    $mutex = [System.Threading.Mutex]::new($false, $mutexName)
    try {
      $lockAcquired = $mutex.WaitOne(0)
    } catch [System.Threading.AbandonedMutexException] {
      $lockAcquired = $true
    }
  } catch {
    # A missing device mutex is a fail-closed condition: do not run any
    # global maintenance action unless this invocation owns the lock.
    throw
  }
  if ($lockAcquired) {
$logDirectory = ${powershellQuote(options.logDir)}
$logPath = ${powershellQuote(options.logPath)}
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
if (Test-Path -LiteralPath $logPath -PathType Leaf) {
  $maintenanceLog = Get-Item -LiteralPath $logPath
  if ($maintenanceLog.Length -gt 5242880 -and -not ($maintenanceLog.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -and -not (Test-Path -LiteralPath ($logPath + '.previous') -PathType Container)) {
    Move-Item -LiteralPath $logPath -Destination ($logPath + '.previous') -Force
  }
}
$commonArguments = @(${common})
$artifactAuditArguments = @(${auditArguments})
& ${powershellQuote(options.nodePath)} ${powershellQuote(options.scriptPath)} lease-reconcile --apply @commonArguments >> $logPath 2>&1
if ($LASTEXITCODE -ne 0) { $exitCode = $LASTEXITCODE }
& ${powershellQuote(options.nodePath)} ${powershellQuote(options.scriptPath)} pressure --apply @commonArguments >> $logPath 2>&1
if ($LASTEXITCODE -ne 0) { $exitCode = $LASTEXITCODE }
& ${powershellQuote(options.nodePath)} ${powershellQuote(options.scriptPath)} artifact-cleanup --apply @commonArguments >> $logPath 2>&1
if ($LASTEXITCODE -ne 0 -and $exitCode -eq 0) { $exitCode = $LASTEXITCODE }
& ${powershellQuote(options.nodePath)} ${powershellQuote(path.join(path.dirname(options.scriptPath), 'release-retention.mjs'))} --releases-only --apply >> $logPath 2>&1
if ($LASTEXITCODE -ne 0 -and $exitCode -eq 0) { $exitCode = $LASTEXITCODE }
& ${powershellQuote(options.nodePath)} ${powershellQuote(options.scriptPath)} @artifactAuditArguments >> $logPath 2>&1
if ($LASTEXITCODE -ne 0 -and $exitCode -eq 0) { $exitCode = $LASTEXITCODE }
if ($exitCode -eq 0) {
  [System.IO.File]::WriteAllText(${powershellQuote(successTempPath)}, [DateTime]::UtcNow.ToString('o'))
  Move-Item -Force ${powershellQuote(successTempPath)} ${powershellQuote(options.successPath)}
}
  }
} finally {
  if ($lockAcquired -and $null -ne $mutex) {
    $mutex.ReleaseMutex()
  }
  if ($null -ne $mutex) {
    $mutex.Dispose()
  }
}
exit $exitCode
`;
}

function renderWindowsTaskXml(options) {
  const startBoundary = `2000-01-03T${options.scheduleTime}:00`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>${xmlEscape(startBoundary)}</StartBoundary>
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
      <Arguments>&quot;${xmlEscape(options.vbsPath)}&quot;</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

// wscript.exe is a GUI-subsystem process, so it never allocates a console
// window; the second Run argument 0 (SW_HIDE) also hides the powershell child.
// This prevents the Task Scheduler console-window flash that a direct
// powershell.exe action causes even with -WindowStyle Hidden.

function renderWindowsVbsWrapper(spec) {
  return `CreateObject("WScript.Shell").Run """powershell.exe"" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""${spec.wrapper.replaceAll('"', '""')}""", 0, False\n`;
}

export function buildDeviceAgentSpec(options) {
  const platform = options.platform || process.platform;
  const scheduleTime = options.scheduleTime || DEFAULT_SCHEDULE_TIME;
  if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(scheduleTime)) {
    throw new Error('scheduleTime must be a valid HH:mm time');
  }
  const homeDir = options.homeDir || os.homedir();
  const logDir = options.logDir || path.join(homeDir, '.config', 'devrules', 'logs');
  const base = {
    platform,
    homeDir,
    logDir,
    logPath: path.join(logDir, 'idle-resource-maintenance.jsonl'),
    successPath: path.join(homeDir, '.config', 'devrules', 'idle-resource-maintenance.last-success'),
    scriptPath: path.resolve(options.scriptPath),
    nodePath: options.nodePath || process.execPath,
    policy: options.policy,
    scheduleTime,
    auditRoots: options.auditRoots || defaultArtifactAuditRoots(platform, options.temporaryRoot),
  };
  if (platform === 'darwin') {
    const wrapper = path.join(homeDir, '.config', 'devrules', 'idle-resource-maintenance-agent.sh');
    const plist = path.join(homeDir, 'Library', 'LaunchAgents', `${MAC_AGENT_LABEL}.plist`);
    const spec = { ...base, scheduler: 'launchd', label: MAC_AGENT_LABEL, wrapper, plist };
    return {
      ...spec,
      wrapperContent: renderMacWrapper(spec),
      plistContent: renderMacPlist(spec),
      taskCommand: '',
    };
  }
  if (platform === 'win32') {
    const wrapper = path.join(homeDir, '.config', 'devrules', 'idle-resource-maintenance-agent.ps1');
    const vbsPath = path.join(homeDir, '.config', 'hidden-task-launchers', 'wrap-devrules-idle-resource-lowmem.vbs');
    const taskXmlPath = path.join(homeDir, '.config', 'devrules', 'idle-resource-maintenance-task.xml');
    const taskCommand = `wscript.exe "${vbsPath.replaceAll('"', '""')}"`;
    const spec = {
      ...base,
      scheduler: 'task-scheduler',
      taskName: WINDOWS_TASK_NAME,
      wrapper,
      vbsPath,
      taskCommand,
      taskXmlPath,
      mutexName: options.mutexName || WINDOWS_MUTEX_NAME,
    };
    return {
      ...spec,
      wrapperContent: renderWindowsWrapper(spec),
      vbsContent: renderWindowsVbsWrapper(spec),
      taskXmlContent: renderWindowsTaskXml(spec),
      plist: '',
      plistContent: '',
    };
  }
  return {
    ...base,
    scheduler: 'project-fallback',
    wrapper: '',
    wrapperContent: '',
    plist: '',
    plistContent: '',
    taskXmlPath: '',
    taskXmlContent: '',
    taskCommand: '',
  };
}

export function windowsTaskConfigurationCurrent(spec, xml) {
  const normalized = String(xml || '').replaceAll('\0', '').toLowerCase();
  const expected = [
    `t${spec.scheduleTime}:`,
    '<schedulebyday>',
    '<daysinterval>1</daysinterval>',
    '<command>wscript.exe</command>',
    xmlEscape(spec.vbsPath).toLowerCase(),
    '<multipleinstancespolicy>ignorenew</multipleinstancespolicy>',
    '<hidden>true</hidden>',
  ];
  return expected.every((value) => normalized.includes(value));
}
