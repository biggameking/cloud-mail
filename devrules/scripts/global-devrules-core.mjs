#!/usr/bin/env node
import fs from 'node:fs/promises';
import { managedBlock, upsertManagedBlock, hasValidManagedBlock } from './devrules-lib/global-managed-entry.mjs';
import { CODEX_HOOK_FILE, CURSOR_HOOK_FILE, CODEX_EVENTS, CURSOR_EVENTS, normalizedCodexHooks, normalizedCursorHooks, hasCodexHook, hasExactCodexStopHook, hasExactCodexEvent, hasExactCursorHook, hookConfigIssue } from './devrules-lib/global-hook-config.mjs';

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditClaudeCode,
  installClaudeCode,
} from './devrules-lib/global-claude-code.mjs';
import {
  auditWorkbuddy,
  installWorkbuddy,
} from './devrules-lib/global-workbuddy.mjs';
import {
  auditGlobalRoutingRuntimeAssets,
  planGlobalRoutingRuntimeAssets,
} from './devrules-lib/global-routing-runtime-assets.mjs';
import {
  auditGlobalManagedSkills,
  planGlobalManagedSkills,
} from './devrules-lib/global-managed-skills.mjs';
import {
  auditCodexSubagentProfiles,
  planCodexSubagentProfiles,
} from './devrules-lib/global-codex-subagent-profiles.mjs';
import { auditPi, planInstallPi } from './devrules-lib/global-pi.mjs';
import { cursorAgentCliAuditCheck, probeCursorAgentCli } from './devrules-lib/global-cursor-agent.mjs';
import { loadDeviceAgentCapabilities } from './devrules-lib/device-agent-capabilities.mjs';
import {
  activateDsh,
  auditDsh,
  deactivateDsh,
  planInstallDsh,
  shouldManageDshSurface,
  uninstallDsh,
} from './devrules-lib/global-dsh.mjs';
import { replaceManagedDirectory } from './devrules-lib/managed-directory-install.mjs';
import { probeDshCompatibility } from './devrules-lib/dsh-compatibility.mjs';
import { resolveRuntimeLocation } from './devrules-lib/runtime-location.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_LOCATION = await resolveRuntimeLocation({ fallbackTemplateRoot: path.resolve(SCRIPT_DIR, '..') });
const TEMPLATE_ROOT = RUNTIME_LOCATION.templateRoot;

const CODEX_HOOK_SOURCE = path.join(TEMPLATE_ROOT, 'hooks', 'codex-global-code-health-hook.mjs');
const CURSOR_HOOK_SOURCE = path.join(TEMPLATE_ROOT, 'hooks', 'cursor-global-routing-hook.mjs');
const MAINTENANCE_CORE_SOURCE = path.join(TEMPLATE_ROOT, 'hooks', 'device-maintenance-bootstrap-core.mjs');
const MAINTENANCE_CORE_FILE = 'device-maintenance-bootstrap-core.mjs';

