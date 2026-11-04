#!/usr/bin/env node
// Shipped daily device-update task for devices that run the devrules mutable
// source directly. Implements the "One daily device-update task" contract from
// workflows/template-auto-update.md: every device-level daily refresh belongs
// in this one task, never in a hand-rolled side scheduler script.
//
// The agent-surface re-projection step (default: pi) is mandatory. A drifted
// hand-rolled daily script once dropped it, the pi module projection was never
// installed, and governed capabilities such as the Goal kernel silently never
// reached the host. See debug case DBG-20260903-4C1110E3D3 and
// scripts/device-daily-update-selftest.mjs, which guards this step.
//
// Usage:
//   node scripts/device-daily-update.mjs                       # dry-run plan
//   node scripts/device-daily-update.mjs --apply               # run all steps
//   node scripts/device-daily-update.mjs --apply --json
//   node scripts/device-daily-update.mjs --update-mode release # delegate the
//     runtime update to `devrules template auto-update run --apply`
//
// Exit code: 0 when every mandatory step succeeded; 1 otherwise. Advisory
// steps (skills freshness) are logged with WARN and never fail the task.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

import { resolveRuntimeLocation } from './devrules-lib/runtime-location.mjs';
import { currentDeviceId } from './devrules-lib/device-identity.mjs';
import {
  loadDeviceAgentCapabilities,
  requiredDailySurfacesFromCapabilities,
} from './devrules-lib/device-agent-capabilities.mjs';
import {
  completeAcceptedProjectPendingDecision,
  listProjectPendingDecisions,
} from '../hooks/project-portfolio-core.mjs';

const DEFAULT_SURFACES = ['pi'];
const SCRIPTS_RELATIVE = ['scripts', 'devrules.mjs'];
const INSTALLER_RELATIVE = ['scripts', 'global-devrules.mjs'];
const GIT_UPDATE_MODE = 'git';
const RELEASE_UPDATE_MODE = 'release';

function parseArgs(argv) {
  const options = {
    apply: false,
    json: false,
    help: false,
    updateMode: process.env.DEVRULES_DAILY_UPDATE_MODE || GIT_UPDATE_MODE,
    templateRoot: process.env.DEVRULES_TEMPLATE_ROOT,
    workspaceRoot: process.env.DEVRULES_DAILY_WORKSPACE_ROOT,
    logFile: process.env.DEVRULES_DAILY_LOG,
  };
  options.decisionRoot = undefined;
  options.adoptApproved = false;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--apply') options.apply = true;
    else if (token === '--json') options.json = true;
    else if (token === '--adopt-approved') options.adoptApproved = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else if (token === '--update-mode') options.updateMode = argv[++index];
    else if (token === '--template-root') options.templateRoot = argv[++index];
    else if (token === '--workspace-root') options.workspaceRoot = argv[++index];
    else if (token === '--log-file') options.logFile = argv[++index];
    else if (token === '--decision-root') options.decisionRoot = argv[++index];
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (![GIT_UPDATE_MODE, RELEASE_UPDATE_MODE].includes(options.updateMode)) {
    throw new Error(`--update-mode must be ${GIT_UPDATE_MODE} or ${RELEASE_UPDATE_MODE}`);
  }
  return options;
}

export function dailyUpdateSurfaces(options = {}) {
  const raw = options.surfaces
    ?? (process.env.DEVRULES_DAILY_SURFACES || '').split(',').map((value) => value.trim()).filter(Boolean);
  const required = options.requiredSurfaces
    ?? requiredDailySurfacesFromCapabilities(
      options.agentCapabilities
      ?? loadDeviceAgentCapabilities({
        templateRoot: options.templateRoot,
        runtimeId: options.runtimeId || currentDeviceId(),
      }),
    );
  const surfaces = raw.length ? [...raw] : [...DEFAULT_SURFACES, ...required];
  const unique = [];
  for (const surface of surfaces) {
    if (!/^[a-z][a-z0-9-]*$/.test(surface)) throw new Error(`Invalid agent surface id: ${surface}`);
    if (!unique.includes(surface)) unique.push(surface);
  }
  return unique;
}

