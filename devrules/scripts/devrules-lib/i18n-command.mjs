import path from 'node:path';
import process from 'node:process';
import {
  applyInitPlan,
  buildInitPlan,
  discoverI18nProject,
  loadI18nConfig,
} from './i18n/config.mjs';
import {
  createI18nSnapshot,
  runApprove,
  runDiff,
  runPlan,
  runScan,
  runValidate,
} from './i18n/engine.mjs';
import { recordRuntimeEvidence, runI18nAudit } from './i18n/audit.mjs';
import { resolveRepoPath, writeJson } from './i18n/support.mjs';

export const I18N_USAGE = `devrules i18n

Usage:
  devrules i18n discover [--repo <dir>] [--json]
  devrules i18n init [--repo <dir>] [--source-locale <id>] [--locale <id> ...] [--dry-run|--apply] [--json]
  devrules i18n scan [--repo <dir>] [--dry-run|--apply] [--json]
  devrules i18n surface [--repo <dir>] [--dry-run|--apply] [--json]
  devrules i18n diff [--repo <dir>] [--dry-run|--apply] [--json]
  devrules i18n plan [--repo <dir>] [--dry-run|--apply] [--json]
  devrules i18n validate [--repo <dir>] [--dry-run|--apply] [--json]
  devrules i18n evidence --repo <dir> --input <json> [--dry-run|--apply] [--json]
  devrules i18n approve [--repo <dir>] [--dry-run|--apply] [--json]
  devrules i18n audit [--repo <dir>] [--stage static|runtime] [--dry-run|--apply] [--json]

Writes default to dry-run. init --apply writes only devrules/config.json and
generated reports. Other apply commands write only configured i18n reports.
The runner never calls a translation provider and never rewrites product source.
`;

export async function runI18nCli(argv, io = {}) {
  const { command, options } = parseI18nArgs(argv);
  if (!command || command === 'help' || options.help) {
    (io.log || console.log)(I18N_USAGE.trimEnd());
    return { ok: true, command: 'help', exitCode: 0 };
  }
  const result = await runI18nCommand(command, options);
  if (options.json) (io.log || console.log)(JSON.stringify(result, null, 2));
  else (io.log || console.log)(renderI18nResult(result));
  if (result.exitCode && io.setExitCode) io.setExitCode(result.exitCode);
  else if (result.exitCode) process.exitCode = result.exitCode;
  return result;
}

export async function runI18nCommand(command, options = {}) {
  const repoPath = path.resolve(String(options.repo || process.cwd()));
  if (command === 'discover') {
    const discovery = await discoverI18nProject(repoPath);
    return {
      ok: discovery.issues.length === 0,
      command,
      mode: 'read-only',
      repo: repoPath,
      ...discovery,
      exitCode: discovery.issues.length ? 2 : 0,
    };
  }
  if (command === 'init') return runInit(repoPath, options);
  const config = await loadI18nConfig(repoPath, options);
  if (command === 'scan') return (await runScan(repoPath, config, options)).result;
  if (command === 'diff') return (await runDiff(repoPath, config, options)).result;
  if (command === 'plan') return (await runPlan(repoPath, config, options)).result;
  if (command === 'validate') return (await runValidate(repoPath, config, options)).result;
  if (command === 'approve') return (await runApprove(repoPath, config, options)).result;
  if (command === 'audit') return runI18nAudit(repoPath, config, options);
  if (command === 'evidence') return recordRuntimeEvidence(repoPath, config, options);
  if (command === 'surface' || command === 'surface-tree') return runSurface(repoPath, config, options);
  throw new Error(`Unknown i18n command: ${command}`);
}

