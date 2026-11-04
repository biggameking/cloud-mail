import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { OrchestrationError, orchestrationDigest } from './orchestration/index.mjs';

export const PI_DIAGNOSTIC_MODEL_ROLES = Object.freeze({
  D1: 'fresh-diagnostic-scout',
  D2: 'fresh-diagnostic-adjudicator',
});

export const PI_DIAGNOSTIC_PROFILE_ENV = 'DEVRULES_PI_MODEL_PROFILE_PATH';
export const PI_DIAGNOSTIC_PROFILE_DEFAULT = path.join('.config', 'devrules', 'pi-model-profiles.json');

const PROFILE_KEYS = Object.freeze(Object.values(PI_DIAGNOSTIC_MODEL_ROLES));
const THINKING_LEVELS = new Set(['high', 'xhigh', 'max']);
const THINKING_RANK = Object.freeze({ high: 1, xhigh: 2, max: 3 });

function exactObject(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_INVALID', `${label} must be one object`);
  }
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_INVALID', `${label} contains unsupported field(s): ${unknown.sort().join(', ')}`);
  }
  return value;
}

function boundedString(value, label, maximum = 256) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_INVALID', `${label} must contain 1-${maximum} characters`);
  }
  return value.trim();
}

function normalizeProfile(value, role) {
  exactObject(value, ['provider', 'modelId', 'thinkingLevel'], `profiles.${role}`);
  const provider = boundedString(value.provider, `profiles.${role}.provider`, 128);
  const modelId = boundedString(value.modelId, `profiles.${role}.modelId`, 256);
  const thinkingLevel = boundedString(value.thinkingLevel, `profiles.${role}.thinkingLevel`, 16);
  if (!THINKING_LEVELS.has(thinkingLevel)) {
    throw new OrchestrationError(
      'ORCH_MODEL_PROFILE_INVALID',
      `profiles.${role}.thinkingLevel must be high, xhigh, or max`,
    );
  }
  return Object.freeze({ provider, modelId, thinkingLevel });
}

function normalizeConfig(value) {
  exactObject(value, ['schemaVersion', 'profiles'], 'Pi model profile config');
  if (value.schemaVersion !== 1) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_INVALID', 'Pi model profile config schemaVersion must be 1');
  }
  exactObject(value.profiles, PROFILE_KEYS, 'Pi model profile config.profiles');
  for (const role of PROFILE_KEYS) {
    if (!Object.hasOwn(value.profiles, role)) {
      throw new OrchestrationError('ORCH_MODEL_PROFILE_MISSING', `Pi model profile config is missing ${role}`);
    }
  }
  const profiles = Object.fromEntries(PROFILE_KEYS.map((role) => [role, normalizeProfile(value.profiles[role], role)]));
  const scout = profiles[PI_DIAGNOSTIC_MODEL_ROLES.D1];
  const adjudicator = profiles[PI_DIAGNOSTIC_MODEL_ROLES.D2];
  const sameModel = scout.provider === adjudicator.provider && scout.modelId === adjudicator.modelId;
  if (sameModel && THINKING_RANK[adjudicator.thinkingLevel] <= THINKING_RANK[scout.thinkingLevel]) {
    throw new OrchestrationError(
      'ORCH_MODEL_PROFILE_INVALID',
      'diagnostic adjudicator must use a different model or a strictly higher thinking level than the scout',
    );
  }
  return Object.freeze({ schemaVersion: 1, profiles: Object.freeze(profiles) });
}

async function lstatOrNull(target) {
  return fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
}

export function diagnosticProfilePath(options = {}) {
  const configured = options.profilePath || process.env[PI_DIAGNOSTIC_PROFILE_ENV];
  return path.resolve(configured || path.join(options.homeDir || os.homedir(), PI_DIAGNOSTIC_PROFILE_DEFAULT));
}

export async function loadPiDiagnosticModelProfiles(options = {}) {
  const profilePath = diagnosticProfilePath(options);
  const stat = await lstatOrNull(profilePath);
  if (!stat) {
    throw new OrchestrationError(
      'ORCH_MODEL_PROFILE_MISSING',
      `device-local Pi model profile config is missing; create it from hooks/pi-model-profiles.local.example.json`,
      { source: 'device-local-file' },
    );
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_UNSAFE', 'device-local Pi model profile config must be a regular non-symlink file');
  }
  if (stat.size > 64 * 1024) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_INVALID', 'device-local Pi model profile config exceeds 65536 bytes');
  }
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(profilePath, 'utf8'));
  } catch (error) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_INVALID', `device-local Pi model profile config is not valid JSON: ${error.message}`);
  }
  const config = normalizeConfig(parsed);
  return Object.freeze({
    config,
    source: 'device-local-file',
    configDigest: orchestrationDigest(config),
  });
}

function normalizeCustomResolution(value, role) {
  if (!value || typeof value !== 'object' || !value.model) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_INVALID', `custom model profile resolver returned no model for ${role}`);
  }
  const thinkingLevel = boundedString(value.thinkingLevel, `${role}.thinkingLevel`, 16);
  if (!THINKING_LEVELS.has(thinkingLevel)) {
    throw new OrchestrationError('ORCH_MODEL_PROFILE_INVALID', `${role}.thinkingLevel must be high, xhigh, or max`);
  }
  const provider = boundedString(value.model.provider, `${role}.model.provider`, 128);
  const modelId = boundedString(value.model.id, `${role}.model.id`, 256);
  return Object.freeze({
    model: value.model,
    thinkingLevel,
    receipt: Object.freeze({
      semanticRole: role,
      thinkingLevel,
      modelIdentityDigest: orchestrationDigest({ provider, modelId }),
      configDigest: value.configDigest || orchestrationDigest({ source: 'custom-resolver', role, provider, modelId, thinkingLevel }),
      source: value.source || 'device-local-resolver',
    }),
  });
}

export async function resolvePiDiagnosticModelProfile(ctx, stage, options = {}) {
  const role = PI_DIAGNOSTIC_MODEL_ROLES[stage];
  if (!role) throw new OrchestrationError('ORCH_DIAGNOSTIC_STAGE_INVALID', `unsupported clean-room diagnostic stage: ${stage}`);
  if (typeof options.profileResolver === 'function') {
    return normalizeCustomResolution(await options.profileResolver({ ctx, stage, role }), role);
  }
  const loaded = await loadPiDiagnosticModelProfiles(options);
  const profile = loaded.config.profiles[role];
  const model = ctx?.modelRegistry?.find?.(profile.provider, profile.modelId);
  if (!model) {
    throw new OrchestrationError(
      'ORCH_MODEL_PROFILE_UNAVAILABLE',
      `device-local model mapped to ${role} is not present in the active Pi model registry`,
      { semanticRole: role, modelIdentityDigest: orchestrationDigest({ provider: profile.provider, modelId: profile.modelId }) },
    );
  }
  return Object.freeze({
    model,
    thinkingLevel: profile.thinkingLevel,
    receipt: Object.freeze({
      semanticRole: role,
      thinkingLevel: profile.thinkingLevel,
      modelIdentityDigest: orchestrationDigest({ provider: profile.provider, modelId: profile.modelId }),
      configDigest: loaded.configDigest,
      source: loaded.source,
    }),
  });
}