function cliPath(templateRoot, relative) {
  return path.join(templateRoot, ...relative);
}

function nodeCommand(templateRoot, relative, args) {
  return [process.execPath, cliPath(templateRoot, relative), ...args];
}

// Pure plan builder. `apply: false` keeps every mutating command in its own
// dry-run form so printing the plan never writes anything.
export function buildDailyUpdatePlan(options = {}) {
  const apply = options.apply === true;
  const updateMode = options.updateMode || GIT_UPDATE_MODE;
  const templateRoot = options.templateRoot;
  if (!templateRoot) throw new Error('templateRoot is required to build the daily update plan');
  const workspaceRoot = options.workspaceRoot || null;
  const surfaces = dailyUpdateSurfaces(options);
  const steps = [];

  steps.push(updateMode === RELEASE_UPDATE_MODE
    ? {
      id: 'runtime-update',
      title: 'Converge the installed release runtime (built-in updater)',
      role: 'mandatory',
      kind: 'command',
      cwd: templateRoot,
      argv: nodeCommand(templateRoot, SCRIPTS_RELATIVE, [
        'template', 'auto-update', 'run', ...(apply ? ['--apply', '--reconcile-ownership'] : []),
      ]),
    }
    : {
      id: 'runtime-update',
      title: 'Fast-forward the mutable devrules source from origin/main',
      role: 'mandatory',
      kind: 'git-runtime-update',
      cwd: templateRoot,
      argv: [],
    });

  if (options.adoptApproved === true) {
    steps.push({
      id: 'approved-project-claims',
      title: 'Apply exact project-location claims already accepted by the maintenance owner',
      role: 'advisory',
      kind: 'approved-project-claims',
      cwd: templateRoot,
      argv: [],
    });
  }

  if (workspaceRoot) {
    steps.push({
      id: 'workspace-sync',
      title: 'Sync the shared template to all adopted projects',
      role: 'mandatory',
      kind: 'command',
      cwd: templateRoot,
      argv: nodeCommand(templateRoot, SCRIPTS_RELATIVE, [
        'workspace', 'sync-template', '--root', workspaceRoot, ...(apply ? ['--apply'] : []),
      ]),
    });
  }

  for (const surface of surfaces) {
    steps.push({
      id: `agent-surfaces:${surface}`,
      title: `Re-project the ${surface} agent surface from the current module projection`,
      role: 'mandatory',
      kind: 'command',
      cwd: templateRoot,
      argv: nodeCommand(templateRoot, INSTALLER_RELATIVE, [
        'install', '--surface', surface, ...(apply ? ['--apply'] : []),
      ]),
    });
  }

  steps.push({
    id: 'skills-freshness',
    title: 'Refresh and record jax-skills bundle freshness',
    role: 'advisory',
    kind: 'command',
    cwd: templateRoot,
    argv: nodeCommand(templateRoot, SCRIPTS_RELATIVE, ['skills', 'consistency', '--fetch', '--json']),
  });

  return {
    updateMode,
    apply,
    templateRoot,
    workspaceRoot,
    logPath: options.logFile !== undefined
      ? options.logFile
      : (workspaceRoot ? path.join(workspaceRoot, '.devrules-daily.log') : null),
    steps,
  };
}

