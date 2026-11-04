#!/usr/bin/env node

/**
 * Launch an account-scoped Antigravity CLI instance in Terminal.
 *
 * The private config is derived from the already-provisioned Gemini route pool
 * and contains paths plus opaque labels only. Credentials remain in the
 * account's existing dedicated HOME/Keychain. This file never discovers,
 * copies, prints, or persists account identifiers or token material.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectPrivatePath } from './antigravity-route-private-files.mjs';
import { EFFORT_OPTIONS, MODEL_OPTIONS, defaultSelection, targetFromSelection, validateSelection } from './antigravity-model-selection.mjs';
import { DEFAULT_GEMINI_POOL, DEFAULT_CONFIG, TARGETS, absolute, labelIsSafe,
  defaultSelectionPath, readSelection, selectionTarget, validateLegacyModelArgument,
  readJson, writePrivateJson, validateInstanceDestinations, validatePoolConfig,
  readInstanceConfig, validateSourceRoute, routeStaticStatus, defaultConfig, loadGeminiPool,
} from './antigravity-instance-config.mjs';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROUTE_SCRIPT_PATH = path.join(path.dirname(SCRIPT_PATH), 'antigravity-gemini-route.mjs');

function usage() {
  return [
    'Usage:',
    '  node scripts/antigravity-model-instance.mjs init [--config <private-config>] [--gemini-pool <private-pool>] [--force] [--apply]',
    '  node scripts/antigravity-model-instance.mjs status [--config <private-config>] [--selection <private-selection>]',
    '  node scripts/antigravity-model-instance.mjs set-selection --config <private-config> --model <allowlisted-model> --effort <low|medium|high> --lock',
    '  node scripts/antigravity-model-instance.mjs launch --config <private-config> [--selection <private-selection>] --route <opaque-label>',
    '  node scripts/antigravity-model-instance.mjs session --config <private-config> [--selection <private-selection>] --route <opaque-label>',
  ].join('\n');
}

function parseArgs(argv) {
  const result = { command: argv[0] || 'help', options: {} };
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) throw new Error(`unexpected-argument:${token}`);
    const separator = token.indexOf('=');
    const name = separator === -1 ? token.slice(2) : token.slice(2, separator);
    const boolean = ['force', 'apply', 'lock'].includes(name);
    const next = argv[index + 1];
    let value = separator !== -1 ? token.slice(separator + 1)
      : boolean && (next === undefined || next.startsWith('--')) ? true : argv[++index];
    if (boolean) {
      if (value === 'true') value = true;
      else if (value === 'false') value = false;
      else if (value !== true) throw new Error(`invalid-boolean:${name}`);
    } else if (!value || value.startsWith('--')) throw new Error(`missing-value:${name}`);
    result.options[name] = value;
  }
  return result;
}

function fail(reason, details = {}) {
  process.stdout.write(`${JSON.stringify({ ok: false, reason, ...details })}\n`);
  process.exitCode = 78;
}

function ok(details = {}) {
  process.stdout.write(`${JSON.stringify({ ok: true, ...details })}\n`);
}

function handleInit(options) {
  const configPath = absolute(options.config, DEFAULT_CONFIG);
  const selectionPath = absolute(options.selection, defaultSelectionPath(configPath));
  if (inspectPrivatePath(configPath) && !options.force) return fail('instance-config-exists-use-force', { configPath });
  const sourcePoolPath = absolute(options['gemini-pool'], DEFAULT_GEMINI_POOL);
  try {
    const pool = loadGeminiPool(sourcePoolPath);
    const routes = pool.routes
      .slice()
      .sort((left, right) => left.priority - right.priority)
      .map((route) => {
        if (!labelIsSafe(route.accountLabel) || !path.isAbsolute(route.configPath)) throw new Error('gemini-pool-route-invalid');
        const sourcePath = path.resolve(route.configPath);
        const source = validateSourceRoute(route, readJson(sourcePath), { requireProvisioned: false });
        return {
          accountLabel: route.accountLabel,
          priority: route.priority,
          sourceConfigPath: sourcePath,
          binaryPath: path.resolve(source.binaryPath),
          dedicatedHome: path.resolve(source.dedicatedHome),
          wrapperPath: path.resolve(source.wrapperPath),
          enabled: true,
        };
      });
    const config = {
      ...defaultConfig(),
      sourcePoolPath,
      targets: { gemini: TARGETS.gemini, opus: TARGETS.opus },
      routes,
      initializedAt: new Date().toISOString(),
    };
    validatePoolConfig(config);
    validateInstanceDestinations(configPath, selectionPath, config);
    if (!options.apply) {
      ok({
        initialized: false,
        planned: true,
        apply: false,
        buildPolicy: 'explicit-user-request-only',
        configPath,
        selectionPath,
        sourcePoolPath,
        routeCount: routes.length,
        targets: config.targets,
        selection: fs.existsSync(selectionPath) ? readSelection(selectionPath) : defaultSelection(),
      });
      return;
    }
    writePrivateJson(configPath, config);
    if (!fs.existsSync(selectionPath)) writePrivateJson(selectionPath, defaultSelection());
    const selection = readSelection(selectionPath);
    ok({
      initialized: true,
      apply: true,
      buildPolicy: 'explicit-user-request-only',
      configPath,
      selectionPath,
      sourcePoolPath,
      routeCount: routes.length,
      targets: config.targets,
      selection,
    });
  } catch (error) {
    fail(error.message, { configPath, selectionPath, sourcePoolPath });
  }
}

function handleStatus(options) {
  const configPath = absolute(options.config, DEFAULT_CONFIG);
  const selectionPath = absolute(options.selection, defaultSelectionPath(configPath));
  try {
    const config = readInstanceConfig(configPath);
    if (!config) {
      ok({
        initialized: false,
        configPath,
        selectionPath,
        selection: readSelection(selectionPath),
        availableModels: MODEL_OPTIONS,
        availableEfforts: EFFORT_OPTIONS,
        targets: TARGETS,
        routes: [],
      });
      return;
    }
    const routes = config.routes
      .slice()
      .sort((left, right) => left.priority - right.priority)
      .map(routeStaticStatus);
    ok({
      initialized: true,
      configPath,
      selectionPath,
      sourcePoolPath: config.sourcePoolPath,
      targets: config.targets,
      selection: readSelection(selectionPath),
      availableModels: MODEL_OPTIONS,
      availableEfforts: EFFORT_OPTIONS,
      launch: config.launch,
      routes,
      launchableRouteCount: routes.filter((route) => route.launchable).length,
    });
  } catch (error) {
    fail(error.message, { configPath });
  }
}

function handleSetSelection(options) {
  const configPath = absolute(options.config, DEFAULT_CONFIG);
  const selectionPath = absolute(options.selection, defaultSelectionPath(configPath));
  if (!options.lock) return fail('explicit-lock-required', { configPath, selectionPath });
  const candidate = {
    ...defaultSelection(),
    model: options.model,
    effort: options.effort,
    updatedAt: new Date().toISOString(),
  };
  let selection;
  let target;
  try {
    selection = validateSelection(candidate);
    target = targetFromSelection(selection);
  } catch {
    return fail('unsupported-model-or-effort', {
      configPath,
      selectionPath,
      availableModels: MODEL_OPTIONS,
      availableEfforts: EFFORT_OPTIONS,
    });
  }
  try {
    const config = readInstanceConfig(configPath);
    if (!config) return fail('instance-config-missing-initialize-first', { configPath });
    validateInstanceDestinations(configPath, selectionPath, config);
    writePrivateJson(selectionPath, selection);
    ok({ configPath, selectionPath, selection, target });
  } catch (error) {
    fail(error.message, { configPath, selectionPath });
  }
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function appleScriptQuote(value) {
  return `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`;
}

function handleLaunch(options) {
  const configPath = absolute(options.config, DEFAULT_CONFIG);
  const selectionPath = absolute(options.selection, defaultSelectionPath(configPath));
  const routeLabel = options.route;
  if (!labelIsSafe(routeLabel)) return fail('route-label-required-or-unsafe', { configPath });
  try {
    const config = readInstanceConfig(configPath);
    if (!config) return fail('instance-config-missing-initialize-first', { configPath });
    const target = selectionTarget(selectionPath);
    const legacyError = validateLegacyModelArgument(options.model, target);
    if (legacyError) return fail(legacyError, { configPath, selectionPath, target });
    const route = config.routes.find((entry) => entry.accountLabel === routeLabel);
    if (!route) return fail('route-not-enrolled', { configPath });
    const status = routeStaticStatus(route);
    if (!status.launchable) return fail('route-not-launchable', { configPath, routeLabel, detail: status.reason });

    const command = [
      'exec',
      shellQuote(process.execPath),
      shellQuote(SCRIPT_PATH),
      'session',
      '--config', shellQuote(configPath),
      '--selection', shellQuote(selectionPath),
      '--route', shellQuote(routeLabel),
    ].join(' ');
    const appleScript = [
      'tell application "Terminal"',
      '  activate',
      `  do script ${appleScriptQuote(command)}`,
      'end tell',
    ].join('\n');
    const result = spawnSync('/usr/bin/osascript', ['-e', appleScript], {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 64 * 1024,
      shell: false,
    });
    if (result.status !== 0 || result.signal || result.error?.code === 'ETIMEDOUT') {
      return fail('terminal-launch-failed', { configPath, routeLabel });
    }
    ok({ launched: true, configPath, selectionPath, routeLabel, target });
  } catch (error) {
    fail(error.message, { configPath, selectionPath });
  }
}

function commandEnv(route) {
  const env = { ...process.env };
  env.HOME = route.dedicatedHome;
  env.XDG_CONFIG_HOME = path.join(route.dedicatedHome, '.config');
  env.AGY_CLI_INTERACTIVE_HEADLESS = '1';
  env.AGY_CLI_DISABLE_AUTO_UPDATE = '1';
  delete env.AGY_ADC_AUTH;
  delete env.GOOGLE_API_KEY;
  delete env.GEMINI_API_KEY;
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  return env;
}

function capture(command, args, env, timeout = 90_000) {
  const result = spawnSync(command, args, {
    env,
    encoding: 'utf8',
    timeout,
    maxBuffer: 2 * 1024 * 1024,
    shell: false,
  });
  return {
    status: result.status,
    signal: result.signal,
    timedOut: result.error?.code === 'ETIMEDOUT',
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

function parseJsonOutput(text) {
  const lines = String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).reverse();
  for (const line of lines) {
    try {
      const value = JSON.parse(line);
      if (value && typeof value === 'object') return value;
    } catch {
      // Ignore CLI progress lines; only the JSON payload is inspected.
    }
  }
  return null;
}

function livePreflight(route, target, selectionPath) {
  const env = { ...process.env };
  env.AGY_ADC_AUTH = '__blocked-by-antigravity-instance__';
  const response = capture(process.execPath, [
    ROUTE_SCRIPT_PATH,
    'preflight',
    '--config', route.sourceConfigPath,
    '--selection', selectionPath,
  ], env, 90_000);
  const payload = parseJsonOutput(response.stdout);
  const targetMatches = payload?.target?.provider === target.provider
    && payload?.target?.model === target.model
    && payload?.target?.effort === target.effort;
  if (response.status === 0
    && !response.signal
    && !response.timedOut
    && payload?.ok !== false
    && payload?.liveCheck === 'passed'
    && targetMatches) {
    return {
      ok: true,
      failureClass: null,
      interactiveAuthAttempted: false,
      userActionRequired: false,
    };
  }
  return {
    ok: false,
    reason: payload?.failureReason || payload?.reason || (response.timedOut ? 'preflight-timeout' : 'preflight-failed'),
    failureClass: payload?.failureClass || (response.timedOut ? 'timeout' : 'unknown'),
    interactiveAuthAttempted: payload?.interactiveAuthAttempted === true,
    userActionRequired: payload?.userActionRequired === true,
  };
}

function terminateProcessGroup(child, signal) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try { child.kill(signal); } catch { /* The child already exited. */ }
  }
}

