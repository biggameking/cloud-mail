import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { executableOnPath } from './path-executable.mjs';

async function exists(filePath) {
  return fs.access(filePath).then(() => true).catch(() => false);
}

async function includesManagedHook(filePath, marker) {
  try {
    const value = JSON.parse(await fs.readFile(filePath, 'utf8'));
    return JSON.stringify(value).includes(marker);
  } catch {
    return false;
  }
}

function capabilities({ commandAvailable, hookConfigured }) {
  return {
    manualCli: commandAvailable,
    bridgeMcpServerAvailable: true,
    mcpClientConfigured: false,
    devrulesRoutingHook: hookConfigured,
    bridgeHookConfigured: false,
    pullDelivery: commandAvailable,
    nativePushDelivery: false,
    automaticWake: false,
    acknowledge: commandAvailable,
    report: commandAvailable,
    heartbeat: commandAvailable,
  };
}

export async function probeAgentBridgeAdapters({
  homeDir = os.homedir(),
  pathValue = process.env.PATH || '',
  applicationsDir = '/Applications',
} = {}) {
  const codexHome = process.env.CODEX_HOME || path.join(homeDir, '.codex');
  const cursorHome = process.env.CURSOR_HOME || path.join(homeDir, '.cursor');
  const claudeHome = process.env.CLAUDE_HOME || path.join(homeDir, '.claude');
  const definitions = [
    {
      surface: 'codex',
      commands: ['codex'],
      apps: ['Codex.app'],
      settings: path.join(codexHome, 'config.toml'),
      hookMarker: 'devrules-global-code-health-hook.mjs',
    },
    {
      surface: 'cursor',
      commands: ['cursor', 'cursor-agent', 'agent'],
      apps: ['Cursor.app'],
      settings: path.join(cursorHome, 'hooks.json'),
      hookMarker: 'devrules-cursor-hook.mjs',
    },
    {
      surface: 'claude-code',
      commands: ['claude'],
      apps: [],
      settings: path.join(claudeHome, 'settings.json'),
      hookMarker: 'devrules-claude-code-hook.mjs',
    },
  ];
  const results = [];
  for (const definition of definitions) {
    const commandAvailable = (await Promise.all(definition.commands.map((name) => executableOnPath(name, pathValue)))).some(Boolean);
    const appAvailable = (await Promise.all(definition.apps.map((name) => exists(path.join(applicationsDir, name))))).some(Boolean);
    const installed = commandAvailable || appAvailable;
    const hookConfigured = await includesManagedHook(definition.settings, definition.hookMarker);
    results.push({
      surface: definition.surface,
      installed,
      evidence: { commandAvailable, appAvailable, hookConfigured },
      capabilities: capabilities({ commandAvailable, hookConfigured }),
      limitation: commandAvailable
        ? 'manual pull is available; MCP client registration, native push, and automatic wake are not inferred'
        : installed
          ? 'surface exists, but no command adapter was found; no pull, acknowledgement, report, or heartbeat capability is claimed'
          : 'surface was not found; no runtime capability is claimed',
    });
  }
  return { status: 'report', adapters: results };
}
