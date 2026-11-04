#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { residentPaths } from './devrules-lib/resident/contract.mjs';
import {
  buildResidentAgentSpec,
  ensureResidentAgent,
  residentAgentStatus,
  uninstallResidentAgent,
} from './devrules-lib/resident/agent.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'resident-agent-selftest-'));
const home = path.join(root, 'home');
const dataRoot = path.join(root, 'data');
const configRoot = path.join(root, 'config');
const paths = residentPaths({ homeDir: home, dataRoot, configRoot });
const systemUnits = path.join(root, 'system-units');
await fs.mkdir(systemUnits, { recursive: true });

function systemdFixture(timerPath) {
  let active = false;
  return {
    get active() {
      return active;
    },
    runCapture: async (command, args) => {
      assert.equal(command, 'systemctl');
      if (args.includes('daemon-reload')) return { ok: true, stdout: '', stderr: '' };
      if (args.includes('enable') && args.includes('--now')) {
        active = true;
        return { ok: true, stdout: '', stderr: '' };
      }
      if (args.includes('disable') && args.includes('--now')) {
        active = false;
        return { ok: true, stdout: '', stderr: '' };
      }
      if (args.includes('show')) {
        return active
          ? { ok: true, stdout: `LoadState=loaded\nActiveState=active\nUnitFileState=enabled\nFragmentPath=${timerPath}\n`, stderr: '' }
          : { ok: true, stdout: 'LoadState=not-found\nActiveState=inactive\nUnitFileState=\nFragmentPath=\n', stderr: '' };
      }
      return { ok: false, stdout: '', stderr: `unexpected systemctl call: ${args.join(' ')}` };
    },
  };
}

// The platform matrix generates launchd / Task Scheduler specs without a real
// macOS or Windows host.
const darwinSpec = buildResidentAgentSpec({ platform: 'darwin', homeDir: home, dataRoot, configRoot });
assert.equal(darwinSpec.scheduler, 'launchd');
assert.match(darwinSpec.plistContent, /StartInterval/);
assert.match(darwinSpec.plistContent, /<integer>300<\/integer>/);
assert.match(darwinSpec.wrapperContent, /resident tick --apply --quiet/);
const winSpec = buildResidentAgentSpec({ platform: 'win32', homeDir: home, dataRoot, configRoot });
assert.equal(winSpec.scheduler, 'task-scheduler');
assert.match(winSpec.taskXmlContent, /<Interval>PT5M<\/Interval>/);
assert.match(winSpec.taskXmlContent, /wscript\.exe/);
assert.match(winSpec.vbsContent, /powershell\.exe/);
const spec = buildResidentAgentSpec({ platform: 'linux', homeDir: home, dataRoot, configRoot, policy: {} });
assert.equal(spec.scheduler, 'systemd-user');
assert.match(spec.serviceContent, /ExecStart=\/bin\/bash/);
assert.match(spec.timerContent, /OnCalendar=\*:0\/5/);
assert.match(spec.wrapperContent, /resident tick --apply --quiet/);
assert.match(spec.serviceContent, /Restart=on-failure/);
assert.match(spec.serviceContent, /RestartSec=60/);
assert.match(spec.serviceContent, /RuntimeMaxSec=1200/);
assert.equal(spec.timerPath, paths.timerPath);
assert.equal(spec.servicePath, paths.servicePath);

// The optional root watchdog plans its script, units and enablement, and the
// script respects the explicit-disable marker.
const watchdogSpec = buildResidentAgentSpec({ platform: 'linux', homeDir: home, dataRoot, configRoot, policy: {}, watchdog: true });
assert.match(watchdogSpec.watchdogScriptContent, /agent-disabled/);
assert.match(watchdogSpec.watchdogScriptContent, /enable-linger/);
assert.match(watchdogSpec.watchdogScriptContent, /stale; nudging the timer/, 'the watchdog nudges a stalled tick');
assert.match(watchdogSpec.watchdogTimerContent, /OnBootSec=2min/);
assert.match(watchdogSpec.watchdogServiceContent, /ExecStart=\/bin\/sh/);
assert.match(watchdogSpec.watchdogServiceContent, /watchdog\.sh/);
assert.equal(watchdogSpec.watchdogServicePath, '/etc/systemd/system/devrules-resident-watchdog.service');
const watchdogDry = await ensureResidentAgent({ platform: 'linux', homeDir: home, dataRoot, configRoot, watchdog: true, apply: false });
assert.ok(watchdogDry.actions.some((action) => action.kind === 'sudo-write'), 'the watchdog units are installed through sudo');
assert.ok(watchdogDry.actions.some((action) => action.kind === 'systemd-system.enable'), 'the watchdog timer is enabled at the system level');
const noWatchdogDry = await ensureResidentAgent({ platform: 'linux', homeDir: home, dataRoot, configRoot, apply: false });
assert.equal(noWatchdogDry.actions.some((action) => action.kind === 'sudo-write'), false, 'watchdog installation stays opt-in');

