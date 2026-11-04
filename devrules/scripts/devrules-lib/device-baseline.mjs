import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { currentDeviceId } from './device-identity.mjs';
import { readSystemProxy } from './system-proxy.mjs';

const CLIENT_DEFINITIONS = [
  { name: 'Clash Party', pattern: /Clash Party(?:\.exe|\.app|\b)/i, engines: ['mihomo'] },
  { name: 'Clash Verge', pattern: /clash[- ]verge/i, engines: ['mihomo'] },
  { name: 'ClashX', pattern: /ClashX/i, engines: ['clash'] },
  { name: 'Shadowrocket', pattern: /Shadowrocket/i, engines: [] },
  { name: 'Surge', pattern: /Surge(?:\.exe|\.app|\b)/i, engines: [] },
  { name: 'Tailscale', pattern: /tailscale/i, engines: [] },
  { name: 'WireGuard', pattern: /wireguard/i, engines: [] },
  { name: 'v2rayN', pattern: /v2rayN/i, engines: ['v2ray'] },
  { name: 'sing-box', pattern: /sing-box/i, engines: ['sing-box'] },
];

function safeExec(command, args, options = {}) {
  try {
    return String((options.execFileSync || execFileSync)(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: options.timeout || 5000,
      windowsHide: true,
    }) || '').trim();
  } catch {
    return '';
  }
}

function parseMacProduct(raw) {
  const value = (key) => String(raw || '').match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1]?.trim() || '';
  return { productName: value('ProductName') || 'macOS', productVersion: value('ProductVersion'), buildVersion: value('BuildVersion') };
}

export function parseMacHardware(raw) {
  try {
    const item = JSON.parse(String(raw || ''))?.SPHardwareDataType?.[0] || {};
    return {
      manufacturer: 'Apple',
      modelName: String(item.machine_name || '').trim(),
      modelIdentifier: String(item.machine_model || '').trim(),
      chip: String(item.chip_type || '').trim(),
    };
  } catch {
    return { manufacturer: 'Apple', modelName: '', modelIdentifier: '', chip: '' };
  }
}

export function parseWindowsHardware(raw) {
  try {
    const item = JSON.parse(String(raw || '')) || {};
    return {
      manufacturer: String(item.Manufacturer || '').trim(),
      modelName: String(item.Model || '').trim(),
      modelIdentifier: '',
      chip: String(item.Processor || '').trim(),
    };
  } catch {
    return { manufacturer: '', modelName: '', modelIdentifier: '', chip: '' };
  }
}

function collectHardware(platform, osApi, options) {
  let hardware = { manufacturer: '', modelName: '', modelIdentifier: '', chip: '' };
  if (platform === 'darwin') {
    hardware = parseMacHardware(safeExec('/usr/sbin/system_profiler', ['SPHardwareDataType', '-json'], options));
  } else if (platform === 'win32') {
    const script = [
      '$system=Get-CimInstance Win32_ComputerSystem',
      '$cpu=Get-CimInstance Win32_Processor | Select-Object -First 1',
      '[pscustomobject]@{Manufacturer=$system.Manufacturer;Model=$system.Model;Processor=$cpu.Name}|ConvertTo-Json -Compress',
    ].join(';');
    hardware = parseWindowsHardware(safeExec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], options));
  }
  return {
    ...hardware,
    memoryBytes: Number(osApi.totalmem?.() || 0),
  };
}

function normalizeLoopbackEndpoint(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  const candidate = /^[a-z]+:\/\//i.test(value) ? value : `http://${value}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.username || parsed.password) return null;
    if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname)) return null;
    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { hostClass: 'loopback', port };
  } catch {
    return null;
  }
}

