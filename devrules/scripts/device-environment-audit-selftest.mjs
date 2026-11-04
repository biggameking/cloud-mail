#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectDeviceEnvironmentAudit, parseProxyFlags } from './devrules-lib/device-environment-audit.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-device-environment-'));
try {
  fs.writeFileSync(path.join(root, '.zshrc'), 'export HTTP_PROXY=private-value\n');
  fs.writeFileSync(path.join(root, '.npmrc'), 'proxy=private-value\n');
  fs.mkdirSync(path.join(root, '.claude'));
  fs.symlinkSync(path.join(root, '.zshrc'), path.join(root, '.zprofile'));
  fs.symlinkSync(path.join(root, '.claude'), path.join(root, 'linked'));
  const result = collectDeviceEnvironmentAudit({
    platform: 'darwin', homeDir: root, env: { HTTP_PROXY: 'private-value', ANTHROPIC_AUTH_TOKEN: 'private-token' },
    envPrefix: 'ANTHROPIC_', scutilOutput: 'HTTPEnable : 0\nHTTPSEnable : 1\nSOCKSEnable : 0\nProxyAutoConfigEnable : 0\nProxyAutoDiscoveryEnable : 0\n',
    networkInterfaces: { en0: [], utun12: [] }, timeZone: 'Asia/Shanghai',
    appPaths: [path.join(root, '.claude')],
  });
  assert.equal(result.status, 'observed');
  assert.equal(result.systemProxy.flags.HTTPSEnable, 1);
  assert.deepEqual(result.tunnelInterfaces.names, ['utun12']);
  assert.deepEqual(result.environmentNames, ['ANTHROPIC_AUTH_TOKEN', 'HTTP_PROXY']);
  assert.equal(result.configFiles.find((entry) => entry.path.endsWith('/.zprofile')).state, 'symlink');
  assert.equal(result.appPaths[0].state, 'directory');
  assert.ok(!JSON.stringify(result).includes('private-value'));
  assert.ok(!JSON.stringify(result).includes('private-token'));
  assert.deepEqual(parseProxyFlags('HTTPEnable : 1\n').HTTPSEnable, null);
  assert.equal(collectDeviceEnvironmentAudit({ platform: 'darwin', homeDir: root, scutilOutput: 'HTTPEnable : 1\n', networkInterfaces: {} }).status, 'partial');
  assert.equal(collectDeviceEnvironmentAudit({ platform: 'linux' }).status, 'unsupported');
  assert.throws(() => collectDeviceEnvironmentAudit({ platform: 'darwin', homeDir: root, appPaths: [root] }), /below the user home/);
  assert.throws(() => collectDeviceEnvironmentAudit({ platform: 'darwin', homeDir: root, appPaths: ['/tmp/outside'] }), /below the user home/);
  assert.throws(() => collectDeviceEnvironmentAudit({ platform: 'darwin', homeDir: root, appPaths: [path.join(root, 'linked', 'settings.json')] }), /symbolic link/);
  const unavailable = collectDeviceEnvironmentAudit({ platform: 'darwin', homeDir: root, execFileSync: () => { throw new Error('offline'); }, networkInterfaces: {} });
  assert.equal(unavailable.status, 'partial');
  assert.equal(unavailable.systemProxy.flags.HTTPEnable, null);
  process.stdout.write('device-environment-audit selftest: PASS\n');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