// A missing launcher blocks installation.
await fs.mkdir(path.dirname(spec.launcherPath), { recursive: true });
const fixture = systemdFixture(paths.timerPath);
const blocked = await ensureResidentAgent({ platform: 'linux', homeDir: home, dataRoot, configRoot, apply: true, runCapture: fixture.runCapture });
assert.equal(blocked.status, 'blocked');
assert.match(blocked.reason, /launcher is unavailable/);

await fs.writeFile(spec.launcherPath, '#!/usr/bin/env node\n', { mode: 0o755 });
const dry = await ensureResidentAgent({ platform: 'linux', homeDir: home, dataRoot, configRoot, apply: false, runCapture: fixture.runCapture });
assert.equal(dry.status, 'dry-run');
assert.equal(dry.ready, true);
assert.ok(dry.actions.some((action) => action.kind === 'systemd-user.enable'));

const ensured = await ensureResidentAgent({ platform: 'linux', homeDir: home, dataRoot, configRoot, apply: true, runCapture: fixture.runCapture });
assert.equal(ensured.status, 'pass', ensured.reason || '');
assert.equal(ensured.healthy, true);

// The installed configuration is byte-current, including the heartbeat bridge.
assert.equal(await fs.readFile(paths.wrapperPath, 'utf8'), spec.wrapperContent);
assert.equal(await fs.readFile(paths.servicePath, 'utf8'), spec.serviceContent);
assert.equal(await fs.readFile(paths.timerPath, 'utf8'), spec.timerContent);
const heartbeatTarget = await fs.readFile(paths.heartbeatExtensionPath, 'utf8');
assert.match(heartbeatTarget, /devrules-resident-presence/);
assert.equal(heartbeatTarget, await fs.readFile(spec.heartbeatSource, 'utf8'));

// A released managed bridge retires the device-local heartbeat copy.
const managedBridgePath = path.join(home, '.pi', 'agent', 'extensions', 'devrules', 'pi-resident-heartbeat-extension.ts');
await fs.mkdir(path.dirname(managedBridgePath), { recursive: true });
await fs.writeFile(managedBridgePath, '// managed projection\n');
const managed = await ensureResidentAgent({ platform: 'linux', homeDir: home, dataRoot, configRoot, apply: true, runCapture: fixture.runCapture });
assert.equal(managed.status, 'pass', managed.reason || '');
assert.equal(await fs.stat(paths.heartbeatExtensionPath).then(() => true, () => false), false, 'the device-local heartbeat copy is retired');
const managedStatus = await residentAgentStatus({ platform: 'linux', homeDir: home, dataRoot, configRoot, runCapture: fixture.runCapture });
assert.equal(managedStatus.heartbeatManaged, true);
assert.equal(managedStatus.heartbeatCurrent, true);

// Idempotent ensure with a schedule change updates only the interval.
const updated = await ensureResidentAgent({
  platform: 'linux', homeDir: home, dataRoot, configRoot, apply: true, runCapture: fixture.runCapture, intervalMinutes: 7,
});
assert.equal(updated.status, 'pass', updated.reason || '');
assert.equal(updated.intervalMinutes, 7);
assert.match(await fs.readFile(paths.timerPath, 'utf8'), /OnCalendar=\*:0\/7/);
const status = await residentAgentStatus({ platform: 'linux', homeDir: home, dataRoot, configRoot, runCapture: fixture.runCapture });
assert.equal(status.status, 'pass');
assert.equal(status.intervalMinutes, 7);

// Uninstall is dry-run by default and removes the managed files when applied.
const uninstallDry = await uninstallResidentAgent({ platform: 'linux', homeDir: home, dataRoot, configRoot, systemUnitRoot: systemUnits });
assert.equal(uninstallDry.status, 'dry-run');
assert.ok(uninstallDry.actions.some((action) => action.kind === 'remove'));
assert.ok(uninstallDry.actions.some((action) => action.kind === 'write' && action.path === paths.agentDisabledPath), 'uninstall records the explicit-disable marker');
const uninstalled = await uninstallResidentAgent({ platform: 'linux', homeDir: home, dataRoot, configRoot, apply: true, runCapture: fixture.runCapture, systemUnitRoot: systemUnits });
assert.equal(uninstalled.status, 'pass');
assert.equal(fixture.active, false);
for (const filePath of [paths.wrapperPath, paths.servicePath, paths.timerPath, paths.heartbeatExtensionPath]) {
  assert.equal(await fs.stat(filePath).then(() => true, () => false), false, `${filePath} is removed`);
}

