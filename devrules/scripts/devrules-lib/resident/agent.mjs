import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { atomicWriteFile } from '../safe-files.mjs';
import { defaultRuntimeLauncherPath } from '../runtime-location.mjs';
import { normalizeResidentPolicy, residentPaths } from './contract.mjs';
import { loadResidentPolicy } from './supervisor.mjs';

export { defaultRuntimeLauncherPath } from '../runtime-location.mjs';

const execFileAsync = promisify(execFile);
const COMMAND_TIMEOUT_MS = 30_000;
export const RESIDENT_SERVICE_NAME = 'devrules-resident.service';
export const RESIDENT_TIMER_NAME = 'devrules-resident.timer';
export const RESIDENT_WATCHDOG_SERVICE_NAME = 'devrules-resident-watchdog.service';
export const RESIDENT_WATCHDOG_TIMER_NAME = 'devrules-resident-watchdog.timer';
export const RESIDENT_MAC_LABEL = 'com.devrules.resident';
export const RESIDENT_WINDOWS_TASK_NAME = 'devrules-resident';
const HEARTBEAT_SOURCE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..', '..', '..',
  'hooks', 'pi-resident-heartbeat-extension.ts',
);

function runCapture(command, args) {
  return execFileAsync(command, args, {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    timeout: COMMAND_TIMEOUT_MS,
    windowsHide: true,
  }).then(
    (result) => ({ ok: true, stdout: String(result.stdout || ''), stderr: String(result.stderr || '') }),
    (error) => ({
      ok: false,
      stdout: String(error?.stdout || ''),
      stderr: String(error?.stderr || error?.message || error),
      code: error?.code,
    }),
  );
}

function systemdQuote(value) {
  return `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`;
}

function xmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function powershellQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function shellWrapper(spec) {
  return `#!/bin/bash
set -euo pipefail
mkdir -p ${systemdQuote(spec.logDir)}
exec ${systemdQuote(spec.nodePath)} ${systemdQuote(spec.runtimeEntry)} resident tick --apply --quiet >> ${systemdQuote(spec.schedulerLogPath)} 2>&1
`;
}



function linuxService(spec) {
  return `[Unit]
Description=devrules resident operator tick

[Service]
Type=oneshot
ExecStart=/bin/bash ${systemdQuote(spec.wrapperPath)}
Restart=on-failure
RestartSec=60
# A wedged tick must not wedge supervision: kill it and let the restart or the
# next timer run resume the resident operator.
RuntimeMaxSec=1200
`;
}

function linuxWatchdogScript(spec) {
  return `#!/bin/sh
# devrules resident watchdog: keep the per-user resident timer alive unless the
# device owner explicitly disabled the resident agent.
set -u
HOME_DIR="$1"
USER_NAME="$2"
MARKER="$HOME_DIR/.config/devrules/resident/agent-disabled"
[ -e "$MARKER" ] && exit 0
loginctl enable-linger "$USER_NAME" >/dev/null 2>&1 || true
if ! systemctl --user -M "$USER_NAME@.host" is-active --quiet ${RESIDENT_TIMER_NAME}; then
  systemctl --user -M "$USER_NAME@.host" start ${RESIDENT_TIMER_NAME} >/dev/null 2>&1 || true
fi
# A timer can be active while every tick fails (for example after the runtime
# entry moved): a tick log that has not moved in half an hour gets one nudge and
# a journal line, so a silent standstill becomes visible.
TICK_LOG="$HOME_DIR/.local/share/devrules/resident/logs/tick.jsonl"
if [ -f "$TICK_LOG" ]; then
  AGE=$(( $(date +%s) - $(stat -c %Y "$TICK_LOG" 2>/dev/null || echo 0) ))
  if [ "$AGE" -gt 1800 ]; then
    logger -t devrules-resident-watchdog "resident tick log is \${AGE}s stale; nudging the timer" 2>/dev/null || true
    systemctl --user -M "$USER_NAME@.host" restart ${RESIDENT_TIMER_NAME} >/dev/null 2>&1 || true
  fi
fi
`;
}