function parseArgs(argv) {
  const args = {
    command: 'install',
    surface: 'all',
    codexHome: process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
    cursorHome: process.env.CURSOR_HOME || path.join(os.homedir(), '.cursor'),
    claudeHome: process.env.CLAUDE_HOME || path.join(os.homedir(), '.claude'),
    workbuddyHome: process.env.WORKBUDDY_CONFIG_DIR || path.join(os.homedir(), '.workbuddy'),
    piHome: process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), '.pi', 'agent'),
    dshHome: process.env.DSH_HOME || path.join(os.homedir(), '.dsh'),
    dshCommand: process.env.DSH_COMMAND || 'dsh',
    activate: false,
    apply: false,
    json: false,
  };
  const values = [...argv];
  if (values[0] && !values[0].startsWith('-')) args.command = values.shift();
  while (values.length > 0) {
    const token = values.shift();
    if (token === '--codex-home') args.codexHome = values.shift();
    else if (token === '--cursor-home') args.cursorHome = values.shift();
    else if (token === '--claude-home') args.claudeHome = values.shift();
    else if (token === '--workbuddy-home') args.workbuddyHome = values.shift();
    else if (token === '--pi-home') args.piHome = values.shift();
    else if (token === '--dsh-home') args.dshHome = values.shift();
    else if (token === '--dsh-command') args.dshCommand = values.shift();
    else if (token === '--activate') args.activate = true;
    else if (token === '--surface') args.surface = values.shift();
    else if (token === '--apply') args.apply = true;
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!['all', 'codex', 'cursor', 'claude-code', 'workbuddy', 'pi', 'dsh'].includes(args.surface)) {
    throw new Error('--surface must be all, codex, cursor, claude-code, workbuddy, pi, or dsh');
  }
  if (!args.codexHome) throw new Error('--codex-home requires a path');
  if (!args.cursorHome) throw new Error('--cursor-home requires a path');
  if (!args.claudeHome) throw new Error('--claude-home requires a path');
  if (!args.workbuddyHome) throw new Error('--workbuddy-home requires a path');
  if (!args.piHome) throw new Error('--pi-home requires a path');
  if (!args.dshHome) throw new Error('--dsh-home requires a path');
  if (!args.dshCommand) throw new Error('--dsh-command requires an executable name or path');
  if (args.activate && (!args.apply || args.surface !== 'dsh' || args.command !== 'install')) {
    throw new Error('--activate requires install --surface dsh --apply');
  }
  args.codexHome = path.resolve(args.codexHome);
  args.cursorHome = path.resolve(args.cursorHome);
  args.claudeHome = path.resolve(args.claudeHome);
  args.workbuddyHome = path.resolve(args.workbuddyHome);
  args.piHome = path.resolve(args.piHome);
  args.dshHome = path.resolve(args.dshHome);
  return args;
}

