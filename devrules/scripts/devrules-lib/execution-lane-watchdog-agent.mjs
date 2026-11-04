import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { atomicWriteFile } from './safe-files.mjs';
import {
  defaultExecutionLaneTrustFile,
  ensureExecutionLaneTrust,
  readExecutionLaneTrust,
} from './execution-lane-trust.mjs';
import {
  defaultExecutionLaneFile,
  readExecutionLaneRegistry,
} from './execution-lane-storage.mjs';
import { aggregateSchedulerHealth, readSchedulerLastRun } from './scheduler-health.mjs';

const execFileAsync = promisify(execFile);
const MAC_LABEL = 'com.devrules.execution-lane-watchdog';
const WINDOWS_TASK = 'devrules-execution-lane-watchdog';
const DEFAULT_INTERVAL_MINUTES = 1;

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`;
}

function psQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function xml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

// wscript.exe is a GUI-subsystem process, so it never allocates a console
// window. The VBS wrapper then launches powershell.exe with SW_HIDE (Run's
// second argument 0), which prevents the Task Scheduler flash that occurs when
// a console-subsystem program like powershell.exe is started directly.
function vbsWrapperContent(wrapper) {
  return `CreateObject("WScript.Shell").Run """powershell.exe"" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""${wrapper.replaceAll('"', '""')}""", 0, False\n`;
}

function renderWatchdogWindowsTaskXml(options) {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <TimeTrigger>
      <StartBoundary>2000-01-01T00:00:00</StartBoundary>
      <Enabled>true</Enabled>
      <Repetition>
        <Interval>PT${options.intervalMinutes}M</Interval>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
    </TimeTrigger>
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
      <Arguments>&quot;${xml(options.vbsPath)}&quot;</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

async function runCapture(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, { windowsHide: true, maxBuffer: 1024 * 1024 });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return { ok: false, stdout: String(error.stdout || ''), stderr: String(error.stderr || error.message || error) };
  }
}

export function buildExecutionLaneWatchdogSpec(options = {}) {
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || os.homedir();
  const intervalMinutes = Number(options.intervalMinutes || DEFAULT_INTERVAL_MINUTES);
  if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 1439) {
    throw new Error('execution lane watchdog interval must be between 1 and 1439 minutes');
  }
  const configDir = path.join(homeDir, '.config', 'devrules');
  const logDir = path.join(configDir, 'logs');
  const base = {
    platform, homeDir, configDir, logDir, intervalMinutes,
    nodePath: path.resolve(options.nodePath || process.execPath),
    scriptPath: path.resolve(options.scriptPath),
    logPath: path.join(logDir, 'execution-lane-watchdog.jsonl'),
    trustFile: path.resolve(options.trustFile || defaultExecutionLaneTrustFile(homeDir)),
    trustedCommandPath: options.trustedCommandPath ? path.resolve(options.trustedCommandPath) : '',
    laneFile: path.resolve(options.laneFile || defaultExecutionLaneFile(homeDir)),
  };
  if (platform === 'darwin') {
    const wrapper = path.join(configDir, 'execution-lane-watchdog-agent.sh');
    const plist = path.join(homeDir, 'Library', 'LaunchAgents', `${MAC_LABEL}.plist`);
    const wrapperContent = `#!/bin/bash\nset -euo pipefail\nmkdir -p ${shellQuote(logDir)}\n${shellQuote(base.nodePath)} ${shellQuote(base.scriptPath)} lane-watchdog --lane ios-heavy --apply --log-file ${shellQuote(base.logPath)}\n`;
    const plistContent = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>${MAC_LABEL}</string>\n<key>ProgramArguments</key><array><string>/bin/bash</string><string>${xml(wrapper)}</string></array>\n<key>StartInterval</key><integer>${intervalMinutes * 60}</integer>\n<key>RunAtLoad</key><false/>\n<key>StandardOutPath</key><string>${xml(path.join(logDir, 'execution-lane-watchdog.out.log'))}</string>\n<key>StandardErrorPath</key><string>${xml(path.join(logDir, 'execution-lane-watchdog.err.log'))}</string>\n</dict></plist>\n`;
    return { ...base, scheduler: 'launchd', label: MAC_LABEL, wrapper, wrapperContent, plist, plistContent, taskName: '', taskCommand: '' };
  }
  if (platform === 'win32') {
    const wrapper = path.join(configDir, 'execution-lane-watchdog-agent.ps1');
    const wrapperContent = `$ErrorActionPreference = 'Stop'\nNew-Item -ItemType Directory -Force -Path ${psQuote(logDir)} | Out-Null\n& ${psQuote(base.nodePath)} ${psQuote(base.scriptPath)} 'lane-watchdog' '--lane' 'ios-heavy' '--apply' '--log-file' ${psQuote(base.logPath)}\nexit $LASTEXITCODE\n`;
    const vbsPath = path.join(homeDir, '.config', 'hidden-task-launchers', 'wrap-devrules-execution-lane-watchdog.vbs');
    const vbsContent = vbsWrapperContent(wrapper);
    const taskXmlPath = path.join(configDir, 'execution-lane-watchdog-task.xml');
    const taskCommand = `wscript.exe "${vbsPath.replaceAll('"', '""')}"`;
    return {
      ...base, scheduler: 'task-scheduler', label: '', wrapper, wrapperContent, vbsPath, vbsContent,
      taskXmlPath, taskXmlContent: renderWatchdogWindowsTaskXml({ ...base, vbsPath }),
      plist: '', plistContent: '', taskName: WINDOWS_TASK, taskCommand,
    };
  }
  return { ...base, scheduler: 'unsupported', label: '', wrapper: '', wrapperContent: '', vbsPath: '', vbsContent: '', taskXmlPath: '', taskXmlContent: '', plist: '', plistContent: '', taskName: '', taskCommand: '' };
}