async function runInit(repoPath, options) {
  const plan = await buildInitPlan(repoPath, options);
  const apply = options.apply === true && options.dryRun !== true;
  const actions = [{
    action: apply && plan.readyToApply ? 'write' : plan.readyToApply ? 'would_write' : 'blocked',
    path: plan.configPath,
  }];
  let bootstrap = null;
  if (apply && plan.readyToApply) {
    await applyInitPlan(repoPath, plan);
    const config = await loadI18nConfig(repoPath, options);
    const scanned = await runScan(repoPath, config, { apply: true });
    const planned = await runPlan(repoPath, config, { apply: true });
    bootstrap = {
      inventoryDigest: scanned.result.inventoryDigest,
      units: scanned.result.units,
      surfaces: scanned.result.surfaceTree,
      translationJobs: planned.result.jobs,
    };
    actions.push(...scanned.result.actions, ...planned.result.actions);
  }
  return {
    ok: plan.readyToApply,
    command: 'init',
    mode: apply ? 'apply' : 'dry-run',
    repo: repoPath,
    readyToApply: plan.readyToApply,
    discovery: plan.discovery,
    proposed: plan.proposed,
    issues: plan.issues,
    bootstrap,
    actions,
    exitCode: plan.readyToApply ? 0 : 2,
  };
}

async function runSurface(repoPath, config, options) {
  const snapshot = await createI18nSnapshot(repoPath, config);
  const actions = [{ action: options.apply ? 'write' : 'would_write', path: config.surfaceTree }];
  if (options.apply) {
    await writeJson(resolveRepoPath(repoPath, config.surfaceTree, 'i18n surface-tree path'), snapshot.surfaceTree);
  }
  return {
    ok: snapshot.surfaceTree.unresolved.length === 0,
    command: 'surface',
    mode: options.apply ? 'apply' : 'dry-run',
    repo: repoPath,
    surfaceTreePath: config.surfaceTree,
    inventoryDigest: snapshot.inventory.inventoryDigest,
    ...snapshot.surfaceTree,
    actions,
    exitCode: snapshot.surfaceTree.unresolved.length ? 2 : 0,
  };
}

export function parseI18nArgs(argv) {
  const positionals = [];
  const options = {};
  const repeatable = new Set(['source', 'resource', 'exclude', 'locale']);
  const flags = new Set(['apply', 'dry-run', 'dryRun', 'json', 'help']);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const equalIndex = token.indexOf('=');
    const rawKey = token.slice(2, equalIndex < 0 ? undefined : equalIndex);
    const key = rawKey.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    let value;
    if (equalIndex >= 0) value = token.slice(equalIndex + 1);
    else if (flags.has(rawKey) || flags.has(key)) value = true;
    else {
      value = argv[index + 1];
      index += 1;
    }
    if (value == null) throw new Error(`Missing value for --${rawKey}`);
    if (repeatable.has(rawKey)) options[key] = [...(options[key] || []), String(value)];
    else options[key] = value;
  }
  if (options.dryRun) options.apply = false;
  return { command: positionals[0], positionals: positionals.slice(1), options };
}

export function renderI18nResult(result) {
  const lines = [`i18n ${result.command} (${result.mode || 'read-only'}): ${result.ok ? 'PASS' : 'BLOCKED'}`];
  if (result.repo) lines.push(`repo: ${result.repo}`);
  if (result.inventoryDigest) lines.push(`inventory: ${result.inventoryDigest}`);
  if (result.summary?.errors != null) lines.push(`findings: ${result.summary.errors} errors, ${result.summary.warnings || 0} warnings`);
  if (result.units?.total != null) {
    lines.push(`units: ${result.units.total} (${result.units.fromResources} resource, ${result.units.fromSourceScan} hardcoded)`);
  }
  if (result.jobs?.jobs != null) {
    lines.push(`jobs: ${result.jobs.jobs}; implementation=${result.jobs.implementationRequired || 0}; review=${result.jobs.reviewRequired || 0}`);
  }
  for (const issue of (result.issues || []).slice(0, 10)) lines.push(`- [${issue.code}] ${issue.message || ''}`.trimEnd());
  for (const error of (result.errors || []).slice(0, 10)) lines.push(`- [${error.code}] ${error.message || error.path || error.key || ''}`.trimEnd());
  for (const action of result.actions || []) lines.push(`${action.action}: ${action.path}`);
  return lines.join('\n');
}