function usage() {
  return `global-devrules.mjs

Usage:
  node devrules/scripts/global-devrules.mjs install [--surface all|codex|cursor|claude-code|workbuddy|pi|dsh] [--workbuddy-home <dir>] [--dsh-home <dir>] [--dsh-command <path>] [--activate] [--apply] [--json]
  node devrules/scripts/global-devrules.mjs audit [--surface all|codex|cursor|claude-code|workbuddy|pi|dsh] [--workbuddy-home <dir>] [--dsh-home <dir>] [--json]
  node devrules/scripts/global-devrules.mjs compatibility --surface dsh [--dsh-home <dir>] [--dsh-command <path>] [--json]
  node devrules/scripts/global-devrules.mjs uninstall --surface dsh [--dsh-home <dir>] [--apply] [--json]

Install is a dry-run unless --apply is present. Existing AGENTS.md and hook
configuration are preserved outside the managed devrules block and hook entries.
Default --surface is all (Codex + Cursor + Claude Code + Pi, plus DSH only when
its home already exists). WorkBuddy requires an explicit --surface workbuddy.
DSH activation and profile dependency installation remain device-local explicit
actions.`;
}

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function readText(target, fallback = '') {
  try {
    return await fs.readFile(target, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function readJsonState(target, fallback = {}) {
  let text;
  try {
    text = await fs.readFile(target, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, valid: true, value: fallback, text: '' };
    throw error;
  }
  try {
    return { exists: true, valid: true, value: JSON.parse(text), text };
  } catch {
    return { exists: true, valid: false, value: fallback, text };
  }
}

function render(result) {
  const lines = [
    `Global devrules ${result.command}: ${result.status.toUpperCase()}`,
  ];
  if (result.codexHome) lines.push(`Codex home: ${result.codexHome}`);
  if (result.cursorHome) lines.push(`Cursor home: ${result.cursorHome}`);
  if (result.claudeHome) lines.push(`Claude Code home: ${result.claudeHome}`);
  if (result.piHome) lines.push(`Pi home: ${result.piHome}`);
  for (const check of result.checks) lines.push(`${check.ok ? 'OK' : 'MISSING'} ${check.name}: ${check.detail}`);
  for (const action of result.actions ?? []) lines.push(`${action.kind.toUpperCase()} ${action.path}`);
  if (result.command === 'install' && !result.applied && result.actions?.length > 0) {
    lines.push('Dry-run only; pass --apply to write these changes.');
  }
  return lines.join('\n');
}

async function auditCodex(codexHome) {
  const agentsPath = path.join(codexHome, 'AGENTS.md');
  const hooksPath = path.join(codexHome, 'hooks.json');
  const hookPath = path.join(codexHome, 'hooks', CODEX_HOOK_FILE);
  const maintenancePath = path.join(codexHome, 'hooks', MAINTENANCE_CORE_FILE);
  const agents = await readText(agentsPath);
  const hooksState = await readJsonState(hooksPath, {});
  const hooks = hooksState.value;
  const expectedHook = await readText(CODEX_HOOK_SOURCE);
  const installedHook = await readText(hookPath);
  const expectedMaintenance = await readText(MAINTENANCE_CORE_SOURCE);
  const installedMaintenance = await readText(maintenancePath);
  return [
    { name: 'codex-hooks-json-valid', ok: hooksState.valid && !hookConfigIssue(hooks, 'codex'), detail: hooksPath },
    { name: 'codex-managed-agents-block', ok: hasValidManagedBlock(agents), detail: agentsPath },
    { name: 'codex-hook-asset', ok: Boolean(expectedHook) && installedHook === expectedHook, detail: hookPath },
    ...await auditGlobalManagedSkills(TEMPLATE_ROOT, codexHome, 'codex'),
    ...await auditCodexSubagentProfiles(TEMPLATE_ROOT, codexHome),
    ...await auditGlobalRoutingRuntimeAssets(TEMPLATE_ROOT, codexHome, 'codex'),
    { name: 'codex-maintenance-bootstrap-asset', ok: Boolean(expectedMaintenance) && installedMaintenance === expectedMaintenance, detail: maintenancePath },
    { name: 'codex-session-start-hook', ok: hasCodexHook(hooks, 'SessionStart', hookPath), detail: hooksPath },
    { name: 'codex-prompt-routing-hook', ok: hasCodexHook(hooks, 'UserPromptSubmit', hookPath), detail: hooksPath },
    { name: 'codex-pretool-gate-hook', ok: hasExactCodexEvent(hooks, 'PreToolUse', hookPath, CODEX_EVENTS.PreToolUse), detail: hooksPath },
    { name: 'codex-posttool-routing-hook', ok: hasExactCodexEvent(hooks, 'PostToolUse', hookPath, CODEX_EVENTS.PostToolUse), detail: hooksPath },
    { name: 'codex-completion-gate-hook', ok: hasExactCodexStopHook(hooks, hookPath), detail: hooksPath },
  ];
}

async function auditCursor(cursorHome) {
  const hooksPath = path.join(cursorHome, 'hooks.json');
  const hookPath = path.join(cursorHome, 'hooks', CURSOR_HOOK_FILE);
  const maintenancePath = path.join(cursorHome, 'hooks', MAINTENANCE_CORE_FILE);
  const hooksState = await readJsonState(hooksPath, {});
  const hooks = hooksState.value;
  const expectedHook = await readText(CURSOR_HOOK_SOURCE);
  const installedHook = await readText(hookPath);
  const expectedMaintenance = await readText(MAINTENANCE_CORE_SOURCE);
  const installedMaintenance = await readText(maintenancePath);
  const cliProbe = await probeCursorAgentCli();
  const cursorAgentRequired = loadDeviceAgentCapabilities({ templateRoot: TEMPLATE_ROOT }).cursorAgentCli === 'required';
  const checks = [
    { name: 'cursor-hooks-json-valid', ok: hooksState.valid && !hookConfigIssue(hooks, 'cursor'), detail: hooksPath },
    { name: 'cursor-hooks-version', ok: hooksState.valid && hooks?.version === 1, detail: hooksPath },
    { name: 'cursor-hook-asset', ok: Boolean(expectedHook) && installedHook === expectedHook, detail: hookPath },
    ...await auditGlobalManagedSkills(TEMPLATE_ROOT, cursorHome, 'cursor'),
    ...await auditGlobalRoutingRuntimeAssets(TEMPLATE_ROOT, cursorHome, 'cursor'),
    { name: 'cursor-maintenance-bootstrap-asset', ok: Boolean(expectedMaintenance) && installedMaintenance === expectedMaintenance, detail: maintenancePath },
    cursorAgentCliAuditCheck(cliProbe, { required: cursorAgentRequired }),
  ];
  for (const [event, meta] of Object.entries(CURSOR_EVENTS)) {
    checks.push({
      name: `cursor-${event}-hook`,
      ok: hooksState.valid && hasExactCursorHook(hooks, event, meta, cursorHome),
      detail: hooksPath,
    });
  }
  return checks;
}

async function installCodex(codexHome, apply, actions) {
  if (!(await pathExists(CODEX_HOOK_SOURCE))) throw new Error(`Hook template is missing: ${CODEX_HOOK_SOURCE}`);
  if (!(await pathExists(MAINTENANCE_CORE_SOURCE))) throw new Error(`Maintenance bootstrap core is missing: ${MAINTENANCE_CORE_SOURCE}`);
  const agentsPath = path.join(codexHome, 'AGENTS.md');
  const hooksPath = path.join(codexHome, 'hooks.json');
  const hookPath = path.join(codexHome, 'hooks', CODEX_HOOK_FILE);
  const maintenancePath = path.join(codexHome, 'hooks', MAINTENANCE_CORE_FILE);
  const currentAgents = await readText(agentsPath);
  const nextAgents = upsertManagedBlock(currentAgents, managedBlock());
  const currentHook = await readText(hookPath);
  const nextHook = await readText(CODEX_HOOK_SOURCE);
  const currentMaintenance = await readText(maintenancePath);
  const nextMaintenance = await readText(MAINTENANCE_CORE_SOURCE);
  const hooksState = await readJsonState(hooksPath, {});
  if (!hooksState.valid) throw new Error(`Codex hooks configuration is not valid JSON: ${hooksPath}`);
  const nextHooks = normalizedCodexHooks(hooksState.value, hookPath);
  const currentHooksText = hooksState.text;
  const nextHooksText = `${JSON.stringify(nextHooks, null, 2)}\n`;
  if (currentAgents !== nextAgents) actions.push({ kind: currentAgents ? 'update' : 'create', path: agentsPath, content: nextAgents });
  if (currentHook !== nextHook) actions.push({ kind: currentHook ? 'update' : 'create', path: hookPath, content: nextHook });
  await planGlobalManagedSkills(TEMPLATE_ROOT, codexHome, 'codex', actions);
  await planCodexSubagentProfiles(TEMPLATE_ROOT, codexHome, actions);
  await planGlobalRoutingRuntimeAssets(TEMPLATE_ROOT, codexHome, actions, 'codex');
  if (currentMaintenance !== nextMaintenance) actions.push({ kind: currentMaintenance ? 'update' : 'create', path: maintenancePath, content: nextMaintenance });
  if (currentHooksText !== nextHooksText) actions.push({ kind: (await pathExists(hooksPath)) ? 'update' : 'create', path: hooksPath, content: nextHooksText });
}

async function installCursor(cursorHome, apply, actions) {
  if (!(await pathExists(CURSOR_HOOK_SOURCE))) throw new Error(`Hook template is missing: ${CURSOR_HOOK_SOURCE}`);
  if (!(await pathExists(MAINTENANCE_CORE_SOURCE))) throw new Error(`Maintenance bootstrap core is missing: ${MAINTENANCE_CORE_SOURCE}`);
  const hooksPath = path.join(cursorHome, 'hooks.json');
  const hookPath = path.join(cursorHome, 'hooks', CURSOR_HOOK_FILE);
  const maintenancePath = path.join(cursorHome, 'hooks', MAINTENANCE_CORE_FILE);
  const currentHook = await readText(hookPath);
  const nextHook = await readText(CURSOR_HOOK_SOURCE);
  const currentMaintenance = await readText(maintenancePath);
  const nextMaintenance = await readText(MAINTENANCE_CORE_SOURCE);
  const hooksState = await readJsonState(hooksPath, {});
  if (!hooksState.valid) throw new Error(`Cursor hooks configuration is not valid JSON: ${hooksPath}`);
  const nextHooks = normalizedCursorHooks(hooksState.value, cursorHome);
  const currentHooksText = hooksState.text;
  const nextHooksText = `${JSON.stringify(nextHooks, null, 2)}\n`;
  if (currentHook !== nextHook) actions.push({ kind: currentHook ? 'update' : 'create', path: hookPath, content: nextHook });
  await planGlobalManagedSkills(TEMPLATE_ROOT, cursorHome, 'cursor', actions);
  await planGlobalRoutingRuntimeAssets(TEMPLATE_ROOT, cursorHome, actions, 'cursor');
  if (currentMaintenance !== nextMaintenance) actions.push({ kind: currentMaintenance ? 'update' : 'create', path: maintenancePath, content: nextMaintenance });
  if (currentHooksText !== nextHooksText) actions.push({ kind: (await pathExists(hooksPath)) ? 'update' : 'create', path: hooksPath, content: nextHooksText });
}

async function audit(args) {
  const checks = [];
  if (args.surface === 'all' || args.surface === 'codex') checks.push(...await auditCodex(args.codexHome));
  if (args.surface === 'all' || args.surface === 'cursor') checks.push(...await auditCursor(args.cursorHome));
  if (args.surface === 'all' || args.surface === 'claude-code') {
    checks.push(...await auditClaudeCode(TEMPLATE_ROOT, args.claudeHome));
    checks.push(...await auditGlobalManagedSkills(TEMPLATE_ROOT, args.claudeHome, 'claude-code'));
  }
  if (args.surface === 'all' || args.surface === 'pi') checks.push(...await auditPi(TEMPLATE_ROOT, args.piHome));
  // WorkBuddy is deliberately excluded from --surface all, following the hermes
  // precedent: a newly onboarded host is not silently folded into device-wide
  // installs. It requires an explicit --surface workbuddy.
  if (args.surface === 'workbuddy') {
    checks.push(...await auditWorkbuddy(TEMPLATE_ROOT, args.workbuddyHome));
    checks.push(...await auditGlobalManagedSkills(TEMPLATE_ROOT, args.workbuddyHome, 'workbuddy'));
  }
  if (await shouldManageDshSurface(args.surface, args.dshHome)) {
    checks.push(...await auditDsh(TEMPLATE_ROOT, args.dshHome));
  }
  return {
    command: 'audit',
    surface: args.surface,
    codexHome: args.codexHome,
    cursorHome: args.cursorHome,
    claudeHome: args.claudeHome,
    workbuddyHome: args.workbuddyHome,
    piHome: args.piHome,
    dshHome: args.dshHome,
    status: checks.every((check) => check.ok) ? 'pass' : 'fail',
    checks,
  };
}

async function install(args) {
  const actions = [];
  if (args.surface === 'all' || args.surface === 'codex') await installCodex(args.codexHome, args.apply, actions);
  if (args.surface === 'all' || args.surface === 'cursor') await installCursor(args.cursorHome, args.apply, actions);
  if (args.surface === 'all' || args.surface === 'claude-code') {
    await installClaudeCode(TEMPLATE_ROOT, args.claudeHome, actions);
    await planGlobalManagedSkills(TEMPLATE_ROOT, args.claudeHome, 'claude-code', actions);
  }
  if (args.surface === 'all' || args.surface === 'pi') {
    await planInstallPi(TEMPLATE_ROOT, args.piHome, actions);
  }
  if (args.surface === 'workbuddy') {
    await installWorkbuddy(TEMPLATE_ROOT, args.workbuddyHome, actions);
    await planGlobalManagedSkills(TEMPLATE_ROOT, args.workbuddyHome, 'workbuddy', actions);
  }
  if (await shouldManageDshSurface(args.surface, args.dshHome)) {
    await planInstallDsh(TEMPLATE_ROOT, args.dshHome, actions);
  }
  if (args.apply) {
    for (const action of actions) {
      if (action.kind === 'replace-directory') {
        await replaceManagedDirectory(action);
      } else {
        await fs.mkdir(path.dirname(action.path), { recursive: true });
        await fs.writeFile(action.path, action.content, 'utf8');
      }
    }
  }
  const activation = args.activate ? await activateDsh(TEMPLATE_ROOT, args.dshHome, args.dshCommand) : null;
  const checks = args.apply
    ? (await audit(args)).checks
    : [
      { name: 'managed-write-plan', ok: true, detail: `${actions.length} file(s) would change` },
      { name: 'preserve-existing-content', ok: true, detail: 'Only managed AGENTS blocks and named hook entries are owned' },
    ];
  return {
    command: 'install',
    surface: args.surface,
    codexHome: args.codexHome,
    cursorHome: args.cursorHome,
    claudeHome: args.claudeHome,
    piHome: args.piHome,
    dshHome: args.dshHome,
    applied: args.apply,
    status: args.apply ? (checks.every((check) => check.ok) ? 'pass' : 'fail') : 'dry-run',
    actions: actions.map(({ content, files, ...action }) => ({
      ...action,
      ...(files ? { fileCount: files.length } : {}),
    })),
    ...(activation ? { activation } : {}),
    checks,
  };
}

async function uninstall(args) {
  if (args.surface !== 'dsh') throw new Error('uninstall currently requires --surface dsh');
  const managed = [path.join(args.dshHome, '.devrules', 'dsh-bundle'), path.join(args.dshHome, '.agent-presets', 'devrules-standard')];
  const existing = [];
  for (const target of managed) if (await pathExists(target)) existing.push(target);
  if (args.apply) await deactivateDsh(args.dshHome, args.dshCommand);
  const removed = args.apply ? await uninstallDsh(args.dshHome) : [];
  return {
    command: 'uninstall', surface: 'dsh', dshHome: args.dshHome, applied: args.apply,
    status: args.apply ? 'pass' : 'dry-run',
    actions: (args.apply ? removed : existing).map((target) => ({ kind: 'remove-managed-directory', path: target })),
  };
}

async function compatibility(args) {
  if (args.surface !== 'dsh') throw new Error('compatibility currently requires --surface dsh');
  const probe = await probeDshCompatibility(TEMPLATE_ROOT, args.dshHome, args.dshCommand);
  return {
    command: 'compatibility', surface: 'dsh', dshHome: args.dshHome,
    status: probe.admitted ? 'pass' : 'fail', compatibility: probe,
    checks: probe.capabilities.map((capability) => ({
      name: capability.name, ok: capability.ok, detail: capability.detail,
    })),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  let result;
  if (args.command === 'install') result = await install(args);
  else if (args.command === 'audit') result = await audit(args);
  else if (args.command === 'uninstall') result = await uninstall(args);
  else if (args.command === 'compatibility') result = await compatibility(args);
  else throw new Error(`Unknown command: ${args.command}`);
  process.stdout.write(args.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
  if (result.status === 'fail') process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`global-devrules: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
});
