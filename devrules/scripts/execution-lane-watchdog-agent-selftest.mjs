#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildExecutionLaneWatchdogSpec,
  ensureExecutionLaneWatchdog,
  executionLaneWatchdogStatus,
  executionLaneWatchdogWindowsTaskCurrent,
  uninstallExecutionLaneWatchdog,
} from './devrules-lib/execution-lane-watchdog-agent.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'execution-lane-watchdog-'));
const scriptPath = path.join(root, 'template', 'scripts', 'idle-resource-maintenance.mjs');
const codexPath = path.join(root, 'bin', 'codex');
await fs.mkdir(path.dirname(scriptPath), { recursive: true });
await fs.writeFile(scriptPath, '#!/usr/bin/env node\n', 'utf8');
await fs.mkdir(path.dirname(codexPath), { recursive: true });
await fs.writeFile(codexPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
const base = { homeDir: root, scriptPath, nodePath: process.execPath, intervalMinutes: 1, trustedCommandPath: codexPath };

try {
  const mac = buildExecutionLaneWatchdogSpec({ ...base, platform: 'darwin' });
  assert.equal(mac.scheduler, 'launchd');
  assert.match(mac.wrapperContent, /lane-watchdog --lane ios-heavy --apply --log-file/);
  assert.match(mac.plistContent, /<key>StartInterval<\/key><integer>60<\/integer>/);
  assert.doesNotMatch(mac.wrapperContent, /codex exec resume/, 'the watchdog must start no model unless reconcile emits a ready reservation');

  const windows = buildExecutionLaneWatchdogSpec({ ...base, platform: 'win32', homeDir: path.join(root, 'windows-home') });
  assert.equal(windows.scheduler, 'task-scheduler');
  assert.match(windows.wrapperContent, /lane-watchdog/);
  assert.match(windows.taskCommand, /^wscript\.exe "[^"]+[\\/]wrap-devrules-execution-lane-watchdog\.vbs"$/);
  assert.match(windows.vbsContent, /[\\/]execution-lane-watchdog-agent\.ps1""", 0, False\n$/);
  assert.match(windows.vbsContent, /CreateObject\("WScript\.Shell"\)\.Run/);
  assert.match(windows.vbsContent, /\.Run """powershell\.exe"" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File/);
  assert.match(windows.taskXmlContent, /<TimeTrigger>/);
  assert.match(windows.taskXmlContent, /<Interval>PT1M<\/Interval>/);
  assert.match(windows.taskXmlContent, /<Command>wscript\.exe<\/Command>/);
  assert.match(windows.taskXmlContent, /<Hidden>true<\/Hidden>/);
  assert.match(windows.taskXmlContent, /<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);
  const exportedXml = `<Task><Triggers><TimeTrigger><StartBoundary>2026-01-01T00:00:00</StartBoundary><Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition></TimeTrigger></Triggers><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><Hidden>true</Hidden><Enabled>true</Enabled></Settings><Actions><Exec><Command>wscript.exe</Command><Arguments>&quot;${windows.vbsPath}&quot;</Arguments></Exec></Actions></Task>`;
  assert.equal(executionLaneWatchdogWindowsTaskCurrent(windows, exportedXml), true);
  assert.equal(executionLaneWatchdogWindowsTaskCurrent(windows,
    exportedXml.replace('<Hidden>true</Hidden>', '<Hidden>false</Hidden>')), false,
  'a task without the hidden setting is never healthy');
  assert.equal(executionLaneWatchdogWindowsTaskCurrent(windows,
    exportedXml.replace('<Command>wscript.exe</Command>', '<Command>powershell.exe</Command>')), false,
  'a task executing powershell directly must be treated as stale and re-registered');
  assert.equal(executionLaneWatchdogWindowsTaskCurrent(windows,
    exportedXml.replace('<Interval>PT1M</Interval>', '<Interval>PT5M</Interval>')), false,
  'a task with the wrong repetition interval is never healthy');

  let winRegistered = false;
  const winCalls = [];
  const winHome = path.join(root, 'windows-home');
  const winRunCapture = async (_command, args) => {
    winCalls.push([...args]);
    if (args[0] === '/Query') return winRegistered ? { ok: true, stdout: exportedXml, stderr: '' } : { ok: false, stdout: '', stderr: 'not registered' };
    if (args[0] === '/Create') { winRegistered = true; return { ok: true, stdout: 'SUCCESS', stderr: '' }; }
    if (args[0] === '/Delete') { winRegistered = false; return { ok: true, stdout: '', stderr: '' }; }
    return { ok: false, stdout: '', stderr: 'unexpected command' };
  };
  const winOptions = { ...base, homeDir: winHome, platform: 'win32', apply: true, runCapture: winRunCapture };
  const winInstalled = await ensureExecutionLaneWatchdog(winOptions);
  assert.equal(winInstalled.status, 'pass');
  assert.equal(winInstalled.healthy, true);
  const vbsPath = path.join(winHome, '.config', 'hidden-task-launchers', 'wrap-devrules-execution-lane-watchdog.vbs');
  const taskXmlPath = path.join(winHome, '.config', 'devrules', 'execution-lane-watchdog-task.xml');
  assert.equal(await fs.readFile(vbsPath, 'utf8'), windows.vbsContent);
  await fs.access(taskXmlPath);
  assert(winCalls.some((args) => args[0] === '/Create' && args[1] === '/TN' && args[2] === 'devrules-execution-lane-watchdog' && args[3] === '/XML' && args[4] === taskXmlPath && args[5] === '/F'));
  winCalls.length = 0;
  const winIdempotent = await ensureExecutionLaneWatchdog(winOptions);
  assert.equal(winIdempotent.status, 'pass');
  assert(winCalls.every((args) => args[0] !== '/Create'), 'an already-current watchdog task must not be re-registered');
  await fs.writeFile(taskXmlPath, '      ', 'utf8');
  winCalls.length = 0;
  const winStaleTask = await ensureExecutionLaneWatchdog({ ...winOptions, runCapture: winRunCapture });
  assert.equal(winStaleTask.status, 'pass');
  assert(winCalls.some((args) => args[0] === '/Create' && args[2] === 'devrules-execution-lane-watchdog'),
    'a stale task XML on disk must be rewritten and the task re-registered with /F');
  const winRemoved = await uninstallExecutionLaneWatchdog(winOptions);
  assert.equal(winRemoved.status, 'pass');
  await assert.rejects(fs.access(vbsPath));
  await assert.rejects(fs.access(taskXmlPath));
  assert(winCalls.some((args) => args[0] === '/Delete' && args[2] === 'devrules-execution-lane-watchdog'));

  const dryRun = await ensureExecutionLaneWatchdog({
    ...base, platform: 'darwin',
    runCapture: async () => ({ ok: false, stdout: '', stderr: 'not registered' }),
  });
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.access(mac.wrapper));

  let registered = false;
  const calls = [];
  const runCapture = async (command, args) => {
    calls.push([command, args]);
    if (args[0] === 'print') return { ok: registered, stdout: '', stderr: registered ? '' : 'not registered' };
    if (args[0] === 'bootstrap') { registered = true; return { ok: true, stdout: '', stderr: '' }; }
    if (args[0] === 'bootout') { registered = false; return { ok: true, stdout: '', stderr: '' }; }
    return { ok: false, stdout: '', stderr: 'unexpected command' };
  };
  const installed = await ensureExecutionLaneWatchdog({ ...base, platform: 'darwin', apply: true, runCapture });
  assert.equal(installed.status, 'pass');
  assert.equal(installed.healthy, true);
  assert.equal(installed.dispatchTrust.healthy, true);
  if (process.platform !== 'win32') assert.equal((await fs.stat(mac.wrapper)).mode & 0o777, 0o700);
  const configuredWithoutRun = await executionLaneWatchdogStatus({ ...base, platform: 'darwin', runCapture });
  assert.equal(configuredWithoutRun.healthy, true);
  assert.equal(configuredWithoutRun.status, 'degraded');
  await fs.mkdir(path.dirname(mac.logPath), { recursive: true });
  await fs.writeFile(mac.logPath, `${JSON.stringify({
    command: 'lane-watchdog',
    status: 'idle',
    checkedAt: '2026-08-16T05:59:00.000Z',
  })}\n`, 'utf8');
  const recentIdleRun = await executionLaneWatchdogStatus({
    ...base, platform: 'darwin', runCapture,
    now: new Date('2026-08-16T06:00:00.000Z'),
  });
  assert.equal(recentIdleRun.status, 'pass',
    'an idle empty-queue watchdog run is a successful operational heartbeat');
  assert.equal(recentIdleRun.operationalHealth.status, 'pass');
  await fs.writeFile(mac.logPath, `${JSON.stringify({
    command: 'lane-watchdog',
    status: 'waiting',
    observedAt: '2026-08-16T05:59:30.000Z',
  })}\n`, 'utf8');
  const recentWaitingRun = await executionLaneWatchdogStatus({
    ...base, platform: 'darwin', runCapture,
    now: new Date('2026-08-16T06:00:00.000Z'),
  });
  assert.equal(recentWaitingRun.status, 'pass',
    'a waiting queue heartbeat is a successful operational watchdog run');
  assert.equal(recentWaitingRun.operationalHealth.status, 'pass');
  const recentFailedRun = await executionLaneWatchdogStatus({
    ...base, platform: 'darwin', runCapture,
    now: new Date('2026-08-16T06:00:00.000Z'),
    lastRun: { status: 'fail', observedAt: '2026-08-16T05:59:00.000Z' },
  });
  assert.equal(recentFailedRun.configurationHealth.healthy, true);
  assert.equal(recentFailedRun.operationalHealth.status, 'fail');
  assert.equal(recentFailedRun.status, 'degraded');

  const removed = await uninstallExecutionLaneWatchdog({ ...base, platform: 'darwin', apply: true, runCapture });
  assert.equal(removed.status, 'pass');
  await assert.rejects(fs.access(mac.wrapper));
  assert(calls.some(([, args]) => args[0] === 'bootstrap'));

  const passiveRoot = path.join(root, 'passive-home');
  let passiveRegistered = false;
  const passiveRunCapture = async (_command, args) => {
    if (args[0] === 'print') return { ok: passiveRegistered, stdout: '', stderr: '' };
    if (args[0] === 'bootstrap') { passiveRegistered = true; return { ok: true, stdout: '', stderr: '' }; }
    if (args[0] === 'bootout') { passiveRegistered = false; return { ok: true, stdout: '', stderr: '' }; }
    return { ok: false, stdout: '', stderr: 'unexpected command' };
  };
  const passive = await ensureExecutionLaneWatchdog({
    homeDir: passiveRoot, scriptPath, nodePath: process.execPath, intervalMinutes: 1,
    platform: 'darwin', apply: true, runCapture: passiveRunCapture,
  });
  assert.equal(passive.status, 'pass', 'an empty queue must not make an opted-in scheduler unhealthy solely because dispatch trust is not needed yet');
  assert.equal(passive.dispatchTrust.required, false);
  assert.equal(passive.dispatchTrust.initialized, false);

  const legacyRoot = path.join(root, 'legacy-home');
  const legacyProject = path.join(legacyRoot, 'FixtureOwnerRoot');
  const legacyLaneFile = path.join(legacyRoot, '.config', 'devrules', 'execution-lanes.json');
  await fs.mkdir(legacyProject, { recursive: true });
  await fs.mkdir(path.dirname(legacyLaneFile), { recursive: true });
  await fs.writeFile(legacyLaneFile, `${JSON.stringify({
    schemaVersion: 1, updatedAt: '2026-08-10T00:00:00.000Z', nextSequence: 2,
    capacities: { 'ios-heavy': 1 },
    entries: [{
      lane: 'ios-heavy', projectId: 'fixture-workload', taskId: 'orchestrated-task', attemptKey: 'legacy:a',
      projectRoot: legacyProject, state: 'queued', sequence: 1,
      requestedAt: '2026-08-10T00:00:00.000Z', activatedAt: '', readyAt: '', lastHeartbeatAt: '',
      wakeTarget: { surface: 'codex', sessionId: '019fe078-bfdb-7b42-9765-84e42e921a75', cwd: legacyProject, commandPath: codexPath },
    }], terminalAttempts: [],
  }, null, 2)}\n`);
  let legacyRegistered = false;
  const legacyRunCapture = async (_command, args) => {
    if (args[0] === 'print') return { ok: legacyRegistered, stdout: '', stderr: '' };
    if (args[0] === 'bootstrap') { legacyRegistered = true; return { ok: true, stdout: '', stderr: '' }; }
    if (args[0] === 'bootout') { legacyRegistered = false; return { ok: true, stdout: '', stderr: '' }; }
    return { ok: false, stdout: '', stderr: 'unexpected command' };
  };
  const legacy = await ensureExecutionLaneWatchdog({
    homeDir: legacyRoot, scriptPath, nodePath: process.execPath, intervalMinutes: 1,
    platform: 'darwin', apply: true, runCapture: legacyRunCapture,
  });
  assert.equal(legacy.status, 'pass');
  assert.equal(legacy.trustInitialization.applied, true, 'an opted-in device upgrade must initialize trust from one structurally valid legacy target without scheduler PATH');
  assert.equal(legacy.dispatchTrust.required, true);
  assert.equal(legacy.dispatchTrust.initialized, true);

  const priorWrapper = 'prior wrapper\n';
  const priorPlist = 'prior plist\n';
  await fs.mkdir(path.dirname(mac.plist), { recursive: true });
  await fs.writeFile(mac.wrapper, priorWrapper, { mode: 0o700 });
  await fs.writeFile(mac.plist, priorPlist, { mode: 0o600 });
  registered = true;
  let bootstrapCalls = 0;
  const failingRunCapture = async (_command, args) => {
    if (args[0] === 'print') return { ok: registered, stdout: '', stderr: '' };
    if (args[0] === 'bootout') { registered = false; return { ok: true, stdout: '', stderr: '' }; }
    if (args[0] === 'bootstrap') {
      bootstrapCalls += 1;
      if (bootstrapCalls === 1) return { ok: false, stdout: '', stderr: 'synthetic bootstrap failure' };
      registered = true;
      return { ok: true, stdout: '', stderr: '' };
    }
    return { ok: false, stdout: '', stderr: 'unexpected command' };
  };
  const rolledBack = await ensureExecutionLaneWatchdog({ ...base, platform: 'darwin', apply: true, runCapture: failingRunCapture });
  assert.equal(rolledBack.status, 'fail');
  assert.equal(rolledBack.applied, false);
  assert.equal(await fs.readFile(mac.wrapper, 'utf8'), priorWrapper);
  assert.equal(await fs.readFile(mac.plist, 'utf8'), priorPlist);
  assert.equal(registered, true, 'the prior launchd registration must be restored after a failed replacement');

  process.stdout.write('execution lane watchdog agent selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