// -- root watchdog installation (system unit root is injectable) ---------------
{
  const sudoCalls = [];
  const watchdogRun = async (command, args) => {
    sudoCalls.push([command, ...args]);
    if (command === 'sudo') {
      // Mimic `install`: the staged unit lands at its destination.
      if (args[0] === 'install') {
        const staged = args[args.length - 2];
        const destination = args[args.length - 1];
        await fs.copyFile(staged, destination);
      }
      return { ok: true, stdout: '', stderr: '' };
    }
    return fixture.runCapture(command, args);
  };
  // The explicit-disable marker is cleared by a fresh install.
  await fs.writeFile(paths.agentDisabledPath, 'disabled\n');
  const watchdogEnsured = await ensureResidentAgent({
    platform: 'linux', homeDir: home, dataRoot, configRoot, apply: true, watchdog: true, systemUnitRoot: systemUnits, runCapture: watchdogRun,
  });
  assert.equal(watchdogEnsured.status, 'pass', watchdogEnsured.reason || '');
  assert.match(await fs.readFile(watchdogSpec.watchdogScriptPath, 'utf8'), /agent-disabled/);
  assert.match(await fs.readFile(path.join(systemUnits, 'devrules-resident-watchdog.service'), 'utf8'), /ExecStart=\/bin\/sh/);
  assert.match(await fs.readFile(path.join(systemUnits, 'devrules-resident-watchdog.timer'), 'utf8'), /OnBootSec=2min/);
  assert.ok(sudoCalls.some(([command, ...args]) => command === 'sudo' && args[0] === 'install'), 'the watchdog units are installed through sudo');
  assert.ok(sudoCalls.some(([command, ...args]) => command === 'sudo' && args.includes('enable')), 'the watchdog timer is enabled at the system level');
  assert.equal(await fs.stat(paths.agentDisabledPath).then(() => true, () => false), false, 'an explicit-disable marker is cleared on install');
  // Uninstall disables the watchdog and writes the marker first.
  const watchdogUninstalled = await uninstallResidentAgent({
    platform: 'linux', homeDir: home, dataRoot, configRoot, apply: true, systemUnitRoot: systemUnits, runCapture: watchdogRun,
  });
  assert.equal(watchdogUninstalled.status, 'pass');
  assert.ok(sudoCalls.some(([command, ...args]) => command === 'sudo' && args.includes('disable')), 'uninstall disables the watchdog');
  assert.equal(await fs.stat(paths.agentDisabledPath).then(() => true, () => false), true, 'uninstall leaves the explicit-disable marker');
}