export function parseWindowsProxy(raw) {
  let payload;
  try {
    payload = JSON.parse(String(raw || '').trim());
  } catch {
    return {};
  }
  if (![1, true, '1'].includes(payload?.ProxyEnable)) return {};
  const result = {};
  for (const part of String(payload.ProxyServer || '').split(';').filter(Boolean)) {
    const [rawKey, rawValue] = part.includes('=') ? part.split(/=(.*)/s, 2) : ['http', part];
    const key = String(rawKey || '').toLowerCase();
    if (!['http', 'https', 'socks'].includes(key)) continue;
    const endpoint = normalizeLoopbackEndpoint(rawValue);
    if (endpoint) result[key] = `http://127.0.0.1:${endpoint.port}`;
  }
  return result;
}

function readWindowsProxy(options) {
  const script = [
    "$p=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'",
    '[pscustomobject]@{ProxyEnable=$p.ProxyEnable;ProxyServer=$p.ProxyServer}|ConvertTo-Json -Compress',
  ].join(';');
  const raw = safeExec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], options);
  return parseWindowsProxy(raw);
}

function proxySummary(proxy) {
  const protocols = [];
  const ports = new Set();
  for (const [protocol, value] of Object.entries(proxy || {})) {
    const endpoint = normalizeLoopbackEndpoint(value);
    if (!endpoint) continue;
    protocols.push(protocol);
    ports.add(endpoint.port);
  }
  return {
    state: protocols.length ? 'active' : 'inactive',
    modes: protocols.length ? ['system-proxy'] : [],
    proxy: {
      hostClass: protocols.length ? 'loopback' : 'none',
      protocols: protocols.sort(),
      ports: [...ports].sort((a, b) => a - b),
    },
  };
}

function networkRuntimeSummary(proxy, clients) {
  const summary = proxySummary(proxy);
  if (summary.state !== 'inactive' || !clients.length) return summary;
  return {
    ...summary,
    state: 'indeterminate',
    modes: ['network-client-process'],
  };
}

function runningProcessSnapshot(platform, options) {
  if (options.processSnapshot !== undefined) return String(options.processSnapshot || '');
  return platform === 'win32'
    ? safeExec('tasklist.exe', ['/fo', 'csv', '/nh'], options)
    : safeExec('/bin/ps', ['-axo', 'comm='], options);
}

function appPathFor(processes, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return processes.match(new RegExp(`(/Applications/${escaped}\\.app)(?:/|$)`, 'i'))?.[1] || '';
}

function macBundleVersion(appPath, options) {
  if (!appPath) return '';
  return safeExec('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', path.join(appPath, 'Contents', 'Info.plist')], options);
}

export function detectNetworkClients(platform, processes, options = {}) {
  const result = [];
  for (const definition of CLIENT_DEFINITIONS) {
    if (!definition.pattern.test(processes)) continue;
    const appPath = platform === 'darwin' ? appPathFor(processes, definition.name) : '';
    result.push({
      name: definition.name,
      version: platform === 'darwin' ? macBundleVersion(appPath, options) : '',
      engines: definition.engines.filter((engine) => new RegExp(engine, 'i').test(processes)),
      evidence: ['running-process'],
    });
  }
  return result;
}

function mergeDeclaredClient(clients, options) {
  const name = String(options.networkClient || options['network-client'] || '').trim();
  if (!name) return clients;
  const existing = clients.find((client) => client.name.toLowerCase() === name.toLowerCase());
  const declared = {
    name,
    version: String(options.networkClientVersion || options['network-client-version'] || '').trim(),
    engines: String(options.networkEngine || options['network-engine'] || '').split(',').map((item) => item.trim()).filter(Boolean),
    evidence: ['user-declared'],
  };
  if (!existing) return [...clients, declared];
  existing.version = declared.version || existing.version;
  existing.engines = [...new Set([...existing.engines, ...declared.engines])].sort();
  existing.evidence = [...new Set([...existing.evidence, ...declared.evidence])].sort();
  return clients;
}

async function configEvidence(filePath, now) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('config evidence must be a regular non-symlink file');
  const content = await fs.readFile(filePath);
  return {
    kind: 'configuration-fingerprint',
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
    size: stat.size,
    observedAt: now,
    localPath: path.resolve(filePath),
  };
}