async function matches(filePath, content) {
  if (!filePath) return true;
  return fs.readFile(filePath, 'utf8').then((value) => value === content).catch(() => false);
}

async function snapshotFile(filePath) {
  if (!filePath) return { exists: false, content: null, mode: 0 };
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`managed watchdog path is not a regular file: ${filePath}`);
    return { exists: true, content: await fs.readFile(filePath), mode: stat.mode & 0o777 };
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, content: null, mode: 0 };
    throw error;
  }
}

async function restoreFile(filePath, snapshot) {
  if (!filePath) return;
  if (!snapshot.exists) {
    await fs.rm(filePath, { force: true });
    return;
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, snapshot.content, { mode: snapshot.mode });
  await fs.chmod(filePath, snapshot.mode);
}

async function registration(spec, run) {
  if (spec.scheduler === 'launchd') {
    const uid = typeof process.getuid === 'function' ? process.getuid() : 0;
    return run('launchctl', ['print', `gui/${uid}/${spec.label}`]);
  }
  if (spec.scheduler === 'task-scheduler') return run('schtasks.exe', ['/Query', '/TN', spec.taskName, '/XML']);
  return { ok: false, stdout: '', stderr: 'unsupported platform' };
}

// Matches the exported XML of a registered devrules-execution-lane-watchdog
// task (schtasks /Query /TN <task> /XML). During registration the XML is
// written as UTF-16LE+BOM, so null bytes are stripped before comparison, mirror
// the behavior of device-maintenance-agent.mjs.
export function executionLaneWatchdogWindowsTaskCurrent(spec, taskXml) {
  const output = String(taskXml || '').replaceAll('\0', '');
  const normalized = output.toLowerCase();
  const expected = [
    '<timetrigger',
    '<repetition>',
    `<interval>pt${spec.intervalMinutes}m</interval>`,
    '<command>wscript.exe</command>',
    xml(spec.vbsPath).toLowerCase(),
    '<multipleinstancespolicy>ignorenew</multipleinstancespolicy>',
    '<hidden>true</hidden>',
  ];
  return !/<Enabled>\s*false\s*<\/Enabled>/i.test(output)
    && expected.every((value) => normalized.includes(value));
}

