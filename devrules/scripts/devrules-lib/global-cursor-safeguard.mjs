import fs from 'node:fs/promises';
import path from 'node:path';

const INSTALLED_HOOK_FILE = 'devrules-cursor-safeguard-hook.mjs';
const SOURCE_HOOK_FILE = 'cursor-safeguard-hook.mjs';

export const CURSOR_SAFEGUARD_EVENTS = Object.freeze({
  beforeShellExecution: Object.freeze({ mode: 'before-shell', timeout: 10, failClosed: true }),
  beforeReadFile: Object.freeze({ mode: 'before-read', timeout: 10, failClosed: true }),
  beforeMCPExecution: Object.freeze({ mode: 'before-mcp', timeout: 10, failClosed: true }),
});

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function readText(target) {
  try {
    return await fs.readFile(target, 'utf8');
  } catch {
    return '';
  }
}

async function readJsonState(target) {
  try {
    const text = await fs.readFile(target, 'utf8');
    return { text, value: JSON.parse(text), valid: true };
  } catch (error) {
    if (error?.code === 'ENOENT') return { text: '', value: { version: 1, hooks: {} }, valid: true };
    return { text: '', value: { version: 1, hooks: {} }, valid: false };
  }
}

function formatHookPath(hookPath) {
  return /[\s"]/.test(hookPath) ? `"${String(hookPath).replaceAll('"', '\\"')}"` : hookPath;
}

export function commandFor(cursorHome, meta) {
  if (!cursorHome) throw new Error('cursorHome is required for Cursor Safeguard hook commands');
  return `node ${formatHookPath(path.join(cursorHome, 'hooks', INSTALLED_HOOK_FILE))} ${meta.mode}`;
}

function managed(entry) {
  return typeof entry?.command === 'string' && entry.command.includes(INSTALLED_HOOK_FILE);
}

function ensureEvent(config, event, meta, cursorHome) {
  config.hooks ??= {};
  const entries = Array.isArray(config.hooks[event]) ? config.hooks[event] : [];
  const preserved = [];
  let insertAt = null;
  for (const entry of entries) {
    if (managed(entry)) {
      if (insertAt == null) insertAt = preserved.length;
      continue;
    }
    preserved.push(entry);
  }
  const next = {
    command: commandFor(cursorHome, meta),
    timeout: meta.timeout,
    failClosed: meta.failClosed,
  };
  preserved.splice(insertAt == null ? preserved.length : insertAt, 0, next);
  config.hooks[event] = preserved;
}

export function projectCursorSafeguardHooks(existing, cursorHome) {
  const config = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? structuredClone(existing)
    : { version: 1, hooks: {} };
  if (config.hooks !== undefined && (!config.hooks || typeof config.hooks !== 'object' || Array.isArray(config.hooks))) {
    throw new Error('Cursor hooks must be an object');
  }
  config.version = 1;
  config.hooks ??= {};
  for (const [event, meta] of Object.entries(CURSOR_SAFEGUARD_EVENTS)) ensureEvent(config, event, meta, cursorHome);
  return config;
}

export function exactCursorSafeguardHook(config, event, meta, cursorHome) {
  const entries = config?.hooks?.[event];
  if (!Array.isArray(entries)) return false;
  const managedEntries = entries.filter(managed);
  if (managedEntries.length !== 1) return false;
  const entry = managedEntries[0];
  const allowed = new Set(['command', 'timeout', 'failClosed']);
  return entry.command === commandFor(cursorHome, meta)
    && entry.timeout === meta.timeout
    && entry.failClosed === true
    && Object.keys(entry).every((key) => allowed.has(key));
}

function paths(templateRoot, cursorHome) {
  return {
    sourceHook: path.join(templateRoot, 'hooks', SOURCE_HOOK_FILE),
    installedHook: path.join(cursorHome, 'hooks', INSTALLED_HOOK_FILE),
    config: path.join(cursorHome, 'hooks.json'),
  };
}

export async function auditCursorSafeguard(templateRoot, cursorHome) {
  const target = paths(templateRoot, cursorHome);
  const configState = await readJsonState(target.config);
  const expectedHook = await readText(target.sourceHook);
  const installedHook = await readText(target.installedHook);
  const checks = [
    { name: 'cursor-safeguard-hooks-json-valid', ok: configState.valid, detail: target.config },
    { name: 'cursor-safeguard-hook-asset', ok: Boolean(expectedHook) && expectedHook === installedHook, detail: target.installedHook },
  ];
  for (const [event, meta] of Object.entries(CURSOR_SAFEGUARD_EVENTS)) {
    checks.push({
      name: `cursor-safeguard-${event}-hook`,
      ok: configState.valid && exactCursorSafeguardHook(configState.value, event, meta, cursorHome),
      detail: target.config,
    });
  }
  return checks;
}

export async function planCursorSafeguard(templateRoot, cursorHome, actions) {
  const target = paths(templateRoot, cursorHome);
  if (!(await pathExists(target.sourceHook))) throw new Error(`Cursor Safeguard hook source is missing: ${target.sourceHook}`);
  const currentHook = await readText(target.installedHook);
  const nextHook = await readText(target.sourceHook);
  if (currentHook !== nextHook) {
    actions.push({ kind: currentHook ? 'update' : 'create', path: target.installedHook, content: nextHook });
  }
  const configState = await readJsonState(target.config);
  if (!configState.valid) throw new Error(`Cursor hooks configuration is not valid JSON: ${target.config}`);
  const nextConfig = projectCursorSafeguardHooks(configState.value, cursorHome);
  const nextConfigText = `${JSON.stringify(nextConfig, null, 2)}\n`;
  if (configState.text !== nextConfigText) {
    actions.push({ kind: configState.text ? 'update' : 'create', path: target.config, content: nextConfigText });
  }
}

export async function applyCursorSafeguardActions(actions) {
  for (const action of actions) {
    await fs.mkdir(path.dirname(action.path), { recursive: true });
    await fs.writeFile(action.path, action.content, 'utf8');
  }
}

export function publicCursorSafeguardActions(actions) {
  return actions.map(({ content: _content, ...action }) => action);
}