function contained(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export function planApprovedProjectClaims(decisions, options = {}) {
  const workspaceRoot = options.workspaceRoot ? path.resolve(options.workspaceRoot) : null;
  return (Array.isArray(decisions) ? decisions : [])
    .filter((decision) => decision?.status === 'resolved'
      && decision?.resolution?.disposition === 'accepted'
      && decision?.kind === 'project-location'
      && decision?.projectId
      && path.isAbsolute(String(decision?.repoPath || ''))
      && (!workspaceRoot || contained(workspaceRoot, decision.repoPath)))
    .map((decision) => ({
      decisionId: decision.decisionId,
      projectId: decision.projectId,
      repoPath: path.resolve(decision.repoPath),
    }))
    .sort((left, right) => left.decisionId.localeCompare(right.decisionId));
}

function exactGitRoot(target) {
  const result = spawnSync('git', ['-C', target, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8', maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0) return false;
  return path.resolve(String(result.stdout || '').trim()) === path.resolve(target);
}

function runApprovedProjectClaims(plan, options, logLines) {
  const decisions = listProjectPendingDecisions({ status: 'resolved', dataRoot: options.decisionRoot });
  const claims = planApprovedProjectClaims(decisions, { workspaceRoot: plan.workspaceRoot });
  if (!claims.length) return { ok: true, output: 'no accepted exact project claims' };
  const devrules = cliPath(plan.templateRoot, SCRIPTS_RELATIVE);
  let completed = 0;
  for (const claim of claims) {
    if (!exactGitRoot(claim.repoPath)) {
      logLines.push(`WARN: accepted claim ${claim.decisionId} is not an exact Git root; skipped`);
      continue;
    }
    const result = spawnSync(process.execPath, [
      devrules, 'projects', 'claim', '--repo', claim.repoPath,
      '--project', claim.projectId, '--source-root', plan.templateRoot, '--apply', '--json',
    ], { cwd: plan.templateRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    if (result.status !== 0) {
      logLines.push(`WARN: accepted claim ${claim.decisionId} failed; retained for retry`);
      continue;
    }
    completeAcceptedProjectPendingDecision(claim.decisionId, {
      dataRoot: options.decisionRoot,
      apply: true,
    });
    completed += 1;
  }
  return { ok: true, output: `completed ${completed}/${claims.length} accepted exact project claims` };
}

function timestamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function appendLog(logPath, lines) {
  if (!logPath) return;
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.appendFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');
}

function runCommand(step, logLines) {
  const result = spawnSync(step.argv[0], step.argv.slice(1), {
    cwd: step.cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
  if (output) logLines.push(output);
  return { ok: result.status === 0, output };
}

// Pure outcome classifier. Between releases the mutable source sits ahead of
// the annotated release tag and the template-ownership gate fails closed, so
// a gate-blocked workspace sync is a release-deferral (WARN), never a task
// failure and never a license to overwrite local work.
export function classifyStepOutcome(step, outcome) {
  if (!outcome || outcome.code === 0) return { disposition: 'pass' };
  if (step?.id === 'workspace-sync'
    && /Blocked registered workspace template sync/i.test(outcome.output || '')) {
    const conflicts = (outcome.output || '').match(/Repos with conflicts:\s*([^\n]*)/i);
    if (conflicts && /^\s*none\s*$/i.test(conflicts[1])) {
      return { disposition: 'deferred', reason: 'release-gate-deferred' };
    }
    return { disposition: 'fail', reason: 'workspace-conflicts-need-review' };
  }
  return { disposition: 'fail' };
}

// Mutable-source fast-forward with the proven guards: never merge with a dirty
// tree, never merge a diverged branch, and keep going when the fetch fails so
// the remaining device surfaces still refresh from the local runtime.
function runGitRuntimeUpdate(templateRoot, logLines) {
  const git = (args) => spawnSync('git', args, { cwd: templateRoot, encoding: 'utf8' });
  const fetch = git(['fetch', 'origin']);
  if (fetch.status !== 0) {
    logLines.push(`WARN: git fetch failed; continuing with the local runtime (${(fetch.stderr || '').trim()})`);
    return { ok: true, output: 'fetch failed; continued' };
  }
  const head = git(['rev-parse', 'HEAD']).stdout?.trim();
  const remote = git(['rev-parse', 'origin/main']).stdout?.trim();
  if (!head || !remote) {
    logLines.push('WARN: cannot resolve HEAD or origin/main; skipping the runtime update');
    return { ok: true, output: 'unresolved refs; skipped' };
  }
  if (head === remote) {
    logLines.push(`runtime already current (${head.slice(0, 8)})`);
    return { ok: true, output: 'already current' };
  }
  const dirty = git(['status', '--porcelain']).stdout?.trim();
  if (dirty) {
    logLines.push(`WARN: local runtime has uncommitted changes; skipping the pull (local=${head.slice(0, 8)} remote=${remote.slice(0, 8)})`);
    return { ok: true, output: 'dirty tree; skipped' };
  }
  const merge = git(['merge', '--ff-only', 'origin/main']);
  if (merge.status !== 0) {
    logLines.push(`WARN: runtime diverged from origin/main; skipping the pull (local=${head.slice(0, 8)} remote=${remote.slice(0, 8)})`);
    return { ok: true, output: 'diverged; skipped' };
  }
  logLines.push(`runtime updated: ${head.slice(0, 8)} -> ${remote.slice(0, 8)}`);
  return { ok: true, output: 'fast-forwarded' };
}

async function resolveRoots(options) {
  if (options.templateRoot && options.workspaceRoot) {
    return { templateRoot: options.templateRoot, workspaceRoots: [options.workspaceRoot] };
  }
  const location = await resolveRuntimeLocation({ fallbackTemplateRoot: options.templateRoot });
  return location;
}

export async function runDailyUpdate(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(`${'node scripts/device-daily-update.mjs [--apply] [--json] [--adopt-approved] [--update-mode git|release] [--template-root <dir>] [--workspace-root <dir>] [--decision-root <dir>] [--log-file <path>]'}\n`);
    return 0;
  }
  const location = await resolveRoots(options);
  const templateRoot = options.templateRoot || location.templateRoot;
  const workspaceRoot = options.workspaceRoot || location.workspaceRoots?.[0] || null;
  const plan = buildDailyUpdatePlan({
    apply: options.apply,
    updateMode: options.updateMode,
    templateRoot,
    workspaceRoot,
    logFile: options.logFile,
    adoptApproved: options.adoptApproved,
  });

  if (!options.apply) {
    const rendered = {
      schemaVersion: 1,
      command: 'device-daily-update',
      status: 'dry-run',
      updateMode: plan.updateMode,
      templateRoot: plan.templateRoot,
      workspaceRoot: plan.workspaceRoot,
      logPath: plan.logPath,
      steps: plan.steps.map(({ id, title, role, argv }) => ({ id, title, role, argv })),
    };
    process.stdout.write(`${JSON.stringify(rendered, null, 2)}\n`);
    return 0;
  }

  const logLines = [`[${timestamp()}] device-daily-update: start (mode=${plan.updateMode})`];
  let failed = false;
  for (const step of plan.steps) {
    logLines.push(`[${timestamp()}] step ${step.id}: ${step.title}`);
    let outcome;
    if (step.kind === 'git-runtime-update') outcome = runGitRuntimeUpdate(plan.templateRoot, logLines);
    else if (step.kind === 'approved-project-claims') outcome = runApprovedProjectClaims(plan, options, logLines);
    else {
      const executed = runCommand(step, logLines);
      const classified = classifyStepOutcome(step, { code: executed.ok ? 0 : 1, output: executed.output });
      outcome = { ok: classified.disposition !== 'fail', output: executed.output };
      if (classified.disposition === 'deferred') {
        logLines.push(`WARN: step ${step.id} deferred (${classified.reason}); continuing`);
        outcome = { ok: true, output: executed.output, deferred: true };
      }
    }
    if (!outcome.ok) {
      const message = `${step.role === 'advisory' ? 'WARN' : 'FAIL'}: step ${step.id} failed`;
      logLines.push(message);
      if (step.role !== 'advisory') failed = true;
    }
  }
  logLines.push(`[${timestamp()}] device-daily-update: ${failed ? 'completed with failures' : 'pass'}`);
  process.stdout.write(`${logLines.join('\n')}\n`);
  appendLog(plan.logPath, logLines);
  return failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.url.replace('file://', ''))) {
  runDailyUpdate().then((code) => { process.exitCode = code; }, (error) => {
    process.stderr.write(`device-daily-update: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
}
