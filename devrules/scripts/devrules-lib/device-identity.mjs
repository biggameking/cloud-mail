import os from 'node:os';

export function normalizeDeviceId(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'unknown-device';
}

export function currentDeviceId(options = {}) {
  const env = options.env || process.env;
  const hostname = options.hostname || os.hostname;
  const raw = env.DEVRULES_DEVICE_ID || env.COMPUTERNAME || hostname() || 'unknown-device';
  return normalizeDeviceId(raw);
}
