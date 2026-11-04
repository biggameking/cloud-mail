import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditCodexTrustProjection,
  optimizeCodexTrustProjection,
  restoreCodexTrustProjection,
} from './codex-trust-projection.mjs';
import {
  applyCodexSubagentProfiles,
  auditCodexSubagentProfiles,
  readCodexSubagentContextPolicy,
  setCodexSubagentContextPolicy,
} from './global-codex-subagent-profiles.mjs';

const DEFAULT_TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function usage() {
  return `devrules codex

Usage:
  devrules codex trust audit [--codex-home <dir>] [--json]
  devrules codex trust optimize [--codex-home <dir>] [--state-root <dir>] [--apply] [--json]
  devrules codex trust restore [--codex-home <dir>] [--state-root <dir>] [--apply] [--json]
  devrules codex subagents audit [--codex-home <dir>] [--template-root <dir>] [--json]
  devrules codex subagents apply [--codex-home <dir>] [--template-root <dir>] --apply [--json]
  devrules codex subagents context status [--device-id <id>] [--json]
  devrules codex subagents context enable [--device-id <id>] --apply [--json]
  devrules codex subagents context disable [--device-id <id>] --apply [--json]

Trust is an exact-path bootstrap gate for project-local .codex configuration;
it is not filesystem read scope and parent directories do not authorize child
repositories. Optimize removes only trusted paths that are neither exact Git
roots nor explicit project control planes. It records a recoverable 0600
device-local receipt before changing config.toml.

Subagent model and reasoning-effort settings are shared defaults. Extended
context is a separate explicit device choice: enable converges 872K/700K on
each release apply; disable removes context overrides and returns to current
model defaults. With no device receipt, model defaults are used.`;
}

function parseArgs(argv) {
  const [topic, action, ...rawValues] = argv;
  const values = [...rawValues];
  const contextAction = topic === 'subagents' && action === 'context' ? values.shift() : '';
  const options = {
    topic,
    action,
    contextAction,
    codexHome: process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
    stateRoot: path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'devrules', 'codex-trust'),
    configRoot: process.env.XDG_CONFIG_HOME
      ? path.join(process.env.XDG_CONFIG_HOME, 'devrules')
      : path.join(os.homedir(), '.config', 'devrules'),
    deviceId: '',
    templateRoot: DEFAULT_TEMPLATE_ROOT,
    apply: false,
    json: false,
  };
  for (let index = 0; index < values.length; index += 1) {
    const token = values[index];
    if (token === '--codex-home') options.codexHome = values[++index];
    else if (token === '--state-root') options.stateRoot = values[++index];
    else if (token === '--config-root') options.configRoot = values[++index];
    else if (token === '--device-id') options.deviceId = values[++index];
    else if (token === '--template-root') options.templateRoot = values[++index];
    else if (token === '--apply') options.apply = true;
    else if (token === '--json') options.json = true;
    else if (['--help', '-h'].includes(token)) options.help = true;
    else throw new Error(`Unknown Codex argument: ${token}`);
  }
  if (!options.codexHome) throw new Error('--codex-home requires a path');
  if (!options.stateRoot) throw new Error('--state-root requires a path');
  if (!options.configRoot) throw new Error('--config-root requires a path');
  if (!options.templateRoot) throw new Error('--template-root requires a path');
  return options;
}