async function taskXmlMatches(filePath, expected) {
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
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

export async function executionLaneWatchdogStatus(options = {}) {
  const spec = buildExecutionLaneWatchdogSpec(options);
  if (spec.scheduler === 'unsupported') return { status: 'unsupported', healthy: false, installed: false, scheduler: spec.scheduler, reason: 'no supported device scheduler' };
  const run = options.runCapture || runCapture;
  const [wrapperCurrent, plistCurrent, vbsCurrent, taskXmlCurrent, registered, trust, lanes, lastRun] = await Promise.all([
    matches(spec.wrapper, spec.wrapperContent), matches(spec.plist, spec.plistContent),
    matches(spec.vbsPath, spec.vbsContent), taskXmlMatches(spec.taskXmlPath, spec.taskXmlContent),
    registration(spec, run),
    readExecutionLaneTrust({ filePath: spec.trustFile }),
    readExecutionLaneRegistry({ filePath: spec.laneFile }),
    options.lastRun === undefined
      ? readSchedulerLastRun(spec.logPath, {
        // A waiting heartbeat means the queue is intentionally parked while
        // a process-bound lease is being released; it is still a healthy
        // watchdog run, not an operational failure.
        successfulStatuses: ['pass', 'reconciled', 'idle', 'reclaimed', 'waiting'],
      })
      : options.lastRun,
  ]);
  const dispatchTrustRequired = lanes.available && lanes.registry.entries.some((entry) => (
    ['queued', 'ready'].includes(entry.state) && entry.wakeTarget?.surface === 'codex'
  ));
  const dispatchTrustHealthy = trust.available && trust.permissionsSecure !== false && (trust.initialized || !dispatchTrustRequired);
  const schedulerRegistrationCurrent = spec.scheduler === 'task-scheduler'
    ? executionLaneWatchdogWindowsTaskCurrent(spec, registered.stdout)
    : registered.ok;
  const configurationCurrent = wrapperCurrent && plistCurrent && vbsCurrent && taskXmlCurrent && schedulerRegistrationCurrent;
  const healthy = configurationCurrent && lanes.available && dispatchTrustHealthy;
  const aggregate = aggregateSchedulerHealth({
    configuration: {
      healthy,
      installed: wrapperCurrent || registered.ok,
      registered: registered.ok,
      current: wrapperCurrent && plistCurrent,
    },
    lastRun,
    now: options.now?.getTime?.() ?? Date.now(),
    freshnessMs: spec.intervalMinutes * 5 * 60_000,
  });
  return {
    status: healthy ? aggregate.status : 'missing', healthy, installed: wrapperCurrent || registered.ok,
    registered: registered.ok, configurationCurrent,
    scheduler: spec.scheduler, label: spec.label, taskName: spec.taskName,
    wrapper: spec.wrapper, plist: spec.plist, vbsPath: spec.vbsPath, taskXmlPath: spec.taskXmlPath,
    intervalMinutes: spec.intervalMinutes,
    configurationHealth: aggregate.configuration,
    operationalHealth: aggregate.operation,
    dispatchTrust: {
      healthy: dispatchTrustHealthy,
      required: dispatchTrustRequired,
      initialized: trust.initialized,
      permissionsSecure: trust.permissionsSecure !== false,
      filePath: spec.trustFile,
      trustedRealpathCount: trust.registry.codexRealpaths.length,
      reason: trust.error || (trust.initialized || !dispatchTrustRequired ? '' : 'queued wake targets require trusted Codex initialization'),
    },
    reason: healthy ? '' : (!lanes.available
      ? `execution lane registry is unavailable: ${lanes.error}`
      : dispatchTrustHealthy
      ? 'watchdog files or scheduler registration are not current'
      : 'watchdog dispatch trust is not initialized'),
  };
}

export async function ensureExecutionLaneWatchdog(options = {}) {
  const spec = buildExecutionLaneWatchdogSpec(options);
  const lanes = await readExecutionLaneRegistry({ filePath: spec.laneFile });
  if (!lanes.available) {
    return {
      command: 'lane-watchdog-ensure', status: 'fail', applied: false, healthy: false,
      scheduler: spec.scheduler, reason: `execution lane registry is unavailable: ${lanes.error}`,
    };
  }
  const legacyCommandPaths = [];
  if (!spec.trustedCommandPath) {
    for (const entry of lanes.registry.entries) {
      const target = entry.wakeTarget;
      if (target?.surface !== 'codex') continue;
      const validCwd = await fs.stat(target.cwd).then((stat) => stat.isDirectory()).catch(() => false);
      if (validCwd) legacyCommandPaths.push(target.commandPath);
    }
  }
  const trustInitialization = await ensureExecutionLaneTrust({
    filePath: spec.trustFile,
    commandPaths: spec.trustedCommandPath ? [spec.trustedCommandPath] : legacyCommandPaths,
    apply: options.apply === true,
    requireSingleRealpath: !spec.trustedCommandPath,
  });
  const current = await executionLaneWatchdogStatus(options);
  if (trustInitialization.status === 'blocked') {
    return {
      ...current, command: 'lane-watchdog-ensure', status: 'fail', applied: false, healthy: false,
      trustInitialization, reason: `watchdog dispatch trust initialization failed: ${trustInitialization.reason}`,
    };
  }
  if (current.healthy) return { ...current, command: 'lane-watchdog-ensure', status: 'pass', applied: trustInitialization.applied, trustInitialization };
  if (options.apply !== true) return { ...current, command: 'lane-watchdog-ensure', status: 'dry-run', applied: false, actions: [spec.wrapper, spec.plist || spec.taskName].filter(Boolean) };
  if (spec.scheduler === 'unsupported') return { ...current, command: 'lane-watchdog-ensure', applied: false };
  const run = options.runCapture || runCapture;
  const registrationBefore = await registration(spec, run);
  const snapshots = {
    wrapper: await snapshotFile(spec.wrapper),
    plist: await snapshotFile(spec.plist),
    vbs: await snapshotFile(spec.vbsPath),
    taskXml: await snapshotFile(spec.taskXmlPath),
  };
  const restoreManagedFiles = async () => {
    await restoreFile(spec.wrapper, snapshots.wrapper);
    await restoreFile(spec.plist, snapshots.plist);
    await restoreFile(spec.vbsPath, snapshots.vbs);
    await restoreFile(spec.taskXmlPath, snapshots.taskXml);
  };
  await fs.mkdir(path.dirname(spec.wrapper), { recursive: true });
  await fs.mkdir(spec.logDir, { recursive: true });
  await atomicWriteFile(spec.wrapper, spec.wrapperContent, { mode: spec.scheduler === 'launchd' ? 0o700 : 0o600 });
  if (spec.scheduler === 'task-scheduler') {
    await fs.mkdir(path.dirname(spec.vbsPath), { recursive: true });
    await atomicWriteFile(spec.vbsPath, spec.vbsContent, { mode: 0o600 });
    // schtasks.exe requires the XML declaration and payload to use UTF-16.
    await fs.writeFile(spec.taskXmlPath, `\uFEFF${spec.taskXmlContent}`, { encoding: 'utf16le', mode: 0o600 });
  }
  if (spec.scheduler === 'launchd') {
    await fs.mkdir(path.dirname(spec.plist), { recursive: true });
    await atomicWriteFile(spec.plist, spec.plistContent, { mode: 0o600 });
    const domain = `gui/${process.getuid?.() ?? 0}`;
    const bootout = await run('launchctl', ['bootout', `${domain}/${spec.label}`]);
    if (registrationBefore.ok && !bootout.ok) {
      await restoreManagedFiles();
      return { command: 'lane-watchdog-ensure', status: 'fail', applied: false, healthy: false, reason: 'existing watchdog registration could not be stopped; managed files were restored' };
    }
    const loaded = await run('launchctl', ['bootstrap', domain, spec.plist]);
    if (!loaded.ok) {
      await restoreManagedFiles();
      const restoredRegistration = registrationBefore.ok && snapshots.plist.exists
        ? await run('launchctl', ['bootstrap', domain, spec.plist])
        : { ok: true };
      return {
        command: 'lane-watchdog-ensure', status: 'fail', applied: false, healthy: false,
        reason: restoredRegistration.ok
          ? 'watchdog bootstrap failed; prior managed files and registration were restored'
          : 'watchdog bootstrap failed and prior registration could not be restored',
      };
    }
  } else {
    const created = await run('schtasks.exe', ['/Create', '/TN', spec.taskName, '/XML', spec.taskXmlPath, '/F']);
    if (!created.ok) {
      await restoreManagedFiles();
      return { command: 'lane-watchdog-ensure', status: 'fail', applied: false, healthy: false, reason: 'watchdog task creation failed; managed files were restored' };
    }
  }
  const after = await executionLaneWatchdogStatus(options);
  return { ...after, command: 'lane-watchdog-ensure', status: after.healthy ? 'pass' : after.status, applied: true, trustInitialization };
}

export async function uninstallExecutionLaneWatchdog(options = {}) {
  const spec = buildExecutionLaneWatchdogSpec(options);
  if (options.apply !== true) return { command: 'lane-watchdog-uninstall', status: 'dry-run', applied: false, scheduler: spec.scheduler };
  const run = options.runCapture || runCapture;
  let removed = { ok: true, stdout: '', stderr: '' };
  if (spec.scheduler === 'launchd') {
    removed = await run('launchctl', ['bootout', `gui/${process.getuid?.() ?? 0}/${spec.label}`]);
  } else if (spec.scheduler === 'task-scheduler') {
    removed = await run('schtasks.exe', ['/Delete', '/TN', spec.taskName, '/F']);
  }
  await Promise.all([spec.wrapper, spec.plist, spec.vbsPath, spec.taskXmlPath].filter(Boolean).map((file) => fs.rm(file, { force: true })));
  return { command: 'lane-watchdog-uninstall', status: removed.ok ? 'pass' : 'fail', applied: true, scheduler: spec.scheduler, reason: removed.ok ? '' : removed.stderr || removed.stdout };
}