// -- macOS (launchd) fixture ---------------------------------------------------
{
  const macHome = path.join(root, 'mac-home');
  const macData = path.join(root, 'mac-data');
  const macConfig = path.join(root, 'mac-config');
  const macPaths = residentPaths({ homeDir: macHome, dataRoot: macData, configRoot: macConfig });
  const launcher = path.join(macHome, '.local', 'bin', 'devrules');
  await fs.mkdir(path.dirname(launcher), { recursive: true });
  await fs.writeFile(launcher, '#!/usr/bin/env node\n', { mode: 0o755 });
  const macOptions = { platform: 'darwin', homeDir: macHome, dataRoot: macData, configRoot: macConfig, launcherPath: launcher };
  const macSpec = buildResidentAgentSpec({ ...macOptions, policy: {} });
  let macLoaded = false;
  const macCalls = [];
  const macRun = async (command, args) => {
    macCalls.push([command, ...args]);
    assert.equal(command, 'launchctl');
    if (args[0] === 'print') {
      return macLoaded
        ? { ok: true, stdout: `gui/501/${macSpec.label} = {\n\targuments = {\n\t\t/bin/bash\n\t\t${macSpec.wrapperPath}\n\t}\n\tstart interval = ${macSpec.policy.schedule.intervalMinutes * 60}\n}\n`, stderr: '' }
        : { ok: false, stdout: '', stderr: 'Could not find service "com.devrules.resident" in domain for user gui: 501' };
    }
    if (args[0] === 'bootstrap') { macLoaded = true; return { ok: true, stdout: '', stderr: '' }; }
    if (args[0] === 'bootout') { macLoaded = false; return { ok: true, stdout: '', stderr: '' }; }
    return { ok: false, stdout: '', stderr: `unexpected launchctl call: ${args.join(' ')}` };
  };
  const macDry = await ensureResidentAgent({ ...macOptions, apply: false, runCapture: macRun });
  assert.equal(macDry.status, 'dry-run');
  assert.equal(macDry.scheduler, 'launchd');
  const macEnsured = await ensureResidentAgent({ ...macOptions, apply: true, runCapture: macRun });
  assert.equal(macEnsured.status, 'pass', macEnsured.reason || '');
  assert.equal(macLoaded, true);
  assert.equal(await fs.readFile(macPaths.wrapperPath, 'utf8'), macSpec.wrapperContent);
  assert.equal(await fs.readFile(macSpec.plist, 'utf8'), macSpec.plistContent);
  const macStatus = await residentAgentStatus({ ...macOptions, runCapture: macRun });
  assert.equal(macStatus.status, 'pass');
  assert.equal(macStatus.scheduler, 'launchd');
  const macUninstalled = await uninstallResidentAgent({ ...macOptions, apply: true, runCapture: macRun });
  assert.equal(macUninstalled.status, 'pass');
  assert.equal(macLoaded, false);
  assert.equal(await fs.stat(macSpec.plist).then(() => true, () => false), false);
  assert.equal(await fs.stat(macPaths.wrapperPath).then(() => true, () => false), false);
}

// -- Windows (Task Scheduler) fixture ------------------------------------------
{
  const winHome = path.join(root, 'win-home');
  const winData = path.join(root, 'win-data');
  const winConfig = path.join(root, 'win-config');
  const winPaths = residentPaths({ homeDir: winHome, dataRoot: winData, configRoot: winConfig });
  const launcher = path.join(winHome, 'AppData', 'Local', 'devrules', 'bin', 'devrules.mjs');
  await fs.mkdir(path.dirname(launcher), { recursive: true });
  await fs.writeFile(launcher, '// launcher\n');
  const winOptions = { platform: 'win32', homeDir: winHome, dataRoot: winData, configRoot: winConfig, launcherPath: launcher };
  const winSpec = buildResidentAgentSpec({ ...winOptions, policy: {} });
  let winCreated = false;
  const winCalls = [];
  const winRun = async (command, args) => {
    winCalls.push([command, ...args]);
    assert.equal(command, 'schtasks.exe');
    if (args[0] === '/Query') {
      return winCreated
        ? { ok: true, stdout: winSpec.taskXmlContent, stderr: '' }
        : { ok: false, stdout: '', stderr: 'ERROR: The system cannot find the file specified.' };
    }
    if (args[0] === '/Create') { winCreated = true; return { ok: true, stdout: 'SUCCESS', stderr: '' }; }
    if (args[0] === '/Delete') { winCreated = false; return { ok: true, stdout: 'SUCCESS', stderr: '' }; }
    return { ok: false, stdout: '', stderr: `unexpected schtasks call: ${args.join(' ')}` };
  };
  const winDry = await ensureResidentAgent({ ...winOptions, apply: false, runCapture: winRun });
  assert.equal(winDry.status, 'dry-run');
  assert.equal(winDry.scheduler, 'task-scheduler');
  const winEnsured = await ensureResidentAgent({ ...winOptions, apply: true, runCapture: winRun });
  assert.equal(winEnsured.status, 'pass', winEnsured.reason || '');
  assert.equal(winCreated, true);
  assert.equal(await fs.readFile(winSpec.taskXmlPath, 'utf8'), winSpec.taskXmlContent);
  assert.equal(await fs.readFile(winSpec.vbsPath, 'utf8'), winSpec.vbsContent);
  assert.equal(await fs.readFile(winPaths.wrapperPath, 'utf8'), winSpec.wrapperContent);
  const winStatus = await residentAgentStatus({ ...winOptions, runCapture: winRun });
  assert.equal(winStatus.status, 'pass');
  assert.equal(winStatus.scheduler, 'task-scheduler');
  const winUninstalled = await uninstallResidentAgent({ ...winOptions, apply: true, runCapture: winRun });
  assert.equal(winUninstalled.status, 'pass');
  assert.equal(winCreated, false);
  assert.equal(await fs.stat(winSpec.taskXmlPath).then(() => true, () => false), false);
}

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-agent-selftest: pass');
