import os from 'node:os';
import path from 'node:path';
import { defaultRuntimeLauncherPath } from './runtime-location.mjs';
import { retrospectivePaths } from './retrospective-storage.mjs';

const MAC_LABEL = 'com.devrules.retrospective';
const WINDOWS_TASK = 'devrules-retrospective';
const LINUX_SERVICE = 'devrules-retrospective.service';
const LINUX_TIMER = 'devrules-retrospective.timer';
const DEFAULT_DAILY_SCHEDULE = '03:30';
const DEFAULT_WEEKLY_SCHEDULE = '09:00';
const DEFAULT_WEEKDAY = 1;

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`;
}

function powershellQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function systemdQuote(value) {
  return `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`;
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
  if (!match || hour > 23 || minute > 59) throw new Error(`invalid retrospective schedule: ${value}`);
  return { hour, minute };
}

function parseWeekday(value) {
  const weekday = Number(value);
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    throw new Error(`invalid retrospective weekday: ${value}`);
  }
  return weekday;
}

function policy(options = {}) {
  return {
    schemaVersion: 3,
    enabled: true,
    executionScope: 'deterministic-scan-and-analysis-only',
    semanticReviewOwner: 'model-capable-agent',
    dailySchedule: options.dailySchedule || DEFAULT_DAILY_SCHEDULE,
    weeklySchedule: options.weeklySchedule || options.schedule || DEFAULT_WEEKLY_SCHEDULE,
    weekday: parseWeekday(options.weekday || DEFAULT_WEEKDAY),
  };
}

function macWrapper(spec) {
  return `#!/bin/bash
set -euo pipefail
mkdir -p ${shellQuote(spec.logDir)}
${shellQuote(spec.nodePath)} ${shellQuote(spec.launcherPath)} retrospective scheduled-tick --daily-schedule ${shellQuote(spec.policy.dailySchedule)} --weekly-schedule ${shellQuote(spec.policy.weeklySchedule)} --weekday ${spec.policy.weekday} --apply --scheduled --json >> ${shellQuote(spec.logPath)} 2>&1
`;
}

function macPlist(spec) {
  const daily = parseSchedule(spec.policy.dailySchedule);
  const weekly = parseSchedule(spec.policy.weeklySchedule);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${MAC_LABEL}</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>${xml(spec.wrapper)}</string></array>
<key>StartCalendarInterval</key><array>
<dict><key>Hour</key><integer>${daily.hour}</integer><key>Minute</key><integer>${daily.minute}</integer></dict>
<dict><key>Weekday</key><integer>${spec.policy.weekday}</integer><key>Hour</key><integer>${weekly.hour}</integer><key>Minute</key><integer>${weekly.minute}</integer></dict>
</array>
<key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>${xml(path.join(spec.logDir, 'retrospective.out.log'))}</string>
<key>StandardErrorPath</key><string>${xml(path.join(spec.logDir, 'retrospective.err.log'))}</string>
</dict></plist>
`;
}

function windowsWrapper(spec) {
  return `$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path ${powershellQuote(spec.logDir)} | Out-Null
$nativeErrorActionPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$LASTEXITCODE = $null
& ${powershellQuote(spec.nodePath)} ${powershellQuote(spec.launcherPath)} retrospective scheduled-tick --daily-schedule ${powershellQuote(spec.policy.dailySchedule)} --weekly-schedule ${powershellQuote(spec.policy.weeklySchedule)} --weekday ${spec.policy.weekday} --apply --scheduled --json >> ${powershellQuote(spec.logPath)} 2>&1
$nativeExitCode = $LASTEXITCODE
$ErrorActionPreference = $nativeErrorActionPreference
if ($null -eq $nativeExitCode) { exit 1 }
exit $nativeExitCode
`;
}

