import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  targetFromSelection,
  validateSelection,
} from '../antigravity-model-selection.mjs';
import {
  ANTIGRAVITY_BUILD_POLICY,
  ANTIGRAVITY_INSTANCE_POOL_SCOPE,
  ANTIGRAVITY_PURPOSES,
  antigravityPlatformSnapshot,
  antigravityPurposeDefaultSelection,
  normalizeAntigravityPurposes,
  resolveAntigravityPaths,
} from './antigravity-purpose-contract.mjs';
import { loadDeviceAgentCapabilities } from './device-agent-capabilities.mjs';

export {
  ANTIGRAVITY_BUILD_POLICY,
  ANTIGRAVITY_INSTANCE_POOL_SCOPE,
  ANTIGRAVITY_PURPOSES,
} from './antigravity-purpose-contract.mjs';

const PACKAGED_TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function requiredValue(tokens, index, option) {
  const value = tokens[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

function optionNameAndValue(token) {
  const separator = token.indexOf('=');
  if (separator === -1) return { name: token, value: null };
  return { name: token.slice(0, separator), value: token.slice(separator + 1) };
}

export function parseAntigravityArgs(argv) {
  const tokens = [...argv];
  const options = {
    action: 'help',
    purposes: [],
    apply: false,
    refreshRoutes: false,
    json: false,
    configRoot: '',
    instanceConfig: '',
    geminiPool: '',
    instanceScript: '',
    poolScript: '',
  };
  if (tokens.length && !tokens[0].startsWith('--')) options.action = tokens.shift();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const { name, value: inlineValue } = optionNameAndValue(token);
    if (name === '--purpose') {
      const value = inlineValue ?? requiredValue(tokens, index, name);
      if (inlineValue === null) index += 1;
      options.purposes.push(value);
    } else if (name === '--config-root') {
      options.configRoot = inlineValue ?? requiredValue(tokens, index, name);
      if (inlineValue === null) index += 1;
    } else if (name === '--instance-config') {
      options.instanceConfig = inlineValue ?? requiredValue(tokens, index, name);
      if (inlineValue === null) index += 1;
    } else if (name === '--gemini-pool') {
      options.geminiPool = inlineValue ?? requiredValue(tokens, index, name);
      if (inlineValue === null) index += 1;
    } else if (name === '--instance-script') {
      options.instanceScript = inlineValue ?? requiredValue(tokens, index, name);
      if (inlineValue === null) index += 1;
    } else if (name === '--pool-script') {
      options.poolScript = inlineValue ?? requiredValue(tokens, index, name);
      if (inlineValue === null) index += 1;
    } else if (['--apply', '--dry-run', '--refresh-routes', '--json', '--help', '-h'].includes(name)) {
      let value = inlineValue;
      if (value === null && ['true', 'false'].includes(tokens[index + 1])) value = tokens[++index];
      if (value !== null && value !== 'true' && value !== 'false') throw new Error(`${name} requires true or false`);
      const enabled = value === null || value === 'true';
      if (name === '--apply') options.apply = enabled;
      else if (name === '--dry-run') { if (enabled) options.apply = false; }
      else if (name === '--refresh-routes') options.refreshRoutes = enabled;
      else if (name === '--json') options.json = enabled;
      else if (enabled) options.action = 'help';
    } else throw new Error(`unknown antigravity option: ${token}`);
  }
  if (!['status', 'ensure', 'help'].includes(options.action)) {
    throw new Error(`unknown antigravity action: ${options.action}`);
  }
  return options;
}

function fileSnapshot(filePath) {
  try {
    const stat = fs.lstatSync(filePath);
    return {
      path: filePath,
      exists: true,
      regular: stat.isFile(),
      symlink: stat.isSymbolicLink(),
      mode: stat.mode & 0o777,
    };
  } catch {
    return { path: filePath, exists: false, regular: false, symlink: false, mode: null };
  }
}

function usableScript(file) {
  return file.exists && file.regular && !file.symlink;
}

function selectionSnapshot(selectionPath, purpose) {
  const file = fileSnapshot(selectionPath);
  if (!file.exists) {
    const selection = antigravityPurposeDefaultSelection(purpose);
    return {
      file,
      configured: false,
      valid: true,
      reason: 'purpose-selection-missing',
      selection,
      target: targetFromSelection(selection),
    };
  }
  if (!file.regular || file.symlink) {
    return { file, configured: true, valid: false, reason: 'purpose-selection-path-invalid', selection: null, target: null };
  }
  try {
    const selection = validateSelection(JSON.parse(fs.readFileSync(selectionPath, 'utf8')));
    return { file, configured: true, valid: true, reason: null, selection, target: targetFromSelection(selection) };
  } catch (error) {
    return { file, configured: true, valid: false, reason: error.message, selection: null, target: null };
  }
}

function parseLastJson(text) {
  const lines = String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).reverse();
  for (const line of lines) {
    try {
      const value = JSON.parse(line);
      if (value && typeof value === 'object') return value;
    } catch {
      // Ignore non-JSON progress text. No child output is forwarded by this manager.
    }
  }
  return null;
}

