import { execFileSync } from 'node:child_process';

function valueFor(raw, key) {
  return String(raw || '').match(new RegExp('^\\s*' + key + '\\s*:\\s*(.+?)\\s*$', 'm'))?.[1] || '';
}

function makeProxyUrl(host, port) {
  const normalizedHost = String(host || '').trim();
  const normalizedPort = Number(String(port || '').trim());
  if (!normalizedHost || !Number.isInteger(normalizedPort) || normalizedPort < 1 || normalizedPort > 65535) return '';
  const urlHost = normalizedHost.includes(':') ? '[' + normalizedHost + ']' : normalizedHost;
  return 'http://' + urlHost + ':' + normalizedPort;
}

function isLoopbackUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:'
      && !parsed.username
      && !parsed.password
      && (parsed.hostname === 'localhost'
        || parsed.hostname === '::1'
        || parsed.hostname === '[::1]'
        || /^127(?:\.\d{1,3}){3}$/.test(parsed.hostname));
  } catch {
    return false;
  }
}

export function parseSystemProxy(raw) {
  const endpoints = {};
  if (valueFor(raw, 'HTTPEnable') === '1') {
    const http = makeProxyUrl(valueFor(raw, 'HTTPProxy'), valueFor(raw, 'HTTPPort'));
    if (http && isLoopbackUrl(http)) endpoints.http = http;
  }
  if (valueFor(raw, 'HTTPSEnable') === '1') {
    const https = makeProxyUrl(valueFor(raw, 'HTTPSProxy'), valueFor(raw, 'HTTPSPort'));
    if (https && isLoopbackUrl(https)) endpoints.https = https;
  }
  return endpoints;
}

export function readSystemProxy(options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return {};
  try {
    const raw = options.raw ?? (options.execFileSync || execFileSync)('/usr/sbin/scutil', ['--proxy'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    return parseSystemProxy(raw);
  } catch {
    return {};
  }
}

export function proxyEnvironment(proxy = {}) {
  const http = proxy.http || proxy.https || '';
  const https = proxy.https || proxy.http || '';
  if (!http && !https) return {};
  return {
    HTTP_PROXY: http,
    HTTPS_PROXY: https,
    NO_PROXY: 'localhost,127.0.0.1,::1',
  };
}

export function systemProxyEnvironment(options = {}) {
  return proxyEnvironment(options.proxy || readSystemProxy(options));
}

export function mergeProxyEnvironment(baseEnvironment = process.env, proxy = systemProxyEnvironment()) {
  const environment = { ...baseEnvironment };
  for (const [key, value] of Object.entries(proxy || {})) {
    const normalized = key.toLowerCase();
    const alreadyDefined = Object.keys(environment).some((name) => name.toLowerCase() === normalized);
    if (!alreadyDefined) environment[key] = value;
  }
  return environment;
}
