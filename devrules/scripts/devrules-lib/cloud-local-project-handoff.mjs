import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  SCHEMA_VERSION, INPUT_RECORD_TYPE, normalizeRemoteUrl, normalizeRepository, validateInputShape, readInputFile,
} from './cloud-local-handoff-contract.mjs';
import {
  resolveDeviceContext,
  isWithin,
  inspectGitRepository,
  collectCandidates,
  chooseCandidate,
  validateSource,
  publicCandidates,
} from './cloud-local-handoff-discovery.mjs';
import { validateHandoffStateRoot, writeHandoffReceipt } from './cloud-local-handoff-state.mjs';

const execFileAsync = promisify(execFile);
const RECEIPT_RECORD_TYPE = 'devrules-cloud-local-project-handoff';
const DEFAULT_CLONE_TIMEOUT_MS = 120_000;

export async function resolveCloudLocalProject(input, options = {}) {
  const handoff = validateInputShape(input);
  const context = await resolveDeviceContext(options);
  const candidates = await collectCandidates(context);
  const selected = chooseCandidate(candidates, handoff);
  const source = await validateSource(handoff);
  const result = {
    schemaVersion: SCHEMA_VERSION,
    recordType: RECEIPT_RECORD_TYPE,
    command: 'resolve',
    status: selected.status,
    device: {
      runtimeDeviceId: context.runtimeDeviceId,
      logicalDeviceId: context.logicalDeviceId,
    },
    project: {
      repository: handoff.repository,
      projectName: handoff.projectName || null,
    },
    workspaceRoots: context.rootStatuses,
    preferredWorkspaceRoot: context.preferredRoot || null,
    resolution: {
      method: selected.method,
      localPath: selected.candidate?.path || null,
      candidates: publicCandidates(selected.candidates),
      examinedRepositoryCount: candidates.length,
    },
    source: {
      available: source.available,
      kind: source.kind || null,
      repository: source.repository || null,
      reason: source.reason || null,
    },
    nextAction: selected.status === 'matched'
      ? 'run-local-agent-in-matched-repository'
      : selected.status === 'ambiguous'
        ? 'resolve-local-project-ambiguity'
        : source.available && context.preferredRoot
          ? 'run-cloud-local-project-plan'
          : 'provide-source-and-available-registered-workspace',
    privacy: {
      devicePrivate: true,
      secretsStored: false,
      rawCloudPayloadStored: false,
    },
  };
  return result;
}

export async function planCloudLocalProject(input, options = {}) {
  const handoff = validateInputShape(input);
  const resolved = await resolveCloudLocalProject(handoff, options);
  if (resolved.status === 'matched') {
    return {
      ...resolved,
      command: 'plan',
      plan: { action: 'reuse', localPath: resolved.resolution.localPath, materialize: false },
    };
  }
  if (resolved.status === 'ambiguous') {
    return { ...resolved, command: 'plan', status: 'ambiguous', plan: null };
  }
  if (!resolved.source.available) {
    return { ...resolved, command: 'plan', status: 'blocked', plan: null, blockReason: resolved.source.reason };
  }
  if (!resolved.preferredWorkspaceRoot) {
    return { ...resolved, command: 'plan', status: 'blocked', plan: null, blockReason: 'no-available-registered-workspace-root' };
  }
  const destination = path.join(resolved.preferredWorkspaceRoot, handoff.destinationName);
  if (!isWithin(resolved.preferredWorkspaceRoot, destination)) {
    return { ...resolved, command: 'plan', status: 'blocked', plan: null, blockReason: 'destination-escapes-workspace-root' };
  }
  if (handoff.sourcePath && (destination === path.resolve(handoff.sourcePath)
    || isWithin(handoff.sourcePath, destination) || isWithin(destination, handoff.sourcePath))) {
    return { ...resolved, command: 'plan', status: 'blocked', plan: null, blockReason: 'source-and-destination-overlap' };
  }
  const existing = await fs.lstat(destination).catch((error) => error?.code === 'ENOENT' ? null : { code: error?.code || 'unavailable' });
  if (existing) {
    return {
      ...resolved,
      command: 'plan',
      status: 'blocked',
      plan: null,
      blockReason: existing.isSymbolicLink?.() ? 'destination-is-symbolic-link' : 'destination-already-exists',
      destination,
    };
  }
  return {
    ...resolved,
    command: 'plan',
    status: 'ready',
    destination,
    plan: {
      action: 'materialize',
      method: resolved.source.kind === 'local-path' ? 'git-clone-local' : 'git-clone-remote',
      sourceKind: resolved.source.kind,
      destination,
      repository: handoff.repository,
      overwrite: false,
      requiresApply: true,
    },
  };
}