function invokeJson(scriptPath, args, dependencies = {}, timeoutMs = 30_000) {
  const spawn = dependencies.spawnSync || spawnSync;
  const result = spawn(dependencies.nodePath || process.execPath, [scriptPath, ...args], {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    shell: false,
    windowsHide: true,
  });
  const payload = parseLastJson(result.stdout);
  const ok = result.status === 0 && !result.signal && result.error?.code !== 'ETIMEDOUT'
    && payload && payload.ok !== false;
  return {
    ok: Boolean(ok),
    payload,
    reason: payload?.reason
      || (result.error?.code === 'ETIMEDOUT' ? 'child-timeout' : result.signal ? 'child-interrupted' : 'child-command-failed'),
  };
}

function purposeBlockers({ purpose, instanceFile, poolFile, selection, instanceInvocation, poolInvocation }) {
  const blockers = [];
  if (!instanceFile.exists) blockers.push('instance-metadata-missing');
  if (!poolFile.exists) blockers.push('authorized-route-pool-missing');
  if (!selection.configured) blockers.push('purpose-selection-missing');
  else if (!selection.valid) blockers.push(selection.reason || 'purpose-selection-invalid');
  if (instanceFile.exists && !instanceInvocation.ok) blockers.push(instanceInvocation.reason || 'instance-status-failed');
  if (instanceInvocation.ok && Number(instanceInvocation.payload.launchableRouteCount || 0) < 1) {
    blockers.push('no-launchable-account-route');
  }
  if (purpose === 'novel' && poolFile.exists) {
    if (!poolInvocation?.ok) blockers.push(poolInvocation?.reason || 'creative-pool-status-failed');
    else if (!(poolInvocation.payload.routes || [])
      .some(({ selectionState }) => ['ready', 'quota-recheck-due', 'silent-recheck-due'].includes(selectionState))) {
      blockers.push('no-available-creative-route');
    }
  }
  return [...new Set(blockers)];
}

function instancePoolPolicy(options, dependencies) {
  return loadDeviceAgentCapabilities({
    templateRoot: options.templateRoot || dependencies.templateRoot,
    agentCapabilities: options.agentCapabilities || dependencies.agentCapabilities,
  }).antigravityInstancePool || 'optional';
}

function purposeStatus(purpose, paths, common, dependencies) {
  const definition = ANTIGRAVITY_PURPOSES[purpose];
  const selectionPath = paths.selectionPath(purpose);
  const selection = selectionSnapshot(selectionPath, purpose);
  const instanceInvocation = common.instanceFile.exists && usableScript(common.instanceScriptFile)
    ? invokeJson(paths.instanceScript, [
      'status', '--config', paths.instanceConfig, '--selection', selectionPath,
    ], dependencies)
    : { ok: false, payload: null, reason: usableScript(common.instanceScriptFile) ? 'instance-metadata-missing' : 'instance-script-missing' };
  const poolInvocation = purpose === 'novel' && common.poolFile.exists && usableScript(common.poolScriptFile)
    ? invokeJson(paths.poolScript, [
      'status', '--config', paths.geminiPool, '--selection', selectionPath,
    ], dependencies)
    : null;
  const blockers = purposeBlockers({
    purpose,
    instanceFile: common.instanceFile,
    poolFile: common.poolFile,
    selection,
    instanceInvocation,
    poolInvocation,
  });
  const configured = common.instanceFile.exists && common.poolFile.exists && selection.configured && selection.valid;
  let state = 'not-configured';
  if (configured && blockers.length === 0) state = purpose === 'frontend' ? 'ready-for-live-preflight' : 'ready';
  else if (configured) state = 'blocked';
  return {
    id: definition.id,
    title: definition.title,
    constructionTrigger: ANTIGRAVITY_BUILD_POLICY,
    automaticConstruction: false,
    executionMode: definition.executionMode,
    routePolicy: definition.routePolicy,
    persistentAutomation: definition.persistentAutomation,
    configured,
    selectionConfigured: selection.configured,
    selectionValid: selection.valid,
    state,
    selectionPath,
    selection: selection.selection,
    target: selection.target,
    launchableRouteCount: Number(instanceInvocation.payload?.launchableRouteCount || 0),
    availablePoolRouteCount: purpose === 'novel'
      ? Number(poolInvocation?.payload?.admissibleRouteCount ?? poolInvocation?.payload?.availableRouteCount ?? 0)
      : null,
    blockers,
  };
}

