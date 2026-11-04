#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { collectDeviceBaseline, parseWindowsProxy, sharedDeviceBaseline, validateDeviceBaseline } from './devrules-lib/device-baseline.mjs';
import { runDeviceBaselineCommand } from './devrules-lib/device-baseline-command.mjs';
import { buildRegistry } from './devrules-lib/device-registry.mjs';

function fakeOs({ type, release, arch, hostname, totalmem = 16 * 1024 ** 3 }) {
  return {
    type: () => type,
    release: () => release,
    arch: () => arch,
    hostname: () => hostname,
    totalmem: () => totalmem,
  };
}

function macExec(command) {
  if (command === '/usr/bin/sw_vers') return 'ProductName:\t\tmacOS\nProductVersion:\t\t26.5.2\nBuildVersion:\t\t25F84\n';
  if (command === '/usr/sbin/system_profiler') return JSON.stringify({ SPHardwareDataType: [{ machine_name: 'MacBook Air', machine_model: 'Mac15,13', chip_type: 'Apple M3', serial_number: 'must-never-cross-boundary' }] });
  if (command === '/usr/sbin/scutil') return '  HTTPEnable : 1\n  HTTPProxy : 127.0.0.1\n  HTTPPort : 7890\n  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n  HTTPSPort : 7890\n';
  if (command === '/usr/libexec/PlistBuddy') return '2.0.0\n';
  if (command === 'git') return 'git version 2.50.1\n';
  return '';
}

function macClientWithoutSystemProxyExec(command) {
  if (command === '/usr/sbin/scutil') return '  HTTPEnable : 0\n  HTTPSEnable : 0\n  SOCKSEnable : 0\n';
  return macExec(command);
}

