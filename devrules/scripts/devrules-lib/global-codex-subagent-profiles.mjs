import fs from 'node:fs/promises';
import path from 'node:path';

import {
  deviceBaselinePaths,
  readPrivateJson,
  writePrivateJson,
} from './device-baseline-storage.mjs';
import { atomicWriteFile } from './safe-files.mjs';

const MANIFEST_PATH = path.join('templates', 'devrules', 'codex-subagent-profiles.json');
const STATE_PATH = path.join('.devrules', 'codex-subagent-profiles.json');
const DEVICE_POLICY_FILE = 'codex-subagent-context.json';
const BASE_KEYS = Object.freeze(['model', 'model_reasoning_effort']);
const CONTEXT_KEYS = Object.freeze([
  'model_context_window',
  'model_auto_compact_token_limit',
  'model_auto_compact_token_limit_scope',
]);
const MANAGED_KEYS = Object.freeze([...BASE_KEYS, ...CONTEXT_KEYS]);
const CONTEXT_MODES = new Set(['extended', 'model-default']);

async function pathKind(target) {
  try {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink()) return 'symlink';
    if (stat.isFile()) return 'file';
    return 'other';
  } catch (error) {
    if (error?.code === 'ENOENT') return 'missing';
    throw error;
  }
}

async function readJson(target, { required = false } = {}) {
  try {
    return JSON.parse(await fs.readFile(target, 'utf8'));
  } catch (error) {
    if (!required && error?.code === 'ENOENT') return null;
    throw new Error(`Cannot read valid JSON from ${target}: ${error.message}`);
  }
}

function pickValues(values, keys) {
  return Object.fromEntries(keys
    .filter((key) => Object.hasOwn(values || {}, key))
    .map((key) => [key, values[key]]));
}

function sameValues(left, right, keys = Object.keys(right || {})) {
  return keys.every((key) => Object.hasOwn(left || {}, key) && left[key] === right[key]);
}

function hasAnyValues(values, keys) {
  return keys.some((key) => Object.hasOwn(values || {}, key));
}

function desiredBaseValues(manifest, profile) {
  return {
    model: manifest.model,
    model_reasoning_effort: profile.reasoningEffort,
  };
}

function desiredContextValues(manifest) {
  const extended = manifest.contextPolicy.extended;
  return {
    model_context_window: extended.modelContextWindow,
    model_auto_compact_token_limit: extended.modelAutoCompactTokenLimit,
    model_auto_compact_token_limit_scope: extended.modelAutoCompactTokenLimitScope,
  };
}

function tomlLiteral(value) {
  return typeof value === 'number' ? String(value) : JSON.stringify(value);
}

function parseTomlLiteral(raw) {
  const value = raw.trim();
  if (/^-?\d+$/.test(value)) return Number(value);
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1);
  return value;
}