function runInteractive(route, target) {
  const env = commandEnv(route);
  const child = spawn(route.wrapperPath, [
    '--model', target.model,
    '--effort', target.effort,
    '--mode', 'accept-edits',
    '--disable-slash-commands',
    '--prompt-interactive',
  ], {
    cwd: route.dedicatedHome,
    env,
    stdio: 'inherit',
    detached: true,
  });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    terminateProcessGroup(child, 'SIGTERM');
    setTimeout(() => terminateProcessGroup(child, 'SIGKILL'), 1_500).unref();
  };
  process.once('SIGHUP', stop);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.stdout.write(`已应用 ${target.model} / ${target.effort}；关闭此 Terminal 窗口将终止当前实例。\n`);
  child.once('exit', (code, signal) => {
    process.removeListener('SIGHUP', stop);
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    if (signal) process.exitCode = 1;
    else process.exitCode = code ?? 1;
  });
}

function handleSession(options) {
  const configPath = absolute(options.config, DEFAULT_CONFIG);
  const selectionPath = absolute(options.selection, defaultSelectionPath(configPath));
  const routeLabel = options.route;
  if (!labelIsSafe(routeLabel)) return fail('route-label-required-or-unsafe', { configPath });
  try {
    const config = readInstanceConfig(configPath);
    if (!config) return fail('instance-config-missing-initialize-first', { configPath });
    const target = selectionTarget(selectionPath);
    const legacyError = validateLegacyModelArgument(options.model, target);
    if (legacyError) return fail(legacyError, { configPath, selectionPath, target });
    const route = config.routes.find((entry) => entry.accountLabel === routeLabel);
    if (!route) return fail('route-not-enrolled', { configPath });
    const status = routeStaticStatus(route);
    if (!status.launchable) return fail('route-not-launchable', { configPath, routeLabel, detail: status.reason });
    const preflight = livePreflight(route, target, selectionPath);
    if (!preflight.ok) {
      const authAttempt = preflight.interactiveAuthAttempted
        ? '检测到上游试图进入交互授权，devrules 已中止启动。'
        : '未尝试交互授权。';
      const userAction = preflight.userActionRequired
        ? '当前登录代确实需要修复；完成既有凭证修复流程后再重试。'
        : '现有登录健康度保持不变，稍后可静默重试。';
      process.stdout.write(`静默调用不可用：${preflight.reason}（${preflight.failureClass}）。${authAttempt}${userAction}\n`);
      process.exitCode = 78;
      return;
    }
    const current = routeStaticStatus(route);
    if (!current.launchable) throw new Error(`route-not-launchable:${current.reason}`);
    runInteractive(route, target);
  } catch (error) {
    process.stdout.write(`模型实例未启动：${error.message}\n`);
    process.exitCode = 78;
  }
}

try {
  const parsed = parseArgs(process.argv.slice(2));
  switch (parsed.command) {
    case 'init': handleInit(parsed.options); break;
    case 'status': handleStatus(parsed.options); break;
    case 'set-selection': handleSetSelection(parsed.options); break;
    case 'launch': handleLaunch(parsed.options); break;
    case 'session': handleSession(parsed.options); break;
    case 'help':
    case '--help':
    case '-h': process.stdout.write(`${usage()}\n`); break;
    default: fail('unknown-command', { usage: usage() });
  }
} catch (error) {
  fail(error.message);
}
