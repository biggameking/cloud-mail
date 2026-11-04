// Scheduler specifications and injected launchctl lifecycle in the existing temporary fixture.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildRetrospectiveAgentSpec, ensureRetrospectiveAgent,
  retrospectiveAgentStatus, uninstallRetrospectiveAgent,
} from './devrules-lib/retrospective-agent.mjs';
import { write } from './retrospective-test-support.mjs';

export async function verifyRetrospectiveScheduler({ tempRoot, homeDir, dataRoot, configRoot }) {
  const macSpec = buildRetrospectiveAgentSpec({
    platform: 'darwin',
    homeDir,
    dataRoot,
    configRoot,
    launcherPath: path.join(homeDir, '.local', 'bin', 'devrules'),
    nodePath: process.execPath,
    schedule: '09:15',
    weekday: 1,
  });
  assert.match(macSpec.plistContent, /<key>Weekday<\/key><integer>1<\/integer>/);
  assert.match(macSpec.plistContent, /<key>RunAtLoad<\/key><true\/>/);
  const windowsSpec = buildRetrospectiveAgentSpec({
    platform: 'win32',
    homeDir: 'C:\\Users\\test',
    dataRoot: 'C:\\Users\\test\\AppData\\Local\\devrules\\retrospective',
    configRoot: 'C:\\Users\\test\\AppData\\Local\\devrules\\config',
    launcherPath: 'C:\\Users\\test\\.local\\bin\\devrules.cmd',
    nodePath: 'C:\\node\\node.exe',
    schedule: '09:15',
    weekday: 1,
  });
  assert.match(windowsSpec.taskXmlContent, /<StartWhenAvailable>true<\/StartWhenAvailable>/);
  assert.match(windowsSpec.taskXmlContent, /<WeeksInterval>1<\/WeeksInterval>/);
  assert.match(windowsSpec.taskXmlContent, /<Monday\/>/);

  const missingSchedulerRoot = path.join(tempRoot, 'scheduler-status-only');
  const missingStatus = await retrospectiveAgentStatus({
    platform: 'darwin',
    homeDir: missingSchedulerRoot,
    dataRoot: path.join(missingSchedulerRoot, 'data'),
    configRoot: path.join(missingSchedulerRoot, 'config'),
    launcherPath: path.join(missingSchedulerRoot, 'bin', 'devrules'),
    nodePath: process.execPath,
    runCapture: async () => ({ ok: false, stdout: '', stderr: 'Could not find service' }),
  });
  assert.equal(missingStatus.healthy, false);
  await assert.rejects(fs.access(path.join(missingSchedulerRoot, 'config')), /ENOENT/);

  const launcher = path.join(homeDir, '.local', 'bin', 'devrules');
  await write(
    launcher,
    '#!/usr/bin/env node\nconsole.log("  devrules retrospective scheduled-tick [--dry-run|--apply] [--json]");\n',
    0o755,
  );
  let registered = false;
  const fakeRun = async (command, args) => {
    if (command !== 'launchctl') return { ok: false, stdout: '', stderr: 'unexpected command' };
    if (args[0] === 'print') {
      return registered
        ? {
            ok: true,
            stdout: `arguments = {\n /bin/bash\n ${macSpec.wrapper}\n}\ndescriptor = {\n Hour = 3\n Minute = 30\n}\ndescriptor = {\n Weekday = 1\n Hour = 9\n Minute = 15\n}\n`,
            stderr: '',
          }
        : { ok: false, stdout: '', stderr: 'Could not find service' };
    }
    if (args[0] === 'bootstrap') {
      registered = true;
      return { ok: true, stdout: '', stderr: '' };
    }
    if (args[0] === 'bootout') {
      registered = false;
      return { ok: true, stdout: '', stderr: '' };
    }
    return { ok: false, stdout: '', stderr: 'unexpected launchctl action' };
  };
  const schedulerDryRun = await ensureRetrospectiveAgent({
    platform: 'darwin',
    homeDir,
    dataRoot,
    configRoot,
    launcherPath: launcher,
    nodePath: process.execPath,
    schedule: '09:15',
    weekday: 1,
    runCapture: fakeRun,
    apply: false,
  });
  assert.equal(schedulerDryRun.status, 'dry-run');
  const schedulerApplied = await ensureRetrospectiveAgent({
    platform: 'darwin',
    homeDir,
    dataRoot,
    configRoot,
    launcherPath: launcher,
    nodePath: process.execPath,
    schedule: '09:15',
    weekday: 1,
    runCapture: fakeRun,
    apply: true,
  });
  assert.equal(schedulerApplied.healthy, true);
  const schedulerRemoved = await uninstallRetrospectiveAgent({
    platform: 'darwin',
    homeDir,
    dataRoot,
    configRoot,
    launcherPath: launcher,
    nodePath: process.execPath,
    runCapture: fakeRun,
    apply: true,
  });
  assert.equal(schedulerRemoved.status, 'pass');
  assert.equal(registered, false);

}