function tripleQuoteTransitions(line) {
  return (line.match(/(?<!\\)(?:"""|''')/g) || []).length;
}

export function readTopLevelTomlValues(text) {
  const values = {};
  let inMultiline = false;
  let inTable = false;
  for (const line of text.split(/\r?\n/)) {
    const transitionCount = tripleQuoteTransitions(line);
    if (!inMultiline) {
      if (/^\s*\[/.test(line)) inTable = true;
      if (!inTable) {
        const assignment = line.match(/^\s*([A-Za-z0-9_-]+)\s*=\s*(.*?)\s*(?:#.*)?$/);
        if (assignment && MANAGED_KEYS.includes(assignment[1])) {
          values[assignment[1]] = parseTomlLiteral(assignment[2]);
        }
      }
    }
    if (transitionCount % 2 === 1) inMultiline = !inMultiline;
  }
  return values;
}

export function updateTopLevelTomlValues(text, values, { removeKeys = [] } = {}) {
  const setKeys = new Set(Object.keys(values).filter((key) => MANAGED_KEYS.includes(key)));
  const removal = new Set(removeKeys.filter((key) => MANAGED_KEYS.includes(key) && !setKeys.has(key)));
  const lines = text.split(/\r?\n/);
  const nextLines = [];
  const seen = new Set();
  let inMultiline = false;
  let inTable = false;
  for (const line of lines) {
    const transitionCount = tripleQuoteTransitions(line);
    let handled = false;
    if (!inMultiline) {
      if (/^\s*\[/.test(line)) inTable = true;
      if (!inTable) {
        const assignment = line.match(/^\s*([A-Za-z0-9_-]+)\s*=/);
        if (assignment && setKeys.has(assignment[1])) {
          nextLines.push(`${assignment[1]} = ${tomlLiteral(values[assignment[1]])}`);
          seen.add(assignment[1]);
          handled = true;
        } else if (assignment && removal.has(assignment[1])) {
          handled = true;
        }
      }
    }
    if (!handled) nextLines.push(line);
    if (transitionCount % 2 === 1) inMultiline = !inMultiline;
  }
  const missing = [...setKeys].filter((key) => !seen.has(key));
  if (missing.length > 0) {
    const boundaries = [
      nextLines.findIndex((line) => /^\s*\[/.test(line)),
      nextLines.findIndex((line) => /^\s*developer_instructions\s*=/.test(line)),
    ].filter((index) => index >= 0);
    const insertionIndex = boundaries.length > 0 ? Math.min(...boundaries) : nextLines.length;
    nextLines.splice(insertionIndex, 0, ...missing.map((key) => `${key} = ${tomlLiteral(values[key])}`));
  }
  return nextLines.join('\n');
}

function validateManifest(manifest, manifestPath) {
  const extended = manifest?.contextPolicy?.extended;
  if (manifest?.schemaVersion !== 2 || !Array.isArray(manifest.profiles)) {
    throw new Error(`Unsupported Codex subagent profile manifest: ${manifestPath}`);
  }
  if (manifest.contextPolicy.defaultMode !== 'model-default'
    || manifest.contextPolicy.extendedMode !== 'extended') {
    throw new Error(`Invalid Codex subagent context modes in ${manifestPath}`);
  }
  if (!Number.isSafeInteger(extended?.modelContextWindow)
    || !Number.isSafeInteger(extended?.modelAutoCompactTokenLimit)) {
    throw new Error(`Invalid Luna context limits in ${manifestPath}`);
  }
  if (extended.modelAutoCompactTokenLimit >= Math.floor(extended.modelContextWindow * 0.95)) {
    throw new Error(`Luna auto-compaction limit must preserve headroom below the effective context window in ${manifestPath}`);
  }
  if (extended.modelAutoCompactTokenLimitScope !== 'total') {
    throw new Error(`Unsupported Luna auto-compaction scope in ${manifestPath}`);
  }
  return manifest;
}

async function loadManifest(templateRoot) {
  const manifestPath = path.join(templateRoot, MANIFEST_PATH);
  return validateManifest(await readJson(manifestPath, { required: true }), manifestPath);
}

function devicePolicyPaths(options = {}) {
  const paths = deviceBaselinePaths(options);
  return { ...paths, policyPath: path.join(paths.root, DEVICE_POLICY_FILE) };
}

function validateDevicePolicy(value, paths) {
  if (value?.schemaVersion !== 1
    || value.deviceId !== paths.deviceId
    || !CONTEXT_MODES.has(value.mode)
    || value.source !== 'user-explicit') {
    throw new Error(`Unsupported Codex subagent context policy: ${paths.policyPath}`);
  }
  return value;
}

export async function readCodexSubagentContextPolicy(options = {}) {
  const paths = devicePolicyPaths(options);
  const kind = await pathKind(paths.policyPath);
  if (kind === 'missing') {
    return {
      schemaVersion: 1,
      status: 'implicit',
      explicit: false,
      mode: 'model-default',
      deviceId: paths.deviceId,
      path: paths.policyPath,
      permissions: null,
    };
  }
  if (kind !== 'file') throw new Error(`Refusing unsafe Codex context policy path: ${paths.policyPath} is ${kind}`);
  const value = validateDevicePolicy(await readPrivateJson(paths.policyPath), paths);
  const permissions = paths.platform === 'win32'
    ? null
    : (await fs.stat(paths.policyPath)).mode & 0o777;
  return { ...value, status: 'explicit', explicit: true, path: paths.policyPath, permissions };
}

export async function setCodexSubagentContextPolicy(mode, options = {}) {
  if (!CONTEXT_MODES.has(mode)) throw new Error(`Unsupported Codex subagent context mode: ${mode}`);
  const paths = devicePolicyPaths(options);
  const value = {
    schemaVersion: 1,
    deviceId: paths.deviceId,
    mode,
    source: 'user-explicit',
    updatedAt: new Date().toISOString(),
  };
  if (options.apply) {
    const kind = await pathKind(paths.policyPath);
    if (!['missing', 'file'].includes(kind)) {
      throw new Error(`Refusing unsafe Codex context policy path: ${paths.policyPath} is ${kind}`);
    }
    await writePrivateJson(paths.policyPath, value);
    return await readCodexSubagentContextPolicy(options);
  }
  return { ...value, status: 'planned', explicit: true, path: paths.policyPath, permissions: null };
}

async function modelCapability(codexHome, manifest, contextPolicy) {
  const cachePath = path.join(codexHome, 'models_cache.json');
  const cache = await readJson(cachePath);
  const model = cache?.models?.find?.((candidate) => candidate?.slug === manifest.model);
  const efforts = new Set((model?.supported_reasoning_levels || []).map((item) => item?.effort));
  const expectedEfforts = new Set(manifest.profiles.map((profile) => profile.reasoningEffort));
  const extended = manifest.contextPolicy.extended;
  const contextSupported = Number(model?.max_context_window || model?.context_window || 0) >= extended.modelContextWindow;
  const effortSupported = [...expectedEfforts].every((effort) => efforts.has(effort));
  const baseOk = Boolean(model) && effortSupported;
  const contextOk = contextPolicy.mode !== 'extended' || contextSupported;
  return {
    ok: baseOk && contextOk,
    baseOk,
    contextOk,
    contextSupported,
    cachePath,
    model,
    detail: !model
      ? `${manifest.model} is absent from ${cachePath}`
      : !effortSupported
        ? `${manifest.model} does not advertise every requested reasoning effort`
        : contextPolicy.mode === 'extended' && !contextSupported
          ? `${manifest.model} supports at most ${model.max_context_window || model.context_window || 0} tokens`
          : contextPolicy.mode === 'extended'
            ? `${manifest.model} supports the device-selected ${extended.modelContextWindow}-token context and requested efforts`
            : `${manifest.model} supports the requested efforts; context uses model defaults on this device`,
  };
}

function normalizeState(value, statePath) {
  if (!value) return { schemaVersion: 2, profiles: {} };
  if (![1, 2].includes(value.schemaVersion) || !value.profiles || typeof value.profiles !== 'object') {
    throw new Error(`Unsupported Codex subagent profile state: ${statePath}`);
  }
  if (value.schemaVersion === 2) return value;
  return {
    schemaVersion: 2,
    profiles: Object.fromEntries(Object.entries(value.profiles).map(([name, profile]) => {
      const values = profile?.values || {};
      const normalized = { path: profile?.path, baseValues: pickValues(values, BASE_KEYS) };
      if (CONTEXT_KEYS.every((key) => Object.hasOwn(values, key))) {
        normalized.contextValues = pickValues(values, CONTEXT_KEYS);
      }
      return [name, normalized];
    })),
  };
}

async function loadState(codexHome) {
  const statePath = path.join(codexHome, STATE_PATH);
  const kind = await pathKind(statePath);
  if (kind === 'missing') return { statePath, state: normalizeState(null, statePath), exists: false };
  if (kind !== 'file') throw new Error(`Refusing to replace non-file Codex subagent profile state: ${statePath}`);
  return {
    statePath,
    state: normalizeState(await readJson(statePath, { required: true }), statePath),
    exists: true,
  };
}

function combineStatus(baseStatus, contextStatus, changed) {
  if (baseStatus === 'user-custom-preserved') return baseStatus;
  if (changed && contextStatus === 'model-default-planned') return 'context-default-planned';
  if (changed) return 'upgrade-planned';
  if (contextStatus === 'user-custom-preserved') return contextStatus;
  return 'current';
}

export async function planCodexSubagentProfiles(templateRoot, codexHome, actions, options = {}) {
  const manifest = await loadManifest(templateRoot);
  const contextPolicy = await readCodexSubagentContextPolicy(options);
  const capability = await modelCapability(codexHome, manifest, contextPolicy);
  const { statePath, state, exists: stateExists } = await loadState(codexHome);
  const nextState = { schemaVersion: 2, profiles: { ...state.profiles } };
  const results = [];
  if (!capability.baseOk) return { capability, contextPolicy, results, statePath };

  for (const profile of manifest.profiles) {
    const profilePath = path.join(codexHome, 'agents', `${profile.name}.toml`);
    const kind = await pathKind(profilePath);
    if (kind === 'missing') {
      delete nextState.profiles[profile.name];
      results.push({ name: profile.name, status: 'not-installed', path: profilePath });
      continue;
    }
    if (kind !== 'file') {
      results.push({ name: profile.name, status: 'unsafe-path-preserved', path: profilePath });
      continue;
    }

    const currentText = await fs.readFile(profilePath, 'utf8');
    const currentValues = readTopLevelTomlValues(currentText);
    const desiredBase = desiredBaseValues(manifest, profile);
    const desiredContext = desiredContextValues(manifest);
    const previous = state.profiles?.[profile.name] || {};
    const previousBase = previous.baseValues;
    const previousContext = previous.contextValues;
    let nextText = currentText;
    let baseStatus = 'current';
    let contextStatus = 'model-default';

    if (sameValues(currentValues, desiredBase, BASE_KEYS)) {
      baseStatus = 'current';
    } else if (previousBase && sameValues(currentValues, previousBase, BASE_KEYS)) {
      nextText = updateTopLevelTomlValues(nextText, desiredBase);
      baseStatus = 'upgrade-planned';
    } else {
      delete nextState.profiles[profile.name];
      results.push({
        name: profile.name,
        status: 'user-custom-preserved',
        baseStatus: 'user-custom-preserved',
        contextStatus: 'not-managed',
        path: profilePath,
      });
      continue;
    }

    const explicitExtended = contextPolicy.explicit && contextPolicy.mode === 'extended';
    const explicitDefault = contextPolicy.explicit && contextPolicy.mode === 'model-default';
    if (explicitExtended && capability.contextOk) {
      if (!sameValues(currentValues, desiredContext, CONTEXT_KEYS)) {
        nextText = updateTopLevelTomlValues(nextText, desiredContext);
        contextStatus = 'extended-planned';
      } else {
        contextStatus = 'extended';
      }
    } else if (explicitExtended) {
      contextStatus = 'extended-capability-deferred';
    } else if (explicitDefault) {
      if (hasAnyValues(currentValues, CONTEXT_KEYS)) {
        nextText = updateTopLevelTomlValues(nextText, {}, { removeKeys: CONTEXT_KEYS });
        contextStatus = 'model-default-planned';
      }
    } else if (previousContext && sameValues(currentValues, previousContext, CONTEXT_KEYS)) {
      nextText = updateTopLevelTomlValues(nextText, {}, { removeKeys: CONTEXT_KEYS });
      contextStatus = 'model-default-planned';
    } else if (hasAnyValues(currentValues, CONTEXT_KEYS)) {
      contextStatus = 'user-custom-preserved';
    }

    const nextProfileState = { path: profilePath, baseValues: desiredBase };
    if (contextPolicy.mode === 'extended' && contextStatus !== 'extended-capability-deferred') {
      nextProfileState.contextValues = desiredContext;
    }
    nextState.profiles[profile.name] = nextProfileState;
    const changed = nextText !== currentText;
    if (changed) actions.push({ kind: 'update', path: profilePath, content: nextText });
    results.push({
      name: profile.name,
      status: combineStatus(baseStatus, contextStatus, changed),
      baseStatus,
      contextStatus,
      path: profilePath,
    });
  }

  const nextStateText = `${JSON.stringify(nextState, null, 2)}\n`;
  const currentStateText = stateExists ? await fs.readFile(statePath, 'utf8') : '';
  if (currentStateText !== nextStateText) {
    actions.push({ kind: stateExists ? 'update' : 'create', path: statePath, content: nextStateText });
  }
  return { capability, contextPolicy, results, statePath };
}

export async function auditCodexSubagentProfiles(templateRoot, codexHome, options = {}) {
  const manifest = await loadManifest(templateRoot);
  const contextPolicy = await readCodexSubagentContextPolicy(options);
  const capability = await modelCapability(codexHome, manifest, contextPolicy);
  const { state } = await loadState(codexHome);
  const installedProfiles = [];
  for (const profile of manifest.profiles) {
    const profilePath = path.join(codexHome, 'agents', `${profile.name}.toml`);
    if (await pathKind(profilePath) !== 'missing') installedProfiles.push(profile.name);
  }
  const policyPermissionsOk = contextPolicy.permissions === null || contextPolicy.permissions === 0o600;
  const checks = [{
    name: 'codex-subagent-context-policy',
    ok: policyPermissionsOk,
    detail: contextPolicy.explicit
      ? `${contextPolicy.deviceId}: explicit ${contextPolicy.mode} (${contextPolicy.path})`
      : `${contextPolicy.deviceId}: implicit model-default; no long-context opt-in`,
  }, {
    name: 'codex-subagent-luna-capability',
    ok: true,
    detail: installedProfiles.length === 0
      ? 'No managed Luna subagent profiles are installed on this device'
      : capability.ok ? capability.detail : `Deferred without blocking other release assets: ${capability.detail}`,
  }];
  for (const profile of manifest.profiles) {
    const profilePath = path.join(codexHome, 'agents', `${profile.name}.toml`);
    const kind = await pathKind(profilePath);
    if (kind === 'missing') continue;
    if (kind !== 'file') {
      checks.push({ name: `codex-subagent-profile-${profile.name}`, ok: false, detail: `${profilePath} is ${kind}; preserved` });
      continue;
    }
    const values = readTopLevelTomlValues(await fs.readFile(profilePath, 'utf8'));
    const desiredBase = desiredBaseValues(manifest, profile);
    const desiredContext = desiredContextValues(manifest);
    const previous = state.profiles?.[profile.name] || {};
    const baseCurrent = sameValues(values, desiredBase, BASE_KEYS);
    const baseUpgradePending = !baseCurrent && previous.baseValues
      && sameValues(values, previous.baseValues, BASE_KEYS);
    const baseCustom = !baseCurrent && !baseUpgradePending;
    let contextCurrent = true;
    let contextDetail = 'model-default';
    if (!baseCustom && contextPolicy.explicit && contextPolicy.mode === 'extended' && capability.contextOk) {
      contextCurrent = sameValues(values, desiredContext, CONTEXT_KEYS);
      contextDetail = contextCurrent ? 'extended context current' : 'extended context convergence pending';
    } else if (!baseCustom && contextPolicy.explicit && contextPolicy.mode === 'model-default') {
      contextCurrent = !hasAnyValues(values, CONTEXT_KEYS);
      contextDetail = contextCurrent ? 'model defaults current' : 'model-default convergence pending';
    } else if (!baseCustom && !contextPolicy.explicit && previous.contextValues
      && sameValues(values, previous.contextValues, CONTEXT_KEYS)) {
      contextCurrent = false;
      contextDetail = 'implicit model-default migration pending';
    } else if (!baseCustom && hasAnyValues(values, CONTEXT_KEYS)) {
      contextDetail = 'user context values preserved';
    }
    const current = !baseUpgradePending && contextCurrent;
    checks.push({
      name: `codex-subagent-profile-${profile.name}`,
      ok: current,
      detail: baseCustom
        ? `${profilePath}: user custom model/effort preserved; devrules does not claim ownership`
        : baseUpgradePending
          ? `${profilePath}: a devrules-managed model/effort upgrade is pending`
          : `${profilePath}: ${desiredBase.model}, ${desiredBase.model_reasoning_effort}; ${contextDetail}`,
    });
  }
  return checks;
}

export async function applyCodexSubagentProfiles(templateRoot, codexHome, options = {}) {
  const { apply = false, ...deviceOptions } = options;
  const actions = [];
  const plan = await planCodexSubagentProfiles(templateRoot, codexHome, actions, deviceOptions);
  if (apply) {
    for (const action of actions) await atomicWriteFile(action.path, action.content);
  }
  const checks = apply ? await auditCodexSubagentProfiles(templateRoot, codexHome, deviceOptions) : [];
  return {
    schemaVersion: 2,
    status: apply ? (checks.every(({ ok }) => ok) ? 'pass' : 'fail') : 'dry-run',
    applied: apply,
    codexHome,
    contextPolicy: plan.contextPolicy,
    capability: plan.capability,
    profiles: plan.results,
    actions: actions.map(({ content, ...action }) => action),
    checks,
  };
}
