import path from 'node:path';
import process from 'node:process';
import {
  applyUiInitPlan,
  buildUiInitPlan,
  discoverUiProject,
  loadUiConfig,
} from './ui/config.mjs';
import {
  runUiActivate,
  runUiAnalyze,
  runUiApprove,
  runUiAudit,
  runUiContract,
  runUiEvidence,
  runUiPlan,
  runUiSurface,
  runUiValidate,
} from './ui/engine.mjs';

export const UI_USAGE = `devrules ui

Usage:
  devrules ui discover [--repo <dir>] [--json]
  devrules ui init [--repo <dir>] [--source <glob> ...] [--authority <path> ...] [--dry-run|--apply] [--json]
  devrules ui surface [--repo <dir>] [--dry-run|--apply] [--json]
  devrules ui analyze [--repo <dir>] [--dry-run|--apply] [--json]
  devrules ui plan [--repo <dir>] [--dry-run|--apply] [--json]
  devrules ui validate [--repo <dir>] [--dry-run|--apply] [--json]
  devrules ui contract --repo <dir> --input <json> [--dry-run|--apply] [--json]
  devrules ui activate --repo <dir> --input <json> [--dry-run|--apply] [--json]
  devrules ui evidence --repo <dir> --input <json> [--dry-run|--apply] [--json]
  devrules ui approve [--repo <dir>] [--dry-run|--apply] [--json]
  devrules ui audit [--repo <dir>] [--stage static|runtime] [--dry-run|--apply] [--json]

Writes default to dry-run. init --apply writes only devrules/config.json and
generated UI reports. Other apply commands write only configured UI reports.
The runner never rewrites product source. Visual heuristics are guidance unless
the project explicitly promotes a named rule through ui.blockingRules.
A classified UI plan also emits a product-first Agent context. Runtime approval
prints the strongest affected-surface completion claim supported by current
classification and evidence; it never grants product-wide release authority.
`;

export async function runUiCli(argv, io = {}) {
  const { command, options } = parseUiArgs(argv);
  if (!command || command === 'help' || options.help) {
    (io.log || console.log)(UI_USAGE.trimEnd());
    return { ok: true, command: 'help', exitCode: 0 };
  }
  const result = await runUiCommand(command, options);
  if (options.json) (io.log || console.log)(JSON.stringify(result, null, 2));
  else (io.log || console.log)(renderUiResult(result));
  if (result.exitCode && io.setExitCode) io.setExitCode(result.exitCode);
  else if (result.exitCode) process.exitCode = result.exitCode;
  return result;
}

export async function runUiCommand(command, options = {}) {
  const repoPath = path.resolve(String(options.repo || process.cwd()));
  if (command === 'discover') {
    const discovery = await discoverUiProject(repoPath);
    return {
      ok: true,
      command,
      mode: 'read-only',
      repo: repoPath,
      status: discovery.issues.length ? 'ready_with_guidance' : 'ready',
      ...discovery,
      exitCode: 0,
    };
  }
  if (command === 'init') return runInit(repoPath, options);
  const config = await loadUiConfig(repoPath, options);
  if (command === 'surface' || command === 'graph') return (await runUiSurface(repoPath, config, options)).result;
  if (command === 'analyze') return (await runUiAnalyze(repoPath, config, options)).result;
  if (command === 'plan') return (await runUiPlan(repoPath, config, options)).result;
  if (command === 'validate') return (await runUiValidate(repoPath, config, options)).result;
  if (command === 'contract') return runUiContract(repoPath, config, options);
  if (command === 'activate') return runUiActivate(repoPath, config, options);
  if (command === 'evidence') return runUiEvidence(repoPath, config, options);
  if (command === 'approve') return runUiApprove(repoPath, config, options);
  if (command === 'audit') return runUiAudit(repoPath, config, options);
  throw new Error(`Unknown ui command: ${command}`);
}

async function runInit(repoPath, options) {
  const plan = await buildUiInitPlan(repoPath, options);
  const apply = options.apply === true && options.dryRun !== true;
  const actions = [{
    action: apply && plan.readyToApply ? 'write' : plan.readyToApply ? 'would_write' : 'blocked',
    path: plan.configPath,
  }];
  let bootstrap = null;
  if (apply && plan.readyToApply) {
    await applyUiInitPlan(repoPath, plan);
    const config = await loadUiConfig(repoPath, options);
    const planned = await runUiPlan(repoPath, config, { apply: true });
    bootstrap = {
      sourceDigest: planned.snapshot.graph.sourceDigest,
      authorityDigest: planned.snapshot.graph.authority.digest,
      surfaceDigest: planned.snapshot.graph.surfaceDigest,
      analysisDigest: planned.snapshot.analysis.analysisDigest,
      planDigest: planned.snapshot.plan.planDigest,
      agentContextStatus: planned.snapshot.plan.agentContext?.status || '',
      status: planned.snapshot.analysis.status,
      surfaces: planned.snapshot.graph.summary,
      findings: planned.snapshot.analysis.summary,
    };
    actions.push(...planned.result.actions);
  }
  return {
    ok: plan.readyToApply,
    command: 'init',
    mode: apply ? 'apply' : 'dry-run',
    repo: repoPath,
    readyToApply: plan.readyToApply,
    status: plan.issues.some((item) => item.level === 'review' || item.level === 'guidance')
      ? 'ready_with_guidance'
      : 'ready',
    discovery: plan.discovery,
    proposed: plan.proposed,
    issues: plan.issues,
    bootstrap,
    actions,
    exitCode: plan.readyToApply ? 0 : 2,
  };
}

export function parseUiArgs(argv) {
  const positionals = [];
  const options = {};
  const repeatable = new Set(['source', 'exclude', 'authority', 'blocking-rule', 'evidence-dimension']);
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

export function renderUiResult(result) {
  const lines = [`ui ${result.command} (${result.mode || 'read-only'}): ${String(result.status || (result.ok ? 'ready' : 'approval_blocked')).toUpperCase()}`];
  if (result.repo) lines.push(`repo: ${result.repo}`);
  if (result.surfaceDigest) lines.push(`surface: ${result.surfaceDigest}`);
  if (result.agentContext?.status) {
    lines.push(`agent context: ${result.agentContext.status}`);
    if (result.agentContext.contextDigest) lines.push(`agent context digest: ${result.agentContext.contextDigest}`);
  }
  if (result.claimCeiling?.maximum) {
    const requested = result.claimCeiling.requested
      ? ` (requested: ${result.claimCeiling.requested})`
      : '';
    lines.push(`claim ceiling: ${result.claimCeiling.maximum}${requested}`);
  }
  if (result.summary?.blockers != null) {
    lines.push(`findings: ${result.summary.blockers} blockers, ${result.summary.reviews || 0} reviews, ${result.summary.guidance || 0} guidance`);
  }
  for (const issue of (result.issues || []).slice(0, 10)) lines.push(`- [${issue.level || 'guidance'}:${issue.code}] ${issue.message || ''}`.trimEnd());
  for (const finding of (result.findings || []).slice(0, 10)) lines.push(`- [${finding.level}:${finding.rule}] ${finding.message || ''}`.trimEnd());
  for (const error of (result.errors || []).slice(0, 10)) lines.push(`- [blocker:${error.code}] ${error.message || ''}`.trimEnd());
  for (const action of result.actions || []) lines.push(`${action.action}: ${action.path}`);
  return lines.join('\n');
}
