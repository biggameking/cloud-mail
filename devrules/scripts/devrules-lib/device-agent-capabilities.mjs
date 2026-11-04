import fs from 'node:fs';
import path from 'node:path';

import { currentDeviceId } from './device-identity.mjs';

export const AGENT_CAPABILITY_KEYS = Object.freeze([
  'cursorAgentCli',
  'pi',
  'antigravityInstancePool',
]);

export const AGENT_CAPABILITY_VALUES = Object.freeze(['required', 'optional', 'unused']);

export const AGENT_CAPABILITY_SURFACES = Object.freeze({
  cursorAgentCli: 'cursor',
  pi: 'pi',
});

export function normalizeAgentCapabilities(raw) {
  if (raw == null) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('agentCapabilities must be an object');
  }
  const capabilities = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!AGENT_CAPABILITY_KEYS.includes(key)) {
      throw new Error(`unsupported agentCapabilities key: ${key}`);
    }
    if (!AGENT_CAPABILITY_VALUES.includes(value)) {
      throw new Error(`unsupported agentCapabilities.${key} value: ${value}`);
    }
    capabilities[key] = value;
  }
  return capabilities;
}

export function requiredDailySurfacesFromCapabilities(capabilities = {}) {
  const surfaces = [];
  for (const [key, surface] of Object.entries(AGENT_CAPABILITY_SURFACES)) {
    if (capabilities[key] === 'required' && !surfaces.includes(surface)) surfaces.push(surface);
  }
  return surfaces;
}

function lookupKey(value) {
  return String(value || '').trim().toLowerCase();
}

export function readDeviceProfileForRuntime(templateRoot, runtimeId = currentDeviceId()) {
  const directory = path.join(templateRoot, 'registry', 'device-profile-records');
  if (!templateRoot || !fs.existsSync(directory)) return null;
  const wanted = lookupKey(runtimeId);
  const names = fs.readdirSync(directory).filter((name) => name.endsWith('.json')).sort();
  for (const name of names) {
    let record;
    try {
      record = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
    } catch {
      continue;
    }
    const profile = record?.deviceProfile;
    if (!profile || typeof profile !== 'object') continue;
    const identities = [
      profile.deviceId,
      profile.displayName,
      ...(Array.isArray(profile.aliases) ? profile.aliases : []),
      ...(Array.isArray(profile.runtimeDeviceIds) ? profile.runtimeDeviceIds : []),
    ];
    if (identities.some((candidate) => lookupKey(candidate) === wanted)) return profile;
  }
  return null;
}

export function loadDeviceAgentCapabilities(options = {}) {
  if (options.agentCapabilities) return normalizeAgentCapabilities(options.agentCapabilities);
  const templateRoot = options.templateRoot;
  if (!templateRoot) return {};
  const profile = options.deviceProfile || readDeviceProfileForRuntime(templateRoot, options.runtimeId);
  try {
    return normalizeAgentCapabilities(profile?.agentCapabilities);
  } catch {
    return {};
  }
}