function windowsTaskXml(spec) {
  const dayNames = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const daily = parseSchedule(spec.policy.dailySchedule);
  const weekly = parseSchedule(spec.policy.weeklySchedule);
  const dailyBoundary = `2000-01-03T${String(daily.hour).padStart(2, '0')}:${String(daily.minute).padStart(2, '0')}:00`;
  const weeklyBoundary = `2000-01-03T${String(weekly.hour).padStart(2, '0')}:${String(weekly.minute).padStart(2, '0')}:00`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><CalendarTrigger><StartBoundary>${dailyBoundary}</StartBoundary><Enabled>true</Enabled>
<ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>
<CalendarTrigger><StartBoundary>${weeklyBoundary}</StartBoundary><Enabled>true</Enabled>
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

function linuxService(spec) {
  return `[Unit]
Description=devrules private conversation retrospective

[Service]
Type=oneshot
ExecStart=/bin/bash ${systemdQuote(spec.wrapper)}
`;
}

function linuxTimer(spec) {
  const dayNames = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const daily = parseSchedule(spec.policy.dailySchedule);
  const weekly = parseSchedule(spec.policy.weeklySchedule);
  return `[Unit]
Description=Run devrules daily metadata scan and weekly retrospective

[Timer]
OnCalendar=*-*-* ${String(daily.hour).padStart(2, '0')}:${String(daily.minute).padStart(2, '0')}:00
OnCalendar=${dayNames[spec.policy.weekday]} *-*-* ${String(weekly.hour).padStart(2, '0')}:${String(weekly.minute).padStart(2, '0')}:00
Persistent=true
Unit=${LINUX_SERVICE}

[Install]
WantedBy=timers.target
`;
}

export function buildRetrospectiveAgentSpec(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const selectedPolicy = options.policy || policy(options);
  parseSchedule(selectedPolicy.dailySchedule);
  parseSchedule(selectedPolicy.weeklySchedule);
  parseWeekday(selectedPolicy.weekday);
  const paths = retrospectivePaths({
    homeDir,
    dataRoot: options.dataRoot,
    configRoot: options.configRoot,
  });
  const base = {
    platform,
    homeDir,
    policy: selectedPolicy,
    policyPath: options.policyPath || paths.policyPath,
    launcherPath: options.launcherPath || defaultRuntimeLauncherPath({ platform, homeDir, env: options.env }),
    nodePath: options.nodePath || process.execPath,
    logDir: paths.schedulerLogDir,
    logPath: path.join(paths.schedulerLogDir, 'retrospective.jsonl'),
  };
  if (platform === 'darwin') {
    const spec = {
      ...base,
      scheduler: 'launchd',
      label: MAC_LABEL,
      wrapper: path.join(paths.configRoot, 'retrospective-agent.sh'),
      plist: path.join(homeDir, 'Library', 'LaunchAgents', `${MAC_LABEL}.plist`),
      taskXmlPath: '',
      servicePath: '',
      timerPath: '',
    };
    return {
      ...spec,
      wrapperContent: macWrapper(spec),
      plistContent: macPlist(spec),
      taskXmlContent: '',
      serviceContent: '',
      timerContent: '',
    };
  }
  if (platform === 'win32') {
    const spec = {
      ...base,
      scheduler: 'task-scheduler',
      taskName: WINDOWS_TASK,
      wrapper: path.join(paths.configRoot, 'retrospective-agent.ps1'),
      plist: '',
      taskXmlPath: path.join(paths.configRoot, 'retrospective-task.xml'),
      servicePath: '',
      timerPath: '',
    };
    return {
      ...spec,
      wrapperContent: windowsWrapper(spec),
      plistContent: '',
      taskXmlContent: windowsTaskXml(spec),
      serviceContent: '',
      timerContent: '',
    };
  }
  if (platform === 'linux') {
    const systemdDirectory = path.join(homeDir, '.config', 'systemd', 'user');
    const spec = {
      ...base,
      scheduler: 'systemd-user',
      serviceName: LINUX_SERVICE,
      timerName: LINUX_TIMER,
      wrapper: path.join(paths.configRoot, 'retrospective-agent.sh'),
      plist: '',
      taskXmlPath: '',
      servicePath: path.join(systemdDirectory, LINUX_SERVICE),
      timerPath: path.join(systemdDirectory, LINUX_TIMER),
    };
    return {
      ...spec,
      wrapperContent: macWrapper(spec),
      plistContent: '',
      taskXmlContent: '',
      serviceContent: linuxService(spec),
      timerContent: linuxTimer(spec),
    };
  }
  return {
    ...base,
    scheduler: 'unsupported',
    wrapper: '',
    plist: '',
    taskXmlPath: '',
    servicePath: '',
    timerPath: '',
    wrapperContent: '',
    plistContent: '',
    taskXmlContent: '',
    serviceContent: '',
    timerContent: '',
  };
}

export { policy, parseSchedule, parseWeekday };