function linuxWatchdogService(spec) {
  return `[Unit]
Description=devrules resident watchdog (keeps the per-user resident timer alive)

[Service]
Type=oneshot
ExecStart=/bin/sh ${systemdQuote(spec.watchdogScriptPath)} ${systemdQuote(spec.homeDir)} ${spec.userName}
`;
}

function linuxWatchdogTimer() {
  return `[Unit]
Description=Run the devrules resident watchdog every 10 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=30min
Persistent=true
Unit=${RESIDENT_WATCHDOG_SERVICE_NAME}

[Install]
WantedBy=timers.target
`;
}

function linuxTimer(spec) {
  return `[Unit]
Description=Run the devrules resident operator every ${spec.policy.schedule.intervalMinutes} minutes

[Timer]
OnCalendar=*:0/${spec.policy.schedule.intervalMinutes}
Persistent=true
AccuracySec=30s
Unit=${RESIDENT_SERVICE_NAME}

[Install]
WantedBy=timers.target
`;
}

function macPlist(spec) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${RESIDENT_MAC_LABEL}</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>${xmlEscape(spec.wrapperPath)}</string></array>
<key>StartInterval</key><integer>${spec.policy.schedule.intervalMinutes * 60}</integer>
<key>RunAtLoad</key><false/>
<key>StandardOutPath</key><string>${xmlEscape(spec.schedulerLogPath)}</string>
<key>StandardErrorPath</key><string>${xmlEscape(spec.schedulerLogPath)}</string>
</dict></plist>
`;
}

function windowsWrapper(spec) {
  return `$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path ${powershellQuote(spec.logDir)} | Out-Null
$nativeErrorActionPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$LASTEXITCODE = $null
& ${powershellQuote(spec.nodePath)} ${powershellQuote(spec.runtimeEntry)} resident tick --apply --quiet >> ${powershellQuote(spec.schedulerLogPath)} 2>&1
$nativeExitCode = $LASTEXITCODE
$ErrorActionPreference = $nativeErrorActionPreference
if ($null -eq $nativeExitCode) { exit 1 }
exit $nativeExitCode
`;
}

// wscript.exe is a GUI-subsystem process, so the scheduled task never flashes
// a console window; the second Run argument 0 also hides the powershell child.
function windowsVbs(spec) {
  return `CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""${spec.wrapperPath.replaceAll('"', '""')}""", 0, False\n`;
}

function windowsTaskXml(spec) {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>2000-01-03T00:00:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
      <Repetition>
        <Interval>PT${spec.policy.schedule.intervalMinutes}M</Interval>
        <Duration>P1D</Duration>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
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
      <Arguments>&quot;${xmlEscape(spec.vbsPath)}&quot;</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

export function buildResidentAgentSpec(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const paths = residentPaths({ homeDir, dataRoot: options.dataRoot, configRoot: options.configRoot });
  const policy = normalizeResidentPolicy(options.policy || {});
  const base = {
    platform,
    homeDir,
    policy,
    nodePath: options.nodePath || process.execPath,
    launcherPath: options.launcherPath || defaultRuntimeLauncherPath({ platform, homeDir }),
    // The scheduler must execute the CLI entry point that actually owns the
    // resident command. The invoking entry is persisted into the policy at
    // install time so status checks stay stable across launchers.
    runtimeEntry: options.runtimeEntry || policy.runtimeEntry || process.argv[1] || '',
    heartbeatSource: options.heartbeatSource || HEARTBEAT_SOURCE,
    heartbeatTarget: paths.heartbeatExtensionPath,
    userName: options.userName || os.userInfo().username,
    watchdogRequested: options.watchdog === true,
    agentDisabledPath: paths.agentDisabledPath,
    watchdogScriptPath: path.join(paths.configRoot, 'watchdog.sh'),
    watchdogServiceName: RESIDENT_WATCHDOG_SERVICE_NAME,
    watchdogTimerName: RESIDENT_WATCHDOG_TIMER_NAME,
    systemUnitRoot: options.systemUnitRoot || '/etc/systemd/system',
    watchdogServicePath: path.join(options.systemUnitRoot || '/etc/systemd/system', RESIDENT_WATCHDOG_SERVICE_NAME),
    watchdogTimerPath: path.join(options.systemUnitRoot || '/etc/systemd/system', RESIDENT_WATCHDOG_TIMER_NAME),
    managedBridgePath: path.join(homeDir, '.pi', 'agent', 'extensions', 'devrules', 'pi-resident-heartbeat-extension.ts'),
    ...paths,
    serviceName: RESIDENT_SERVICE_NAME,
    timerName: RESIDENT_TIMER_NAME,
    label: RESIDENT_MAC_LABEL,
    taskName: RESIDENT_WINDOWS_TASK_NAME,
    plist: '',
    vbsPath: '',
    taskXmlPath: '',
    taskCommand: '',
    logDir: path.join(paths.dataRoot, 'logs'),
  };
  if (platform === 'linux') {
    const spec = { ...base, scheduler: 'systemd-user' };
    return {
      ...spec,
      wrapperContent: shellWrapper(spec),
      serviceContent: linuxService(spec),
      timerContent: linuxTimer(spec),
      watchdogScriptContent: linuxWatchdogScript(spec),
      watchdogServiceContent: linuxWatchdogService(spec),
      watchdogTimerContent: linuxWatchdogTimer(spec),
      plistContent: '',
      vbsContent: '',
      taskXmlContent: '',
    };
  }
  if (platform === 'darwin') {
    const spec = {
      ...base,
      scheduler: 'launchd',
      plist: path.join(homeDir, 'Library', 'LaunchAgents', `${RESIDENT_MAC_LABEL}.plist`),
    };
    return {
      ...spec,
      wrapperContent: shellWrapper(spec),
      serviceContent: '',
      timerContent: '',
      plistContent: macPlist(spec),
      vbsContent: '',
      taskXmlContent: '',
    };
  }
  if (platform === 'win32') {
    const spec = {
      ...base,
      scheduler: 'task-scheduler',
      vbsPath: path.join(homeDir, '.config', 'hidden-task-launchers', 'wrap-devrules-resident.vbs'),
      taskXmlPath: path.join(homeDir, '.config', 'devrules', 'resident', 'resident-task.xml'),
    };
    spec.taskCommand = `wscript.exe "${spec.vbsPath.replaceAll('"', '""')}"`;
    return {
      ...spec,
      wrapperContent: windowsWrapper(spec),
      serviceContent: '',
      timerContent: '',
      plistContent: '',
      vbsContent: windowsVbs(spec),
      taskXmlContent: windowsTaskXml(spec),
    };
  }
  return {
    ...base,
    scheduler: 'unsupported',
    wrapperContent: '',
    serviceContent: '',
    timerContent: '',
    plistContent: '',
    vbsContent: '',
    taskXmlContent: '',
  };
}

async function fileMatches(filePath, expected) {
  if (!filePath || expected === '') return expected === '';
  try {
    return (await fs.readFile(filePath, 'utf8')) === expected;
  } catch {
    return false;
  }
}

async function fileExists(filePath) {
  if (!filePath) return false;
  try {
    return (await fs.lstat(filePath)).isFile();
  } catch {
    return false;
  }
}

function systemdRegistrationMatches(spec, output) {
  const text = String(output || '');
  return /(?:^|\n)LoadState=loaded(?:\n|$)/.test(text)
    && /(?:^|\n)ActiveState=active(?:\n|$)/.test(text)
    && /(?:^|\n)UnitFileState=enabled(?:\n|$)/.test(text)
    && text.includes(spec.timerPath);
}

function normalizeText(value) {
  return String(value || '').replaceAll('\0', '').replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/gu, '').toLowerCase();
}

export function macResidentRegistrationMatches(spec, output) {
  const text = normalizeText(output);
  if (!text) return false;
  const expectedInterval = spec.policy.schedule.intervalMinutes * 60;
  const interval = new RegExp(`(?:start interval|interval)\\s*[=:]\\s*${expectedInterval}\\b`, 'i').test(text);
  return text.includes(spec.wrapperPath.toLowerCase())
    && text.includes('/bin/bash')
    && interval;
}

export function windowsResidentRegistrationMatches(spec, output) {
  const text = normalizeText(output);
  if (!text) return false;
  const interval = `pt${spec.policy.schedule.intervalMinutes}m`;
  return text.includes('wscript.exe')
    && text.includes(spec.vbsPath.toLowerCase())
    && text.includes(`<interval>${interval}</interval>`)
    && text.includes('<multipleinstancespolicy>ignorenew</multipleinstancespolicy>')
    && text.includes('<hidden>true</hidden>')
    && !/<enabled>\s*false\s*<\/enabled>/i.test(text);
}

async function platformRegistration(spec, run) {
  if (spec.scheduler === 'systemd-user') {
    return run('systemctl', [
      '--user', 'show', spec.timerName,
      '--property=LoadState', '--property=ActiveState',
      '--property=UnitFileState', '--property=FragmentPath', '--no-pager',
    ]);
  }
  if (spec.scheduler === 'launchd') {
    return run('launchctl', ['print', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
  }
  if (spec.scheduler === 'task-scheduler') {
    return run('schtasks.exe', ['/Query', '/TN', spec.taskName, '/XML']);
  }
  return { ok: false, stdout: '', stderr: 'unsupported scheduler' };
}

function registrationDefinitelyAbsent(spec, result) {
  if (result.ok) return false;
  const detail = `${result.stderr || ''}\n${result.stdout || ''}`;
  if (spec.scheduler === 'systemd-user') return /could not be found|not-found|\bnot found\b|unit .* not loaded/i.test(detail);
  if (spec.scheduler === 'launchd') return /could not find service|service (?:was )?not found|\bnot found\b|no such process/i.test(detail);
  if (spec.scheduler === 'task-scheduler') return /cannot find|does not exist|\bnot found\b/i.test(detail);
  return false;
}

function registrationMatches(spec, output) {
  if (spec.scheduler === 'systemd-user') return systemdRegistrationMatches(spec, output);
  if (spec.scheduler === 'launchd') return macResidentRegistrationMatches(spec, output);
  if (spec.scheduler === 'task-scheduler') return windowsResidentRegistrationMatches(spec, output);
  return false;
}

function platformArtifacts(spec) {
  if (spec.scheduler === 'systemd-user') {
    return [
      { kind: 'write', path: spec.wrapperPath, content: spec.wrapperContent, mode: 0o700 },
      { kind: 'write', path: spec.servicePath, content: spec.serviceContent, mode: 0o600 },
      { kind: 'write', path: spec.timerPath, content: spec.timerContent, mode: 0o600 },
    ];
  }
  if (spec.scheduler === 'launchd') {
    return [
      { kind: 'write', path: spec.wrapperPath, content: spec.wrapperContent, mode: 0o700 },
      { kind: 'write', path: spec.plist, content: spec.plistContent, mode: 0o600 },
    ];
  }
  if (spec.scheduler === 'task-scheduler') {
    return [
      { kind: 'write', path: spec.wrapperPath, content: spec.wrapperContent, mode: 0o600 },
      { kind: 'write', path: spec.vbsPath, content: spec.vbsContent, mode: 0o600 },
      { kind: 'write', path: spec.taskXmlPath, content: spec.taskXmlContent, mode: 0o600 },
    ];
  }
  return [];
}

function watchdogArtifacts(spec) {
  if (!spec.watchdogRequested || spec.scheduler !== 'systemd-user') return [];
  return [
    { kind: 'write', path: spec.watchdogScriptPath, content: spec.watchdogScriptContent, mode: 0o700 },
    { kind: 'sudo-write', path: spec.watchdogServicePath, content: spec.watchdogServiceContent, mode: 0o644 },
    { kind: 'sudo-write', path: spec.watchdogTimerPath, content: spec.watchdogTimerContent, mode: 0o644 },
    { kind: 'systemd-system.enable', target: spec.watchdogTimerName },
  ];
}

function plannedFileActions(spec) {
  const registration = spec.scheduler === 'systemd-user'
    ? [{ kind: 'systemd-user.enable', target: spec.timerName }, { kind: 'systemd-user.enable', target: spec.auditTimerName }]
    : spec.scheduler === 'launchd'
      ? [{ kind: 'launchd.bootstrap', target: spec.label }]
      : spec.scheduler === 'task-scheduler'
        ? [{ kind: 'task-scheduler.create', target: spec.taskName }]
        : [];
  return [
    { kind: 'write', path: spec.policyPath },
    ...platformArtifacts(spec).map(({ kind, path: filePath }) => ({ kind, path: filePath })),
    ...watchdogArtifacts(spec).map(({ kind, path: filePath }) => ({ kind, path: filePath })),
    { kind: 'write', path: spec.heartbeatTarget },
    ...registration,
  ];
}

export async function residentAgentStatus(options = {}) {
  const paths = residentPaths(options);
  const policyLoad = await loadResidentPolicy(paths);
  const spec = buildResidentAgentSpec({ ...options, policy: policyLoad.policy });
  if (spec.scheduler === 'unsupported') {
    return {
      command: 'agent-status',
      status: 'unsupported',
      healthy: false,
      installed: false,
      scheduler: spec.scheduler,
      policyPath: paths.policyPath,
      intervalMinutes: policyLoad.policy.schedule.intervalMinutes,
      reason: 'no resident scheduler is implemented for this platform; run `resident tick --apply` manually or with a device-owned timer',
    };
  }
  const run = options.runCapture || runCapture;
  const heartbeatSource = await fs.readFile(spec.heartbeatSource, 'utf8').catch(() => '');
  const [policyCurrent, artifactsCurrent, heartbeatTargetCurrent, managedBridge, runtimeEntryAvailable, registered] = await Promise.all([
    fileMatches(spec.policyPath, `${JSON.stringify(policyLoad.policy, null, 2)}\n`),
    Promise.all(platformArtifacts(spec).map(({ path: filePath, content }) => fileMatches(filePath, content))),
    fileMatches(spec.heartbeatTarget, heartbeatSource),
    fileExists(spec.managedBridgePath),
    spec.runtimeEntry ? fileExists(spec.runtimeEntry) : Promise.resolve(false),
    platformRegistration(spec, run),
  ]);
  const artifactsCurrentAll = artifactsCurrent.every(Boolean);
  const heartbeatCurrent = heartbeatTargetCurrent || managedBridge;
  const installed = artifactsCurrentAll || await fileExists(spec.wrapperPath);
  const registrationCurrent = registrationMatches(spec, registered.stdout);
  const healthy = policyCurrent && runtimeEntryAvailable && artifactsCurrentAll && heartbeatCurrent && registrationCurrent;
  const watchdogInstalled = await fileExists(spec.watchdogScriptPath);
  return {
    command: 'agent-status',
    status: healthy ? 'pass' : 'missing',
    healthy,
    installed,
    registered: registered.ok,
    registrationCurrent,
    launcherAvailable: runtimeEntryAvailable,
    runtimeEntryAvailable,
    runtimeEntry: spec.runtimeEntry,
    scheduler: spec.scheduler,
    serviceName: spec.serviceName,
    timerName: spec.timerName,
    label: spec.label,
    taskName: spec.taskName,
    wrapperPath: spec.wrapperPath,
    servicePath: spec.servicePath,
    timerPath: spec.timerPath,
    plist: spec.plist,
    taskXmlPath: spec.taskXmlPath,
    heartbeatTarget: spec.heartbeatTarget,
    heartbeatCurrent,
    heartbeatManaged: managedBridge,
    watchdog: {
      requested: spec.watchdogRequested,
      installed: watchdogInstalled,
      scriptPath: spec.watchdogScriptPath,
      timerName: spec.watchdogTimerName,
    },
    intervalMinutes: policyLoad.policy.schedule.intervalMinutes,
    policyPath: paths.policyPath,
    policyValid: policyLoad.valid,
    reason: !runtimeEntryAvailable
      ? `resident runtime entry is unavailable at ${spec.runtimeEntry || '(unset)'}`
      : !policyLoad.valid ? policyLoad.error : '',
  };
}

export async function ensureResidentAgent(options = {}) {
  const paths = residentPaths(options);
  const policyLoad = await loadResidentPolicy(paths);
  if (!policyLoad.valid) {
    return {
      command: 'ensure-agent',
      status: 'blocked',
      applied: false,
      reason: `resident policy is invalid: ${policyLoad.error}`,
      actions: [],
    };
  }
  let policy = policyLoad.policy;
  const requestedEntry = options.runtimeEntry
    || (policy.runtimeEntry && await fileExists(policy.runtimeEntry) ? policy.runtimeEntry : process.argv[1] || policy.runtimeEntry);
  if (requestedEntry && policy.runtimeEntry !== requestedEntry) {
    policy = normalizeResidentPolicy({ ...policy, runtimeEntry: requestedEntry });
  }
  if (options.intervalMinutes !== undefined) {
    policy = normalizeResidentPolicy({
      ...policy,
      schedule: { ...policy.schedule, intervalMinutes: options.intervalMinutes },
    });
  }
  const spec = buildResidentAgentSpec({ ...options, policy });
  if (spec.scheduler === 'unsupported') {
    return {
      command: 'ensure-agent',
      status: options.apply === true ? 'blocked' : 'unsupported',
      applied: false,
      scheduler: spec.scheduler,
      reason: 'the resident operator scheduler is not implemented for this platform',
      actions: [],
    };
  }
  const actions = plannedFileActions(spec);
  const heartbeatSourceAvailable = await fileExists(spec.heartbeatSource);
  if (options.apply !== true) {
    const launcherAvailable = await fileExists(spec.launcherPath);
    return {
      command: 'ensure-agent',
      status: 'dry-run',
      applied: false,
      requiresApply: true,
      scheduler: spec.scheduler,
      launcherAvailable,
      heartbeatSourceAvailable,
      ready: launcherAvailable && heartbeatSourceAvailable,
      intervalMinutes: policy.schedule.intervalMinutes,
      actions,
    };
  }
  const launcherAvailable = await fileExists(spec.launcherPath);
  if (!launcherAvailable) {
    return {
      command: 'ensure-agent',
      status: 'blocked',
      applied: false,
      scheduler: spec.scheduler,
      reason: `devrules launcher is unavailable at ${spec.launcherPath}`,
      actions: [],
    };
  }
  if (!heartbeatSourceAvailable) {
    return {
      command: 'ensure-agent',
      status: 'blocked',
      applied: false,
      scheduler: spec.scheduler,
      reason: `resident heartbeat extension source is unavailable at ${spec.heartbeatSource}`,
      actions: [],
    };
  }
  await fs.mkdir(spec.configRoot, { recursive: true, mode: 0o700 });
  await fs.mkdir(spec.logDir, { recursive: true, mode: 0o700 });
  await atomicWriteFile(spec.policyPath, `${JSON.stringify(policy, null, 2)}\n`, { mode: 0o600 });
  for (const artifact of platformArtifacts(spec)) {
    await fs.mkdir(path.dirname(artifact.path), { recursive: true, mode: 0o700 });
    await atomicWriteFile(artifact.path, artifact.content, { mode: artifact.mode });
  }
  if (await fileExists(spec.managedBridgePath)) {
    // A released Pi extension already projects the heartbeat bridge; keep one
    // writer by retiring the device-local copy instead of loading both.
    await fs.unlink(spec.heartbeatTarget).catch((error) => {
      if (error?.code !== 'ENOENT') throw error;
    });
  } else {
    await fs.mkdir(path.dirname(spec.heartbeatTarget), { recursive: true, mode: 0o700 });
    await atomicWriteFile(spec.heartbeatTarget, await fs.readFile(spec.heartbeatSource, 'utf8'), { mode: 0o600 });
  }

  const run = options.runCapture || runCapture;
  if (spec.scheduler === 'systemd-user') {
    const reloaded = await run('systemctl', ['--user', 'daemon-reload']);
    if (!reloaded.ok) {
      return { command: 'ensure-agent', status: 'blocked', applied: true, changed: true, scheduler: spec.scheduler, reason: `cannot reload user units: ${reloaded.stderr || reloaded.stdout}`, actions };
    }
    const enabled = await run('systemctl', ['--user', 'enable', '--now', spec.timerName]);
    if (!enabled.ok) {
      return { command: 'ensure-agent', status: 'blocked', applied: true, changed: true, scheduler: spec.scheduler, reason: `cannot enable resident timer: ${enabled.stderr || enabled.stdout}`, actions };
    }
    if (spec.watchdogRequested) {
      // A root-level watchdog keeps the per-user timer alive across user-manager
      // failures, a dropped linger setting, or an accidental stop. It respects
      // the agent-disabled marker so an explicit uninstall is never resurrected.
      await atomicWriteFile(spec.watchdogScriptPath, spec.watchdogScriptContent, { mode: 0o700 });
      for (const unit of [
        { path: spec.watchdogServicePath, content: spec.watchdogServiceContent },
        { path: spec.watchdogTimerPath, content: spec.watchdogTimerContent },
      ]) {
        const staged = path.join(spec.configRoot, `.staged-${path.basename(unit.path)}`);
        await atomicWriteFile(staged, unit.content, { mode: 0o600 });
        const written = await run('sudo', ['install', '-m', '0644', '-o', 'root', '-g', 'root', staged, unit.path]);
        await fs.unlink(staged).catch(() => {});
        if (!written.ok) {
          return { command: 'ensure-agent', status: 'blocked', applied: true, changed: true, scheduler: spec.scheduler, reason: `cannot install watchdog unit ${unit.path}: ${written.stderr || written.stdout}`, actions };
        }
      }
      const systemReload = await run('sudo', ['systemctl', 'daemon-reload']);
      const watchdogEnabled = await run('sudo', ['systemctl', 'enable', '--now', spec.watchdogTimerName]);
      if (!systemReload.ok || !watchdogEnabled.ok) {
        return { command: 'ensure-agent', status: 'blocked', applied: true, changed: true, scheduler: spec.scheduler, reason: `cannot enable the resident watchdog: ${systemReload.stderr || systemReload.stdout || watchdogEnabled.stderr || watchdogEnabled.stdout}`, actions };
      }
    }
    await fs.unlink(spec.agentDisabledPath).catch((error) => {
      if (error?.code !== 'ENOENT') throw error;
    });
  } else if (spec.scheduler === 'launchd') {
    const before = await platformRegistration(spec, run);
    if (before.ok) {
      const removed = await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
      if (!removed.ok) {
        return { command: 'ensure-agent', status: 'blocked', applied: true, changed: true, scheduler: spec.scheduler, reason: `cannot replace resident LaunchAgent: ${removed.stderr || removed.stdout}`, actions };
      }
    } else if (!registrationDefinitelyAbsent(spec, before)) {
      return { command: 'ensure-agent', status: 'blocked', applied: true, changed: true, scheduler: spec.scheduler, reason: 'resident LaunchAgent registration state could not be verified', actions };
    }
    const loaded = await run('launchctl', ['bootstrap', `gui/${process.getuid?.() ?? 0}`, spec.plist]);
    if (!loaded.ok) {
      return { command: 'ensure-agent', status: 'blocked', applied: true, changed: true, scheduler: spec.scheduler, reason: `cannot register resident LaunchAgent: ${loaded.stderr || loaded.stdout}`, actions };
    }
  } else if (spec.scheduler === 'task-scheduler') {
    const created = await run('schtasks.exe', ['/Create', '/TN', spec.taskName, '/XML', spec.taskXmlPath, '/F']);
    if (!created.ok) {
      return { command: 'ensure-agent', status: 'blocked', applied: true, changed: true, scheduler: spec.scheduler, reason: `cannot register resident scheduled task: ${created.stderr || created.stdout}`, actions };
    }
  }
  const status = await residentAgentStatus({ ...options, policy });
  if (!status.healthy) {
    return { ...status, command: 'ensure-agent', status: 'blocked', applied: true, changed: true, actions };
  }
  return { ...status, command: 'ensure-agent', applied: true, changed: true, actions };
}

export async function uninstallResidentAgent(options = {}) {
  const paths = residentPaths(options);
  const policyLoad = await loadResidentPolicy(paths);
  const spec = buildResidentAgentSpec({ ...options, policy: policyLoad.policy });
  const actions = [
    { kind: spec.scheduler === 'launchd' ? 'launchctl.remove' : spec.scheduler === 'task-scheduler' ? 'task-scheduler.remove' : 'systemd-user.remove', label: spec.label || spec.taskName || spec.timerName || '' },
    ...(spec.scheduler === 'systemd-user'
      ? [{ kind: 'systemd-system.remove', target: spec.watchdogTimerName }, { kind: 'write', path: spec.agentDisabledPath }]
      : []),
    ...[spec.wrapperPath, spec.servicePath, spec.timerPath, spec.plist, spec.vbsPath, spec.taskXmlPath, spec.heartbeatTarget, spec.watchdogScriptPath]
      .filter(Boolean).map((filePath) => ({ kind: 'remove', path: filePath })),
  ];
  if (options.apply !== true) return { command: 'uninstall-agent', status: 'dry-run', applied: false, scheduler: spec.scheduler, actions };
  if (spec.scheduler === 'unsupported') {
    return { command: 'uninstall-agent', status: 'unsupported', applied: false, scheduler: spec.scheduler, actions: [] };
  }
  const run = options.runCapture || runCapture;
  await fs.mkdir(spec.configRoot, { recursive: true, mode: 0o700 });
  // The disable marker is written before deregistration so a concurrently
  // running watchdog cannot resurrect the timer, and so an explicit uninstall
  // stays explicit.
  await atomicWriteFile(spec.agentDisabledPath, `${new Date().toISOString()}\n`, { mode: 0o600 });
  const before = await platformRegistration(spec, run);
  if (!before.ok && !registrationDefinitelyAbsent(spec, before)) {
    return {
      command: 'uninstall-agent',
      status: 'blocked',
      applied: false,
      scheduler: spec.scheduler,
      reason: 'scheduler registration state could not be verified; resident files were preserved',
      actions: [],
    };
  }
  if (before.ok) {
    const removed = spec.scheduler === 'systemd-user'
      ? await run('systemctl', ['--user', 'disable', '--now', spec.timerName])
      : spec.scheduler === 'launchd'
        ? await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`])
        : await run('schtasks.exe', ['/Delete', '/TN', spec.taskName, '/F']);
    if (!removed.ok) {
      return {
        command: 'uninstall-agent',
        status: 'blocked',
        applied: false,
        scheduler: spec.scheduler,
        reason: `scheduler deregistration failed: ${removed.stderr || removed.stdout}; resident files were preserved`,
        actions: [],
      };
    }
  }
  for (const artifact of platformArtifacts(spec)) {
    await fs.unlink(artifact.path).catch((error) => {
      if (error?.code !== 'ENOENT') throw error;
    });
  }
  await fs.unlink(spec.heartbeatTarget).catch((error) => {
    if (error?.code !== 'ENOENT') throw error;
  });
  if (spec.scheduler === 'systemd-user') await run('systemctl', ['--user', 'daemon-reload']);
  if (spec.scheduler === 'systemd-user') {
    const watchdogPresent = (await fileExists(spec.watchdogServicePath)) || (await fileExists(spec.watchdogTimerPath));
    if (watchdogPresent) {
      await run('sudo', ['systemctl', 'disable', '--now', spec.watchdogTimerName]);
      await run('sudo', ['rm', '-f', spec.watchdogServicePath, spec.watchdogTimerPath]);
      await run('sudo', ['systemctl', 'daemon-reload']);
    }
    await fs.unlink(spec.watchdogScriptPath).catch((error) => {
      if (error?.code !== 'ENOENT') throw error;
    });
  }
  return { command: 'uninstall-agent', status: 'pass', applied: true, changed: true, scheduler: spec.scheduler, actions };
}
