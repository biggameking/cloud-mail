#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildCoreSkillsAgentSpec,
  coreSkillsAgentStatus,
  ensureCoreSkillsAgent,
  uninstallCoreSkillsAgent,
} from './devrules-lib/skills-core-agent.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-core-skills-agent-'));
const homeDir = path.join(root, 'home');
const launcherPath = path.join(root, 'devrules.mjs');
const configRoot = path.join(root, 'config');
const logDir = path.join(root, 'logs');

try {
  await fs.mkdir(homeDir, { recursive: true });
  await fs.writeFile(launcherPath, '#!/usr/bin/env node\n');
  await fs.chmod(launcherPath, 0o755);

  const macSpec = buildCoreSkillsAgentSpec({
    platform: 'darwin', homeDir, launcherPath, configRoot, logDir, weekday: 7, schedule: '04:30',
  });
  assert.equal(macSpec.scheduler, 'launchd');
  assert.match(macSpec.wrapperContent, /skills core sync --apply --scheduled --json/);
  assert.match(macSpec.plistContent, /<key>Weekday<\/key><integer>7<\/integer>/);
  assert.doesNotMatch(macSpec.plistContent, /RunAtLoad/);
  for (const weekday of [1, 2, 3, 4, 5, 6]) {
    const weekdaySpec = buildCoreSkillsAgentSpec({
      platform: 'darwin', homeDir, launcherPath, configRoot, logDir, weekday,
    });
    assert.match(weekdaySpec.plistContent, new RegExp(`<key>Weekday</key><integer>${weekday}</integer>`));
  }

  const windowsSpec = buildCoreSkillsAgentSpec({
    platform: 'win32', homeDir, launcherPath, configRoot, logDir, weekday: 7, schedule: '08:15',
  });
  assert.equal(windowsSpec.scheduler, 'task-scheduler');
  assert.match(windowsSpec.taskXmlContent, /-WindowStyle Hidden/);
  assert.match(windowsSpec.taskXmlContent, /<Sunday\/>/);
  assert.match(windowsSpec.taskXmlContent, /<WeeksInterval>1<\/WeeksInterval>/);
  assert.match(windowsSpec.taskXmlContent, /<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);

  let registered = false;
  let macWeekday = 7;
  let windowsRegistered = false;
  let windowsTaskQueryXml = windowsSpec.taskXmlContent.replace('<Sunday/>', '<Sunday />');
  const launcherProbe = async () => ({ ok: true, stdout: 'devrules skills core sync [--dry-run|--apply]\n', stderr: '' });
  const runCapture = async (command, args) => {
    if (command === 'schtasks.exe') {
      if (args[0] === '/Query') {
        if (!windowsRegistered) return { ok: false, stdout: '', stderr: 'ERROR: The system cannot find the file specified.' };
        return { ok: true, stdout: windowsTaskQueryXml, stderr: '' };
      }
      if (args[0] === '/Create') {
        windowsRegistered = true;
        return { ok: true, stdout: '', stderr: '' };
      }
      if (args[0] === '/Delete') {
        windowsRegistered = false;
        return { ok: true, stdout: '', stderr: '' };
      }
    }
    if (command !== 'launchctl') return { ok: false, stdout: '', stderr: `unexpected command: ${command}` };
    if (args[0] === 'print') {
      if (!registered) return { ok: false, stdout: '', stderr: 'Could not find service' };
      return {
        ok: true,
        stdout: `${macSpec.wrapper}\nWeekday = ${macWeekday}\nHour = 4\nMinute = 30\n`,
        stderr: '',
      };
    }
    if (args[0] === 'bootstrap') {
      registered = true;
      macWeekday = 7;
      return { ok: true, stdout: '', stderr: '' };
    }
    if (args[0] === 'bootout') {
      registered = false;
      return { ok: true, stdout: '', stderr: '' };
    }
    return { ok: false, stdout: '', stderr: `unexpected launchctl args: ${args.join(' ')}` };
  };
  const options = {
    platform: 'darwin',
    homeDir,
    launcherPath,
    configRoot,
    logDir,
    weekday: 7,
    schedule: '04:30',
    launcherProbe,
    runCapture,
  };

  const dryRun = await ensureCoreSkillsAgent(options);
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(dryRun.ready, true);
  await assert.rejects(fs.access(macSpec.policyPath));

  const installed = await ensureCoreSkillsAgent({ ...options, apply: true });
  assert.equal(installed.status, 'pass');
  assert.equal(installed.healthy, true);
  assert.equal(registered, true);
  await fs.access(macSpec.policyPath);
  await fs.access(macSpec.wrapper);
  await fs.access(macSpec.plist);

  const status = await coreSkillsAgentStatus(options);
  assert.equal(status.status, 'pass');
  const idempotent = await ensureCoreSkillsAgent({ ...options, apply: true });
  assert.equal(idempotent.changed, false);
  assert.deepEqual(idempotent.actions, []);
  macWeekday = 1;
  const oldSchedule = await coreSkillsAgentStatus(options);
  assert.equal(oldSchedule.healthy, false, 'the former Monday registration must not satisfy Sunday policy');
  const repairedSchedule = await ensureCoreSkillsAgent({ ...options, apply: true });
  assert.equal(repairedSchedule.healthy, true);
  assert.equal(macWeekday, 7);

  const removed = await uninstallCoreSkillsAgent({ ...options, apply: true });
  assert.equal(removed.status, 'pass');
  assert.equal(registered, false);
  await assert.rejects(fs.access(macSpec.policyPath));
  await assert.rejects(fs.access(macSpec.wrapper));

  const windowsOptions = {
    platform: 'win32',
    homeDir,
    launcherPath,
    configRoot,
    logDir,
    weekday: 7,
    schedule: '08:15',
    launcherProbe,
    runCapture,
  };
  const windowsInstalled = await ensureCoreSkillsAgent({ ...windowsOptions, apply: true });
  assert.equal(windowsInstalled.status, 'pass');
  assert.equal(windowsInstalled.healthy, true);
  assert.equal(windowsRegistered, true);
  const windowsStatus = await coreSkillsAgentStatus(windowsOptions);
  assert.equal(windowsStatus.status, 'pass');
  windowsTaskQueryXml = windowsSpec.taskXmlContent.replace('<Sunday/>', '<sUnDaY    />');
  const windowsWhitespaceAndCaseStatus = await coreSkillsAgentStatus(windowsOptions);
  assert.equal(windowsWhitespaceAndCaseStatus.status, 'pass');
  const windowsRemoved = await uninstallCoreSkillsAgent({ ...windowsOptions, apply: true });
  assert.equal(windowsRemoved.status, 'pass');
  assert.equal(windowsRegistered, false);
  await assert.rejects(fs.access(windowsSpec.policyPath));
  await assert.rejects(fs.access(windowsSpec.wrapper));

  const unsupported = await ensureCoreSkillsAgent({ platform: 'linux', homeDir, launcherPath, configRoot, logDir });
  assert.equal(unsupported.status, 'unsupported');

  console.log('skills core agent selftest: pass');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
