import fs from 'node:fs/promises';
import path from 'node:path';

import {
  auditGlobalRoutingRuntimeAssets,
  planGlobalRoutingRuntimeAssets,
} from './global-routing-runtime-assets.mjs';
import {
  WORKBUDDY_HOOK_FILES,
  WORKBUDDY_ROUTING_EVENTS,
  WORKBUDDY_SAFEGUARD_EVENTS,
  exactWorkbuddyHook,
  projectWorkbuddyHookSettings,
} from './global-workbuddy-hooks.mjs';

const MAINTENANCE_CORE_FILE = 'device-maintenance-bootstrap-core.mjs';

// WorkBuddy is served by the same runtime hooks as Claude Code. The projection
// installs them under WorkBuddy-correct filenames so the shared runtime reports
// the right host identity even when no DEVRULES_HOST_SURFACE is present. No
// policy is copied: these are the identical sources under host-specific names.
const ROUTING_SOURCE_FILE = 'claude-code-global-routing-hook.mjs';
const SAFEGUARD_SOURCE_FILE = 'claude-code-safeguard-hook.mjs';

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
    routingHook: path.join(templateRoot, 'hooks', ROUTING_SOURCE_FILE),
    safeguardHook: path.join(templateRoot, 'hooks', SAFEGUARD_SOURCE_FILE),
    maintenance: path.join(templateRoot, 'hooks', MAINTENANCE_CORE_FILE),
  };
}

function installedPaths(workbuddyHome) {
  return {
    settings: path.join(workbuddyHome, 'settings.json'),
    routingHook: path.join(workbuddyHome, 'hooks', WORKBUDDY_HOOK_FILES.routing),
    safeguardHook: path.join(workbuddyHome, 'hooks', WORKBUDDY_HOOK_FILES.safeguard),
    maintenance: path.join(workbuddyHome, 'hooks', MAINTENANCE_CORE_FILE),
  };
}

export async function auditWorkbuddy(templateRoot, workbuddyHome) {
  const source = sourcePaths(templateRoot);
  const installed = installedPaths(workbuddyHome);
  const settingsState = await readJsonState(installed.settings, {});
  const settings = settingsState.value;
  const expectedRoutingHook = await readText(source.routingHook);
  const installedRoutingHook = await readText(installed.routingHook);
  const expectedSafeguardHook = await readText(source.safeguardHook);
  const installedSafeguardHook = await readText(installed.safeguardHook);
  const expectedMaintenance = await readText(source.maintenance);
  const installedMaintenance = await readText(installed.maintenance);
  const checks = [
    { name: 'workbuddy-settings-json-valid', ok: settingsState.valid, detail: installed.settings },
    { name: 'workbuddy-routing-hook-asset', ok: Boolean(expectedRoutingHook) && installedRoutingHook === expectedRoutingHook, detail: installed.routingHook },
    { name: 'workbuddy-safeguard-hook-asset', ok: Boolean(expectedSafeguardHook) && installedSafeguardHook === expectedSafeguardHook, detail: installed.safeguardHook },
    { name: 'workbuddy-maintenance-bootstrap-asset', ok: Boolean(expectedMaintenance) && installedMaintenance === expectedMaintenance, detail: installed.maintenance },
    ...await auditGlobalRoutingRuntimeAssets(templateRoot, workbuddyHome, 'workbuddy'),
  ];
  for (const [event, meta] of Object.entries(WORKBUDDY_ROUTING_EVENTS)) {
    checks.push({
      name: `workbuddy-routing-${event.toLowerCase()}-hook`,
      ok: settingsState.valid && exactWorkbuddyHook(
        settings, event, meta, installed.routingHook, WORKBUDDY_HOOK_FILES.routing,
      ),
      detail: installed.settings,
    });
  }
  for (const [event, meta] of Object.entries(WORKBUDDY_SAFEGUARD_EVENTS)) {
    checks.push({
      name: `workbuddy-safeguard-${event.toLowerCase()}-hook`,
      ok: settingsState.valid && exactWorkbuddyHook(
        settings, event, meta, installed.safeguardHook, WORKBUDDY_HOOK_FILES.safeguard,
      ),
      detail: installed.settings,
    });
  }
  return checks;
}

export async function installWorkbuddy(templateRoot, workbuddyHome, actions) {
  const source = sourcePaths(templateRoot);
  const installed = installedPaths(workbuddyHome);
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
    throw new Error(`WorkBuddy settings is not valid JSON: ${installed.settings}`);
  }
  const nextSettings = projectWorkbuddyHookSettings(settingsState.value, installed);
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
  if (currentMaintenance !== nextMaintenance) {
    actions.push({
      kind: currentMaintenance ? 'update' : 'create',
      path: installed.maintenance,
      content: nextMaintenance,
    });
  }
  await planGlobalRoutingRuntimeAssets(templateRoot, workbuddyHome, actions, 'workbuddy');
  if (settingsState.text !== nextSettingsText) {
    actions.push({
      kind: settingsState.text ? 'update' : 'create',
      path: installed.settings,
      content: nextSettingsText,
    });
  }
}
