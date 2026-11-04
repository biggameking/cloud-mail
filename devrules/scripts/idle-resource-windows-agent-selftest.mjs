#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { buildDeviceAgentSpec, deviceAgentStatus, ensureDeviceAgent, installDeviceAgent, uninstallDeviceAgent } from './devrules-lib/device-maintenance-agent.mjs';
import { DEFAULT_IDLE_RESOURCE_POLICY } from './devrules-lib/idle-resource-policy.mjs';

const POLICY = DEFAULT_IDLE_RESOURCE_POLICY;

function options(root, platform) {
  return {
    platform,
    homeDir: root,
    nodePath: platform === 'win32' ? 'C:\\Node\\node.exe' : '/opt/node/bin/node',
    scriptPath: path.join(root, 'template', 'scripts', 'idle-resource-maintenance.mjs'),
    policy: POLICY,
  };
}

async function testWindowsLifecycle(root) {
  const calls = [];
  let taskRegistered = true;
  const spec = buildDeviceAgentSpec(options(root, 'win32'));
  const taskXml = `<Task><Triggers><CalendarTrigger><StartBoundary>2026-01-01T10:15:00</StartBoundary><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger></Triggers><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><Hidden>true</Hidden><Enabled>true</Enabled></Settings><Actions><Exec><Command>wscript.exe</Command><Arguments>&quot;${spec.vbsPath}&quot;</Arguments></Exec></Actions></Task>`;
  const runCapture = async (command, args) => {
    calls.push({ command, args });
    if (args.includes('/Query')) {
      return taskRegistered
        ? { ok: true, stdout: taskXml, stderr: '' }
        : { ok: false, stdout: '', stderr: 'task not found' };
    }
    if (args.includes('/Create')) taskRegistered = true;
    if (args.includes('/Delete')) taskRegistered = false;
    return { ok: true, stdout: '', stderr: '' };
  };
  const base = { ...options(root, 'win32'), runCapture, statusConfirmationDelayMs: 0 };
  const dryRun = await installDeviceAgent(base);
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(calls.length, 0, 'dry-run must not register a task');
  const ensureDryRun = await ensureDeviceAgent(base);
  assert.equal(ensureDryRun.status, 'dry-run');
  assert.equal(ensureDryRun.changed, false);
  assert.equal(ensureDryRun.repairAttempted, false);
  assert.equal(ensureDryRun.requiresApply, true);
  assert.equal(calls.some((call) => call.args.includes('/Create')), false, 'default ensure must only query task state');
  await assert.rejects(fs.access(spec.wrapper), 'default ensure must not create its wrapper');
  await assert.rejects(fs.access(path.dirname(spec.wrapper)), 'default ensure must not create scheduler directories');

  const installed = await ensureDeviceAgent({ ...base, apply: true });
  assert.equal(installed.status, 'pass');
  assert.equal(installed.healthy, true);
  assert.equal(installed.changed, true);
  assert.equal(installed.repairAttempted, true);
  assert.equal(calls.some((call) => call.args.includes('/Create')), true);
  const createCall = calls.find((call) => call.args.includes('/Create'));
  assert.deepEqual(createCall.args.slice(0, 6), ['/Create', '/TN', spec.taskName, '/XML', spec.taskXmlPath, '/F']);
  await fs.access(spec.wrapper);
  await fs.access(spec.taskXmlPath);
  const taskXmlBytes = await fs.readFile(spec.taskXmlPath);
  assert.deepEqual([...taskXmlBytes.subarray(0, 2)], [0xff, 0xfe], 'schtasks XML must be written as UTF-16LE with BOM');
  assert.match(taskXmlBytes.subarray(2).toString('utf16le'), /<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);

  const status = await deviceAgentStatus(base);
  assert.equal(status.healthy, true);
  assert.deepEqual([status.configurationHealthy, status.executionFresh, status.freshnessSource],
    [true, true, 'installation-grace']);
  const futureNowMs = Date.now() + 48 * 60 * 60 * 1000;
  const staleExecution = await deviceAgentStatus({ ...base, nowMs: futureNowMs });
  assert.deepEqual(
    [staleExecution.configurationHealthy, staleExecution.executionFresh,
      staleExecution.healthy, staleExecution.freshnessSource],
    [true, false, false, 'missing-success-marker']);
  const createsBeforeStaleEnsure = calls.filter((call) => call.args.includes('/Create')).length;
  const staleEnsure = await ensureDeviceAgent({ ...base, apply: true, nowMs: futureNowMs });
  assert.equal(staleEnsure.status, 'stale');
  assert.deepEqual([staleEnsure.repairAttempted, staleEnsure.requiresApply], [false, false]);
  assert.equal(calls.filter((call) => call.args.includes('/Create')).length, createsBeforeStaleEnsure);
  await fs.writeFile(status.successPath, '2026-07-29T00:00:00Z\n', 'utf8');
  const markerHealthy = await deviceAgentStatus(base);
  assert.equal(markerHealthy.healthy, true);
  assert.equal(markerHealthy.freshnessSource, 'success-marker');
  let transientQueries = 0;
  const transient = await ensureDeviceAgent({
    ...base,
    apply: true,
    runCapture: async (command, args) => {
      if (args.includes('/Query')) {
        transientQueries += 1;
        return transientQueries === 1
          ? { ok: false, stdout: '', stderr: 'temporary query failure' }
          : { ok: true, stdout: taskXml, stderr: '' };
      }
      throw new Error('a transient status failure must not reach scheduler mutation');
    },
  });
  assert.equal(transient.changed, false);
  assert.equal(transient.repairAttempted, false);
  assert.equal(transient.transientStatusRecovered, true);
  const createCalls = calls.filter((call) => call.args.includes('/Create')).length;
  const alreadyHealthy = await ensureDeviceAgent({ ...base, apply: true });
  assert.equal(alreadyHealthy.changed, false);
  assert.equal(calls.filter((call) => call.args.includes('/Create')).length, createCalls, 'healthy ensure must not rewrite the task');
  const disabled = await deviceAgentStatus({
    ...base,
    runCapture: async () => ({ ok: true, stdout: taskXml.replace('<Enabled>true</Enabled>', '<Enabled>false</Enabled>'), stderr: '' }),
  });
  assert.equal(disabled.healthy, false, 'a disabled task must use the project fallback');
  await fs.writeFile(status.wrapper, '# stale wrapper\n', 'utf8');
  const drifted = await deviceAgentStatus(base);
  assert.equal(drifted.installed, true);
  assert.equal(drifted.configurationCurrent, false);
  assert.equal(drifted.healthy, false, 'a registered but stale device task must fall back to project invocation');
  const repaired = await ensureDeviceAgent({ ...base, apply: true });
  assert.equal(repaired.healthy, true);
  assert.equal(repaired.changed, true);

  const removed = await uninstallDeviceAgent({ ...base, apply: true });
  assert.equal(removed.status, 'pass');
  assert.equal(calls.some((call) => call.args.includes('/Delete')), true);
  await assert.rejects(fs.access(status.wrapper));
  await assert.rejects(fs.access(spec.taskXmlPath));

  taskRegistered = true;
  await fs.writeFile(spec.wrapper, spec.wrapperContent, 'utf8');
  const failedRemoval = await uninstallDeviceAgent({
    ...base,
    apply: true,
    runCapture: async (command, args) => {
      if (args.includes('/Query')) return { ok: true, stdout: taskXml, stderr: '' };
      return { ok: false, stdout: '', stderr: 'delete denied' };
    },
  });
  assert.equal(failedRemoval.status, 'fail');
  await fs.access(spec.wrapper);
}