function render(result) {
  if (result.contextPolicy) {
    return [
      `Codex subagent context: ${result.status.toUpperCase()}`,
      `Device: ${result.contextPolicy.deviceId}`,
      `Mode: ${result.contextPolicy.mode} (${result.contextPolicy.explicit ? 'explicit' : 'implicit'})`,
      `Policy: ${result.contextPolicy.path}`,
      ...((result.checks || []).map((check) => `${check.ok ? 'OK' : 'FAIL'} ${check.name}: ${check.detail}`)),
    ].join('\n');
  }
  if (result.checks) {
    return [
      `Codex subagents: ${result.status.toUpperCase()}`,
      ...result.checks.map((check) => `${check.ok ? 'OK' : 'FAIL'} ${check.name}: ${check.detail}`),
    ].join('\n');
  }
  if (result.entries) {
    return [
      `Codex trust: ${result.status.toUpperCase()}`,
      `Entries: ${result.summary.total}; retained=${result.summary.retained}; removable=${result.summary.removable}`,
      ...result.entries.filter(({ retain }) => !retain).map((entry) => `REMOVE ${entry.path} (${entry.reason})`),
    ].join('\n');
  }
  return [
    `Codex trust: ${result.status.toUpperCase()}`,
    `Config: ${result.configPath}`,
    ...(result.summary ? [`Entries: ${result.summary.before} -> ${result.summary.after}`] : []),
    ...((result.removed || result.restored || []).map((entry) => `- ${typeof entry === 'string' ? entry : entry.path}`)),
  ].join('\n');
}

export async function runCodexCli(argv, io = {}) {
  if (!argv.length || argv.some((token) => ['--help', '-h'].includes(token))) {
    io.stdout?.(`${usage()}\n`);
    return { exitCode: 0, result: null };
  }
  const options = parseArgs(argv);
  const trustCommand = options.topic === 'trust' && ['audit', 'optimize', 'restore'].includes(options.action);
  const subagentCommand = options.topic === 'subagents' && ['audit', 'apply'].includes(options.action);
  const contextCommand = options.topic === 'subagents'
    && options.action === 'context'
    && ['status', 'enable', 'disable'].includes(options.contextAction);
  if (!trustCommand && !subagentCommand && !contextCommand) {
    throw new Error(`Unknown Codex command: ${[options.topic, options.action, options.contextAction].filter(Boolean).join(' ')}`);
  }
  if (subagentCommand && options.action === 'apply' && !options.apply) {
    throw new Error('devrules codex subagents apply requires --apply');
  }
  if (contextCommand && options.contextAction !== 'status' && !options.apply) {
    throw new Error(`devrules codex subagents context ${options.contextAction} requires --apply`);
  }
  const deviceOptions = {
    configRoot: options.configRoot,
    ...(options.deviceId ? { deviceId: options.deviceId } : {}),
  };
  const result = contextCommand
    ? options.contextAction === 'status'
      ? await (async () => {
        const contextPolicy = await readCodexSubagentContextPolicy(deviceOptions);
        const checks = await auditCodexSubagentProfiles(options.templateRoot, options.codexHome, deviceOptions);
        return {
          schemaVersion: 1,
          status: checks.every(({ ok }) => ok) ? 'pass' : 'fail',
          applied: false,
          contextPolicy,
          checks,
        };
      })()
      : await (async () => {
        const mode = options.contextAction === 'enable' ? 'extended' : 'model-default';
        const contextPolicy = await setCodexSubagentContextPolicy(mode, { ...deviceOptions, apply: true });
        const profiles = await applyCodexSubagentProfiles(options.templateRoot, options.codexHome, {
          ...deviceOptions,
          apply: true,
        });
        return {
          ...profiles,
          command: `context-${options.contextAction}`,
          contextPolicy,
        };
      })()
    : subagentCommand
    ? options.action === 'audit'
      ? await (async () => {
        const checks = await auditCodexSubagentProfiles(options.templateRoot, options.codexHome, deviceOptions);
        return { schemaVersion: 1, status: checks.every(({ ok }) => ok) ? 'pass' : 'fail', checks };
      })()
      : await applyCodexSubagentProfiles(options.templateRoot, options.codexHome, { ...deviceOptions, apply: true })
    : options.action === 'audit'
      ? await auditCodexTrustProjection(options)
      : options.action === 'optimize'
        ? await optimizeCodexTrustProjection(options)
        : await restoreCodexTrustProjection(options);
  io.stdout?.(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
  return { exitCode: result.status === 'fail' ? 1 : 0, result };
}
