import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function readText(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

async function readJson(filePath) {
  try {
    return { valid: true, value: JSON.parse(await fs.readFile(filePath, 'utf8')) };
  } catch (error) {
    return { valid: error?.code === 'ENOENT', value: {}, missing: error?.code === 'ENOENT' };
  }
}

function homePath(options, envKey, fallbackName) {
  return path.resolve(options[`${fallbackName.slice(1)}Home`]
    || options.env?.[envKey]
    || process.env[envKey]
    || path.join(options.homeDir || os.homedir(), fallbackName));
}

function codexRegistered(config, adapterName) {
  return ['UserPromptSubmit', 'PostToolUse'].every((event) => (
    (Array.isArray(config?.hooks?.[event]) ? config.hooks[event] : []).some((group) => (
      (Array.isArray(group?.hooks) ? group.hooks : []).some((hook) => (
        hook?.type === 'command' && String(hook.command || '').includes(adapterName)
      ))
    ))
  ));
}

function cursorRegistered(config, adapterName) {
  return ['sessionStart', 'beforeSubmitPrompt', 'postToolUse', 'afterAgentResponse', 'stop'].every((event) => (
    (Array.isArray(config?.hooks?.[event]) ? config.hooks[event] : [])
      .some((entry) => String(entry?.command || '').includes(adapterName))
  ));
}

function claudeRegistered(config, adapterName) {
  return ['UserPromptSubmit', 'PostToolUse'].every((event) => (
    (Array.isArray(config?.hooks?.[event]) ? config.hooks[event] : []).some((group) => {
      const handlers = Array.isArray(group?.hooks) ? group.hooks : [group];
      return handlers.some((handler) => String(handler?.command || '').includes(adapterName)
        || (Array.isArray(handler?.args) && handler.args.some((arg) => String(arg).includes(adapterName))));
    })
  ));
}

async function surfaceHealth(templateRoot, definition) {
  const config = await readJson(definition.configPath);
  const expectedAdapter = await readText(path.join(templateRoot, 'hooks', definition.sourceAdapter));
  const installedAdapter = await readText(path.join(definition.home, 'hooks', definition.installedAdapter));
  const expectedCore = await readText(path.join(templateRoot, 'hooks', 'project-activity-core.mjs'));
  const installedCore = await readText(path.join(definition.home, 'hooks', 'project-activity-core.mjs'));
  const checks = {
    configValid: config.valid && !config.missing,
    adapterCurrent: Boolean(expectedAdapter) && installedAdapter === expectedAdapter,
    activityCoreCurrent: Boolean(expectedCore) && installedCore === expectedCore,
    activityEventsRegistered: config.valid && definition.registered(config.value, definition.installedAdapter),
  };
  return {
    surface: definition.surface,
    status: Object.values(checks).every(Boolean) ? 'healthy' : 'unhealthy',
    checks,
  };
}

export async function readProjectActivityHookHealth(options = {}) {
  const templateRoot = path.resolve(options.templateRoot);
  const codexHome = homePath(options, 'CODEX_HOME', '.codex');
  const cursorHome = homePath(options, 'CURSOR_HOME', '.cursor');
  const claudeHome = homePath(options, 'CLAUDE_HOME', '.claude');
  const surfaces = await Promise.all([
    surfaceHealth(templateRoot, {
      surface: 'codex', home: codexHome, configPath: path.join(codexHome, 'hooks.json'),
      sourceAdapter: 'codex-global-code-health-hook.mjs', installedAdapter: 'devrules-global-code-health-hook.mjs',
      registered: codexRegistered,
    }),
    surfaceHealth(templateRoot, {
      surface: 'cursor', home: cursorHome, configPath: path.join(cursorHome, 'hooks.json'),
      sourceAdapter: 'cursor-global-routing-hook.mjs', installedAdapter: 'devrules-cursor-hook.mjs',
      registered: cursorRegistered,
    }),
    surfaceHealth(templateRoot, {
      surface: 'claude-code', home: claudeHome, configPath: path.join(claudeHome, 'settings.json'),
      sourceAdapter: 'claude-code-global-routing-hook.mjs', installedAdapter: 'devrules-claude-code-hook.mjs',
      registered: claudeRegistered,
    }),
  ]);
  const healthySurfaceCount = surfaces.filter((surface) => surface.status === 'healthy').length;
  return {
    status: healthySurfaceCount === surfaces.length ? 'healthy' : healthySurfaceCount > 0 ? 'degraded' : 'unavailable',
    healthySurfaceCount,
    expectedSurfaceCount: surfaces.length,
    surfaces,
  };
}