export function inspectAntigravityInstances(options = {}, dependencies = {}) {
  const paths = resolveAntigravityPaths(options);
  const normalized = normalizeAntigravityPurposes(options.purposes || []);
  const instanceFile = fileSnapshot(paths.instanceConfig);
  const poolFile = fileSnapshot(paths.geminiPool);
  const instanceScriptFile = fileSnapshot(paths.instanceScript);
  const poolScriptFile = fileSnapshot(paths.poolScript);
  const common = { instanceFile, poolFile, instanceScriptFile, poolScriptFile };
  const purposes = normalized.purposes.map((purpose) => purposeStatus(purpose, paths, common, dependencies));
  const globalBlockers = [...normalized.issues];
  if (!usableScript(instanceScriptFile)) globalBlockers.push('instance-script-missing-or-invalid');
  if (!usableScript(poolScriptFile)) globalBlockers.push('pool-script-missing-or-invalid');
  const configuredCount = purposes.filter(({ configured }) => configured).length;
  const readyCount = purposes.filter(({ state }) => ['ready', 'ready-for-live-preflight'].includes(state)).length;
  const poolPolicy = instancePoolPolicy(options, dependencies);
  const unusedOnDevice = poolPolicy === 'unused';
  const status = unusedOnDevice
    ? 'unused'
    : globalBlockers.length
      ? 'blocked'
      : readyCount === purposes.length && purposes.length > 0
        ? 'ready'
        : configuredCount === 0
          ? 'not-configured'
          : 'partial';
  return {
    schemaVersion: 1,
    command: 'antigravity status',
    status,
    buildPolicy: ANTIGRAVITY_BUILD_POLICY,
    instancePoolScope: ANTIGRAVITY_INSTANCE_POOL_SCOPE,
    instancePoolPolicy: poolPolicy,
    automaticConstruction: false,
    configRoot: paths.configRoot,
    instanceConfigPath: paths.instanceConfig,
    sourcePoolPath: paths.geminiPool,
    platform: antigravityPlatformSnapshot(dependencies),
    purposes,
    blockers: unusedOnDevice ? [] : [...new Set(globalBlockers)],
  };
}

function ensureActions(selectedPurposes, paths, before, options) {
  const actions = [];
  const instanceExists = fs.existsSync(paths.instanceConfig);
  if (!instanceExists || options.refreshRoutes) {
    actions.push({
      id: options.refreshRoutes ? 'refresh-instance-route-metadata' : 'initialize-instance-route-metadata',
      path: paths.instanceConfig,
    });
  }
  for (const purpose of selectedPurposes) {
    const current = before.purposes.find((entry) => entry.id === purpose);
    if (!current?.selection || current.blockers.includes('purpose-selection-path-invalid')) continue;
    if (!fs.existsSync(paths.selectionPath(purpose))) {
      actions.push({ id: 'initialize-purpose-selection', purpose, path: paths.selectionPath(purpose) });
    }
  }
  return actions;
}