function stableFingerprint(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function sharedDeviceBaseline(baseline) {
  if (!baseline) return null;
  const platform = baseline.platform || {};
  const hardware = baseline.hardware || {};
  const execution = baseline.execution || {};
  const devrules = baseline.devrules || {};
  const network = baseline.network || {};
  const proxy = network.proxy || {};
  return {
    schemaVersion: 1,
    observedAt: baseline.observedAt,
    fingerprint: baseline.fingerprint,
    platform: {
      type: String(platform.type || ''),
      platform: String(platform.platform || ''),
      productName: String(platform.productName || ''),
      productVersion: String(platform.productVersion || ''),
      buildVersion: String(platform.buildVersion || ''),
      kernelRelease: String(platform.kernelRelease || ''),
      arch: String(platform.arch || ''),
    },
    hardware: {
      manufacturer: String(hardware.manufacturer || ''),
      modelName: String(hardware.modelName || ''),
      modelIdentifier: String(hardware.modelIdentifier || ''),
      chip: String(hardware.chip || ''),
      memoryBytes: Number(hardware.memoryBytes || 0),
    },
    execution: {
      shellFamily: String(execution.shellFamily || ''),
      pathStyle: String(execution.pathStyle || ''),
      nodeVersion: String(execution.nodeVersion || ''),
      gitVersion: String(execution.gitVersion || ''),
    },
    devrules: {
      templateId: String(devrules.templateId || ''),
      version: String(devrules.version || ''),
      revision: Number(devrules.revision || 0),
    },
    network: {
      state: String(network.state || ''),
      modes: (network.modes || []).map((value) => String(value)),
      proxy: {
        hostClass: String(proxy.hostClass || ''),
        protocols: (proxy.protocols || []).map((value) => String(value)),
        ports: (proxy.ports || []).map((value) => Number(value)),
      },
      clients: (network.clients || []).map((client) => ({
        name: String(client?.name || ''),
        version: String(client?.version || ''),
        engines: (client?.engines || []).map((value) => String(value)),
        evidence: (client?.evidence || []).map((value) => String(value)),
      })),
      configurationEvidence: (network.configurationEvidence || []).map(({ kind, sha256, size, observedAt }) => ({
        kind: String(kind || ''),
        sha256: String(sha256 || ''),
        size: Number(size || 0),
        observedAt: String(observedAt || ''),
      })),
    },
  };
}

function deviceBaselineFingerprint(semantic) {
  const shared = sharedDeviceBaseline({ observedAt: '', fingerprint: '', ...semantic });
  shared.network.configurationEvidence = shared.network.configurationEvidence
    .map(({ observedAt: _observedAt, ...evidence }) => evidence);
  return stableFingerprint(shared);
}

export async function collectDeviceBaseline(options = {}) {
  const platform = options.platform || process.platform;
  const osApi = options.os || os;
  const env = options.env || process.env;
  const now = options.now || new Date().toISOString();
  const deviceId = options.deviceId || currentDeviceId({ env, hostname: () => osApi.hostname() });
  const macProduct = platform === 'darwin' ? parseMacProduct(safeExec('/usr/bin/sw_vers', [], options)) : {};
  const productName = macProduct.productName || (platform === 'win32' ? 'Windows' : osApi.type());
  const productVersion = macProduct.productVersion || osApi.release();
  const buildVersion = macProduct.buildVersion || (platform === 'win32' ? osApi.release() : '');
  const defaultShell = platform === 'win32' ? (env.ComSpec || env.COMSPEC || 'cmd.exe') : (env.SHELL || '');
  const pathApi = platform === 'win32' ? path.win32 : path;
  const proxy = platform === 'darwin'
    ? readSystemProxy({ platform, execFileSync: options.execFileSync })
    : platform === 'win32' ? readWindowsProxy(options) : {};
  const processes = runningProcessSnapshot(platform, options);
  let clients = detectNetworkClients(platform, processes, options);
  clients = mergeDeclaredClient(clients, options).sort((a, b) => a.name.localeCompare(b.name));
  const previousEvidence = options.previous?.network?.configurationEvidence || [];
  const requestedEvidence = options.configEvidence || options['config-evidence'];
  const configurationEvidence = requestedEvidence ? [await configEvidence(path.resolve(String(requestedEvidence)), now)] : previousEvidence;
  const network = {
    ...networkRuntimeSummary(proxy, clients),
    clients,
    configurationEvidence,
  };
  const semantic = {
    platform: {
      type: osApi.type(), platform, productName, productVersion, buildVersion,
      kernelRelease: osApi.release(), arch: osApi.arch(),
    },
    hardware: collectHardware(platform, osApi, options),
    execution: {
      defaultShell,
      shellFamily: pathApi.basename(defaultShell || '').replace(/\.exe$/i, '').toLowerCase(),
      pathStyle: platform === 'win32' ? 'windows' : 'posix',
      nodeVersion: process.version,
      gitVersion: safeExec('git', ['--version'], options).replace(/^git version\s+/i, ''),
    },
    devrules: {
      templateId: String(options.templateManifest?.templateId || ''),
      version: String(options.version || options.templateManifest?.version || ''),
      revision: Number(options.templateManifest?.revision || 0),
    },
    network,
  };
  return {
    schemaVersion: 1,
    kind: 'devrules-device-baseline',
    deviceId,
    observedAt: now,
    ...semantic,
    fingerprint: deviceBaselineFingerprint(semantic),
    evidence: [
      { kind: 'platform-runtime', status: 'observed', observedAt: now },
      {
        kind: 'network-runtime',
        status: network.state === 'active'
          ? 'observed'
          : network.state === 'indeterminate' ? 'indeterminate' : 'not-active',
        observedAt: now,
      },
    ],
  };
}

export function validateDeviceBaseline(baseline, expectedDeviceId = '') {
  const issues = [];
  if (!baseline) return ['device baseline is missing'];
  if (baseline.schemaVersion !== 1) issues.push('schemaVersion must be 1');
  if (baseline.kind !== 'devrules-device-baseline') issues.push('kind must be devrules-device-baseline');
  if (!baseline.deviceId) issues.push('deviceId is required');
  if (expectedDeviceId && baseline.deviceId !== expectedDeviceId) issues.push(`deviceId ${baseline.deviceId || '<missing>'} does not match current device ${expectedDeviceId}`);
  if (!baseline.observedAt || Number.isNaN(Date.parse(baseline.observedAt))) issues.push('observedAt must be an ISO timestamp');
  if (!baseline.platform?.platform || !baseline.platform?.arch) issues.push('platform and architecture are required');
  if (baseline.hardware && (!Number.isFinite(Number(baseline.hardware.memoryBytes)) || Number(baseline.hardware.memoryBytes) < 0)) {
    issues.push('hardware memoryBytes must be a non-negative number');
  }
  for (const client of baseline.network?.clients || []) {
    if (!client.name) issues.push('network client name is required');
  }
  for (const evidence of baseline.network?.configurationEvidence || []) {
    if (!/^[a-f0-9]{64}$/.test(String(evidence.sha256 || ''))) issues.push('configuration evidence requires a SHA-256 digest');
  }
  return issues;
}

export function deviceBaselineFreshness(baseline, options = {}) {
  if (!baseline?.observedAt || Number.isNaN(Date.parse(baseline.observedAt))) return { state: 'unknown', ageDays: null };
  const now = options.now ? new Date(options.now) : new Date();
  const ageDays = Math.max(0, (now.getTime() - Date.parse(baseline.observedAt)) / 86400000);
  const maxAgeDays = Number(options.maxAgeDays ?? 30);
  return { state: ageDays <= maxAgeDays ? 'current' : 'stale', ageDays, maxAgeDays };
}