async function cloneInto(plan, handoff, options) {
  const destination = plan.destination;
  const source = handoff.sourcePath || handoff.remoteUrl;
  const sourceMetadata = handoff.sourcePath ? await inspectGitRepository(handoff.sourcePath) : null;
  const normalizedSourceUrl = handoff.remoteUrl || sourceMetadata?.remoteUrl || '';
  const args = handoff.sourcePath
    ? ['clone', '--no-local', '--', source, destination]
    : ['clone', '--', source, destination];
  let created = false;
  try {
    await fs.mkdir(destination);
    created = true;
    await execFileAsync('git', args, {
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: Number(options.cloneTimeoutMs) || DEFAULT_CLONE_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
    });
    if (normalizedSourceUrl) {
      await execFileAsync('git', ['-C', destination, 'remote', 'set-url', 'origin', normalizedSourceUrl], {
        timeout: 5_000,
        maxBuffer: 16 * 1024,
      });
    }
    const checked = await inspectGitRepository(destination);
    if (!checked || (checked.repository && checked.repository !== handoff.repository)) {
      throw new Error('materialized repository identity could not be verified');
    }
    return { status: 'materialized', localPath: checked.path };
  } catch (error) {
    if (created) {
      await fs.rm(destination, { recursive: true, force: true });
    }
    return {
      status: 'materialization-failed',
      reason: 'git-clone-failed',
      exitCode: Number.isInteger(error?.code) ? error.code : Number.isInteger(error?.status) ? error.status : null,
    };
  }
}

export async function applyCloudLocalProject(input, options = {}) {
  if (options.apply !== true) throw new Error('cloud-local project materialization requires --apply');
  const handoff = validateInputShape(input);
  const plan = await planCloudLocalProject(handoff, options);
  if (plan.status === 'ambiguous' || plan.status === 'blocked') return { ...plan, command: 'apply', applied: false };
  const receiptOptions = {
    ...options,
    stateRoot: await validateHandoffStateRoot(options, {
      repositoryPath: plan.plan.action === 'materialize' ? plan.destination : plan.resolution.localPath,
    }),
  };
  let localPath = plan.resolution.localPath;
  let materialization = null;
  if (plan.plan.action === 'materialize') {
    const result = await cloneInto(plan, handoff, options);
    if (result.status !== 'materialized') return { ...plan, command: 'apply', status: result.status, applied: false, blockReason: result.reason };
    localPath = result.localPath;
    materialization = { method: plan.plan.method, sourceKind: plan.plan.sourceKind, destination: localPath };
  }
  const receipt = {
    ...plan,
    schemaVersion: SCHEMA_VERSION,
    recordType: RECEIPT_RECORD_TYPE,
    command: 'apply',
    status: plan.plan.action === 'reuse' ? 'matched' : 'materialized',
    applied: true,
    observedAt: new Date().toISOString(),
    resolution: { ...plan.resolution, localPath },
    ...(materialization ? { materialization } : {}),
    nextAction: 'run-local-agent-on-deferred-cloud-work',
  };
  const receiptPath = await writeHandoffReceipt(receipt, receiptOptions);
  return { ...receipt, receiptPath };
}