function ensureBlockers(selectedPurposes, paths, before, options, dependencies) {
  const blockers = [];
  if (instancePoolPolicy(options, dependencies) === 'unused') {
    blockers.push('antigravity-instance-pool-unused-on-device');
  }
  if (!selectedPurposes.length) blockers.push('ensure-requires-explicit-purpose');
  if (!usableScript(fileSnapshot(paths.instanceScript))) blockers.push('instance-script-missing-or-invalid');
  if (!usableScript(fileSnapshot(paths.poolScript))) blockers.push('pool-script-missing-or-invalid');
  if (!fs.existsSync(paths.geminiPool)) blockers.push('authorized-route-pool-missing');
  for (const purpose of selectedPurposes) {
    const current = before.purposes.find((entry) => entry.id === purpose);
    if (current?.selectionConfigured && !current.selectionValid) {
      blockers.push(`${purpose}-selection-requires-explicit-repair`);
    }
  }
  if (selectedPurposes.length
    && usableScript(fileSnapshot(paths.poolScript))
    && fs.existsSync(paths.geminiPool)) {
    const pool = invokeJson(paths.poolScript, [
      'status', '--config', paths.geminiPool,
      '--selection', paths.selectionPath(selectedPurposes[0]),
    ], dependencies);
    if (!pool.ok) blockers.push('authorized-route-pool-invalid');
    else if (!(pool.payload.routes || []).some(({ routeState }) => ['ready', 'preflight_blocked'].includes(routeState))) {
      blockers.push('explicitly-provisioned-route-required');
    }
  }
  if (options.refreshRoutes && !options.apply) {
    // Refresh remains a visible dry-run action; it is not a blocker.
  }
  return [...new Set([...before.blockers, ...blockers])];
}

function managedFingerprint(paths, purposes) {
  const files = [paths.instanceConfig, ...purposes.map((purpose) => paths.selectionPath(purpose))];
  return crypto.createHash('sha256').update(JSON.stringify(files.map((filePath) => {
    try {
      const stat = fs.lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink()) return [filePath, 'invalid'];
      return [filePath, stat.mode & 0o777, crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')];
    } catch {
      return [filePath, 'missing'];
    }
  }))).digest('hex');
}

function invokeOrThrow(scriptPath, args, dependencies, fallback) {
  const invocation = invokeJson(scriptPath, args, dependencies);
  if (!invocation.ok) throw new Error(invocation.reason || fallback);
  return invocation.payload;
}

export function ensureAntigravityInstances(options = {}, dependencies = {}) {
  for (const field of ['apply', 'refreshRoutes']) {
    if (options[field] !== undefined && typeof options[field] !== 'boolean') {
      throw new TypeError(`${field} must be a boolean`);
    }
  }
  const normalized = normalizeAntigravityPurposes(options.purposes || [], { requireExplicit: true });
  const paths = resolveAntigravityPaths(options);
  const beforeFingerprint = managedFingerprint(paths, normalized.purposes);
  const inspectionOptions = { ...options, purposes: normalized.purposes };
  const before = inspectAntigravityInstances(inspectionOptions, dependencies);
  const blockers = [...new Set([
    ...normalized.issues,
    ...ensureBlockers(normalized.purposes, paths, before, options, dependencies),
  ])];
  const actions = ensureActions(normalized.purposes, paths, before, options);
  const base = {
    schemaVersion: 1,
    command: 'antigravity ensure',
    buildPolicy: ANTIGRAVITY_BUILD_POLICY,
    automaticConstruction: false,
    apply: options.apply === true,
    purposes: normalized.purposes,
    actions,
    blockers,
    before,
  };
  if (blockers.length) return { ...base, status: 'blocked', changed: false, after: null };
  if (!options.apply) {
    return { ...base, status: actions.length ? 'planned' : 'current', changed: false, after: before };
  }
  if (!actions.length) return { ...base, status: 'current', changed: false, after: before };

  try {
    if (!fs.existsSync(paths.instanceConfig) || options.refreshRoutes) {
      const primaryPurpose = normalized.purposes[0];
      const args = [
        'init', '--config', paths.instanceConfig,
        '--gemini-pool', paths.geminiPool,
        '--selection', paths.selectionPath(primaryPurpose),
        '--apply',
      ];
      if (options.refreshRoutes) args.push('--force');
      invokeOrThrow(paths.instanceScript, args, dependencies, 'instance-initialization-failed');
    }
    for (const purpose of normalized.purposes) {
      const selectionPath = paths.selectionPath(purpose);
      const previous = before.purposes.find((entry) => entry.id === purpose);
      if (previous?.selectionConfigured && previous.selectionValid) continue;
      const definition = ANTIGRAVITY_PURPOSES[purpose];
      invokeOrThrow(paths.instanceScript, [
        'set-selection', '--config', paths.instanceConfig,
        '--selection', selectionPath,
        '--model', definition.defaultModel,
        '--effort', definition.defaultEffort,
        '--lock',
      ], dependencies, `${purpose}-selection-initialization-failed`);
    }
    const after = inspectAntigravityInstances(inspectionOptions, dependencies);
    const missing = after.purposes.filter(({ configured }) => !configured).map(({ id }) => id);
    if (missing.length) {
      return {
        ...base,
        status: 'blocked',
        changed: true,
        blockers: [`readback-not-configured:${missing.join(',')}`],
        after,
      };
    }
    return {
      ...base,
      status: 'applied',
      changed: managedFingerprint(paths, normalized.purposes) !== beforeFingerprint,
      after,
    };
  } catch (error) {
    return {
      ...base,
      status: 'blocked',
      changed: managedFingerprint(paths, normalized.purposes) !== beforeFingerprint,
      blockers: [error.message],
      after: inspectAntigravityInstances(inspectionOptions, dependencies),
    };
  }
}