async function testWindowsMutex(root) {
  if (process.platform !== 'win32') return;
  const homeDir = path.join(root, 'windows-mutex-home');
  const workerPath = path.join(root, 'windows-mutex-worker.mjs');
  const callsPath = path.join(root, 'windows-mutex-worker.calls');
  await fs.writeFile(workerPath, `import fs from 'node:fs/promises';
await fs.appendFile(${JSON.stringify(callsPath)}, String(process.argv[2] || '') + '\\n');
await new Promise((resolve) => setTimeout(resolve, 800));
`, 'utf8');
  const spec = buildDeviceAgentSpec({
    ...options(homeDir, 'win32'),
    nodePath: process.execPath,
    scriptPath: workerPath,
    logDir: path.join(homeDir, 'logs'),
    auditRoots: [],
    mutexName: `Global\\devrules-idle-resource-maintenance-selftest-${process.pid}`,
  });
  await fs.mkdir(path.dirname(spec.wrapper), { recursive: true });
  await fs.writeFile(spec.wrapper, spec.wrapperContent, 'utf8');
  const powershellArgs = [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-File', spec.wrapper,
  ];
  const firstOutput = [];
  const first = spawn('powershell.exe', powershellArgs, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  first.stdout.on('data', (chunk) => firstOutput.push(String(chunk)));
  first.stderr.on('data', (chunk) => firstOutput.push(String(chunk)));
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const calls = await fs.readFile(callsPath, 'utf8');
      if (calls.trim()) break;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  let callsBefore;
  try {
    callsBefore = await fs.readFile(callsPath, 'utf8');
  } catch (error) {
    const firstResult = await new Promise((resolve) => first.once('close', (code, signal) => resolve({ code, signal })));
    throw new Error(`the lock owner did not reach the worker: ${JSON.stringify(firstResult)} ${firstOutput.join('')}`);
  }
  const secondStartedAt = Date.now();
  const second = spawnSync('powershell.exe', powershellArgs, {
    encoding: 'utf8',
    timeout: 1_500,
    windowsHide: true,
  });
  const secondElapsedMs = Date.now() - secondStartedAt;
  assert.equal(second.status, 0, `a duplicate maintenance wrapper must exit cleanly: ${second.stderr || second.error || ''}`);
  assert(secondElapsedMs < 1_200, `a duplicate maintenance wrapper must fast-exit (took ${secondElapsedMs}ms)`);
  assert.equal(await fs.readFile(callsPath, 'utf8'), callsBefore, 'a duplicate wrapper must not invoke Node or scan any roots');
  const firstResult = await new Promise((resolve) => first.once('close', (code, signal) => resolve({ code, signal })));
  assert.equal(firstResult.code, 0, `the lock owner must complete normally: ${JSON.stringify(firstResult)}`);
  const calls = (await fs.readFile(callsPath, 'utf8')).trim().split(/\r?\n/).filter(Boolean);
  assert.deepEqual(calls, ['lease-reconcile', 'pressure', 'artifact-cleanup', 'artifact-audit'], 'the lock owner must reconcile Simulator leases before the existing maintenance steps');
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'idle-resource-windows-agent-selftest-'));
  try {
    await testWindowsLifecycle(root);
    await testWindowsMutex(root);
    console.log('idle resource windows-agent selftest: PASS');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
