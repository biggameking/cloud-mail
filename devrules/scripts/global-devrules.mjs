#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  applyCursorSafeguardActions,
  auditCursorSafeguard,
  planCursorSafeguard,
  publicCursorSafeguardActions,
} from './devrules-lib/global-cursor-safeguard.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CORE = path.join(SCRIPT_DIR, 'global-devrules-core.mjs');
const DEFAULT_TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');

function parseArgs(argv, environment = process.env) {
  const result = {
    command: argv[0] && !argv[0].startsWith('-') ? argv[0] : 'install',
    surface: 'all',
    cursorHome: environment.CURSOR_HOME || path.join(os.homedir(), '.cursor'),
    apply: false,
    json: false,
  };
  for (let index = result.command === argv[0] ? 1 : 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--surface') result.surface = argv[++index];
    else if (token === '--cursor-home') result.cursorHome = argv[++index];
    else if (token === '--apply') result.apply = true;
    else if (token === '--json') result.json = true;
  }
  result.cursorHome = path.resolve(result.cursorHome);
  return result;
}

function jsonArgs(argv) {
  return argv.includes('--json') ? [...argv] : [...argv, '--json'];
}

function render(result) {
  const lines = [`Global devrules ${result.command}: ${String(result.status || 'unknown').toUpperCase()}`];
  for (const check of result.checks || []) lines.push(`${check.ok ? 'OK' : 'MISSING'} ${check.name}: ${check.detail}`);
  for (const action of result.actions || []) lines.push(`${String(action.kind || 'change').toUpperCase()} ${action.path}`);
  if (result.command === 'install' && !result.applied && (result.actions || []).length) {
    lines.push('Dry-run only; pass --apply to write these changes.');
  }
  return `${lines.join('\n')}\n`;
}

function coreFailure(io, status = 'core-unavailable') {
  io.stderr(`global-devrules: ${status}; no Cursor Safeguard configuration was changed.\n`);
  return { exitCode: 2 };
}

function combinedStatus(core, checks, command, apply) {
  if (core.status === 'fail' || checks.some((check) => !check.ok)) return 'fail';
  if (command === 'install' && !apply) return 'dry-run';
  return core.status || 'pass';
}

export async function runGlobalDevrulesWrapper(argv, io = {}, options = {}) {
  const output = {
    stdout: io.stdout || ((value) => process.stdout.write(value)),
    stderr: io.stderr || ((value) => process.stderr.write(value)),
  };
  const spawn = options.spawnSyncImpl || spawnSync;
  const parsed = parseArgs(argv, options.environment || process.env);
  const corePath = options.corePath || DEFAULT_CORE;
  const templateRoot = options.templateRoot || DEFAULT_TEMPLATE_ROOT;
  if (parsed.surface === 'hermes') {
    const { runHermesCli } = await import('../integrations/hermes-host/install.mjs');
    return runHermesCli(argv, output, { templateRoot, environment: options.environment });
  }
  const managesCursor = ['all', 'cursor'].includes(parsed.surface)
    && ['install', 'audit'].includes(parsed.command);

  if (!managesCursor) {
    const delegated = spawn(process.execPath, [corePath, ...argv], {
      stdio: 'inherit',
      windowsHide: true,
    });
    if (delegated?.error) return coreFailure(output);
    return { exitCode: Number.isInteger(delegated?.status) ? delegated.status : 1 };
  }

  const coreResult = spawn(process.execPath, [corePath, ...jsonArgs(argv)], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'pipe'],
    maxBuffer: 10_000_000,
    windowsHide: true,
  });
  if (coreResult?.error) return coreFailure(output);
  let core;
  try {
    core = JSON.parse(String(coreResult?.stdout || ''));
  } catch {
    return coreFailure(output, 'core-returned-invalid-json');
  }

  const actions = [];
  let checks;
  if (parsed.command === 'install') {
    await (options.planCursor || planCursorSafeguard)(templateRoot, parsed.cursorHome, actions);
    if (parsed.apply) await (options.applyActions || applyCursorSafeguardActions)(actions);
    checks = parsed.apply
      ? await (options.auditCursor || auditCursorSafeguard)(templateRoot, parsed.cursorHome)
      : [
        { name: 'cursor-safeguard-write-plan', ok: true, detail: `${actions.length} file(s) would change` },
        { name: 'cursor-safeguard-fail-closed-plan', ok: true, detail: 'beforeShellExecution + beforeReadFile + beforeMCPExecution' },
      ];
  } else {
    checks = await (options.auditCursor || auditCursorSafeguard)(templateRoot, parsed.cursorHome);
  }

  const result = {
    ...core,
    cursorHome: parsed.cursorHome,
    status: combinedStatus(core, checks, parsed.command, parsed.apply),
    actions: [...(core.actions || []), ...publicCursorSafeguardActions(actions)],
    checks: [...(core.checks || []), ...checks],
  };
  if (parsed.json) output.stdout(`${JSON.stringify(result, null, 2)}\n`);
  else output.stdout(render(result));
  return { exitCode: result.status === 'fail' ? 1 : 0, result };
}

async function main() {
  const outcome = await runGlobalDevrulesWrapper(process.argv.slice(2));
  process.exitCode = outcome.exitCode;
}

const CURRENT_FILE = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(CURRENT_FILE)) {
  main().catch(() => {
    process.stderr.write('global-devrules: Safeguard wrapper failed closed; no additional host configuration was changed.\n');
    process.exitCode = 2;
  });
}