export function antigravityHelpText() {
  return `devrules antigravity

Usage:
  devrules antigravity status [--purpose frontend|novel] [--config-root <dir>] [--json]
  devrules antigravity ensure --purpose frontend|novel [--purpose ...|--purpose all] [--refresh-routes] [--dry-run|--apply] [--config-root <dir>] [--json]

Status is read-only and never initializes files. Ensure is dry-run by default,
requires an explicit purpose, and only builds device-local metadata with
--apply. The instance pool is per-device: a device profile may mark it unused
without creating coverage debt. It never discovers accounts, logs in, copies
credentials, enables a persistent frontend executor, or performs a model call.`;
}

function renderResult(result) {
  if (result.command === 'antigravity status') {
    const lines = [
      `Antigravity instances: ${result.status}`,
      `Build policy: ${result.buildPolicy}`,
      `Instance pool: ${result.instancePoolScope || 'per-device'} (${result.instancePoolPolicy || 'optional'})`,
      `Platform: ${result.platform.id} (GUI launch: ${result.platform.guiLaunch ? 'available' : 'unavailable; inline session only'})`,
    ];
    if (result.status === 'unused') {
      lines.push('This device does not use an Antigravity instance pool; that mark is per-device and is not a coverage gap.');
    } else {
      for (const purpose of result.purposes) {
        lines.push(`- ${purpose.id}: ${purpose.state} (${purpose.target?.model || purpose.selection?.model || 'unselected'} / ${purpose.selection?.effort || 'unselected'})`);
        for (const blocker of purpose.blockers) lines.push(`  blocker: ${blocker}`);
      }
      for (const blocker of result.blockers) lines.push(`blocker: ${blocker}`);
    }
    return lines.join('\n');
  }
  const lines = [
    `Antigravity ensure: ${result.status}`,
    `Build policy: ${result.buildPolicy}`,
    `Purposes: ${result.purposes.join(', ') || '-'}`,
  ];
  for (const action of result.actions) lines.push(`- ${result.apply ? 'apply' : 'plan'} ${action.id}: ${action.path}`);
  for (const blocker of result.blockers) lines.push(`blocker: ${blocker}`);
  return lines.join('\n');
}

export async function runAntigravityInstanceCli(argv, io = {}, dependencies = {}) {
  const options = parseAntigravityArgs(argv);
  if (options.action === 'help') {
    io.stdout?.(`${antigravityHelpText()}\n`);
    return { exitCode: 0, result: null };
  }
  const resolved = {
    ...options,
    templateRoot: options.templateRoot || dependencies.templateRoot || PACKAGED_TEMPLATE_ROOT,
  };
  const result = resolved.action === 'status'
    ? inspectAntigravityInstances(resolved, dependencies)
    : ensureAntigravityInstances(resolved, dependencies);
  io.stdout?.(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${renderResult(result)}\n`);
  return { exitCode: result.status === 'blocked' ? 2 : 0, result };
}
