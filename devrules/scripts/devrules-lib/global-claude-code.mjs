import fs from 'node:fs/promises';
import path from 'node:path';

import {
  auditGlobalRoutingRuntimeAssets,
  planGlobalRoutingRuntimeAssets,
} from './global-routing-runtime-assets.mjs';
import {
  CLAUDE_CODE_HOOK_FILES,
  CLAUDE_ROUTING_EVENTS,
  CLAUDE_SAFEGUARD_EVENTS,
  exactClaudeCodeHook,
  projectClaudeCodeHookSettings,
} from './global-claude-code-hooks.mjs';

const MAINTENANCE_CORE_FILE = 'device-maintenance-bootstrap-core.mjs';

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readText(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

async function readJsonState(filePath, fallback) {
  try {
    const text = await fs.readFile(filePath, 'utf8');
    return { text, value: JSON.parse(text), valid: true };
  } catch (error) {
    if (error?.code === 'ENOENT') return { text: '', value: fallback, valid: true };
    return { text: '', value: fallback, valid: false };
  }
}

function sourcePaths(templateRoot) {
  return {
    routingHook: path.join(templateRoot, 'hooks', 'claude-code-global-routing-hook.mjs'),
    safeguardHook: path.join(templateRoot, 'hooks', 'claude-code-safeguard-hook.mjs'),
    maintenance: path.join(templateRoot, 'hooks', MAINTENANCE_CORE_FILE),
  };
}

function installedPaths(claudeHome) {
  return {
    settings: path.join(claudeHome, 'settings.json'),
    routingHook: path.join(claudeHome, 'hooks', CLAUDE_CODE_HOOK_FILES.routing),
    safeguardHook: path.join(claudeHome, 'hooks', CLAUDE_CODE_HOOK_FILES.safeguard),
    maintenance: path.join(claudeHome, 'hooks', MAINTENANCE_CORE_FILE),
  };
}

export async function auditClaudeCode(templateRoot, claudeHome) {
  const source = sourcePaths(templateRoot);
  const installed = installedPaths(claudeHome);
  const settingsState = await readJsonState(installed.settings, {});
  const settings = settingsState.value;
  const expectedRoutingHook = await readText(source.routingHook);
  const installedRoutingHook = await readText(installed.routingHook);
  const expectedSafeguardHook = await readText(source.safeguardHook);
  const installedSafeguardHook = await readText(installed.safeguardHook);
  const expectedMaintenance = await readText(source.maintenance);
  const installedMaintenance = await readText(installed.maintenance);
  const checks = [
    { name: 'claude-settings-json-valid', ok: settingsState.valid, detail: installed.settings },
    { name: 'claude-routing-hook-asset', ok: Boolean(expectedRoutingHook) && installedRoutingHook === expectedRoutingHook, detail: installed.routingHook },
    { name: 'claude-safeguard-hook-asset', ok: Boolean(expectedSafeguardHook) && installedSafeguardHook === expectedSafeguardHook, detail: installed.safeguardHook },
    { name: 'claude-maintenance-bootstrap-asset', ok: Boolean(expectedMaintenance) && installedMaintenance === expectedMaintenance, detail: installed.maintenance },
    ...await auditGlobalRoutingRuntimeAssets(templateRoot, claudeHome, 'claude'),
  ];
  for (const [event, meta] of Object.entries(CLAUDE_ROUTING_EVENTS)) {
    checks.push({
      name: `claude-routing-${event.toLowerCase()}-hook`,
      ok: settingsState.valid && exactClaudeCodeHook(
        settings, event, meta, installed.routingHook, CLAUDE_CODE_HOOK_FILES.routing,
      ),
      detail: installed.settings,
    });
  }
  for (const [event, meta] of Object.entries(CLAUDE_SAFEGUARD_EVENTS)) {
    checks.push({
      name: `claude-safeguard-${event.toLowerCase()}-hook`,
      ok: settingsState.valid && exactClaudeCodeHook(
        settings, event, meta, installed.safeguardHook, CLAUDE_CODE_HOOK_FILES.safeguard,
      ),
      detail: installed.settings,
    });
  }
  return checks;
}

export async function installClaudeCode(templateRoot, claudeHome, actions) {
  const source = sourcePaths(templateRoot);
  const installed = installedPaths(claudeHome);
  for (const target of Object.values(source)) {
    if (!(await pathExists(target))) throw new Error(`Hook template is missing: ${target}`);
  }
  const currentRoutingHook = await readText(installed.routingHook);
  const nextRoutingHook = await readText(source.routingHook);
  const currentSafeguardHook = await readText(installed.safeguardHook);
  const nextSafeguardHook = await readText(source.safeguardHook);
  const currentMaintenance = await readText(installed.maintenance);
  const nextMaintenance = await readText(source.maintenance);
  const settingsState = await readJsonState(installed.settings, {});
  if (!settingsState.valid) {
    throw new Error(`Claude Code settings is not valid JSON: ${installed.settings}`);
  }
  const nextSettings = projectClaudeCodeHookSettings(settingsState.value, installed);
  const nextSettingsText = `${JSON.stringify(nextSettings, null, 2)}\n`;
  if (currentRoutingHook !== nextRoutingHook) {
    actions.push({
      kind: currentRoutingHook ? 'update' : 'create',
      path: installed.routingHook,
      content: nextRoutingHook,
    });
  }
  if (currentSafeguardHook !== nextSafeguardHook) {
    actions.push({
      kind: currentSafeguardHook ? 'update' : 'create',
      path: installed.safeguardHook,
      content: nextSafeguardHook,
    });
  }
  await planGlobalRoutingRuntimeAssets(templateRoot, claudeHome, actions, 'claude-code');
  if (currentMaintenance !== nextMaintenance) {
    actions.push({
      kind: currentMaintenance ? 'update' : 'create',
      path: installed.maintenance,
      content: nextMaintenance,
    });
  }
  if (settingsState.text !== nextSettingsText) {
    actions.push({
      kind: settingsState.text ? 'update' : 'create',
      path: installed.settings,
      content: nextSettingsText,
    });
  }
}