function windowsExec(command, args = []) {
  if (command === 'powershell.exe' && args.some((arg) => String(arg).includes('Win32_ComputerSystem'))) return JSON.stringify({ Manufacturer: 'Example OEM', Model: 'Workstation 1', Processor: 'Example CPU', SerialNumber: 'must-never-cross-boundary' });
  if (command === 'powershell.exe') return JSON.stringify({ ProxyEnable: 1, ProxyServer: 'http=127.0.0.1:7890;https=127.0.0.1:7890' });
  if (command === 'git') return 'git version 2.49.0.windows.1\n';
  return '';
}

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'device-baseline-selftest-'));
try {
  const evidencePath = path.join(tempRoot, 'private-proxy-config.yaml');
  await fs.writeFile(evidencePath, 'proxy-password: must-never-be-copied\n');
  const mac = await collectDeviceBaseline({
    platform: 'darwin',
    os: fakeOs({ type: 'Darwin', release: '25.5.0', arch: 'arm64', hostname: 'mac.local' }),
    env: { DEVRULES_DEVICE_ID: 'mac-one', SHELL: '/bin/zsh' },
    execFileSync: macExec,
    processSnapshot: '/Applications/Clash Party.app/Contents/MacOS/Clash Party\n/Applications/Clash Party.app/Contents/Resources/sidecar/mihomo\n',
    templateManifest: { templateId: 'example/devrules', version: '9.1.0', revision: 91 },
    configEvidence: evidencePath,
    now: '2026-08-02T00:00:00.000Z',
  });
  assert.equal(mac.platform.productVersion, '26.5.2');
  assert.equal(mac.platform.buildVersion, '25F84');
  assert.equal(mac.hardware.modelName, 'MacBook Air');
  assert.equal(mac.hardware.modelIdentifier, 'Mac15,13');
  assert.equal(mac.hardware.chip, 'Apple M3');
  assert.equal(mac.hardware.memoryBytes, 16 * 1024 ** 3);
  assert.equal(mac.execution.shellFamily, 'zsh');
  assert.deepEqual(mac.network.proxy.protocols, ['http', 'https']);
  assert.deepEqual(mac.network.proxy.ports, [7890]);
  assert.deepEqual(mac.network.clients.map((client) => client.name), ['Clash Party']);
  assert.equal(mac.network.clients[0].version, '2.0.0');
  assert.equal(mac.network.clients[0].engines[0], 'mihomo');
  assert.match(mac.network.configurationEvidence[0].sha256, /^[a-f0-9]{64}$/);
  const shared = sharedDeviceBaseline(mac);
  assert.equal(JSON.stringify(shared).includes('must-never-be-copied'), false);
  assert.equal(JSON.stringify(shared).includes('must-never-cross-boundary'), false);
  assert.equal(JSON.stringify(shared).includes(evidencePath), false);
  assert.equal(shared.network.configurationEvidence[0].localPath, undefined);
  assert.equal(shared.execution.defaultShell, undefined, 'shared baseline must expose shell style, not a local executable path');
  const legacyBaseline = structuredClone(mac);
  delete legacyBaseline.hardware;
  assert.deepEqual(validateDeviceBaseline(legacyBaseline, 'mac-one'), [], 'pre-hardware baselines must remain compatible');

  const macClientWithoutSystemProxy = await collectDeviceBaseline({
    platform: 'darwin',
    os: fakeOs({ type: 'Darwin', release: '25.5.0', arch: 'arm64', hostname: 'mac.local' }),
    env: { DEVRULES_DEVICE_ID: 'mac-one', SHELL: '/bin/zsh' },
    execFileSync: macClientWithoutSystemProxyExec,
    processSnapshot: '/Applications/Clash Party.app/Contents/MacOS/Clash Party\n/Applications/Clash Party.app/Contents/Resources/sidecar/mihomo\n',
    templateManifest: { templateId: 'example/devrules', version: '9.1.0', revision: 91 },
    now: '2026-08-02T00:00:00.000Z',
  });
  assert.equal(macClientWithoutSystemProxy.network.state, 'indeterminate');
  assert.deepEqual(macClientWithoutSystemProxy.network.modes, ['network-client-process']);
  assert.equal(
    macClientWithoutSystemProxy.evidence.find(({ kind }) => kind === 'network-runtime')?.status,
    'indeterminate',
  );
  const tainted = structuredClone(mac);
  tainted.platform.privateExtension = 'must-not-cross-boundary';
  tainted.hardware.privateExtension = 'must-not-cross-boundary';
  tainted.execution.privateExtension = 'must-not-cross-boundary';
  tainted.network.proxy.privateExtension = 'must-not-cross-boundary';
  tainted.network.clients[0].privateExtension = 'must-not-cross-boundary';
  assert.equal(JSON.stringify(sharedDeviceBaseline(tainted)).includes('must-not-cross-boundary'), false, 'shared baseline must use an explicit field allowlist');

  const macObservedLater = await collectDeviceBaseline({
    platform: 'darwin',
    os: fakeOs({ type: 'Darwin', release: '25.5.0', arch: 'arm64', hostname: 'mac.local' }),
    env: { DEVRULES_DEVICE_ID: 'mac-one', SHELL: '/bin/zsh' },
    execFileSync: macExec,
    processSnapshot: '/Applications/Clash Party.app/Contents/MacOS/Clash Party\n/Applications/Clash Party.app/Contents/Resources/sidecar/mihomo\n',
    templateManifest: { templateId: 'example/devrules', version: '9.1.0', revision: 91 },
    configEvidence: evidencePath,
    now: '2026-08-02T00:01:00.000Z',
  });
  assert.equal(macObservedLater.fingerprint, mac.fingerprint, 'observation timestamps must not change the semantic device fingerprint');

  assert.deepEqual(parseWindowsProxy(JSON.stringify({ ProxyEnable: 1, ProxyServer: 'http=proxy.example.com:8080' })), {}, 'non-loopback proxies must be redacted');
  const windows = await collectDeviceBaseline({
    platform: 'win32',
    os: fakeOs({ type: 'Windows_NT', release: '10.0.26200', arch: 'x64', hostname: 'JAX' }),
    env: { DEVRULES_DEVICE_ID: 'jax', ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
    execFileSync: windowsExec,
    processSnapshot: '"v2rayN.exe","123","Console","1","20,000 K"',
    templateManifest: { templateId: 'example/devrules', version: '9.1.0', revision: 91 },
    now: '2026-08-02T00:00:00.000Z',
  });
  assert.equal(windows.platform.productName, 'Windows');
  assert.equal(windows.hardware.manufacturer, 'Example OEM');
  assert.equal(windows.hardware.modelName, 'Workstation 1');
  assert.equal(windows.hardware.chip, 'Example CPU');
  assert.equal(windows.execution.pathStyle, 'windows');
  assert.equal(windows.execution.shellFamily, 'cmd');
  assert.deepEqual(windows.network.proxy.ports, [7890]);
  assert.deepEqual(windows.network.clients.map((client) => client.name), ['v2rayN']);

  const configRoot = path.join(tempRoot, 'device-config');
  const commandContext = { version: '9.1.0', templateManifest: { templateId: 'example/devrules', version: '9.1.0', revision: 91 } };
  const commandOptions = {
    configRoot,
    deviceId: 'mac-one',
    platform: 'darwin',
    homeDir: tempRoot,
    env: { DEVRULES_DEVICE_ID: 'mac-one', SHELL: '/bin/zsh' },
    os: fakeOs({ type: 'Darwin', release: '25.5.0', arch: 'arm64', hostname: 'mac.local' }),
    execFileSync: macExec,
    processSnapshot: '/Applications/Clash Party.app/Contents/MacOS/Clash Party\n/Applications/Clash Party.app/Contents/Resources/sidecar/mihomo\n',
    now: '2026-08-02T00:00:00.000Z',
  };
  const dryRun = await runDeviceBaselineCommand('refresh', commandOptions, commandContext);
  assert.equal(dryRun.status, 'dry-run');
  await assert.rejects(fs.access(configRoot), /ENOENT/, 'dry-run must create no state directory');
  const normalizedTraversal = await runDeviceBaselineCommand('refresh', { ...commandOptions, deviceId: '../../escape' }, commandContext);
  assert.equal(normalizedTraversal.paths.deviceId, 'escape');
  assert.equal(normalizedTraversal.paths.root, path.join(configRoot, 'devices', 'escape'));
  const applied = await runDeviceBaselineCommand('refresh', { ...commandOptions, apply: true }, commandContext);
  assert.equal(applied.status, 'applied');
  assert.equal(JSON.stringify(applied).includes(evidencePath), false, 'CLI result must not expose private configuration evidence paths');
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(applied.paths.root)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(applied.paths.baselinePath)).mode & 0o777, 0o600);
  }
  const status = await runDeviceBaselineCommand('status', { ...commandOptions, now: '2026-08-02T00:00:01.000Z' }, commandContext);
  assert.equal(status.status, 'current');
  const audit = await runDeviceBaselineCommand('audit', { ...commandOptions, platform: process.platform, now: '2026-08-02T00:00:01.000Z' }, commandContext);
  assert.equal(audit.status, 'pass');

  const persistedBaseline = JSON.parse(await fs.readFile(applied.paths.baselinePath, 'utf8'));
  const futureBaseline = `${JSON.stringify({ ...persistedBaseline, schemaVersion: 99 }, null, 2)}\n`;
  await fs.writeFile(applied.paths.baselinePath, futureBaseline, { mode: 0o600 });
  const blockedFutureRefresh = await runDeviceBaselineCommand('refresh', { ...commandOptions, apply: true }, commandContext);
  assert.equal(blockedFutureRefresh.status, 'fail');
  assert.deepEqual(blockedFutureRefresh.actions, []);
  assert.equal(await fs.readFile(applied.paths.baselinePath, 'utf8'), futureBaseline, 'future baseline schema must remain byte-for-byte unchanged');
  await fs.writeFile(applied.paths.baselinePath, `${JSON.stringify(persistedBaseline, null, 2)}\n`, { mode: 0o600 });

  const workspace = path.join(tempRoot, 'workspace');
  await fs.mkdir(workspace);
  const registry = await buildRegistry(workspace, {
    templateId: 'example/devrules',
    templateRoot: tempRoot,
    templateRealpath: tempRoot,
    defaultSkillRoots: () => [],
    scanConcurrency: 1,
    scanRepo: async () => ({}),
    syncTemplateEligibility: () => ({ eligible: false, reasons: [] }),
    buildSkillsRegistry: async () => ({ totalSkills: 0 }),
    deviceBaselineSummary: async () => shared,
  });
  assert.equal(registry.devices.devices[0].baseline.platform.productVersion, '26.5.2');
  assert.equal(registry.devices.devices[0].baseline.hardware.chip, 'Apple M3');
  assert.equal(JSON.stringify(registry.devices).includes(evidencePath), false);
  console.log('device baseline selftest: PASS');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
