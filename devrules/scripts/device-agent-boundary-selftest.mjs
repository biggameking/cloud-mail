#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildDeviceAgentSpec, installDeviceAgent } from './devrules-lib/device-maintenance-agent.mjs';
import { DEFAULT_IDLE_RESOURCE_POLICY as policy } from './devrules-lib/idle-resource-policy.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-device-agent-boundary-'));
try {
  for (const platform of ['darwin', 'win32']) {
    for (const existing of [false, true]) {
      const options = { platform, homeDir: path.join(root, `${platform}-${existing}`),
        scriptPath: path.join(root, 'fixture-script.mjs'), policy, apply: true, statusConfirmationDelayMs: 0 };
      const spec = buildDeviceAgentSpec(options);
      const files = [spec.wrapper, spec.vbsPath, spec.taskXmlPath, spec.plist, spec.successPath].filter(Boolean);
      if (existing) {
        for (const file of files) {
          await fs.mkdir(path.dirname(file), { recursive: true });
          await fs.writeFile(file, `original ${path.basename(file)}`, { mode: 0o640 });
        }
      }
      const originalWrite = fs.writeFile;
      const calls = [];
      let injected = false;
      fs.writeFile = async (file, ...args) => {
        if (!injected && file === (spec.plist || spec.vbsPath)) {
          injected = true;
          await originalWrite(file, 'partial');
          throw new Error('injected managed-file write failure');
        }
        return originalWrite(file, ...args);
      };
      try {
        await assert.rejects(installDeviceAgent({ ...options, runCapture: async (command, args) => {
          calls.push(args);
          assert(['print', '/Query'].includes(args[0]), 'file preparation failure must not mutate scheduler registration');
          return { ok: existing, stdout: 'fixture registration', stderr: '' };
        } }), /injected managed-file write failure/);
      } finally {
        fs.writeFile = originalWrite;
      }
      assert.equal(injected, true);
      assert.equal(calls.length, 1);
      for (const file of files) {
        if (existing) {
          assert.equal(await fs.readFile(file, 'utf8'), `original ${path.basename(file)}`);
          assert.equal((await fs.stat(file)).mode & 0o777, 0o640);
        } else await assert.rejects(fs.stat(file), { code: 'ENOENT' });
      }
    }
  }
  for (const scheduleTime of ['00:00', '12:34', '23:59']) {
    const [hour, minute] = scheduleTime.split(':').map(Number);
    const mac = buildDeviceAgentSpec({ platform: 'darwin', homeDir: root, scriptPath: root, policy, scheduleTime });
    assert.match(mac.plistContent, new RegExp(`<key>Hour</key>\\s*<integer>${hour}</integer>`));
    assert.match(mac.plistContent, new RegExp(`<key>Minute</key>\\s*<integer>${minute}</integer>`));
    const windows = buildDeviceAgentSpec({ platform: 'win32', homeDir: root, scriptPath: root, policy, scheduleTime });
    assert(windows.taskXmlContent.includes(`T${scheduleTime}:00`));
  }
  for (const scheduleTime of ['24:00', '10:60', 'invalid']) {
    for (const platform of ['darwin', 'win32']) {
      assert.throws(() => buildDeviceAgentSpec({ platform, homeDir: root, scriptPath: root, policy, scheduleTime }), /scheduleTime/);
    }
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('Device agent boundary selftest: PASS');