function parseArgs(argv) {
  const positionals = [];
  const options = { json: false, workspaceRoots: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) { positionals.push(token); continue; }
    const raw = token.slice(2);
    const equal = raw.indexOf('=');
    const key = equal >= 0 ? raw.slice(0, equal) : raw;
    const inline = equal >= 0 ? raw.slice(equal + 1) : undefined;
    if (['help', 'apply', 'json', 'allow-name-fallback'].includes(key)) {
      let value = inline;
      if (value === undefined && ['true', 'false'].includes(argv[index + 1])) value = argv[++index];
      if (value !== undefined && value !== 'true' && value !== 'false') throw new Error(`--${key} must be true or false`);
      options[key === 'allow-name-fallback' ? 'allowNameFallback' : key] = value === undefined || value === 'true';
      continue;
    }
    const next = inline ?? argv[index + 1];
    if (next === undefined || (inline === undefined && next.startsWith('--'))) throw new Error(`--${key} requires a value`);
    if (inline === undefined) index += 1;
    const normalizedKey = key.replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase());
    if (normalizedKey === 'workspaceRoot') {
      options.workspaceRoots.push(next);
      if (!options.workspaceRoot) options.workspaceRoot = next;
    } else options[normalizedKey] = next;
  }
  return { positionals, options };
}

function inputFromOptions(options) {
  if (options.input) return readInputFile(options.input);
  return validateInputShape({
    schemaVersion: SCHEMA_VERSION,
    recordType: INPUT_RECORD_TYPE,
    cloudSource: options.cloudSource || 'cloud',
    cloudTaskRef: options.cloudTaskRef,
    repository: options.repository,
    remoteUrl: options.remoteUrl,
    projectName: options.projectName,
    sourcePath: options.sourcePath,
    destinationName: options.destinationName,
    allowNameFallback: options.allowNameFallback === true,
  });
}

function usage() {
  return [
    'Usage:',
    '  devrules cloud-local-project resolve --input <handoff.json> [--json]',
    '  devrules cloud-local-project plan --input <handoff.json> [--workspace-root <dir>] [--json]',
    '  devrules cloud-local-project apply --input <handoff.json> --apply [--json]',
    '',
    'The input is a non-secret cloud-local project handoff. Matching searches',
    'registered',
    'device workspace roots. Apply never overwrites an existing destination.',
  ].join('\n');
}

function render(result) {
  if (result.status === 'matched') return `cloud-local project matched: ${result.resolution.localPath}`;
  if (result.status === 'materialized') return `cloud-local project materialized: ${result.resolution.localPath}`;
  if (result.status === 'ready') return `cloud-local project plan ready: ${result.destination}`;
  return `cloud-local project ${result.command}: ${result.status}${result.blockReason ? ` (${result.blockReason})` : ''}`;
}

export async function runCloudLocalProjectCli(argv, io = {}) {
  const stdout = io.stdout || ((text) => process.stdout.write(text));
  const { positionals, options } = parseArgs(argv);
  const action = positionals[0] || 'help';
  if (positionals.length > 1) throw new Error('cloud-local-project accepts one command and named options');
  if (action === 'help' || options.help === true) {
    stdout(`${usage()}\n`);
    return { exitCode: 0, status: 'help' };
  }
  if (!['resolve', 'plan', 'apply'].includes(action)) throw new Error(`unknown cloud-local-project command: ${action}`);
  if (action === 'apply' && options.apply !== true) throw new Error('cloud-local-project apply requires --apply');
  const input = await inputFromOptions(options);
  let result;
  const contextOptions = {
    ...options,
    workspaceRoots: options.workspaceRoots,
    deviceId: options.deviceId,
    registryRoot: options.registryRoot,
    runtimeConfigPath: options.runtimeConfigPath || options.runtimeConfig,
    stateRoot: options.stateRoot,
    env: process.env,
  };
  if (action === 'resolve') result = await resolveCloudLocalProject(input, contextOptions);
  else if (action === 'plan') result = await planCloudLocalProject(input, contextOptions);
  else result = await applyCloudLocalProject(input, contextOptions);
  stdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
  const exitCode = ['blocked', 'ambiguous', 'materialization-failed'].includes(result.status) ? 1 : 0;
  return { exitCode, status: result.status, result };
}

export {
  INPUT_RECORD_TYPE,
  RECEIPT_RECORD_TYPE,
  normalizeRemoteUrl,
  normalizeRepository,
  validateInputShape,
};
