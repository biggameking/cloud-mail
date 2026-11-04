#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildRetrospectiveAgentSpec,
  ensureRetrospectiveAgent,
  retrospectiveAgentStatus,
  uninstallRetrospectiveAgent,
} from './devrules-lib/retrospective-agent.mjs';
import {
  buildTemplateAutoUpdateAgentSpec,
  ensureTemplateAutoUpdateAgent,
  refreshInstalledTemplateAutoUpdateAgent,
  templateAutoUpdateAgentStatus,
  uninstallTemplateAutoUpdateAgent,
} from './devrules-lib/template-auto-update-agent.mjs';

function systemdFixture(timerPath) {
  let active = false;
  const calls = [];
  return {
    calls,
    runCapture: async (command, args) => {
      calls.push([command, ...args]);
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
      if (args.includes('is-active')) {
        return active
          ? { ok: true, stdout: 'active\n', stderr: '' }
          : { ok: false, stdout: 'inactive\n', stderr: '' };
      }
      if (args.includes('show')) {
        return active
          ? {
              ok: true,
              stdout: `LoadState=loaded\nActiveState=active\nUnitFileState=enabled\nFragmentPath=${timerPath}\n`,
              stderr: '',
            }
          : { ok: true, stdout: 'LoadState=not-found\nActiveState=inactive\nUnitFileState=\nFragmentPath=\n', stderr: '' };
      }
      return { ok: false, stdout: '', stderr: `unexpected systemctl fixture call: ${args.join(' ')}` };
    },
    active: () => active,
  };
}

async function writeExecutable(filePath) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, '#!/bin/sh\n', { mode: 0o755 });
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-linux-scheduler-selftest-'));
  try {
    const retrospectiveHome = path.join(root, 'retrospective-home');
    const retrospectiveOptions = {
      platform: 'linux',
      homeDir: retrospectiveHome,
      dataRoot: path.join(retrospectiveHome, '.local', 'share', 'devrules', 'retrospective'),
      configRoot: path.join(retrospectiveHome, '.config', 'devrules', 'retrospective'),
      launcherPath: path.join(retrospectiveHome, '.local', 'bin', 'devrules'),
      nodePath: process.execPath,
      schedule: '09:15',
      weekday: 1,
    };
    await writeExecutable(retrospectiveOptions.launcherPath);
    const retrospectiveSpec = buildRetrospectiveAgentSpec(retrospectiveOptions);
    assert.equal(retrospectiveSpec.scheduler, 'systemd-user');
    assert.match(retrospectiveSpec.serviceContent, /ExecStart=\/bin\/bash .*retrospective-agent\.sh/);
    assert.match(retrospectiveSpec.timerContent, /OnCalendar=\*-\*-\* 03:30:00/);
    assert.match(retrospectiveSpec.timerContent, /OnCalendar=Mon \*-\*-\* 09:15:00/);
    assert.match(retrospectiveSpec.timerContent, /Persistent=true/);
    const retrospectiveSystemd = systemdFixture(retrospectiveSpec.timerPath);
    const retrospectiveRuntime = {
      ...retrospectiveOptions,
      runCapture: retrospectiveSystemd.runCapture,
      launcherProbe: async () => ({
        ok: true,
        stdout: 'devrules retrospective scheduled-tick [--apply] [--json]\n',
        stderr: '',
      }),
    };
    const retrospectiveDryRun = await ensureRetrospectiveAgent(retrospectiveRuntime);
    assert.equal(retrospectiveDryRun.status, 'dry-run');
    assert.equal(retrospectiveDryRun.actions.some((action) => action.kind === 'systemd-user'), true);
    const retrospectiveInstalled = await ensureRetrospectiveAgent({ ...retrospectiveRuntime, apply: true });
    assert.equal(retrospectiveInstalled.status, 'pass');
    assert.equal(retrospectiveInstalled.healthy, true);
    assert.equal((await retrospectiveAgentStatus(retrospectiveRuntime)).healthy, true);
    assert.match(await fs.readFile(retrospectiveSpec.wrapper, 'utf8'), /retrospective scheduled-tick .*--apply --scheduled --json/);
    const retrospectiveRemoved = await uninstallRetrospectiveAgent({ ...retrospectiveRuntime, apply: true });
    assert.equal(retrospectiveRemoved.status, 'pass');
    assert.equal(retrospectiveSystemd.active(), false);
    await assert.rejects(fs.access(retrospectiveSpec.timerPath), /ENOENT/);

    const updaterHome = path.join(root, 'updater-home');
    const updaterOptions = {
      platform: 'linux',
      homeDir: updaterHome,
      launcherPath: path.join(updaterHome, '.local', 'bin', 'devrules'),
      nodePath: process.execPath,
      schedule: '11:35',
    };
    await writeExecutable(updaterOptions.launcherPath);
    const updaterSpec = buildTemplateAutoUpdateAgentSpec(updaterOptions);
    assert.equal(updaterSpec.scheduler, 'systemd-user');
    assert.match(updaterSpec.serviceContent, /ExecStart=\/bin\/bash .*template-auto-update-agent\.sh/);
    assert.match(updaterSpec.timerContent, /OnCalendar=\*-\*-\* 11:35:00/);
    assert.match(updaterSpec.timerContent, /Persistent=true/);
    const updaterSystemd = systemdFixture(updaterSpec.timerPath);
    const updaterRuntime = { ...updaterOptions, runCapture: updaterSystemd.runCapture };
    const updaterInstalled = await ensureTemplateAutoUpdateAgent({ ...updaterRuntime, apply: true });
    assert.equal(updaterInstalled.status, 'pass');
    assert.equal(updaterInstalled.healthy, true);
    assert.equal((await templateAutoUpdateAgentStatus(updaterRuntime)).healthy, true);
    await fs.writeFile(updaterSpec.wrapper, '#!/bin/sh\nexit 99\n');
    const refreshed = await refreshInstalledTemplateAutoUpdateAgent(updaterRuntime);
    assert.equal(refreshed.status, 'pass');
    assert.match(await fs.readFile(updaterSpec.wrapper, 'utf8'), /template' 'auto-update' 'run'/);
    assert.equal(
      updaterSystemd.calls.filter((call) => call.includes('daemon-reload')).length >= 2,
      true,
      'systemd refresh must reload changed user-unit files',
    );
    const updaterRemoved = await uninstallTemplateAutoUpdateAgent({ ...updaterRuntime, apply: true });
    assert.equal(updaterRemoved.status, 'pass');
    assert.equal(updaterSystemd.active(), false);
    await assert.rejects(fs.access(updaterSpec.timerPath), /ENOENT/);

    console.log('linux scheduler self-test: PASS');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

await main();
